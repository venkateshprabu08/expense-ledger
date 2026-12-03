import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { randomBytes, randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { gcm } from '@noble/ciphers/aes.js';
import { decode } from '../automation/core.ts';
import { totals } from '../src/domain.ts';
import { fromRemote, push } from '../src/sync.ts';
import { acknowledge, pendingChange, visibleRows } from '../src/local.ts';

let env;
const prefix = 'workspaces/household';
const claims = { email_verified: true, firebase: { sign_in_provider: 'google.com' } };
const dbFor = (uid) => env.authenticatedContext(uid, claims).firestore();
const sample = (owner) => ({ kind: 'entry', owner, type: 'expense', amount: 1299, date: '2026-12-01', category: 'food', note: '', recurringId: '' });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-expense-ledger', firestore: { rules: await readFile('firestore.rules', 'utf8') },
  });
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), prefix + '/members/alice'), { name: 'Alice', role: 'owner' });
    await setDoc(doc(context.firestore(), prefix + '/members/bob'), { name: 'Bob', role: 'member' });
  });
});
after(async () => { await env?.cleanup(); });

function write(db, id, uid, value, revision = 1, deleted = false) {
  const row = doc(db, prefix + '/records/' + id);
  const operation = randomUUID();
  const entry = { value, revision, deleted, operation, modifiedBy: uid, updatedAt: serverTimestamp() };
  const batch = writeBatch(db);
  batch.set(row, entry);
  batch.set(doc(row, 'history', operation), entry);
  return batch.commit();
}

test('only both allowlisted Google users can see records; only the owner can edit', async () => {
  const alice = dbFor('alice');
  const bob = dbFor('bob');
  await assertSucceeds(write(alice, 'financial-1', 'alice', sample('alice')));
  await assertSucceeds(write(bob, 'financial-2', 'bob', sample('bob')));
  assert.equal((await getDocs(collection(bob, prefix + '/records'))).size, 2);
  await assertFails(getDocs(collection(dbFor('mallory'), prefix + '/records')));
  await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(), prefix + '/records')));
  await assertFails(write(bob, 'financial-1', 'bob', sample('alice'), 2));
  await assertFails(write(bob, 'financial-1', 'bob', sample('bob'), 2));
  await assertSucceeds(write(alice, 'financial-1', 'alice', sample('alice'), 2, true));
  await assertSucceeds(write(alice, 'financial-1', 'alice', sample('alice'), 3, false));
  await assertFails(write(alice, 'financial-1', 'alice', sample('alice'), 3));
});
test('history is atomic, and competing revisions do not overwrite each other', async () => {
  const alice = dbFor('alice');
  const value = sample('alice');
  const row = doc(alice, prefix + '/records/concurrent');
  await assertFails(setDoc(row, { value, revision: 1, deleted: false, operation: randomUUID(), modifiedBy: 'alice', updatedAt: serverTimestamp() }));
  await assertSucceeds(write(alice, 'concurrent', 'alice', value));
  const attempt = (amount) => ({
    id: randomUUID(), base: 1, proposed: { id: 'concurrent', value: { ...value, amount }, deleted: false },
  });
  const edits = [attempt(5), attempt(7)];
  const outcome = await Promise.all(edits.map((operation) => push(alice, 'alice', operation)));
  assert.equal(outcome.filter((result) => result.written).length, 1);
  assert.equal(outcome.filter((result) => result.conflict).length, 1);
  const retry = await push(alice, 'alice', edits[outcome.findIndex((item) => item.written)]);
  assert.equal(retry.synced.revision, 2);
  assert.equal((await getDocs(collection(row,'history'))).size, 2);
});
test('both can manage categories and the Drive owner alone can request a backup', async () => {
  const category = { kind: 'category', name: 'Food', parent: '', archived: false, order: 0, mergedInto: '' };
  await assertSucceeds(write(dbFor('alice'),'shared-food','alice',category));
  await assertSucceeds(write(dbFor('bob'),'shared-food','bob',{...category,name:'Groceries'},2));
  const request = { operation: randomUUID(), requestedAt: serverTimestamp() };
  await assertFails(setDoc(doc(dbFor('bob'),prefix + '/backupRequests/bob'),request));
  await assertSucceeds(setDoc(doc(dbFor('alice'),prefix + '/backupRequests/alice'),request));
});
test('backup verification metadata is readable only by the owner and clients cannot publish it', async () => {
  const path = prefix + '/backupStatus/latest';
  const data = { kind: 'weekly', createdAt: serverTimestamp() };
  await env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
  await assertSucceeds(getDoc(doc(dbFor('alice'), path)));
  await assertFails(getDoc(doc(dbFor('bob'), path)));
  await assertFails(getDoc(doc(dbFor('mallory'), path)));
  await assertFails(setDoc(doc(dbFor('alice'), path), { ...data, kind: 'manual' }));
});

test('an outbox restored after restart commits exactly once, including an offline Undo', async () => {
  const alice = dbFor('alice');
  const target = doc(alice, prefix + '/records/offline-undo');
  const history = collection(target, 'history');
  const value = sample('alice');
  const queued = JSON.parse(JSON.stringify({ id: randomUUID(), base: 0, proposed: { id: target.id, value, deleted: false } }));
  assert.equal((await push(alice, 'alice', queued)).written, true);
  const synced = (await push(alice, 'alice', queued)).synced;
  assert.equal(synced.revision, 1);
  assert.equal((await getDocs(history)).size, 1);
  const deletion = JSON.parse(JSON.stringify({ ...pendingChange(synced, randomUUID(), true), undoOperation: randomUUID() }));
  assert.equal(visibleRows([{ id: target.id, remote: synced, pending: deletion }])[0].deleted, false);
  assert.equal((await push(alice, 'alice', deletion)).written, true);
  const head = await getDoc(target);
  const undo = acknowledge(fromRemote(target.id, head.data()), deletion).pending;
  assert.equal((await push(alice, 'alice', undo)).written, true);
  assert.equal((await push(alice, 'alice', undo)).synced.deleted, false);
  assert.equal((await getDocs(history)).size, 3);
  assert.equal((await getDoc(doc(dbFor('bob'), target.path))).data().value.amount, value.amount);
});
test('encrypted recovery remaps ownership and preserves totals and Trash after a retry', async (context) => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const folder = await mkdtemp(join(tmpdir(), 'expense-restore-'));
  context.after(() => rm(folder, { recursive: true, force: true }));
  const archive = join(folder, 'snapshot.json');
  const manifestFile = join(folder, 'manifest.json');
  const keyFile = join(folder, 'backup-key');
  const mapping = join(folder, 'mapping.json');
  const member = prefix + '/members/alice';
  const budget = prefix + '/records/budget_alice_2026-12_overall';
  const root = 'projects/demo-source/databases/(default)/documents/';
  const date = '2026-12-01T01:00:00Z';
  const wrapped = (fields) => Object.fromEntries(Object.entries(fields).map(([name, val]) => [name,
    typeof val === 'number' ? { integerValue: String(val) } : { stringValue: val },
  ]));
  const record = (value, deleted) => ({
    value: { mapValue: { fields: wrapped(value) } },
    modifiedBy: { stringValue: 'alice' }, deleted: { booleanValue: deleted }, revision: { integerValue: '1' },
    operation: { stringValue: randomUUID() }, updatedAt: { timestampValue: date },
  });
  const active = prefix + '/records/active-expense';
  const trashed = prefix + '/records/trashed-expense';
  const documents = {
    [budget]: record({ owner: 'alice', kind: 'budget', category: '', month: '2026-12', amount: 10000 }, false),
    [active]: record({ ...sample('alice'), amount: 12345 }, false),
    [trashed]: record({ ...sample('alice'), amount: 6789, note: 'Trash fixture' }, true),
  };
  const chunk = Object.fromEntries(Object.entries(documents).flatMap(([path, fields]) => {
    const history = path + '/history/' + fields.operation.stringValue;
    return [[path, { name: root + path, fields }], [history, { name: root + history, fields }]];
  }));
  const key = randomBytes(32);
  const seal = (value) => {
    const nonce = randomBytes(12);
    const body = gcm(key, nonce).encrypt(gzipSync(JSON.stringify(value)));
    return JSON.stringify({ format: 'expense-ledger-aes256gcm-gzip-v1', nonce: nonce.toString('base64'), body: Buffer.from(body).toString('base64') });
  };
  await Promise.all([
    writeFile(manifestFile, seal({ format: 'expense-ledger-drive-snapshot', version: 1, created: date,
      members: [{ name: root + member, fields: wrapped({ name: 'Alice', role: 'owner' }) }], segments: { 1: { records: 'fixtureChunk' } } })),
    writeFile(join(folder, 'fixtureChunk.json'), seal(chunk)),
    writeFile(keyFile, key.toString('base64'), { mode: 0o600 }),
    writeFile(mapping, JSON.stringify({ alice: 'restored-alice' })),
  ]);
  await promisify(execFile)(process.execPath, ['scripts/recover.mjs', manifestFile, folder, keyFile, archive]);
  const dest = 'demo-expense-recovered';
  const run = () => promisify(execFile)(process.execPath, ['scripts/restore-firestore.mjs', archive, dest, dest], {
    env: { ...process.env, EXPENSE_RESTORE_UID_MAP_FILE: mapping },
  });
  await run();
  await run();
  const restored = await fetch('http://' + process.env.FIRESTORE_EMULATOR_HOST + '/v1/projects/' + dest +
    '/databases/(default)/documents/' + prefix + '/records/budget_restored-alice_2026-12_overall',
  { headers: { Authorization: 'Bearer owner' } }).then((response) => response.json());
  assert.equal(restored.fields.value.mapValue.fields.owner.stringValue, 'restored-alice');
  assert.equal(restored.fields.modifiedBy.stringValue, 'restored-alice');
  const readBack = async (path) => {
    const result = await fetch('http://' + process.env.FIRESTORE_EMULATOR_HOST + '/v1/projects/' + dest + '/databases/(default)/documents/' + path,
      { headers: { Authorization: 'Bearer owner' } }).then((response) => response.json());
    return decode(result.fields);
  };
  const entries = await Promise.all([readBack(active), readBack(trashed)]);
  const original = [decode(documents[active]), decode(documents[trashed])];
  assert.deepEqual(totals(entries, '2026-12', ['restored-alice'], []), totals(original, '2026-12', ['alice'], []));
  assert.deepEqual(entries.filter(({ deleted }) => deleted).map(({ value }) => [value.amount, value.note]), [[6789, 'Trash fixture']]);
  const deletedHistory = await readBack(trashed + '/history/' + documents[trashed].operation.stringValue);
  assert.deepEqual(deletedHistory, entries[1]);
});

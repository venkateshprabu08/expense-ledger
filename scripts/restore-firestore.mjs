import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';

const [file, project, confirmation] = process.argv.slice(2);
if (!file || !project || !/^[a-z][a-z0-9-]{4,29}$/.test(project)) {
  throw new Error('Usage: node scripts/restore-firestore.mjs PORTABLE.json NEW_PROJECT_ID [NEW_PROJECT_ID]');
}
const raw = await readFile(file, 'utf8');
const snapshot = JSON.parse(raw);
if (snapshot.format !== 'expense-ledger-portable' || snapshot.version !== 1) throw new Error('Unsupported archive.');
const mapPath = process.env.EXPENSE_RESTORE_UID_MAP_FILE;
const mapping = mapPath ? JSON.parse(await readFile(mapPath, 'utf8')) : {};
const root = 'projects/' + project + '/databases/(default)/documents';
const digest = createHash('sha256').update(raw).update(JSON.stringify(mapping)).digest('hex');
const checkpoint = file + '.' + project + '.checkpoint';
const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const base = (emulator ? 'http://' + emulator : 'https://firestore.googleapis.com') + '/v1/' + root;
const token = process.env.EXPENSE_RESTORE_TOKEN;
const prefix = 'workspaces/household/';
const pathPattern = /^workspaces\/household\/(members\/[\w-]+|records\/[\w-]+(?:\/history\/[\w-]+)?)$/;
const validUid = (uid) => typeof uid === 'string' && /^[\w-]{1,128}$/.test(uid);
const members = Object.keys(snapshot.records).filter((id) => id.startsWith(prefix + 'members/')).map((id) => id.split('/').at(-1));
const nextUid = (old) => Object.hasOwn(mapping, old) ? mapping[old] : old;
if (Object.keys(mapping).some((id) => !members.includes(id) || !validUid(mapping[id])) ||
    new Set(members.map(nextUid)).size !== members.length) throw new Error('The member UID mapping is invalid.');
const rows = Object.entries(snapshot.records).map(([id, data]) => {
  if (!pathPattern.test(id) || !data || typeof data !== 'object') throw new Error('Invalid restore row.');
  const fields = structuredClone(data);
  const path = id.split('/');
  if (path[2] === 'members') path[3] = nextUid(path[3]);
  else {
    const value = fields.value?.mapValue?.fields;
    const owner = value?.owner?.stringValue;
    if (owner) value.owner.stringValue = nextUid(owner);
    if (value?.kind?.stringValue === 'budget' && owner && nextUid(owner) !== owner) {
      path[3] = path[3].replace('budget_' + owner + '_', 'budget_' + nextUid(owner) + '_');
    }
    const writer = fields.modifiedBy?.stringValue;
    if (writer) fields.modifiedBy.stringValue = nextUid(writer);
  }
  return [path.join('/'), fields];
});
if (new Set(rows.map(([path]) => path)).size !== rows.length) throw new Error('The UID mapping collides with another record.');
console.log('Verified archive from ' + snapshot.created + ' with ' + rows.length + ' documents for ' + project + '.');
if (confirmation !== project) {
  console.log('Preview complete. Repeat the target project ID to restore into an empty workspace.');
  process.exit(0);
}
if (!emulator && !token) throw new Error('Set EXPENSE_RESTORE_TOKEN to a short-lived Google Cloud OAuth token for the target.');

async function request(path, payload) {
  const result = await fetch(base + path, {
    method: payload ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : emulator ? { Authorization: 'Bearer owner' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  if (!result.ok) throw new Error('Firestore restore received ' + result.status + ' for ' + path.split('?')[0]);
  return result.json();
}
const canonical = (value) => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value;
const same = (a,b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
let offset;
try {
  const state = JSON.parse(await readFile(checkpoint, 'utf8'));
  if (state.digest !== digest || !Number.isInteger(state.offset) || state.offset < 0 || state.offset > rows.length) {
    throw new Error('The restore checkpoint belongs to a different archive.');
  }
  offset = state.offset;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  for (const path of ['records','members','backupRequests']) {
    const existing = await request('/workspaces/household/' + path + '?pageSize=1');
    if (existing.documents?.length) throw new Error('The destination workspace must be empty.');
  }
  offset = 0;
  await writeFile(checkpoint, JSON.stringify({ digest, offset }), { mode: 0o600, flag: 'wx' });
}
const end = Math.min(rows.length, offset + 15_000);
for (; offset < end;) {
  const items = rows.slice(offset, Math.min(offset + 250, end));
  const documents = items.map(([path]) => root + '/' + path);
  const contents = await request(':batchGet', { documents });
  const found = new Map(contents.filter((item) => item.found).map(({ found }) => [found.name, found.fields]));
  const writes = items.flatMap(([path, fields]) => {
    const name = root + '/' + path;
    if (found.has(name)) {
      if (!same(found.get(name), fields)) throw new Error('Restore stopped because an existing document differs from the archive.');
      return [];
    }
    return [{ update: { name, fields }, currentDocument: { exists: false } }];
  });
  if (writes.length) await request(':commit', { writes });
  offset += items.length;
  const temp = checkpoint + '.tmp';
  await writeFile(temp, JSON.stringify({ digest, offset }), { mode: 0o600 });
  await rename(temp, checkpoint);
}
console.log(offset === rows.length ? 'Restored ' + offset + ' documents.'
  : 'Restored ' + offset + ' of ' + rows.length + '. Run the same command after the next daily quota reset.');

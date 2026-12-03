import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { gcm } from '@noble/ciphers/aes.js';

const run = promisify(execFile);
const seal = (data,key) => {
  const nonce = randomBytes(12);
  const plain = gzipSync(JSON.stringify(data));
  const cipher = createCipheriv('aes-256-gcm',key,nonce);
  const nodeEncrypted = Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
  assert.deepEqual(Buffer.from(gcm(key,nonce).encrypt(plain)),nodeEncrypted);
  return JSON.stringify({ format:'expense-ledger-aes256gcm-gzip-v1', nonce:nonce.toString('base64'), body:nodeEncrypted.toString('base64') });
};
test('recovery authenticates the portable snapshot and rejects a modified chunk', async (context) => {
  const folder = await mkdtemp(join(tmpdir(),'expense-ledger-test-'));
  context.after(() => rm(folder,{recursive:true,force:true}));
  const manifestFile = join(folder,'manifest.json');
  const keyFile = join(folder,'key');
  const dataFile = join(folder,'out.json');
  const path = 'workspaces/household/records/cost';
  const operation = 'revision-one';
  const history = path + '/history/' + operation;
  const root = 'projects/demo-expense/databases/(default)/documents/';
  const field = { operation: { stringValue: operation }, deleted: { booleanValue: true } };
  const key = randomBytes(32);
  const chunk = { [path]:{ name:root+path, fields:field }, [history]: { name:root+history, fields:field } };
  const manifest = { format:'expense-ledger-drive-snapshot', version:1, created:'2026-12-01T01:00:00Z',
    members: [{ name:root+'workspaces/household/members/member1', fields:{ name:{stringValue:'A'} } }],
    segments: { 1: { records:'demoChunk' } } };
  await Promise.all([
    writeFile(manifestFile,seal(manifest,key)),
    writeFile(join(folder,'demoChunk.json'),seal(chunk,key)),
    writeFile(keyFile,key.toString('base64'),{mode:0o600}),
  ]);
  await run(process.execPath,['scripts/recover.mjs',manifestFile,folder,keyFile,dataFile]);
  const output = JSON.parse(await readFile(dataFile,'utf8'));
  assert.equal(output.records[path].deleted.booleanValue,true);
  assert.equal(Object.keys(output.records).length,3);
  const envelope = JSON.parse(seal(chunk,key));
  const broken = Buffer.from(envelope.body,'base64');
  broken[0] ^= 255;
  envelope.body = broken.toString('base64');
  await writeFile(join(folder,'demoChunk.json'),JSON.stringify(envelope));
  await assert.rejects(run(process.execPath,['scripts/recover.mjs',manifestFile,folder,keyFile,join(folder,'invalid.json')]));
});

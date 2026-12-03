import { createDecipheriv } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

const [manifestPath, chunksPath, keyPath, outputPath] = process.argv.slice(2);
if (!manifestPath || !chunksPath || !keyPath || !outputPath) {
  console.error('Usage: node scripts/recover.mjs MANIFEST CHUNKS_DIRECTORY KEY_FILE OUTPUT.json');
  process.exit(1);
}
const key = Buffer.from((await readFile(keyPath, 'utf8')).trim(), 'base64');
if (key.length !== 32) throw new Error('Backup key must be 32 bytes.');
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{4,150}$/.test(id);

function open(envelope) {
  if (envelope.format !== 'expense-ledger-aes256gcm-gzip-v1') throw new Error('Unsupported backup format.');
  const nonce = Buffer.from(envelope.nonce, 'base64');
  const body = Buffer.from(envelope.body, 'base64');
  if (nonce.length !== 12 || body.length <= 16) throw new Error('Invalid encrypted envelope.');
  const cipher = createDecipheriv('aes-256-gcm', key, nonce);
  cipher.setAuthTag(body.subarray(-16));
  const plain = Buffer.concat([cipher.update(body.subarray(0,-16)), cipher.final()]);
  return JSON.parse(gunzipSync(plain, { maxOutputLength: 100 * 1024 * 1024 }).toString('utf8'));
}
const load = async (path) => open(JSON.parse(await readFile(path, 'utf8')));
const manifest = await load(manifestPath);
if (manifest.version !== 1 || manifest.format !== 'expense-ledger-drive-snapshot' || !Number.isFinite(Date.parse(manifest.created))) {
  throw new Error('Unsupported snapshot manifest.');
}
const required = new Set();
for (const segment of Object.values(manifest.segments)) {
  for (const file of Object.values(segment)) {
    if (!validId(file)) throw new Error('Invalid chunk identifier.');
    required.add(file);
  }
}
const all = {};
for (const id of required) {
  const data = await load(join(chunksPath, id + '.json'));
  for (const [path, item] of Object.entries(data)) {
    if (!/^workspaces\/household\/records\/[\w-]+(?:\/history\/[\w-]+)?$/.test(path) ||
        !item.name.endsWith('/documents/' + path) || !item.fields || Object.hasOwn(all,path)) {
      throw new Error('Snapshot contains an invalid or duplicate record path.');
    }
    all[path] = item.fields;
  }
}
const members = Object.fromEntries(manifest.members.map((person) => {
  const uid = basename(person.name);
  if (!validId(uid) || !person.name.endsWith('/workspaces/household/members/' + uid)) throw new Error('Invalid workspace member.');
  return ['workspaces/household/members/' + uid, person.fields];
}));
for (const [path, row] of Object.entries(all)) {
  if (path.includes('/history/')) {
    if (!all[path.split('/history/')[0]]) throw new Error('Snapshot contains an orphan history row.');
    continue;
  }
  const operation = row.operation?.stringValue;
  if (!operation || JSON.stringify(all[path + '/history/' + operation]) !== JSON.stringify(row)) {
    // Firestore may return map fields in a different order.
    const stable = (value) => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map((name) => [name, stable(value[name])])) : value;
    if (!operation || JSON.stringify(stable(all[path + '/history/' + operation])) !== JSON.stringify(stable(row))) {
      throw new Error('Snapshot has an incomplete record history.');
    }
  }
}
const output = { format: 'expense-ledger-portable', version: 1, created: manifest.created, records: { ...members, ...all } };
await writeFile(outputPath, JSON.stringify(output, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
console.log('Verified ' + required.size + ' encrypted chunks and ' + Object.keys(output.records).length + ' documents.');

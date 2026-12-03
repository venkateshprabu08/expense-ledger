import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';

const paths = (await readdir('dist', { recursive: true })).filter((name) =>
  name === 'index.html' || /\.(js|css|woff2|png)$/.test(name) || name.includes('Ionicons.'));
const hash = createHash('sha256');
for (const name of paths.sort()) hash.update(await readFile('dist/' + name));
const cache = 'expense-ledger-' + hash.digest('hex').slice(0, 16);
await writeFile('dist/sw.js', `
const CACHE = ${JSON.stringify(cache)};
const STATIC = ${JSON.stringify(paths.map((name) => '/' + name))};
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((storage) => storage.addAll(STATIC)));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names
    .filter((name) => name.startsWith('expense-ledger-') && name !== CACHE)
    .map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== 'GET') return;
  if (request.mode === 'navigate' && !url.pathname.startsWith('/__/')) {
    event.respondWith(fetch(request).catch(() => caches.match('/index.html')));
    return;
  }
  if (STATIC.includes(url.pathname)) event.respondWith(caches.match(request).then((found) => found || fetch(request)));
});
`);
const html = await readFile('dist/index.html', 'utf8');
await writeFile('dist/index.html', html.replace('</body>', `
<script src="/register-offline.js" defer></script></body>
`));
await writeFile('dist/register-offline.js', `
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
`);

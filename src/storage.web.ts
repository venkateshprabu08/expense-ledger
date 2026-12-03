import type { LocalRow, LocalStore } from './local.ts';

export async function openStore(scope: string): Promise<LocalStore> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('expense-ledger', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('records');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.onversionchange = () => db.close();
  const range = IDBKeyRange.bound([scope, ''], [scope, []]);
  return {
    all() {
      return new Promise((resolve, reject) => {
        const request = db.transaction('records').objectStore('records').getAll(range);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    },
    write(rows) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction('records', 'readwrite', { durability: 'strict' });
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        const store = tx.objectStore('records');
        for (const row of rows) store.put(row, [scope, row.id]);
      });
    },
    clear() {
      return new Promise((resolve, reject) => {
        const tx = db.transaction('records', 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        tx.objectStore('records').delete(range);
      });
    },
  };
}

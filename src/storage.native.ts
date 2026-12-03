import { openDatabaseAsync } from 'expo-sqlite';
import type { LocalRow, LocalStore } from './local.ts';

export async function openStore(scope: string): Promise<LocalStore> {
  const db = await openDatabaseAsync('ledger.sqlite');
  await db.execAsync('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS records (scope TEXT, id TEXT, body TEXT NOT NULL, PRIMARY KEY(scope, id));');
  return {
    async all() {
      const values = await db.getAllAsync<{ body: string }>('SELECT body FROM records WHERE scope = ?', scope);
      return values.map(({ body }) => JSON.parse(body) as LocalRow);
    },
    async write(rows) {
      await db.withExclusiveTransactionAsync(async (tx) => {
        for (const row of rows) {
          await tx.runAsync('INSERT OR REPLACE INTO records (scope, id, body) VALUES (?, ?, ?)', scope, row.id, JSON.stringify(row));
        }
      });
    },
    async clear() {
      await db.runAsync('DELETE FROM records WHERE scope = ?', scope);
    },
  };
}

import type { Member } from './cloud.ts';
import type { RecordOf } from './domain.ts';

export type Pending = { id: string; base: number; proposed: RecordOf; conflict?: RecordOf; failure?: string; undoOperation?: string };
export type LocalRow = { id: string; remote?: RecordOf; pending?: Pending; members?: Member[]; cursor?: RecordOf['updatedAt']; pins?: string[] };
export type LocalStore = {
  all(): Promise<LocalRow[]>;
  write(rows: LocalRow[]): Promise<void>;
  clear(): Promise<void>;
};

export function visibleRows(rows: LocalRow[]) {
  return rows.flatMap((row) => {
    const record = row.pending?.conflict
      ? row.remote ?? row.pending.conflict
      : row.pending?.undoOperation ? { ...row.pending.proposed, deleted: false } : row.pending?.proposed ?? row.remote;
    return record ? [record] : [];
  });
}

export function pendingChange(remote: RecordOf, operation: string, deleted: boolean): Pending {
  return {
    id: operation, base: remote.revision,
    proposed: { ...remote, operation, revision: remote.revision + 1, deleted },
  };
}

export function acknowledge(remote: RecordOf, pending?: Pending): LocalRow {
  const undo = pending?.undoOperation;
  if (!undo || !remote.deleted) return { id: remote.id, remote };
  const restore = pendingChange(remote, undo, false);
  if (remote.operation !== pending.id) restore.conflict = remote;
  return { id: remote.id, remote, pending: restore };
}

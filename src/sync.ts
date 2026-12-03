import {
  Timestamp, collection, doc, getDocFromServer, getDocsFromServer, documentId, limit, onSnapshot,
  orderBy, query, runTransaction, serverTimestamp, startAfter, where,
} from 'firebase/firestore';
import type { DocumentData, Firestore, QueryDocumentSnapshot } from 'firebase/firestore';
import { WORKSPACE } from './domain.ts';
import type { Data, RecordOf } from './domain.ts';
import type { Pending } from './local.ts';

const pageSize = 200;
const records = (db: Firestore) => collection(db, 'workspaces', WORKSPACE, 'records');
export function fromRemote(id: string, data: DocumentData): RecordOf {
  const updatedAt = data.updatedAt as Timestamp;
  return {
    id, value: data.value as Data, revision: data.revision, deleted: data.deleted,
    operation: data.operation, modifiedBy: data.modifiedBy, updatedAt: {
      seconds: updatedAt.seconds, nanoseconds: updatedAt.nanoseconds,
    },
  };
}

export function compareDate(a: RecordOf['updatedAt'], b: RecordOf['updatedAt']) {
  return a.seconds - b.seconds || a.nanoseconds - b.nanoseconds;
}

export async function pull(db: Firestore, after: RecordOf['updatedAt'] | undefined, accept: (rows: RecordOf[]) => Promise<void>, current: () => boolean) {
  const base = [
    orderBy('updatedAt'), orderBy(documentId()),
    ...(after ? [where('updatedAt', '>=', new Timestamp(after.seconds, after.nanoseconds))] : []),
  ];
  let cursor: QueryDocumentSnapshot | undefined;
  while (current()) {
    const page = await getDocsFromServer(query(records(db), ...base, ...(cursor ? [startAfter(cursor)] : []), limit(pageSize)));
    await accept(page.docs.map((item) => fromRemote(item.id, item.data())));
    if (page.size < pageSize) return;
    cursor = page.docs.at(-1);
  }
}

export function listenFrom(db: Firestore, after: RecordOf['updatedAt'] | undefined, changed: () => void, failed: (error: Error) => void) {
  const cursor = after ? new Timestamp(after.seconds, after.nanoseconds) : null;
  const live = cursor
    ? query(records(db), orderBy('updatedAt', 'desc'), where('updatedAt', '>=', cursor), limit(1))
    : query(records(db), orderBy('updatedAt', 'desc'), limit(1));
  return onSnapshot(live, { includeMetadataChanges: true }, (snapshot) => {
    if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) changed();
  }, failed);
}

export async function push(db: Firestore, uid: string, pending: Pending) {
  const row = pending.proposed;
  const target = doc(records(db), row.id);
  const audit = doc(target, 'history', pending.id);
  try {
    return await runTransaction(db, async (tx) => {
      const prior = await tx.get(audit);
      const cloudRow = await tx.get(target);
      const remote = cloudRow.exists() ? fromRemote(row.id, cloudRow.data()) : undefined;
      if (prior.exists()) return { synced: remote };
      if ((remote?.revision ?? 0) !== pending.base) return { conflict: remote };
      const payload = {
        value: row.value, deleted: row.deleted, revision: pending.base + 1,
        operation: pending.id, modifiedBy: uid, updatedAt: serverTimestamp(),
      };
      tx.set(target, payload);
      tx.set(audit, payload);
      return { written: true };
    });
  } catch (error) {
    if ((error as { code?: string }).code !== 'permission-denied') throw error;
    const [head, previous] = await Promise.all([getDocFromServer(target), getDocFromServer(audit)]);
    const current = head.exists() ? fromRemote(row.id, head.data()) : undefined;
    if (previous.exists() && current) return { synced: current };
    if (current && current.revision !== pending.base) return { conflict: current };
    throw error;
  }
}

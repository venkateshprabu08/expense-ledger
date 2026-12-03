import { doc, onSnapshot, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { randomUUID } from 'expo-crypto';
import { cloud, WORKSPACE } from './cloud.ts';

export type BackupHealth = {
  time: Date;
  kind: 'weekly' | 'manual';
  reportUrl?: string;
  folderUrl?: string;
} | 'awaiting' | 'unavailable' | 'sample';

function googleFileUrl(prefix: string, id: unknown) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{20,150}$/.test(id) ? prefix + id : undefined;
}

export function watchBackupHealth(report: (health: BackupHealth) => void) {
  if (!cloud) { report('sample'); return () => {}; }
  return onSnapshot(doc(cloud.db, 'workspaces', WORKSPACE, 'backupStatus', 'latest'), { includeMetadataChanges: true }, (snapshot) => {
    const data = snapshot.data();
    if (data?.createdAt instanceof Timestamp && (data.kind === 'weekly' || data.kind === 'manual')) {
      report({
        time: data.createdAt.toDate(), kind: data.kind,
        reportUrl: googleFileUrl('https://docs.google.com/spreadsheets/d/', data.reportId),
        folderUrl: googleFileUrl('https://drive.google.com/drive/folders/', data.folderId),
      });
    } else if (!snapshot.metadata.fromCache) report('awaiting');
    else report('unavailable');
  }, () => report('unavailable'));
}

export async function backupNow(uid: string) {
  if (!cloud) throw new Error('Connect the live workspace to request a backup.');
  await setDoc(doc(cloud.db, 'workspaces', WORKSPACE, 'backupRequests', uid), {
    operation: randomUUID(), requestedAt: serverTimestamp(),
  });
}

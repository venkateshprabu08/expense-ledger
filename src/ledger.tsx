import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';
import { addNetworkStateListener } from 'expo-network';
import { randomUUID } from 'expo-crypto';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { googleSignIn } from './auth';
import { cloud, WORKSPACE } from './cloud.ts';
import type { Member } from './cloud.ts';
import { demo, firebaseConfig } from './config.ts';
import { demoMembers, demoRows } from './demo.ts';
import type { Data, RecordOf } from './domain.ts';
import { getMember, setMember } from './member';
import { acknowledge, pendingChange, visibleRows } from './local.ts';
import type { LocalRow, LocalStore, Pending } from './local.ts';
import { openStore } from './storage';
import { compareDate, listenFrom, pull, push } from './sync.ts';

type Change = { id?: string; value: Data; deleted?: boolean };
type Ledger = {
  loading: boolean; identity: User | null; member: Member | null; members: Member[];
  records: RecordOf[]; syncedRecords: RecordOf[]; pending: Pending[]; pins: string[]; ready: boolean; status: string;
  signIn(): Promise<void>; signOut(): Promise<void>;
  change(change: Change): Promise<void>; resolve(id: string, retainMine: boolean): Promise<void>;
  undoDelete(id: string): Promise<void>; togglePin(id: string): Promise<void>;
  retry(): void;
};
const Context = createContext<Ledger | null>(null);
export function useLedger() {
  const value = useContext(Context);
  if (!value) throw new Error('Workspace provider is missing.');
  return value;
}

export function LedgerProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!cloud);
  const [members, setMembers] = useState<Member[]>(demo ? demoMembers : []);
  const [member, setActiveMember] = useState<Member | null>(demo ? demoMembers[0] : null);
  const [scopeReady, setScopeReady] = useState(false);
  const [status, setStatus] = useState(demo ? 'Sample data' : 'Connecting');
  const [rows, setRows] = useState<LocalRow[]>([]);
  const rowRef = useRef(new Map<string, LocalRow>());
  const store = useRef<LocalStore>(null);
  const serial = useRef(Promise.resolve());
  const wake = useRef(() => {});
  const closing = useRef(false);
  const scope = demo ? 'fictional-demo' : identity && firebaseConfig ? firebaseConfig.projectId + ':' + identity.uid : null;
  const mutate = useCallback((fn: () => Promise<void>) => {
    const next = serial.current.then(fn);
    serial.current = next.catch(() => {});
    return next;
  }, []);
  const publish = useCallback(async (changes: LocalRow[]) => {
    if (!changes.length || !store.current) return;
    await store.current.write(changes);
    changes.forEach((row) => rowRef.current.set(row.id, row));
    setRows([...rowRef.current.values()]);
  }, []);

  useEffect(() => {
    if (!cloud) return;
    return onAuthStateChanged(cloud.auth, (user) => {
      setIdentity(user);
      if (!user) setLoading(false);
    });
  }, []);

  useEffect(() => {
    let alive = true;
    store.current = null;
    rowRef.current = new Map();
    setRows([]);
    setScopeReady(false);
    if (!scope) return;
    void mutate(async () => {
      const opened = await openStore(scope);
      const saved = await opened.all();
      if (!alive) return;
      const initial = saved.length || !demo ? saved : demoRows.map((remote) => ({ id: remote.id, remote }));
      if (demo && !saved.length) await opened.write(initial);
      if (!alive) return;
      store.current = opened;
      rowRef.current = new Map(initial.map((row) => [row.id, row]));
      setRows(initial);
      const savedMembers = rowRef.current.get('@members')?.members;
      if (savedMembers) setMembers(savedMembers);
      setScopeReady(true);
    }).catch(() => {
      if (!alive) return;
      setScopeReady(false);
      setStatus('Local storage is unavailable');
    });
    return () => { alive = false; };
  }, [scope, mutate]);

  useEffect(() => {
    if (demo) return;
    setActiveMember(null);
    setMembers([]);
    if (!identity || !scope || !cloud) return;
    setLoading(true);
    let active = true;
    const db = cloud.db;
    void getMember(scope).then((cached) => {
      if (active && cached) {
        setActiveMember((current) => current ?? cached);
        setLoading(false);
      }
    }).catch(() => {});
    const unsubscribe = onSnapshot(doc(db, 'workspaces', WORKSPACE, 'members', identity.uid),
      { includeMetadataChanges: true }, (snapshot) => {
        if (!active || snapshot.metadata.fromCache) return;
        const entry = snapshot.exists() ? { id: identity.uid, ...(snapshot.data() as Omit<Member, 'id'>) } : null;
        setActiveMember(entry);
        setLoading(false);
        void setMember(scope, entry).catch(() => {});
      }, () => {
        if (!active) return;
        setActiveMember(null);
        setLoading(false);
        void setMember(scope, null).catch(() => {});
      });
    return () => { active = false; unsubscribe(); };
  }, [identity, scope]);

  useEffect(() => {
    if (!cloud || !member || !scopeReady || demo) return;
    let active = true;
    const unsubscribe = onSnapshot(collection(cloud.db, 'workspaces', WORKSPACE, 'members'), (snapshot) => {
      if (snapshot.empty || snapshot.metadata.fromCache) return;
      const roster = snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as Member));
      setMembers(roster);
      void mutate(async () => {
        if (active) await publish([{ id: '@members', members: roster }]);
      }).catch(() => {});
    }, () => {});
    return () => { active = false; unsubscribe(); };
  }, [member, scopeReady, mutate, publish]);

  useEffect(() => {
    if (!cloud || !identity || !member || !scopeReady) return;
    const db = cloud.db;
    let active = true;
    let running = false;
    let again = false;
    let fresh = false;
    let latest = rowRef.current.get('@sync')?.cursor;
    const receive = (incoming: RecordOf[]) => mutate(async () => {
      if (!active || closing.current || !incoming.length) return;
      const tail = incoming.at(-1)!.updatedAt;
      const updated = incoming.flatMap<LocalRow>((remote) => {
        const saved = rowRef.current.get(remote.id);
        if (saved?.remote && saved.remote.revision > remote.revision) return [];
        if (saved?.remote?.revision === remote.revision && saved.pending?.id !== remote.operation) return [];
        if (saved?.pending?.id === remote.operation) {
          const next = acknowledge(remote, saved.pending);
          if (next.pending) again = true;
          return [next];
        }
        return [{ id: remote.id, remote, pending: saved?.pending }];
      });
      const cursor = !latest || compareDate(tail, latest) > 0 ? tail : latest;
      if (cursor !== latest) updated.push({ id: '@sync', cursor });
      await publish(updated);
      latest = cursor;
    });
    async function sync() {
      if (!active || closing.current) return;
      if (running) { again = true; return; }
      running = true;
      try {
        setStatus(fresh ? 'Syncing' : 'Connecting');
        const changes = [...rowRef.current.values()].flatMap((row) => row.pending && !row.pending.conflict && !row.pending.failure ? [row.pending] : []);
        for (const operation of changes) {
          if (!active) return;
          const id = operation.proposed.id;
          try {
            const result = await push(db, identity!.uid, operation);
            await mutate(async () => {
              if (!active) return;
              const current = rowRef.current.get(id);
              if (current?.pending?.id !== operation.id) return;
              if (result.synced) {
                const next = acknowledge(result.synced, current.pending);
                await publish([next]);
                if (next.pending) again = true;
              } else if (result.conflict) await publish([{ id, remote: result.conflict, pending: current.pending.undoOperation
                ? undefined : { ...current.pending, conflict: result.conflict } }]);
            });
          } catch (error) {
            if (!active) return;
            if ((error as { code?: string }).code !== 'permission-denied') throw error;
            await mutate(async () => {
              const current = rowRef.current.get(id);
              if (active && current?.pending?.id === operation.id) {
                await publish([{ ...current, pending: current.pending.undoOperation ? undefined
                  : { ...current.pending, failure: 'This change could not be authorised.' } }]);
              }
            });
          }
        }
        await pull(db, latest, receive, () => active);
        if (active) {
          setStatus('Up to date');
          fresh = true;
        }
      } catch (error) {
        if (active) {
          const code = (error as { code?: string }).code;
          setStatus(code === 'resource-exhausted' ? 'Cloud quota reached. Entries are saved here.'
            : code === 'permission-denied' ? 'Workspace access could not be verified'
            : 'Offline or disconnected. Entries are saved here.');
        }
      } finally {
        running = false;
        if (active && again) {
          again = false;
          void sync();
        }
      }
    }
    wake.current = () => { void sync(); };
    const stop = listenFrom(db, latest, wake.current, () => {});
    const timer = setInterval(wake.current, 60_000);
    const network = addNetworkStateListener((state) => { if (state.isConnected) wake.current(); });
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') wake.current(); });
    wake.current();
    return () => {
      active = false;
      wake.current = () => {};
      stop();
      clearInterval(timer);
      network.remove();
      app.remove();
    };
  }, [identity, member, scopeReady, mutate, publish]);

  const ledger: Ledger = {
    loading, identity, member, members, records: member ? visibleRows(rows) : [],
    syncedRecords: member ? rows.flatMap(({ remote }) => remote ? [remote] : []) : [],
    pending: rows.flatMap((row) => row.pending ? [row.pending] : []), pins: rows.find((row) => row.id === '@pins')?.pins ?? [],
    ready: scopeReady && !!member, status,
    async signIn() { if (cloud) await googleSignIn(cloud.auth); },
    async signOut() {
      if (!cloud || !scope) return;
      closing.current = true;
      try {
        await mutate(async () => {
          if ([...rowRef.current.values()].some((row) => row.pending)) throw new Error('Resolve or sync pending entries before signing out.');
          await store.current?.clear();
          await setMember(scope, null);
        });
        await signOut(cloud.auth);
      } finally { closing.current = false; }
    },
    async change(change) {
      if (!member || !scopeReady) throw new Error('Workspace storage is still opening.');
      await mutate(async () => {
        const id = change.id ?? randomUUID();
        const current = rowRef.current.get(id);
        if (current?.pending) throw new Error('Sync this change before editing the same record again.');
        if (change.deleted && !current?.remote) throw new Error('Could not find that entry.');
        const operation = randomUUID();
        const base = current?.remote?.revision ?? 0;
        const proposed: RecordOf = {
          id, value: change.value, revision: base + 1, deleted: change.deleted ?? false,
          operation, modifiedBy: member.id, updatedAt: { seconds: 0, nanoseconds: 0 },
        };
        await publish([demo ? { id, remote: proposed } : { ...current, id, pending: { id: operation, base, proposed } }]);
      });
      wake.current();
    },
    async undoDelete(id) {
      if (!member || !scopeReady) throw new Error('Workspace storage is still opening.');
      await mutate(async () => {
        const row = rowRef.current.get(id);
        const remote = row?.remote;
        if (!row || remote?.value.kind !== 'entry' || remote.value.owner !== member.id) throw new Error('Only the owner can restore this entry.');
        const pending = row.pending;
        if (pending) {
          if (!pending.proposed.deleted || pending.undoOperation) return;
          if (pending.conflict || pending.failure) await publish([{ id, remote }]);
          else await publish([{ ...row, pending: { ...pending, undoOperation: randomUUID() } }]);
        } else if (remote.deleted) {
          const restore = pendingChange(remote, randomUUID(), false);
          await publish([demo ? { id, remote: restore.proposed } : { id, remote, pending: restore }]);
        }
      });
      wake.current();
    },
    async togglePin(id) {
      if (!member || !scopeReady) throw new Error('Workspace storage is still opening.');
      await mutate(async () => {
        const row = rowRef.current.get('@pins');
        const pins = row?.pins ?? [];
        if (pins.includes(id)) await publish([{ id: '@pins', pins: pins.filter((pin) => pin !== id) }]);
        else if (pins.length >= 6) throw new Error('Unpin an item first. You can pin up to six.');
        else await publish([{ id: '@pins', pins: [...pins, id] }]);
      });
    },
    async resolve(id, retainMine) {
      await mutate(async () => {
        const current = rowRef.current.get(id);
        if (!current?.pending) return;
        const remote = current.remote ?? current.pending.conflict;
        const pending = retainMine ? {
          id: randomUUID(), base: remote?.revision ?? 0,
          proposed: current.pending.proposed,
        } : undefined;
        await publish([{ id, remote, pending }]);
      });
      wake.current();
    },
    retry() { wake.current(); },
  };
  return <Context.Provider value={ledger}>{children}</Context.Provider>;
}

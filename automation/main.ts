import { gcm } from '@noble/ciphers/aes.js';
import { decode, firestoreQueryParent, partition, relativeName, sheetEntries, simpleId } from './core.ts';
import type { WrappedDocument } from './core.ts';

const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const props = () => PropertiesService.getScriptProperties();
type Cursor = { at: string; path: string };
type Segment = { records?: string; history?: string };
type State = {
  version: 1; segments: Record<string, Segment>; records?: Cursor; history?: Cursor;
  lastReport?: string; lastWeekly?: string; lastRequest?: string;
  recent: { file: string; date: string; created?: string; type: 'weekly' | 'manual'; segments: Record<string, Segment> }[];
};
const emptyState: State = { version: 1, segments: {}, recent: [] };
const numberPerBatch = 350;

function request(url: string, options: { method?: GoogleAppsScript.URL_Fetch.HttpMethod; data?: unknown; token?: string; mime?: string; payload?: GoogleAppsScript.Base.Blob } = {}) {
  const response = UrlFetchApp.fetch(url, {
    method: options.method ?? (options.data !== undefined ? 'post' : 'get'),
    headers: { Authorization: 'Bearer ' + (options.token ?? ScriptApp.getOAuthToken()) },
    muteHttpExceptions: true,
    ...(options.data !== undefined ? { contentType: 'application/json', payload: JSON.stringify(options.data) } : {}),
    ...(options.payload ? { contentType: options.mime, payload: options.payload.getBytes() } : {}),
  });
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) {
    const host = url.replace('https://', '').split('/')[0];
    let detail = '';
    // These requests contain configuration or data selectors only. Do not log
    // error text for calls that send financial records or Drive file content.
    if (code === 400 && (url === SHEETS || host === 'firestore.googleapis.com')) {
      const body = response.getContentText();
      try {
        const decoded = JSON.parse(body);
        const failure = Array.isArray(decoded) ? decoded.find(item => item.error) : decoded;
        if (typeof failure?.error?.message === 'string') {
          detail = ' (' + failure.error.message.slice(0, 300) + ')';
        }
      } catch {
        // Some upstream failures return a non-JSON response.
      }
      if (!detail && options.data && typeof options.data === 'object' && 'structuredQuery' in options.data) {
        const query = options.data.structuredQuery as { from?: { collectionId?: string }[] };
        detail = ' (query: ' + (query.from?.[0]?.collectionId ?? 'unknown') +
          '; response: ' + (body.startsWith('<') ? 'HTML' : body.length ? 'unrecognised' : 'empty') + ')';
      }
    }
    throw new Error('API returned ' + code + ' for ' + host + detail);
  }
  return response.getContentText();
}
const json = <T>(url: string, options?: Parameters<typeof request>[1]): T => JSON.parse(request(url, options));

function required(name: string) {
  const value = props().getProperty(name);
  if (!value) throw new Error(name + ' is missing from Script properties.');
  return value;
}
function tokenForFirestore() {
  const account = required('EXPORT_SERVICE_ACCOUNT');
  return json<{ accessToken: string }>('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
    encodeURIComponent(account) + ':generateAccessToken', {
      data: { scope: ['https://www.googleapis.com/auth/datastore'], lifetime: '900s' },
    }).accessToken;
}

const bytes = (data: number[]) => new Uint8Array(data);
const signedBytes = (data: Uint8Array) => Array.from(data, (value) => value > 127 ? value - 256 : value);
const encode = (data: Uint8Array) => Utilities.base64Encode(signedBytes(data));
const unpack = (data: string) => bytes(Utilities.base64Decode(data));
function key() {
  const value = unpack(required('BACKUP_KEY_BASE64'));
  if (value.length !== 32) throw new Error('The backup key must contain 32 bytes.');
  return value;
}
function seal(document: unknown) {
  const nonce = bytes(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid())).slice(0, 12);
  const compressed = Utilities.gzip(Utilities.newBlob(JSON.stringify(document), 'application/json')).getBytes();
  return JSON.stringify({ format: 'expense-ledger-aes256gcm-gzip-v1', nonce: encode(nonce), body: encode(gcm(key(), nonce).encrypt(bytes(compressed))) });
}
function open<T>(contents: string): T {
  const data = JSON.parse(contents);
  if (data.format !== 'expense-ledger-aes256gcm-gzip-v1') throw new Error('Unsupported backup format.');
  const plain = gcm(key(), unpack(data.nonce)).decrypt(unpack(data.body));
  return JSON.parse(Utilities.ungzip(Utilities.newBlob(signedBytes(plain), 'application/gzip')).getDataAsString());
}
function driveCreate(name: string, content: string | GoogleAppsScript.Base.Blob, parent: string, type: string) {
  const boundary = 'ledger_' + Utilities.getUuid();
  const fields = JSON.stringify({ name, parents: [parent], appProperties: { expenseLedger: type } });
  const mime = typeof content === 'string' ? 'application/json' : 'application/zip';
  const prefix = Utilities.newBlob('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
    fields + '\r\n--' + boundary + '\r\nContent-Type: ' + mime + '\r\n\r\n').getBytes();
  const suffix = Utilities.newBlob('\r\n--' + boundary + '--\r\n').getBytes();
  const data = typeof content === 'string' ? Utilities.newBlob(content).getBytes() : content.getBytes();
  const payload = Utilities.newBlob(prefix.concat(data, suffix));
  return json<{ id: string }>('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'post', mime: 'multipart/related; boundary=' + boundary, payload,
  }).id;
}
function driveRead<T>(id: string): T {
  return open(request(DRIVE + '/files/' + encodeURIComponent(id) + '?alt=media'));
}
function markTrashed(id: string) {
  request(DRIVE + '/files/' + encodeURIComponent(id), { method: 'patch', data: { trashed: true } });
}

function firestorePages(project: string, token: string, kind: 'records' | 'history', last: Cursor | undefined, readTime: string) {
  const db = FIRESTORE + firestoreQueryParent(project, kind);
  const values = last ? [{ timestampValue: last.at }, { referenceValue: last.path }] : undefined;
  const result = json<{ document?: WrappedDocument }[]>(db + ':runQuery', {
    token,
    data: { readTime, structuredQuery: {
      from: [{ collectionId: kind, allDescendants: kind === 'history' }],
      orderBy: [{ field: { fieldPath: 'updatedAt' }, direction: 'ASCENDING' }, { field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: numberPerBatch,
      ...(values ? { startAt: { values, before: false } } : {}),
    } },
  });
  const documents = result.flatMap((item) => item.document ? [item.document] : []);
  if (kind === 'history' && documents.some(({ name }) => {
    const parts = relativeName(name).split('/');
    return parts.length !== 6 || parts[0] !== 'workspaces' || parts[1] !== 'household'
      || parts[2] !== 'records' || parts[4] !== 'history';
  })) throw new Error('The history query found a document outside the dedicated household workspace.');
  return documents;
}

function syncBatch(state: State, kind: 'records' | 'history', entries: WrappedDocument[]) {
  if (!entries.length) return;
  const partitions = new Map<number, WrappedDocument[]>();
  for (const item of entries) {
    const id = partition(relativeName(item.name));
    const group = partitions.get(id) ?? [];
    group.push(item);
    partitions.set(id, group);
  }
  const parent = required('CHUNK_FOLDER_ID');
  for (const [id, changes] of partitions) {
    const segment = state.segments[id] ?? {};
    const prior = segment[kind] ? driveRead<Record<string, WrappedDocument>>(segment[kind]!) : {};
    for (const change of changes) prior[relativeName(change.name)] = change;
    segment[kind] = driveCreate(kind + '-' + id + '-' + Utilities.getUuid() + '.json', seal(prior), parent, 'chunk');
    state.segments[id] = segment;
  }
  const last = entries.at(-1)!;
  state[kind] = { at: last.fields.updatedAt.timestampValue!, path: last.name };
}
function collection<T>(project: string, token: string, name: string, readTime: string) {
  const url = FIRESTORE + encodeURIComponent(project) + '/databases/(default)/documents/workspaces/household/' + name + '?pageSize=100&readTime=' + encodeURIComponent(readTime);
  const items: T[] = [];
  let next: string | undefined;
  do {
    const page: { documents?: T[]; nextPageToken?: string } = json(url + (next ? '&pageToken=' + encodeURIComponent(next) : ''), { token });
    items.push(...(page.documents ?? []));
    next = page.nextPageToken;
  } while (next);
  return items;
}
function safeSize(rows: unknown[][]) {
  return Math.max(1000, Math.ceil(rows.length / 1000) * 1000 + 10);
}
function refreshSheet(state: State, members: WrappedDocument[], now: Date) {
  const documents = Object.values(state.segments).flatMap(({ records }) => records ? Object.values(driveRead<Record<string, WrappedDocument>>(records)) : []);
  const names = Object.fromEntries(members.map((item) => [simpleId(item.name), String(decode(item.fields).name)]));
  const { rows, monthly } = sheetEntries(documents, names);
  const id = required('REPORT_ID');
  const tabs = [
    { id: 100, name: 'Transactions', values: [['Entry ID','Date','Person','Type','Category','INR'], ...rows] },
    { id: 200, name: 'Monthly summaries', values: [['Month','Person','Income INR','Spent INR','Income less spending INR'], ...monthly] },
    { id: 300, name: 'Refresh status', values: [['Last successful refresh (IST)', Utilities.formatDate(now, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm')]] },
  ];
  const base = SHEETS + '/' + encodeURIComponent(id);
  const existing = json<{ sheets: { properties: { title: string; sheetId: number } }[] }>(base + '?fields=sheets(properties(title,sheetId))')
    .sheets.map((sheet) => sheet.properties);
  const staging = tabs.map((tab) => ({
    ...tab, liveId: existing.find((item) => item.title === tab.name)!.sheetId,
    stagedName: '_refresh_' + tab.id,
    stagedId: existing.some((item) => item.title === tab.name && item.sheetId === tab.id) ? tab.id + 1 : tab.id,
  }));
  const abandoned = existing.filter((item) => staging.some((tab) => tab.stagedName === item.title));
  request(base + ':batchUpdate', { data: { requests: [
    ...abandoned.map((item) => ({ deleteSheet: { sheetId: item.sheetId } })),
    ...staging.map((tab) => ({ addSheet: { properties: {
      sheetId: tab.stagedId, title: tab.stagedName, hidden: true,
      gridProperties: { rowCount: safeSize(tab.values), columnCount: tab.id === 100 ? 6 : 5, frozenRowCount: 1 },
    } } })),
  ] } });
  for (const tab of staging) {
    for (let i = 0; i < tab.values.length; i += 2500) {
      request(base + '/values:batchUpdate', { data: { valueInputOption: 'RAW', data: [
        { range: "'" + tab.stagedName + "'!A" + (i + 1), majorDimension: 'ROWS', values: tab.values.slice(i, i + 2500) },
      ] } });
    }
  }
  request(base + ':batchUpdate', { data: { requests: [
    ...staging.map((tab) => ({ updateSheetProperties: { properties: { sheetId: tab.stagedId, hidden: false }, fields: 'hidden' } })),
    ...staging.map((tab) => ({ deleteSheet: { sheetId: tab.liveId } })),
    ...staging.map((tab) => ({ updateSheetProperties: { properties: { sheetId: tab.stagedId, title: tab.name }, fields: 'title' } })),
  ] } });
}

function stateRead(): State {
  const id = props().getProperty('STATE_FILE_ID');
  return id ? driveRead<State>(id) : structuredCopy(emptyState);
}
const structuredCopy = <T>(data: T): T => JSON.parse(JSON.stringify(data));
function stateWrite(state: State) {
  const prior = props().getProperty('STATE_FILE_ID');
  const id = driveCreate('Automation state.json', seal(state), required('CHUNK_FOLDER_ID'), 'state');
  props().setProperty('STATE_FILE_ID', id);
  if (prior) markTrashed(prior);
}
function pruneChunks(state: State) {
  const referenced = new Set([state.segments, ...state.recent.map((item) => item.segments)]
    .flatMap((segments) => Object.values(segments).flatMap((item) => Object.values(item))));
  const folder = required('CHUNK_FOLDER_ID');
  const old = new Date(Date.now() - 2 * 86400_000).toISOString();
  const query = "'" + folder + "' in parents and trashed = false and createdTime < '" + old + "' and appProperties has { key='expenseLedger' and value='chunk' }";
  const found = json<{ files?: { id: string }[] }>(DRIVE + '/files?q=' + encodeURIComponent(query) + '&pageSize=100&fields=files(id)');
  for (const item of found.files ?? []) if (!referenced.has(item.id)) markTrashed(item.id);
}

function publishBackupHealth(project: string, state: State) {
  const last = state.recent[0];
  if (!last) return;
  const publishedVersion = last.file + ':2';
  if (props().getProperty('BACKUP_HEALTH_SNAPSHOT') === publishedVersion) return;
  try {
    // The script owner publishes metadata. The existing backup reader remains read-only.
    const created = last.created ?? driveRead<{ created: string }>(last.file).created;
    const path = '/databases/(default)/documents/workspaces/household/backupStatus/latest';
    request(FIRESTORE + encodeURIComponent(project) + path, {
      method: 'patch', data: { fields: {
        createdAt: { timestampValue: created }, kind: { stringValue: last.type },
        reportId: { stringValue: required('REPORT_ID') }, folderId: { stringValue: required('BACKUP_FOLDER_ID') },
      } },
    });
    props().setProperty('BACKUP_HEALTH_SNAPSHOT', publishedVersion);
  } catch {
    console.warn('Could not publish backup status. A later run will retry.');
  }
}

export function scheduled(forceBackup = false) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(2500)) return;
  try {
    const began = Date.now();
    const time = new Date();
    const readTime = new Date(time.getTime() - 5000).toISOString();
    const date = Utilities.formatDate(time, 'Asia/Kolkata', 'yyyy-MM-dd');
    const state = stateRead();
    let fresh = true;
    const project = required('FIREBASE_PROJECT_ID');
    const token = tokenForFirestore();
    const members = collection<WrappedDocument>(project, token, 'members', readTime);
    const requests = collection<WrappedDocument>(project, token, 'backupRequests', readTime);
    const ownRequest = requests.find((item) => simpleId(item.name) === required('BACKUP_OWNER_UID'));
    const operation = ownRequest?.fields.operation.stringValue;
    const manual = forceBackup || !!operation && operation !== state.lastRequest;
    const weekly = !state.lastWeekly || Date.parse(date) - Date.parse(state.lastWeekly) >= 7 * 86400_000;
    const report = state.lastReport !== date;
    if (!manual && !weekly && !report) {
      publishBackupHealth(project, state);
      return;
    }
    for (const kind of ['records','history'] as const) {
      if (kind === 'history' && !weekly && !manual) continue;
      while (true) {
        if (Date.now() - began > 220_000) { fresh = false; break; }
        const page = firestorePages(project, token, kind, state[kind], readTime);
        if (page.length) {
          syncBatch(state, kind, page);
          stateWrite(state);
        }
        if (page.length < numberPerBatch) break;
      }
    }
    if (!fresh) return;
    if (report) {
      refreshSheet(state, members, time);
      state.lastReport = date;
      stateWrite(state);
    }
    if (weekly || manual) {
      const type = weekly ? 'weekly' : 'manual';
      const backup = {
        version: 1 as const, created: time.toISOString(), members, segments: state.segments,
        format: 'expense-ledger-drive-snapshot',
      };
      const file = driveCreate('Expense Ledger ' + type + ' ' + date + ' ' + time.getTime() + '.json',
        seal(backup), required('BACKUP_FOLDER_ID'), 'snapshot');
      const check = driveRead<typeof backup>(file);
      if (check.created !== backup.created) throw new Error('Backup validation failed.');
      const expired = state.recent.filter((item) => item.type === type).slice(7);
      state.recent = [{ file, type, date, created: backup.created, segments: structuredCopy(state.segments) },
        ...state.recent.filter((item) => !expired.some((value) => value.file === item.file))];
      if (weekly) state.lastWeekly = date;
      if (operation) state.lastRequest = operation;
      stateWrite(state);
      publishBackupHealth(project, state);
      for (const item of expired) markTrashed(item.file);
      pruneChunks(state);
    }
  } finally {
    lock.releaseLock();
  }
}
export function setup() {
  key();
  tokenForFirestore();
  const storage = props();
  if (!storage.getProperty('BACKUP_FOLDER_ID')) {
    const folder = json<{ id: string }>(DRIVE + '/files?fields=id', { data: { name: 'Expense Ledger Backups', mimeType: 'application/vnd.google-apps.folder' } });
    storage.setProperty('BACKUP_FOLDER_ID', folder.id);
  }
  if (!storage.getProperty('CHUNK_FOLDER_ID')) {
    const folder = json<{ id: string }>(DRIVE + '/files?fields=id', { data: {
      name: 'Encrypted data', mimeType: 'application/vnd.google-apps.folder', parents: [required('BACKUP_FOLDER_ID')],
    } });
    storage.setProperty('CHUNK_FOLDER_ID', folder.id);
  }
  if (!storage.getProperty('REPORT_ID')) {
    const report = json<{ spreadsheetId: string }>(SHEETS, { data: {
      properties: { title: 'Expense Ledger Report', timeZone: 'Asia/Kolkata' },
      sheets: [
        { properties: { sheetId: 100, title: 'Transactions' } },
        { properties: { sheetId: 200, title: 'Monthly summaries' } },
        { properties: { sheetId: 300, title: 'Refresh status' } },
      ],
    } });
    storage.setProperty('REPORT_ID', report.spreadsheetId);
  }
  if (!ScriptApp.getProjectTriggers().some((trigger) => trigger.getHandlerFunction() === 'scheduledExpenseLedger')) {
    ScriptApp.newTrigger('scheduledExpenseLedger').timeBased().everyMinutes(15).create();
  }
  console.log('Report https://docs.google.com/spreadsheets/d/' + required('REPORT_ID'));
  console.log('Backups https://drive.google.com/drive/folders/' + required('BACKUP_FOLDER_ID'));
}

export function prepareDownload() {
  const snapshot = stateRead().recent[0];
  if (!snapshot) throw new Error('No successful backup is available yet.');
  const items = new Set(Object.values(snapshot.segments).flatMap((segment) => Object.values(segment)));
  const pullFile = (file: string, name: string) => Utilities.newBlob(
    request(DRIVE + '/files/' + encodeURIComponent(file) + '?alt=media'), 'application/json', name);
  const blobs = [pullFile(snapshot.file, 'manifest.json'), ...[...items].map((file) => pullFile(file, file + '.json'))];
  const name = 'Expense Ledger Recovery ' + snapshot.date + '.zip';
  const id = driveCreate(name, Utilities.zip(blobs, name), required('BACKUP_FOLDER_ID'), 'download');
  console.log('Review and download privately at https://drive.google.com/open?id=' + id);
}

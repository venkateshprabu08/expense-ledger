export type WrappedDocument = { name: string; fields: Record<string, FirestoreValue> };
type FirestoreValue = {
  stringValue?: string; integerValue?: string; timestampValue?: string; booleanValue?: boolean;
  mapValue?: { fields?: Record<string, FirestoreValue> };
};

export function decode(fields: Record<string, FirestoreValue>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, item]) => {
    if (item.stringValue !== undefined) return [key, item.stringValue];
    if (item.integerValue !== undefined) return [key, Number(item.integerValue)];
    if (item.timestampValue !== undefined) return [key, item.timestampValue];
    if (item.booleanValue !== undefined) return [key, item.booleanValue];
    if (item.mapValue !== undefined) return [key, decode(item.mapValue.fields ?? {})];
    throw new Error('Unexpected Firestore format.');
  }));
}
export const relativeName = (name: string) => name.split('/documents/')[1];
export const simpleId = (name: string) => name.split('/').at(-1)!;

export function partition(name: string) {
  const record = name.split('/')[3];
  let hash = 2166136261;
  for (const char of record) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % 32;
}

export function sheetEntries(documents: WrappedDocument[], names: Record<string, string>) {
  const parsed = documents.map((doc) => ({ id: simpleId(doc.name), ...decode(doc.fields) }) as {
    id: string; deleted: boolean; value: { kind: string; name: string; parent: string; owner: string; type: string; amount: number; date: string; category: string; mergedInto: string };
  });
  const categories = new Map(parsed.filter(({ value }) => value.kind === 'category').map(({ id, value }) => [id, value]));
  const label = (id: string) => {
    const seen = new Set<string>();
    while (categories.get(id)?.mergedInto && !seen.has(id)) {
      seen.add(id);
      id = categories.get(id)!.mergedInto;
    }
    const row = categories.get(id);
    if (!row) return '';
    const parent = categories.get(row.parent);
    return parent ? parent.name + ' / ' + row.name : row.name;
  };
  const entries = parsed.filter(({ deleted, value }) => !deleted && value.kind === 'entry')
    .sort((a, b) => b.value.date.localeCompare(a.value.date) || a.id.localeCompare(b.id));
  const summaries = new Map<string, { income: number; expense: number }>();
  const rows = entries.map(({ id, value: entry }) => {
    const month = entry.date.slice(0, 7);
    for (const key of [entry.owner, 'combined']) {
      const bucketKey = month + ':' + key;
      const bucket = summaries.get(bucketKey) ?? { income: 0, expense: 0 };
      if (entry.type === 'income') bucket.income += entry.amount;
      else bucket.expense += entry.amount;
      summaries.set(bucketKey, bucket);
    }
    return [id, entry.date, names[entry.owner] ?? entry.owner, entry.type, label(entry.category), entry.amount / 100];
  });
  const monthly = [...summaries].sort(([a], [b]) => b.localeCompare(a)).map(([key, value]) => {
    const [month, owner] = key.split(':', 2);
    return [month, owner === 'combined' ? 'Combined' : names[owner] ?? owner, value.income / 100, value.expense / 100, (value.income - value.expense) / 100];
  });
  return { rows, monthly };
}

export function firestoreQueryParent(project: string, kind: 'records' | 'history') {
  const root = encodeURIComponent(project) + '/databases/(default)/documents';
  return kind === 'history' ? root : root + '/workspaces/household';
}

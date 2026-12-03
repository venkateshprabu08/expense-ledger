export const WORKSPACE = 'household';
export const MAX_PAISE = 100_000_000_00;
const INDIA_OFFSET = 19_800_000;

export type EntryType = 'expense' | 'income';
export type Entry = {
  kind: 'entry'; owner: string; type: EntryType; amount: number;
  date: string; category: string; note: string; recurringId: string;
};
export type Category = { kind: 'category'; name: string; parent: string; archived: boolean; order: number; mergedInto: string };
export type Item = { kind: 'item'; name: string; category: string; amount: number; archived: boolean; order: number };
export type Budget = { kind: 'budget'; owner: string; category: string; month: string; amount: number };
export type Bill = { kind: 'bill'; owner: string; name: string; day: number; start: string; category: string; amount: number; archived: boolean };
export type Data = Entry | Category | Item | Budget | Bill;
export type RecordOf<T extends Data = Data> = {
  id: string; value: T; revision: number; deleted: boolean; operation: string;
  modifiedBy: string; updatedAt: { seconds: number; nanoseconds: number };
};

export function ofKind<K extends Data['kind']>(records: RecordOf[], kind: K) {
  return records.filter((row): row is RecordOf<Extract<Data, { kind: K }>> => row.value.kind === kind);
}

export function parseAmount(input: string) {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return undefined;
  const paise = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return paise > 0 && paise <= MAX_PAISE ? paise : undefined;
}

export function money(paise: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2, maximumFractionDigits: 2,
  }).format(paise / 100);
}

export function today(now = Date.now()) {
  return new Date(now + INDIA_OFFSET).toISOString().slice(0, 10);
}

export function isDate(value: string) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export function addCivilDays(date: string, days: number) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
}

export function previousMonth(month: string) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, 7);
}

export function monthName(month: string) {
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(month + '-01T00:00:00Z'));
}

export function categoryLabel(id: string, categories: RecordOf<Category>[]) {
  const category = categories.find((row) => row.id === id)?.value;
  if (!category) return 'Uncategorised';
  const parent = categories.find((row) => row.id === category.parent)?.value;
  return parent ? parent.name + ' / ' + category.name : category.name;
}

export function reportingCategory(id: string, categories: RecordOf<Category>[]) {
  const visited = new Set<string>();
  let target = id;
  while (!visited.has(target)) {
    visited.add(target);
    const category = categories.find((row) => row.id === target)?.value;
    if (!category?.mergedInto) return target;
    target = category.mergedInto;
  }
  return id;
}

export function isActiveCategory(row: RecordOf<Category>, categories: RecordOf<Category>[]) {
  return !row.deleted && !row.value.archived && !row.value.mergedInto && (!row.value.parent
    || categories.some((parent) => parent.id === row.value.parent && !parent.deleted && !parent.value.archived && !parent.value.mergedInto));
}

export function possibleDuplicate(entries: RecordOf<Entry>[], expense: Pick<Entry, 'owner' | 'date' | 'amount' | 'category'>, categories: RecordOf<Category>[], excluding?: string) {
  const category = reportingCategory(expense.category, categories);
  return entries.find(({ id, value, deleted }) => !deleted && id !== excluding && value.type === 'expense'
    && value.owner === expense.owner && value.date === expense.date && value.amount === expense.amount
    && reportingCategory(value.category, categories) === category);
}

export function totals(entries: RecordOf<Entry>[], month: string, owners: string[], categories: RecordOf<Category>[]) {
  let income = 0;
  let spent = 0;
  const byCategory = new Map<string, number>();
  for (const row of entries) {
    const entry = row.value;
    if (row.deleted || !owners.includes(entry.owner) || !entry.date.startsWith(month + '-')) continue;
    if (entry.type === 'income') {
      income += entry.amount;
    } else {
      spent += entry.amount;
      const category = reportingCategory(entry.category, categories);
      byCategory.set(category, (byCategory.get(category) ?? 0) + entry.amount);
    }
  }
  return { income, spent, byCategory };
}

export function budgetId(owner: string, month: string, category: string) {
  return 'budget_' + owner + '_' + month + '_' + (category || 'overall');
}

export function occurrenceDate(month: string, day: number) {
  const nextMonth = new Date(month + '-01T00:00:00Z');
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1, 0);
  return month + '-' + String(Math.min(day, nextMonth.getUTCDate())).padStart(2, '0');
}

export function billDrafts(bills: RecordOf<Bill>[], entries: RecordOf<Entry>[], owner: string, date: string) {
  const end = date.slice(0, 7);
  const recorded = new Set(entries.map((row) => row.id));
  const drafts: { id: string; billId: string; due: string; bill: Bill }[] = [];
  for (const row of bills) {
    const bill = row.value;
    if (row.deleted || bill.archived || bill.owner !== owner || !isDate(bill.start)) continue;
    const cursor = new Date(bill.start.slice(0, 7) + '-01T00:00:00Z');
    while (true) {
      const month = cursor.toISOString().slice(0, 7);
      if (month > end) break;
      const due = occurrenceDate(month, bill.day);
      const id = 'occurrence_' + row.id + '_' + month;
      if (due >= bill.start && due <= date && !recorded.has(id)) drafts.push({ id, billId: row.id, due, bill });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  return drafts.sort((a,b) => a.due.localeCompare(b.due));
}

export const STARTER_CATEGORIES: Record<string, [string, string]> = {
  food: ['Food', ''], groceries: ['Groceries', 'food'], eating_out: ['Eating Out', 'food'],
  transport: ['Transport', ''], petrol: ['Petrol', 'transport'],
  housing: ['Housing', ''], pg_rent: ['PG Rent', 'housing'],
  utilities: ['Utilities', ''], electricity: ['Electricity', 'utilities'],
  internet_mobile: ['Internet / Mobile', 'utilities'], subscriptions: ['Subscriptions', ''],
};

export function effectiveBudgets(budgets: RecordOf<Budget>[], month: string) {
  const current = new Map<string, RecordOf<Budget>>();
  for (const row of budgets) {
    if (row.value.month > month) continue;
    const key = row.value.owner + '/' + row.value.category;
    const previous = current.get(key);
    if (!previous || previous.value.month < row.value.month) current.set(key, row);
  }
  return [...current.values()].filter((row) => !row.deleted);
}

export function expenseForCategory(byCategory: Map<string, number>, category: string, categories: RecordOf<Category>[]) {
  const target = reportingCategory(category, categories);
  const parentById = new Map(categories.map((row) => [row.id, row.value.parent]));
  let total = 0;
  for (const [id, amount] of byCategory) {
    const visited = new Set<string>();
    let current = id;
    while (current && !visited.has(current)) {
      if (current === target) {
        total += amount;
        break;
      }
      visited.add(current);
      const parent = parentById.get(current);
      current = parent ? reportingCategory(parent, categories) : '';
    }
  }
  return total;
}

export function budgetWarnings(budgets: RecordOf<Budget>[], entries: RecordOf<Entry>[], month: string, owners: string[], categories: RecordOf<Category>[]) {
  const reports = new Map(owners.map((owner) => [owner, totals(entries, month, [owner], categories)]));
  return effectiveBudgets(budgets, month).flatMap(({ id, value }) => {
    const report = reports.get(value.owner);
    if (!report || !value.amount) return [];
    const spent = value.category ? expenseForCategory(report.byCategory, value.category, categories) : report.spent;
    return spent * 5 >= value.amount * 4 ? [{ id, ...value, spent, percent: Math.floor(spent * 100 / value.amount) }] : [];
  }).sort((a, b) => b.percent - a.percent);
}

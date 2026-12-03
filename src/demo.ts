import { addCivilDays, budgetId, STARTER_CATEGORIES, today, previousMonth } from './domain.ts';
import type { Data, RecordOf } from './domain.ts';
import type { Member } from './cloud.ts';

export const demoMembers: Member[] = [
  { id: 'demo-a', name: 'You', role: 'owner' },
  { id: 'demo-b', name: 'Partner', role: 'member' },
];
export const nowMonth = today().slice(0, 7);
const lastMonth = previousMonth(nowMonth);
const internetDue = addCivilDays(today(), 3);
const rentDue = addCivilDays(today(), -1);
const fixture: [string, Data][] = Object.entries(STARTER_CATEGORIES).map(([id, [name, parent]], order) => [
  id, { kind: 'category', name, parent, order, archived: false, mergedInto: '' },
]);
for (const [id, owner, month, type, amount, category, note] of [
  ['salary', 'demo-a', nowMonth, 'income', 6300000, '', 'Salary'],
  ['partner-salary', 'demo-b', nowMonth, 'income', 5700000, '', 'Salary'],
  ['rent', 'demo-a', nowMonth, 'expense', 960000, 'pg_rent', 'December rent'],
  ['fuel', 'demo-a', nowMonth, 'expense', 112000, 'petrol', 'Fuel'],
  ['lunch', 'demo-a', nowMonth, 'expense', 18400, 'eating_out', 'Lunch'],
  ['groceries', 'demo-b', nowMonth, 'expense', 215400, 'groceries', 'Groceries'],
  ['internet', 'demo-b', nowMonth, 'expense', 79900, 'internet_mobile', 'Internet'],
  ['old-rent', 'demo-a', lastMonth, 'expense', 960000, 'pg_rent', 'Rent'],
  ['old-food', 'demo-a', lastMonth, 'expense', 360000, 'groceries', 'Groceries'],
] as const) fixture.push(['demo-entry-' + id, { kind: 'entry', owner, type, date: month + '-01', amount, category, note, recurringId: '' }]);
fixture.push(
  ['budget_demo-a_' + nowMonth + '_overall', { kind: 'budget', owner: 'demo-a', month: nowMonth, amount: 2400000, category: '' }],
  ['budget_demo-b_' + nowMonth + '_overall', { kind: 'budget', owner: 'demo-b', month: nowMonth, amount: 2200000, category: '' }],
  [budgetId('demo-b', nowMonth, 'food'), { kind: 'budget', owner: 'demo-b', month: nowMonth, amount: 250000, category: 'food' }],
  ['saved-lunch', { kind: 'item', name: 'Lunch', category: 'eating_out', amount: 0, archived: false, order: 0 }],
  ['saved-petrol', { kind: 'item', name: 'Petrol', category: 'petrol', amount: 0, archived: false, order: 1 }],
  ['demo-internet', { kind: 'bill', owner: 'demo-a', name: 'Home internet', day: Number(internetDue.slice(-2)), start: internetDue, category: 'internet_mobile', amount: 79900, archived: false }],
  ['demo-rent', { kind: 'bill', owner: 'demo-a', name: 'PG rent', day: Number(rentDue.slice(-2)), start: rentDue, category: 'pg_rent', amount: 960000, archived: false }],
);
export const demoRows: RecordOf[] = fixture.map(([id, value]) => ({
  id, value, revision: 1, deleted: false, operation: 'demo', modifiedBy: 'demo-a',
  updatedAt: { seconds: 1, nanoseconds: 0 },
}));

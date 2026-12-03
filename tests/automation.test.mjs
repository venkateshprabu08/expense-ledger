import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheetEntries, partition, firestoreQueryParent } from '../automation/core.ts';

const board = (id,value,deleted = false) => ({
  name: 'projects/test/databases/(default)/documents/workspaces/household/records/' + id,
  fields: { deleted: { booleanValue: deleted }, value: { mapValue: { fields: Object.fromEntries(Object.entries(value)
    .map(([key, item]) => [key, typeof item === 'number' ? { integerValue: String(item) } : { stringValue: item }])) } } },
});

test('sheet filters Trash and notes and computes INR only after summing paise', () => {
  const base = { kind: 'entry', owner: 'a', type: 'expense', date: '2026-12-01', category: 'petrol', note: 'Private comment' };
  const { rows, monthly } = sheetEntries([
    board('e1', { ...base, amount: 10 }),
    board('e2', { ...base, amount: 20 }),
    board('trash', { ...base, amount: 999 }, true),
    board('petrol',{ kind: 'category', name: 'Petrol', parent: 'transport' }),
    board('transport',{ kind: 'category', name: 'Transport', parent: '' }),
  ], { a: 'Member A' });
  assert.equal(rows.length, 2);
  assert.equal(rows[0][4], 'Transport / Petrol');
  assert.equal(monthly.find(([_, person]) => person === 'Combined')[3], 0.3);
  assert.ok(!JSON.stringify(rows).includes('Private comment'));
});
test('current and historical revisions share the same Drive partition', () => {
  assert.equal(partition('workspaces/household/records/food'), partition('workspaces/household/records/food/history/op'));
});

test('history runs as a root collection-group query while current records stay under the workspace', () => {
  const root = 'expense-ledger-test/databases/(default)/documents';
  assert.equal(firestoreQueryParent('expense-ledger-test', 'history'), root);
  assert.equal(firestoreQueryParent('expense-ledger-test', 'records'), root + '/workspaces/household');
});

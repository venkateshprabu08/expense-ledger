import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCivilDays, billDrafts, budgetWarnings, possibleDuplicate } from '../src/domain.ts';
import { acknowledge, pendingChange, visibleRows } from '../src/local.ts';
import { transactionsCsv } from '../src/transactions-csv.ts';

const entry = (id, amount, fields = {}) => ({
  id, deleted: false, revision: 1, operation: 'original',
  value: { owner: 'alice', kind: 'entry', type: 'expense', amount, category: 'old-food', date: '2026-12-02', note: 'Private note', ...fields },
});
const categories = [
  { id: 'old-food', value: { name: 'Old food', mergedInto: 'groceries' } },
  { id: 'groceries', value: { name: 'Groceries', parent: 'food' } },
  { id: 'food', value: { name: 'Food' } },
];

test('duplicate advisory only matches active expenses by the same person and respects category merges', () => {
  const matched = entry('same', 12345);
  const entries = [{ ...entry('trashed', 12345), deleted: true }, entry('partner', 12345, { owner: 'bob' }), entry('income', 12345, { type: 'income' }), matched];
  const proposal = { ...matched.value, category: 'groceries' };
  assert.equal(possibleDuplicate(entries, proposal, categories)?.id, 'same');
  assert.equal(possibleDuplicate(entries, proposal, categories, 'same'), undefined);
  assert.equal(possibleDuplicate(entries, { ...proposal, amount: 12344 }, categories), undefined);
});

test('bill window follows Indian civil dates across a month boundary without reintroducing recorded bills', () => {
  const bill = { kind: 'bill', owner: 'alice', day: 3, start: '2026-11-03' };
  const window = addCivilDays('2026-12-29', 7);
  assert.equal(window, '2027-01-05');
  const drafts = billDrafts([{ id: 'internet', value: bill }], [{ id: 'occurrence_internet_2026-12', deleted: true }], 'alice', window);
  assert.deepEqual(drafts.map((draft) => draft.due), ['2026-11-03', '2027-01-03']);
});

test('budget alerts use the effective cap, include subcategories and trigger at exactly 80%', () => {
  const budgets = [{ id: 'food-cap', value: { owner: 'alice', category: 'food', amount: 10000, month: '2026-11' } },
    { id: 'overall-cap', value: { owner: 'alice', category: '', amount: 99999, month: '2026-12' } }];
  const other = entry('partner', 99900, { owner: 'bob' });
  assert.deepEqual(budgetWarnings(budgets, [entry('mine', 7999), other], '2026-12', ['alice'], categories), []);
  assert.deepEqual(budgetWarnings(budgets, [entry('mine', 8000), other], '2026-12', ['alice'], categories).map(({ id, percent }) => [id, percent]), [['food-cap', 80]]);
});

test('Undo survives a durable outbox reload and never edits a newer revision silently', () => {
  const remote = entry('undo', 3000);
  const pending = { ...pendingChange(remote, 'delete', true), undoOperation: 'restore' };
  const restored = JSON.parse(JSON.stringify({ id: remote.id, remote, pending }));
  assert.equal(visibleRows([restored])[0].deleted, false);
  const deletion = pending.proposed;
  const next = acknowledge(deletion, restored.pending);
  assert.equal(next.pending.id, 'restore');
  assert.equal(next.pending.base, deletion.revision);
  assert.equal(next.pending.proposed.deleted, false);
  const newer = { ...deletion, operation: 'other-device', revision: 3 };
  assert.equal(acknowledge(newer, pending).pending.conflict, newer);
  assert.equal(acknowledge({ ...newer, deleted: false }, pending).pending, undefined);
});

test('CSV preserves paise, escapes spreadsheet formulas and omits notes and Trash', () => {
  const csv = transactionsCsv([entry('active', 12345), { ...entry('discarded', 8900), deleted: true }], categories, [{ id: 'alice', name: ' =SUM(1,2) "Alice"' }]);
  assert.ok(csv.startsWith('\uFEFFEntry ID,Date,Person,Type,Category,INR\r\n'));
  assert.match(csv, /"' =SUM\(1,2\) ""Alice"""/);
  assert.match(csv, /,123\.45\r\n/);
  assert.doesNotMatch(csv, /Private note|discarded/);
});

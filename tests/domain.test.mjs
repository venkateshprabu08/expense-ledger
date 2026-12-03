import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, occurrenceDate, isDate, previousMonth, billDrafts, totals, today } from '../src/domain.ts';

test('records exact paise and rejects ambiguous or invalid input', () => {
  assert.equal(parseAmount('1.09'), 109);
  assert.equal(parseAmount('70.1'), 7010);
  for (const invalid of ['0', '-1', '1e3', '1.111', '1,200', '100000001', '']) {
    assert.equal(parseAmount(invalid), undefined);
  }
});
test('uses Indian civil dates and clamps the final recurring day', () => {
  assert.equal(today(Date.parse('2026-11-30T18:30:00Z')), '2026-12-01');
  assert.equal(previousMonth('2026-01'), '2025-12');
  assert.equal(occurrenceDate('2028-02', 31), '2028-02-29');
  assert.equal(isDate('2026-02-29'), false);
});
test('reports exclude trash, use exact paise, and follow category merges', () => {
  const entries = [
    { value: { owner: 'a', type: 'expense', date: '2026-12-01', amount: 10, category: 'old' } },
    { value: { owner: 'a', type: 'expense', date: '2026-12-02', amount: 20, category: 'new' } },
    { value: { owner: 'b', type: 'income', date: '2026-12-02', amount: 1000 } },
    { value: { owner: 'a', type: 'expense', date: '2026-12-02', amount: 500 }, deleted: true },
    { value: { owner: 'a', type: 'income', date: '2026-11-02', amount: 500 } },
  ];
  const categories = [{ id: 'old', value: { mergedInto: 'new' } }];
  assert.deepEqual(totals(entries, '2026-12', ['a'], categories), {
    income: 0, spent: 30, byCategory: new Map([['new', 30]]),
  });
  assert.equal(totals(entries, '2026-12', ['a', 'b'], categories).income, 1000);
});
test('an already recorded bill stays one occurrence even after it goes to trash', () => {
  const bills = [{ id: 'rent', value: { owner: 'a', day: 31, start: '2026-02-01' } }];
  assert.equal(billDrafts(bills, [], 'a', '2026-02-27').length, 0);
  assert.equal(billDrafts(bills, [], 'a', '2026-02-28')[0].due, '2026-02-28');
  assert.equal(billDrafts(bills, [{ id: 'occurrence_rent_2026-02', deleted: true }], 'a', '2026-02-28').length, 0);
});

test('parent category budgets include expenses assigned to their subcategories', async () => {
  const { expenseForCategory } = await import('../src/domain.ts');
  const categories = [
    { id: 'food', value: { parent: '', mergedInto: '' } },
    { id: 'groceries', value: { parent: 'food', mergedInto: '' } },
  ];
  assert.equal(expenseForCategory(new Map([['food', 200], ['groceries', 740], ['petrol', 800]]), 'food', categories), 940);
});

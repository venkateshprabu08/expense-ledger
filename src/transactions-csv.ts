import { categoryLabel } from './domain.ts';
import type { Category, Entry, RecordOf } from './domain.ts';

function field(value: string) {
  const literal = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + literal.replace(/"/g, '""') + '"';
}

export function transactionsCsv(entries: RecordOf<Entry>[], categories: RecordOf<Category>[], people: { id: string; name: string }[]) {
  const names = new Map(people.map(({ id, name }) => [id, name]));
  const rows = entries.filter(({ deleted }) => !deleted).sort((a, b) => a.value.date.localeCompare(b.value.date) || a.id.localeCompare(b.id));
  const lines = rows.map(({ id, value }) => {
    const amount = Math.floor(value.amount / 100) + '.' + String(value.amount % 100).padStart(2, '0');
    const columns = [id, value.date, names.get(value.owner) ?? 'Member', value.type, value.type === 'expense' ? categoryLabel(value.category, categories) : ''];
    return columns.map(field).concat(amount).join(',');
  });
  return '\uFEFF' + ['Entry ID,Date,Person,Type,Category,INR', ...lines].join('\r\n') + '\r\n';
}

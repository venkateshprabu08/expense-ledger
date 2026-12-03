import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Access } from '../src/access.tsx';
import { budgetId, categoryLabel, effectiveBudgets, expenseForCategory, money, monthName, ofKind, parseAmount, previousMonth, today, totals } from '../src/domain.ts';
import { useLedger } from '../src/ledger.tsx';
import { Button, Card, Chip, Copy, ErrorText, Field, Frame, Glyph, Header, line, useTheme } from '../src/ui.tsx';

export default function BudgetScreen() {
  return <Access><Budgets /></Access>;
}
function Budgets() {
  const { colors } = useTheme();
  const router = useRouter();
  const { member, members, records, change } = useLedger();
  const thisMonth = today().slice(0,7);
  const [month, setMonth] = useState(thisMonth);
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { id: ownId } = member!;
  const categories = ofKind(records, 'category');
  const entries = ofKind(records, 'entry');
  const allBudgets = ofKind(records, 'budget');
  const selected = effectiveBudgets(allBudgets, month);
  const editAmount = (cat: string) => {
    setCategory(cat);
    const budget = selected.find((row) => row.value.owner === ownId && row.value.category === cat);
    setAmount(budget ? String(budget.value.amount / 100) : '');
  };
  const changeBudget = async (remove = false) => {
    const limit = parseAmount(amount);
    const old = selected.find((row) => row.value.owner === ownId && row.value.category === category);
    if (remove && !old) return;
    if (!remove && !limit) { setError('Enter a positive budget amount.'); return; }
    setBusy(true);
    setError('');
    try {
      const id = budgetId(ownId, month, category);
      const current = allBudgets.find((row) => row.id === id);
      const value = current?.value ?? { kind: 'budget' as const, owner: ownId, month, category, amount: old?.value.amount ?? limit! };
      if (remove && !current) {
        await change({ id, value: { ...value, amount: 0 } });
      } else {
        await change({ id, value: { ...value, amount: remove ? 0 : limit! }, deleted: false });
      }
      setAmount('');
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };
  return <Frame><Header title="Budgets" detail={monthName(month)} />
    <View style={line}><Chip label="Previous month" onPress={() => setMonth(previousMonth(month))} /><Chip label="This month" selected={month === thisMonth} onPress={() => setMonth(thisMonth)} /></View>
    {(members.length ? members : [member!]).map((person) => {
      const report = totals(entries, month, [person.id], categories);
      const rows = selected.filter(({ value }) => value.owner === person.id && value.amount > 0).sort((a,b) => a.value.category.localeCompare(b.value.category));
      return <Card key={person.id}>
        <View style={line}>
          <View style={{ padding: 8, borderRadius: 11, backgroundColor: colors.wash }}><Glyph name="wallet-outline" size={18} color={colors.accent} /></View>
          <Copy type="section">{person.id === ownId ? 'My budget' : person.name + '’s budget'}</Copy>
        </View>
        {!rows.length && <Copy color={colors.subtle}>No limits set for this month.</Copy>}
        {rows.map((row) => {
          const cat = row.value.category;
          const spent = cat ? expenseForCategory(report.byCategory, cat, categories) : report.spent;
          const remaining = row.value.amount - spent;
          const nearingLimit = spent * 5 >= row.value.amount * 4;
          return <View key={row.id} style={{ gap: 6 }}><View style={{ ...line, justifyContent: 'space-between' }}>
            <Copy type="bold">{cat ? categoryLabel(cat, categories) : 'Overall'}</Copy>
            <Copy color={remaining < 0 ? colors.danger : colors.accent}>{money(Math.abs(remaining))} {remaining < 0 ? 'over budget' : 'left'}</Copy>
          </View>
            <View style={{ height: 7, borderRadius: 8, backgroundColor: colors.wash, overflow: 'hidden' }}>
              <View style={{ height: '100%', width: Math.min(100, 100 * spent / row.value.amount) + '%', borderRadius: 8, backgroundColor: remaining < 0 ? colors.danger : colors.accent }} />
            </View>
            <Copy type="small" color={colors.subtle}>{money(spent)} spent out of {money(row.value.amount)}</Copy>
            {nearingLimit && <View style={{ ...line, justifyContent: 'space-between' }}>
              <Copy type="caption" color={remaining <= 0 ? colors.danger : colors.accent}>{Math.floor(spent * 100 / row.value.amount)}% used</Copy>
              <Button label="See expenses" kind="quiet" onPress={() => router.push({ pathname: '/activity', params: { budgetOwner: person.id, budgetMonth: month, budgetCategory: cat } })} />
            </View>}
          </View>;
        })}
      </Card>;
    })}
    {month === thisMonth && <Card><Copy type="section">Set my monthly limit</Copy><Copy color={colors.subtle}>Limits carry forward. Spending resets on the 1st.</Copy>
      <View style={line}><Chip label="Overall" selected={!category} onPress={() => editAmount('')} />
      {categories.filter((row) => !row.deleted && !row.value.archived).sort((a,b) => a.value.order - b.value.order).map((row) => <Chip key={row.id} label={categoryLabel(row.id,categories)} selected={category === row.id} onPress={() => editAmount(row.id)} />)}</View>
      <Field label="Limit in INR" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" maxLength={12} />
      <ErrorText text={error} /><View style={line}><Button label="Save limit" disabled={busy} onPress={() => { void changeBudget(); }} />
      {selected.some((row) => row.value.owner === ownId && row.value.category === category && row.value.amount > 0) && <Button label="Remove limit" kind="danger" disabled={busy} onPress={() => { void changeBudget(true); }} />}</View>
    </Card>}
  </Frame>;
}

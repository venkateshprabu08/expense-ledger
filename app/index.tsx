import { useState } from 'react';
import { Platform, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Access } from '../src/access.tsx';
import { addCivilDays, billDrafts, budgetWarnings, categoryLabel, effectiveBudgets, isActiveCategory, money, monthName, ofKind, previousMonth, today, totals } from '../src/domain.ts';
import { useLedger } from '../src/ledger.tsx';
import { Button, Card, Chip, Copy, Frame, Glyph, Header, Notice, line, useTheme } from '../src/ui.tsx';

export default function Overview() {
  return <Access><Dashboard /></Access>;
}
function Dashboard() {
  const { colors } = useTheme();
  const { records, member, members, pending, pins, status } = useLedger();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const [person, setPerson] = useState('all');
  const people = members.length ? members : [member!];
  const owners = person === 'all' ? people.map(({ id }) => id) : [person];
  const [month, setMonth] = useState(today().slice(0, 7));
  const entries = ofKind(records, 'entry');
  const categories = ofKind(records, 'category');
  const date = today();
  const due = billDrafts(ofKind(records, 'bill'), entries, member!.id, addCivilDays(date, 7));
  const items = ofKind(records, 'item').filter((row) => !row.deleted && !row.value.archived
    && categories.some((cat) => cat.id === row.value.category && isActiveCategory(cat, categories)));
  const quickAdd = pins.flatMap((id) => items.filter((row) => row.id === id));
  const warnings = budgetWarnings(ofKind(records, 'budget'), entries, month, owners, categories);
  const current = totals(entries, month, owners, categories);
  const previous = totals(entries, previousMonth(month), owners, categories);
  const budgets = effectiveBudgets(ofKind(records, 'budget'), month).filter(({ value }) => value.amount > 0 && !value.category && owners.includes(value.owner));
  const limit = budgets.reduce((sum, row) => sum + row.value.amount, 0);
  const budgetedSpend = totals(entries, month, budgets.map((row) => row.value.owner), categories).spent;
  const change = current.spent - previous.spent;
  const recent = entries.filter(({ value, deleted }) => !deleted && owners.includes(value.owner) && value.date.startsWith(month))
    .sort((a, b) => b.value.date.localeCompare(a.value.date) || b.updatedAt.seconds - a.updatedAt.seconds).slice(0, 6);
  const desktop = Platform.OS === 'web' && width >= 1060;
  const compact = width < 420;
  const categoryRows = [...current.byCategory.entries()].sort((a, b) => b[1] - a[1]);
  const categoryColors = ['#8264E4', '#4294C6', '#CC6F9C', '#4CA99A', '#BD8842', '#8388BD', '#BE746F', '#8B9950'];
  const visibleCategories = categoryRows.slice(0, categoryColors.length);
  const other = categoryRows.slice(categoryColors.length).reduce((sum, [, amount]) => sum + amount, 0);
  const budgetPercent = limit ? Math.round(budgetedSpend / limit * 100) : 0;
  const previousLabel = monthName(previousMonth(month));
  const highestSpend = Math.max(current.spent, previous.spent);
  const stats = [
    { label: 'Income', amount: money(current.income), icon: 'arrow-down-outline', tint: colors.successWash, ink: colors.success },
    { label: 'Budget remaining', amount: limit ? money(limit - budgetedSpend) : 'No limit set', icon: 'wallet-outline', tint: colors.wash, ink: colors.accent },
  ] as const;

  return <Frame>
    <Header title="Monthly overview" detail={monthName(month)}>
      <Button label="Add expense" icon="add" onPress={() => router.push('/entry')} />
    </Header>
    <View style={{ ...line, justifyContent: 'space-between', gap: 10 }}>
      <View style={line}>
        <Chip label="Combined" icon="people-outline" selected={person === 'all'} onPress={() => setPerson('all')} />
        {people.map((item) => <Chip key={item.id} label={item.id === member?.id ? 'Me' : item.name} selected={person === item.id} onPress={() => setPerson(item.id)} />)}
      </View>
      <View style={line}>
        <Chip label="Previous month" icon="chevron-back" onPress={() => setMonth(previousMonth(month))} />
        <Chip label="This month" selected={month === today().slice(0, 7)} onPress={() => setMonth(today().slice(0, 7))} />
      </View>
    </View>
    {(pending.length > 0 || status.includes('Offline') || status.includes('quota')) && <View style={{ gap: 6 }}>
      <Notice>{pending.length ? pending.length + ' waiting for sync or review · ' : ''}{status}</Notice>
      <View style={line}><Button label="View sync status" kind="quiet" icon="sync-outline" onPress={() => router.push({ pathname: '/activity', params: { view: 'sync' } })} /></View>
    </View>}
    {(quickAdd.length > 0 || due.length > 0 || items.length > 0) && <View style={{ flexDirection: desktop ? 'row' : 'column', gap: 12 }}>
      {items.length > 0 && <Card style={{ flex: desktop ? 1 : undefined }}>
        <View style={{ ...line, justifyContent: 'space-between' }}><Copy type="section">Quick add</Copy>
          <Button label={quickAdd.length ? 'Manage pins' : 'Pin saved items'} kind="quiet" icon="pin-outline" onPress={() => router.push({ pathname: '/settings', params: { section: 'item' } })} />
        </View>
        {quickAdd.length > 0 && <View style={line}>{quickAdd.map(({ id, value }) => <Chip key={id} label={value.name} icon="add" onPress={() => router.push({ pathname: '/entry', params: { item: id } })} />)}</View>}
      </Card>}
      {due.length > 0 && <Card style={{ flex: desktop ? 1 : undefined }}>
        <View style={{ ...line, justifyContent: 'space-between' }}><Copy type="section">Bills due soon</Copy>
          <Button label="View bill drafts" kind="quiet" onPress={() => router.push({ pathname: '/activity', params: { view: 'drafts' } })} />
        </View>
        {due.slice(0, 3).map(({ id, bill, billId, due: day }) => <View key={id} style={{ ...line, justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}><Copy type="bold">{bill.name}</Copy><Copy type="small" color={day < date ? colors.danger : colors.subtle}>
            {day < date ? 'Overdue · ' + day : day === date ? 'Due today' : 'Due ' + day}
          </Copy></View>
          <Button label={'Review ' + bill.name} kind="quiet" onPress={() => router.push({ pathname: '/entry', params: { draft: id, bill: billId, due: day } })} />
        </View>)}
      </Card>}
    </View>}

    <View style={{ flexDirection: desktop ? 'row' : 'column', gap: 12, alignItems: 'stretch' }}>
      <View style={{ flex: desktop ? 1.45 : undefined, overflow: 'hidden', backgroundColor: colors.hero, borderRadius: 24, padding: desktop ? 25 : 19, gap: 17 }}>
        <View pointerEvents="none" style={{ position: 'absolute', right: -61, top: -108, width: 255, height: 255, borderRadius: 128, borderWidth: 30, borderColor: colors.heroLine, opacity: 0.42 }} />
        <View pointerEvents="none" style={{ position: 'absolute', right: -29, top: -76, width: 190, height: 190, borderRadius: 95, borderWidth: 1, borderColor: colors.heroLine }} />
        <View style={{ gap: 4 }}>
          <View style={line}>
            <View style={{ width: 32, height: 32, borderRadius: 11, backgroundColor: colors.heroLine, alignItems: 'center', justifyContent: 'center' }}><Glyph name="arrow-up-outline" color={colors.gold} size={19} /></View>
            <Copy type="bold" color={colors.heroMuted}>Total spending</Copy>
          </View>
          <Copy type={compact ? 'title' : 'amount'} color={colors.heroText}>{money(current.spent)}</Copy>
        </View>
        {limit > 0 && <View style={{ gap: 6 }}>
          <Meter percent={budgetPercent} background={colors.heroLine} fill={colors.gold} />
          <Copy type="caption" color={colors.heroMuted}>{budgetPercent}% of {money(limit)} budget used{person === 'all' && budgets.length < people.length ? ' · ' + budgets.length + ' of ' + people.length + ' people with a limit' : ''}</Copy>
        </View>}
      </View>
      <View style={{ flex: desktop ? 1.55 : undefined, flexDirection: width >= 350 ? 'row' : 'column', gap: 10 }}>
        {stats.map((item) => <Card key={item.label} style={{ flex: width >= 350 ? 1 : undefined, padding: compact ? 13 : 17, gap: 9 }}>
          <View style={{ width: 35, height: 35, borderRadius: 12, backgroundColor: item.tint, alignItems: 'center', justifyContent: 'center' }}><Glyph name={item.icon} color={item.ink} size={19} /></View>
          <Copy type="small" color={colors.subtle}>{item.label}</Copy>
          <Copy type={compact ? 'bold' : 'section'}>{item.amount}</Copy>
        </Card>)}
      </View>
    </View>

    {warnings.length > 0 && <Card>
      <Copy type="section">Budget alerts</Copy>
      {warnings.slice(0, 4).map((warning) => <View key={warning.id} style={{ ...line, justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}><Copy type="bold">{people.find(({ id }) => id === warning.owner)?.name ?? 'Member'} · {warning.category ? categoryLabel(warning.category, categories) : 'Overall budget'}</Copy>
          <Copy type="small" color={warning.percent >= 100 ? colors.danger : colors.accent}>{warning.percent}% used · {money(warning.spent)} of {money(warning.amount)}</Copy>
        </View>
        <Button label="See expenses" kind="quiet" icon="arrow-forward-outline" onPress={() => router.push({ pathname: '/activity', params: { budgetOwner: warning.owner, budgetMonth: month, budgetCategory: warning.category } })} />
      </View>)}
      {warnings.length > 4 && <View style={line}><Button label="See all budgets" kind="quiet" onPress={() => router.push('/budgets')} /></View>}
    </Card>}

    <View style={{ flexDirection: desktop ? 'row' : 'column', alignItems: 'flex-start', gap: 14 }}>
      <View style={{ flex: desktop ? 1 : undefined, width: desktop ? undefined : '100%', gap: 14 }}>
        <Card>
          <Copy type="section">Spending by category</Copy>
          {visibleCategories.length ? <>
            <View style={{ height: 14, borderRadius: 9, overflow: 'hidden', flexDirection: 'row' }} accessibilityLabel="Distribution of spending by category">
              {visibleCategories.map(([id, amount], index) => <View key={id} style={{ flex: amount, backgroundColor: categoryColors[index] }} />)}
              {!!other && <View style={{ flex: other, backgroundColor: colors.line }} />}
            </View>
            {visibleCategories.map(([id, amount], index) => <CategoryRow key={id} label={categoryLabel(id, categories)} amount={amount} share={amount / current.spent} color={categoryColors[index]!} />)}
            {!!other && <CategoryRow label="Other" amount={other} share={other / current.spent} color={colors.line} />}
          </> : <Copy color={colors.subtle}>Expenses for this month will appear here.</Copy>}
        </Card>
        <Card>
          <Copy type="section">Month comparison</Copy>
          <Copy type="small" color={colors.subtle}>{change === 0 ? 'Same spending as the previous month' : money(Math.abs(change)) + (change > 0 ? ' more' : ' less') + ' spent than ' + previousLabel}</Copy>
          {([[monthName(month), current.spent, colors.accent], [previousLabel, previous.spent, colors.subtle]] as const).map(([label, spend, color]) => {
            return <View key={label} style={{ gap: 6 }}>
              <View style={{ ...line, justifyContent: 'space-between' }}><Copy type="small">{label}</Copy><Copy type="bold">{money(spend)}</Copy></View>
              <Meter percent={highestSpend ? 100 * spend / highestSpend : 0} background={colors.field} fill={color} />
            </View>;
          })}
        </Card>
      </View>
      <Card style={{ flex: desktop ? 1 : undefined, width: desktop ? undefined : '100%' }}>
        <View style={{ ...line, justifyContent: 'space-between' }}>
          <Copy type="section">Recent activity</Copy>
          <Button label="View activity" kind="quiet" icon="arrow-forward-outline" onPress={() => router.push('/activity')} />
        </View>
        {recent.length ? recent.map((row) => {
          const income = row.value.type === 'income';
          return <View key={row.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: colors.line, paddingTop: 11 }}>
            <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: income ? colors.successWash : colors.wash, alignItems: 'center', justifyContent: 'center' }}>
              <Glyph name={income ? 'arrow-down-outline' : 'arrow-up-outline'} color={income ? colors.success : colors.accent} size={17} />
            </View>
            <View style={{ flex: 1 }}>
              <Copy type="bold" lines={1}>{row.value.note || (income ? 'Salary' : categoryLabel(row.value.category, categories))}</Copy>
              <Copy type="caption" color={colors.subtle} lines={1}>{row.value.date} · {people.find((item) => item.id === row.value.owner)?.name ?? 'Member'}</Copy>
            </View>
            <Copy type="bold" color={income ? colors.success : undefined}>{income ? '+' : '−'}{money(row.value.amount)}</Copy>
          </View>;
        }) : <Copy color={colors.subtle}>There are no entries for this month yet.</Copy>}
      </Card>
    </View>
  </Frame>;
}

function Meter({ percent, background, fill }: { percent: number; background: string; fill: string }) {
  return <View style={{ height: 7, borderRadius: 9, overflow: 'hidden', backgroundColor: background }}>
    <View style={{ height: '100%', width: `${Math.min(percent, 100)}%`, backgroundColor: fill, borderRadius: 9 }} />
  </View>;
}

function CategoryRow({ label, amount, share, color }: { label: string; amount: number; share: number; color: string }) {
  const { colors } = useTheme();
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color }} />
    <View style={{ flex: 1 }}><Copy type="small">{label}</Copy></View>
    <Copy type="caption" color={colors.subtle}>{Math.round(share * 100)}%</Copy>
    <Copy type="bold">{money(amount)}</Copy>
  </View>;
}

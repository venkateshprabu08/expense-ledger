import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Access } from '../src/access.tsx';
import { addCivilDays, billDrafts, categoryLabel, expenseForCategory, isDate, money, monthName, ofKind, reportingCategory, today } from '../src/domain.ts';
import { useLedger } from '../src/ledger.tsx';
import { Button, Card, Chip, Copy, ErrorText, Field, Frame, Glyph, Header, Notice, line, useTheme } from '../src/ui.tsx';

export default function ActivityScreen() {
  const { view, budgetOwner, budgetMonth, budgetCategory } = useLocalSearchParams<{ view?: string; budgetOwner?: string; budgetMonth?: string; budgetCategory?: string }>();
  const budget = budgetOwner && budgetMonth && isDate(budgetMonth + '-01') ? { owner: budgetOwner, month: budgetMonth, category: budgetCategory ?? '' } : undefined;
  return <Access><Activity key={JSON.stringify([view, budget])} initialMode={view === 'sync' || view === 'drafts' ? view : 'entries'} budget={budget} /></Access>;
}
function Activity({ initialMode, budget }: { initialMode: string; budget?: { owner: string; month: string; category: string } }) {
  const ledger = useLedger();
  const router = useRouter();
  const { colors } = useTheme();
  const [mode, setMode] = useState(initialMode);
  const [owner, setOwner] = useState('all');
  const [tag, setTag] = useState('');
  const [filter, setFilter] = useState('');
  const [since, setSince] = useState('');
  const [until, setUntil] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState('');
  const [undo, setUndo] = useState('');
  const [scoped, setScoped] = useState(!!budget);
  const entries = ofKind(ledger.records, 'entry');
  const categories = ofKind(ledger.records, 'category');
  const date = today();
  const drafts = billDrafts(ofKind(ledger.records, 'bill'), entries, ledger.member!.id, addCivilDays(date, 7));
  const spending = scoped ? budget : undefined;
  const budgetMatches = spending?.category ? new Set([...new Set(entries.map((row) => row.value.category))].filter((id) =>
    expenseForCategory(new Map([[reportingCategory(id, categories), 1]]), spending.category, categories) > 0)) : null;
  const pendingById = new Map(ledger.pending.map((item) => [item.proposed.id, item]));
  const visible = entries.filter((row) => row.deleted === (mode === 'trash')
    && (owner === 'all' || row.value.owner === owner)
    && (!spending || (row.value.type === 'expense' && row.value.owner === spending.owner && row.value.date.startsWith(spending.month + '-')))
    && (!budgetMatches || budgetMatches.has(row.value.category))
    && (!tag || row.value.category === tag)
    && (!isDate(since) || row.value.date >= since)
    && (!isDate(until) || row.value.date <= until)
    && (!filter.trim() || [row.value.note, categoryLabel(row.value.category, categories), row.value.type, row.value.date].join(' ').toLowerCase().includes(filter.trim().toLowerCase())))
    .sort((a,b) => b.value.date.localeCompare(a.value.date) || b.updatedAt.seconds - a.updatedAt.seconds);
  const run = async (action: () => Promise<void>) => {
    setError('');
    try { await action(); } catch (problem) { setError((problem as Error).message); }
  };
  return <Frame stickyFooter footer={undo ? <View style={line}>
    <View style={{ flex: 1 }}><Copy type="small">Entry moved to Trash</Copy></View>
    <Button label="Undo" icon="arrow-undo-outline" kind="quiet" onPress={() => { void run(async () => { await ledger.undoDelete(undo); setUndo(''); }); }} />
    <Button label="Dismiss" kind="quiet" onPress={() => setUndo('')} />
  </View> : undefined}>
    <Header title="Activity"><Button label="Add expense" icon="add" onPress={() => router.push('/entry')} /></Header>
    <View style={line}>
      <Chip label="Entries" icon="list-outline" selected={mode === 'entries'} onPress={() => setMode('entries')} />
      <Chip label={drafts.length ? 'Bill drafts (' + drafts.length + ')' : 'Bill drafts'} icon="receipt-outline" selected={mode === 'drafts'} onPress={() => setMode('drafts')} />
      <Chip label="Trash" icon="trash-outline" selected={mode === 'trash'} onPress={() => setMode('trash')} />
      <Chip label={ledger.pending.length ? 'Sync (' + ledger.pending.length + ')' : 'Sync'} icon="sync-outline" selected={mode === 'sync'} onPress={() => setMode('sync')} />
    </View>
    <ErrorText text={error} />
    {(mode === 'entries' || mode === 'trash') && <>
      <Card>
        {spending && <View style={line}>
          <Copy type="bold">{ledger.members.find(({ id }) => id === spending.owner)?.name ?? (spending.owner === ledger.member?.id ? 'Me' : 'Member')} · {monthName(spending.month)} · {spending.category ? categoryLabel(spending.category, categories) : 'Overall budget'}</Copy>
          <Button label="Clear budget filter" kind="quiet" onPress={() => { setScoped(false); setPage(1); }} />
        </View>}
        <Field label="Search" placeholder="Category, note or date" value={filter} onChangeText={(text) => { setPage(1); setFilter(text); }} />
        <View style={line}>{!spending && <><Chip label="Both people" selected={owner === 'all'} onPress={() => { setOwner('all'); setPage(1); }} />
          {(ledger.members.length ? ledger.members : [ledger.member!]).map((item) => <Chip key={item.id} label={item.id === ledger.member?.id ? 'Me' : item.name} selected={owner === item.id} onPress={() => { setOwner(item.id); setPage(1); }}/>)}
        </>}
          <Chip label="Date and category filters" selected={showFilters} onPress={() => setShowFilters(!showFilters)} /></View>
        {showFilters && <><Field label="From (YYYY-MM-DD)" value={since} onChangeText={(value) => { setSince(value); setPage(1); }} />
          <Field label="To (YYYY-MM-DD)" value={until} onChangeText={(value) => { setUntil(value); setPage(1); }} />
          <View style={line}><Chip label="All categories" selected={!tag} onPress={() => setTag('')} />
            {categories.map((item) => <Chip key={item.id} label={categoryLabel(item.id, categories)} selected={tag === item.id} onPress={() => { setTag(item.id); setPage(1); }} />)}</View></>}
      </Card>
      <Card>
        {visible.slice(0, 30 * page).map((row) => {
          const own = row.value.owner === ledger.member?.id;
          const income = row.value.type === 'income';
          const awaiting = pendingById.get(row.id);
          const attention = !!(awaiting?.conflict || awaiting?.failure);
          const syncSample = ledger.status === 'Sample data';
          return <View key={row.id} style={{ paddingBottom: 10, borderBottomWidth: 1, borderColor: colors.line, gap: 7 }}>
            <View style={{ ...line, justifyContent: 'space-between' }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: income ? colors.successWash : colors.wash }}>
                <Glyph name={income ? 'arrow-down-outline' : 'arrow-up-outline'} size={18} color={income ? colors.success : colors.accent} />
              </View>
              <View style={{ flex: 1 }}><Copy type="bold">{income ? 'Income' : categoryLabel(row.value.category, categories)}</Copy>
                <Copy type="small" color={colors.subtle}>{row.value.date} · {own ? 'Me' : ledger.members.find((item) => item.id === row.value.owner)?.name ?? 'Partner'}</Copy></View>
              <Copy type="bold" color={income ? colors.success : undefined}>{income ? '+' : '−'}{money(row.value.amount)}</Copy>
            </View>
            {!!row.value.note && <Copy type="small">{row.value.note}</Copy>}
            {!syncSample && <Copy type="caption" color={attention ? colors.danger : awaiting ? colors.accent : colors.success}>
              {attention ? 'Needs attention' : awaiting ? 'Saved on this device' : 'Synced'}
            </Copy>}
            {own && (!awaiting || (row.deleted && !attention)) && <View style={line}>
              {row.deleted ? <Button label="Restore" kind="quiet" onPress={() => { void run(async () => { await ledger.undoDelete(row.id); if (undo === row.id) setUndo(''); }); }} />
                : deleting === row.id ? <>
                  <Button label="Move to Trash" kind="danger" onPress={() => { void run(async () => { await ledger.change({ id: row.id, value: row.value, deleted: true }); setDeleting(''); setUndo(row.id); }); }} />
                  <Button label="Cancel" kind="quiet" onPress={() => setDeleting('')} />
                </> : <>
                  <Button label="Edit" kind="quiet" onPress={() => router.push({ pathname: '/entry', params: { id: row.id } })} />
                  <Button label="Delete" kind="danger" onPress={() => setDeleting(row.id)} />
                </>}
            </View>}
          </View>;
        })}
        {!visible.length && <Copy color={colors.subtle}>{mode === 'trash' ? 'Trash is empty.' : 'No matching entries.'}</Copy>}
        {visible.length > page * 30 && <Button label="Show more" kind="quiet" onPress={() => setPage(page + 1)} />}
      </Card>
    </>}
    {mode === 'drafts' && <Card><Copy type="section">Upcoming and overdue bills</Copy>
      {drafts.length ? drafts.slice(0, page * 30).map(({ id, bill, billId, due }) => <View key={id} style={{ ...line, justifyContent: 'space-between' }}>
        <View><Copy type="bold">{bill.name}</Copy><Copy type="small" color={due < date ? colors.danger : colors.subtle}>{due < date ? 'Overdue · ' : 'Due '}{due}</Copy></View>
        <Button label="Review draft" kind="quiet" onPress={() => router.push({ pathname: '/entry', params: { draft: id, bill: billId, due } })} />
      </View>) : <Copy color={colors.subtle}>No overdue bills or bills due in the next seven days.</Copy>}
      {drafts.length > page * 30 && <Button label="Show more" kind="quiet" onPress={() => setPage(page + 1)} />}
    </Card>}
    {mode === 'sync' && <Card><Copy type="section">Sync status</Copy><Notice>{ledger.status}</Notice>
      <View style={line}><Button label="Retry sync" kind="quiet" icon="sync-outline" onPress={ledger.retry} /></View>
      {!ledger.pending.length && <Copy color={colors.subtle}>No changes waiting to sync.</Copy>}
      {ledger.pending.map((item) => <View key={item.id} style={{ gap: 8 }}>
        <Copy type="bold">{item.proposed.value.kind === 'entry' ? item.proposed.value.date + ' · ' + money(item.proposed.value.amount) : item.proposed.value.kind}</Copy>
        <Copy type="caption" color={item.conflict || item.failure ? colors.danger : colors.accent}>{item.conflict || item.failure ? 'Needs attention' : item.undoOperation ? 'Undo saved on this device' : 'Saved on this device'}</Copy>
        {item.conflict ? <>
          <Notice>{item.conflict.value.kind === 'entry' ? 'Other device: ' + item.conflict.value.date + ' · ' + money(item.conflict.value.amount) + (item.conflict.value.note ? ' · ' + item.conflict.value.note : '') : 'Changed on another device.'}{item.conflict.deleted ? ' · In Trash' : ''}</Notice>
          <View style={line}><Button label="Use my change" onPress={() => { void run(() => ledger.resolve(item.proposed.id, true)); }} />
            <Button label="Keep synced version" kind="quiet" onPress={() => { void run(() => ledger.resolve(item.proposed.id, false)); }} /></View>
        </> : item.failure ? <><Notice>{item.failure}</Notice><View style={line}><Button label="Retry this change" onPress={() => { void run(() => ledger.resolve(item.proposed.id, true)); }} /><Button label="Discard this change" kind="danger" onPress={() => { void run(() => ledger.resolve(item.proposed.id, false)); }} /></View></> : <Copy color={colors.subtle}>Saved on this device. Waiting to sync.</Copy>}
      </View>)}
    </Card>}
  </Frame>;
}

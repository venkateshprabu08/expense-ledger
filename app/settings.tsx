import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Access } from '../src/access.tsx';
import { backupNow, watchBackupHealth } from '../src/backup-request.ts';
import type { BackupHealth } from '../src/backup-request.ts';
import { categoryLabel, isDate, ofKind, parseAmount, reportingCategory, STARTER_CATEGORIES, today } from '../src/domain.ts';
import type { Bill, Category, Data, Item, RecordOf } from '../src/domain.ts';
import { useLedger } from '../src/ledger.tsx';
import { saveCsv } from '../src/save-csv';
import { transactionsCsv } from '../src/transactions-csv.ts';
import { Button, Card, Chip, Copy, ErrorText, Field, Frame, Header, Notice, line, useTheme } from '../src/ui.tsx';

type Tab = 'category' | 'item' | 'bill' | 'appearance' | 'workspace';
type ConfigRecord = RecordOf<Category | Item | Bill>;
const labels = { category: 'Categories', appearance: 'Appearance', item: 'Saved items', bill: 'Bill schedules', workspace: 'Workspace' };
const themes = [
  { value: 'light', label: 'Light', icon: 'sunny-outline' },
  { value: 'dark', label: 'Dark', icon: 'moon-outline' },
  { value: 'system', label: 'Follow device', icon: 'phone-portrait-outline' },
] as const;

export default function SettingsScreen() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  return <Access><Settings key={section ?? 'default'} initialTab={section === 'item' ? 'item' : 'category'} /></Access>;
}
function Settings({ initialTab }: { initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [edit, setEdit] = useState<ConfigRecord | 'new' | null>(null);
  const [merging, setMerging] = useState<RecordOf<Category> | null>(null);
  const [target, setTarget] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const { colors, preference, setPreference } = useTheme();
  const ledger = useLedger();
  const { records, member, change } = ledger;
  const [health, setHealth] = useState<BackupHealth>();
  const lastBackup = typeof health === 'object' ? health : undefined;
  const reportUrl = lastBackup?.reportUrl;
  const folderUrl = lastBackup?.folderUrl;
  useEffect(() => {
    if (member?.role === 'owner' && tab === 'workspace') return watchBackupHealth(setHealth);
  }, [member?.role, tab]);
  const allCategories = ofKind(records, 'category');
  const ordered = (rows: RecordOf<Category | Item>[]) => rows.sort((a,b) => a.value.order - b.value.order || a.value.name.localeCompare(b.value.name));
  const rows: ConfigRecord[] = tab === 'category' ? ordered(allCategories) : tab === 'item' ? ordered(ofKind(records, 'item'))
    : tab === 'bill' ? ofKind(records,'bill').filter((row) => row.value.owner === member?.id).sort((a,b) => a.value.day - b.value.day) : [];
  const perform = async (fn: () => Promise<void>) => {
    setBusy(true); setError(''); setMessage('');
    try { await fn(); } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };
  const choose = (value: Tab) => { setTab(value); setEdit(null); setMerging(null); setError(''); setMessage(''); };
  return <Frame>
    <Header title="Settings" />
    <View style={line}>{(Object.keys(labels) as Tab[]).map((item) => <Chip key={item} label={labels[item]} selected={tab === item} onPress={() => choose(item)} />)}</View>
    <ErrorText text={error} />
    {message && <Notice>{message}</Notice>}
    {tab === 'appearance' ? <Card>
      <Copy type="section">App theme</Copy>
      <View style={line}>{themes.map(({ value, label, icon }) => <Chip key={value} label={label} icon={icon} selected={preference === value} onPress={() => setPreference(value)} />)}</View>
    </Card> : tab === 'workspace' ? <>
      {member?.role === 'owner' && <Card><Copy type="section">Google Drive</Copy>
        <Copy color={colors.subtle}>The Sheet lists synced transactions and monthly summaries. Weekly backups are kept separately.</Copy>
        <Notice>{lastBackup ? 'Last verified backup · ' + new Intl.DateTimeFormat('en-IN', {
          dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
        }).format(lastBackup.time) + ' IST · ' + (lastBackup.kind === 'weekly' ? 'Weekly' : 'Manual')
          : health === 'awaiting' ? 'Waiting for the first verified backup status.'
          : health === 'unavailable' ? 'Backup status is unavailable right now.'
          : health === 'sample' ? 'Backup status is unavailable in the sample workspace.' : 'Checking backup status…'}</Notice>
        {reportUrl && <Button label="Open Google Sheet" kind="quiet" icon="open-outline" onPress={() => { void perform(() => Linking.openURL(reportUrl)); }} />}
        {folderUrl && <Button label="Open backup folder" kind="quiet" icon="folder-outline" onPress={() => { void perform(() => Linking.openURL(folderUrl)); }} />}
        <Button label="Back up now" icon="cloud-upload-outline" disabled={busy || !lastBackup} onPress={() => { void perform(async () => {
          await backupNow(member.id);
          setMessage('Backup requested. It will appear in Drive after the next scheduled check.');
        }); }} />
      </Card>}
      {member?.role === 'owner' && <Card>
        <Copy type="section">Export transactions</Copy>
        <Copy color={colors.subtle}>Download synced transactions as a CSV file. The file excludes notes and Trash.</Copy>
        <View style={line}><Button label="Export CSV" icon="download-outline" disabled={busy} onPress={() => { void perform(async () => {
          const entries = ofKind(ledger.syncedRecords, 'entry');
          if (!entries.some((row) => !row.deleted)) throw new Error('There are no synced transactions to export.');
          const contents = transactionsCsv(entries, ofKind(ledger.syncedRecords, 'category'), ledger.members.length ? ledger.members : [member]);
          if (await saveCsv('expense-ledger-' + today() + '.csv', contents)) setMessage('CSV export saved.');
        }); }} /></View>
      </Card>}
      <Card><Copy type="section">Account</Copy><Copy>{member?.name}</Copy><Copy color={colors.subtle}>{ledger.identity?.email}</Copy>
        <Button label="Sign out" kind="quiet" disabled={busy || !ledger.identity} onPress={() => { void perform(ledger.signOut); }} />
      </Card>
    </> : <>
      {edit ? <Editor key={edit === 'new' ? 'new' : edit.id} tab={tab} entry={edit === 'new' ? undefined : edit} close={() => setEdit(null)} /> :
        <Button label={tab === 'category' ? 'Add category' : tab === 'item' ? 'Add saved item' : 'Add bill schedule'} icon="add" onPress={() => setEdit('new')} />}
      {merging && <Card>
        <Copy type="section">{'Merge ' + merging.value.name}</Copy>
        <Copy color={colors.subtle}>Past expenses keep their original category. Reports group them under the selected category.</Copy>
        <View style={line}>{allCategories.filter((row) => row.id !== merging.id && !row.deleted && !row.value.archived && !row.value.mergedInto
          && row.value.parent !== merging.id && reportingCategory(row.id, allCategories) !== merging.id)
          .map((row) => <Chip key={row.id} label={categoryLabel(row.id, allCategories)} selected={target === row.id} onPress={() => setTarget(row.id)} />)}</View>
        <View style={line}><Button label="Merge category" disabled={busy || !target} onPress={() => { void perform(async () => {
          await change({ id: merging.id, value: { ...merging.value, archived: true, mergedInto: target } });
          setMerging(null);
        }); }} /><Button label="Cancel" kind="quiet" onPress={() => setMerging(null)} /></View>
      </Card>}
      <Card>
        {rows.filter((row) => !row.deleted).map((row, index) => <View key={row.id} style={{ gap: 7, paddingBottom: 11, borderBottomWidth: 1, borderColor: colors.line }}>
          <Copy type="bold">{tab === 'category' ? categoryLabel(row.id, allCategories) : row.value.name}</Copy>
          <Copy type="small" color={colors.subtle}>{row.value.archived ? 'Archived' : row.value.kind === 'item' ? categoryLabel(row.value.category, allCategories)
            : row.value.kind === 'bill' ? 'Monthly · day ' + row.value.day : row.value.parent ? 'Subcategory' : 'Category'}</Copy>
          <View style={line}>
            <Button label="Edit" kind="quiet" disabled={busy} onPress={() => { setEdit(row); setMerging(null); }} />
            <Button label={row.value.archived ? 'Restore' : 'Archive'} kind="quiet" disabled={busy} onPress={() => { void perform(() => change({
              id: row.id,
              value: row.value.kind === 'category' ? { ...row.value, archived: !row.value.archived, mergedInto: '' } : { ...row.value, archived: !row.value.archived },
            })); }} />
            {row.value.kind === 'item' && (!row.value.archived || ledger.pins.includes(row.id)) && <Button label={ledger.pins.includes(row.id) ? 'Unpin from Overview' : 'Pin to Overview'}
              icon={ledger.pins.includes(row.id) ? 'pin' : 'pin-outline'} kind="quiet" disabled={busy}
              onPress={() => { void perform(() => ledger.togglePin(row.id)); }} />}
            {row.value.kind !== 'bill' && index > 0 && <Button label="Move earlier" kind="quiet" disabled={busy} onPress={() => { void perform(async () => {
              const previous = rows[index - 1];
              if (row.value.kind === 'bill' || previous.value.kind === 'bill') return;
              const currentOrder = row.value.order;
              const previousOrder = previous.value.order;
              if (previousOrder === currentOrder) {
                await change({ id: previous.id, value: { ...previous.value, order: previousOrder + 1 } });
              } else {
                await change({ id: previous.id, value: { ...previous.value, order: currentOrder } });
                await change({ id: row.id, value: { ...row.value, order: previousOrder } });
              }
            }); }} />}
            {row.value.kind === 'category' && !row.value.archived && <Button label="Merge" kind="quiet" disabled={busy} onPress={() => {
              setTarget(''); setMerging(row as RecordOf<Category>); setEdit(null);
            }} />}
          </View>
        </View>)}
        {tab === 'category' && !allCategories.length && member?.role === 'owner' &&
          <Button label="Add starter categories" kind="quiet" disabled={busy} onPress={() => { void perform(async () => {
            for (const [order, [id, [name, parent]]] of Object.entries(STARTER_CATEGORIES).entries()) {
              await change({ id, value: { kind: 'category', name, parent, order, archived: false, mergedInto: '' } });
            }
          }); }} />}
        {!rows.length && <Copy color={colors.subtle}>{tab === 'category' ? 'No categories yet.' : tab === 'item' ? 'No saved items yet.' : 'No recurring bill schedules yet.'}</Copy>}
      </Card>
    </>}
  </Frame>;
}

function Editor({ tab, entry, close }: { tab: Exclude<Tab, 'appearance' | 'workspace'>; entry?: ConfigRecord; close(): void }) {
  const { records, member, change } = useLedger();
  const saved = entry?.value;
  const [name, setName] = useState(saved?.name ?? '');
  const [category, setCategory] = useState(saved?.kind === 'category' ? saved.parent : saved?.category ?? '');
  const [amount, setAmount] = useState(saved && 'amount' in saved && saved.amount ? String(saved.amount / 100) : '');
  const [day, setDay] = useState(saved?.kind === 'bill' ? String(saved.day) : '1');
  const [start, setStart] = useState(saved?.kind === 'bill' ? saved.start : today());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const categories = ofKind(records, 'category');
  const hasChildren = entry?.id && categories.some((row) => row.value.parent === entry.id);
  const available = categories.filter((row) => !row.deleted && (row.id === category || (!row.value.archived && !row.value.mergedInto))
    && (tab !== 'category' || (!row.value.parent && row.id !== entry?.id && !hasChildren)));
  async function commit() {
    setError('');
    if (!name.trim()) { setError('Enter a name.'); return; }
    if (tab !== 'category' && !category) { setError('Choose a category.'); return; }
    const order = saved && 'order' in saved ? saved.order
      : Math.max(-1,...records.flatMap((row) => row.value.kind === tab && 'order' in row.value ? [row.value.order] : [])) + 1;
    const parsed = amount.trim() ? parseAmount(amount) : 0;
    if (tab !== 'category' && parsed === undefined) { setError('Enter a valid INR amount or leave it empty.'); return; }
    if (tab === 'bill' && (!/^\d{1,2}$/.test(day) || Number(day) < 1 || Number(day) > 31 || !isDate(start))) {
      setError('Use a day from 1 to 31 and a valid start date.'); return;
    }
    const common = { name: name.trim(), archived: saved?.archived ?? false };
    let value: Data;
    if (tab === 'category') value = { ...common, kind: tab, parent: category, order, mergedInto: saved?.kind === 'category' ? saved.mergedInto : '' };
    else if (tab === 'item') value = { ...common, kind: tab, order, category, amount: parsed! };
    else value = { ...common, kind: tab, owner: member!.id, category, amount: parsed!, day: Number(day), start };
    setBusy(true);
    try { await change({ id: entry?.id, value }); close(); }
    catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }
  return <Card><Copy type="section">{entry ? 'Edit ' : 'New '}{tab === 'bill' ? 'bill schedule' : tab === 'item' ? 'saved item' : 'category'}</Copy>
    <Field label="Name" value={name} onChangeText={setName} autoCapitalize="sentences" maxLength={80} />
    <Copy type="bold">{tab === 'category' ? 'Parent category' : 'Category'}</Copy>
    <View style={line}>{tab === 'category' && <Chip label="Top level" selected={!category} onPress={() => setCategory('')} />}
      {available.map((row) => <Chip key={row.id} label={categoryLabel(row.id,categories)} selected={category === row.id} onPress={() => setCategory(row.id)} />)}</View>
    {tab !== 'category' && <Field label="Default amount (optional)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" maxLength={12} />}
    {tab === 'bill' && <><Field label="Day of the month" value={day} onChangeText={setDay} keyboardType="number-pad" maxLength={2} />
      <Field label="Starts on (YYYY-MM-DD)" value={start} onChangeText={setStart} maxLength={10} /></>}
    <ErrorText text={error} />
    <View style={line}><Button label="Save" disabled={busy} onPress={() => { void commit(); }} /><Button label="Cancel" kind="quiet" onPress={close} /></View>
  </Card>;
}

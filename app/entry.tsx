import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Access } from '../src/access.tsx';
import { categoryLabel, isActiveCategory, isDate, money, ofKind, parseAmount, possibleDuplicate, today } from '../src/domain.ts';
import type { EntryType, RecordOf, Entry } from '../src/domain.ts';
import { useLedger } from '../src/ledger.tsx';
import { Button, Card, Chip, Copy, ErrorText, Field, Frame, Header, Notice, line, useTheme } from '../src/ui.tsx';

export default function EntryScreen() {
  const { id, draft, bill, due, item } = useLocalSearchParams<{ id?: string; draft?: string; bill?: string; due?: string; item?: string }>();
  const { records, member } = useLedger();
  const existing = id ? ofKind(records, 'entry').find((row) => row.id === id) : undefined;
  return <Access>{id && (!existing || existing.deleted || existing.value.owner !== member?.id)
    ? <Frame form><Notice>Only the owner can edit this entry.</Notice><Close /></Frame>
    : <EntryForm key={id ?? draft ?? item ?? 'new'} existing={existing} draft={draft} bill={bill} due={due} item={item} />}</Access>;
}

function Close() {
  const router = useRouter();
  return <Button label="Close" kind="quiet" icon="close-outline" onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />;
}

function EntryForm({ existing, draft, bill, due, item }: { existing?: RecordOf<Entry>; draft?: string; bill?: string; due?: string; item?: string }) {
  const { colors } = useTheme();
  const { records, member, change } = useLedger();
  const router = useRouter();
  const allCategories = ofKind(records, 'category');
  const usable = allCategories.filter((row) => isActiveCategory(row, allCategories));
  const templateRow = bill ? ofKind(records, 'bill').find((row) => row.id === bill && !row.deleted && !row.value.archived && row.value.owner === member?.id) : undefined;
  const template = templateRow?.value;
  const items = ofKind(records, 'item').filter((row) => !row.deleted && !row.value.archived && usable.some((cat) => row.value.category === cat.id));
  const quick = items.find((row) => row.id === item)?.value;
  const original = existing?.value;
  const initialAmount = original?.amount ?? template?.amount ?? quick?.amount;
  const [type, setType] = useState<EntryType>(original?.type ?? 'expense');
  const [amount, setAmount] = useState(initialAmount ? String(initialAmount / 100) : '');
  const [date, setDate] = useState(original?.date ?? due ?? today());
  const [category, setCategory] = useState(original?.category ?? template?.category ?? quick?.category ?? '');
  const [note, setNote] = useState(original?.note ?? template?.name ?? quick?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const categories = allCategories.filter((row) => row.id === category || usable.includes(row));
  const [warning, setWarning] = useState<{ key: string; more: boolean; row: RecordOf<Entry> }>();
  const duplicateKey = JSON.stringify([type, parseAmount(amount), date, category]);
  const duplicate = warning?.key === duplicateKey ? warning : undefined;
  const save = async (more: boolean, allowDuplicate = false) => {
    if (busy) return;
    const parsed = parseAmount(amount);
    if (!parsed) { setError('Enter a positive INR amount with up to two decimal places.'); return; }
    if (!isDate(date)) { setError('Use a valid date in YYYY-MM-DD format.'); return; }
    if (type === 'expense' && !category) { setError('Choose a category.'); return; }
    if (draft && (!template || !bill || !due || !isDate(due) || draft !== 'occurrence_' + bill + '_' + due.slice(0, 7))) { setError('That recurring draft is unavailable.'); return; }
    const entries = ofKind(records, 'entry');
    if (draft && entries.some((row) => row.id === draft)) { setError('That bill has already been recorded.'); return; }
    if (type === 'expense' && !allowDuplicate) {
      const match = possibleDuplicate(entries, { owner: member!.id, category, amount: parsed, date }, allCategories, existing?.id);
      if (match) { setError(''); setWarning({ key: duplicateKey, more, row: match }); return; }
    }
    setWarning(undefined);
    setBusy(true);
    setError('');
    try {
      await change({ id: existing?.id ?? draft, value: {
        kind: 'entry', owner: member!.id, type, amount: parsed, date, category: type === 'income' ? '' : category,
        note: note.trim(), recurringId: original?.recurringId ?? (template ? bill! : ''),
      } });
      if (more) {
        setAmount('');
        setNote('');
        setSaved(true);
      } else if (router.canGoBack()) router.back();
      else router.replace('/activity');
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };
  return <Frame form footer={<View style={{ gap: 7 }}>
    <ErrorText text={error} />
    {duplicate ? <>
      <Notice>{'Possible duplicate · ' + money(duplicate.row.value.amount) + ' on ' + duplicate.row.value.date + ' · ' + (duplicate.row.value.note || categoryLabel(duplicate.row.value.category, allCategories))}</Notice>
      <View style={line}>
        <Button label="Save anyway" disabled={busy} onPress={() => { void save(duplicate.more, true); }} />
        <Button label="Go back to editing" disabled={busy} kind="quiet" onPress={() => setWarning(undefined)} />
      </View>
    </> : <View style={line}>
      <Button label={draft ? 'Confirm expense' : 'Save entry'} disabled={busy} icon="checkmark" onPress={() => { void save(false); }} />
      {!draft && !existing && <Button label="Save and add another" icon="add-circle-outline" kind="quiet" disabled={busy} onPress={() => { void save(true); }} />}
    </View>}
  </View>}>
    <Header title={existing ? 'Edit entry' : draft ? 'Confirm bill' : 'Add entry'}><Close /></Header>
    {saved && <Notice>Entry saved. Add the next one using the same date.</Notice>}
    {!draft && !original?.recurringId && <View style={line}>
      <Chip label="Expense" icon="arrow-up-outline" selected={type === 'expense'} onPress={() => setType('expense')} />
      <Chip label="Income" icon="arrow-down-outline" selected={type === 'income'} onPress={() => setType('income')} />
    </View>}
    <Card style={{ backgroundColor: colors.wash, borderColor: colors.wash }}>
      <View style={{ justifyContent: 'center' }}>
        <Field label="Amount in INR" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" maxLength={12}
          style={{ minHeight: 72, paddingLeft: 47, backgroundColor: colors.panel, fontSize: 33, fontWeight: '700' }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 15, bottom: 21 }}><Copy type="section" color={colors.accent}>₹</Copy></View>
      </View>
    </Card>
    <Card>
      <Field label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" maxLength={10} />
      {type === 'expense' && <>
        {!existing && !draft && items.length > 0 && <View style={{ gap: 6 }}><Copy type="bold">Saved items</Copy>
          <View style={line}>{items.sort((a,b) => a.value.order - b.value.order).map((item) => <Chip key={item.id} label={item.value.name} onPress={() => {
            setCategory(item.value.category);
            setNote(item.value.name);
            if (item.value.amount) setAmount(String(item.value.amount / 100));
          }} />)}</View></View>}
        <View style={{ gap: 6 }}><Copy type="bold">Category</Copy>
          <View style={line}>{categories.sort((a,b) => a.value.order - b.value.order).map((item) => <Chip key={item.id} label={categoryLabel(item.id, allCategories)} selected={category === item.id} onPress={() => setCategory(item.id)} />)}</View>
          {!categories.length && <Notice>Add a category in Settings before recording an expense.</Notice>}
        </View>
      </>}
      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={500} autoCapitalize="sentences" multiline style={{ minHeight: 76, textAlignVertical: 'top' }} />
    </Card>
  </Frame>;
}

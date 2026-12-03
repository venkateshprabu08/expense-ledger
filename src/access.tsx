import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useLedger } from './ledger.tsx';
import { demo, firebaseConfig } from './config.ts';
import { Brand, Button, Card, Copy, ErrorText, Frame, Glyph, Notice, useTheme } from './ui.tsx';

export function Access({ children }: { children: React.ReactNode }) {
  const ledger = useLedger();
  const { colors } = useTheme();
  const router = useRouter();
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  if (ledger.member && ledger.ready) return children;
  const perform = async (action: () => Promise<void>) => {
    setWorking(true);
    setError('');
    try { await action(); } catch (problem) { setError((problem as Error).message); } finally { setWorking(false); }
  };
  return <Frame form><View style={{ marginTop: 36, gap: 15 }}>
    <Brand />
    {!ledger.loading && !ledger.identity && !demo && <View style={{ backgroundColor: colors.hero, padding: 24, borderRadius: 24, gap: 12 }}>
      <Glyph name="wallet-outline" color={colors.gold} size={29} />
      <Copy type="display" color={colors.heroText}>Your finances, together</Copy>
      <Copy color={colors.heroMuted}>Track household spending and keep an eye on both budgets.</Copy>
    </View>}
    <Card style={{ padding: 26 }}>
      {ledger.loading || demo ? <Copy type="title">Opening your workspace…</Copy> : ledger.identity ? <>
        <Copy type="title">{ledger.member ? 'Opening your workspace' : 'Workspace access required'}</Copy>
        <Copy color={colors.subtle}>{ledger.member ? ledger.status : 'Ask the workspace maintainer to authorise this Google account.'}</Copy>
        {!ledger.member && <Notice>{'Account ID ' + ledger.identity.uid}</Notice>}
        <Button label="Sign out" kind="quiet" disabled={working} onPress={() => { void perform(ledger.signOut); }} />
      </> : <>
        <Copy type="section">Sign in</Copy>
        {firebaseConfig ? <Button label={working ? 'Signing in…' : 'Continue with Google'} icon="logo-google" disabled={working}
          onPress={() => { void perform(ledger.signIn); }} /> : <Notice>This build needs its Firebase configuration before it can connect to a workspace.</Notice>}
      </>}
      <ErrorText text={error} />
      {!ledger.loading && router.canGoBack() && <Button label="Back to overview" kind="quiet" onPress={() => router.replace('/')} />}
    </Card>
  </View></Frame>;
}

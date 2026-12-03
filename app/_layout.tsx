import { useEffect } from 'react';
import { AppState, BackHandler, Platform, ToastAndroid } from 'react-native';
import { Stack, useNavigationContainerRef, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { createAndroidBackHandler } from '../src/android-back.ts';
import { LedgerProvider } from '../src/ledger.tsx';
import { ThemeProvider, useTheme } from '../src/ui.tsx';

export default function Layout() {
  return <ThemeProvider><LedgerProvider><Screens /></LedgerProvider></ThemeProvider>;
}

function Screens() {
  const { colors, isDark } = useTheme();
  const navigation = useNavigationContainerRef();
  const router = useRouter();
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const isOverview = () => (navigation.getCurrentRoute() as { name: string } | undefined)?.name === 'index';
    const back = createAndroidBackHandler({
      isOverview,
      showOverview: () => router.dismissTo('/', { inTransition: false }),
      promptExit: () => ToastAndroid.show('Use Back again to exit', ToastAndroid.SHORT),
      exitApp: () => BackHandler.exitApp(),
    });
    const removeNavigation = navigation.addListener('state', () => {
      if (!isOverview()) back.reset();
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active') back.reset();
    });
    let subscription: ReturnType<typeof BackHandler.addEventListener> | undefined;
    // BackHandler calls the most recently registered listener first. Wait for the router's listener.
    const frame = requestAnimationFrame(() => {
      subscription = BackHandler.addEventListener('hardwareBackPress', () => navigation.isReady() && back.onBack());
    });
    return () => {
      cancelAnimationFrame(frame);
      subscription?.remove();
      appState.remove();
      removeNavigation();
    };
  }, [navigation, router]);
  return <><StatusBar style={isDark ? 'light' : 'dark'} />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="activity" />
      <Stack.Screen name="budgets" />
      <Stack.Screen name="settings" />
      <Stack.Screen name="entry" options={{ presentation: 'modal', gestureEnabled: true }} />
    </Stack>
  </>;
}

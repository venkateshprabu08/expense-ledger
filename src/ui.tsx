import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  useColorScheme, useWindowDimensions,
} from 'react-native';
import type { TextInputProps, ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePathname, useRouter } from 'expo-router';
import { useLedger } from './ledger.tsx';
import { readTheme, writeTheme } from './theme-storage';

const light = {
  bg: '#F3F3FA', panel: '#FFFFFF', field: '#F7F7FC', ink: '#19182E', subtle: '#605D75',
  line: '#E3E1EF', accent: '#5133B8', wash: '#EEE9FF', primary: '#5637C2', primaryText: '#FFFFFF',
  hero: '#241750', heroText: '#FFFFFF', heroMuted: '#D8CFF7', heroLine: '#574680',
  gold: '#F9DA80', success: '#146447', successWash: '#E6F5ED', danger: '#AD343E',
};
const dark: typeof light = {
  bg: '#121122', panel: '#1B192D', field: '#211E37', ink: '#F5F2FF', subtle: '#C0B9D7',
  line: '#383450', accent: '#C5B4FF', wash: '#302753', primary: '#C0AAFF', primaryText: '#200D50',
  hero: '#2D2059', heroText: '#FFFFFF', heroMuted: '#E0D5FF', heroLine: '#64528F',
  gold: '#F9DA80', success: '#A0E2BE', successWash: '#213B34', danger: '#FFABB0',
};
type ThemePreference = 'system' | 'light' | 'dark';
const Theme = createContext({ colors: light, isDark: false, preference: 'system' as ThemePreference, setPreference: (_value: ThemePreference) => {} });
export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const [preference, update] = useState<ThemePreference>('system');
  useEffect(() => {
    let mounted = true;
    void readTheme().then((value) => {
      if (mounted && (value === 'system' || value === 'dark' || value === 'light')) update(value);
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  const setPreference = (value: ThemePreference) => {
    update(value);
    void writeTheme(value).catch(() => {});
  };
  const isDark = (preference === 'system' ? scheme : preference) === 'dark';
  return <Theme.Provider value={{ colors: isDark ? dark : light, isDark, preference, setPreference }}>{children}</Theme.Provider>;
}
export const useTheme = () => useContext(Theme);

type Icon = keyof typeof Ionicons.glyphMap;
export function Glyph({ name, color, size = 20 }: { name: Icon; color?: string; size?: number }) {
  const { colors } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? colors.ink} />;
}
export function Copy({ children, type = 'body', color, lines }: { children: ReactNode; type?: 'amount' | 'display' | 'title' | 'section' | 'body' | 'small' | 'caption' | 'bold'; color?: string; lines?: number }) {
  const { colors } = useTheme();
  const sizes = {
    amount: { fontSize: 42, lineHeight: 51, fontWeight: '800', letterSpacing: -1.7 },
    display: { fontSize: 34, lineHeight: 41, fontWeight: '800', letterSpacing: -1.3 },
    title: { fontSize: 27, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6 },
    section: { fontSize: 19, lineHeight: 25, fontWeight: '700' },
    body: { fontSize: 15, lineHeight: 22, fontWeight: '400' },
    small: { fontSize: 13, lineHeight: 19, fontWeight: '500' },
    caption: { fontSize: 12, lineHeight: 18, fontWeight: '600' },
    bold: { fontSize: 15, lineHeight: 22, fontWeight: '700' },
  } as const;
  return <Text accessibilityRole={['display', 'title', 'section'].includes(type) ? 'header' : undefined} numberOfLines={lines} style={{ ...sizes[type], color: color ?? colors.ink }}>{children}</Text>;
}
export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const { colors } = useTheme();
  return <View style={[{ borderRadius: 22, padding: 19, gap: 15, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line }, style]}>{children}</View>;
}
export function Button({ label, onPress, kind = 'primary', icon, disabled = false }: { label: string; onPress(): void; kind?: 'primary' | 'quiet' | 'danger'; icon?: Icon; disabled?: boolean }) {
  const { colors } = useTheme();
  const color = kind === 'primary' ? colors.primaryText : kind === 'danger' ? colors.danger : colors.ink;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({ minHeight: 46, paddingHorizontal: 15, paddingVertical: 9, borderRadius: 14,
      backgroundColor: kind === 'primary' ? colors.primary : colors.field, borderColor: colors.line, borderWidth: kind === 'primary' ? 0 : 1,
      flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.45 : pressed ? 0.76 : 1 })}>
    {icon && <Glyph name={icon} color={color} size={18} />}<Copy type="bold" color={color}>{label}</Copy>
  </Pressable>;
}
export function Chip({ label, selected, icon, onPress }: { label: string; selected?: boolean; icon?: Icon; onPress(): void }) {
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!selected }} onPress={onPress}
    style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', paddingHorizontal: 12,
      backgroundColor: selected ? colors.wash : colors.panel, borderColor: selected ? colors.accent : colors.line,
      borderWidth: 1, borderRadius: 24, opacity: pressed ? 0.75 : 1 })}>
    {icon && <Glyph name={icon} color={selected ? colors.accent : colors.subtle} size={16} />}
    <Copy type="small" color={selected ? colors.accent : colors.subtle}>{label}</Copy>
  </Pressable>;
}
export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return <View style={{ gap: 7 }}><Copy type="bold">{label}</Copy><TextInput
    accessibilityLabel={label} placeholderTextColor={colors.subtle} autoCapitalize="none" style={[{
      color: colors.ink, backgroundColor: colors.field, fontSize: 16, minHeight: 49, borderRadius: 13,
      paddingHorizontal: 13, paddingVertical: 9, borderWidth: 1, borderColor: colors.line,
    }, style, focused && { borderColor: colors.accent }]} {...props}
    onFocus={(event) => { setFocused(true); props.onFocus?.(event); }}
    onBlur={(event) => { setFocused(false); props.onBlur?.(event); }} /></View>;
}
export const line = { flexDirection: 'row', alignItems: 'center', gap: 9, flexWrap: 'wrap' } as const;
const nav = [
  { href: '/', label: 'Overview', icon: 'grid-outline' },
  { href: '/activity', label: 'Activity', icon: 'list-outline' },
  { href: '/budgets', label: 'Budgets', icon: 'pie-chart-outline' },
  { href: '/settings', label: 'Settings', icon: 'settings-outline' },
] as const;

export function Header({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  const { colors } = useTheme();
  return <View style={{ ...line, justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
    <View style={{ flexGrow: 1, flexShrink: 1, gap: 3 }}>
      <Copy type="display">{title}</Copy>
      {detail && <Copy color={colors.subtle}>{detail}</Copy>}
    </View>
    {children}
  </View>;
}
export function Brand() {
  const { colors } = useTheme();
  return <View style={{ ...line, flexWrap: 'nowrap', gap: 10 }}>
    <View style={{ backgroundColor: colors.hero, width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
      <Glyph name="book-outline" color={colors.gold} size={21} />
    </View>
    <Copy type="bold">Expense Ledger</Copy>
  </View>;
}
export function Frame({ children, form = false, footer, stickyFooter = false }: { children: ReactNode; form?: boolean; footer?: ReactNode; stickyFooter?: boolean }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const desktop = width >= 900 && Platform.OS === 'web';
  const router = useRouter();
  const path = usePathname();
  const { member, ready, pending, status } = useLedger();
  const activeRoute = nav.some((item) => item.href === path);
  const links = nav.map((item) => {
    const active = item.href === path;
    return <Pressable key={item.href} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: active }}
      onPress={() => { if (!active) router.replace(item.href); }} style={({ pressed }) => ({
        flex: desktop ? undefined : 1, minHeight: desktop ? 50 : 56, borderRadius: 14,
        flexDirection: desktop ? 'row' : 'column', alignItems: 'center', justifyContent: desktop ? 'flex-start' : 'center',
        paddingHorizontal: desktop ? 13 : 0, gap: desktop ? 11 : 3,
        backgroundColor: active ? colors.wash : 'transparent', opacity: pressed ? 0.75 : 1,
      })}>
      <Glyph name={item.icon} color={active ? colors.accent : colors.subtle} size={20} />
      <Copy type={desktop ? 'bold' : 'caption'} color={active ? colors.accent : colors.subtle}>{item.label}</Copy>
    </Pressable>;
  });
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={desktop ? [] : ['top', 'left', 'right', 'bottom']}>
    <View style={{ flex: 1, flexDirection: desktop ? 'row' : 'column' }}>
      {desktop && member && ready && <View style={{ width: 208, backgroundColor: colors.panel, padding: 17, borderRightWidth: 1, borderColor: colors.line, gap: 7 }}>
        <View style={{ marginBottom: 24, marginTop: 12, marginLeft: 4 }}><Brand /></View>
        {links}
        <View style={{ flex: 1 }} />
        <View style={{ borderRadius: 15, padding: 11, gap: 3, backgroundColor: colors.field }}><Copy type="bold" lines={1}>{member.name}</Copy><Copy type="small" color={colors.subtle}>{pending.length ? pending.length + ' pending · ' + status : status}</Copy></View>
      </View>}
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{
        padding: desktop ? 32 : 16, paddingBottom: desktop ? 40 : 24, alignItems: 'center', flexGrow: 1,
      }}>
        <View style={{ width: '100%', maxWidth: form ? 600 : 1136, gap: 17 }}>
          {!desktop && member && ready && activeRoute && <View style={{ marginBottom: 1 }}><Brand /></View>}
          {children}
          {desktop && !stickyFooter && footer}
        </View>
      </ScrollView>
      {(!desktop || stickyFooter) && footer && <View style={{ paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', backgroundColor: colors.panel, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }}>
        <View style={{ width: '100%', maxWidth: 600 }}>{footer}</View>
      </View>}
      {!desktop && member && ready && activeRoute && <View style={{ flexDirection: 'row', gap: 4, paddingHorizontal: 8, paddingVertical: 5, backgroundColor: colors.panel, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }}>{links}</View>}
    </View>
  </SafeAreaView>;
}
export function Notice({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return <View accessibilityLiveRegion="polite" style={{ padding: 12, borderRadius: 10, backgroundColor: colors.wash }}><Copy type="small" color={colors.ink}>{children}</Copy></View>;
}
export function ErrorText({ text }: { text: string }) {
  const { colors } = useTheme();
  return text ? <View accessibilityLiveRegion="assertive"><Copy type="small" color={colors.danger}>{text}</Copy></View> : null;
}

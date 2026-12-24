import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as Haptics from 'expo-haptics';
import { createElement, type ComponentProps, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

export const colors = {
  bg: '#090D12', panel: '#121821', raised: '#1A2230', highlight: '#222D3D',
  border: 'rgba(255,255,255,0.08)', text: '#F8FAFC', muted: '#94A3B8', subtle: '#64748B',
  accent: '#22C55E', emerald: '#10B981', accentWash: 'rgba(34,197,94,0.14)', accentBorder: 'rgba(34,197,94,0.4)',
  onAccent: '#052614', warning: '#F59E0B', warningWash: 'rgba(245,158,11,0.14)',
  danger: '#EF4444', dangerText: '#FCA5A5', dangerWash: 'rgba(239,68,68,0.13)',
  info: '#38BDF8', infoWash: 'rgba(56,189,248,0.13)', overlay: 'rgba(3,6,10,0.76)',
};

const numeric = { fontVariant: ['tabular-nums' as const] };

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 28, gap: 16 },
  title: { ...numeric, color: colors.text, fontSize: 32, lineHeight: 41, fontWeight: '800' },
  heading: { ...numeric, color: colors.text, fontSize: 21, fontWeight: '800', lineHeight: 28 },
  subtitle: { ...numeric, color: colors.text, fontSize: 16, fontWeight: '700' },
  text: { ...numeric, color: colors.text, fontSize: 15, lineHeight: 22 },
  muted: { ...numeric, color: colors.muted, fontSize: 13, lineHeight: 20 },
  label: { ...numeric, color: colors.muted, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  accent: { ...numeric, color: colors.accent, fontSize: 14, fontWeight: '800' },
  warning: { ...numeric, color: colors.warning, fontSize: 14, lineHeight: 21 },
  card: { padding: 16, gap: 10, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  input: {
    ...numeric, paddingHorizontal: 13, paddingVertical: 9, minHeight: 48, color: colors.text,
    backgroundColor: colors.raised, borderColor: colors.border, borderWidth: 1, borderRadius: 12, fontSize: 15,
  },
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 22 },
  divider: { borderTopWidth: 1, borderColor: colors.border },
  toolbar: { minHeight: 64, paddingHorizontal: 14, gap: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
  sheet: { flexGrow: 0, maxHeight: '94%', backgroundColor: colors.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  track: { height: 5, borderRadius: 999, backgroundColor: colors.highlight, overflow: 'hidden' },
  progress: { height: '100%', borderRadius: 999, backgroundColor: colors.accent },
});

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];
type Tone = 'neutral' | 'accent' | 'warning' | 'danger' | 'info';
const tones: Record<Tone, { foreground: string; background: string }> = {
  neutral: { foreground: colors.muted, background: colors.highlight },
  accent: { foreground: colors.accent, background: colors.accentWash },
  warning: { foreground: colors.warning, background: colors.warningWash },
  danger: { foreground: colors.dangerText, background: colors.dangerWash },
  info: { foreground: colors.info, background: colors.infoWash },
};

export function tap() {
  void Haptics.selectionAsync().catch(() => {});
}

export function Action({
  children, onPress, primary, disabled, label, selected, icon, danger, pill, style,
}: {
  children?: ReactNode; onPress: () => void; primary?: boolean; disabled?: boolean; label?: string;
  selected?: boolean; icon?: IconName; danger?: boolean; pill?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const foreground = primary ? colors.onAccent : danger ? colors.dangerText : selected ? colors.accent : colors.text;
  return createElement(Pressable, {
    accessibilityRole: 'button', accessibilityLabel: label,
    accessibilityState: { disabled, selected }, disabled,
    onPress: () => { if (primary || selected !== undefined || danger) tap(); onPress(); },
    style: ({ pressed }) => [
      styles.button, pill && styles.pill, selected && styles.selected, primary && styles.primary,
      danger && styles.danger, style, (pressed || disabled) && styles.dimmed,
    ],
  },
  icon && createElement(MaterialCommunityIcons, { name: icon, size: children ? 18 : 21, color: foreground }),
  children != null && createElement(Text, { style: [styles.buttonText, { color: foreground }] }, children));
}

export function Badge({ children, tone = 'neutral', icon }: { children: ReactNode; tone?: Tone; icon?: IconName }) {
  const { foreground, background } = tones[tone];
  return createElement(View, { style: [styles.badge, { backgroundColor: background }] },
    icon && createElement(MaterialCommunityIcons, { name: icon, size: 13, color: foreground }),
    createElement(Text, { style: [styles.badgeText, { color: foreground }] }, children));
}

export function confirmDelete(title: string, message: string, onConfirm: () => void, verb = '删除') {
  Alert.alert(title, message, [
    { text: '取消', style: 'cancel' },
    { text: verb, style: 'destructive', onPress: () => { tap(); onConfirm(); } },
  ], { cancelable: true });
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请重试';
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48, minWidth: 44, paddingVertical: 8, paddingHorizontal: 11, alignItems: 'center',
    justifyContent: 'center', flexDirection: 'row', gap: 6, backgroundColor: colors.raised, borderRadius: 13,
    borderWidth: 1, borderColor: colors.border,
  },
  pill: { minHeight: 44, borderRadius: 999 },
  primary: { backgroundColor: colors.accent, borderColor: colors.accent },
  selected: { backgroundColor: colors.accentWash, borderColor: colors.accentBorder },
  danger: { backgroundColor: colors.dangerWash, borderColor: 'rgba(239,68,68,0.22)' },
  dimmed: { opacity: 0.55 },
  buttonText: { ...numeric, flexShrink: 1, textAlign: 'center', fontSize: 14, fontWeight: '700' },
  badge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  badgeText: { ...numeric, fontSize: 11, lineHeight: 16, fontWeight: '700' },
});

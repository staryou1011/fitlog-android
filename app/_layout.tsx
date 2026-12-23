import { useEffect, useState, type ReactNode } from 'react';
import { DarkTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { initializeDatabase } from '../src/db/database';
import { initializeRestNotifications } from '../src/hooks/useRestTimer';

export const colors = {
  bg: '#101411',
  panel: '#191F1A',
  raised: '#252E25',
  border: '#374337',
  text: '#F0F6EF',
  muted: '#B2C1B1',
  accent: '#D0FA65',
  onAccent: '#1C280F',
  warning: '#FFC67D',
};

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 18, gap: 14, paddingBottom: 28 },
  title: { color: colors.text, fontSize: 32, lineHeight: 39, fontWeight: '800' },
  heading: { color: colors.text, fontSize: 21, fontWeight: '800' },
  text: { color: colors.text, fontSize: 16 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  accent: { color: colors.accent, fontWeight: '800' },
  warning: { color: colors.warning, fontSize: 15 },
  card: { padding: 15, gap: 10, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  input: {
    paddingHorizontal: 13, paddingVertical: 9, minHeight: 50, color: colors.text,
    backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1, borderRadius: 12, fontSize: 16,
  },
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 22 },
});

export function Action({ children, onPress, primary = false, disabled = false, label, selected }: {
  children: ReactNode; onPress: () => void; primary?: boolean; disabled?: boolean; label?: string; selected?: boolean;
}) {
  const active = primary || selected;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, ...(selected === undefined ? {} : { selected }) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button, active && styles.primary, (pressed || disabled) && styles.dimmed,
      ]}
    >
      <Text style={[styles.buttonText, active && styles.primaryText]}>{children}</Text>
    </Pressable>
  );
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请重试';
}

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, primary: colors.accent, background: colors.bg,
    text: colors.text, card: colors.panel, border: colors.border, notification: colors.warning },
};

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    initializeRestNotifications();
  }, []);

  useEffect(() => {
    let live = true;
    initializeDatabase().then(
      () => { if (live) setReady(true); },
      (reason) => { if (live) setError(errorMessage(reason)); },
    );
    return () => { live = false; };
  }, [attempt]);

  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      {ready ? (
        <Stack screenOptions={{ headerTintColor: colors.accent, headerBackButtonDisplayMode: 'minimal' }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="workout/[dayId]" options={{ title: '训练记录' }} />
        </Stack>
      ) : (
        <View style={[ui.screen, ui.center]}>
          {error ? <>
            <Text style={ui.warning}>{error}</Text>
            <Action primary onPress={() => { setError(''); setAttempt((value) => value + 1); }}>重试</Action>
          </> : <ActivityIndicator size="large" color={colors.accent} />}
        </View>
      )}
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48, minWidth: 48, paddingVertical: 8, paddingHorizontal: 10, alignItems: 'center',
    justifyContent: 'center', backgroundColor: colors.raised, borderRadius: 11,
  },
  primary: { backgroundColor: colors.accent },
  dimmed: { opacity: 0.56 },
  buttonText: { color: colors.text, textAlign: 'center', fontSize: 15, fontWeight: '700' },
  primaryText: { color: colors.onAccent },
});

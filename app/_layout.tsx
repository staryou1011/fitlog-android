import { useEffect, useState } from 'react';
import { DarkTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Text, View } from 'react-native';
import { initializeDatabase } from '../src/db/database';
import { DashboardFeedProvider } from '../src/hooks/useDashboardFeed';
import { initializeRestNotifications } from '../src/hooks/useRestTimer';
import { Action, colors, errorMessage, ui } from '../src/theme/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, primary: colors.accent, background: colors.bg,
    text: colors.text, card: colors.panel, border: colors.border, notification: colors.warning },
};

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { initializeRestNotifications(); }, []);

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
        <DashboardFeedProvider>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="day/[date]" />
            <Stack.Screen name="workout/[dayId]" />
          </Stack>
        </DashboardFeedProvider>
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

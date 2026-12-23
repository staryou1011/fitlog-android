import { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import * as IntentLauncher from 'expo-intent-launcher';
import { ActivityIndicator, Linking, Platform, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Action, colors, errorMessage, ui } from '../_layout';
import { DEFAULT_SETTINGS, getAppSettings, saveAppSettings, type AppSettings } from '../../src/db/database';

export const appVersion = Constants.expoConfig?.version ?? '0.1.0';

interface SettingsContentProps {
  onCheckUpdate?: (settings: AppSettings, currentVersion: string) => Promise<void>;
}

export function SettingsContent({ onCheckUpdate }: SettingsContentProps) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    void getAppSettings().then(
      (value) => { if (live) setSettings(value); },
      (reason) => { if (live) setError(errorMessage(reason)); },
    ).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  function cleanSettings(): AppSettings {
    const githubRepo = settings.githubRepo.trim();
    const mirrorPrefix = settings.mirrorPrefix.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(githubRepo)) throw new Error('GitHub 仓库格式为 用户名/仓库名');
    if (mirrorPrefix) {
      try {
        const address = new URL(mirrorPrefix);
        if (!['https:', 'http:'].includes(address.protocol) || !address.hostname) throw new Error();
      } catch {
        throw new Error('镜像代理前缀必须是有效的 HTTP 或 HTTPS 地址');
      }
    }
    return { ...settings, githubRepo, mirrorPrefix };
  }

  async function run(operation: () => Promise<void>) {
    setError('');
    setStatus('');
    setBusy(true);
    try {
      await operation();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const value = cleanSettings();
    await saveAppSettings(value);
    setSettings(value);
    setStatus('已保存');
  }

  async function openBatterySettings() {
    if (Platform.OS !== 'android') return;
    try {
      await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
    } catch {
      await Linking.openSettings();
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <Text style={ui.title}>设置</Text>
        <View style={ui.card}>
          <Text style={ui.heading}>FitLog</Text>
          <Text style={ui.accent}>v{appVersion}</Text>
          <Text style={ui.muted}>GitHub 仓库</Text>
          <TextInput value={settings.githubRepo} onChangeText={(githubRepo) => setSettings({ ...settings, githubRepo })}
            autoCapitalize="none" autoCorrect={false} editable={!loading && !busy}
            placeholder="用户名/仓库名" placeholderTextColor={colors.muted} style={ui.input} />
          <Text style={ui.muted}>APK 镜像代理前缀</Text>
          <TextInput value={settings.mirrorPrefix} onChangeText={(mirrorPrefix) => setSettings({ ...settings, mirrorPrefix })}
            keyboardType="url" autoCapitalize="none" autoCorrect={false} editable={!loading && !busy}
            placeholder="留空使用 GitHub" placeholderTextColor={colors.muted} style={ui.input} />
          <Action disabled={busy || loading} onPress={() => void run(async () => {
            if (onCheckUpdate) await onCheckUpdate(cleanSettings(), appVersion);
            else setStatus('更新检查将在发布集成后启用。');
          })}>检查更新</Action>
        </View>
        <View style={ui.card}>
          <Text style={ui.heading}>训练提醒</Text>
          <View style={ui.row}>
            <Text style={[ui.text, ui.fill]}>训练时保持屏幕常亮</Text>
            <Switch accessibilityLabel="训练时保持屏幕常亮" disabled={loading || busy} value={settings.keepAwake}
              trackColor={{ true: colors.accent, false: colors.border }}
              onValueChange={(keepAwake) => setSettings({ ...settings, keepAwake })} />
          </View>
          <Text style={ui.muted}>若锁屏时的休息提醒延迟，可在 Android 电池设置里将 FitLog 设为不受限制。</Text>
          {Platform.OS === 'android' && <Action disabled={busy} onPress={() => void run(openBatterySettings)}>打开电池优化设置</Action>}
        </View>
        {loading && <ActivityIndicator color={colors.accent} />}
        {!!error && <Text accessibilityLiveRegion="polite" style={ui.warning}>{error}</Text>}
        {!!status && <Text accessibilityLiveRegion="polite" style={ui.accent}>{status}</Text>}
        <Action primary disabled={busy || loading} onPress={() => void run(save)}>保存设置</Action>
      </ScrollView>
    </SafeAreaView>
  );
}

export default function SettingsScreen() {
  // 集成时在此调用 checkLatestRelease({ repo: settings.githubRepo, currentVersion })，
  // 将结果和 settings.mirrorPrefix 传入 UpdateModal，并把调用传给 SettingsContent.onCheckUpdate。
  return <SettingsContent />;
}

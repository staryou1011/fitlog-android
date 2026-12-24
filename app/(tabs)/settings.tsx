import { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import * as IntentLauncher from 'expo-intent-launcher';
import { ActivityIndicator, Linking, Platform, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Action, colors, errorMessage, ui } from '../_layout';
import { UpdateModal } from '../../src/components/UpdateModal';
import { DEFAULT_SETTINGS, getAppSettings, saveAppSettings, type AppSettings } from '../../src/db/database';
import { buildDownloadUrl, checkLatestRelease, type ReleaseCheckResult } from '../../src/services/githubUpdater';

export const appVersion = Constants.expoConfig?.version ?? '0.1.0';

export default function SettingsScreen() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [operation, setOperation] = useState<'update' | 'settings' | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [release, setRelease] = useState<ReleaseCheckResult | null>(null);
  const busy = operation !== null;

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
    buildDownloadUrl('https://github.com', mirrorPrefix);
    return { ...settings, githubRepo, mirrorPrefix };
  }

  async function run(action: () => Promise<void>, kind: 'update' | 'settings' = 'settings') {
    setError('');
    setStatus('');
    setOperation(kind);
    try {
      await action();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setOperation(null);
    }
  }

  async function save() {
    const value = cleanSettings();
    await saveAppSettings(value);
    setSettings(value);
    setStatus('已保存');
  }

  async function checkUpdate() {
    const result = await checkLatestRelease({ repo: settings.githubRepo, currentVersion: appVersion });
    if (result.hasUpdate) {
      setRelease(result);
      setStatus(`发现新版本 ${result.latestVersion}`);
    } else {
      setStatus(`已是最新版本（v${result.currentVersion}）`);
    }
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
          <Action disabled={busy || loading} onPress={() => void run(checkUpdate, 'update')}>
            {operation === 'update' ? '正在检查更新…' : '检查更新'}
          </Action>
          {operation === 'update' && <ActivityIndicator accessibilityLabel="正在检查更新" color={colors.accent} />}
          {!!error && <Text accessibilityLiveRegion="polite" style={ui.warning}>{error}</Text>}
          {!!status && <Text accessibilityLiveRegion="polite" style={ui.accent}>{status}</Text>}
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
        <Action primary disabled={busy || loading} onPress={() => void run(save)}>保存设置</Action>
      </ScrollView>
      <UpdateModal
        visible={release !== null}
        release={release}
        onClose={() => setRelease(null)}
        mirrorPrefix={settings.mirrorPrefix}
        onMirrorPrefixChange={(mirrorPrefix) => setSettings((current) => ({ ...current, mirrorPrefix }))}
      />
    </SafeAreaView>
  );
}

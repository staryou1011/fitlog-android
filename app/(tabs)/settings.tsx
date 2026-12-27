import { useEffect, useState } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as IntentLauncher from 'expo-intent-launcher';
import { router } from 'expo-router';
import { ActivityIndicator, Linking, Platform, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Action, Badge, colors, errorMessage, ui, type IconName } from '../../src/theme/theme';
import { UpdateModal } from '../../src/components/UpdateModal';
import { DashboardSyncModal, SyncTime } from '../../src/components/DashboardSync';
import {
  DEFAULT_SETTINGS, getAppSettings, getWorkoutUploadConfig, saveAppSettings, saveWorkoutUploadConfig,
  type AppSettings, type WorkoutUploadConfig,
} from '../../src/db/database';
import { buildDownloadUrl, checkLatestRelease, getAppVersion, type ReleaseCheckResult } from '../../src/services/githubUpdater';

const appVersion = getAppVersion();

function SectionHeading({ icon, children }: { icon: IconName; children: string }) {
  return (
    <View style={ui.row}>
      <View style={{ padding: 8, borderRadius: 12, backgroundColor: colors.accentWash }}>
        <MaterialCommunityIcons name={icon} size={19} color={colors.accent} />
      </View>
      <Text style={ui.heading}>{children}</Text>
    </View>
  );
}

export default function SettingsScreen() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [operation, setOperation] = useState<'update' | 'settings' | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [release, setRelease] = useState<ReleaseCheckResult | null>(null);
  const [dashboardSettings, setDashboardSettings] = useState(false);
  const [uploadConfig, setUploadConfig] = useState<WorkoutUploadConfig>({ repo: '', branch: 'main', rootPath: 'inbox/workouts' });
  const busy = operation !== null;

  useEffect(() => {
    let live = true;
    void Promise.all([getAppSettings(), getWorkoutUploadConfig()]).then(
      ([value, upload]) => { if (live) { setSettings(value); setUploadConfig(upload); } },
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

  function cleanUploadSettings(): WorkoutUploadConfig {
    const repo = uploadConfig.repo.trim();
    const branch = uploadConfig.branch.trim() || 'main';
    const rootPath = uploadConfig.rootPath.trim() || 'inbox/workouts';
    if (repo && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error('训练上传仓库格式应为 owner/repo');
    if (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.includes('..')) throw new Error('训练上传分支格式无效');
    const pathParts = rootPath.split('/');
    if (!/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(rootPath) || pathParts.some((part) => part === '.' || part === '..')) throw new Error('训练上传目录格式无效');
    return { repo, branch, rootPath };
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
    const upload = cleanUploadSettings();
    await saveAppSettings(value);
    await saveWorkoutUploadConfig(upload);
    setSettings(value);
    setUploadConfig(upload);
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
          <SectionHeading icon="timer-cog-outline">训练体验</SectionHeading>
          <View style={ui.row}>
            <Text style={[ui.text, ui.fill]}>训练时保持屏幕常亮</Text>
            <Switch accessibilityLabel="训练时保持屏幕常亮" disabled={loading || busy} value={settings.keepAwake}
              trackColor={{ true: colors.accent, false: colors.highlight }}
              onValueChange={(keepAwake) => setSettings({ ...settings, keepAwake })} />
          </View>
          {Platform.OS === 'android' && <>
            <Text style={ui.muted}>若锁屏时的休息提醒延迟，可在 Android 电池设置里将 FitLog 设为不受限制。</Text>
            <Action icon="battery-charging-outline" disabled={busy} onPress={() => void run(openBatterySettings)}>电池优化设置</Action>
          </>}
        </View>
        <View style={ui.card}>
          <SectionHeading icon="folder-outline">数据与计划</SectionHeading>
          <Action icon="clipboard-text-outline" onPress={() => router.navigate({
            pathname: '/(tabs)/dashboard', params: { manage: String(Date.now()) },
          })}>管理、导入和分享计划</Action>
        </View>
        <View style={ui.card}>
          <SectionHeading icon="calendar-sync-outline">看板同步</SectionHeading>
          <SyncTime />
          <Action icon="cog-outline" onPress={() => setDashboardSettings(true)}>实时更新源与导入</Action>
        </View>
        <View style={ui.card}>
          <SectionHeading icon="cloud-upload-outline">训练记录上传</SectionHeading>
          <Text style={ui.muted}>仅上传至看板使用的 GitHub 私有仓库和同一分支。仓库留空可复用看板源，训练目录默认为 inbox/workouts。</Text>
          <Text style={ui.label}>上传仓库（owner/repo，可选）</Text>
          <TextInput value={uploadConfig.repo} onChangeText={(repo) => setUploadConfig({ ...uploadConfig, repo })}
            autoCapitalize="none" autoCorrect={false} editable={!loading && !busy} placeholder="复用看板同步源" placeholderTextColor={colors.muted} style={ui.input} />
          <Text style={ui.label}>上传分支</Text>
          <TextInput value={uploadConfig.branch} onChangeText={(branch) => setUploadConfig({ ...uploadConfig, branch })}
            autoCapitalize="none" autoCorrect={false} editable={!loading && !busy} placeholder="main" placeholderTextColor={colors.muted} style={ui.input} />
          <Text style={ui.label}>上传目录</Text>
          <TextInput value={uploadConfig.rootPath} onChangeText={(rootPath) => setUploadConfig({ ...uploadConfig, rootPath })}
            autoCapitalize="none" autoCorrect={false} editable={!loading && !busy} placeholder="inbox/workouts" placeholderTextColor={colors.muted} style={ui.input} />
        </View>
        <View style={ui.card}>
          <View style={[ui.row, { justifyContent: 'space-between' }]}>
            <SectionHeading icon="update">版本与更新</SectionHeading>
            <Badge tone="info">v{appVersion}</Badge>
          </View>
          <Text style={ui.label}>GitHub 仓库</Text>
          <TextInput value={settings.githubRepo} onChangeText={(githubRepo) => setSettings({ ...settings, githubRepo })}
            autoCapitalize="none" autoCorrect={false} editable={!loading && !busy}
            placeholder="用户名/仓库名" placeholderTextColor={colors.muted} style={ui.input} />
          <Text style={ui.label}>APK 镜像代理前缀</Text>
          <TextInput value={settings.mirrorPrefix} onChangeText={(mirrorPrefix) => setSettings({ ...settings, mirrorPrefix })}
            keyboardType="url" autoCapitalize="none" autoCorrect={false} editable={!loading && !busy}
            placeholder="留空使用 GitHub" placeholderTextColor={colors.muted} style={ui.input} />
          <Action icon="refresh" disabled={busy || loading} onPress={() => void run(checkUpdate, 'update')}>
            {operation === 'update' ? '正在检查更新…' : '检查更新'}
          </Action>
          {operation === 'update' && <ActivityIndicator accessibilityLabel="正在检查更新" color={colors.accent} />}
          {!!error && <Text accessibilityLiveRegion="polite" style={ui.warning}>{error}</Text>}
          {!!status && <Text accessibilityLiveRegion="polite" style={ui.accent}>{status}</Text>}
        </View>
        {loading && <ActivityIndicator color={colors.accent} />}
        <Action primary disabled={busy || loading} onPress={() => void run(save)}>保存设置</Action>
        <View style={ui.card}>
          <SectionHeading icon="information-outline">关于与开源致谢</SectionHeading>
          <Text style={ui.muted}>动作示范图来自 Bryl Lim 的 Workout Guide，部分改编自 Everkinetic，采用 CC BY-SA 4.0 许可。</Text>
        </View>
      </ScrollView>
      <DashboardSyncModal visible={dashboardSettings} onClose={() => setDashboardSettings(false)} />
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

import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DEFAULT_DASHBOARD_SOURCE } from '../db/database';
import { useDashboardFeed } from '../hooks/useDashboardFeed';
import {
  configureDashboard, pickDashboardFeedFile, readDashboardConfig, removeDashboardCache,
  restoreDashboardPreview, testDashboardSource,
} from '../services/dashboardFeed';
import { Action, Badge, colors, confirmDelete, errorMessage, ui } from '../theme/theme';
import type { DashboardSource } from '../types/dashboardFeed';

export function SyncFeedback() {
  const { feedback } = useDashboardFeed();
  return feedback ? <Text accessibilityLiveRegion="polite" style={feedback.failed ? ui.warning : ui.accent}>{feedback.text}</Text> : null;
}

function formatSyncTime(value: string | null | undefined, includeYear = false) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString('zh-CN', {
    year: includeYear ? 'numeric' : undefined,
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

export function SyncTime({ showStatus = true }: { showStatus?: boolean }) {
  const { info, badge } = useDashboardFeed();
  if (showStatus && badge) return <Badge tone={/失败|离线|待传/.test(badge) ? 'warning' : 'accent'}>{badge}</Badge>;
  const time = formatSyncTime(info?.lastSyncedAt);
  return <Badge icon="clock-outline" numberOfLines={1}>{time ? `上次同步检查 ${time}` : '尚未联网同步'}</Badge>;
}

export function FeedGeneratedTime({ value }: { value?: string | null }) {
  const time = formatSyncTime(value, true);
  return <Text style={ui.muted}>{time ? `正文生成 ${time}` : '正文生成时间未记录'}</Text>;
}

export function SyncRefresh({ compact = false }: { compact?: boolean }) {
  const { busy, refresh } = useDashboardFeed();
  if (compact && busy) return <View accessibilityLabel="正在同步" accessibilityLiveRegion="polite"
    style={{ width: 45, height: 48, alignItems: 'center', justifyContent: 'center' }}>
    <ActivityIndicator color={colors.accent} />
  </View>;
  return <Action icon={busy ? 'sync' : 'refresh'} disabled={busy} label={busy ? '正在同步' : '刷新同步'}
    onPress={() => void refresh()}>{compact ? undefined : busy ? '正在同步…' : '刷新同步'}</Action>;
}

export function DashboardSyncModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { busy, run, info } = useDashboardFeed();
  const [source, setSource] = useState(DEFAULT_DASHBOARD_SOURCE);
  const [token, setToken] = useState<string | undefined>();
  const [hasToken, setHasToken] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    let live = true;
    setLoading(true);
    setError('');
    setToken(undefined);
    void readDashboardConfig().then(({ source: config, hasToken: saved }) => {
      if (!live) return;
      setSource(config);
      setHasToken(saved);
    }).catch((reason) => {
      if (live) setError(errorMessage(reason));
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => { live = false; };
  }, [visible]);

  const disabled = busy || loading || Boolean(error);

  function editSource(fields: Partial<DashboardSource>) {
    const endpointChanged = !('autoSync' in fields || 'uploadActivity' in fields || 'autoUpload' in fields);
    setSource((current) => ({ ...current, ...fields, ...(endpointChanged ? { uploadActivity: false, autoUpload: false } : {}) }));
    if (endpointChanged) {
      setToken(undefined);
      setHasToken(false);
    }
  }

  async function save(test: boolean) {
    await run(async () => {
      const result = test ? await testDashboardSource(source, token) : await configureDashboard(source, token);
      const configured = await readDashboardConfig();
      setSource(configured.source);
      setHasToken(configured.hasToken);
      setToken(undefined);
      return typeof result === 'string' ? result : '同步设置已保存';
    });
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <SafeAreaView style={ui.backdrop} edges={['top', 'bottom']}>
        <ScrollView style={ui.sheet} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
          <View style={ui.row}>
            <Text style={[ui.heading, ui.fill]}>实时更新源</Text>
            <Action icon="close" label="关闭同步设置" onPress={onClose} />
          </View>
          <View style={ui.wrap}>
            <SyncTime showStatus={false} />
            <Badge tone="info">已缓存 {info?.count ?? 0} 天</Badge>
            {info?.preview && <Badge tone="warning">示例预览</Badge>}
          </View>
          <FeedGeneratedTime value={info?.feedGeneratedAt} />
          {info?.etag && <Text style={ui.muted} numberOfLines={2}>ETag {info.etag}</Text>}
          {info?.error && <Text style={ui.warning}>上次同步失败 · {info.error}</Text>}
          <SyncFeedback />
          {error ? <Text style={ui.warning}>{error}</Text> : null}
          {loading ? <ActivityIndicator color={colors.accent} /> : <>
            <View style={ui.wrap}>
              <Action selected={source.mode === 'url'} disabled={disabled}
                onPress={() => { if (source.mode !== 'url') editSource({ mode: 'url' }); }}>自定义 URL</Action>
              <Action selected={source.mode === 'github'} disabled={disabled}
                onPress={() => { if (source.mode !== 'github') editSource({ mode: 'github' }); }}>GitHub 仓库</Action>
            </View>
            {source.mode === 'url' ? <Field label="同步地址" hint="HTTPS 或局域网 HTTP" value={source.url}
              editable={!disabled} onChangeText={(url) => editSource({ url })} /> : <>
              <Field label="GitHub 仓库" hint="owner/fitlog-data（私有仓需 Token）" value={source.repo}
                editable={!disabled} onChangeText={(repo) => editSource({ repo })} />
              <Field label="分支" hint="main" value={source.branch}
                editable={!disabled} onChangeText={(branch) => editSource({ branch })} />
              <Field label="文件路径" hint="dashboard-feed.json" value={source.path}
                editable={!disabled} onChangeText={(path) => editSource({ path })} />
            </>}
            <Field label={source.mode === 'github' ? 'Personal Access Token（可选）' : 'Bearer 令牌（可选）'}
              hint={hasToken && token === undefined ? '已保存至设备加密存储' : '输入令牌'} value={token ?? ''}
              editable={!disabled} onChangeText={setToken} secret />
            {hasToken && token === undefined && <Action icon="key-remove" disabled={disabled}
              onPress={() => setToken('')}>移除已保存令牌</Action>}
            <View style={ui.row}>
              <Text style={[ui.text, ui.fill]}>打开或回到应用时自动同步</Text>
              <Switch accessibilityLabel="打开或回到应用时自动同步" disabled={disabled} value={source.autoSync}
                onValueChange={(autoSync) => editSource({ autoSync })}
                trackColor={{ false: colors.highlight, true: colors.accentBorder }} thumbColor={source.autoSync ? colors.accent : colors.muted} />
            </View>
            {source.mode === 'github' && <>
              <View style={ui.row}>
                <Text style={[ui.text, ui.fill]}>刷新时上传步数与待传训练</Text>
                <Switch accessibilityLabel="刷新时上传步数与待传训练" value={!!source.uploadActivity} disabled={disabled}
                  onValueChange={(uploadActivity) => editSource({ uploadActivity, autoUpload: false })} />
              </View>
              <Text style={ui.muted}>仅发往上方同一私有仓库和分支，需要 Contents: Read and write。包括已记录的每日步数、来源、日期和时间，不上传计步器的部分步数。仓库协作者可见。</Text>
              {source.uploadActivity && source.autoSync && <View style={ui.row}>
                <Text style={[ui.text, ui.fill]}>自动同步时也允许上传</Text>
                <Switch accessibilityLabel="自动同步时也允许上传" value={!!source.autoUpload} disabled={disabled}
                  onValueChange={(autoUpload) => editSource({ autoUpload })} />
              </View>}
            </>}
            <View style={ui.wrap}>
              <Action primary icon="sync" disabled={disabled} onPress={() => void save(true)}>测试并立即同步</Action>
              <Action icon="content-save-outline" disabled={disabled} onPress={() => void save(false)}>保存设置</Action>
            </View>
          </>}
          <View style={[ui.divider, { paddingTop: 14, gap: 8 }]}>
            <Action icon="file-import-outline" disabled={busy} onPress={() => void run(pickDashboardFeedFile)}>导入本地 JSON 文件</Action>
            <Action icon="eye-outline" disabled={busy} onPress={() => void run(restoreDashboardPreview)}>恢复示例预览</Action>
            <Action danger icon="trash-can-outline" disabled={busy} onPress={() => confirmDelete(
              '清空同步缓存', '将删除手机上已导入或同步的每日面板数据。训练记录和同步源设置会保留。',
              () => void run(removeDashboardCache), '清空',
            )}>清空同步缓存</Action>
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function Field({ label, hint, value, editable, onChangeText, secret }: {
  label: string; hint: string; value: string; editable: boolean; onChangeText: (value: string) => void; secret?: boolean;
}) {
  return <View style={{ gap: 5 }}>
    <Text style={ui.label}>{label}</Text>
    <TextInput style={ui.input} accessibilityLabel={label} placeholder={hint} placeholderTextColor={colors.muted}
      editable={editable} value={value} onChangeText={onChangeText} autoCapitalize="none" autoCorrect={false}
      secureTextEntry={secret} autoComplete="off" />
  </View>;
}

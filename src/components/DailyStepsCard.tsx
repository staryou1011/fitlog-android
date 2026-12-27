import { useCallback, useState } from 'react';
import { Alert, Linking, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { getCloudUpload, getDailySteps, getDashboardSource, saveDailySteps, type CloudUploadRecord } from '../db/database';
import { useDashboardFeed } from '../hooks/useDashboardFeed';
import { uploadActivity } from '../services/githubWorkoutUpload';
import { openStepSettings } from '../services/phoneSteps';
import { buildActivityLog, selectSteps, uploadTarget, validSteps, type DailySteps } from '../services/steps';
import { localDateKey } from '../services/dashboardDates';
import { Action, Badge, colors, errorMessage, ui } from '../theme/theme';
import type { DailyDashboardEntry, DashboardSource } from '../types/dashboardFeed';

const sources = { health_connect: '健康连接', manual: '手动覆盖', sensor: '计步器 · 部分步数', feed: '看板同步' };
const healthHints = {
  unavailable: '此设备未提供系统健康连接。可试用手机计步器，或直接补录。',
  permission: '授权后仅在前台读取健康连接近 7 天的每日总步数。',
  empty: '健康连接中今天还没有步数。请检查健康应用是否已写入。',
  failed: '暂时无法读取健康连接，已保留本机记录。可重试或补录。',
  connected: '健康连接已授权 · 近 7 天',
};
const uploadLabels = { pending: '待上传', failed: '上传失败', uploaded: '已上传私有仓', conflict: '云端冲突' };

export function DailyStepsCard({ date, entry, onSettings }: {
  date: string; entry?: DailyDashboardEntry; onSettings: () => void;
}) {
  const { steps, revision, busy, run, connectSteps } = useDashboardFeed();
  const [local, setLocal] = useState<DailySteps>();
  const [cloud, setCloud] = useState<CloudUploadRecord | null>(null);
  const [config, setConfig] = useState<DashboardSource>();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const today = localDateKey();
  const current = selectSteps(local, entry?.date === date ? entry : undefined);
  const isFull = Boolean(buildActivityLog(local));
  const elsewhere = Boolean(cloud?.target && config && cloud.target !== uploadTarget(config)
    && (config.branch || !cloud.target.startsWith(`${config.repo.toLowerCase()}:`)));
  const counterOn = steps?.counter === 'enabled' || steps?.counter === 'waiting';

  useFocusEffect(useCallback(() => {
    let live = true;
    void Promise.all([getDailySteps(date), getCloudUpload(`activity:${date}`), getDashboardSource()]).then(([rows, state, source]) => {
      if (!live) return;
      setLocal(rows[0]);
      setCloud(state);
      setConfig(source);
    }).catch((reason) => { if (live) setError(errorMessage(reason)); });
    return () => { live = false; };
  }, [date, revision]));

  function save(value: string | null) {
    const manual = value === null ? null : Number(value.trim());
    if (value !== null && (!/^\d+$/.test(value.trim()) || !validSteps(manual))) {
      setError('请填写非负整数，0 也可以记录。');
      return;
    }
    void run(async () => {
      await saveDailySteps([{ date, change: { manual } }]);
      setDraft(null);
      setError('');
      return manual === null ? '已恢复自动来源，不会删除云端文件' : '步数已保存在本机';
    });
  }

  function upload() {
    if (config?.mode !== 'github' || !config.repo) return onSettings();
    const forceOverwrite = !elsewhere && cloud?.status === 'conflict' && Boolean(cloud.conflict_sha);
    const send = () => void run(async () => {
      const result = await uploadActivity(date, { forceOverwrite });
      return result.status === 'uploaded' ? '步数已上传私有仓，等待桌面端处理' : '远端数据不同，请核对后确认覆盖';
    });
    if (!forceOverwrite && config.uploadActivity && !elsewhere) return send();
    Alert.alert(forceOverwrite ? '确认覆盖云端步数？' : '上传当日步数？',
      `将 ${date} 的 ${current.value} 步、来源、日期和时间发送到私有仓 ${config.repo}（${config.branch || '默认分支'}）。`,
      [{ text: '取消', style: 'cancel' }, { text: forceOverwrite ? '确认覆盖' : '上传', onPress: send }]);
  }

  return <View style={ui.card}>
    <View style={ui.wrap}>
      <Text style={[ui.subtitle, ui.fill]}>{date === today ? '今日步数' : '当日步数'}</Text>
      {current.source && <Badge tone={current.source === 'sensor' ? 'warning' : 'info'}>{sources[current.source]}</Badge>}
    </View>
    <Text style={ui.heading}>{current.value === null ? '未记' : `${current.value.toLocaleString('zh-CN')} 步`}</Text>
    {date === today && steps && <>
      <Text style={ui.muted}>{healthHints[steps.health]}</Text>
      {steps.health !== 'connected' && <View style={ui.wrap}>
        {steps.health === 'permission' && <Action icon="heart-pulse" disabled={busy} onPress={() => void connectSteps('health')}>授权只读步数</Action>}
        {steps.health !== 'unavailable' && <Action disabled={busy} onPress={() => void openStepSettings()}>健康连接设置</Action>}
        {steps.counter !== 'unavailable' && !counterOn && <Action disabled={busy} onPress={() => void connectSteps('counter')}>启用计步器</Action>}
        {steps.counter === 'permission' && <Action onPress={() => void Linking.openSettings().catch(() => {})}>身体活动权限</Action>}
      </View>}
      {counterOn && <View style={ui.row}>
        <Text style={[ui.muted, ui.fill]}>{steps.counter === 'waiting' ? '未获取到读数。' : ''}计步器只估算今天开启后的增量，走动后刷新。部分步数不上传。</Text>
        <Action disabled={busy} onPress={() => void connectSteps('disable')}>停用</Action>
      </View>}
    </>}
    {date <= today && (draft === null ? <View style={ui.wrap}>
      <Action icon="pencil-outline" onPress={() => setDraft(current.value?.toString() ?? '')}>{local?.manual_steps != null ? '修改步数' : '手动补录'}</Action>
      {local?.manual_steps != null && <Action disabled={busy} onPress={() => save(null)}>恢复自动</Action>}
    </View> : <View style={ui.wrap}>
      <TextInput autoFocus accessibilityLabel="当日步数" placeholder="当日步数" placeholderTextColor={colors.muted} keyboardType="number-pad"
        style={[ui.input, ui.fill]} value={draft} onChangeText={setDraft} />
      <Action primary disabled={busy} onPress={() => save(draft)}>保存</Action>
      <Action onPress={() => { setDraft(null); setError(''); }}>取消</Action>
    </View>)}
    {isFull && <>
      <View style={ui.wrap}>
        {cloud && <Badge tone={cloud.status === 'uploaded' && !elsewhere ? 'accent' : 'neutral'}>{elsewhere ? '同步目标已更改' : uploadLabels[cloud.status]}</Badge>}
        {(cloud?.status !== 'uploaded' || elsewhere) && <Action disabled={busy} icon="cloud-upload-outline" onPress={upload}>
          {elsewhere ? '上传到新目标' : cloud?.conflict_sha ? '确认覆盖' : cloud?.last_error ? '重试上传' : '上传到私有仓'}
        </Action>}
      </View>
      {cloud?.last_error && <Text style={ui.warning}>{cloud.last_error}</Text>}
    </>}
    {!!error && <Text style={ui.warning}>{error}</Text>}
    <Text style={ui.muted}>步数可能与爬楼机等有氧重叠，仅供参考，不额外叠加热量。</Text>
  </View>;
}

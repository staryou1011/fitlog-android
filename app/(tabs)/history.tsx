import { useCallback, useEffect, useRef, useState } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Action, Badge, colors, confirmDelete, errorMessage, ui } from '../../src/theme/theme';
import {
  correctHistoricalRest, deleteWorkoutSession, getWorkoutSession, listCloudUploads, listWorkoutHistory,
  getCloudUpload, summarizeHistory, type SessionSummary, type WorkoutSession,
} from '../../src/db/database';
import { shareWorkoutLog } from '../../src/services/logExport';
import { uploadWorkoutLog } from '../../src/services/githubWorkoutUpload';
import type { LoadType, PlanSetTemplate } from '../../src/types/workout';

function signed(value: number) {
  return value > 0 ? `+${value}` : String(value);
}

function difference(planned: number | null, actual: number | null) {
  if (planned === null || actual === null) return '—';
  return signed(Math.round((actual - planned) * 100) / 100);
}

function repsDifference(template: PlanSetTemplate, actual: number | null) {
  if (actual === null) return '—';
  if (template.target_reps !== null) return `${difference(template.target_reps, actual)} 次`;
  if (!template.target_reps_range) return '—';
  const [low, high] = template.target_reps_range;
  if (actual < low) return `${signed(actual - low)} 次`;
  if (actual > high) return `${signed(actual - high)} 次`;
  return '范围内';
}

function loadTypeFor(exercise: WorkoutSession['exercises'][number], log: WorkoutSession['exercises'][number]['sets'][number]['log']): LoadType {
  return log.load_type ?? exercise.load_type
    ?? (exercise.load_basis === '自重' ? 'bodyweight' : exercise.load_basis === '外加负重' ? 'bodyweight_plus' : 'weighted');
}

function actualLoadText(exercise: WorkoutSession['exercises'][number], log: WorkoutSession['exercises'][number]['sets'][number]['log']) {
  const type = loadTypeFor(exercise, log);
  const reps = log.actual_reps ?? '未记';
  if (type === 'bodyweight') return `自重 × ${reps} 次`;
  const load = log.extra_load_kg ?? log.actual_weight_kg;
  if (type === 'bodyweight_plus') return `自重+${load == null ? '未记' : `${load} kg`} × ${reps} 次 · 外加负重容量`;
  return `${log.actual_weight_kg == null ? '未记' : `${log.actual_weight_kg} kg`} × ${reps} 次`;
}

export default function HistoryScreen() {
  const { session: requestedSession, detail } = useLocalSearchParams<{ session?: string; detail?: string }>();
  const [history, setHistory] = useState<SessionSummary[]>([]);
  const [session, setSession] = useState<WorkoutSession | null>(null);
  const [expanded, setExpanded] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState('');
  const [uploadStates, setUploadStates] = useState<Record<string, Awaited<ReturnType<typeof getCloudUpload>>>>({});
  const [query, setQuery] = useState('');
  const [range, setRange] = useState<'all' | '7d' | 'month'>('all');
  const [edit, setEdit] = useState<{ exerciseKey: string; setKey: string; text: string } | null>(null);
  const selected = useRef('');
  const deleteLock = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const positions = useRef(new Map<string, number>());
  const opened = useRef('');

  useFocusEffect(useCallback(() => {
    setLoading(true);
    let live = true;
    void Promise.all([listWorkoutHistory(), listCloudUploads()]).then(
      ([data, uploads]) => { if (live) { setHistory(data); setUploadStates(Object.fromEntries(uploads.map((item) => [item.session_id, item]))); } },
      (reason) => { if (live) setError(errorMessage(reason)); },
    ).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []));

  const openSession = useCallback(async (next: string) => {
    selected.current = next;
    setExpanded(next);
    setError('');
    setEdit(null);
    setSession(null);
    if (next) {
      try {
        const data = await getWorkoutSession(next);
        if (selected.current !== next) return;
        if (!data) throw new Error('找不到这次训练记录');
        setSession(data);
      } catch (reason) {
        if (selected.current === next) setError(errorMessage(reason));
      }
    }
  }, []);

  useEffect(() => {
    if (loading || !requestedSession || !detail || opened.current === detail) return;
    opened.current = detail;
    if (history.some(({ session_id }) => session_id === requestedSession)) {
      void openSession(requestedSession);
      const y = positions.current.get(requestedSession);
      if (y !== undefined) scroll.current?.scrollTo({ y, animated: true });
    } else {
      setError('找不到这次训练记录');
    }
  }, [detail, history, loading, openSession, requestedSession]);

  async function share(id: string) {
    setError('');
    setSharing(true);
    try {
      await shareWorkoutLog(id);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSharing(false);
    }
  }

  async function upload(id: string, forceOverwrite = false) {
    setError('');
    setUploading(id);
    try {
      await uploadWorkoutLog(id, { forceOverwrite });
      const state = await getCloudUpload(id);
      setUploadStates((current) => ({ ...current, [id]: state }));
    } catch (reason) {
      const state = await getCloudUpload(id);
      setUploadStates((current) => ({ ...current, [id]: state }));
      setError(errorMessage(reason));
    } finally { setUploading(''); }
  }

  function confirmOverwrite(id: string) {
    confirmDelete('确认覆盖云端副本', '远端文件内容与本机记录不同。确认使用本机最新记录覆盖云端副本？', () => void upload(id, true), '覆盖');
  }

  async function saveRest() {
    if (!session || !edit) return;
    const time = Number(edit.text.trim());
    if (!/^\d+$/.test(edit.text.trim()) || !Number.isSafeInteger(time)) {
      setError('请输入实际休息的非负整数秒数');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const updated = await correctHistoricalRest(session.session_id, edit.exerciseKey, edit.setKey, time);
      const state = await getCloudUpload(session.session_id);
      setUploadStates((current) => ({ ...current, [session.session_id]: state }));
      if (selected.current === session.session_id) {
        setSession(updated);
        setEdit(null);
      }
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  function discard(item: SessionSummary) {
    confirmDelete('删除训练记录', `「${item.title}」及其组次、休息和有氧记录将永久删除。`, () => {
      if (deleteLock.current) return;
      deleteLock.current = true;
      setDeleting(true);
      setError('');
      void deleteWorkoutSession(item.session_id).then(() => {
        setHistory((items) => items.filter(({ session_id }) => session_id !== item.session_id));
        if (selected.current === item.session_id) {
          selected.current = '';
          setExpanded('');
          setSession(null);
          setEdit(null);
        }
      }, (reason) => setError(errorMessage(reason))).finally(() => {
        deleteLock.current = false;
        setDeleting(false);
      });
    });
  }

  const stats = summarizeHistory(history);
  const today = new Date();
  const todayKey = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((value) => String(value).padStart(2, '0')).join('-');
  const firstRecent = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
  const recentKey = [firstRecent.getFullYear(), firstRecent.getMonth() + 1, firstRecent.getDate()].map((value) => String(value).padStart(2, '0')).join('-');
  const monthKey = todayKey.slice(0, 7);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredHistory = history.filter((item) => {
    if (range === '7d' && (item.date < recentKey || item.date > todayKey)) return false;
    if (range === 'month' && !item.date.startsWith(monthKey)) return false;
    if (!normalizedQuery) return true;
    return `${item.title} ${item.day_type} ${item.date} ${item.source_plan_id ?? ''}`.toLowerCase().includes(normalizedQuery);
  });

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'left', 'right']}>
      <ScrollView ref={scroll} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <Text style={ui.title}>训练历史</Text>
        <View style={[ui.card, styles.overview]}>
          <View style={ui.row}>
            <MaterialCommunityIcons name="chart-timeline-variant" size={22} color={colors.accent} />
            <Text style={ui.subtitle}>训练概览</Text>
          </View>
          <View style={styles.metrics}>
            {[
              { value: stats.total, label: '累计训练' },
              { value: stats.recent, label: '近 7 天' },
              { value: stats.workingSets, label: '完成工作组' },
            ].map(({ value, label }) => (
              <View key={label} style={styles.metric}>
                <Text style={styles.metricNumber}>{loading ? '—' : value}</Text>
                <Text style={ui.label}>{label}</Text>
              </View>
            ))}
          </View>
        </View>
        <View style={styles.filters}>
          <TextInput value={query} onChangeText={setQuery} placeholder="搜索日期、训练、计划" placeholderTextColor={colors.muted} style={[ui.input, styles.search]} />
          <View style={ui.wrap}>
            {([['all', '全部'], ['7d', '近 7 天'], ['month', '本月']] as const).map(([value, label]) => <Action key={value} pill selected={range === value} onPress={() => setRange(value)}>{label}</Action>)}
          </View>
        </View>
        {!!error && <Text style={ui.warning} accessibilityLiveRegion="polite">{error}</Text>}
        {loading && <ActivityIndicator color={colors.accent} />}
        {!loading && history.length === 0 && <View style={[ui.card, styles.empty]}>
          <View style={styles.emptyIcon}><MaterialCommunityIcons name="calendar-blank-outline" size={26} color={colors.info} /></View>
          <Text style={ui.heading}>还没有训练记录</Text>
          <Text style={ui.muted}>完成一次训练后，即可在这里查看组次、休息和训练量。</Text>
          <Action icon="arrow-right" onPress={() => router.navigate({ pathname: '/(tabs)/dashboard', params: { view: 'training' } })}>前往实际训练</Action>
        </View>}
        {!loading && history.length > 0 && filteredHistory.length === 0 && <View style={ui.card}><Text style={ui.muted}>没有匹配的训练记录。</Text></View>}
        {filteredHistory.map((item) => {
          const active = expanded === item.session_id;
          const cloudState = uploadStates[item.session_id];
          const [year, month, day] = item.date.split('-');
          const minutes = Math.max(0, Math.round((Date.parse(item.ended_at ?? item.started_at) - Date.parse(item.started_at)) / 60000));
          return (
            <View key={item.session_id} style={ui.card} onLayout={({ nativeEvent }) => {
              const known = positions.current.has(item.session_id);
              const y = nativeEvent.layout.y;
              positions.current.set(item.session_id, y);
              if (!known && requestedSession === item.session_id && opened.current === detail) {
                scroll.current?.scrollTo({ y, animated: true });
              }
            }}>
              <View style={ui.row}>
                <View style={styles.calendar}>
                  <Text style={ui.label}>{Number(month)} 月</Text>
                  <Text style={ui.heading}>{day}</Text>
                </View>
                <View style={ui.fill}>
                  <Text style={ui.heading}>{item.title}</Text>
                  <Text style={ui.muted}>{year} 年 · 第 {item.round} 轮 · {item.day_type}</Text>
                </View>
              </View>
              <View style={ui.wrap}>
                <Badge icon="clock-outline">{minutes} 分钟</Badge>
                <Badge icon="check-circle-outline">{item.completedSets}/{item.totalSets} 组</Badge>
                {item.volumeKg > 0 && <Badge tone="info" icon="weight">{Math.round(item.volumeKg * 10) / 10} kg 容量</Badge>}
                {item.bodyweightSets > 0 && <Badge tone="info">自重 · {item.bodyweightReps} 次</Badge>}
                {item.bodyweightPlusVolumeKg > 0 && <Badge tone="warning">自重+ · {Math.round(item.bodyweightPlusVolumeKg * 10) / 10} kg 外加负重容量</Badge>}
              </View>
              <View style={ui.wrap}>
                <Action icon={active ? 'chevron-up' : 'chevron-down'} disabled={saving || deleting}
                  onPress={() => void openSession(active ? '' : item.session_id)}>{active ? '收起详情' : '查看详情'}</Action>
                <Action icon="share-variant-outline" disabled={sharing || saving || deleting}
                  onPress={() => void share(item.session_id)}>导出 JSON</Action>
                {cloudState?.status === 'uploaded' && <Badge tone="accent" icon="cloud-check">已上传云端</Badge>}
                {cloudState?.status === 'conflict' && <Action danger icon="cloud-alert" disabled={Boolean(uploading)} onPress={() => confirmOverwrite(item.session_id)}>确认覆盖云端</Action>}
                {cloudState?.status !== 'uploaded' && cloudState?.status !== 'conflict' && <Action icon="cloud-upload-outline" disabled={Boolean(uploading)} onPress={() => void upload(item.session_id)}>{uploading === item.session_id ? '正在上传…' : '上传到云端'}</Action>}
                {(!active || !session) && <Action danger icon="trash-can-outline" disabled={sharing || saving || deleting}
                  onPress={() => discard(item)}>删除记录</Action>}
              </View>
              {cloudState && cloudState.status !== 'uploaded' && cloudState.status !== 'conflict' && <Text style={ui.warning} numberOfLines={2}>{cloudState.status === 'pending' ? '待上传：' + (cloudState.last_error ?? '') : '上传失败：' + (cloudState.last_error ?? '')}</Text>}
              {active && !session && !error && <ActivityIndicator color={colors.accent} />}
              {active && session?.session_id === item.session_id && (
                <>
                  {session.session_notes && <Text style={ui.text}>{session.session_notes}</Text>}
                  {session.device_active_kcal !== null && <Text style={ui.muted}>设备活动热量 {session.device_active_kcal} kcal</Text>}
                  {session.exercises.map((exercise) => (
                    <View key={exercise.key} style={styles.section}>
                      <Text style={ui.accent}>{exercise.name} · {exercise.mode}</Text>
                      {exercise.grip !== '不适用' && <Text style={ui.muted}>{exercise.grip}</Text>}
                      {exercise.sets.map(({ key, log, template }) => (
                        <View key={key} style={styles.set}>
                          <Text style={ui.text}>{log.set_type} {log.set_index} · {log.completed ? '完成' : log.skipped_reason ?? '未完成'}</Text>
                          <Text style={ui.muted}>计划 {log.planned_weight_kg ?? '—'} kg × {template.target_reps_range?.join('–') ?? log.planned_reps ?? '—'} 次</Text>
                          <Text style={ui.muted}>实做 {actualLoadText(exercise, log)}</Text>
                          <Text style={ui.muted}>偏差 {loadTypeFor(exercise, log) === 'bodyweight' ? '自重' : `${difference(log.planned_weight_kg, log.actual_weight_kg)} kg`} / {repsDifference(template, log.actual_reps)}</Text>
                          {log.rir !== null && <Text style={ui.muted}>RIR {log.rir === 4 ? '4+' : log.rir}</Text>}
                          {log.form_stable !== null && <Text style={ui.muted}>动作{log.form_stable ? '稳定' : '不稳定'}</Text>}
                          {log.note && <Text style={ui.muted}>{log.note}</Text>}
                          <Text style={ui.muted}>
                            组前休息 · 推荐 {log.rest_before_recommended_sec ?? '—'} 秒 · 实际 {log.rest_before_actual_sec ?? '—'} 秒
                            {log.rest_before_delta_sec !== null ? ` · 偏差 ${signed(log.rest_before_delta_sec)} 秒` : ''}
                          </Text>
                          {edit?.setKey === key && edit.exerciseKey === exercise.key ? (
                            <View style={ui.wrap}>
                              <TextInput style={[ui.input, ui.fill]} value={edit.text} keyboardType="number-pad"
                                placeholder="实际秒数" placeholderTextColor={colors.muted}
                                onChangeText={(text) => setEdit({ ...edit, text })} />
                              <Action primary disabled={saving} onPress={() => void saveRest()}>保存</Action>
                              <Action disabled={saving} onPress={() => setEdit(null)}>取消</Action>
                            </View>
                          ) : log.completed && (
                            <Action disabled={saving} onPress={() => {
                              setError('');
                              setEdit({ exerciseKey: exercise.key, setKey: key, text: String(log.rest_before_actual_sec ?? '') });
                            }}>修正休息</Action>
                          )}
                        </View>
                      ))}
                    </View>
                  ))}
                  {session.cardio.map((cardio, index) => (
                    <Text key={index} style={ui.muted}>
                      {cardio.activity} · {cardio.duration_min} 分钟 · {cardio.intensity}
                      {cardio.device_active_kcal !== null ? ` · ${cardio.device_active_kcal} kcal` : ''}
                      {cardio.note ? ` · ${cardio.note}` : ''}
                    </Text>
                  ))}
                  <Action danger icon="trash-can-outline" disabled={sharing || saving || deleting} onPress={() => discard(item)}>删除记录</Action>
                </>
              )}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  overview: { backgroundColor: '#10201C', borderColor: colors.accentBorder },
  filters: { gap: 10, padding: 14, borderRadius: 18, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border },
  search: { minHeight: 44 },
  metrics: { flexDirection: 'row', gap: 8 },
  metric: { flex: 1, minWidth: 0, borderRadius: 13, padding: 9, backgroundColor: colors.accentWash },
  metricNumber: { color: colors.text, fontSize: 25, fontWeight: '800', fontVariant: ['tabular-nums'] },
  calendar: { minWidth: 57, minHeight: 61, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.infoWash },
  empty: { alignItems: 'center', paddingVertical: 24 },
  emptyIcon: { padding: 12, borderRadius: 14, backgroundColor: colors.infoWash },
  section: { gap: 6, marginTop: 6 },
  set: { gap: 3, padding: 10, borderRadius: 10, backgroundColor: colors.bg },
});

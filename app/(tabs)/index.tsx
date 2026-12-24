import { useCallback, useEffect, useRef, useState } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DashboardQuickLink } from '../../src/components/DashboardQuickLink';
import { PlanEditorModal } from '../../src/components/PlanEditorModal';
import { useExerciseCatalog } from '../../src/components/ExercisePickerModal';
import { getAllExercises } from '../../src/data/exerciseLibrary';
import {
  createBlankDay, deletePlan, deleteWorkoutSession, getActiveWorkout, listPlans, listWorkoutHistory, setActivePlan,
  type LocalPlan, type SessionSummary, type WorkoutSession,
} from '../../src/db/database';
import { cancelRestNotification } from '../../src/hooks/useRestTimer';
import { importWorkoutPlan, planName } from '../../src/services/planImport';
import { Action, Badge, colors, confirmDelete, errorMessage, tap, ui, type IconName } from '../../src/theme/theme';
import { DAY_TYPES, type DayType } from '../../src/types/workout';

const dayIcons: Record<DayType, IconName> = {
  推: 'arrow-top-right', 拉: 'arrow-bottom-left', 腿: 'run', 休: 'weather-night',
  全身: 'dumbbell', 上肢: 'arm-flex-outline', 下肢: 'walk', 有氧: 'heart-pulse',
};

function openDay(dayId: string, planId?: string) {
  router.push({ pathname: '/workout/[dayId]', params: { dayId, ...(planId ? { planId } : {}) } });
}

function ActiveWorkout({ session, busy, discard }: { session: WorkoutSession; busy: boolean; discard: () => void }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.38, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);
  const completed = session.exercises.reduce((count, exercise) => count + exercise.sets.filter(({ log }) => log.completed).length, 0);
  return (
    <View style={[ui.card, styles.active]}>
      <View style={ui.row}>
        <Animated.View style={[styles.dot, { opacity }]} />
        <Text style={ui.warning}>训练进行中</Text>
      </View>
      <Text style={ui.heading}>{session.title}</Text>
      <Text style={ui.muted}>已完成 {completed} 组</Text>
      <View style={ui.wrap}>
        <Action primary icon="play" disabled={busy} onPress={() => openDay(session.day_id)}>继续训练</Action>
        <Action danger icon="trash-can-outline" disabled={busy} onPress={discard}>放弃并删除本次训练</Action>
      </View>
    </View>
  );
}

export default function TodayScreen() {
  const { manage } = useLocalSearchParams<{ manage?: string }>();
  const [plans, setPlans] = useState<LocalPlan[]>([]);
  const [history, setHistory] = useState<SessionSummary[]>([]);
  const [active, setActive] = useState<WorkoutSession | null>(null);
  const [selection, setSelection] = useState<{ planId: string; dayId: string } | null>(null);
  const [editor, setEditor] = useState<{ entry?: LocalPlan } | null>(null);
  const [sheet, setSheet] = useState<'paste' | 'blank' | null>(null);
  const [paste, setPaste] = useState('');
  const [blankTitle, setBlankTitle] = useState('');
  const [blankType, setBlankType] = useState<DayType>('全身');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const locked = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const managementY = useRef(0);
  const { items: customExercises } = useExerciseCatalog();

  const refresh = useCallback(async () => {
    const [entries, session, summaries] = await Promise.all([listPlans(), getActiveWorkout(), listWorkoutHistory()]);
    setPlans(entries);
    setActive(session);
    setHistory(summaries);
  }, []);

  const openManagement = useCallback(() => scroll.current?.scrollTo({ y: managementY.current, animated: true }), []);

  useFocusEffect(useCallback(() => {
    void refresh().catch((reason) => setError(errorMessage(reason))).finally(() => setLoading(false));
  }, [refresh]));

  useEffect(() => {
    if (!manage || loading) return;
    const frame = requestAnimationFrame(openManagement);
    return () => cancelAnimationFrame(frame);
  }, [loading, manage, openManagement]);

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function addPlan(json: string) {
    await importWorkoutPlan(json);
    setSelection(null);
    await refresh();
    setSheet(null);
    setPaste('');
  }

  async function pickFile() {
    const file = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', 'application/octet-stream'], copyToCacheDirectory: true });
    if (!file.canceled) await addPlan(await FileSystem.readAsStringAsync(file.assets[0].uri));
  }

  async function sharePlan(entry: LocalPlan) {
    if (!FileSystem.cacheDirectory || !await Sharing.isAvailableAsync()) throw new Error('当前设备无法分享文件');
    const folder = FileSystem.cacheDirectory + 'fitlog-plans/' + encodeURIComponent(entry.plan.plan_id) + '/';
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
    const path = folder + 'workout-plan.v1.json';
    await FileSystem.writeAsStringAsync(path, JSON.stringify(entry.plan, null, 2) + '\n');
    await Sharing.shareAsync(path, { mimeType: 'application/json', dialogTitle: '分享训练计划' });
  }

  const entry = plans.find(({ isActive }) => isActive);
  const days = entry?.plan.days ?? [];
  const positions = new Map(days.map(({ day_id }, index) => [day_id, index]));
  const completedDays = new Set<string>();
  let lastPosition = -1;
  let cyclePosition = days.length;
  for (const record of history) {
    if (record.source_plan_id !== entry?.plan.plan_id) continue;
    const position = positions.get(record.day_id);
    if (position === undefined) continue;
    if (position >= cyclePosition) break;
    if (lastPosition < 0) lastPosition = position;
    cyclePosition = position;
    completedDays.add(record.day_id);
  }
  const next = days.length ? days[(lastPosition + 1) % days.length] : undefined;
  const preview = (selection?.planId === entry?.plan.plan_id
    ? days.find((day) => day.day_id === selection?.dayId) : undefined) ?? next;
  const catalog = new Map(getAllExercises(customExercises).map((definition) => [definition.id, definition]));
  const round = entry?.plan.round ?? preview?.round ?? 1;

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'left', 'right']}>
      <ScrollView ref={scroll} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <Text style={ui.title}>今日训练</Text>
        <DashboardQuickLink />
        <View style={[ui.card, styles.hero]}>
          <View style={ui.row}>
            <View style={styles.heroIcon}><MaterialCommunityIcons name="dumbbell" size={26} color={colors.accent} /></View>
            <View style={ui.fill}>
              <Text style={ui.label}>当前训练计划</Text>
              <Text style={ui.heading}>{entry ? planName(entry.plan) : loading ? '正在载入…' : '暂无训练计划'}</Text>
            </View>
            {!!entry && <Badge tone="accent">第 {round} 轮</Badge>}
          </View>
          <View style={ui.wrap}>
            <Action icon="swap-horizontal" disabled={loading} onPress={openManagement}>切换 / 管理计划</Action>
            <Action primary icon="plus" disabled={busy || loading} onPress={() => setEditor({})}>新建计划</Action>
          </View>
        </View>

        {active && <ActiveWorkout session={active} busy={busy} discard={() => confirmDelete(
          '放弃并删除本次训练', `「${active.title}」的本次记录和已录入的组次将永久删除。`,
          () => void run(async () => {
            await deleteWorkoutSession(active.session_id);
            if (active.activeRest) await cancelRestNotification(active.session_id, active.activeRest).catch(() => {});
            await refresh();
          }),
        )} />}
        {loading && <ActivityIndicator color={colors.accent} />}
        {entry && preview && (
          <>
            <View style={ui.row}>
              <Text style={[ui.heading, ui.fill]}>训练日轮转</Text>
              <Text style={ui.muted}>{days.length} 天</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rotation}>
              {days.map((day, index) => {
                const done = completedDays.has(day.day_id);
                return (
                  <Pressable key={day.day_id} accessibilityRole="button" accessibilityState={{ selected: day === preview }}
                    accessibilityLabel={`第 ${index + 1} 天，${day.title}`}
                    onPress={() => { tap(); setSelection({ planId: entry.plan.plan_id, dayId: day.day_id }); }}
                    style={({ pressed }) => [ui.card, styles.day, day === preview && styles.daySelected, pressed && styles.pressed]}>
                    <View style={ui.row}>
                      <MaterialCommunityIcons name={dayIcons[day.day_type]} size={21} color={day === preview ? colors.accent : colors.muted} />
                      <Text style={ui.label}>第 {index + 1} 天</Text>
                    </View>
                    <Text style={ui.subtitle} numberOfLines={2}>{day.title}</Text>
                    <Text style={ui.muted}>{day.exercises.length} 个动作</Text>
                    <Badge tone={day === next ? 'accent' : done ? 'info' : 'neutral'}>
                      {day === next ? '下次训练' : done ? '已完成' : '待训练'}
                    </Badge>
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={ui.card}>
              <View style={ui.row}>
                <Text style={[ui.heading, ui.fill]}>{preview.title}</Text>
                <Badge tone="info">{preview.day_type}</Badge>
              </View>
              {preview.coach_notes && <Text style={ui.muted}>{preview.coach_notes}</Text>}
              {preview.exercises.length === 0 && <Text style={ui.muted}>
                {preview.day_type === '休' ? '今天安排休息。可以记录有氧或恢复活动。' : '这一天暂无预设动作。开练后也可以从动作库添加。'}
              </Text>}
              {[...preview.exercises].sort((a, b) => a.order - b.order).map((item, index) => {
                const def = catalog.get(item.exercise_id);
                const target = [...new Set(item.working_sets.map(({ target_reps, target_reps_range }) =>
                  target_reps_range?.join('–') ?? target_reps ?? '—'))].join(' / ');
                return (
                  <View key={item.order} style={[ui.row, styles.exercise]}>
                    <View style={styles.number}><Text style={ui.accent}>{String(index + 1).padStart(2, '0')}</Text></View>
                    <View style={ui.fill}>
                      <Text style={ui.subtitle}>{item.name}</Text>
                      <View style={[ui.wrap, styles.tags]}>
                        {def && <><Badge>{def.muscle_group}</Badge><Badge>{def.equipment}</Badge></>}
                        {item.optional && <Badge>选做</Badge>}
                      </View>
                      <Text style={ui.muted}>{item.working_sets.length} 工作组{target ? ` × ${target} 次` : ''} · 休息 {item.recommended_rest_sec} 秒</Text>
                    </View>
                  </View>
                );
              })}
              <Action primary icon="play" disabled={busy || Boolean(active)} onPress={() => openDay(preview.day_id, entry.plan.plan_id)}>
                {preview.day_type === '休' ? '记录休息日' : '开始本次训练'}
              </Action>
            </View>
          </>
        )}

        <View onLayout={(event) => { managementY.current = event.nativeEvent.layout.y; }} style={styles.management}>
          <Text style={ui.heading}>我的训练计划</Text>
          {plans.map((item) => (
            <View key={item.plan.plan_id} style={ui.card}>
              <View style={ui.row}>
                <View style={ui.fill}>
                  <Text style={ui.subtitle}>{planName(item.plan)}</Text>
                  <Text style={ui.muted}>{item.plan.days.length} 个训练日{item.isFree ? ' · 自由训练' : ''}</Text>
                </View>
                {item.isActive && <Badge tone="accent" icon="check">当前计划</Badge>}
              </View>
              {!!item.plan.cycle_note && <Text style={ui.muted}>{item.plan.cycle_note}</Text>}
              <View style={ui.wrap}>
                {!item.isActive && <Action icon="swap-horizontal" disabled={busy} onPress={() => void run(async () => {
                  await setActivePlan(item.plan.plan_id);
                  setSelection(null);
                  await refresh();
                  scroll.current?.scrollTo({ y: 0, animated: true });
                })}>设为当前</Action>}
                <Action icon="pencil-outline" disabled={busy} onPress={() => setEditor({ entry: item })}>编辑</Action>
                <Action icon="share-variant-outline" disabled={busy} onPress={() => void run(() => sharePlan(item))}>分享 JSON</Action>
                <Action danger icon="trash-can-outline" disabled={busy} onPress={() => {
                  if (plans.length === 1) {
                    setError('请至少保留一份训练计划。新建或导入另一份计划后即可删除。');
                    return;
                  }
                  confirmDelete('删除训练计划', `确定删除「${planName(item.plan)}」？${item.isActive ? '将自动启用剩余最新计划。' : ''} 已保存的训练记录仍可查看。`,
                    () => void run(async () => { await deletePlan(item.plan.plan_id); await refresh(); }));
                }}>删除</Action>
              </View>
            </View>
          ))}
          {!sheet && !!error && <Text accessibilityLiveRegion="polite" style={ui.warning}>{error}</Text>}
          <View style={ui.wrap}>
            <Action icon="file-import-outline" disabled={busy} onPress={() => void run(pickFile)}>导入 JSON 文件</Action>
            <Action icon="clipboard-text-outline" disabled={busy} onPress={() => { setError(''); setSheet('paste'); }}>粘贴 JSON</Action>
            <Action icon="lightning-bolt-outline" disabled={busy || Boolean(active)} onPress={() => { setError(''); setSheet('blank'); }}>自由训练</Action>
          </View>
        </View>
      </ScrollView>

      {editor && <PlanEditorModal existing={editor.entry?.plan} isActive={editor.entry?.isActive ?? false}
        onClose={() => setEditor(null)} onSaved={async () => {
          setSelection(null);
          await refresh();
          scroll.current?.scrollTo({ y: 0, animated: true });
        }} />}
      {sheet && (
        <Modal visible animationType="slide" transparent onRequestClose={() => { if (!busy) setSheet(null); }}>
          <SafeAreaView style={ui.backdrop}>
            <ScrollView style={ui.sheet} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
              <Text style={ui.heading}>{sheet === 'paste' ? '粘贴训练计划' : '自由训练'}</Text>
              {sheet === 'paste' ? (
                <TextInput multiline value={paste} onChangeText={setPaste} autoCorrect={false} autoCapitalize="none"
                  placeholder="粘贴 workout-plan.v1 JSON" placeholderTextColor={colors.muted} style={[ui.input, styles.json]} />
              ) : (
                <>
                  <TextInput value={blankTitle} onChangeText={setBlankTitle} placeholder="训练名称" placeholderTextColor={colors.muted} style={ui.input} />
                  <View style={ui.wrap}>{DAY_TYPES.map((type) => <Action key={type} pill selected={type === blankType}
                    onPress={() => setBlankType(type)}>{type}</Action>)}</View>
                </>
              )}
              {!!error && <Text accessibilityLiveRegion="polite" style={ui.warning}>{error}</Text>}
              <Action primary disabled={busy} onPress={() => void run(async () => {
                if (sheet === 'paste') return addPlan(paste);
                if (!blankTitle.trim()) throw new Error('请填写训练名称');
                const day = await createBlankDay(blankTitle.trim(), blankType, round);
                setSheet(null);
                setBlankTitle('');
                openDay(day.dayId, day.planId);
              })}>{sheet === 'paste' ? '导入并设为当前计划' : '新建并开始'}</Action>
              <Action disabled={busy} onPress={() => setSheet(null)}>取消</Action>
            </ScrollView>
          </SafeAreaView>
        </Modal>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: '#111F1C', borderColor: colors.accentBorder, gap: 17, paddingVertical: 19 },
  heroIcon: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentWash },
  active: { backgroundColor: '#211C14', borderColor: 'rgba(245,158,11,0.32)' },
  dot: { height: 9, width: 9, borderRadius: 5, backgroundColor: colors.warning },
  rotation: { gap: 9 },
  day: { width: 143, padding: 12, gap: 6 },
  daySelected: { borderColor: colors.accentBorder, backgroundColor: '#13231E' },
  pressed: { opacity: 0.67 },
  exercise: { paddingVertical: 9, borderTopWidth: 1, borderColor: colors.border, gap: 10 },
  number: { width: 35, height: 35, borderRadius: 11, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.accentWash },
  tags: { marginVertical: 3, gap: 4 },
  management: { gap: 12 },
  json: { minHeight: 170, textAlignVertical: 'top', fontFamily: 'monospace' },
});

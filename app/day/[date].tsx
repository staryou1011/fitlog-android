import { useCallback, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DashboardNutritionCards, DashboardPeriodCard } from '../../src/components/DashboardNutrition';
import { DashboardSyncModal, SyncFeedback, SyncRefresh, SyncTime } from '../../src/components/DashboardSync';
import { previewEntries, previewPeriod } from '../../src/data/dashboardPreview';
import { createBlankDay, getDashboardDays, getDashboardDayWorkouts, type WorkoutSession } from '../../src/db/database';
import { useDashboardFeed } from '../../src/hooks/useDashboardFeed';
import { dateHeading, isDashboardDate, localDateKey, moveDashboardDate } from '../../src/services/dashboardDates';
import { pickDashboardFeedFile } from '../../src/services/dashboardFeed';
import { mergeDashboardTraining } from '../../src/services/dashboardView';
import { Action, Badge, colors, errorMessage, ui } from '../../src/theme/theme';
import type { DailyDashboardEntry } from '../../src/types/dashboardFeed';

function openWorkout(dayId: string, planId?: string, workoutDate?: string) {
  router.push({ pathname: '/workout/[dayId]', params: { dayId, planId, workoutDate } });
}

function SessionAction({ session }: { session: WorkoutSession }) {
  return session.ended_at
    ? <Action icon="clipboard-text-outline" onPress={() => router.push({
      pathname: '/(tabs)/history', params: { session: session.session_id, detail: String(Date.now()) },
    })}>查看训练详情</Action>
    : <Action primary icon="play" onPress={() => openWorkout(session.day_id)}>继续训练</Action>;
}

type WorkoutContext = Awaited<ReturnType<typeof getDashboardDayWorkouts>>;
type DayData = { date: string; entry: DailyDashboardEntry | undefined; context: WorkoutContext };

function WorkoutCard({ data, startFree, starting, today }: {
  data: DayData; startFree: () => void; starting: boolean; today: string;
}) {
  const { training, status, session, rows, planned, otherSessions } = mergeDashboardTraining(data.entry?.training, data.context);
  const blocked = data.context.hasActiveWorkout;
  const totalSets = session?.exercises.flatMap(({ sets }) => sets) ?? [];
  const completed = totalSets.filter(({ log }) => log.completed).length;
  const state = {
    planned: { label: '未开始', tone: 'neutral' },
    rest: { label: '休息日', tone: 'neutral' },
    active: { label: '进行中', tone: 'warning' },
    completed: { label: '已完成', tone: 'accent' },
  } as const;

  return <>
    {training && <View style={ui.card}>
      <View style={[ui.wrap, { justifyContent: 'space-between' }]}>
        <Text style={ui.label}>训练计划与进度</Text>
        <Badge tone={state[status].tone}>{state[status].label}</Badge>
      </View>
      <Text style={ui.heading}>{training.title}</Text>
      <View style={ui.wrap}>
        <Badge tone="info">{training.day_type}</Badge>
        {training.round != null && <Badge>第 {training.round} 轮</Badge>}
        {session && <Badge tone="accent">已完成 {completed} / {totalSets.length} 组</Badge>}
      </View>
      {training.subtitle ? <Text style={ui.muted}>{training.subtitle}</Text> : null}
      {training.summary_text ? <Text style={ui.text}>{training.summary_text}</Text> : null}
      {rows.map(({ exercise, actual }, index) => <View key={index} style={[ui.divider, { paddingTop: 8, gap: 3 }]}>
        <Text style={ui.subtitle}>{exercise.name}</Text>
        <Text style={ui.muted}>{exercise.sets_summary}{exercise.rest_sec != null ? ` · 休息 ${exercise.rest_sec} 秒` : ''}</Text>
        {actual && <Text style={ui.accent}>实做 {actual.sets.filter(({ log }) => log.completed).length} / {actual.sets.length} 组</Text>}
        {exercise.note ? <Text style={ui.muted}>{exercise.note}</Text> : null}
      </View>)}
      {session ? <SessionAction session={session} /> : status === 'planned' && <>
        {data.date !== today && !blocked && <Text style={ui.muted}>本次训练将计入 {dateHeading(data.date)}。</Text>}
        {blocked && <Text style={ui.muted}>请先结束正在进行的训练。</Text>}
        {planned ? <Action primary icon="play" disabled={blocked}
          onPress={() => openWorkout(planned.day.day_id, planned.planId, data.date)}>立即开始训练</Action>
          : <Action icon="lightning-bolt-outline" disabled={blocked || starting} onPress={startFree}>开始自由训练</Action>}
      </>}
    </View>}
    {otherSessions.map((record) => <View key={record.session_id} style={ui.card}>
      <View style={[ui.wrap, { justifyContent: 'space-between' }]}>
        <Text style={ui.subtitle}>{record.title}</Text>
        <Badge tone={record.ended_at ? 'accent' : 'warning'}>{record.ended_at ? '已完成' : '进行中'}</Badge>
      </View>
      <SessionAction session={record} />
    </View>)}
  </>;
}

export default function DailyDashboard() {
  const today = localDateKey();
  const { date: param } = useLocalSearchParams<{ date?: string }>();
  const valid = !!param && isDashboardDate(param);
  const date = valid ? param : today;
  const [data, setData] = useState<DayData>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [starting, setStarting] = useState(false);
  const lock = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const { info, busy, revision, refresh, run } = useDashboardFeed();
  const preview = info?.preview === true;

  useFocusEffect(useCallback(() => {
    if (!valid) return;
    let live = true;
    setError('');
    async function load() {
      const entry = preview ? previewEntries(today).find((entry) => entry.date === date) : (await getDashboardDays(date))[0];
      const context = await getDashboardDayWorkouts(date, entry?.training?.day_id ?? null, date === today && !entry?.training);
      if (live) setData({ date, entry, context });
    }
    void load().catch((reason) => {
      if (live) setError(errorMessage(reason));
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => { live = false; };
  }, [date, preview, revision, today, valid]));

  const current = data?.date === date ? data : undefined;
  const prev = moveDashboardDate(date, -1);
  const next = moveDashboardDate(date, 1);
  const period = preview ? previewPeriod : info?.period;

  function changeDay(newDate: string) {
    setLoading(true);
    setError('');
    router.setParams({ date: newDate });
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  async function freeWorkout() {
    if (lock.current) return;
    lock.current = true;
    setStarting(true);
    setError('');
    try {
      const { training } = current?.entry ?? {};
      const day = await createBlankDay(training?.title ?? '自由训练', '全身', training?.round ?? 1);
      openWorkout(day.dayId, day.planId, date);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      lock.current = false;
      setStarting(false);
    }
  }

  return <SafeAreaView style={ui.screen} edges={['top', 'left', 'right', 'bottom']}>
    <View style={ui.toolbar}>
      <Action icon="calendar-month-outline" disabled={starting} onPress={() => router.dismissTo({
        pathname: '/(tabs)/dashboard', params: { date },
      })}>日历</Action>
      <View style={ui.fill}><Text numberOfLines={1} style={ui.subtitle}>每日训吃</Text><SyncTime /></View>
      <SyncRefresh compact />
      <Action icon="cog-outline" label="同步源设置" onPress={() => setModal(true)} />
    </View>
    <ScrollView ref={scroll} contentContainerStyle={ui.content}>
      <View style={ui.row}>
        <Action icon="chevron-left" label="前一天" disabled={prev === date || starting} onPress={() => changeDay(prev)} />
        <View style={[ui.fill, { alignItems: 'center', gap: 3 }]}>
          <Text accessibilityRole="header" style={ui.heading}>{valid ? dateHeading(date) : '日期无效'}</Text>
          {date === today && valid && <Badge tone="accent">今天</Badge>}
        </View>
        <Action icon="chevron-right" label="后一天" disabled={next === date || starting} onPress={() => changeDay(next)} />
      </View>
      <SyncFeedback />
      {!!error && <Text style={ui.warning}>{error}</Text>}
      {!valid ? <Action onPress={() => changeDay(today)}>查看今天</Action>
        : !current && loading ? <ActivityIndicator color={colors.accent} /> : null}
      {current && <>
        {preview && current.entry && <Badge tone="warning" icon="eye-outline">示例预览</Badge>}
        {date === today && !preview && !!info?.coachNote && <View style={ui.card}>
          <Text style={ui.label}>教练寄语</Text><Text style={ui.text}>{info.coachNote}</Text>
        </View>}
        <WorkoutCard data={current} today={today} starting={starting} startFree={() => void freeWorkout()} />
        {current.entry?.nutrition && <DashboardNutritionCards key={date + ':' + revision} nutrition={current.entry.nutrition} />}
        {!current.entry?.nutrition && !current.entry?.training && !current.context.sessions.length && !current.context.planned && (
          <View style={ui.card}>
            <Text style={ui.heading}>这天还没有面板数据</Text>
            <Text style={ui.muted}>同步或导入一份面板，即可查看当天的训练与食谱。</Text>
            <Action primary icon="refresh" disabled={busy} onPress={() => void refresh()}>拉取最新面板</Action>
            <Action icon="file-import-outline" disabled={busy} onPress={() => void run(pickDashboardFeedFile)}>导入本地面板 JSON</Action>
            <Action icon="lightning-bolt-outline" disabled={current.context.hasActiveWorkout || starting}
              onPress={() => void freeWorkout()}>开始自由训练</Action>
          </View>
        )}
        {current.entry?.nutrition && period && <DashboardPeriodCard period={period} />}
      </>}
    </ScrollView>
    <DashboardSyncModal visible={modal} onClose={() => setModal(false)} />
  </SafeAreaView>;
}

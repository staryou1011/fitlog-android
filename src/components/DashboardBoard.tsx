import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DashboardSyncModal, SyncFeedback, SyncRefresh, SyncTime } from './DashboardSync';
import { Donut, DualTrack, SparkLine, StackedBar, StackedBars } from './FitLogCharts';
import { DashboardNutritionCards, DashboardPeriodCard } from './DashboardNutrition';
import { PlanManager } from './PlanManager';
import { previewEntries } from '../data/dashboardPreview';
import {
  createBlankDay, getActiveWorkout, getDashboardCalendarWorkouts, getDashboardDayWorkouts, getDashboardDays,
  type WorkoutSession,
} from '../db/database';
import { useDashboardFeed } from '../hooks/useDashboardFeed';
import { calendarDates, dateHeading, isDashboardDate, localDateKey, moveDashboardDate, moveDashboardMonth } from '../services/dashboardDates';
import { mergeActualTraining, mergeDashboardTraining } from '../services/dashboardView';
import { Action, Badge, colors, errorMessage, ui } from '../theme/theme';
import type {
  ActualExercise, ActualNutrition, DailyDashboardEntry, EnergyStatus, NullableNutritionTotals,
} from '../types/dashboardFeed';

type BoardTab = 'energy' | 'training' | 'nutrition' | 'plan';
const tabs: Array<{ key: BoardTab; label: string; icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'] }> = [
  { key: 'energy', label: '能量与赤字', icon: 'scale-balance' },
  { key: 'training', label: '实际训练', icon: 'dumbbell' },
  { key: 'nutrition', label: '实际饮食', icon: 'food-apple-outline' },
  { key: 'plan', label: '计划与日历', icon: 'calendar-month-outline' },
];

const energyColor: Record<EnergyStatus, string> = {
  deficit: colors.accent, maintenance: colors.info, surplus: colors.warning, incomplete: colors.subtle,
};
const macroColors = [colors.info, '#A78BFA', colors.warning];

function amount(value: number | null | undefined, digits = 0) {
  return value == null || !Number.isFinite(value) ? '暂无' : Number(value.toFixed(digits)).toLocaleString('zh-CN');
}

function optional(value: number | null | undefined, suffix = '') {
  return value == null ? '未记' : `${amount(value, 1)}${suffix}`;
}

function statusLabel(status: EnergyStatus | undefined) {
  return status === 'deficit' ? '赤字' : status === 'surplus' ? '盈余' : status === 'maintenance' ? '维持' : '未完成';
}

function FocusCard({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[ui.card, styles.focusCard, style]}>{children}</View>;
}

function CardHeading({ icon, eyebrow, title, right }: { icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; eyebrow?: string; title: string; right?: React.ReactNode }) {
  return <View style={ui.row}>
    <View style={styles.cardIcon}><MaterialCommunityIcons name={icon} size={20} color={colors.accent} /></View>
    <View style={ui.fill}><Text style={ui.label}>{eyebrow}</Text><Text style={ui.heading}>{title}</Text></View>
    {right}
  </View>;
}

function Metric({ label, value, tone = colors.text }: { label: string; value: string; tone?: string }) {
  return <View style={styles.metric}><Text style={ui.label}>{label}</Text><Text style={[styles.metricValue, { color: tone }]}>{value}</Text></View>;
}

function EstimateNote({ text }: { text?: string | null }) {
  return <View style={styles.estimate}><MaterialCommunityIcons name="calculator-variant-outline" size={14} color={colors.warning} /><Text style={styles.estimateText}>公式估算{text ? ` · ${text}` : ''}</Text></View>;
}

function DateBar({ date, today, onChange }: { date: string; today: string; onChange: (date: string) => void }) {
  return <View style={styles.dateBar}>
    <Action icon="chevron-left" label="前一天" disabled={date === '0001-01-01'} onPress={() => onChange(moveDashboardDate(date, -1))} />
    <View style={styles.dateCenter}><Text style={ui.subtitle}>{dateHeading(date)}</Text>{date === today && <Badge tone="accent">今天</Badge>}</View>
    <Action icon="chevron-right" label="后一天" disabled={date === '9999-12-31'} onPress={() => onChange(moveDashboardDate(date, 1))} />
  </View>;
}

function SegmentBar({ selected, onSelect }: { selected: BoardTab; onSelect: (tab: BoardTab) => void }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.segments}>
    {tabs.map((tab) => <Pressable key={tab.key} accessibilityRole="tab" accessibilityState={{ selected: selected === tab.key }}
      onPress={() => onSelect(tab.key)} style={[styles.segment, selected === tab.key && styles.segmentSelected]}>
      <MaterialCommunityIcons name={tab.icon} size={15} color={selected === tab.key ? colors.accent : colors.muted} />
      <Text style={[styles.segmentText, selected === tab.key && styles.segmentTextSelected]}>{tab.label}</Text>
    </Pressable>)}
  </ScrollView>;
}

function EnergyView({ entry, week, info }: { entry?: DailyDashboardEntry; week: DailyDashboardEntry[]; info: ReturnType<typeof useDashboardFeed>['info'] }) {
  if (!entry) return <FocusCard><Text style={ui.subtitle}>暂无面板数据</Text><Text style={ui.muted}>同步或导入 dashboard-feed.v1 JSON 后，这里会显示真实数据。</Text></FocusCard>;
  const energy = entry?.energy_balance;
  const status = energy?.status ?? 'incomplete';
  const energyDays = week.map((item) => item.energy_balance?.estimated_deficit_kcal ?? null);
  const intake = week.map((item) => item.energy_balance?.intake_kcal ?? null);
  const tdee = week.map((item) => item.energy_balance?.estimated_tdee_kcal ?? null);
  const weightSeries = info?.periodEnergySummary?.morning_weight_series ?? week.map((item) => ({ date: item.date, weight_kg: item.energy_balance?.morning_weight_kg ?? null }));
  const expenditure = energy ? [energy.baseline_tdee_kcal, energy.strength_kcal, energy.cardio_kcal, energy.stairs_kcal] : [];
  return <>
    <FocusCard style={{ borderColor: energyColor[status], backgroundColor: '#111D1A' }}>
      <CardHeading icon="scale-balance" eyebrow="今日能量平衡" title={statusLabel(status)} right={<Badge tone={status === 'deficit' ? 'accent' : status === 'surplus' ? 'warning' : 'neutral'}>{statusLabel(status)}</Badge>} />
      <View style={styles.energyHero}><Text style={[styles.heroNumber, { color: energyColor[status] }]}>{energy?.estimated_deficit_kcal == null ? '暂无' : energy.estimated_deficit_kcal === 0 ? '0' : `${energy.estimated_deficit_kcal > 0 ? '−' : '+'}${amount(Math.abs(energy.estimated_deficit_kcal))}`}</Text>{energy?.estimated_deficit_kcal != null && <Text style={ui.muted}>kcal {status === 'deficit' ? '赤字' : status === 'surplus' ? '盈余' : ''}</Text>}</View>
      <View style={styles.metrics}><Metric label="摄入" value={optional(energy?.intake_kcal, ' kcal')} /><Metric label="估算 TDEE" value={optional(energy?.estimated_tdee_kcal, ' kcal')} /><Metric label="晨重" value={optional(energy?.morning_weight_kg, ' kg')} /></View>
      <EstimateNote text={energy?.estimated_tdee_range_kcal ? `${amount(energy.estimated_tdee_range_kcal[0])}–${amount(energy.estimated_tdee_range_kcal[1])} kcal` : undefined} />
      {energy?.note && <Text style={ui.muted}>{energy.note}</Text>}
      {(!energy || energy.status === 'incomplete') && <Text style={ui.muted}>饮食或训练数据未完整记录，赤字保持暂无。</Text>}
    </FocusCard>
    <FocusCard>
      <CardHeading icon="chart-timeline-variant" eyebrow="最近 7 日" title="摄入与消耗" />
      <View style={styles.legend}><Text style={[ui.label, { color: colors.accent }]}>摄入</Text><Text style={[ui.label, { color: colors.info }]}>估算 TDEE</Text></View>
      <DualTrack first={entry?.energy_balance?.intake_kcal ?? null} second={entry?.energy_balance?.estimated_tdee_kcal ?? null}
        label={`摄入 ${optional(entry?.energy_balance?.intake_kcal, ' kcal')}，估算 TDEE ${optional(entry?.energy_balance?.estimated_tdee_kcal, ' kcal')}`} />
      <SparkLine values={intake} color={colors.accent} label="最近 7 日摄入趋势" />
      <SparkLine values={tdee} color={colors.info} label="最近 7 日估算 TDEE 趋势" />
      <SparkLine values={energyDays} color={colors.accent} label="最近 7 日估算赤字趋势" />
      <Text style={ui.muted}>最近日期赤字 {optional(energyDays[energyDays.length - 1], ' kcal')}，缺失日期保持空缺。</Text>
    </FocusCard>
    <FocusCard>
      <CardHeading icon="chart-bar" eyebrow="消耗拆解" title="今日估算来源" />
      {energy ? <>
        <StackedBar segments={expenditure} colorsBySegment={[colors.info, colors.accent, '#A78BFA', colors.warning]} label="基础、力量、有氧和楼梯消耗拆解" />
        <View style={styles.legend}><Text style={ui.label}>基础 {optional(energy.baseline_tdee_kcal, ' kcal')}</Text><Text style={ui.label}>力量 {optional(energy.strength_kcal, ' kcal')}</Text><Text style={ui.label}>有氧 {optional(energy.cardio_kcal, ' kcal')}</Text><Text style={ui.label}>楼梯 {optional(energy.stairs_kcal, ' kcal')}</Text></View>
      </> : <Text style={ui.muted}>暂无消耗拆解。</Text>}
      {weightSeries.some((point) => point.weight_kg !== null) ? <SparkLine values={weightSeries.map((point) => point.weight_kg)} color={colors.info} label="晨重趋势" /> : <Text style={ui.muted}>晨重趋势暂无数据，记录晨重后将在这里显示。</Text>}
    </FocusCard>
    {info?.periodEnergySummary && <EnergyPeriodCard summary={info.periodEnergySummary} profile={info.energyProfile} />}
  </>;
}

function EnergyPeriodCard({ summary, profile }: { summary: NonNullable<ReturnType<typeof useDashboardFeed>['info']>['periodEnergySummary']; profile: NonNullable<ReturnType<typeof useDashboardFeed>['info']>['energyProfile'] }) {
  const [open, setOpen] = useState(false);
  if (!summary) return null;
  return <FocusCard>
    <View style={ui.row}><View style={ui.fill}><Text style={ui.label}>周期能量总结</Text><Text style={ui.heading}>{summary.window_days} 日窗口</Text></View><Badge tone="info">公式估算</Badge></View>
    <View style={styles.metrics}><Metric label="完整饮食日" value={`${summary.complete_diet_days} / ${summary.window_days}`} /><Metric label="累计赤字" value={optional(summary.total_estimated_deficit_kcal, ' kcal')} /><Metric label="理论减脂" value={optional(summary.theoretical_fat_loss_kg, ' kg')} /></View>
    <Text style={ui.muted}>日均估算赤字 {optional(summary.avg_daily_deficit_kcal, ' kcal')}，客户端直接使用后端值。</Text>
    <Action icon={open ? 'chevron-up' : 'chevron-down'} onPress={() => setOpen((value) => !value)}>{open ? '收起估算说明' : '展开估算说明'}</Action>
    {open && profile && <View style={styles.setList}><Text style={ui.muted}>BMR {amount(profile.bmr_kcal)} kcal · 久坐基线 {amount(profile.sedentary_baseline_kcal)} kcal</Text><Text style={ui.muted}>力量训练默认 {amount(profile.strength_session_default_kcal)} kcal · 楼层上下行按后端公式估算</Text>{profile.commute_note && <Text style={ui.muted}>{profile.commute_note}</Text>}</View>}
  </FocusCard>;
}

function loadLabel(value: string) { return value === 'bodyweight' ? '自重' : value === 'bodyweight_plus' ? '自重+' : '负重'; }

function TrainingExercise({ exercise }: { exercise: ActualExercise }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.detailRow}>
    <Pressable style={ui.row} onPress={() => setOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
      <View style={ui.fill}><Text style={ui.subtitle}>{exercise.name}</Text><Text style={ui.muted}>{loadLabel(exercise.load_type)} · {exercise.working_sets} 工作组 · {exercise.warmup_sets} 热身组 · {optional(exercise.total_reps, ' 次')}</Text></View>
      <Badge tone={exercise.load_type === 'bodyweight' ? 'info' : exercise.load_type === 'bodyweight_plus' ? 'warning' : 'neutral'}>{open ? '收起' : '明细'}</Badge>
    </Pressable>
    {open && <View style={styles.setList}>{exercise.sets.map((set) => <Text key={`${set.set_index}-${set.is_warmup ? 'w' : 'x'}`} style={ui.muted}>{set.is_warmup ? '热身' : '工作'} {set.set_index} · {loadLabel(set.load_type)} · {set.load_type === 'weighted' ? optional(set.weight_kg, ' kg') : set.load_type === 'bodyweight_plus' ? `+${optional(set.extra_load_kg, ' kg')}` : '自重'} · {optional(set.reps, ' 次')} · RIR {set.rir == null ? '未记' : set.rir}</Text>)}</View>}
  </View>;
}

function LocalTraining({ session }: { session: WorkoutSession }) {
  const done = session.exercises.flatMap(({ sets }) => sets).filter(({ log }) => log.completed).length;
  const total = session.exercises.flatMap(({ sets }) => sets).length;
  return <FocusCard style={{ borderColor: colors.info, backgroundColor: '#111A22' }}>
    <CardHeading icon="progress-clock" eyebrow={session.ended_at ? '本地待同步' : '本地记录'} title={session.title} right={<Badge tone="info">{session.ended_at ? '待同步' : '进行中'}</Badge>} />
    <Text style={ui.muted}>已完成 {done} / {total} 组 · {session.date}</Text>
    <Action primary icon={session.ended_at ? 'clipboard-text-outline' : 'play'} onPress={() => {
      if (session.ended_at) router.push({ pathname: '/(tabs)/history', params: { session: session.session_id, detail: String(Date.now()) } });
      else router.push({ pathname: '/workout/[dayId]', params: { dayId: session.day_id } });
    }}>{session.ended_at ? '查看记录' : '继续训练'}</Action>
  </FocusCard>;
}

function TrainingView({ entry, context, active, info }: { entry?: DailyDashboardEntry; context: Awaited<ReturnType<typeof getDashboardDayWorkouts>>; active: WorkoutSession | null; info: ReturnType<typeof useDashboardFeed>['info'] }) {
  const actual = entry?.actual_training;
  const localTraining = mergeActualTraining(actual, context.sessions);
  const feedExercises = actual?.exercises ?? [];
  const merged = mergeDashboardTraining(entry?.training, context);
  const progress = info?.trainingProgress;
  const normal = progress?.bench_8x8_normal ?? [];
  const narrow = progress?.bench_8x8_narrow ?? [];
  return <>
    {active && <LocalTraining session={active} />}
    {!actual?.has_workout && localTraining.pendingLocal.map((session) => <LocalTraining key={session.session_id} session={session} />)}
    <FocusCard>
      <CardHeading icon="dumbbell" eyebrow="工作簿实际记录" title={actual?.session_label ?? merged.training?.title ?? '今日训练'} right={<Badge tone={actual?.has_workout ? 'accent' : 'neutral'}>{actual?.has_workout ? '已记录' : '暂无'}</Badge>} />
      {actual?.has_workout ? <>
        <View style={styles.metrics}><Metric label="时长" value={optional(actual.duration_min, ' min')} /><Metric label="总容量" value={optional(actual.total_volume_kg, ' kg')} /><Metric label="工作组" value={optional(actual.working_sets_count)} /><Metric label="平均 RIR" value={optional(actual.avg_rir)} /></View>
        <Text style={ui.muted}>最后一组 RIR {actual.last_set_rir == null ? '未记' : actual.last_set_rir} · 公式估算热量只在能量看板显示。</Text>
      </> : <Text style={ui.muted}>当天还没有同步的实际训练记录。</Text>}
      {feedExercises.map((exercise) => <TrainingExercise key={exercise.name} exercise={exercise} />)}
      {!actual?.has_workout && merged.status === 'planned' && merged.planned && <Action primary icon="play" disabled={context.hasActiveWorkout}
        onPress={() => router.push({ pathname: '/workout/[dayId]', params: { dayId: merged.planned!.day.day_id, planId: merged.planned!.planId, workoutDate: entry?.date } })}>开始今日训练</Action>}
    </FocusCard>
    <FocusCard>
      <CardHeading icon="chart-line" eyebrow="卧推进度" title="8×8 双握距" />
      {normal.length + narrow.length ? <>
        <SparkLine values={normal.map((point) => point.avg_weight_kg)} color={colors.info} label="卧推正常握渐进负荷" />
        {narrow.length > 0 && <SparkLine values={narrow.map((point) => point.avg_weight_kg)} color="#A78BFA" label="卧推窄握渐进负荷" />}
        <View style={styles.legend}><Text style={[ui.label, { color: colors.info }]}>正常握 {normal.length} 条</Text><Text style={[ui.label, { color: '#A78BFA' }]}>窄握 {narrow.length} 条</Text></View>
      </> : <Text style={ui.muted}>暂无卧推 8×8 记录，完成训练后将在这里显示。</Text>}
    </FocusCard>
  </>;
}

function MacroSummary({ totals, hasLogs }: { totals: NullableNutritionTotals | null; hasLogs: boolean }) {
  const hasMacro = totals && [totals.protein_g, totals.carbs_g, totals.fat_g].some((value) => value !== null);
  if (!hasLogs) return <Text style={ui.muted}>当日暂无饮食记录</Text>;
  if (!hasMacro) return <Text style={ui.muted}>宏量数据暂缺（未记）</Text>;
  const value = (input: number | null) => input ?? 0;
  return <View style={styles.macroSummary}>
    <Donut values={[value(totals.protein_g) * 4, value(totals.carbs_g) * 4, value(totals.fat_g) * 9]} colorsBySegment={macroColors}
      label={`蛋白质 ${optional(totals.protein_g, ' g')}，碳水 ${optional(totals.carbs_g, ' g')}，脂肪 ${optional(totals.fat_g, ' g')}`} />
    <View style={styles.macroLegend}>
      <Text style={[ui.label, { color: macroColors[0] }]}>蛋白质 {optional(totals.protein_g, ' g')}</Text>
      <Text style={[ui.label, { color: macroColors[1] }]}>碳水 {optional(totals.carbs_g, ' g')}</Text>
      <Text style={[ui.label, { color: macroColors[2] }]}>脂肪 {optional(totals.fat_g, ' g')}</Text>
      <Text style={ui.label}>摄入 {optional(totals.kcal, ' kcal')}</Text>
    </View>
  </View>;
}

function NutritionMeal({ meal }: { meal: ActualNutrition['meals'][number] }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.detailRow}><Pressable style={ui.row} onPress={() => setOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: open }}><View style={ui.fill}><Text style={ui.subtitle}>{meal.meal_type}</Text><Text style={ui.muted}>{amount(meal.totals.kcal)} kcal · 蛋白质 {amount(meal.totals.protein_g, 1)} g</Text></View><Badge tone="info">{open ? '收起' : `${meal.items.length} 项`}</Badge></Pressable>{open && <View style={styles.setList}>{meal.items.map((item, index) => <Text key={`${item.name}-${index}`} style={ui.muted}>{item.name} · {optional(item.quantity_g, ' g')} · {optional(item.kcal, ' kcal')}{item.confidence ? ` · ${item.confidence}` : ''}</Text>)}</View>}</View>;
}

function NutritionView({ entry, week, info }: { entry?: DailyDashboardEntry; week: DailyDashboardEntry[]; info: ReturnType<typeof useDashboardFeed>['info'] }) {
  const actual = entry?.actual_nutrition;
  const totals = actual?.totals ?? null;
  const macroDays = week.map((item) => item.actual_nutrition?.totals);
  const macroBars = macroDays.map((item) => [item?.protein_g ?? null, item?.carbs_g ?? null, item?.fat_g ?? null]);
  return <>
    <FocusCard>
      <CardHeading icon="food-apple" eyebrow="当天实际摄入" title={actual?.diet_complete ? '饮食已完整记录' : actual?.has_logs ? '部分饮食记录' : '暂无饮食记录'} right={<Badge tone={actual?.diet_complete ? 'accent' : 'warning'}>{actual?.diet_complete ? '完整' : actual?.has_logs ? '部分' : '暂无'}</Badge>} />
      <MacroSummary totals={totals} hasLogs={Boolean(actual?.has_logs)} />
      {totals && actual?.has_logs && <Text style={ui.muted}>缺失值保持未记，不补 0。</Text>}
      {(actual?.meals ?? []).map((meal) => <NutritionMeal key={meal.meal_type} meal={meal} />)}
    </FocusCard>
    <FocusCard>
      <CardHeading icon="chart-bar" eyebrow="最近 7 日" title="蛋白质趋势" />
      {macroBars.some((row) => row.some((value) => value !== null)) ? <><StackedBars rows={macroBars} colorsBySegment={macroColors} label="最近 7 日宏量堆叠柱图" /><View style={styles.legend}><Text style={[ui.label, { color: macroColors[0] }]}>蛋白质</Text><Text style={[ui.label, { color: macroColors[1] }]}>碳水</Text><Text style={[ui.label, { color: macroColors[2] }]}>脂肪</Text></View></> : <Text style={ui.muted}>最近 7 日暂无宏量数据。</Text>}
      {info?.periodEnergySummary && <Text style={ui.muted}>完整饮食天数 {info.periodEnergySummary.complete_diet_days} / {info.periodEnergySummary.window_days}</Text>}
    </FocusCard>
  </>;
}

function PlanView({ date, entry, context, month, setMonth, today, onDate, manage, period, revision, onPlanChanged }: { date: string; entry?: DailyDashboardEntry; context: Awaited<ReturnType<typeof getDashboardDayWorkouts>>; month: string; setMonth: (value: string) => void; today: string; onDate: (value: string) => void; manage?: string; period?: import('../types/dashboardFeed').DashboardPeriod | null; revision: number; onPlanChanged?: () => void }) {
  const grid = useMemo(() => calendarDates(month), [month]);
  const [records, setRecords] = useState<Array<{ date: string; day_type: string; day_id: string; ended_at: string | null }>>([]);
  const [feedDays, setFeedDays] = useState<DailyDashboardEntry[]>([]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [freeError, setFreeError] = useState('');
  const freeLock = useRef(false);
  useEffect(() => {
    let live = true;
    const first = grid.find(Boolean) ?? `${month}-01`;
    const last = [...grid].reverse().find(Boolean) ?? `${month}-28`;
    void Promise.all([getDashboardCalendarWorkouts(first, last), getDashboardDays(first, last)]).then(([next, feed]) => {
      if (live) { setRecords(next); setFeedDays(feed); }
    }).catch(() => {});
    return () => { live = false; };
  }, [grid, month, revision]);
  const completed = new Set([
    ...records.filter((record) => record.ended_at).map((record) => record.date),
    ...feedDays.filter((item) => item.training?.status === 'completed' || item.actual_training?.has_workout).map((item) => item.date),
  ]);
  const merged = mergeDashboardTraining(entry?.training, context);
  const summary = entry?.training?.summary_text || entry?.training?.subtitle;
  async function startFree() {
    if (context.hasActiveWorkout || freeLock.current) return;
    freeLock.current = true;
    setFreeError('');
    try {
      const result = await createBlankDay('自由训练', '全身', 1);
      router.push({ pathname: '/workout/[dayId]', params: { dayId: result.dayId, planId: result.planId, workoutDate: date } });
    } catch (reason) { setFreeError(errorMessage(reason)); }
    finally { freeLock.current = false; }
  }
  return <>
    <FocusCard style={{ padding: 12 }}>
      <View style={ui.row}><Action icon="chevron-left" label="上个月" onPress={() => setMonth(moveDashboardMonth(month, -1))} /><Text style={[ui.heading, ui.fill, { textAlign: 'center' }]}>{month.slice(0, 4)} 年 {Number(month.slice(5))} 月</Text><Action icon="chevron-right" label="下个月" onPress={() => setMonth(moveDashboardMonth(month, 1))} /></View>
      <View style={styles.weekdays}>{['一', '二', '三', '四', '五', '六', '日'].map((value) => <Text key={value} style={[ui.label, styles.weekday]}>{value}</Text>)}</View>
      {Array.from({ length: grid.length / 7 }, (_, row) => <View key={row} style={styles.weekdays}>{grid.slice(row * 7, row * 7 + 7).map((key, index) => key ? <Pressable key={key} onPress={() => onDate(key)} style={[styles.dayCell, key === date && styles.dayCellSelected, key === today && styles.dayCellToday]}><Text style={ui.subtitle}>{Number(key.slice(-2))}</Text>{completed.has(key) && <MaterialCommunityIcons name="check-circle" size={13} color={colors.accent} />}</Pressable> : <View key={index} style={styles.dayCell} />)}</View>)}
      <View style={styles.calendarHint}><Text style={[ui.label, { color: colors.accent }]}>● 已完成</Text><Text style={ui.label}>选中日期进入训练摘要</Text></View>
    </FocusCard>
    <FocusCard>
      <CardHeading icon="calendar-check-outline" eyebrow={dateHeading(date)} title={entry?.training?.title ?? context.planned?.day.title ?? '暂无计划'} right={entry?.training?.day_type ? <Badge tone="info">{entry.training.day_type}</Badge> : undefined} />
      {summary && <Text style={ui.muted}>{summary}</Text>}
      {context.sessions.map((session) => <View key={session.session_id} style={styles.detailRow}><Text style={ui.subtitle}>{session.title}</Text><Text style={ui.muted}>{session.ended_at ? '已完成' : '进行中'}</Text><Action primary={!session.ended_at} onPress={() => {
        if (session.ended_at) router.push({ pathname: '/(tabs)/history', params: { session: session.session_id, detail: String(Date.now()) } });
        else router.push({ pathname: '/workout/[dayId]', params: { dayId: session.day_id } });
      }}>{session.ended_at ? '查看训练' : '继续训练'}</Action></View>)}
      {!context.sessions.length && merged.status === 'planned' && merged.planned && <Action primary icon="play" disabled={context.hasActiveWorkout} onPress={() => router.push({ pathname: '/workout/[dayId]', params: { dayId: merged.planned!.day.day_id, planId: merged.planned!.planId, workoutDate: date } })}>开始这天训练</Action>}
      {!context.sessions.length && (!context.planned || merged.status !== 'planned') && <Text style={ui.muted}>{merged.status === 'rest' ? '今天是休息日。' : '当天没有计划。可以开始一次自由训练。'}</Text>}
      {!context.sessions.length && merged.status !== 'rest' && <Action icon="lightning-bolt-outline" disabled={context.hasActiveWorkout} onPress={() => void startFree()}>开始自由训练</Action>}
      {context.hasActiveWorkout && <Text style={ui.warning}>请先完成或继续当前训练。</Text>}
      {!!freeError && <Text style={ui.warning}>{freeError}</Text>}
    </FocusCard>
    <FocusCard>
      <View style={ui.row}><View style={ui.fill}><Text style={ui.label}>计划详情与饮食</Text><Text style={ui.heading}>按需展开</Text></View><Action icon={detailsOpen ? 'chevron-up' : 'chevron-down'} onPress={() => setDetailsOpen((value) => !value)}>{detailsOpen ? '收起' : '展开'}</Action></View>
      {detailsOpen && <>
        {(entry?.training?.exercises ?? []).length > 0 && <View style={styles.setList}>
          <Text style={ui.label}>当日计划动作</Text>
          {(entry?.training?.exercises ?? []).map((exercise, index) => <View key={`${exercise.exercise_id ?? exercise.name}-${index}`} style={ui.row}>
            <Text style={[ui.text, ui.fill]}>{exercise.name}</Text>
            <Text style={ui.muted}>{exercise.sets_summary}</Text>
          </View>)}
        </View>}
        {entry?.nutrition && <DashboardNutritionCards nutrition={entry.nutrition} />}
        {period && <DashboardPeriodCard period={period} />}
        {!entry?.nutrition && !period && <Text style={ui.muted}>暂无当天食谱或周期库存数据。</Text>}
      </>}
    </FocusCard>
    <PlanManager autoOpen={manage} onChanged={onPlanChanged} />
  </>;
}

export default function DashboardBoard() {
  const today = localDateKey();
  const { date: routeDate, manage, view } = useLocalSearchParams<{ date?: string; manage?: string; view?: BoardTab }>();
  const initialDate = routeDate && isDashboardDate(routeDate) ? routeDate : today;
  const [date, setDate] = useState(initialDate);
  const [tab, setTab] = useState<BoardTab>('energy');
  const [month, setMonth] = useState(initialDate.slice(0, 7));
  const [entry, setEntry] = useState<DailyDashboardEntry>();
  const [week, setWeek] = useState<DailyDashboardEntry[]>([]);
  const [context, setContext] = useState<Awaited<ReturnType<typeof getDashboardDayWorkouts>>>({ sessions: [], planned: null, hasActiveWorkout: false });
  const [active, setActive] = useState<WorkoutSession | null>(null);
  const [modal, setModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { info, busy, revision } = useDashboardFeed();

  useEffect(() => {
    if (routeDate && isDashboardDate(routeDate)) {
      setDate(routeDate);
      setMonth(routeDate.slice(0, 7));
    }
    if (manage) setTab('plan');
    if (view && tabs.some((item) => item.key === view)) setTab(view);
  }, [manage, routeDate, view]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const first = moveDashboardDate(date, -6);
      const [rows, days] = await Promise.all([getDashboardDays(first, date), getDashboardDays(date)]);
      const preview = info?.preview ? previewEntries(today) : [];
      const selectedEntry = (info?.preview ? preview.find((item) => item.date === date) : days[0]) as DailyDashboardEntry | undefined;
      const rowByDate = new Map((info?.preview ? preview : rows).map((item) => [item.date, item]));
      const all = Array.from({ length: 7 }, (_, index) => {
        const key = moveDashboardDate(first, index);
        return rowByDate.get(key) ?? { date: key };
      });
      const workoutContext = await getDashboardDayWorkouts(date, selectedEntry?.training?.day_id ?? null, date === today);
      const localActive = await getActiveWorkout();
      setWeek(all);
      setEntry(selectedEntry);
      setContext(workoutContext); setActive(localActive);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setLoading(false); }
  }, [date, info?.preview, revision, today]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const title = tabs.find((item) => item.key === tab)?.label ?? '看板';
  const content = tab === 'energy' ? <EnergyView entry={entry} week={week} info={info} />
    : tab === 'training' ? <TrainingView entry={entry} context={context} active={active} info={info} />
      : tab === 'nutrition' ? <NutritionView entry={entry} week={week} info={info} />
        : <PlanView date={date} entry={entry} context={context} month={month} setMonth={setMonth} today={today} manage={manage} period={info?.period ?? null} revision={revision} onPlanChanged={() => void load()} onDate={(value) => { setDate(value); setMonth(value.slice(0, 7)); }} />;

  return <SafeAreaView style={ui.screen} edges={['top', 'left', 'right']}>
    <View style={styles.top}>{routeDate && <Action icon="arrow-left" label="返回" onPress={() => { if (router.canGoBack()) router.back(); else router.replace('/(tabs)/dashboard'); }} />}<View style={ui.fill}><Text style={ui.title}>看板</Text><SyncTime /></View><SyncRefresh compact /><Action icon="cog-outline" label="同步设置" onPress={() => setModal(true)} /></View>
    <SegmentBar selected={tab} onSelect={setTab} />
    <DateBar date={date} today={today} onChange={(value) => { setDate(value); setMonth(value.slice(0, 7)); }} />
    <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
      <SyncFeedback />
      {!!active && tab !== 'training' && <LocalTraining session={active} />}
      {!!error && <Text style={ui.warning}>{error}</Text>}
      {loading ? <ActivityIndicator color={colors.accent} /> : <><Text style={styles.viewTitle}>{title}</Text>{content}</>}
      {!!info?.preview && <Badge tone="warning" icon="eye-outline">示例预览</Badge>}
    </ScrollView>
    <DashboardSyncModal visible={modal} onClose={() => setModal(false)} />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  top: { minHeight: 72, paddingHorizontal: 20, paddingTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  segments: { gap: 7, paddingHorizontal: 20, paddingVertical: 5 },
  segment: { minHeight: 40, paddingHorizontal: 13, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border },
  segmentSelected: { backgroundColor: colors.accentWash, borderColor: colors.accentBorder },
  segmentText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  segmentTextSelected: { color: colors.accent },
  dateBar: { marginHorizontal: 20, minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.border },
  dateCenter: { alignItems: 'center', gap: 2 },
  viewTitle: { color: colors.subtle, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  focusCard: { padding: 18, borderRadius: 20, gap: 14 },
  cardIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: colors.accentWash, alignItems: 'center', justifyContent: 'center' },
  energyHero: { alignItems: 'center', gap: 1, paddingVertical: 4 },
  heroNumber: { fontSize: 42, lineHeight: 50, fontWeight: '800', fontVariant: ['tabular-nums'] },
  metrics: { flexDirection: 'row', gap: 8 },
  metric: { flex: 1, minWidth: 0, padding: 10, borderRadius: 14, backgroundColor: colors.raised, gap: 3 },
  metricValue: { fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  estimate: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  estimateText: { color: colors.warning, fontSize: 12, fontWeight: '700' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  detailRow: { gap: 8, paddingTop: 12, borderTopWidth: 1, borderColor: colors.border },
  setList: { gap: 5, padding: 10, borderRadius: 12, backgroundColor: colors.raised },
  macroSummary: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  macroLegend: { flex: 1, gap: 8 },
  weekdays: { flexDirection: 'row', gap: 4 },
  weekday: { flex: 1, textAlign: 'center', paddingVertical: 3 },
  dayCell: { flex: 1, minWidth: 0, height: 47, borderRadius: 11, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', gap: 2 },
  dayCellSelected: { borderColor: colors.accentBorder, backgroundColor: colors.accentWash },
  dayCellToday: { borderColor: colors.info },
  calendarHint: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6 },
});

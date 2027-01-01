import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DashboardExerciseNotes } from './DashboardExerciseNotes';
import { DashboardSyncModal, SyncFeedback, SyncRefresh, SyncTime } from './DashboardSync';
import { DailyStepsCard } from './DailyStepsCard';
import { Donut, StackedBar } from './FitLogCharts';
import { DashboardNutritionCards, DashboardPeriodCard } from './DashboardNutrition';
import { PlanManager } from './PlanManager';
import { DayTemplateLibrary } from './DayTemplateLibrary';
import { previewEntries } from '../data/dashboardPreview';
import {
  createBlankDay, deferCalendarAssignment, getActiveWorkout, getDashboardCalendarWorkouts, getDashboardDayWorkouts, getDashboardDays,
  listDayTemplates, removeCalendarAssignment, setCalendarAssignment,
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


function EnergyView({ entry, children }: { entry?: DailyDashboardEntry; children: React.ReactNode }) {
  if (!entry) return <>{children}<FocusCard><Text style={ui.subtitle}>暂无面板数据</Text><Text style={ui.muted}>同步或导入 dashboard-feed.v1 JSON 后，这里会显示真实数据。</Text></FocusCard></>;
  const energy = entry.energy_balance;
  const status = energy?.status ?? 'incomplete';
  const expenditure = energy ? [energy.baseline_tdee_kcal, energy.strength_kcal, energy.cardio_kcal, energy.stairs_kcal] : [];
  return <>
    <FocusCard style={{ borderColor: energyColor[status], backgroundColor: '#111D1A' }}>
      <CardHeading icon="scale-balance" eyebrow="今日能量平衡" title={statusLabel(status)} right={<Badge tone={status === 'deficit' ? 'accent' : status === 'surplus' ? 'warning' : 'neutral'}>{statusLabel(status)}</Badge>} />
      <View style={styles.energyHero}><Text style={[styles.heroNumber, { color: energyColor[status] }]}>{energy?.estimated_deficit_kcal == null ? '暂无' : energy.estimated_deficit_kcal === 0 ? '0' : (energy.estimated_deficit_kcal > 0 ? '−' : '+') + amount(Math.abs(energy.estimated_deficit_kcal))}</Text>{energy?.estimated_deficit_kcal != null && <Text style={ui.muted}>kcal {status === 'deficit' ? '赤字' : status === 'surplus' ? '盈余' : ''}</Text>}</View>
      <View style={styles.metrics}><Metric label="摄入" value={optional(energy?.intake_kcal, ' kcal')} /><Metric label="公式估算 TDEE" value={optional(energy?.estimated_tdee_kcal, ' kcal')} /><Metric label="晨重" value={optional(energy?.morning_weight_kg, ' kg')} /></View>
      <EstimateNote text={energy?.estimated_tdee_range_kcal ? amount(energy.estimated_tdee_range_kcal[0]) + '–' + amount(energy.estimated_tdee_range_kcal[1]) + ' kcal' : undefined} />
      {energy?.note && <Text style={ui.muted}>{energy.note}</Text>}
      {(!energy || energy.status === 'incomplete') && <Text style={ui.muted}>饮食或训练数据未完整记录，赤字保持暂无。</Text>}
    </FocusCard>
    {children}
    <FocusCard>
      <CardHeading icon="chart-bar" eyebrow="消耗拆解" title="今日公式估算来源" />
      {energy ? <>
        <EstimateNote text="统一为公式估算" />
        <StackedBar segments={expenditure} colorsBySegment={[colors.info, colors.accent, '#A78BFA', colors.warning]} label="基础、力量、有氧和楼梯消耗拆解" />
        <View style={styles.legend}><Text style={ui.label}>基础 {optional(energy.baseline_tdee_kcal, ' kcal')}</Text><Text style={ui.label}>力量 {optional(energy.strength_kcal, ' kcal')}</Text><Text style={ui.label}>有氧 {optional(energy.cardio_kcal, ' kcal')}</Text><Text style={ui.label}>楼梯 {optional(energy.stairs_kcal, ' kcal')}</Text></View>
      </> : <Text style={ui.muted}>暂无消耗拆解。</Text>}
    </FocusCard>
  </>;
}
function loadLabel(value: string) { return value === 'bodyweight' ? '自重' : value === 'bodyweight_plus' ? '自重+' : '负重'; }

function TrainingExercise({ exercise }: { exercise: ActualExercise }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.detailRow}>
    <Pressable style={ui.row} onPress={() => setOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
      <View style={ui.fill}><Text style={ui.subtitle}>{exercise.name}</Text><Text style={ui.muted}>{loadLabel(exercise.load_type)} · {exercise.working_sets} 工作组 · {exercise.warmup_sets} 热身组 · {optional(exercise.total_reps, ' 次')}</Text></View>
      <Badge tone={exercise.load_type === 'bodyweight' ? 'info' : exercise.load_type === 'bodyweight_plus' ? 'warning' : 'neutral'}>{open ? '收起' : '明细'}</Badge>
    </Pressable>
    <DashboardExerciseNotes grip={exercise.grip} note={exercise.note} />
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


function TrainingView({ date, entry, context, active }: { date: string; entry?: DailyDashboardEntry; context: Awaited<ReturnType<typeof getDashboardDayWorkouts>>; active: WorkoutSession | null }) {
  const actual = entry?.actual_training;
  const localTraining = mergeActualTraining(actual, context.sessions);
  const feedExercises = actual?.exercises ?? [];
  const merged = mergeDashboardTraining(entry?.training, context);
  return <>
    {active && <LocalTraining session={active} />}
    {!actual?.has_workout && localTraining.pendingLocal.map((session) => <LocalTraining key={session.session_id} session={session} />)}
    <FocusCard>
      <CardHeading icon="dumbbell" eyebrow="工作簿实际记录" title={actual?.session_label ?? merged.training?.title ?? '今日训练'} right={<Badge tone={actual?.has_workout ? 'accent' : 'neutral'}>{actual?.has_workout ? '已记录' : '暂无'}</Badge>} />
      {actual?.has_workout ? <View style={styles.metrics}><Metric label="时长" value={optional(actual.duration_min, ' min')} /><Metric label="总容量" value={optional(actual.total_volume_kg, ' kg')} /><Metric label="工作组" value={optional(actual.working_sets_count)} /><Metric label="平均 RIR" value={optional(actual.avg_rir)} /></View> : <Text style={ui.muted}>当天还没有同步的实际训练记录。</Text>}
      {feedExercises.map((exercise, index) => <TrainingExercise key={`${exercise.exercise_id ?? exercise.name}|${exercise.grip ?? ''}|${index}`} exercise={exercise} />)}
      {!actual?.has_workout && merged.status === 'planned' && merged.planned && <Action primary icon="play" disabled={context.hasActiveWorkout} onPress={() => router.push({ pathname: '/workout/[dayId]', params: { dayId: merged.planned!.day.day_id, planId: merged.planned!.planId, workoutDate: date } })}>开始今天训练</Action>}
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


function NutritionView({ entry }: { entry?: DailyDashboardEntry }) {
  const actual = entry?.actual_nutrition;
  const totals = actual?.totals ?? null;
  return <FocusCard>
    <CardHeading icon="food-apple" eyebrow="当天实际摄入" title={actual?.diet_complete ? '饮食已完整记录' : actual?.has_logs ? '部分饮食记录' : '暂无饮食记录'} right={<Badge tone={actual?.diet_complete ? 'accent' : 'warning'}>{actual?.diet_complete ? '完整' : actual?.has_logs ? '部分' : '暂无'}</Badge>} />
    <MacroSummary totals={totals} hasLogs={Boolean(actual?.has_logs)} />
    {totals && actual?.has_logs && <Text style={ui.muted}>缺失值保持未记，不补 0。</Text>}
    {(actual?.meals ?? []).map((meal) => <NutritionMeal key={meal.meal_type} meal={meal} />)}
  </FocusCard>;
}
function PlanView({ date, entry, context, month, setMonth, today, onDate, manage, period, revision, onPlanChanged }: { date: string; entry?: DailyDashboardEntry; context: Awaited<ReturnType<typeof getDashboardDayWorkouts>>; month: string; setMonth: (value: string) => void; today: string; onDate: (value: string) => void; manage?: string; period?: import('../types/dashboardFeed').DashboardPeriod | null; revision: number; onPlanChanged?: () => void }) {
  const grid = useMemo(() => calendarDates(month), [month]);
  const [records, setRecords] = useState<Array<{ date: string; day_type: string; day_id: string; ended_at: string | null }>>([]);
  const [feedDays, setFeedDays] = useState<DailyDashboardEntry[]>([]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [freeError, setFreeError] = useState('');
  const [planError, setPlanError] = useState('');
  const [templateModal, setTemplateModal] = useState(false);
  const [templates, setTemplates] = useState<Awaited<ReturnType<typeof listDayTemplates>>>([]);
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
  async function chooseTemplate() {
    setPlanError('');
    try {
      const available = await listDayTemplates();
      setTemplates(available);
      setTemplateModal(true);
    } catch (reason) {
      setPlanError(errorMessage(reason));
    }
  }
  async function assignTemplate(templateId: string) {
    setPlanError('');
    try {
      await setCalendarAssignment(date, 'template', templateId);
      setTemplateModal(false);
      onPlanChanged?.();
    } catch (reason) {
      setPlanError(errorMessage(reason));
    }
  }
  async function assignRest() {
    setPlanError('');
    try {
      await setCalendarAssignment(date, 'rest');
      onPlanChanged?.();
    } catch (reason) {
      setPlanError(errorMessage(reason));
    }
  }
  async function clearOverride() {
    setPlanError('');
    try {
      await removeCalendarAssignment(date);
      onPlanChanged?.();
    } catch (reason) {
      setPlanError(errorMessage(reason));
    }
  }
  async function deferPlan() {
    setPlanError('');
    try {
      const nextDate = moveDashboardDate(date, 1);
      await deferCalendarAssignment(date, nextDate, context.planned ? {
        template_id: context.assignment?.assignment_type === 'template' ? context.assignment.template_id : null,
        day_snapshot: context.planned.day,
      } : undefined);
      onDate(nextDate);
      onPlanChanged?.();
    } catch (reason) {
      setPlanError(errorMessage(reason));
    }
  }
  return <>
    <FocusCard style={{ padding: 12 }}>
      <View style={ui.row}><Action icon="chevron-left" label="上个月" onPress={() => setMonth(moveDashboardMonth(month, -1))} /><Text style={[ui.heading, ui.fill, { textAlign: 'center' }]}>{month.slice(0, 4)} 年 {Number(month.slice(5))} 月</Text><Action icon="chevron-right" label="下个月" onPress={() => setMonth(moveDashboardMonth(month, 1))} /></View>
      <View style={styles.weekdays}>{['一', '二', '三', '四', '五', '六', '日'].map((value) => <Text key={value} style={[ui.label, styles.weekday]}>{value}</Text>)}</View>
      {Array.from({ length: grid.length / 7 }, (_, row) => <View key={row} style={styles.weekdays}>{grid.slice(row * 7, row * 7 + 7).map((key, index) => key ? <Pressable key={key} onPress={() => onDate(key)} style={[styles.dayCell, key === date && styles.dayCellSelected, key === today && styles.dayCellToday]}><Text style={ui.subtitle}>{Number(key.slice(-2))}</Text>{completed.has(key) && <MaterialCommunityIcons name="check-circle" size={13} color={colors.accent} />}</Pressable> : <View key={index} style={styles.dayCell} />)}</View>)}
      <View style={styles.calendarHint}><Text style={[ui.label, { color: colors.accent }]}>● 已完成</Text><Text style={ui.label}>选中日期进入训练摘要</Text></View>
    </FocusCard>
    <FocusCard>
      <CardHeading icon="calendar-edit" eyebrow="日历按日排期" title={context.assignment?.source === 'manual' ? '已手动覆盖' : 'Feed 推荐或默认轮转'} right={context.assignment?.source === 'manual' ? <Badge tone="accent">手动</Badge> : <Badge tone="neutral">自动</Badge>} />
      <Text style={ui.muted}>可选择日计划覆盖当天排期，手动排期不会被 Feed 同步覆盖。</Text>
      <View style={ui.wrap}>
        <Action primary icon="calendar-plus" onPress={() => void chooseTemplate()}>选择日计划</Action>
        <Action icon="bed-outline" onPress={() => void assignRest()}>标为休息日</Action>
        <Action icon="calendar-remove" onPress={() => void clearOverride()}>恢复自动排期</Action>
        <Action icon="calendar-arrow-right" disabled={!context.planned} onPress={() => void deferPlan()}>顺延到明天</Action>
      </View>
      {!!planError && <Text style={ui.warning}>{planError}</Text>}
    </FocusCard>
    <FocusCard>
      <CardHeading icon="calendar-check-outline" eyebrow={dateHeading(date)} title={merged.training?.title ?? context.planned?.day.title ?? '暂无计划'} right={merged.training?.day_type ? <Badge tone="info">{merged.training.day_type}</Badge> : undefined} />
      {(merged.training?.subtitle || summary) && <Text style={ui.muted}>{merged.training?.subtitle || summary}</Text>}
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
        {(merged.training?.exercises ?? []).length > 0 && <View style={styles.setList}>
          <Text style={ui.label}>当日计划动作</Text>
          {(merged.training?.exercises ?? []).map((exercise, index) => <View key={`${exercise.exercise_id ?? exercise.name}-${index}`}>
            <View style={ui.row}>
              <Text style={[ui.text, ui.fill]}>{exercise.name}</Text>
              <Text style={ui.muted}>{exercise.sets_summary}</Text>
            </View>
            <DashboardExerciseNotes note={exercise.note} />
          </View>)}
        </View>}
        {entry?.nutrition && <DashboardNutritionCards nutrition={entry.nutrition} />}
        {period && <DashboardPeriodCard period={period} />}
        {!entry?.nutrition && !period && <Text style={ui.muted}>暂无当天食谱或周期库存数据。</Text>}
      </>}
    </FocusCard>
    <FocusCard><DayTemplateLibrary revision={revision} onChanged={onPlanChanged} /></FocusCard>
    <PlanManager autoOpen={manage} onChanged={onPlanChanged} />
    <Modal visible={templateModal} transparent animationType="slide" onRequestClose={() => setTemplateModal(false)}>
      <View style={ui.backdrop}>
        <View style={ui.sheet}>
          <View style={ui.toolbar}><Text style={[ui.heading, ui.fill]}>选择日计划</Text><Action icon="close" label="关闭" onPress={() => setTemplateModal(false)} /></View>
          <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
            <Text style={ui.muted}>选择后将覆盖当天排期，手动排期不会被 Feed 同步覆盖。</Text>
            {templates.map((template) => <Pressable key={template.template_id} style={styles.templateOption} onPress={() => void assignTemplate(template.template_id)}>
              <View style={ui.fill}><Text style={ui.subtitle}>{template.name}</Text><Text style={ui.muted}>{template.day.exercises.length} 个动作 · {template.day.day_type}</Text></View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.muted} />
            </Pressable>)}
            {!templates.length && <Text style={ui.muted}>暂无可用日计划</Text>}
          </ScrollView>
        </View>
      </View>
    </Modal>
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
  const [context, setContext] = useState<Awaited<ReturnType<typeof getDashboardDayWorkouts>>>({ sessions: [], planned: null, assignment: null, hasActiveWorkout: false });
  const [active, setActive] = useState<WorkoutSession | null>(null);
  const [modal, setModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { info, revision, refreshing, refresh } = useDashboardFeed();
  const lastDate = useRef(today);
  const loadedDate = useRef('');

  useEffect(() => {
    if (lastDate.current !== today && date === lastDate.current && !routeDate) {
      setDate(today);
      setMonth(today.slice(0, 7));
    }
    lastDate.current = today;
  }, [today, date, routeDate]);

  useEffect(() => {
    if (routeDate && isDashboardDate(routeDate)) {
      setDate(routeDate);
      setMonth(routeDate.slice(0, 7));
    }
    if (manage) setTab('plan');
    if (view && tabs.some((item) => item.key === view)) setTab(view);
  }, [manage, routeDate, view]);

  const load = useCallback(async () => {
    if (loadedDate.current !== date) setLoading(true);
    setError('');
    try {
      const days = await getDashboardDays(date);
      const preview = info?.preview ? previewEntries(today) : [];
      const selectedEntry = (info?.preview ? preview.find((item) => item.date === date) : days[0]) as DailyDashboardEntry | undefined;
      const workoutContext = await getDashboardDayWorkouts(
        date, selectedEntry?.training?.template_day_id ?? selectedEntry?.training?.day_id ?? null, date === today,
      );
      const localActive = await getActiveWorkout();
      loadedDate.current = date;
      setEntry(selectedEntry);
      setContext(workoutContext); setActive(localActive);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setLoading(false); }
  }, [date, info?.preview, revision, today]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const title = tabs.find((item) => item.key === tab)?.label ?? '看板';
  const content = tab === 'energy' ? <EnergyView entry={entry}>
    <DailyStepsCard key={date} date={date} entry={info?.preview ? undefined : entry} onSettings={() => setModal(true)} />
  </EnergyView>
    : tab === 'training' ? <TrainingView date={date} entry={entry} context={context} active={active} />
      : tab === 'nutrition' ? <NutritionView entry={entry} />
        : <PlanView date={date} entry={entry} context={context} month={month} setMonth={setMonth} today={today} manage={manage} period={info?.period ?? null} revision={revision} onPlanChanged={() => void load()} onDate={(value) => { setDate(value); setMonth(value.slice(0, 7)); }} />;

  return <SafeAreaView style={ui.screen} edges={['top', 'left', 'right']}>
    <View style={styles.top}>{routeDate && <Action icon="arrow-left" label="返回" onPress={() => { if (router.canGoBack()) router.back(); else router.replace('/(tabs)/dashboard'); }} />}<View style={styles.topLeft}><Text style={[ui.title, styles.topTitle]} numberOfLines={1}>看板</Text><SyncTime /></View><SyncRefresh compact /><Action icon="cog-outline" label="同步设置" onPress={() => setModal(true)} /></View>
    <View style={styles.segmentSlot}><SegmentBar selected={tab} onSelect={setTab} /></View>
    <View style={styles.dateSlot}><DateBar date={date} today={today} onChange={(value) => { setDate(value); setMonth(value.slice(0, 7)); }} /></View>
    <View style={styles.contentViewport}><ScrollView style={styles.contentScroll} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[colors.accent]} progressBackgroundColor={colors.panel} />}>
      <SyncFeedback />
      {!!active && tab !== 'training' && <LocalTraining session={active} />}
      {!!error && <Text style={ui.warning}>{error}</Text>}
      {loading ? <ActivityIndicator color={colors.accent} /> : <><Text style={styles.viewTitle}>{title}</Text>{content}</>}
      {!!info?.preview && <Badge tone="warning" icon="eye-outline">示例预览</Badge>}
    </ScrollView></View>
    <DashboardSyncModal visible={modal} onClose={() => setModal(false)} />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  top: { height: 78, flexShrink: 0, paddingHorizontal: 20, paddingVertical: 8, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 8 },
  topLeft: { flex: 1, minWidth: 0 },
  topTitle: { fontSize: 24, lineHeight: 28 },
  segmentSlot: { height: 50, flexShrink: 0 },
  segments: { gap: 7, paddingHorizontal: 20, paddingVertical: 5 },
  segment: { minHeight: 40, paddingHorizontal: 13, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border },
  segmentSelected: { backgroundColor: colors.accentWash, borderColor: colors.accentBorder },
  segmentText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  segmentTextSelected: { color: colors.accent },
  dateSlot: { height: 54, flexShrink: 0 },
  dateBar: { height: 54, marginHorizontal: 20, flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.border },
  dateCenter: { alignItems: 'center', gap: 2 },
  contentViewport: { flex: 1, minHeight: 0 },
  contentScroll: { flex: 1 },
  templateOption: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.border },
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

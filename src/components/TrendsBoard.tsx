import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BarChart, DualLegend, DualLine, SparkLine } from './FitLogCharts';
import { localDateKey } from '../services/dashboardDates';
import { exerciseTrendKey, getTrendSnapshot, latestDeficitSummary, representativeValue, type TrendRange, type TrendSnapshot } from '../services/trends';
import { Badge, colors, ui } from '../theme/theme';
import { useDashboardFeed } from '../hooks/useDashboardFeed';
import { SyncFeedback, SyncRefresh, SyncTime } from './DashboardSync';

const ranges: Array<{ value: TrendRange; label: string }> = [
  { value: 7, label: '7天' }, { value: 14, label: '14天' }, { value: 30, label: '30天' }, { value: 'all', label: '全部' },
];

function Card({ children }: { children: React.ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

function Empty({ children }: { children: string }) {
  return <View style={styles.empty}><MaterialCommunityIcons name="chart-timeline-variant-shimmer" size={28} color={colors.muted} /><Text style={ui.muted}>{children}</Text></View>;
}

export default function TrendsBoard() {
  const [range, setRange] = useState<TrendRange>(30);
  const [snapshot, setSnapshot] = useState<TrendSnapshot | null>(null);
  const [selectedExercise, setSelectedExercise] = useState<string>('');
  const [error, setError] = useState('');
  const last = localDateKey();
  const { revision, refreshing, refresh } = useDashboardFeed();
  const load = useCallback(async () => {
    setError('');
    try { setSnapshot(await getTrendSnapshot(last, range)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '趋势数据加载失败'); }
  }, [last, range]);
  useFocusEffect(useCallback(() => { void load(); }, [load, revision]));
  const selected = useMemo(() => snapshot?.exercises.find((series) => exerciseTrendKey(series) === selectedExercise) ?? snapshot?.exercises[0], [selectedExercise, snapshot]);
  useEffect(() => {
    if (selected && exerciseTrendKey(selected) !== selectedExercise) setSelectedExercise(exerciseTrendKey(selected));
  }, [selected, selectedExercise]);
  const weightDates = snapshot?.weight.map((point) => point.date) ?? [];
  const energyDates = snapshot?.energy.map((point) => point.date) ?? [];
  const energyValues = snapshot?.energy.map((point) => point.deficit) ?? [];
  const exerciseDates = selected?.points.map((point) => point.date) ?? [];
  const exerciseValues = selected?.points.map((point) => representativeValue(point, selected.load_type)) ?? [];
  const averageWorkingWeight = useMemo(() => {
    const values = selected?.points.map((point) => point.average_working_weight_kg).filter((value): value is number => value != null) ?? [];
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  }, [selected]);
  return <SafeAreaView style={ui.screen} edges={['top', 'left', 'right']}>
    <View style={styles.top}><Text style={ui.title} numberOfLines={1}>趋势</Text><View style={ui.fill}><SyncTime /></View><SyncRefresh compact /></View>
    <ScrollView style={styles.scroll} contentContainerStyle={ui.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[colors.accent]} progressBackgroundColor={colors.panel} />}>
      <SyncFeedback />
      <View style={styles.rangeRow}>{ranges.map((item) => <Pressable key={String(item.value)} onPress={() => setRange(item.value)} style={[styles.rangePill, range === item.value && styles.rangeSelected]}><Text style={[styles.rangeText, range === item.value && styles.rangeSelectedText]}>{item.label}</Text></Pressable>)}</View>
      {error && <Text style={ui.warning}>{error}</Text>}
      {!snapshot ? <ActivityIndicator color={colors.accent} /> : <>
        <Card>
          <View style={ui.wrap}><Text style={ui.heading}>每日步数</Text>
            <Badge tone="info">{snapshot.steps.average === null ? '未记' : `日均 ${snapshot.steps.average.toLocaleString('zh-CN')} 步`}</Badge>
          </View>
          {snapshot.steps.count ? <SparkLine values={snapshot.steps.points.map((point) => point.value)} dates={snapshot.steps.points.map((point) => point.date)}
            unit="步" label="每日步数趋势" legend="步数" color={colors.accent} /> : <Empty>当前范围暂无完整步数</Empty>}
          <Text style={ui.muted}>已记录 {snapshot.steps.count} 天。未记和计步器部分步数不计入均值；为避免与爬楼机等有氧重复，不额外计算热量。</Text>
        </Card>
        <Card><Text style={ui.heading}>体重变化</Text><Text style={ui.muted}>晨重缺失日期保持断点，不连假线。</Text>{snapshot.weight.some((point) => point.value !== null) ? <SparkLine values={snapshot.weight.map((point) => point.value)} dates={weightDates} unit="kg" label="晨重趋势" legend="晨重" color={colors.info} /> : <Empty>当前范围没有晨重记录</Empty>}</Card>
        <Card>
          <Text style={ui.heading}>能量时序</Text>
          <Text style={ui.muted}>摄入与公式估算消耗分线展示，未完成日不画赤字。</Text>
          {snapshot.energy.some((point) => point.intake !== null || point.tdee !== null || point.deficit !== null) ? <>
            <DualLine first={snapshot.energy.map((point) => point.intake)} second={snapshot.energy.map((point) => point.tdee)}
              dates={energyDates} unit="kcal" label="热量摄入与公式估算消耗" firstLegend="摄入" secondLegend="公式估算消耗" />
            <View>
              <DualLegend firstColor={colors.emerald} secondColor={colors.warning}
                firstLegend="估算赤字 (kcal)" secondLegend="估算盈余 (kcal)" summary={latestDeficitSummary(snapshot.energy)} />
              <BarChart values={energyValues} dates={energyDates} unit="kcal" label="每日估算赤字与盈余"
                colorsByBar={energyValues.map((value) => (value ?? 0) >= 0 ? colors.emerald : colors.warning)} />
            </View>
          </> : <Empty>当前范围没有能量记录</Empty>}
        </Card>
        <Card><Text style={ui.heading}>动作训练趋势</Text><Text style={ui.muted}>动作按 exercise_id 与握法区分，负重看最高工作组，自重看单组最高次数，自重+看最高附加负重。</Text>{snapshot.exercises.length ? <><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.exerciseRow}>{snapshot.exercises.map((series) => { const key = exerciseTrendKey(series); const gripLabel = series.grip && series.grip !== '不适用' ? ` · ${series.grip}` : ''; return <Pressable key={key} onPress={() => setSelectedExercise(key)} style={[styles.exercisePill, key === exerciseTrendKey(selected ?? series) && styles.exerciseSelected]}><Text style={styles.exerciseText} numberOfLines={1}>{series.name}{gripLabel}</Text></Pressable>; })}</ScrollView>{selected && <><Text style={ui.subtitle}>{selected.name}{selected.grip && selected.grip !== '不适用' ? ` · ${selected.grip}` : ''}</Text><SparkLine values={exerciseValues} dates={exerciseDates} unit={selected.load_type === 'bodyweight' ? '次' : 'kg'} label={`${selected.name}训练趋势`} legend={selected.load_type === 'bodyweight' ? '单组最高次数' : selected.load_type === 'bodyweight_plus' ? '最高附加负重' : '最高工作组重量'} color={colors.accent} /><View style={styles.summary}>
          {selected.load_type === 'weighted' && <><Text style={ui.label}>最高工作组重 {Math.max(0, ...selected.points.map((point) => point.representative_weight_kg ?? 0))} kg</Text><Text style={ui.label}>平均工作组重 {averageWorkingWeight.toFixed(1)} kg</Text><Text style={ui.label}>总容量 {Math.round(selected.points.reduce((sum, point) => sum + (point.volume_kg ?? 0), 0))} kg</Text></>}
          {selected.load_type === 'bodyweight_plus' && <><Text style={ui.label}>最高附加负重 {Math.max(0, ...selected.points.map((point) => point.extra_load_kg ?? 0))} kg</Text><Text style={ui.label}>外加负重容量 {Math.round(selected.points.reduce((sum, point) => sum + (point.volume_kg ?? 0), 0))} kg</Text><Text style={ui.label}>总次数 {selected.points.reduce((sum, point) => sum + (point.total_reps ?? 0), 0)}</Text></>}
          {selected.load_type === 'bodyweight' && <><Text style={ui.label}>单组最高次数 {Math.max(0, ...selected.points.map((point) => point.max_reps ?? 0))}</Text><Text style={ui.label}>总次数 {selected.points.reduce((sum, point) => sum + (point.total_reps ?? 0), 0)}</Text><Text style={ui.label}>工作组数 {selected.points.reduce((sum, point) => sum + (point.working_sets ?? 0), 0)}</Text></>}
          <Text style={ui.label}>训练次数 {selected.points.length}</Text>
        </View></>}</> : <Empty>完成训练后会自动提取动作趋势</Empty>}</Card>
      </>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  top: { height: 72, flexShrink: 0, paddingHorizontal: 20, paddingTop: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconButton: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  scroll: { flex: 1 },
  card: { padding: 18, borderRadius: 20, gap: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  rangeRow: { flexDirection: 'row', gap: 8 },
  rangePill: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  rangeSelected: { borderColor: colors.accentBorder, backgroundColor: colors.accentWash },
  rangeText: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  rangeSelectedText: { color: colors.accent },
  exerciseRow: { gap: 8 },
  exercisePill: { maxWidth: 220, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.raised },
  exerciseSelected: { borderColor: colors.accentBorder, backgroundColor: colors.accentWash },
  exerciseText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  empty: { minHeight: 100, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 },
});

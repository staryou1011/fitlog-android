import { useCallback, useEffect, useMemo, useState } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DashboardPeriodCard } from '../../src/components/DashboardNutrition';
import { DashboardQuickLink } from '../../src/components/DashboardQuickLink';
import { DashboardSyncModal, SyncFeedback, SyncRefresh, SyncTime } from '../../src/components/DashboardSync';
import { previewEntries, previewPeriod } from '../../src/data/dashboardPreview';
import { getDashboardCalendarWorkouts, getDashboardDays, getDashboardDayWorkouts } from '../../src/db/database';
import { useDashboardFeed } from '../../src/hooks/useDashboardFeed';
import { calendarDates, dateHeading, isDashboardDate, localDateKey, moveDashboardMonth } from '../../src/services/dashboardDates';
import { calendarTraining } from '../../src/services/dashboardView';
import { Action, Badge, colors, errorMessage, tap, ui } from '../../src/theme/theme';

const typeColors: Record<string, string> = { 推: colors.info, 拉: '#BF9AFF', 腿: colors.warning, 休: colors.muted };
const weekdays = Array.from('一二三四五六日');

export default function DashboardCalendar() {
  const today = localDateKey();
  const { date } = useLocalSearchParams<{ date?: string }>();
  const selected = date && isDashboardDate(date) ? date : today;
  const [month, setMonth] = useState(selected.slice(0, 7));
  const [modal, setModal] = useState(false);
  const [entries, setEntries] = useState<Awaited<ReturnType<typeof getDashboardDays>>>([]);
  const [workouts, setWorkouts] = useState<Awaited<ReturnType<typeof getDashboardCalendarWorkouts>>>([]);
  const [todayType, setTodayType] = useState<string>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const { info, revision } = useDashboardFeed();
  const grid = useMemo(() => calendarDates(month), [month]);

  useEffect(() => { setMonth(selected.slice(0, 7)); }, [selected]);

  useFocusEffect(useCallback(() => {
    let live = true;
    const first = grid.find((value) => value !== null)!;
    const last = [...grid].reverse().find((value) => value !== null)!;
    setError('');
    void Promise.all([
      getDashboardDays(first, last),
      getDashboardCalendarWorkouts(first, last),
      first <= today && today <= last ? getDashboardDayWorkouts(today, null, true) : null,
    ]).then(([days, records, context]) => {
      if (!live) return;
      setEntries(days);
      setWorkouts(records);
      setTodayType(context?.planned?.day.day_type);
    }).catch((reason) => {
      if (live) setError(errorMessage(reason));
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => { live = false; };
  }, [grid, today, revision]));

  const days = new Map((info?.preview ? previewEntries(today) : entries).map((entry) => [entry.date, entry]));
  const workoutDays = new Map<string, typeof workouts>();
  for (const record of workouts) {
    const records = workoutDays.get(record.date) ?? [];
    records.push(record);
    workoutDays.set(record.date, records);
  }
  const period = info?.preview ? previewPeriod : info?.period;
  const [year, monthNumber] = month.split('-');

  function openDay(key: string) {
    tap();
    router.setParams({ date: key });
    router.push({ pathname: '/day/[date]', params: { date: key } });
  }

  return <SafeAreaView style={ui.screen} edges={['top', 'left', 'right']}>
    <ScrollView contentContainerStyle={ui.content}>
      <View style={ui.row}>
        <View style={ui.fill}><Text style={ui.title}>看板日历</Text><SyncTime /></View>
        <SyncRefresh compact />
        <Action icon="cog-outline" label="同步源配置与导入" onPress={() => setModal(true)} />
      </View>
      <SyncFeedback />
      <DashboardQuickLink calendar />
      <View style={[ui.card, styles.calendar]}>
        <View style={ui.row}>
          <Action icon="chevron-left" label="上个月" disabled={month === '0001-01'}
            onPress={() => setMonth(moveDashboardMonth(month, -1))} />
          <Text accessibilityRole="header" style={[ui.heading, styles.month]}>{year}年{Number(monthNumber)}月</Text>
          <Action icon="chevron-right" label="下个月" disabled={month === '9999-12'}
            onPress={() => setMonth(moveDashboardMonth(month, 1))} />
        </View>
        <View style={styles.week}>
          {weekdays.map((name) => <Text key={name} style={[ui.label, styles.weekday]}>{name}</Text>)}
        </View>
        {Array.from({ length: grid.length / 7 }, (_, row) => <View key={row} style={styles.week}>
          {grid.slice(row * 7, row * 7 + 7).map((key, index) => {
            if (!key) return <View key={index} style={styles.cell} />;
            const entry = days.get(key);
            const training = calendarTraining(entry?.training, workoutDays.get(key) ?? []);
            const type = training.type ?? (key === today ? todayType : undefined);
            const nutrition = entry?.nutrition;
            const outside = key.slice(0, 7) !== month;
            return <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: key === selected }}
              accessibilityLabel={[
                dateHeading(key), key === today && '今天', type, training.completed && '训练已完成',
                training.active && '训练进行中', nutrition && (nutrition.logged_totals?.is_complete ? '饮食已记完整'
                  : nutrition.logged_totals ? '已记录部分饮食' : '有食谱'),
              ].filter(Boolean).join('，')}
              onPress={() => openDay(key)}
              style={({ pressed }) => [
                styles.cell, outside && styles.outside, nutrition && styles.withFood,
                key === today && styles.today, key === selected && styles.selected, pressed && { opacity: 0.6 },
              ]}>
              <Text style={[ui.subtitle, styles.cellNumber, outside && { color: colors.muted }]}>{Number(key.slice(-2))}</Text>
              <View style={styles.markers}>
                {type && <Text numberOfLines={1} style={[ui.label, styles.type, { color: typeColors[type] ?? colors.info }]}>
                  {type.slice(0, 1)}
                </Text>}
                {training.completed && <MaterialCommunityIcons name="check-bold" size={12} color={colors.accent} />}
                {training.active && !training.completed && <MaterialCommunityIcons name="progress-clock" size={12} color={colors.warning} />}
                {nutrition && !type && !training.active && !training.completed && <MaterialCommunityIcons
                  name={nutrition.logged_totals ? 'food-apple' : 'food-apple-outline'} color={colors.info} size={12} />}
              </View>
              {!!nutrition && <View style={[styles.foodLine, nutrition.logged_totals?.is_complete ? styles.foodComplete
                : nutrition.logged_totals && styles.foodLogged]} />}
            </Pressable>;
          })}
        </View>)}
        <View style={[ui.wrap, styles.legend]}>
          <Text style={[ui.label, { color: colors.accent }]}>✓ 完成</Text>
          <Text style={[ui.label, { color: colors.warning }]}>◷ 进行中</Text>
          <Text style={[ui.label, { color: colors.info }]}>蓝线有食谱</Text>
          <Text style={[ui.label, { color: colors.accent }]}>绿线饮食已记全</Text>
          <Action pill icon="calendar-today" onPress={() => {
            setMonth(today.slice(0, 7));
            router.setParams({ date: today });
          }}>回到今天</Action>
        </View>
      </View>
      {loading && <ActivityIndicator color={colors.accent} />}
      {!!error && <Text style={ui.warning}>{error}</Text>}
      {info?.preview && <Badge tone="warning" icon="eye-outline">示例预览</Badge>}
      {period && <DashboardPeriodCard period={period} />}
    </ScrollView>
    <DashboardSyncModal visible={modal} onClose={() => setModal(false)} />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  calendar: { padding: 9, gap: 6 },
  month: { flex: 1, textAlign: 'center', fontSize: 19 },
  week: { flexDirection: 'row', gap: 4 },
  weekday: { flex: 1, textAlign: 'center', paddingVertical: 2 },
  cell: {
    flex: 1, minWidth: 0, height: 51, borderWidth: 1, borderColor: colors.border, borderRadius: 8,
    backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center', gap: 1,
  },
  outside: { backgroundColor: colors.panel, opacity: 0.68 },
  withFood: { backgroundColor: '#192A3B' },
  today: { borderColor: colors.accentBorder },
  selected: { borderColor: colors.emerald, opacity: 1 },
  cellNumber: { fontSize: 14 },
  markers: { flexDirection: 'row', gap: 2, height: 15, alignItems: 'center' },
  type: { fontSize: 10, lineHeight: 13 },
  foodLine: { position: 'absolute', bottom: 2, height: 2, width: 12, backgroundColor: colors.info, borderRadius: 2, opacity: 0.5 },
  foodLogged: { width: 18, opacity: 1 },
  foodComplete: { width: 23, opacity: 1, backgroundColor: colors.accent },
  legend: { paddingHorizontal: 2, justifyContent: 'space-between' },
});

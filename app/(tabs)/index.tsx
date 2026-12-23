import { useCallback, useRef, useState } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { router, useFocusEffect } from 'expo-router';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Action, colors, errorMessage, ui } from '../_layout';
import {
  createBlankDay, getActiveWorkout, listPlans, listWorkoutHistory,
  type LocalPlan, type SessionSummary, type WorkoutSession,
} from '../../src/db/database';
import { importWorkoutPlan } from '../../src/services/planImport';
import { DAY_TYPES, type DayType } from '../../src/types/workout';

const dayIcons = { 推: 'arrow-top-right', 拉: 'arrow-bottom-left', 腿: 'run', 休: 'weather-night' } as const;

function openDay(dayId: string, planId?: string) {
  router.push({ pathname: '/workout/[dayId]', params: { dayId, ...(planId ? { planId } : {}) } });
}

export default function TodayScreen() {
  const [plans, setPlans] = useState<LocalPlan[]>([]);
  const [history, setHistory] = useState<SessionSummary[]>([]);
  const [active, setActive] = useState<WorkoutSession | null>(null);
  const [planId, setPlanId] = useState('');
  const [sheet, setSheet] = useState<'paste' | 'blank' | null>(null);
  const [paste, setPaste] = useState('');
  const [title, setTitle] = useState('');
  const [dayType, setDayType] = useState<DayType>('推');
  const [round, setRound] = useState('1');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const locked = useRef(false);

  const refresh = useCallback(async () => {
    const [entries, session, summaries] = await Promise.all([listPlans(), getActiveWorkout(), listWorkoutHistory()]);
    setPlans(entries);
    setActive(session);
    setHistory(summaries);
  }, []);

  useFocusEffect(useCallback(() => {
    void refresh().catch((reason) => setError(errorMessage(reason))).finally(() => setLoading(false));
  }, [refresh]));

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
    const plan = await importWorkoutPlan(json);
    await refresh();
    setPlanId(plan.plan_id);
    setSheet(null);
    setPaste('');
  }

  async function pickFile() {
    const file = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (file.canceled) return;
    await addPlan(await FileSystem.readAsStringAsync(file.assets[0].uri));
  }

  async function startBlank() {
    if (!title.trim() || !/^\d+$/.test(round) || !Number.isSafeInteger(Number(round)) || Number(round) < 1) {
      throw new Error('请填写训练名称和有效轮次');
    }
    const day = await createBlankDay(title.trim(), dayType, Number(round));
    await refresh();
    setSheet(null);
    setTitle('');
    openDay(day.dayId, day.planId);
  }

  const regular = plans.filter((entry) => !entry.isFree);
  const free = plans.filter((entry) => entry.isFree);
  const entry = regular.find(({ plan }) => plan.plan_id === planId) ?? regular[0];
  const days = [...(entry?.plan.days ?? [])].sort(
    (a, b) => a.round - b.round || DAY_TYPES.indexOf(a.day_type) - DAY_TYPES.indexOf(b.day_type),
  );
  const last = history.find((item) => item.source_plan_id === entry?.plan.plan_id);
  const lastIndex = days.findIndex((day) => day.day_id === last?.day_id);
  const next = days.length ? days[(lastIndex + 1) % days.length] : undefined;

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={ui.content}>
        <Text style={[ui.muted, ui.accent]}>FITLOG</Text>
        <Text style={ui.title}>今日训练</Text>
        {active && (
          <Pressable style={[ui.card, styles.active]} onPress={() => openDay(active.day_id)}
            accessibilityRole="button" accessibilityLabel={`继续训练，${active.title}`}>
            <Text style={ui.accent}>继续训练 →</Text>
            <Text style={ui.heading}>{active.title}</Text>
          </Pressable>
        )}
        {regular.length > 1 && (
          <View style={ui.wrap}>
            {regular.map(({ plan }) => (
              <Action key={plan.plan_id} selected={entry?.plan.plan_id === plan.plan_id}
                onPress={() => setPlanId(plan.plan_id)}>{plan.plan_id}</Action>
            ))}
          </View>
        )}
        {entry?.plan.cycle_note && <Text style={ui.muted}>{entry.plan.cycle_note}</Text>}
        {loading && <ActivityIndicator color={colors.accent} />}
        {entry && days.map((day) => (
          <View key={day.day_id} style={[ui.card, day === next && !active && styles.next]}>
            <View style={ui.row}>
              <View style={styles.icon}>
                <MaterialCommunityIcons name={dayIcons[day.day_type]} color={colors.accent} size={22} />
              </View>
              <View style={ui.fill}>
                <Text style={ui.heading}>{day.title}</Text>
                <Text style={ui.muted}>第 {day.round} 轮 · {day.exercises.length} 个动作</Text>
              </View>
            </View>
            {day.coach_notes && <Text style={ui.muted}>{day.coach_notes}</Text>}
            <Action primary={day === next && !active} disabled={Boolean(active)}
              onPress={() => openDay(day.day_id, entry.plan.plan_id)}>
              {day.day_type === '休' ? '记录休息日' : '开始训练'}
            </Action>
          </View>
        ))}
        {free.length > 0 && <Text style={ui.heading}>自由训练日</Text>}
        {free.map(({ plan }) => plan.days.map((day) => (
          <View key={day.day_id} style={ui.card}>
            <Text style={ui.heading}>{day.title}</Text>
            <Text style={ui.muted}>{day.day_type} · 第 {day.round} 轮</Text>
            <Action disabled={Boolean(active)} onPress={() => openDay(day.day_id, plan.plan_id)}>开始训练</Action>
          </View>
        )))}
        {!sheet && !!error && <Text accessibilityLiveRegion="polite" style={ui.warning}>{error}</Text>}
        <View style={ui.wrap}>
          <Action disabled={busy} onPress={() => void run(pickFile)}>导入 JSON 文件</Action>
          <Action disabled={busy} onPress={() => { setError(''); setSheet('paste'); }}>粘贴 JSON</Action>
          <Action disabled={busy || Boolean(active)}
            onPress={() => { setError(''); setSheet('blank'); }}>新建训练日</Action>
        </View>
      </ScrollView>

      <Modal visible={sheet !== null} animationType="slide" transparent onRequestClose={() => { if (!busy) setSheet(null); }}>
        <SafeAreaView style={styles.backdrop} edges={['top', 'bottom']}>
          <ScrollView style={styles.sheet} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
            <Text style={ui.heading}>{sheet === 'paste' ? '粘贴训练计划' : '新建空白训练日'}</Text>
            {sheet === 'paste' ? (
              <TextInput multiline value={paste} onChangeText={setPaste} autoCorrect={false} autoCapitalize="none"
                placeholder="粘贴 workout-plan.v1 JSON" placeholderTextColor={colors.muted}
                style={[ui.input, styles.json]} />
            ) : (
              <>
                <TextInput value={title} onChangeText={setTitle} placeholder="训练名称"
                  placeholderTextColor={colors.muted} style={ui.input} />
                <View style={ui.wrap}>
                  {DAY_TYPES.map((type) => <Action key={type} selected={dayType === type} onPress={() => setDayType(type)}>{type}</Action>)}
                </View>
                <Text style={ui.muted}>轮次</Text>
                <TextInput value={round} onChangeText={setRound} keyboardType="number-pad"
                  accessibilityLabel="轮次" style={ui.input} />
              </>
            )}
            {!!error && <Text accessibilityLiveRegion="polite" style={ui.warning}>{error}</Text>}
            <Action primary disabled={busy}
              onPress={() => void run(sheet === 'paste' ? () => addPlan(paste) : startBlank)}>
              {sheet === 'paste' ? '导入训练计划' : '新建并开始'}
            </Action>
            <Action disabled={busy} onPress={() => { setSheet(null); setError(''); }}>取消</Action>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  active: { backgroundColor: '#28351D', borderColor: '#668043' },
  next: { borderColor: '#6C8348' },
  icon: { width: 43, height: 43, borderRadius: 12, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0009' },
  sheet: { flexGrow: 0, maxHeight: '94%', backgroundColor: colors.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  json: { minHeight: 170, textAlignVertical: 'top', fontFamily: 'monospace' },
});

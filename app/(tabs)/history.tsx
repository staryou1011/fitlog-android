import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Action, colors, errorMessage, ui } from '../_layout';
import {
  correctHistoricalRest, getWorkoutSession, listWorkoutHistory, type SessionSummary, type WorkoutSession,
} from '../../src/db/database';
import { shareWorkoutLog } from '../../src/services/logExport';
import type { PlanSetTemplate } from '../../src/types/workout';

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

export default function HistoryScreen() {
  const [history, setHistory] = useState<SessionSummary[]>([]);
  const [session, setSession] = useState<WorkoutSession | null>(null);
  const [expanded, setExpanded] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [edit, setEdit] = useState<{ exerciseKey: string; setKey: string; text: string } | null>(null);
  const selected = useRef('');

  useFocusEffect(useCallback(() => {
    setLoading(true);
    let live = true;
    void listWorkoutHistory().then(
      (data) => { if (live) setHistory(data); },
      (reason) => { if (live) setError(errorMessage(reason)); },
    ).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []));

  async function toggle(id: string) {
    const next = selected.current === id ? '' : id;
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
  }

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

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <Text style={ui.title}>训练历史</Text>
        {!!error && <Text style={ui.warning} accessibilityLiveRegion="polite">{error}</Text>}
        {loading && <ActivityIndicator color={colors.accent} />}
        {!loading && history.length === 0 && <Text style={ui.muted}>已结束的训练会显示在这里。</Text>}
        {history.map((item) => {
          const active = expanded === item.session_id;
          return (
            <View key={item.session_id} style={ui.card}>
              <Text style={ui.heading}>{item.title}</Text>
              <Text style={ui.muted}>{item.date} · 第 {item.round} 轮 · {item.day_type}</Text>
              <View style={ui.wrap}>
                <Action disabled={saving} onPress={() => void toggle(item.session_id)}>{active ? '收起详情' : '查看详情'}</Action>
                <Action disabled={sharing || saving} onPress={() => void share(item.session_id)}>重新导出 JSON</Action>
              </View>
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
                          <Text style={ui.muted}>实做 {log.actual_weight_kg ?? '—'} kg × {log.actual_reps ?? '—'} 次</Text>
                          <Text style={ui.muted}>偏差 {difference(log.planned_weight_kg, log.actual_weight_kg)} kg / {repsDifference(template, log.actual_reps)}</Text>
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
  section: { gap: 6, marginTop: 6 },
  set: { gap: 3, padding: 10, borderRadius: 10, backgroundColor: colors.bg },
});

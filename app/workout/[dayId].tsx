import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Action, colors, errorMessage, ui } from '../_layout';
import { ExerciseIllustration } from '../../src/components/ExerciseIllustration';
import { ExercisePickerModal } from '../../src/components/ExercisePickerModal';
import { findExerciseByIdOrName } from '../../src/data/exerciseLibrary';
import type { ExerciseDefinition } from '../../src/types/exercise';
import {
  createSessionExercise, createSessionSet, getActiveWorkout, getAppSettings, groupPyramidSets,
  saveWorkoutSession, startWorkout,
  type SessionExercise, type SessionSet, type WorkoutSession,
} from '../../src/db/database';
import { useCustomExercises } from '../../src/hooks/useCustomExercises';
import { cancelRestNotification, requestRestNotifications, useRestTimer } from '../../src/hooks/useRestTimer';
import { shareWorkoutLog } from '../../src/services/logExport';
import { correctRest, recordRest, startRest } from '../../src/services/restTimer';
import {
  CARDIO_INTENSITIES, LIFT_MODES, LOAD_BASES, type CardioIntensity, type LoadBasis,
  type LoggedCardioV1, type LoggedSetV1, type PlanExerciseAlternative, type SetType,
} from '../../src/types/workout';

type Sheet = 'finish' | 'exercise' | 'rest' | null;
type ExercisePicker = { replacementKey?: string } | null;
type CardioDraft = { activity: string; minutes: string; intensity: CardioIntensity; kcal: string; note: string };
const newCardio = (): CardioDraft => ({ activity: '', minutes: '', intensity: '未记录', kcal: '', note: '' });
const tag = 'fitlog-workout';

function readNumber(input: string, max: number, whole = false): number | null {
  const value = input.trim();
  if (!value) return null;
  const normalized = value.replace(',', '.');
  if (!(whole ? /^\d+$/ : /^(?:\d+(?:\.\d*)?|\.\d+)$/).test(normalized)) {
    throw new Error('请输入有效的非负数字');
  }
  const result = Number(normalized);
  if (!Number.isFinite(result) || result > max) throw new Error(`请输入 0–${max} 范围内的数字`);
  return result;
}

function NumberField({ label, value, onValue, max, whole = false }: {
  label: string; value: number | null; onValue: (value: number | null) => void; max: number; whole?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  return (
    <TextInput
      accessibilityLabel={label}
      keyboardType={whole ? 'number-pad' : 'decimal-pad'}
      placeholder="—" placeholderTextColor={colors.muted}
      value={draft ?? (value === null ? '' : String(value))}
      onChangeText={(text) => {
        setDraft(text);
        try {
          onValue(readNumber(text, max, whole));
          setInvalid(false);
        } catch {
          setInvalid(true);
        }
      }}
      onBlur={() => { setDraft(null); setInvalid(false); }}
      style={[ui.input, styles.number, invalid && styles.invalid]}
    />
  );
}

function updateSet(session: WorkoutSession, key: string, patch: Partial<LoggedSetV1>): WorkoutSession {
  return {
    ...session,
    exercises: session.exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => set.key === key ? { ...set, log: { ...set.log, ...patch } } : set),
    })),
  };
}

function findSet(session: WorkoutSession, key: string) {
  for (const exercise of session.exercises) {
    const set = exercise.sets.find((item) => item.key === key);
    if (set) return { exercise, set };
  }
  return null;
}

function clockText(seconds: number) {
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
}

function nextSet(session: WorkoutSession) {
  const sets = session.exercises.flatMap((exercise) => exercise.sets);
  const index = sets.findIndex((set) => set.key === session.activeRest?.completedSetKey);
  const pending = (set: SessionSet) => !set.log.completed && !set.log.skipped_reason;
  return sets.slice(index + 1).find(pending) ?? sets.find(pending);
}

function plannedText({ template }: SessionSet) {
  const range = template.target_reps_range?.join('–');
  const reps = range ?? template.target_reps ?? '—';
  return `计划 ${template.target_weight_kg ?? '—'} kg × ${reps} 次`;
}

function SetRow({ set, expanded, select, patch, start, complete, editRest, rowRef }: {
  set: SessionSet; expanded: boolean; select: () => void;
  patch: (patch: Partial<LoggedSetV1>) => void; start: () => void; complete: () => void; editRest: () => void;
  rowRef: (view: View | null) => void;
}) {
  const { log } = set;
  const untouched = !log.completed && !log.skipped_reason;
  const weight = log.actual_weight_kg ?? (untouched ? log.planned_weight_kg : null);
  const reps = log.actual_reps ?? (untouched ? log.planned_reps : null);

  return (
    <View ref={rowRef} style={[styles.set, expanded && styles.expanded]}>
      <View style={ui.row}>
        <Pressable style={styles.setTitle} accessibilityRole="button" accessibilityState={{ expanded }}
          onPress={select}>
          <Text style={ui.text}>{log.set_type} {log.set_index} {log.skipped_reason ? '· 已跳过' : ''}</Text>
          <Text style={ui.muted}>{plannedText(set)}</Text>
          {log.completed && <Text style={ui.accent}>实做 {log.actual_weight_kg ?? '—'} kg × {log.actual_reps ?? '—'} 次</Text>}
        </Pressable>
        {untouched && <Action onPress={complete} label={`完成${log.set_type} ${log.set_index}`}>✓</Action>}
      </View>
      {expanded && (
        <View style={styles.details}>
          {set.template.note && <Text style={ui.muted}>{set.template.note}</Text>}
          {log.skipped_reason ? (
            <>
              <Text style={ui.muted}>{log.skipped_reason}</Text>
              <Action onPress={() => patch({ skipped_reason: null })}>恢复此组</Action>
            </>
          ) : (
            <>
              <View style={ui.row}>
                <Text style={ui.muted}>实做重量 kg</Text>
                <NumberField label="实做重量 kg" value={weight} max={600}
                  onValue={(actual_weight_kg) => patch({ actual_weight_kg })} />
              </View>
              <View style={ui.wrap}>
                {[-2.5, -1.25, 1.25, 2.5].map((step) => (
                  <View style={ui.fill} key={step}>
                    <Action onPress={() => patch({
                      actual_weight_kg: Math.min(600, Math.max(0, Math.round(((weight ?? 0) + step) * 100) / 100)),
                    })}>{step > 0 ? '+' : ''}{step}</Action>
                  </View>
                ))}
              </View>
              <View style={ui.row}>
                <Text style={ui.muted}>实做次数</Text>
                <Action label="减少一次" onPress={() => patch({ actual_reps: Math.max(0, (reps ?? 0) - 1) })}>−</Action>
                <NumberField label="实做次数" value={reps} max={500} whole
                  onValue={(actual_reps) => patch({ actual_reps })} />
                <Action label="增加一次" onPress={() => patch({ actual_reps: Math.min(500, (reps ?? 0) + 1) })}>+</Action>
              </View>
              <Text style={ui.muted}>RIR · 剩余次数</Text>
              <View style={ui.wrap}>
                {[0, 1, 2, 3, 4].map((rir) => (
                  <Action key={rir} selected={log.rir === rir}
                    onPress={() => patch({ rir: log.rir === rir ? null : rir })}>{rir === 4 ? '4+' : rir}</Action>
                ))}
              </View>
              <View style={ui.row}>
                <Text style={[ui.muted, ui.fill]}>动作稳定</Text>
                <Action selected={log.form_stable === true}
                  onPress={() => patch({ form_stable: log.form_stable === true ? null : true })}>是</Action>
                <Action selected={log.form_stable === false}
                  onPress={() => patch({ form_stable: log.form_stable === false ? null : false })}>否</Action>
              </View>
              <TextInput multiline placeholder="单组备注" placeholderTextColor={colors.muted}
                value={log.note ?? ''} onChangeText={(note) => patch({ note: note || null })} style={ui.input} />
              {log.rest_before_actual_sec !== null && (
                <Text style={ui.muted}>组前休息 {log.rest_before_actual_sec} 秒 · 推荐 {log.rest_before_recommended_sec ?? '—'} 秒</Text>
              )}
              <View style={ui.wrap}>
                {untouched && <>
                  <Action onPress={start}>开始此组</Action>
                  <Action onPress={() => patch({ skipped_reason: '训练时跳过' })}>跳过</Action>
                  <Action onPress={() => patch({ skipped_reason: '临时删组' })}>删组</Action>
                </>}
                <Action onPress={editRest}>修正休息</Action>
              </View>
            </>
          )}
        </View>
      )}
    </View>
  );
}

function SheetView({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <SafeAreaView style={styles.backdrop} edges={['top', 'bottom']}>
        <ScrollView style={styles.sheet} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
          <Text style={ui.heading}>{title}</Text>
          {children}
          <Action onPress={close}>返回</Action>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function RestDock({ session, disabled, onStart, onFinish }: {
  session: WorkoutSession; disabled: boolean; onStart: (key: string) => void; onFinish: () => void;
}) {
  const timer = useRestTimer(session.session_id, session.activeRest);
  const upcoming = session.activeRest ? nextSet(session) : undefined;
  const waiting = timer.phase === 'Countdown' || timer.phase === 'Overtime';
  return (
    <View style={styles.dock}>
      {waiting && (
        <View style={ui.row}>
          <View style={ui.fill}>
            <Text style={ui.muted}>推荐 {clockText(timer.recommendedSec)} · 实际 {clockText(timer.elapsedSec)}</Text>
            <Text style={[styles.timer, timer.phase === 'Overtime' && ui.warning]}>
              {timer.phase === 'Countdown' ? `剩余 ${clockText(timer.remainingSec)}` : `超时 +${clockText(timer.overtimeSec)}`}
            </Text>
          </View>
          {upcoming && <Action primary onPress={() => onStart(upcoming.key)}>开始下一组</Action>}
        </View>
      )}
      <Action primary={!waiting} disabled={disabled} onPress={onFinish}>
        {session.ended_at ? '分享训练日志' : '结束训练'}
      </Action>
    </View>
  );
}

export default function WorkoutScreen() {
  const { dayId, planId } = useLocalSearchParams<{ dayId: string; planId?: string }>();
  const [session, setSession] = useState<WorkoutSession | null>(null);
  const current = useRef<WorkoutSession | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [failedSave, setFailedSave] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [keepAwake, setKeepAwake] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [picker, setPicker] = useState<ExercisePicker>(null);
  const [illustration, setIllustration] = useState<ExerciseDefinition | null>(null);
  const { customExercises, customExerciseError, createCustomExercise } = useCustomExercises();
  const [exerciseName, setExerciseName] = useState('');
  const [basis, setBasis] = useState<LoadBasis>('器械读数');
  const [notes, setNotes] = useState('');
  const [kcal, setKcal] = useState('');
  const [cardio, setCardio] = useState<CardioDraft[]>([]);
  const [restKey, setRestKey] = useState('');
  const [restText, setRestText] = useState('');
  const [finishing, setFinishing] = useState(false);
  const finishLock = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const content = useRef<View>(null);
  const rows = useRef(new Map<string, View>());

  useEffect(() => {
    let live = true;
    const load = async () => {
      if (!dayId) throw new Error('找不到训练日');
      const [record, settings] = await Promise.all([
        planId ? startWorkout(planId, dayId) : getActiveWorkout(),
        getAppSettings(),
      ]);
      if (!record) throw new Error('没有需要恢复的训练');
      if (!live) return;
      current.current = record;
      setSession(record);
      setSelected(nextSet(record)?.key ?? null);
      setKeepAwake(settings.keepAwake);
      void requestRestNotifications().catch(() => {});
    };
    void load().catch((reason) => { if (live) setError(errorMessage(reason)); });
    return () => { live = false; };
  }, [attempt, dayId, planId]);

  useEffect(() => {
    if (!keepAwake || !session || session.ended_at) return;
    const wake = activateKeepAwakeAsync(tag);
    void wake.catch(() => {});
    return () => { void wake.then(() => deactivateKeepAwake(tag)).catch(() => {}); };
  }, [keepAwake, session?.session_id, Boolean(session?.ended_at)]);

  function commit(next: WorkoutSession) {
    const previous = current.current;
    current.current = next;
    setSession(next);
    void saveWorkoutSession(next).then(() => {
      if (current.current === next) setFailedSave(false);
    }, (reason) => {
      if (current.current === next) {
        setFailedSave(true);
        setError(errorMessage(reason));
      }
    });
    if (previous?.activeRest && previous.activeRest.startedAt !== next.activeRest?.startedAt) {
      void cancelRestNotification(previous.session_id, previous.activeRest).catch(() => {});
    }
  }

  function patch(key: string, patchData: Partial<LoggedSetV1>) {
    if (current.current) commit(updateSet(current.current, key, patchData));
  }

  function startOrComplete(key: string, complete: boolean) {
    const active = current.current;
    const found = active && findSet(active, key);
    if (!active || !found || found.set.log.completed || found.set.log.skipped_reason) return;

    const now = Date.now();
    const { exercise, set } = found;
    const log = set.log;
    const previousRest = active.activeRest && active.activeRest.completedSetKey !== key
      ? recordRest(active.activeRest, now)
      : null;
    const changes: Partial<LoggedSetV1> = previousRest ? {
      rest_before_recommended_sec: previousRest.recommendedSec,
      rest_before_actual_sec: previousRest.actualSec,
      rest_before_delta_sec: previousRest.deltaSec,
    } : {};

    if (complete) {
      Object.assign(changes, {
        completed: true,
        completed_at: new Date(now).toISOString(),
        actual_weight_kg: log.actual_weight_kg ?? log.planned_weight_kg,
        actual_reps: log.actual_reps ?? log.planned_reps,
      });
    }
    const recommendation = set.template.recommended_rest_sec ?? exercise.recommendedRestSec;
    commit({
      ...updateSet(active, key, changes),
      activeRest: complete
        ? { ...startRest(recommendation, now), completedSetKey: key }
        : previousRest ? null : active.activeRest,
    });
    setSelected(key);
  }

  function startNext(key: string) {
    startOrComplete(key, false);
    requestAnimationFrame(() => {
      if (!content.current) return;
      rows.current.get(key)?.measureLayout(content.current, (_x, y) => {
        scroll.current?.scrollTo({ y: Math.max(0, y - 10), animated: true });
      });
    });
  }

  function updateExercise(key: string, transition: (exercise: SessionExercise) => SessionExercise) {
    const active = current.current;
    if (!active) return;
    commit({ ...active, exercises: active.exercises.map((item) => item.key === key ? transition(item) : item) });
  }

  function addSet(key: string, type: SetType) {
    updateExercise(key, (exercise) => {
      const index = exercise.sets.reduce((max, set) => set.log.set_type === type ? Math.max(max, set.log.set_index) : max, 0) + 1;
      if (index > 20) {
        setError('每个动作的热身组和工作组各最多记录 20 组');
        return exercise;
      }
      const set = createSessionSet(`${key}:${type}:${index}`, type, {
        set_index: index, target_weight_kg: null, target_reps: null,
      });
      setSelected(set.key);
      return { ...exercise, sets: [...exercise.sets, set] };
    });
  }

  function removeExercise(key: string) {
    const active = current.current;
    const item = active?.exercises.find((exercise) => exercise.key === key);
    if (!active || !item) return;
    if (!item.sets.length) {
      commit({ ...active, exercises: active.exercises.filter((exercise) => exercise.key !== key) });
      return;
    }
    updateExercise(key, (exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => set.log.completed || set.log.skipped_reason ? set
        : { ...set, log: { ...set.log, skipped_reason: '临时移除动作' } }),
    }));
    setSelected(null);
  }

  function switchAlternative(key: string, choice: PlanExerciseAlternative | null, definition?: ExerciseDefinition) {
    const active = current.current;
    const item = active?.exercises.find((exercise) => exercise.key === key);
    if (!active || !item) return;
    const original = item.original;
    if (choice?.target_sets && choice.target_sets > 20) {
      setError('替代动作最多支持安排 20 个工作组');
      return;
    }
    const touched = item.sets.some(({ log }) => log.completed || Boolean(log.skipped_reason)
      || log.rest_before_actual_sec !== null || log.actual_weight_kg !== null || log.actual_reps !== null
      || log.rir !== null || log.form_stable !== null || log.note !== null);
    const replacementKey = touched ? `exercise:${Date.now()}:${active.exercises.length}` : key;
    const replacement = createSessionExercise(choice ? {
      ...original, exercise_id: choice.exercise_id, name: choice.name,
      grip: definition?.default_grip ?? '不适用', mode: '常规',
      load_basis: choice.load_basis, recommended_rest_sec: choice.recommended_rest_sec ?? original.recommended_rest_sec,
      cues: choice.reason ?? definition?.cues.join('；') ?? null, warmup_sets: [],
      working_sets: Array.from({ length: choice.target_sets ?? original.working_sets.length }, (_, index) => ({
        set_index: index + 1, target_weight_kg: null, target_reps: null, target_reps_range: choice.target_reps_range,
      })),
    } : original, replacementKey, original);

    const retained = {
      ...item,
      sets: item.sets.map((set) => set.log.completed || set.log.skipped_reason
        ? set : { ...set, log: { ...set.log, skipped_reason: '临场切换动作' } }),
    };
    commit({
      ...active,
      exercises: active.exercises.flatMap((exercise) =>
        exercise.key !== key ? [exercise] : touched ? [retained, replacement] : [replacement]),
    });
    setSelected(replacement.sets[0]?.key ?? null);
  }

  function selectExercise(definition: ExerciseDefinition) {
    const key = picker?.replacementKey;
    if (!key) {
      addExercise(definition);
      return;
    }
    const item = current.current?.exercises.find((exercise) => exercise.key === key);
    if (!item || item.exercise_id === definition.id) return;
    if (item.original.exercise_id === definition.id) {
      switchAlternative(key, null);
      return;
    }
    const alternative = item.original.alternatives?.find((choice) => choice.exercise_id === definition.id);
    switchAlternative(key, alternative ?? {
      exercise_id: definition.id,
      name: definition.name,
      load_basis: definition.default_load_basis,
      recommended_rest_sec: definition.default_rest_sec,
      target_sets: Math.min(20, Math.max(1, item.original.working_sets.length)),
    }, definition);
  }

  function addExercise(definition: {
    id: string; name: string; default_load_basis: LoadBasis; default_rest_sec: number;
    default_grip?: SessionExercise['grip']; cues?: string[];
  }) {
    const active = current.current;
    if (!active || !definition.name.trim()) return;
    const exercise = createSessionExercise({
      order: active.exercises.length + 1, exercise_id: definition.id, name: definition.name.trim(),
      grip: definition.default_grip ?? '不适用', mode: '常规', load_basis: definition.default_load_basis,
      recommended_rest_sec: definition.default_rest_sec, cues: definition.cues?.join('；'),
      warmup_sets: [], working_sets: [{ set_index: 1, target_weight_kg: null, target_reps: null }],
    }, `exercise:${Date.now()}:${active.exercises.length}`);
    commit({ ...active, exercises: [...active.exercises, exercise] });
    setSelected(exercise.sets[0].key);
    setExerciseName('');
    setSheet(null);
  }

  function openRest(set: SessionSet) {
    setRestKey(set.key);
    setRestText(set.log.rest_before_actual_sec?.toString() ?? '');
    setError('');
    setSheet('rest');
  }

  function saveRest() {
    const item = current.current && findSet(current.current, restKey);
    if (!item) return;
    try {
      const actual = readNumber(restText, Number.MAX_SAFE_INTEGER, true);
      if (actual === null) throw new Error('请输入实际休息秒数');
      const recommended = item.set.log.rest_before_recommended_sec;
      const corrected = correctRest(actual, recommended);
      patch(restKey, { rest_before_actual_sec: corrected.actualSec, rest_before_delta_sec: corrected.deltaSec });
      setSheet(null);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function finish(exportLog: boolean) {
    let active = current.current;
    if (!active || finishLock.current) return;
    finishLock.current = true;
    setFinishing(true);
    setError('');
    try {
      if (!active.ended_at) {
        const activities: LoggedCardioV1[] = cardio.map((draft, index) => {
          const duration = readNumber(draft.minutes, 1440);
          if (!draft.activity.trim() || duration === null || duration <= 0) {
            throw new Error(`有氧 ${index + 1} 需要项目名称和大于 0 的分钟数`);
          }
          return {
            activity: draft.activity.trim(), duration_min: duration, intensity: draft.intensity,
            device_active_kcal: readNumber(draft.kcal, 10000), note: draft.note.trim() || null,
          };
        });
        const finished: WorkoutSession = {
          ...active, ended_at: new Date().toISOString(), activeRest: null, cardio: activities,
          session_notes: notes.trim() || null, device_active_kcal: readNumber(kcal, 10000),
        };
        await saveWorkoutSession(finished);
        if (active.activeRest) {
          void cancelRestNotification(active.session_id, active.activeRest).catch(() => {});
        }
        current.current = finished;
        setSession(finished);
        setFailedSave(false);
        active = finished;
      }
      if (exportLog) await shareWorkoutLog(active.session_id);
      router.back();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      finishLock.current = false;
      setFinishing(false);
    }
  }

  function editCardio(index: number, updates: Partial<CardioDraft>) {
    setCardio((items) => items.map((item, i) => i === index ? { ...item, ...updates } : item));
  }

  if (!session) {
    return (
      <View style={[ui.screen, ui.center]}>
        {error ? <>
          <Text style={ui.warning}>{error}</Text>
          <Action onPress={() => { setError(''); setAttempt((n) => n + 1); }}>重试</Action>
        </> : <ActivityIndicator color={colors.accent} />}
      </View>
    );
  }

  const bench = session.exercises.find((item) => item.grip !== '不适用');

  function renderSet(set: SessionSet) {
    return (
      <SetRow key={set.key} set={set} expanded={selected === set.key}
        rowRef={(view) => { if (view) rows.current.set(set.key, view); else rows.current.delete(set.key); }}
        select={() => setSelected(selected === set.key ? null : set.key)}
        patch={(data) => patch(set.key, data)} start={() => startOrComplete(set.key, false)}
        complete={() => startOrComplete(set.key, true)} editRest={() => openRest(set)} />
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={['bottom', 'left', 'right']}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled">
        <View ref={content} collapsable={false} style={ui.content}>
          <Text style={ui.muted}>第 {session.round} 轮 · {session.day_type}日</Text>
          <Text style={ui.title}>{session.title}</Text>
          {bench && <Text style={ui.accent}>{bench.grip} / {bench.mode}</Text>}
          {session.ended_at ? (
            <Text style={ui.muted}>训练已保存，可重新分享 JSON。</Text>
          ) : (
            <>
              {session.exercises.map((exercise) => {
                const warmups = exercise.sets.filter((set) => set.log.set_type === '热身');
                const working = exercise.sets.filter((set) => set.log.set_type === '工作组');
                const alternatives = exercise.original.alternatives ?? [];
                const total = exercise.sets.length;
                const done = exercise.sets.filter(({ log }) => log.completed).length;
                const exerciseDef = findExerciseByIdOrName(exercise.exercise_id, customExercises)
                  ?? findExerciseByIdOrName(exercise.name, customExercises);
                return (
                  <View key={exercise.key} style={ui.card}>
                    <View style={ui.row}>
                      <Text style={[ui.heading, ui.fill]}>{exercise.name}</Text>
                      <Text style={ui.accent}>{done}/{total}</Text>
                    </View>
                    <Text style={ui.muted}>{exercise.load_basis}{exercise.original.optional ? ' · 选做' : ''} · 默认休息 {exercise.recommendedRestSec} 秒</Text>
                    {exercise.cues && <Text style={ui.muted}>{exercise.cues}</Text>}
                    {exerciseDef && <Action onPress={() => setIllustration(exerciseDef)}>查看动作示意与要点</Action>}
                    {exercise.grip !== '不适用' && (
                      <>
                        <View style={ui.wrap}>
                          {(['正常握', '窄握'] as const).map((grip) => (
                            <Action key={grip} selected={exercise.grip === grip}
                              onPress={() => updateExercise(exercise.key, (item) => ({ ...item, grip }))}>{grip}</Action>
                          ))}
                        </View>
                        <View style={ui.wrap}>
                          {LIFT_MODES.map((mode) => (
                            <Action key={mode} selected={exercise.mode === mode}
                              onPress={() => updateExercise(exercise.key, (item) => ({ ...item, mode }))}>{mode}</Action>
                          ))}
                        </View>
                      </>
                    )}
                    <View style={ui.wrap}>
                      <Action onPress={() => { setError(''); setPicker({ replacementKey: exercise.key }); }}>替换动作</Action>
                      {exercise.exercise_id !== exercise.original.exercise_id && (
                        <Action onPress={() => switchAlternative(exercise.key, null)}>换回原动作</Action>
                      )}
                      {alternatives.filter((choice) => choice.exercise_id !== exercise.exercise_id).map((choice) => (
                        <Action key={choice.exercise_id} onPress={() => switchAlternative(exercise.key, choice)}>换 {choice.name}</Action>
                      ))}
                    </View>
                    {warmups.length > 0 && <Text style={ui.accent}>热身组</Text>}
                    {warmups.map(renderSet)}
                    {working.length > 0 && <Text style={ui.accent}>工作组</Text>}
                    {exercise.mode === '倒金字塔'
                      ? groupPyramidSets(working).map((pair, index) => (
                        <View key={pair[0].key} style={styles.pair}>
                          <Text style={ui.muted}>第 {index + 1} 对</Text>
                          {pair.map(renderSet)}
                        </View>
                      ))
                      : working.map(renderSet)}
                    <View style={ui.wrap}>
                      <Action onPress={() => addSet(exercise.key, '热身')}>＋ 热身组</Action>
                      <Action onPress={() => addSet(exercise.key, '工作组')}>＋ 工作组</Action>
                      {(total === 0 || exercise.sets.some(({ log }) => !log.completed && !log.skipped_reason)) && (
                        <Action onPress={() => removeExercise(exercise.key)}>{done ? '跳过剩余组' : '移除此动作'}</Action>
                      )}
                    </View>
                  </View>
                );
              })}
              <View style={ui.wrap}>
                <Action onPress={() => { setError(''); setPicker({}); }}>＋ 添加动作</Action>
                <Action onPress={() => { setError(''); setSheet('exercise'); }}>手动录入动作</Action>
              </View>
              {!!customExerciseError && <Text accessibilityLiveRegion="polite" style={ui.warning}>{customExerciseError}</Text>}
            </>
          )}
          {!sheet && !!error && <Text style={ui.warning} accessibilityLiveRegion="polite">{error}</Text>}
          {failedSave && <Action onPress={() => { setError(''); if (current.current) commit(current.current); }}>重试保存</Action>}
        </View>
      </ScrollView>

      <RestDock session={session} disabled={finishing} onStart={startNext}
        onFinish={() => { setError(''); setSheet('finish'); }} />

      <ExercisePickerModal
        visible={picker !== null}
        title={picker?.replacementKey ? '替换动作' : '添加动作'}
        onClose={() => setPicker(null)}
        onSelect={selectExercise}
        customExercises={customExercises}
        onCreateCustomExercise={createCustomExercise}
      />

      {illustration && (
        <SheetView title={illustration.name} close={() => setIllustration(null)}>
          <ExerciseIllustration exercise={illustration} width={230} height={170} />
          {illustration.cues.map((cue, index) => <Text key={index} style={ui.text}>{cue}</Text>)}
        </SheetView>
      )}

      {sheet === 'exercise' && (
        <SheetView title="添加动作" close={() => setSheet(null)}>
          <TextInput placeholder="动作名称" placeholderTextColor={colors.muted}
            value={exerciseName} onChangeText={setExerciseName} style={ui.input} />
          <View style={ui.wrap}>
            {LOAD_BASES.map((item) => <Action key={item} selected={item === basis} onPress={() => setBasis(item)}>{item}</Action>)}
          </View>
          <Action primary disabled={!exerciseName.trim()}
            onPress={() => addExercise({
              id: `manual:${exerciseName.trim().toLowerCase()}`, name: exerciseName,
              default_load_basis: basis, default_rest_sec: 90,
            })}>添加到训练</Action>
        </SheetView>
      )}

      {sheet === 'rest' && (
        <SheetView title="修正组前休息" close={() => setSheet(null)}>
          <TextInput value={restText} onChangeText={setRestText} keyboardType="number-pad"
            placeholder="实际休息秒数" placeholderTextColor={colors.muted} style={ui.input} />
          {!!error && <Text style={ui.warning}>{error}</Text>}
          <Action primary onPress={saveRest}>保存休息时间</Action>
        </SheetView>
      )}

      {sheet === 'finish' && (
        <SheetView title={session.ended_at ? '分享训练日志' : '训练收尾'} close={() => { if (!finishing) setSheet(null); }}>
          {!session.ended_at && (
            <>
              <TextInput multiline value={notes} onChangeText={setNotes} placeholder="训练备注（选填）"
                placeholderTextColor={colors.muted} style={ui.input} />
              <TextInput value={kcal} onChangeText={setKcal} keyboardType="decimal-pad"
                placeholder="设备活动热量 kcal（选填）" placeholderTextColor={colors.muted} style={ui.input} />
              {cardio.map((item, index) => (
                <View key={index} style={ui.card}>
                  <Text style={ui.accent}>有氧 {index + 1}</Text>
                  <TextInput value={item.activity} onChangeText={(activity) => editCardio(index, { activity })}
                    placeholder="有氧项目" placeholderTextColor={colors.muted} style={ui.input} />
                  <TextInput value={item.minutes} onChangeText={(minutes) => editCardio(index, { minutes })}
                    keyboardType="decimal-pad" placeholder="分钟" placeholderTextColor={colors.muted} style={ui.input} />
                  <View style={ui.wrap}>
                    {CARDIO_INTENSITIES.map((intensity) => (
                      <Action key={intensity} selected={intensity === item.intensity}
                        onPress={() => editCardio(index, { intensity })}>{intensity}</Action>
                    ))}
                  </View>
                  <TextInput value={item.kcal} onChangeText={(value) => editCardio(index, { kcal: value })}
                    keyboardType="decimal-pad" placeholder="设备活动热量 kcal" placeholderTextColor={colors.muted} style={ui.input} />
                  <TextInput value={item.note} onChangeText={(note) => editCardio(index, { note })}
                    placeholder="有氧备注" placeholderTextColor={colors.muted} style={ui.input} />
                  <Action onPress={() => setCardio((items) => items.filter((_, i) => i !== index))}>移除此有氧</Action>
                </View>
              ))}
              <Action onPress={() => setCardio((items) => [...items, newCardio()])}>＋ 添加有氧</Action>
            </>
          )}
          {!!error && <Text style={ui.warning} accessibilityLiveRegion="polite">{error}</Text>}
          <Action primary disabled={finishing} onPress={() => void finish(true)}>
            {session.ended_at ? '重新导出 JSON' : '保存并导出 JSON'}
          </Action>
          <Action disabled={finishing} onPress={() => void finish(false)}>{session.ended_at ? '完成' : '仅保存'}</Action>
        </SheetView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  set: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 9, backgroundColor: colors.bg },
  expanded: { borderColor: '#6C8348' },
  setTitle: { flex: 1, minHeight: 56, justifyContent: 'center', paddingVertical: 7, gap: 2 },
  details: { gap: 9, paddingBottom: 10 },
  number: { flex: 1, minWidth: 54, textAlign: 'center', fontVariant: ['tabular-nums'] },
  invalid: { borderColor: colors.warning },
  pair: { borderLeftWidth: 3, borderColor: colors.accent, paddingLeft: 8, gap: 7 },
  dock: { gap: 8, padding: 12, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  timer: { color: colors.accent, fontSize: 23, fontWeight: '800', fontVariant: ['tabular-nums'] },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0009' },
  sheet: { flexGrow: 0, maxHeight: '94%', backgroundColor: colors.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
});

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Action, Badge, colors, confirmDelete, errorMessage, ui } from '../../src/theme/theme';
import { ExerciseOrderControls } from '../../src/components/ExerciseOrderControls';
import { ExerciseDetails, ExercisePickerModal, useExerciseCatalog } from '../../src/components/ExercisePickerModal';
import { getAllExercises } from '../../src/data/exerciseLibrary';
import { hasExerciseMedia } from '../../src/data/exerciseMediaMap';
import type { ExerciseDefinition } from '../../src/types/exercise';
import {
  createSessionExercise, createSessionSet, deleteWorkoutSession, getActiveWorkout, getAppSettings, groupPyramidSets,
  removeWorkoutItem, saveWorkoutSession, startWorkout,
  type SessionExercise, type SessionSet, type WorkoutSession,
} from '../../src/db/database';
import { cancelRestNotification, requestRestNotifications, useRestTimer } from '../../src/hooks/useRestTimer';
import { moveExercise } from '../../src/services/exerciseOrder';
import { shareWorkoutLog } from '../../src/services/logExport';
import { uploadWorkoutLog } from '../../src/services/githubWorkoutUpload';
import { correctRest, recordRest, startRest } from '../../src/services/restTimer';
import {
  CARDIO_INTENSITIES, LIFT_MODES, LOAD_BASES, type CardioIntensity, type LoadBasis, type LoadType,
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

function NumberField({ label, value, onValue, max, whole = false, onInvalid }: {
  label: string; value: number | null; onValue: (value: number | null) => void; max: number; whole?: boolean; onInvalid?: (invalid: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [focused, setFocused] = useState(false);
  const lastEmittedValue = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (!focused) return;
    let draftValue: number | null | undefined;
    if (draft === null) draftValue = undefined;
    else {
      try { draftValue = readNumber(draft, max, whole); }
      catch { draftValue = undefined; }
    }
    const draftMatchesExternal = draft !== null && Object.is(draftValue, value);
    const wasEmittedByThisField = Object.is(lastEmittedValue.current, value);
    if (draftMatchesExternal || wasEmittedByThisField) {
      lastEmittedValue.current = undefined;
      return;
    }
    setDraft(value === null ? '' : String(value));
    setInvalid(false);
    onInvalid?.(false);
  }, [focused, value]);
  useEffect(() => () => onInvalid?.(false), [onInvalid]);
  return (
    <TextInput
      accessibilityLabel={label}
      keyboardType={whole ? 'number-pad' : 'decimal-pad'}
      placeholder="—" placeholderTextColor={colors.muted}
      value={draft ?? (value === null ? '' : String(value))}
      onChangeText={(text) => {
        setDraft(text);
        try {
          const next = readNumber(text, max, whole);
          lastEmittedValue.current = next;
          onValue(next);
          setInvalid(false); onInvalid?.(false);
        } catch {
          lastEmittedValue.current = undefined;
          setInvalid(true); onInvalid?.(true);
        }
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => { lastEmittedValue.current = undefined; setFocused(false); setDraft(null); setInvalid(false); onInvalid?.(false); }}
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

function displayLoadType(set: SessionSet): LoadType {
  return set.log.load_type ?? 'weighted';
}

function loadTypeLabel(value: LoadType) {
  return value === 'weighted' ? '负重' : value === 'bodyweight' ? '自重' : '自重+';
}

function SetRow({ set, expanded, select, patch, start, complete, editRest, remove, rowRef }: {
  set: SessionSet; expanded: boolean; select: () => void;
  patch: (patch: Partial<LoggedSetV1>) => void; start: () => void; complete: () => void; editRest: () => void;
  remove: () => void;
  rowRef: (view: View | null) => void;
}) {
  const { log } = set;
  const [invalidLoad, setInvalidLoad] = useState(false);
  const [invalidReps, setInvalidReps] = useState(false);
  const invalidInput = invalidLoad || invalidReps;
  const untouched = !log.completed && !log.skipped_reason;
  const loadType = displayLoadType(set);
  useEffect(() => {
    if (loadType === 'bodyweight') setInvalidLoad(false);
  }, [loadType]);
  const weight = log.actual_weight_kg ?? (untouched ? log.planned_weight_kg : null);
  const extraLoad = log.extra_load_kg ?? null;
  const reps = log.actual_reps ?? (untouched ? log.planned_reps : null);

  return (
    <View ref={rowRef} style={[styles.set, expanded && styles.expanded, log.completed && styles.completedSet]}>
      <View style={styles.setLine}>
        <View style={styles.setIndex}>
          <Text style={ui.subtitle}>{log.set_index}</Text>
          <Text style={log.set_type === '热身' ? styles.warmup : ui.label}>{log.set_type === '热身' ? '热身' : '工作'}</Text>
        </View>
        {log.skipped_reason ? <Text style={[ui.muted, ui.fill]}>已跳过</Text> : <>
          {loadType === 'weighted' && <NumberField label={`第 ${log.set_index} 组实做重量 kg`} value={weight} max={600}
            onValue={(actual_weight_kg) => patch({ actual_weight_kg })} onInvalid={setInvalidLoad} />}
          {loadType === 'bodyweight' && <Badge tone="info">自重</Badge>}
          {loadType === 'bodyweight_plus' && <NumberField label={`第 ${log.set_index} 组实做附加负重 kg`} value={extraLoad} max={600}
            onValue={(value) => patch({ extra_load_kg: value, actual_weight_kg: value })} onInvalid={setInvalidLoad} />}
          <NumberField label={`第 ${log.set_index} 组实做次数`} value={reps} max={500} whole
            onValue={(actual_reps) => patch({ actual_reps })} onInvalid={setInvalidReps} />
          {untouched
            ? <Action primary icon="check" onPress={() => { if (invalidInput) return; complete(); }} label={`完成${log.set_type} ${log.set_index}`} style={styles.setAction} />
            : <View style={styles.doneIcon}><Text style={ui.accent}>✓</Text></View>}
        </>}
        <Action danger icon="trash-can-outline" label={`删除${log.set_type} ${log.set_index}`}
          onPress={remove} style={styles.setAction} />
      </View>
      {invalidInput && <Text style={ui.warning}>请先修正无效输入后再完成</Text>}
      <View style={styles.setLine}>
        <Text style={[ui.muted, ui.fill]}>{loadType === 'bodyweight' ? '计划自重' : loadType === 'bodyweight_plus' ? '计划自重+' : plannedText(set)}</Text>
        <Action pill selected={expanded} icon={expanded ? 'chevron-up' : 'chevron-down'} onPress={select}>
          {log.rir !== null ? `RIR ${log.rir === 4 ? '4+' : log.rir}` : 'RIR'} / {log.form_stable === null ? '稳定度' : log.form_stable ? '稳定' : '不稳'}
        </Action>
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
              <Text style={ui.muted}>切换负重模式</Text>
              <View style={ui.wrap}>
                {(['weighted', 'bodyweight', 'bodyweight_plus'] as LoadType[]).map((value) => (
                  <Action key={value} pill selected={loadType === value} onPress={() => {
                    if (value === 'bodyweight') setInvalidLoad(false);
                    patch({
                      load_type: value,
                      extra_load_kg: value === 'bodyweight_plus' ? (log.extra_load_kg ?? null) : null,
                      actual_weight_kg: value === 'weighted'
                        ? (log.actual_weight_kg ?? log.planned_weight_kg)
                        : value === 'bodyweight_plus' ? (log.extra_load_kg ?? null) : null,
                    });
                  }}>{loadTypeLabel(value)}</Action>
                ))}
              </View>
              <View style={ui.wrap}>
                {loadType !== 'bodyweight' && [-2.5, -1.25, 1.25, 2.5].map((step) => (
                  <View style={ui.fill} key={step}>
                    <Action onPress={() => {
                      const value = Math.min(600, Math.max(0, Math.round((((loadType === 'bodyweight_plus' ? extraLoad : weight) ?? 0) + step) * 100) / 100));
                      patch(loadType === 'bodyweight_plus' ? { extra_load_kg: value, actual_weight_kg: value } : { actual_weight_kg: value });
                    }}>{step > 0 ? '+' : ''}{step}</Action>
                  </View>
                ))}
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

function RestDock({ session, onStart, onAdjust, onSkip }: {
  session: WorkoutSession; onStart: (key: string) => void; onAdjust: (seconds: number) => void; onSkip: () => void;
}) {
  const timer = useRestTimer(session.session_id, session.activeRest);
  const upcoming = session.activeRest ? nextSet(session) : undefined;
  if (timer.phase !== 'Countdown' && timer.phase !== 'Overtime') return null;
  const recommendation = session.activeRest?.originalRest?.recommendedSec ?? timer.recommendedSec;
  const progress = timer.recommendedSec ? Math.min(100, timer.elapsedSec / timer.recommendedSec * 100) : 100;
  return (
    <View style={styles.dock}>
      <View style={ui.row}>
        <Text style={[styles.timer, timer.phase === 'Overtime' && styles.timerDone]}>
          {timer.phase === 'Countdown' ? clockText(timer.remainingSec) : `+${clockText(timer.overtimeSec)}`}
        </Text>
        <View style={ui.fill}>
          <Text style={timer.phase === 'Overtime' ? ui.warning : ui.accent}>
            {timer.phase === 'Overtime' ? '休息时间到' : '组间休息'}
          </Text>
          <Text style={ui.muted}>建议 {clockText(recommendation)} · 实际 {clockText(timer.elapsedSec)}</Text>
        </View>
      </View>
      <View style={ui.track} accessibilityRole="progressbar" accessibilityLabel="休息进度">
        <View style={[ui.progress, { width: `${progress}%` }]} />
      </View>
      <View style={styles.setLine}>
        <Action onPress={() => onAdjust(-15)}>−15s</Action>
        <Action onPress={() => onAdjust(15)}>+15s</Action>
        <Action onPress={onSkip}>跳过</Action>
        {upcoming && <Action primary style={ui.fill} onPress={() => onStart(upcoming.key)}>下一组</Action>}
      </View>
    </View>
  );
}

function WorkoutHeader({ session, finishing, onFinish }: {
  session: WorkoutSession; finishing: boolean; onFinish: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (session.ended_at) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [session.ended_at]);
  const ended = session.ended_at ? Date.parse(session.ended_at) : now;
  const elapsed = Math.max(0, Math.floor((ended - Date.parse(session.started_at)) / 1000));
  const sets = session.exercises.flatMap(({ sets }) => sets);
  const done = sets.filter(({ log }) => log.completed).length;
  const progress = sets.length ? (done / sets.length) * 100 : 0;
  return (
    <View style={styles.header}>
      <View style={ui.row}>
        <Action icon="arrow-left" label="返回今日训练" disabled={finishing} onPress={goBack} />
        <View style={ui.fill}>
          <Text style={ui.subtitle} numberOfLines={2}>{session.title}</Text>
          <Text style={ui.muted}>{clockText(elapsed)} · {done}/{sets.length} 组</Text>
        </View>
        <Action primary onPress={onFinish} disabled={finishing}>{session.ended_at ? '分享日志' : '完成训练'}</Action>
      </View>
      <View style={ui.track} accessibilityRole="progressbar" accessibilityLabel="训练进度"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(progress) }}>
        <View style={[ui.progress, { width: `${progress}%` }]} />
      </View>
    </View>
  );
}

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/(tabs)');
}

export default function WorkoutScreen() {
  const { dayId, planId, workoutDate } = useLocalSearchParams<{ dayId: string; planId?: string; workoutDate?: string }>();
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
  const [exerciseMenu, setExerciseMenu] = useState<string | null>(null);
  const { items: customExercises, error: customExerciseError } = useExerciseCatalog();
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
  const movedExercise = useRef<string | null>(null);
  const content = useRef<View>(null);
  const rows = useRef(new Map<string, View>());
  const draftSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (!draftSaveTimer.current) return;
    clearTimeout(draftSaveTimer.current);
    draftSaveTimer.current = null;
    if (current.current) persist(current.current);
  }, []);

  useEffect(() => {
    let live = true;
    const load = async () => {
      if (!dayId) throw new Error('找不到训练日');
      const [record, settings] = await Promise.all([
        planId ? startWorkout(planId, dayId, workoutDate) : getActiveWorkout(),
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
  }, [attempt, dayId, planId, workoutDate]);

  useEffect(() => {
    if (!keepAwake || !session || session.ended_at) return;
    const wake = activateKeepAwakeAsync(tag);
    void wake.catch(() => {});
    return () => { void wake.then(() => deactivateKeepAwake(tag)).catch(() => {}); };
  }, [keepAwake, session?.session_id, Boolean(session?.ended_at)]);

  function persist(next: WorkoutSession) {
    void saveWorkoutSession(next).then(() => {
      if (current.current === next) setFailedSave(false);
    }, (reason) => {
      if (current.current === next) {
        setFailedSave(true);
        setError(errorMessage(reason));
      }
    });
  }

  function commit(next: WorkoutSession, draft = false) {
    if (finishLock.current) return;
    const previous = current.current;
    current.current = next;
    setSession(next);
    if (draft) {
      if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
      draftSaveTimer.current = setTimeout(() => {
        draftSaveTimer.current = null;
        if (current.current === next) persist(next);
      }, 350);
    } else {
      if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
      draftSaveTimer.current = null;
      persist(next);
    }
    if (previous?.activeRest && previous.activeRest.startedAt !== next.activeRest?.startedAt) {
      void cancelRestNotification(previous.session_id, previous.activeRest).catch(() => {});
    }
  }

  function patch(key: string, patchData: Partial<LoggedSetV1>) {
    if (current.current) commit(updateSet(current.current, key, patchData), true);
  }

  function startOrComplete(key: string, complete: boolean) {
    const active = current.current;
    const found = active && findSet(active, key);
    if (!active || !found || found.set.log.completed || found.set.log.skipped_reason) return;

    const now = Date.now();
    const { exercise, set } = found;
    const log = set.log;
    const previousRest = active.activeRest && active.activeRest.completedSetKey !== key
      ? recordRest(active.activeRest.originalRest ?? active.activeRest, now)
      : null;
    const changes: Partial<LoggedSetV1> = previousRest ? {
      rest_before_recommended_sec: previousRest.recommendedSec,
      rest_before_actual_sec: previousRest.actualSec,
      rest_before_delta_sec: previousRest.deltaSec,
    } : {};

    if (complete) {
      const loadType = log.load_type ?? exercise.load_type
        ?? (exercise.load_basis === '自重' ? 'bodyweight' : exercise.load_basis === '外加负重' ? 'bodyweight_plus' : 'weighted');
      const actualWeight = loadType === 'bodyweight'
        ? null
        : loadType === 'bodyweight_plus'
          ? (log.extra_load_kg ?? null)
          : (log.actual_weight_kg ?? log.planned_weight_kg);
      Object.assign(changes, {
        completed: true,
        completed_at: new Date(now).toISOString(),
        actual_weight_kg: actualWeight,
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

  function move(key: string, direction: -1 | 1) {
    const active = current.current;
    if (!active || active.ended_at || finishLock.current) return;
    const next = moveExercise(active, key, direction);
    if (next === active) return;
    movedExercise.current = key;
    commit(next);
  }

  function updateExercise(key: string, transition: (exercise: SessionExercise) => SessionExercise) {
    const active = current.current;
    if (!active) return;
    commit({ ...active, exercises: active.exercises.map((item) => item.key === key ? transition(item) : item) });
  }

  function addSet(key: string, type: SetType) {
    updateExercise(key, (exercise) => {
      const sameType = exercise.sets.filter(({ log }) => log.set_type === type);
      if (sameType.length >= 99) {
        setError('每个动作的热身组和工作组各最多记录 99 组');
        return exercise;
      }
      const index = sameType.reduce((max, set) => Math.max(max, set.log.set_index), 0) + 1;
      const set = createSessionSet(`${key}:${type}:${index}`, type, {
        set_index: index, target_weight_kg: null, target_reps: null,
      }, exercise.load_type);
      setSelected(set.key);
      return { ...exercise, sets: [...exercise.sets, set] };
    });
  }

  function removeItem(key: string, set?: SessionSet) {
    const active = current.current;
    const item = active?.exercises.find((exercise) => exercise.key === key);
    if (!active || !item) return;
    const completed = item.sets.filter(({ log }) => log.completed).length;
    confirmDelete(set ? '删除该组' : '删除训练动作',
      set ? `删除「${item.name}」的${set.log.set_type}第 ${set.log.set_index} 组及其记录？`
        : `删除「${item.name}」及其所有组次？其中 ${completed} 组已完成。`, () => {
        const latest = current.current;
        if (!latest) return;
        const next = removeWorkoutItem(latest, key, set?.key);
        if (next === latest) return;
        commit(next);
        setSelected((value) => value && findSet(next, value) ? value : null);
        setExerciseMenu(null);
      });
  }

  function adjustRest(seconds: number) {
    const active = current.current;
    const rest = active?.activeRest;
    if (!active || !rest) return;
    const now = Date.now();
    const deadline = rest.startedAt + rest.recommendedSec * 1000;
    const adjusted = seconds > 0
      ? Math.max(deadline, now) + seconds * 1000
      : Math.max(Math.min(now, deadline), deadline + seconds * 1000);
    if (adjusted === deadline) return;
    // A fresh identifier lets the timer replace the previously scheduled reminder.
    const startedAt = rest.startedAt + 1;
    commit({ ...active, activeRest: {
      ...rest, startedAt, recommendedSec: Math.max(0, Math.round((adjusted - startedAt) / 1000)),
      originalRest: rest.originalRest ?? { startedAt: rest.startedAt, recommendedSec: rest.recommendedSec },
    } });
  }

  function skipRest() {
    const active = current.current;
    if (!active?.activeRest) return;
    const next = nextSet(active);
    if (next) startNext(next.key);
    else commit({ ...active, activeRest: null });
  }

  function discardWorkout() {
    const active = current.current;
    if (!active || active.ended_at || finishLock.current) return;
    confirmDelete('放弃并删除本次训练', `「${active.title}」的所有组次记录将永久删除。`,
      () => void (async () => {
        if (finishLock.current) return;
        finishLock.current = true;
        setFinishing(true);
        try {
          await deleteWorkoutSession(active.session_id);
          const rest = current.current?.activeRest;
          if (rest) await cancelRestNotification(active.session_id, rest).catch(() => {});
          current.current = null;
          goBack();
        } catch (reason) {
          setError(errorMessage(reason));
        } finally {
          finishLock.current = false;
          setFinishing(false);
        }
      })());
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
      load_basis: choice.load_basis, load_type: choice.load_type ?? definition?.default_load_type,
      recommended_rest_sec: choice.recommended_rest_sec ?? original.recommended_rest_sec,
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
      load_type: definition.default_load_type,
      recommended_rest_sec: definition.default_rest_sec,
      target_sets: Math.min(20, Math.max(1, item.original.working_sets.length)),
    }, definition);
  }

  function addExercise(definition: {
    id: string; name: string; default_load_basis: LoadBasis; default_rest_sec: number;
    default_load_type?: LoadType; default_grip?: SessionExercise['grip']; cues?: string[];
  }) {
    const active = current.current;
    if (!active || !definition.name.trim()) return;
    const exercise = createSessionExercise({
      order: active.exercises.length + 1, exercise_id: definition.id, name: definition.name.trim(),
      grip: definition.default_grip ?? '不适用', mode: '常规', load_basis: definition.default_load_basis,
      load_type: definition.default_load_type,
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

  async function finish(exportLog: boolean, uploadCloud = false) {
    let active = current.current;
    if (!active || finishLock.current) return;
    finishLock.current = true;
    setFinishing(true);
    setError('');
    try {
      if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
      draftSaveTimer.current = null;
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
      if (uploadCloud) {
        const result = await uploadWorkoutLog(active.session_id);
        if (result.status === 'conflict') throw new Error('云端已有不同内容，请到历史页确认覆盖');
      }
      if (exportLog) await shareWorkoutLog(active.session_id);
      goBack();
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
          <Action onPress={goBack}>返回</Action>
        </> : <ActivityIndicator color={colors.accent} />}
      </View>
    );
  }

  const catalog = new Map(getAllExercises(customExercises).map((definition) => [definition.id, definition]));
  const menuItem = session.exercises.find(({ key }) => key === exerciseMenu);
  const menuDefinition = menuItem && catalog.get(menuItem.exercise_id);
  const menuHasMedia = hasExerciseMedia(menuDefinition);
  const exerciseSummary = session.exercises.length > 0 && (
    <Text style={ui.muted}>动作顺序：{session.exercises.map(({ name }) => name).join(' → ')}</Text>
  );

  function renderSet(exerciseKey: string, set: SessionSet) {
    return (
      <SetRow key={set.key} set={set} expanded={selected === set.key}
        rowRef={(view) => { if (view) rows.current.set(set.key, view); else rows.current.delete(set.key); }}
        select={() => setSelected(selected === set.key ? null : set.key)}
        patch={(data) => patch(set.key, data)} start={() => startOrComplete(set.key, false)}
        complete={() => startOrComplete(set.key, true)} editRest={() => openRest(set)} remove={() => removeItem(exerciseKey, set)} />
    );
  }

  return (
    <SafeAreaView style={ui.screen}>
      <WorkoutHeader session={session} finishing={finishing} onFinish={() => { setError(''); setSheet('finish'); }} />
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled">
        <View ref={content} collapsable={false} style={ui.content}>
          {session.ended_at ? (
            <>
              <Text style={ui.muted}>训练已保存，可重新分享 JSON。</Text>
              {exerciseSummary}
            </>
          ) : (
            <>
              {session.exercises.map((exercise, index) => {
                const warmups = exercise.sets.filter(({ log }) => log.set_type === '热身');
                const working = exercise.sets.filter(({ log }) => log.set_type === '工作组');
                const total = exercise.sets.length;
                const done = exercise.sets.filter(({ log }) => log.completed).length;
                const definition = catalog.get(exercise.exercise_id);
                const setRow = (set: SessionSet) => renderSet(exercise.key, set);
                return (
                  <View key={exercise.key} style={[ui.card, styles.workoutCard]} onLayout={({ nativeEvent }) => {
                    if (movedExercise.current !== exercise.key) return;
                    movedExercise.current = null;
                    scroll.current?.scrollTo({ y: Math.max(0, nativeEvent.layout.y - 10), animated: true });
                  }}>
                    <View style={ui.row}>
                      <Badge tone="accent">{String(index + 1).padStart(2, '0')}</Badge>
                      <Text style={[ui.heading, ui.fill]}>{exercise.name}</Text>
                      <Action icon="dots-vertical" label={`${exercise.name}选项`} onPress={() => setExerciseMenu(exercise.key)} />
                    </View>
                    <ExerciseOrderControls name={exercise.name} position={index} count={session.exercises.length}
                      disabled={finishing} onMove={(direction) => move(exercise.key, direction)} />
                    <View style={ui.wrap}>
                      {definition && <Badge>{definition.muscle_group}</Badge>}
                      <Badge tone={exercise.load_type === 'bodyweight' ? 'info' : exercise.load_type === 'bodyweight_plus' ? 'warning' : 'neutral'}>
                        {exercise.load_type === 'bodyweight' ? '自重' : exercise.load_type === 'bodyweight_plus' ? '自重+' : exercise.load_basis}
                      </Badge>
                      {exercise.grip !== '不适用' && <Badge>{exercise.grip}</Badge>}
                      {exercise.original.optional && <Badge>选做</Badge>}
                      <Badge tone="info" icon="timer-outline">{exercise.recommendedRestSec}s</Badge>
                      <Badge tone="accent">{done}/{total} 组</Badge>
                    </View>
                    {total > 0 && <View style={styles.columnLabels}>
                      <Text style={[ui.label, styles.columnIndex]}>组</Text>
                      <Text style={[ui.label, styles.columnField]}>{exercise.load_type === 'bodyweight' || exercise.load_type === 'bodyweight_plus' ? '负重 / 模式' : '重量 kg'}</Text>
                      <Text style={[ui.label, styles.columnField]}>次数</Text>
                      <View style={styles.columnActions} />
                    </View>}
                    {warmups.map(setRow)}
                    {exercise.mode === '倒金字塔'
                      ? groupPyramidSets(working).map((pair, index) => (
                        <View key={pair[0].key} style={styles.pair}>
                          <Text style={ui.muted}>第 {index + 1} 对</Text>
                          {pair.map(setRow)}
                        </View>
                      ))
                      : working.map(setRow)}
                    <View style={ui.wrap}>
                      <Action icon="plus" onPress={() => addSet(exercise.key, '工作组')}>加一组</Action>
                      <Action icon="plus" onPress={() => addSet(exercise.key, '热身')}>热身组</Action>
                    </View>
                  </View>
                );
              })}
              <Action icon="plus" style={styles.addExercise} onPress={() => { setError(''); setPicker({}); }}>添加动作</Action>
              <View style={ui.wrap}>
                <Action onPress={() => { setError(''); setSheet('exercise'); }}>手动录入动作</Action>
                <Action danger icon="trash-can-outline" disabled={finishing} onPress={discardWorkout}>放弃并删除本次训练</Action>
              </View>
              {!!customExerciseError && <Text accessibilityLiveRegion="polite" style={ui.warning}>{customExerciseError}</Text>}
            </>
          )}
          {!sheet && !!error && <Text style={ui.warning} accessibilityLiveRegion="polite">{error}</Text>}
          {failedSave && <Action onPress={() => { setError(''); if (current.current) commit(current.current); }}>重试保存</Action>}
        </View>
      </ScrollView>

      <RestDock session={session} onStart={startNext} onAdjust={adjustRest} onSkip={skipRest} />
      <ExercisePickerModal visible={picker !== null} title={picker?.replacementKey ? '替换动作' : '添加动作'}
        onClose={() => setPicker(null)} onSelect={selectExercise} />

      {illustration && (
        <SheetView title={hasExerciseMedia(illustration) ? '动作示范与要领' : '动作要领'} close={() => setIllustration(null)}>
          <ExerciseDetails exercise={illustration} />
        </SheetView>
      )}

      {menuItem && (
        <SheetView title={menuItem.name} close={() => setExerciseMenu(null)}>
          {menuItem.cues && <Text style={ui.muted}>{menuItem.cues}</Text>}
          {menuDefinition && <Action icon={menuHasMedia ? 'play-circle-outline' : 'information-outline'} onPress={() => {
            setExerciseMenu(null);
            setIllustration(menuDefinition);
          }}>{menuHasMedia ? '查看示范与要领' : '查看动作要领'}</Action>}
          <Action icon="swap-horizontal" onPress={() => {
            setExerciseMenu(null);
            setPicker({ replacementKey: menuItem.key });
          }}>从动作库替换</Action>
          {menuItem.exercise_id !== menuItem.original.exercise_id && (
            <Action onPress={() => { switchAlternative(menuItem.key, null); setExerciseMenu(null); }}>恢复原动作</Action>
          )}
          {menuItem.original.alternatives?.filter((choice) => choice.exercise_id !== menuItem.exercise_id).map((choice) => (
            <Action key={choice.exercise_id} onPress={() => { switchAlternative(menuItem.key, choice); setExerciseMenu(null); }}>
              换 {choice.name}
            </Action>
          ))}
          {menuItem.grip !== '不适用' && <View style={ui.wrap}>
            {(['正常握', '窄握'] as const).map((grip) => <Action key={grip} selected={menuItem.grip === grip}
              onPress={() => updateExercise(menuItem.key, (item) => ({ ...item, grip }))}>{grip}</Action>)}
          </View>}
          <View style={ui.wrap}>
            {LIFT_MODES.map((mode) => <Action key={mode} selected={menuItem.mode === mode}
              onPress={() => updateExercise(menuItem.key, (item) => ({ ...item, mode }))}>{mode}</Action>)}
          </View>
          <Action danger icon="trash-can-outline" onPress={() => removeItem(menuItem.key)}>删除此动作</Action>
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
              default_load_basis: basis, default_load_type: basis === '自重' ? 'bodyweight' : basis === '外加负重' ? 'bodyweight_plus' : 'weighted', default_rest_sec: 90,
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
          {exerciseSummary}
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
          {!session.ended_at && <Action icon="cloud-upload-outline" disabled={finishing} onPress={() => void finish(false, true)}>保存并上传云端</Action>}
          {session.ended_at && <Action icon="cloud-upload-outline" disabled={finishing} onPress={() => void finish(false, true)}>上传云端</Action>}
          <Action disabled={finishing} onPress={() => void finish(false)}>{session.ended_at ? '完成' : '仅保存'}</Action>
        </SheetView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  workoutCard: { gap: 8, paddingHorizontal: 12 },
  set: { borderWidth: 1, borderColor: colors.border, borderRadius: 13, padding: 6, gap: 2, backgroundColor: colors.bg },
  expanded: { borderColor: colors.accentBorder },
  completedSet: { backgroundColor: '#10201A' },
  setLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  setIndex: { width: 35, alignItems: 'center', justifyContent: 'center' },
  setAction: { paddingHorizontal: 6 },
  doneIcon: { minWidth: 44, alignItems: 'center' },
  warmup: { color: colors.warning, fontSize: 12, fontWeight: '700' },
  details: { gap: 9, padding: 4 },
  number: { flex: 1, minWidth: 44, textAlign: 'center', paddingHorizontal: 2 },
  columnLabels: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7 },
  columnIndex: { width: 35, textAlign: 'center' },
  columnField: { flex: 1, textAlign: 'center' },
  columnActions: { width: 93 },
  invalid: { borderColor: colors.warning },
  pair: { gap: 5 },
  dock: { gap: 8, padding: 12, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  timer: { color: colors.accent, fontSize: 33, fontWeight: '800', fontVariant: ['tabular-nums'], minWidth: 104 },
  timerDone: { color: colors.warning },
  addExercise: { borderStyle: 'dashed', borderColor: colors.accentBorder, backgroundColor: colors.accentWash, minHeight: 58 },
  backdrop: ui.backdrop,
  sheet: ui.sheet,
});

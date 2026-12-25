import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ExercisePickerModal } from './ExercisePickerModal';
import { DEFAULT_PLAN } from '../data/defaultPlan';
import { createPlan, savePlan } from '../db/database';
import { parseTargetReps, parseWorkoutPlan, planName } from '../services/planImport';
import { Action, Badge, colors, confirmDelete, errorMessage, ui } from '../theme/theme';
import type { ExerciseDefinition } from '../types/exercise';
import { DAY_TYPES, GRIP_TYPES, type DayType, type GripType, type LoadType, type PlanDay, type PlanExercise, type PlanSetTemplate, type WorkoutPlanV1 } from '../types/workout';

type Field = 'work' | 'warmup' | 'reps' | 'weight' | 'rest' | 'loadType' | 'grip';
type DraftExercise = { key: string; exercise: PlanExercise; edits: Partial<Record<Field, string>> };
type DraftDay = Omit<PlanDay, 'exercises'> & { exercises: DraftExercise[] };
const types: Record<DayType, string> = { 推: '推日', 拉: '拉日', 腿: '腿日', 休: '休息日', 全身: '全身', 上肢: '上肢', 下肢: '下肢', 有氧: '有氧' };
let keyIndex = 0;
const keyFor = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(keyIndex++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const newDay = (day_type: DayType = '全身'): DraftDay => ({
  day_id: keyFor('day'), title: types[day_type], day_type, round: 1,
  bench_grip: null, pull_priority: null, exercises: [],
});

function draftDay(day: PlanDay): DraftDay {
  return {
    ...day,
    exercises: [...day.exercises].sort((a, b) => a.order - b.order)
      .map((exercise) => ({ key: keyFor('exercise'), exercise, edits: {} })),
  };
}

function commonValue(sets: PlanSetTemplate[], value: (item: PlanSetTemplate) => string): string {
  const first = sets[0] && value(sets[0]);
  return first !== undefined && sets.every((item) => value(item) === first) ? first : '';
}

function wholeNumber(value: string, label: string, min: number, max = Number.MAX_SAFE_INTEGER) {
  const number = Number(value);
  if (!/^\d+$/.test(value.trim()) || !Number.isSafeInteger(number) || number < min || number > max) {
    throw new Error(`${label}需要填写${max === Number.MAX_SAFE_INTEGER ? `至少为 ${min} 的` : ` ${min}–${max} 的`}整数`);
  }
  return number;
}

function serializeExercise({ exercise, edits }: DraftExercise, index: number): PlanExercise {
  const work = edits.work === undefined ? exercise.working_sets.length : wholeNumber(edits.work, '工作组数', 0, 99);
  const warmup = edits.warmup === undefined ? exercise.warmup_sets.length : wholeNumber(edits.warmup, '热身组数', 0, 99);
  const reps = edits.reps === undefined ? null : parseTargetReps(edits.reps);
  const inputWeight = edits.weight?.trim().replace(',', '.');
  const weight = inputWeight ? Number(inputWeight) : null;
  if (inputWeight && (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(inputWeight) || !Number.isFinite(weight))) {
    throw new Error('目标重量请输入非负数字');
  }
  const rest = edits.rest === undefined ? exercise.recommended_rest_sec : wholeNumber(edits.rest, '推荐休息', 0, 3600);
  const loadType = (edits.loadType ?? exercise.load_type ?? 'weighted') as LoadType;
  const grip = (edits.grip ?? exercise.grip) as GripType;
  const loadBasis: PlanExercise['load_basis'] = loadType === 'bodyweight' ? '\u81ea\u91cd' : loadType === 'bodyweight_plus' ? '\u5916\u52a0\u8d1f\u91cd' : exercise.load_basis;

  function sets(base: PlanSetTemplate[], count: number, applyTargets: boolean) {
    const maxIndex = base.reduce((maximum, set) => Math.max(maximum, set.set_index), 0);
    const last = base[base.length - 1];
    return Array.from({ length: count }, (_, position) => {
      const existing = base[position];
      const template = existing ?? {
        set_index: maxIndex + position - base.length + 1,
        target_reps: last?.target_reps ?? null,
        target_reps_range: last?.target_reps_range,
        target_weight_kg: last?.target_weight_kg ?? null,
      };
      return {
        ...template,
        ...(applyTargets && reps ? reps : {}),
        ...(applyTargets && edits.weight !== undefined ? { target_weight_kg: weight } : {}),
        ...(edits.rest !== undefined && template.recommended_rest_sec != null ? { recommended_rest_sec: rest } : {}),
      };
    });
  }

  return {
    ...exercise, order: index + 1, recommended_rest_sec: rest, load_type: loadType, load_basis: loadBasis, grip,
    ...(edits.rest !== undefined ? { recommended_rest_range_sec: null } : {}),
    warmup_sets: sets(exercise.warmup_sets, warmup, false),
    working_sets: sets(exercise.working_sets, work, true),
  };
}

function Input({ label, value, change, placeholder, keyboard, multiline }: {
  label: string; value: string; change: (value: string) => void; placeholder?: string;
  keyboard?: 'number-pad' | 'decimal-pad'; multiline?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={ui.label}>{label}</Text>
      <TextInput accessibilityLabel={label} value={value} onChangeText={change} keyboardType={keyboard}
        placeholder={placeholder} placeholderTextColor={colors.muted} multiline={multiline}
        style={[ui.input, multiline && styles.note]} />
    </View>
  );
}

function ExerciseFields({ item, onEdit }: { item: DraftExercise; onEdit: (field: Field, value: string) => void }) {
  const { exercise, edits } = item;
  const repsText = commonValue(exercise.working_sets, ({ target_reps, target_reps_range }) =>
    target_reps_range?.join('–') ?? target_reps?.toString() ?? '');
  const weightText = commonValue(exercise.working_sets, ({ target_weight_kg }) => target_weight_kg?.toString() ?? '');
  return (
    <>
      <View style={ui.row}>
        <Input label="工作组数" value={edits.work ?? String(exercise.working_sets.length)} keyboard="number-pad"
          change={(value) => onEdit('work', value)} />
        <Input label="热身组数" value={edits.warmup ?? String(exercise.warmup_sets.length)} keyboard="number-pad"
          change={(value) => onEdit('warmup', value)} />
      </View>
      <View style={ui.row}>
        <Input label="工作组次数" value={edits.reps ?? repsText} placeholder="例如 8–12"
          change={(value) => onEdit('reps', value)} />
        <Input label="目标重量 kg" value={edits.weight ?? weightText} keyboard="decimal-pad" placeholder="选填"
          change={(value) => onEdit('weight', value)} />
      </View>
      <Input label="推荐休息秒数" value={edits.rest ?? String(exercise.recommended_rest_sec)} keyboard="number-pad"
        change={(value) => onEdit('rest', value)} />
      <Text style={ui.label}>负重模式</Text>
      <View style={ui.wrap}>
        {([['weighted', '负重'], ['bodyweight', '自重'], ['bodyweight_plus', '自重+']] as const).map(([value, label]) => <Action pill key={value} selected={(edits.loadType ?? exercise.load_type ?? 'weighted') === value} onPress={() => onEdit('loadType', value)}>{label}</Action>)}
      </View>
      <Text style={ui.label}>握法 / 握距</Text>
      <View style={ui.wrap}>
        {GRIP_TYPES.map((grip) => <Action pill key={grip} selected={(edits.grip ?? exercise.grip) === grip} onPress={() => onEdit('grip', grip)}>{grip}</Action>)}
      </View>
      <View style={ui.wrap}>
        {[90, 120, 180].map((sec) => <Action pill key={sec} selected={Number(edits.rest ?? exercise.recommended_rest_sec) === sec}
          onPress={() => onEdit('rest', String(sec))}>{sec}s</Action>)}
      </View>
    </>
  );
}

export function PlanEditorModal({ existing, onClose, onSaved, isActive, persistPlan = true, singleDayTemplate = false }: {
  existing?: WorkoutPlanV1; isActive: boolean; onClose: () => void; onSaved: (plan?: WorkoutPlanV1) => Promise<void>;
  persistPlan?: boolean; singleDayTemplate?: boolean;
}) {
  const initialRound = String(existing?.round ?? existing?.days[0]?.round ?? 1);
  const [name, setName] = useState(existing ? planName(existing) : '');
  const [round, setRound] = useState(initialRound);
  const [note, setNote] = useState(existing?.cycle_note ?? '');
  const [activate, setActivate] = useState(!existing || isActive);
  const [days, setDays] = useState<DraftDay[]>(() => existing
    ? existing.days.map(draftDay)
    : [newDay()]);
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const planId = useRef(existing?.plan_id ?? keyFor('plan'));
  const persisted = useRef(Boolean(existing));

  function editDay(id: string, update: (day: DraftDay) => DraftDay) {
    setDays((current) => current.map((day) => day.day_id === id ? update(day) : day));
  }

  function move(dayId: string, index: number, direction: -1 | 1) {
    editDay(dayId, (day) => {
      const exercises = [...day.exercises];
      const target = index + direction;
      if (target < 0 || target >= exercises.length) return day;
      [exercises[index], exercises[target]] = [exercises[target], exercises[index]];
      return { ...day, exercises };
    });
  }

  function add(definition: ExerciseDefinition) {
    if (!addingTo) return;
    const key = keyFor('exercise');
    editDay(addingTo, (day) => ({
      ...day,
      exercises: [...day.exercises, { key, edits: {}, exercise: {
        order: day.exercises.length + 1, exercise_id: definition.id, name: definition.name,
        grip: definition.default_grip, mode: '常规', load_basis: definition.default_load_basis, load_type: definition.default_load_type,
        recommended_rest_sec: definition.default_rest_sec, cues: definition.cues.join('；'), warmup_sets: [],
        working_sets: Array.from({ length: 3 }, (_, index) => ({
          set_index: index + 1, target_reps: null, target_reps_range: [8, 12], target_weight_kg: null,
        })),
      } }],
    }));
    setExpanded(key);
  }

  function applyTemplate(quick: boolean) {
    const apply = () => setDays(quick ? DEFAULT_PLAN.days.map((day) => draftDay({
      ...day, day_id: keyFor('day'), title: types[day.day_type], coach_notes: undefined,
    })) : [newDay()]);
    if (days.some((day) => day.exercises.length) || days.length > 1 || days[0]?.title !== types[days[0]?.day_type ?? '全身']) {
      confirmDelete('替换训练日模板', '现有草稿中的训练日及其动作会被替换。', apply, '替换');
    } else apply();
  }

  async function submit() {
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setError('');
    try {
      if (!name.trim()) throw new Error('请填写计划名称');
      const roundNumber = wholeNumber(round, '轮次', 1);
      if (!days.length) throw new Error('请至少添加一个训练日');
      const plan: WorkoutPlanV1 = {
        ...existing, schema_version: 'workout-plan.v1', plan_id: planId.current,
        created_at: existing?.created_at ?? new Date().toISOString(),
        name: name.trim(), round: roundNumber, cycle_note: note.trim(),
        days: days.map((day, index) => {
          if (!day.title.trim()) throw new Error(`请填写第 ${index + 1} 个训练日的名称`);
          return {
            ...day, title: day.title.trim(), round: existing && round === initialRound &&
              existing.days.some(({ day_id }) => day_id === day.day_id) ? day.round : roundNumber,
            exercises: day.exercises.map((item, position) => {
              try { return serializeExercise(item, position); }
              catch (reason) { throw new Error(`${day.title} · ${item.exercise.name} · ${errorMessage(reason)}`); }
            }),
          };
        }),
      };
      const validated = parseWorkoutPlan(JSON.stringify(plan));
      if (persistPlan) await (persisted.current ? savePlan : createPlan)(validated, activate);
      persisted.current = true;
      await onSaved(validated);
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  const close = () => { if (!saveLock.current) onClose(); };
  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <SafeAreaView style={ui.screen}>
        <KeyboardAvoidingView style={ui.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={ui.toolbar}>
            <Action icon="close" label="关闭计划编辑器" disabled={saving} onPress={close} />
            <Text style={[ui.heading, ui.fill]}>{existing ? '编辑训练计划' : '新建训练计划'}</Text>
          </View>
          <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
            <View style={ui.card}>
              {singleDayTemplate ? <Input label="日计划名称" value={name} change={setName} placeholder="例如 推日·正常握" /> : <>
                <Text style={ui.subtitle}>计划信息</Text>
                <Input label="计划名称" value={name} change={setName} placeholder="例如 夏季力量训练" />
                <Input label="轮次" value={round} change={setRound} keyboard="number-pad" />
                <Input label="备注（选填）" value={note} change={setNote} multiline />
              </>}
            </View>
            {!existing && !singleDayTemplate && <View style={ui.card}>
              <Text style={ui.subtitle}>训练日模板</Text>
              <View style={ui.wrap}>
                <Action icon="file-outline" onPress={() => applyTemplate(false)}>空白</Action>
                <Action icon="view-grid-outline" onPress={() => applyTemplate(true)}>推 / 拉 / 腿 / 休</Action>
              </View>
            </View>}
            <Text style={ui.heading}>训练日</Text>
            {days.map((day, index) => (
              <View key={day.day_id} style={ui.card}>
                <View style={ui.row}>
                  <Badge tone="accent">第 {index + 1} 天</Badge>
                  <View style={ui.fill} />
                  {!singleDayTemplate && <Action danger icon="trash-can-outline" label={`删除训练日 ${day.title}`} onPress={() => confirmDelete(
                    '删除训练日', `移除「${day.title}」及其所有动作？保存计划后生效。`,
                    () => setDays((items) => items.filter(({ day_id }) => day_id !== day.day_id)),
                  )} />}
                </View>
                <Input label="训练日名称" value={day.title} change={(title) => editDay(day.day_id, (item) => ({ ...item, title }))} />
                <View style={ui.wrap}>
                  {DAY_TYPES.map((type) => <Action key={type} pill selected={day.day_type === type}
                    onPress={() => editDay(day.day_id, (item) => ({
                      ...item, day_type: type, title: item.title === types[item.day_type] ? types[type] : item.title,
                    }))}>{type}</Action>)}
                </View>
                {day.exercises.map((item, position) => (
                  <View key={item.key} style={styles.exercise}>
                    <View style={ui.row}>
                      <Badge>{position + 1}</Badge>
                      <Text style={[ui.subtitle, ui.fill]}>{item.exercise.name}</Text>
                      <Action icon={expanded === item.key ? 'chevron-up' : 'chevron-down'} label={`配置 ${item.exercise.name}`}
                        onPress={() => setExpanded(expanded === item.key ? null : item.key)} />
                    </View>
                    <Text style={ui.muted}>{item.edits.work ?? item.exercise.working_sets.length} 个工作组 · {item.edits.rest ?? item.exercise.recommended_rest_sec} 秒休息</Text>
                    {expanded === item.key && (
                      <>
                        <ExerciseFields item={item} onEdit={(field, value) => editDay(day.day_id, (draft) => ({
                          ...draft, exercises: draft.exercises.map((row) => row.key === item.key
                            ? { ...row, edits: { ...row.edits, [field]: value } } : row),
                        }))} />
                        <View style={ui.wrap}>
                          <Action icon="arrow-up" label="上移动作" disabled={position === 0} onPress={() => move(day.day_id, position, -1)} />
                          <Action icon="arrow-down" label="下移动作" disabled={position === day.exercises.length - 1} onPress={() => move(day.day_id, position, 1)} />
                          <Action danger icon="trash-can-outline" onPress={() => confirmDelete(
                            '删除计划动作', `从「${day.title}」移除「${item.exercise.name}」？保存计划后生效。`,
                            () => editDay(day.day_id, (draft) => ({ ...draft, exercises: draft.exercises.filter((row) => row.key !== item.key) })),
                          )}>删除</Action>
                        </View>
                      </>
                    )}
                  </View>
                ))}
                <Action icon="plus" onPress={() => setAddingTo(day.day_id)}>从动作库添加动作</Action>
              </View>
            ))}
            {!singleDayTemplate && <Action icon="plus" onPress={() => setDays((current) => [...current, newDay()])}>新增训练日</Action>}
          </ScrollView>
          <View style={styles.footer}>
            {!!error && <Text style={ui.warning} accessibilityLiveRegion="polite">{error}</Text>}
            {!singleDayTemplate && <View style={ui.row}>
              <Text style={[ui.text, ui.fill]}>{isActive ? '当前计划' : '保存后设为当前计划'}</Text>
              <Switch accessibilityLabel="保存后设为当前计划" value={activate} onValueChange={setActivate}
                disabled={saving || isActive} trackColor={{ true: colors.accent, false: colors.highlight }} />
            </View>}
            <Action primary icon="check" disabled={saving} onPress={() => void submit()}>{saving ? '正在保存…' : '保存计划'}</Action>
          </View>
          <ExercisePickerModal visible={addingTo !== null} onClose={() => setAddingTo(null)} onSelect={add} />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  field: { flex: 1, gap: 5 },
  exercise: { backgroundColor: colors.bg, padding: 10, borderRadius: 14, borderColor: colors.border, borderWidth: 1, gap: 8 },
  note: { minHeight: 74, textAlignVertical: 'top' },
  footer: { paddingHorizontal: 18, paddingVertical: 10, gap: 7, backgroundColor: colors.panel, borderTopWidth: 1, borderColor: colors.border },
});

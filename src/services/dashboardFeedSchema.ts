import type { DailyDashboardEntry, DashboardFeed } from '../types/dashboardFeed';
import { isDashboardDate } from './dashboardDates';
import { parseWorkoutPlan } from './planImport';

type Check = (value: unknown, path: string) => void;

function invalid(path: string, expected: string): never {
  throw new Error(`面板数据格式有误：${path} 需要 ${expected}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(path, '对象');
  return value as Record<string, unknown>;
}

const shape = (fields: Record<string, Check>): Check => (value, path) => {
  const data = record(value, path);
  for (const [key, check] of Object.entries(fields)) check(data[key], `${path}.${key}`);
};
const optional = (check: Check): Check => (value, path) => { if (value !== undefined) check(value, path); };
const nullable = (check: Check): Check => optional((value, path) => { if (value !== null) check(value, path); });
const list = (check: Check): Check => (value, path) => {
  if (!Array.isArray(value)) invalid(path, '数组');
  value.forEach((row, index) => check(row, `${path}[${index}]`));
};
const string: Check = (value, path) => { if (typeof value !== 'string') invalid(path, '字符串'); };
const nonempty: Check = (value, path) => { if (typeof value !== 'string' || !value.trim()) invalid(path, '非空字符串'); };
const number: Check = (value, path) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) invalid(path, '非负数字');
};
const signedNumber: Check = (value, path) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid(path, '数字');
};
const numberOrNull: Check = (value, path) => { if (value !== null) number(value, path); };
const signedNumberOrNull: Check = (value, path) => { if (value !== null) signedNumber(value, path); };
const integer: Check = (value, path) => {
  number(value, path);
  if (!Number.isSafeInteger(value)) invalid(path, '整数');
};
const boolean: Check = (value, path) => { if (typeof value !== 'boolean') invalid(path, '布尔值'); };
const timestamp: Check = (value, path) => {
  if (typeof value !== 'string' || !isDashboardDate(value.slice(0, 10))
    || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value))) invalid(path, '带时区的 ISO 时间');
};
const dashboardDate: Check = (value, path) => {
  if (typeof value !== 'string' || !isDashboardDate(value)) invalid(path, 'YYYY-MM-DD 日期');
};
const pair = (check: Check): Check => (value, path) => {
  if (!Array.isArray(value) || value.length !== 2) invalid(path, '两个元素的数组');
  check(value[0], `${path}[0]`); check(value[1], `${path}[1]`);
  if (typeof value[0] === 'number' && typeof value[1] === 'number' && value[0] > value[1]) invalid(path, '升序范围');
};
const oneOf = (values: readonly string[]): Check => (value, path) => {
  if (typeof value !== 'string' || !values.includes(value)) invalid(path, values.join(' / '));
};

const workoutPlan: Check = (value, path) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(path, 'workout-plan.v1 完整对象');
  try {
    parseWorkoutPlan(JSON.stringify(sanitizeSyncedPlan(value)));
  } catch (error) {
    const detail = error instanceof Error && error.message ? `（${error.message}）` : '';
    invalid(path, `workout-plan.v1 有效训练计划${detail}`);
  }
};

const planKeys = new Set(['schema_version', 'plan_id', 'created_at', 'created_by', 'name', 'round', 'cycle_note', 'days']);
const dayKeys = new Set(['day_id', 'round', 'day_type', 'title', 'bench_grip', 'pull_priority', 'coach_notes', 'exercises']);
const exerciseKeys = new Set(['order', 'exercise_id', 'name', 'optional', 'grip', 'mode', 'load_basis', 'load_type', 'cues', 'last_summary', 'recommended_rest_sec', 'recommended_rest_range_sec', 'alternatives', 'warmup_sets', 'working_sets']);
const setKeys = new Set(['set_index', 'target_weight_kg', 'target_reps', 'target_reps_range', 'target_rir', 'recommended_rest_sec', 'note']);
const alternativeKeys = new Set(['exercise_id', 'name', 'load_basis', 'load_type', 'target_sets', 'target_reps_range', 'recommended_rest_sec', 'reason']);

function copyKnown(value: unknown, keys: Set<string>): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value as Record<string, unknown>;
  return Object.fromEntries(Object.entries(value).filter(([key]) => keys.has(key)));
}

function sanitizeSyncedPlan(value: unknown) {
  const plan = copyKnown(value, planKeys);
  if (Array.isArray(plan.days)) {
    plan.days = plan.days.map((rawDay) => {
      const day = copyKnown(rawDay, dayKeys);
      if (Array.isArray(day.exercises)) {
        day.exercises = day.exercises.map((rawExercise) => {
          const exercise = copyKnown(rawExercise, exerciseKeys);
          for (const key of ['warmup_sets', 'working_sets']) {
            const sets = exercise[key];
            if (Array.isArray(sets)) exercise[key] = sets.map((set: unknown) => copyKnown(set, setKeys));
          }
          if (Array.isArray(exercise.alternatives)) {
            exercise.alternatives = exercise.alternatives.map((alternative) => copyKnown(alternative, alternativeKeys));
          }
          return exercise;
        });
      }
      return day;
    });
  }
  return plan;
}

const macros = { kcal: number, protein_g: number, carbs_g: number, fat_g: number };
const nullableMacros = { kcal: numberOrNull, protein_g: numberOrNull, carbs_g: numberOrNull, fat_g: numberOrNull };
const recipe = {
  ...macros, cook_tag: nullable(string), kcal_text: nullable(string), method: string,
  items: list(shape({ name: nonempty, qty: nonempty, state: nullable(string) })),
};
const actualLoadType = oneOf(['weighted', 'bodyweight', 'bodyweight_plus']);
const actualSet = shape({
  set_index: integer, is_warmup: boolean, load_type: actualLoadType,
  weight_kg: numberOrNull, extra_load_kg: numberOrNull, reps: numberOrNull, rir: numberOrNull,
  stability: nullable(boolean), note: nullable(string),
});
const actualTraining = shape({
  has_workout: boolean, session_id: nullable(nonempty), session_label: nullable(string), duration_min: numberOrNull,
  total_volume_kg: numberOrNull, working_sets_count: numberOrNull, warmup_sets_count: numberOrNull,
  avg_rir: numberOrNull, last_set_rir: numberOrNull,
  exercises: list(shape({ exercise_id: nullable(nonempty), name: nonempty, grip: nullable(string), load_basis: nullable(string), load_type: actualLoadType, working_sets: integer, warmup_sets: integer,
    total_reps: numberOrNull, volume_kg: numberOrNull, note: nullable(string), sets: list(actualSet) })),
  cardio: list(shape({
    activity: nullable(string), duration_min: nullable(number), intensity: nullable(string),
    device_active_kcal: nullable(number), active_kcal: nullable(number), kcal_source: nullable(string),
    is_estimated: nullable(boolean), met: nullable(number), weight_kg: nullable(number), note: nullable(string),
  })),
});
const actualNutrition = shape({
  has_logs: boolean, diet_complete: boolean, totals: nullable(shape(nullableMacros)),
  meals: list(shape({ meal_type: nonempty, totals: shape(macros), items: list(shape({
    food_code: nullable(string), name: nonempty, quantity_g: numberOrNull, kcal: numberOrNull,
    protein_g: numberOrNull, carbs_g: numberOrNull, fat_g: numberOrNull,
    confidence: nullable(string), note: nullable(string),
  })) })),
});
const activity = { steps: nullable(integer), steps_source: nullable(nonempty), steps_updated_at: nullable(timestamp) };
const energyBalance = shape({
  ...activity,
  intake_kcal: numberOrNull, diet_complete: boolean, baseline_tdee_kcal: numberOrNull,
  strength_kcal: numberOrNull, cardio_kcal: numberOrNull, stairs_up_count: numberOrNull,
  stairs_down_count: numberOrNull, stairs_kcal: numberOrNull, estimated_tdee_kcal: numberOrNull,
  estimated_tdee_range_kcal: nullable(pair(number)), estimated_deficit_kcal: signedNumberOrNull,
  status: oneOf(['deficit', 'maintenance', 'surplus', 'incomplete']), morning_weight_kg: numberOrNull,
  is_estimated: boolean, note: nullable(string),
});
const day = shape({
  training: nullable(shape({
    round: nullable(integer), day_id: nullable(nonempty), template_day_id: nullable(nonempty), day_type: nonempty, title: nonempty,
    subtitle: nullable(string), status: nullable(oneOf(['planned', 'completed', 'rest'])), summary_text: nullable(string),
    exercises: list(shape({ exercise_id: nullable(nonempty), name: nonempty, sets_summary: nonempty,
      rest_sec: nullable(integer), note: nullable(string) })),
  })),
  nutrition: nullable(shape({
    template_name: nonempty, strategy_note: nullable(string), target_kcal: number,
    target_kcal_text: nullable(string), oil_g: nullable(number), planned_totals: shape(macros),
    logged_totals: nullable(shape({ kcal: numberOrNull, protein_g: numberOrNull, carbs_g: numberOrNull,
      fat_g: numberOrNull, is_complete: optional(boolean), note: nullable(string) })),
    meals: list(shape({ ...recipe, meal: nonempty, alt_swap: nullable(shape({ ...recipe, label: nonempty })) })),
  })),
  energy_balance: nullable(energyBalance), actual_activity: nullable(shape(activity)),
  actual_training: nullable(actualTraining), actual_nutrition: nullable(actualNutrition),
});

export const MAX_FEED_SIZE = 5 * 1024 * 1024;

export function readFeedJson(text: string): unknown {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error('无法解析面板 JSON，请检查文件格式'); }
}

export function parseDashboardFeed(text: string): DashboardFeed {
  if (text.length > MAX_FEED_SIZE) throw new Error('面板文件超过 5 MB');
  return validateDashboardFeed(readFeedJson(text));
}

function normalizeCardio(entry: DailyDashboardEntry): DailyDashboardEntry {
  const training = entry.actual_training;
  if (!training?.cardio.length) return entry;
  const cardio = training.cardio.map((item) => ({
    ...item, device_active_kcal: item.device_active_kcal ?? item.active_kcal ?? null,
  }));
  return { ...entry, actual_training: { ...training, cardio } };
}

export function validateDashboardFeed(value: unknown): DashboardFeed {
  const feed = record(value, 'feed');
  if (feed.schema_version !== 'dashboard-feed.v1') throw new Error('面板版本不受支持，需要 dashboard-feed.v1');
  const revision = feed.feed_revision === undefined ? 1 : feed.feed_revision;
  if (revision !== 1 && revision !== 2 && revision !== 3) throw new Error('面板 feed_revision 暂不受支持');
  shape({
    feed_id: nonempty, generated_at: timestamp, timezone: optional(nonempty), coach_note: nullable(string),
    synced_plan: nullable(workoutPlan), synced_plan_version: nullable(string),
    period_summary: nullable(shape({ label: nonempty, target_kcal: number, estimated_deficit_text: optional(string),
      avg_kcal: number, avg_protein_g: number, avg_carbs_g: number, avg_fat_g: number,
      inventory_clear_items: optional(list(shape({ name: nonempty, qty: nonempty }))),
      inventory_remain_items: optional(list(shape({ name: nonempty, note: string }))), })),
  })(feed, 'feed');
  const days = record(feed.days, 'days');
  const normalizedDays: DashboardFeed['days'] = {};
  for (const [key, entry] of Object.entries(days)) {
    if (!isDashboardDate(key)) invalid('days', 'YYYY-MM-DD 日期键');
    const path = `days.${key}`;
    if (record(entry, path).date !== key) invalid(`${path}.date`, '与键一致的日期');
    day(entry, path);
    const validated = entry as DailyDashboardEntry;
    const energy = validated.energy_balance;
    if (energy?.diet_complete === false && energy.estimated_deficit_kcal !== null) {
      invalid(`${path}.energy_balance.estimated_deficit_kcal`, 'diet_complete=false 时必须为 null');
    }
    normalizedDays[key] = normalizeCardio(validated);
  }
  if (revision === 2 || revision === 3) {
    shape({
      feed_revision: (value, path) => { if (value !== revision) invalid(path, String(revision)); },
      energy_profile: shape({ bmr_kcal: number, sedentary_baseline_kcal: number,
        sedentary_range_kcal: pair(number), strength_session_default_kcal: number, stairs_floor_level: number,
        stairs_up_kcal: number, stairs_down_kcal: number, stairs_roundtrip_kcal: number,
        commute_note: nullable(string), is_estimated: boolean }),
      training_progress: shape({
        bench_8x8_normal: list(shape({ date: dashboardDate, avg_weight_kg: numberOrNull, working_sets: numberOrNull,
          total_reps: numberOrNull, target_reps: numberOrNull, last_set_rir: numberOrNull, passed: nullable(boolean) })),
        bench_8x8_narrow: list(shape({ date: dashboardDate, avg_weight_kg: numberOrNull, working_sets: numberOrNull,
          total_reps: numberOrNull, target_reps: numberOrNull, last_set_rir: numberOrNull, passed: nullable(boolean) })),
        recent_days_completed: numberOrNull, recent_days_planned: numberOrNull,
      }),
      period_energy_summary: shape({ window_days: integer, complete_diet_days: integer,
        total_intake_kcal: numberOrNull, total_estimated_tdee_kcal: numberOrNull,
        total_estimated_deficit_kcal: signedNumberOrNull, avg_daily_deficit_kcal: signedNumberOrNull,
        theoretical_fat_loss_kg: signedNumberOrNull,
        morning_weight_series: list(shape({ date: dashboardDate, weight_kg: numberOrNull })),
        is_estimated: boolean, note: nullable(string) }),
    })(feed, 'feed');
  }
  if (revision === 3) {
    shape({
      history_series: shape({
        weight: list(shape({ date: dashboardDate, weight_kg: numberOrNull })),
        energy: list(shape({ date: dashboardDate, intake_kcal: numberOrNull,
          estimated_tdee_kcal: numberOrNull, estimated_deficit_kcal: signedNumberOrNull, diet_complete: boolean })),
      }),
      exercise_trends: list(shape({
        exercise_id: nonempty, name: nonempty, grip: nullable(string), load_type: actualLoadType,
        points: list(shape({ date: dashboardDate, session_id: nullable(nonempty),
          representative_weight_kg: numberOrNull, average_working_weight_kg: numberOrNull,
          extra_load_kg: numberOrNull, total_reps: numberOrNull, working_sets: numberOrNull,
          volume_kg: numberOrNull, max_reps: numberOrNull, source: nonempty })),
      })),
    })(feed, 'feed');
    const history = feed.history_series as { energy: Array<{ diet_complete: boolean; estimated_deficit_kcal: number | null }> };
    history.energy.forEach((point, index) => {
      if (!point.diet_complete && point.estimated_deficit_kcal !== null) {
        invalid(`feed.history_series.energy[${index}].estimated_deficit_kcal`, 'diet_complete=false 时必须为 null');
      }
    });
  }
  return { ...value as DashboardFeed, days: normalizedDays };
}

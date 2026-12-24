import {
  DAY_TYPES, GRIP_TYPES, LIFT_MODES, LOAD_BASES, type PlanSetTemplate, type WorkoutPlanV1,
} from '../types/workout';
import { DEFAULT_PLAN } from '../data/defaultPlan';

export function planName(plan: WorkoutPlanV1) {
  return plan.name ?? (plan.plan_id === DEFAULT_PLAN.plan_id ? '推拉腿 · Round 1' : plan.days[0]?.title ?? plan.plan_id);
}

export function parseTargetReps(input: string): Pick<PlanSetTemplate, 'target_reps' | 'target_reps_range'> {
  const match = /^(\d+)(?:\s*[-–—~～]\s*(\d+))?$/.exec(input.trim());
  if (!input.trim()) return { target_reps: null, target_reps_range: null };
  const min = Number(match?.[1]);
  const max = Number(match?.[2] ?? match?.[1]);
  if (!match || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 1 || max < min) {
    throw new Error('目标次数请输入正整数或有效范围，例如 8 或 8–12');
  }
  return match[2] ? { target_reps: null, target_reps_range: [min, max] }
    : { target_reps: min, target_reps_range: null };
}

type Check = (value: unknown, path: string) => void;

export class PlanValidationError extends Error {
  constructor(path: string, reason: string) {
    super(`${path}：${reason}`);
    this.name = 'PlanValidationError';
  }
}

function fail(path: string, reason: string): never {
  throw new PlanValidationError(path, reason);
}

const text: Check = (value, path) => {
  if (typeof value !== 'string') fail(path, '必须是字符串');
};

const nonBlank: Check = (value, path) => {
  if (typeof value !== 'string' || !value.trim()) fail(path, '必须填写非空文字');
};

const flag: Check = (value, path) => {
  if (typeof value !== 'boolean') fail(path, '必须是布尔值');
};

const weight: Check = (value, path) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) fail(path, '必须是非负数字');
};

const integer = (min: number): Check => (value, path) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
    fail(path, `必须是大于或等于 ${min} 的整数`);
  }
};

const positive = integer(1);
const nonnegative = integer(0);
const nullable = (check: Check): Check => (value, path) => {
  if (value !== null) check(value, path);
};
const oneOf = (choices: readonly string[]): Check => (value, path) => {
  if (typeof value !== 'string' || !choices.includes(value)) fail(path, `必须是 ${choices.join(' / ')}`);
};

function arrayOf(check: Check, uniqueKey?: string, nonempty = false): Check {
  return (value, path) => {
    if (!Array.isArray(value) || (nonempty && !value.length)) {
      fail(path, nonempty ? '必须是非空数组' : '必须是数组');
    }
    const seen = new Set<unknown>();
    value.forEach((item, index) => {
      const itemPath = `${path}[${index}]`;
      check(item, itemPath);
      if (uniqueKey) {
        const key: unknown = item[uniqueKey];
        if (seen.has(key)) fail(`${itemPath}.${uniqueKey}`, '不能重复');
        seen.add(key);
      }
    });
  };
}

function fields(required: Record<string, Check>, optional: Record<string, Check> = {}): Check {
  return (value, path) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path, '必须是对象');
    const data = value as Record<string, unknown>;
    for (const [key, check] of Object.entries(required)) {
      if (!Object.prototype.hasOwnProperty.call(data, key)) fail(`${path}.${key}`, '缺少必填字段');
      check(data[key], `${path}.${key}`);
    }
    for (const key of Object.keys(data)) {
      if (Object.prototype.hasOwnProperty.call(required, key)) continue;
      if (!Object.prototype.hasOwnProperty.call(optional, key)) fail(`${path}.${key}`, '未知字段');
      optional[key](data[key], `${path}.${key}`);
    }
  };
}

const range = (check: Check): Check => (value, path) => {
  if (!Array.isArray(value) || value.length !== 2) fail(path, '必须包含两个值：最小值与最大值');
  check(value[0], `${path}[0]`);
  check(value[1], `${path}[1]`);
  if (value[0] > value[1]) fail(path, '最小值不能大于最大值');
};

const timestamp: Check = (value, path) => {
  const match = typeof value === 'string'
    ? /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value)
    : null;
  if (!match || !Number.isFinite(Date.parse(value as string))) {
    fail(path, '必须是带时区的 ISO 8601 日期时间');
  }
  const calendar = new Date(`${match[1]}T00:00:00Z`);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== match[1]) {
    fail(path, '日历日期无效');
  }
};

const template = fields({
  set_index: positive,
  target_weight_kg: nullable(weight),
  target_reps: nullable(nonnegative),
}, {
  target_reps_range: nullable(range(nonnegative)),
  target_rir: nullable(nonnegative),
  recommended_rest_sec: nullable(nonnegative),
  note: nullable(text),
});

const alternative = fields({
  exercise_id: nonBlank,
  name: nonBlank,
  load_basis: oneOf(LOAD_BASES),
}, {
  load_type: oneOf(['weighted', 'bodyweight', 'bodyweight_plus']),
  target_sets: positive,
  target_reps_range: range(nonnegative),
  recommended_rest_sec: nonnegative,
  reason: text,
});

const exercise = fields({
  order: positive,
  exercise_id: nonBlank,
  name: nonBlank,
  grip: oneOf(GRIP_TYPES),
  mode: oneOf(LIFT_MODES),
  load_basis: oneOf(LOAD_BASES),
  recommended_rest_sec: nonnegative,
  warmup_sets: arrayOf(template, 'set_index'),
  working_sets: arrayOf(template, 'set_index'),
}, {
  optional: flag,
  cues: nullable(text),
  last_summary: nullable(text),
  recommended_rest_range_sec: nullable(range(nonnegative)),
  alternatives: arrayOf(alternative, 'exercise_id'),
    load_type: oneOf(['weighted', 'bodyweight', 'bodyweight_plus']),
});

const day = fields({
  day_id: nonBlank,
  round: positive,
  day_type: oneOf(DAY_TYPES),
  title: nonBlank,
  bench_grip: nullable(oneOf(['正常握', '窄握'])),
  pull_priority: nullable(oneOf(['垂直优先', '水平优先'])),
  exercises: arrayOf(exercise, 'order'),
}, {
  coach_notes: nullable(text),
});

const plan = fields({
  schema_version: oneOf(['workout-plan.v1']),
  plan_id: nonBlank,
  created_at: timestamp,
  days: arrayOf(day, 'day_id', true),
}, {
  created_by: text,
  name: nonBlank,
  round: positive,
  cycle_note: text,
});

export function parseWorkoutPlan(json: string): WorkoutPlanV1 {
  let value: unknown;
  try {
    value = JSON.parse(json.replace(/^\uFEFF/, ''));
  } catch {
    fail('$', 'JSON 格式错误，请检查括号、引号和逗号');
  }
  plan(value, '$');
  return value as WorkoutPlanV1;
}

export async function importWorkoutPlan(json: string): Promise<WorkoutPlanV1> {
  const plan = parseWorkoutPlan(json);
  const { savePlan } = await import('../db/database');
  await savePlan(plan, true);
  return plan;
}

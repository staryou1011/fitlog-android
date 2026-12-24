import type { DashboardFeedV1 } from '../types/dashboardFeed';
import { isDashboardDate } from './dashboardDates';

type Check = (value: unknown, path: string) => void;

function invalid(path: string, expected: string): never {
  throw new Error(`面板数据格式有误（${path} 需要${expected}）`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(path, '对象');
  return value as Record<string, unknown>;
}

const shape = (fields: Record<string, Check>): Check => (value, path) => {
  const data = record(value, path);
  for (const [key, check] of Object.entries(fields)) check(data[key], path + '.' + key);
};
const optional = (check: Check): Check => (value, path) => {
  if (value !== undefined) check(value, path);
};
const nullable = (check: Check): Check => optional((value, path) => {
  if (value !== null) check(value, path);
});
const list = (check: Check): Check => (value, path) => {
  if (!Array.isArray(value)) invalid(path, '数组');
  value.forEach((row, index) => check(row, `${path}[${index}]`));
};
const string: Check = (value, path) => {
  if (typeof value !== 'string') invalid(path, '字符串');
};
const nonempty: Check = (value, path) => {
  if (typeof value !== 'string' || !value.trim()) invalid(path, '非空字符串');
};
const number: Check = (value, path) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) invalid(path, '非负数');
};
const numberOrNull: Check = (value, path) => {
  if (value !== null) number(value, path);
};
const integer: Check = (value, path) => {
  number(value, path);
  if (!Number.isSafeInteger(value)) invalid(path, '整数');
};
const boolean: Check = (value, path) => {
  if (typeof value !== 'boolean') invalid(path, '布尔值');
};
const timestamp: Check = (value, path) => {
  if (typeof value !== 'string' || !isDashboardDate(value.slice(0, 10))
    || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value))) invalid(path, '含时区的 ISO 时间');
};

const macros = { kcal: number, protein_g: number, carbs_g: number, fat_g: number };
const recipe = {
  ...macros, cook_tag: nullable(string), kcal_text: nullable(string), method: string,
  items: list(shape({ name: nonempty, qty: nonempty, state: nullable(string) })),
};
const day = shape({
  training: nullable(shape({
    round: nullable(integer), day_id: nullable(nonempty), day_type: nonempty, title: nonempty, subtitle: nullable(string),
    status: optional((value, path) => {
      if (value !== 'planned' && value !== 'completed' && value !== 'rest') invalid(path, 'planned、completed 或 rest');
    }),
    summary_text: nullable(string),
    exercises: list(shape({
      exercise_id: nullable(nonempty), name: nonempty, sets_summary: nonempty,
      rest_sec: nullable(integer), note: nullable(string),
    })),
  })),
  nutrition: nullable(shape({
    template_name: nonempty, strategy_note: nullable(string), target_kcal: number,
    target_kcal_text: nullable(string), oil_g: nullable(number), planned_totals: shape(macros),
    logged_totals: nullable(shape({
      kcal: numberOrNull, protein_g: numberOrNull, carbs_g: numberOrNull, fat_g: numberOrNull,
      is_complete: optional(boolean), note: nullable(string),
    })),
    meals: list(shape({ ...recipe, meal: nonempty, alt_swap: nullable(shape({ ...recipe, label: nonempty })) })),
  })),
});

export const MAX_FEED_SIZE = 5 * 1024 * 1024;

export function readFeedJson(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('无法解析面板 JSON，请检查文件格式');
  }
}

export function parseDashboardFeed(text: string): DashboardFeedV1 {
  if (text.length > MAX_FEED_SIZE) throw new Error('面板数据超过 5 MB');
  return validateDashboardFeed(readFeedJson(text));
}

export function validateDashboardFeed(value: unknown): DashboardFeedV1 {
  const feed = record(value, 'feed');
  if (feed.schema_version !== 'dashboard-feed.v1') throw new Error('面板版本不受支持，需要 dashboard-feed.v1');
  shape({
    feed_id: nonempty, generated_at: timestamp, timezone: optional(nonempty), coach_note: nullable(string),
    period_summary: nullable(shape({
      label: nonempty, target_kcal: number, estimated_deficit_text: optional(string),
      avg_kcal: number, avg_protein_g: number, avg_carbs_g: number, avg_fat_g: number,
      inventory_clear_items: optional(list(shape({ name: nonempty, qty: nonempty }))),
      inventory_remain_items: optional(list(shape({ name: nonempty, note: string }))),
    })),
  })(feed, 'feed');
  const days = record(feed.days, 'days');
  for (const [key, entry] of Object.entries(days)) {
    if (!isDashboardDate(key)) invalid('days', 'YYYY-MM-DD 日期键');
    const path = 'days.' + key;
    if (record(entry, path).date !== key) invalid(path + '.date', '与键一致的日期');
    day(entry, path);
  }
  return value as DashboardFeedV1;
}

import type { DailyDashboardEntry, DashboardSource } from '../types/dashboardFeed';
import { isDashboardDate, localDateKey, moveDashboardDate } from './dashboardDates';

export interface DailySteps {
  date: string;
  timezone: string;
  manual_steps: number | null;
  hc_steps: number | null;
  sensor_steps: number | null;
  counter_base: number | null;
  counter_last: number | null;
  counter_boot: number | null;
  updated_at: string;
}

export interface CounterSample { count: number; boot: number; time: number }
export type StepChange = { manual: number | null } | { health: number | null } | { sensor: CounterSample };
export interface ActivityLog {
  schema_version: 'activity-log.v1';
  date: string;
  timezone: string;
  steps: number;
  source: 'manual' | 'health_connect';
  updated_at: string;
  stairs_up_count?: number;
  stairs_down_count?: number;
}

export function activityPath(date: string) {
  if (!isDashboardDate(date)) throw new Error('步数日期无效');
  return `inbox/activity/${date}.json`;
}

export function uploadTarget(source: DashboardSource) {
  return source.mode === 'github' && source.repo ? `${source.repo.toLowerCase()}:${source.branch}` : null;
}

export function validSteps(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function selectSteps(local?: DailySteps | null, day?: DailyDashboardEntry) {
  if (local?.manual_steps != null) return { value: local.manual_steps, source: 'manual' as const };
  if (local?.hc_steps != null) return { value: local.hc_steps, source: 'health_connect' as const };
  const feed = day?.energy_balance ?? day?.actual_activity;
  if (feed?.steps != null) return { value: feed.steps, source: 'feed' as const };
  if (local?.sensor_steps != null) return { value: local.sensor_steps, source: 'sensor' as const };
  return { value: null, source: null };
}

export function buildActivityLog(row?: DailySteps | null): ActivityLog | null {
  const { source, value } = selectSteps(row);
  if (!row || !validSteps(value) || source !== 'manual' && source !== 'health_connect') return null;
  return { schema_version: 'activity-log.v1', date: row.date, timezone: row.timezone, steps: value, source, updated_at: row.updated_at };
}

export function changeSteps(date: string, previous: DailySteps | null, change: StepChange, now = new Date()): DailySteps | null {
  if (!isDashboardDate(date) || date > localDateKey(now)) throw new Error('请选择今天或更早的日期');
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const row: DailySteps = previous ? { ...previous } : {
    date, timezone, updated_at: now.toISOString(), manual_steps: null, hc_steps: null,
    sensor_steps: null, counter_base: null, counter_last: null, counter_boot: null,
  };
  if ('sensor' in change) {
    const { count, boot, time } = change.sensor;
    if (!validSteps(count) || !validSteps(boot) || !validSteps(time) || date !== localDateKey(now)
      || localDateKey(new Date(time)) !== date || time > now.getTime() + 1000) return previous;
    if (row.counter_boot !== boot || row.counter_base === null || row.counter_last === null || count < row.counter_last) {
      row.counter_base = count;
      row.sensor_steps = null;
    } else if (count > row.counter_base) row.sensor_steps = count - row.counter_base;
    row.counter_last = count;
    row.counter_boot = boot;
  } else {
    const value = 'manual' in change ? change.manual : change.health;
    if (value !== null && !validSteps(value)) throw new Error('请填写非负整数步数');
    if (!previous && value === null) return null;
    if ('manual' in change) row.manual_steps = value;
    else row.hc_steps = value;
  }
  const before = selectSteps(previous);
  const after = selectSteps(row);
  if (before.value !== after.value || before.source !== after.source) {
    row.updated_at = now.toISOString();
    row.timezone = timezone;
  }
  return row;
}

export function stepTrend(days: DailyDashboardEntry[], local: DailySteps[], first: string, last: string) {
  const feedByDate = new Map(days.map((day) => [day.date, day]));
  const localByDate = new Map(local.map((row) => [row.date, row]));
  const dates = [...new Set([...feedByDate.keys(), ...localByDate.keys()])].sort();
  const points: Array<{ date: string; value: number | null }> = [];
  let sum = 0;
  let count = 0;
  let partial = 0;
  let previous: string | null = null;
  for (const date of dates) {
    if (date < first || date > last) continue;
    const steps = selectSteps(localByDate.get(date), feedByDate.get(date));
    if (steps.source === 'sensor') partial++;
    if (steps.value === null || steps.source === 'sensor') continue;
    if (first === '0001-01-01' && previous && moveDashboardDate(previous, 1) !== date) {
      points.push({ date: moveDashboardDate(previous, 1), value: null });
    }
    points.push({ date, value: steps.value });
    previous = date;
    sum += steps.value;
    count++;
  }
  if (first !== '0001-01-01') {
    const values = new Map(points.map((point) => [point.date, point.value]));
    points.length = 0;
    for (let date = first; date <= last; date = moveDashboardDate(date, 1)) {
      points.push({ date, value: values.get(date) ?? null });
      if (date === last) break;
    }
  }
  return { points, count, partial, average: count ? Math.round(sum / count) : null };
}

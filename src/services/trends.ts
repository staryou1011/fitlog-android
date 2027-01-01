import { getDailySteps, getDashboardDays, getDashboardSyncInfo, getLocalExerciseTrends } from '../db/database';
import { stepTrend } from './steps';
import type {
  ActualExercise, ActualLoadType, DashboardHistorySeries, DailyDashboardEntry,
  ExerciseTrendPoint, ExerciseTrendSeries,
} from '../types/dashboardFeed';
import { moveDashboardDate } from './dashboardDates';

export type TrendRange = 7 | 14 | 30 | 'all';

export interface TrendSnapshot {
  steps: ReturnType<typeof stepTrend>;
  first: string;
  last: string;
  weight: Array<{ date: string; value: number | null }>;
  energy: Array<{ date: string; intake: number | null; tdee: number | null; deficit: number | null; complete: boolean }>;
  exercises: ExerciseTrendSeries[];
}

export function trendRangeStart(last: string, range: TrendRange) {
  return range === 'all' ? '0001-01-01' : moveDashboardDate(last, -(range - 1));
}

export function latestDeficitSummary(energy: TrendSnapshot['energy']) {
  let latest: { date: string; deficit: number } | null = null;
  for (const { date, deficit, complete } of energy) {
    if (complete && deficit !== null && Number.isFinite(deficit) && (!latest || date >= latest.date)) {
      latest = { date, deficit };
    }
  }
  if (!latest) return '暂无完整记录';
  const balance = latest.deficit > 0 ? '赤字' : latest.deficit < 0 ? '盈余' : '持平';
  return `最新 ${latest.date.slice(5)} · ${balance} ${Number(Math.abs(latest.deficit).toFixed(1))} kcal`;
}

function dateInRange(date: string, first: string, last: string) {
  return date >= first && date <= last;
}

function fromActualExercise(date: string, sessionId: string | null, exercise: ActualExercise): ExerciseTrendPoint {
  const working = exercise.sets.filter((set) => !set.is_warmup);
  const reps = working.map((set) => set.reps).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const weights = working.map((set) => set.weight_kg).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const extras = working.map((set) => set.extra_load_kg).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const loadType = exercise.load_type;
  const volume = working.reduce((sum, set) => {
    const load = loadType === 'bodyweight_plus' ? set.extra_load_kg : set.weight_kg;
    return sum + (typeof load === 'number' && typeof set.reps === 'number' ? load * set.reps : 0);
  }, 0);
  return {
    date, session_id: sessionId,
    representative_weight_kg: loadType === 'weighted' && weights.length ? Math.max(...weights) : null,
    average_working_weight_kg: loadType === 'weighted' && weights.length ? weights.reduce((sum, value) => sum + value, 0) / weights.length : null,
    extra_load_kg: loadType === 'bodyweight_plus' && extras.length ? Math.max(...extras) : null,
    total_reps: reps.length ? reps.reduce((sum, value) => sum + value, 0) : null,
    working_sets: working.length, volume_kg: loadType === 'bodyweight' ? null : volume,
    max_reps: reps.length ? Math.max(...reps) : null, source: 'workbook',
  };
}

function deriveFeedExerciseTrends(days: DailyDashboardEntry[]): ExerciseTrendSeries[] {
  const result = new Map<string, ExerciseTrendSeries>();
  for (const day of days) {
    const actual = day.actual_training;
    if (!actual?.has_workout) continue;
    for (const exercise of actual.exercises) {
      const key = `${exercise.exercise_id ?? exercise.name}|${exercise.grip ?? ''}`;
      const current = result.get(key) ?? {
        exercise_id: exercise.exercise_id ?? exercise.name, name: exercise.name,
        grip: exercise.grip ?? null, load_type: exercise.load_type, points: [],
      };
      current.points.push(fromActualExercise(day.date, actual.session_id ?? null, exercise));
      result.set(key, current);
    }
  }
  return Array.from(result.values());
}

const workbookDayKey = (date: string) => `date:${date}|workbook`;

function workbookSessionId(point: ExerciseTrendPoint) {
  return point.source !== 'local' && point.session_id && !point.session_id.startsWith('workbook-')
    ? point.session_id : null;
}

function pointKey(point: ExerciseTrendPoint) {
  if (point.source !== 'local' && !workbookSessionId(point)) return workbookDayKey(point.date);
  return point.session_id ? `session:${point.session_id}` : `date:${point.date}|${point.source}`;
}

const sessionExerciseKey = (sessionId: string, exerciseId: string) => JSON.stringify([sessionId, exerciseId]);

export function mergeExerciseTrends(feed: ExerciseTrendSeries[], local: ExerciseTrendSeries[]) {
  const groups = [...feed, ...local];
  const synced = new Set<string>();
  const stableWorkbookDays = new Set<string>();
  for (const { exercise_id, points } of groups) {
    for (const point of points) {
      const sessionId = workbookSessionId(point);
      if (sessionId) {
        synced.add(sessionExerciseKey(sessionId, exercise_id));
        stableWorkbookDays.add(JSON.stringify([exercise_id, point.date]));
      }
    }
  }

  const result = new Map<string, { series: ExerciseTrendSeries; points: Map<string, ExerciseTrendPoint> }>();
  for (const group of groups) {
    const key = exerciseTrendKey(group);
    const current = result.get(key) ?? { series: group, points: new Map<string, ExerciseTrendPoint>() };
    for (const point of group.points) {
      if (point.source === 'local' && point.session_id && synced.has(sessionExerciseKey(point.session_id, group.exercise_id))) continue;
      const id = pointKey(point);
      if (!current.points.has(id)) current.points.set(id, point);
    }
    result.set(key, current);
  }

  return Array.from(result.values(), ({ series, points }) => {
    const values = Array.from(points.values());
    const localCounts = new Map<string, number>();
    for (const point of values) {
      if (point.source === 'local') localCounts.set(point.date, (localCounts.get(point.date) ?? 0) + 1);
    }
    // A legacy workbook point can stand in for a lone local record on that day.
    // With multiple sessions, the date does not identify which record it represents.
    const merged = values.filter(({ source, date }) => source !== 'local'
      || !points.has(workbookDayKey(date)) || stableWorkbookDays.has(JSON.stringify([series.exercise_id, date]))
      || localCounts.get(date) !== 1);
    merged.sort((a, b) => a.date.localeCompare(b.date) || (a.session_id ?? '').localeCompare(b.session_id ?? ''));
    return { ...series, points: merged };
  }).filter(({ points }) => points.length)
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

function historyFromDays(days: DailyDashboardEntry[], first: string, last: string): DashboardHistorySeries {
  return {
    weight: days.filter((day) => dateInRange(day.date, first, last)).map((day) => ({ date: day.date, weight_kg: day.energy_balance?.morning_weight_kg ?? null })),
    energy: days.filter((day) => dateInRange(day.date, first, last)).map((day) => ({
      date: day.date, intake_kcal: day.energy_balance?.intake_kcal ?? null,
      estimated_tdee_kcal: day.energy_balance?.estimated_tdee_kcal ?? null,
      estimated_deficit_kcal: day.energy_balance?.diet_complete ? day.energy_balance.estimated_deficit_kcal : null,
      diet_complete: day.energy_balance?.diet_complete ?? false,
    })),
  };
}

function seriesOrFallback(series: DashboardHistorySeries | null | undefined, days: DailyDashboardEntry[], first: string, last: string) {
  if (!series) return historyFromDays(days, first, last);
  const fallback = historyFromDays(days, first, last);
  const weights = series.weight.filter((point) => dateInRange(point.date, first, last));
  const energy = series.energy.filter((point) => dateInRange(point.date, first, last));
  return { weight: weights.length ? weights : fallback.weight, energy: energy.length ? energy : fallback.energy };
}

export async function getTrendSnapshot(last: string, range: TrendRange): Promise<TrendSnapshot> {
  const first = trendRangeStart(last, range);
  const [info, days, local, steps] = await Promise.all([
    getDashboardSyncInfo(), getDashboardDays(first, last), getLocalExerciseTrends(first, last), getDailySteps(first, last),
  ]);
  const history = seriesOrFallback(info.historySeries, days, first, last);
  const feedGroups = (info.exerciseTrends ?? deriveFeedExerciseTrends(days)).map((group) => ({
    ...group, points: group.points.filter((point) => dateInRange(point.date, first, last)),
  })).filter((group) => group.points.length);
  const exercises = mergeExerciseTrends(feedGroups, local);
  return {
    first, last,
    steps: stepTrend(days, steps, first, last),
    weight: history.weight.map((point) => ({ date: point.date, value: point.weight_kg })),
    energy: history.energy.map((point) => ({ date: point.date, intake: point.intake_kcal, tdee: point.estimated_tdee_kcal, deficit: point.diet_complete ? point.estimated_deficit_kcal : null, complete: point.diet_complete })),
    exercises,
  };
}

export function exerciseTrendKey(series: Pick<ExerciseTrendSeries, 'exercise_id' | 'grip'>) {
  return `${series.exercise_id}|${series.grip ?? ''}`;
}

export function representativeValue(point: ExerciseTrendPoint, loadType: ActualLoadType) {
  if (loadType === 'weighted') return point.representative_weight_kg;
  if (loadType === 'bodyweight_plus') return point.extra_load_kg;
  return point.max_reps;
}

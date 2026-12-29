import type { getDashboardDayWorkouts, WorkoutSession } from '../db/database';
import type { ActualTraining, DashboardExercise, DashboardNutrition, DashboardTraining, NutritionTotals } from '../types/dashboardFeed';
import type { PlanDay, PlanExercise, PlanSetTemplate } from '../types/workout';

function setSummary(sets: PlanSetTemplate[]) {
  const groups: Array<{ text: string; count: number }> = [];
  for (const set of sets) {
    const reps = set.target_reps ?? set.target_reps_range?.join('–') ?? '自由次数';
    const weight = set.target_weight_kg === null ? '' : ` @ ${set.target_weight_kg} kg`;
    const text = `${reps}${weight}`;
    const previous = groups[groups.length - 1];
    if (previous?.text === text) previous.count += 1;
    else groups.push({ text, count: 1 });
  }
  return groups.map(({ text, count }) => `${count}×${text}`).join(' / ');
}

function planExercise(exercise: PlanExercise): DashboardExercise {
  return {
    exercise_id: exercise.exercise_id,
    name: exercise.name,
    sets_summary: [exercise.warmup_sets.length ? '热身 ' + setSummary(exercise.warmup_sets) : '',
      setSummary(exercise.working_sets)].filter(Boolean).join(' · ') || '自由组次',
    rest_sec: exercise.recommended_rest_sec,
    note: exercise.cues,
  };
}

function fromPlan(day: PlanDay): DashboardTraining {
  return {
    title: day.title, day_id: day.day_id, day_type: day.day_type, round: day.round,
    subtitle: day.coach_notes, status: day.day_type === '休' ? 'rest' : 'planned',
    exercises: day.exercises.map(planExercise),
  };
}

function fromSession(session: WorkoutSession): DashboardTraining {
  return {
    title: session.title, day_id: session.day_id, day_type: session.day_type, round: session.round,
    exercises: session.exercises.map(({ original, name, exercise_id, sets, recommendedRestSec }) => ({
      ...planExercise(original), name, exercise_id, rest_sec: recommendedRestSec,
      sets_summary: setSummary(sets.map(({ template }) => template)) || '自由组次',
    })),
  };
}

type WorkoutContext = Awaited<ReturnType<typeof getDashboardDayWorkouts>>;

export function mergeDashboardTraining(feed: DashboardTraining | null | undefined, { sessions, planned, assignment }: WorkoutContext) {
  const sessionIds = [feed?.template_day_id, feed?.day_id, planned?.day.day_id, assignment?.day_snapshot?.day_id]
    .filter((value): value is string => Boolean(value));
  const session = feed
    ? sessions.find((item) => sessionIds.includes(item.day_id)
      || sessionIds.some((id) => item.day_id.endsWith(`:${id}:${item.date}`)))
      ?? (sessionIds.length ? undefined : sessions.find((item) => feed.day_type !== '休' && item.day_type === feed.day_type))
    : sessions[0];
  const manual = assignment?.source === 'manual';
  const training = manual
    ? (assignment.assignment_type === 'template' && planned ? fromPlan(planned.day) : assignment.assignment_type === 'rest' ? { title: '休息日', day_type: '休', status: 'rest' as const, exercises: [] } : null)
    : feed ?? (session ? fromSession(session) : planned ? fromPlan(planned.day) : null);
  const status: NonNullable<DashboardTraining['status']> | 'active' = session ? session.ended_at ? 'completed' : 'active'
    : training?.status === 'rest' || training?.day_type === '休' ? 'rest' : training?.status ?? 'planned';
  const actual = session ? fromSession(session).exercises : [];
  const remaining = [...(training?.exercises ?? [])];
  const rows = actual.map((exercise, position) => {
    const index = remaining.findIndex((entry) => exercise.exercise_id && entry.exercise_id
      ? exercise.exercise_id === entry.exercise_id : exercise.name === entry.name);
    return { exercise: index < 0 ? exercise : remaining.splice(index, 1)[0], actual: session?.exercises[position] };
  });
  for (const exercise of remaining) rows.push({ exercise, actual: undefined });
  return { training, status, session, rows, planned, otherSessions: sessions.filter((value) => value !== session) };
}

export function calendarTraining(feed: DashboardTraining | null | undefined, workouts: Array<{
  day_type: string; ended_at: string | null; day_id: string;
}>) {
  const active = workouts.some(({ ended_at }) => !ended_at);
  const completed = workouts.some(({ ended_at }) => Boolean(ended_at)) || feed?.status === 'completed';
  return { type: feed?.day_type ?? workouts[0]?.day_type, active, completed };
}

export function mergeActualTraining(feed: ActualTraining | null | undefined, sessions: WorkoutSession[]) {
  const active = sessions.find((session) => !session.ended_at) ?? null;
  const completed = sessions.filter((session) => Boolean(session.ended_at));
  return {
    feed,
    active,
    pendingLocal: feed?.has_workout ? [] : completed,
    authoritative: Boolean(feed?.has_workout),
  };
}

export const nutrientKeys = ['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const;
export function nutritionWithSwaps(nutrition: DashboardNutrition, swaps: ReadonlySet<number>): NutritionTotals {
  const totals = { ...nutrition.planned_totals };
  for (const index of swaps) {
    const meal = nutrition.meals[index];
    if (!meal?.alt_swap) continue;
    for (const key of nutrientKeys) totals[key] += meal.alt_swap[key] - meal[key];
  }
  for (const key of nutrientKeys) totals[key] = Math.max(0, totals[key]);
  return totals;
}

export function macroShares(nutrition: NutritionTotals) {
  const energy = [nutrition.protein_g * 4, nutrition.carbs_g * 4, nutrition.fat_g * 9];
  const total = energy.reduce((sum, value) => sum + value, 0);
  if (!total) return [0, 0, 0];
  const exact = energy.map((value) => 100 * (value / total));
  const shares = exact.map(Math.floor);
  const order = [0, 1, 2].sort((a, b) => (exact[b] - shares[b]) - (exact[a] - shares[a]));
  const remaining = 100 - shares.reduce((sum, value) => sum + value, 0);
  for (const index of order.slice(0, remaining)) shares[index] += 1;
  return shares;
}

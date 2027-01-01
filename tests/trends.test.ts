import { exerciseTrendKey, latestDeficitSummary, mergeExerciseTrends, representativeValue, trendRangeStart } from '../src/services/trends';
import type { ExerciseTrendSeries } from '../src/types/dashboardFeed';

describe('trend selectors', () => {
  test('calculates inclusive range starts', () => {
    expect(trendRangeStart('2026-12-25', 7)).toBe('2026-12-19');
    expect(trendRangeStart('2026-12-25', 14)).toBe('2026-12-12');
    expect(trendRangeStart('2026-12-25', 'all')).toBe('0001-01-01');
  });

  test('keeps grip as part of exercise identity', () => {
    expect(exerciseTrendKey({ exercise_id: 'bench', grip: '正常握' })).not.toBe(exerciseTrendKey({ exercise_id: 'bench', grip: '窄握' }));
  });

  test.each([[125, '赤字 125'], [-62.5, '盈余 62.5'], [0, '持平 0']] as const)(
    'summarizes the newest complete balance of %s kcal without treating gaps as zero', (deficit, expected) => {
      const day = { date: '2026-12-24', intake: null, tdee: null, complete: true, deficit };
      expect(latestDeficitSummary([
        day, { ...day, date: '2026-12-23', deficit: 99 }, { ...day, date: '2026-12-25', deficit: null },
        { ...day, date: '2026-12-26', complete: false, deficit: 100 },
      ])).toBe(`最新 12-24 · ${expected} kcal`);
    },
  );

  test('does not invent a balance when no complete measurement is available', () => {
    expect(latestDeficitSummary([{ date: '2026-12-24', intake: 1200, tdee: null, complete: false, deficit: null }]))
      .toBe('暂无完整记录');
  });

  test('uses the selected representative metric for each load type', () => {
    const point = {
      date: '2026-12-25', session_id: 's', representative_weight_kg: 60,
      average_working_weight_kg: 57.5, extra_load_kg: 10, total_reps: 20,
      working_sets: 3, volume_kg: 200, max_reps: 12, source: 'local',
    };
    expect(representativeValue(point, 'weighted')).toBe(60);
    expect(representativeValue(point, 'bodyweight_plus')).toBe(10);
    expect(representativeValue(point, 'bodyweight')).toBe(12);
  });

  const bench: ExerciseTrendSeries = {
    exercise_id: 'bench', name: 'Bench', grip: 'normal', load_type: 'weighted', points: [],
  };
  const workbook = {
    date: '2026-12-24', session_id: 'workbook-2026-12-24', representative_weight_kg: 50,
    average_working_weight_kg: 50, extra_load_kg: null, total_reps: 16, working_sets: 2,
    volume_kg: 800, max_reps: 8, source: 'workbook',
  };
  const local = { ...workbook, session_id: '12345678-1234-4123-8123-123456789abc', representative_weight_kg: 52, source: 'local' };

  test.each([null, 'workbook-2026-12-24'])('keeps the authoritative workbook day for session_id %s instead of a local UUID', (session_id) => {
    const authoritative = { ...workbook, session_id };
    const merged = mergeExerciseTrends([{ ...bench, points: [authoritative] }], [{ ...bench, points: [local] }]);
    expect(merged[0].points).toEqual([authoritative]);
  });

  test('limits date fallback to the same date, exercise and grip, preserving distinct real sessions', () => {
    const nextDay = { ...local, date: '2026-12-25', session_id: 'local-next' };
    const feedSession = { ...workbook, date: nextDay.date, session_id: 'real-session' };
    const merged = mergeExerciseTrends([{ ...bench, points: [workbook, feedSession] }], [
      { ...bench, points: [local, nextDay] },
      { ...bench, grip: 'narrow', points: [local] },
      { ...bench, exercise_id: 'row', name: 'Row', points: [local] },
    ]);
    const points = new Map(merged.map((series) => [exerciseTrendKey(series), series.points]));
    expect(points.get('bench|normal')).toEqual([workbook, nextDay, feedSession]);
    expect(points.get('bench|narrow')).toEqual([local]);
    expect(points.get('row|normal')).toEqual([local]);
  });

  test('uses the workbook grip for a known session and removes the obsolete local series', () => {
    const corrected = { ...workbook, date: '2026-12-28', session_id: local.session_id };
    const cloud = { ...bench, grip: 'narrow', points: [corrected] };
    const obsolete = { ...bench, points: [{ ...local, date: corrected.date }] };
    expect(mergeExerciseTrends([cloud], [obsolete])).toEqual([cloud]);
  });

  test('prefers workbook metrics for a matching session and grip while retaining other exercises in that session', () => {
    const corrected = { ...workbook, session_id: local.session_id };
    const cloud = { ...bench, points: [corrected] };
    const otherExercise = { ...bench, exercise_id: 'row', name: 'Row', points: [local] };
    expect(mergeExerciseTrends([cloud], [{ ...bench, points: [local] }, otherExercise]))
      .toEqual([cloud, otherExercise]);
  });

  test('keeps local workouts with no matching session, including a second workout on the same date', () => {
    const first = { ...workbook, session_id: 'first-workout' };
    const later = { ...local, date: '2026-12-25', session_id: 'unsynced-workout' };
    expect(mergeExerciseTrends([{ ...bench, points: [first] }], [{ ...bench, points: [later, local] }]))
      .toEqual([{ ...bench, points: [local, first, later] }]);
  });

  test.each([null, 'workbook-2026-12-24'])('preserves both distinct local sessions when a legacy id %s is ambiguous', (session_id) => {
    const legacy = { ...workbook, session_id };
    const second = { ...local, session_id: 'second-workout' };
    const [merged] = mergeExerciseTrends([{ ...bench, points: [legacy] }], [{ ...bench, points: [local, second] }]);
    expect(merged.points).toHaveLength(3);
    expect(merged.points).toEqual(expect.arrayContaining([legacy, local, second]));
  });

  test('keeps a second local training when a legacy point shares a date with a grip correction', () => {
    const corrected = { ...workbook, session_id: local.session_id };
    const cloud = [
      { ...bench, points: [workbook] },
      { ...bench, grip: 'narrow', points: [corrected] },
    ];
    const second = { ...local, session_id: 'second-workout' };
    expect(mergeExerciseTrends(cloud, [{ ...bench, points: [local, second] }]))
      .toEqual([{ ...bench, points: [second, workbook] }, cloud[1]]);
  });

  test('deduplicates repeated points with the same session id in a mixed-source series', () => {
    const series: ExerciseTrendSeries = {
      exercise_id: 'squat', name: 'Squat', grip: null, load_type: 'weighted', points: [
        { date: '2026-12-24', session_id: 'session-1', representative_weight_kg: 80, average_working_weight_kg: 75, extra_load_kg: null, total_reps: 20, working_sets: 3, volume_kg: 1500, max_reps: 8, source: 'workbook' },
        { date: '2026-12-24', session_id: 'session-1', representative_weight_kg: 82.5, average_working_weight_kg: 77.5, extra_load_kg: null, total_reps: 20, working_sets: 3, volume_kg: 1550, max_reps: 8, source: 'local' },
      ],
    };
    const merged = mergeExerciseTrends([series], []);
    expect(merged[0].points).toHaveLength(1);
    expect(merged[0].points[0]).toMatchObject({ session_id: 'session-1', representative_weight_kg: 80 });
  });
});

import { exerciseTrendKey, mergeExerciseTrends, representativeValue, trendRangeStart } from '../src/services/trends';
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

  test('deduplicates workbook and local points by session or date while preferring local detail', () => {
    const feed: ExerciseTrendSeries[] = [{ exercise_id: 'bench', name: 'Bench', grip: 'normal', load_type: 'weighted', points: [
      { date: '2026-12-25', session_id: null, representative_weight_kg: 50, average_working_weight_kg: 50, extra_load_kg: null, total_reps: 16, working_sets: 2, volume_kg: 800, max_reps: 8, source: 'workbook' },
    ] }];
    const local: ExerciseTrendSeries[] = [{ ...feed[0], points: [{ ...feed[0].points[0], session_id: 'local-1', representative_weight_kg: 52, source: 'local' }] }];
    const merged = mergeExerciseTrends(feed, local);
    expect(merged[0].points).toHaveLength(1);
    expect(merged[0].points[0]).toMatchObject({ session_id: 'local-1', representative_weight_kg: 52 });
  });

  test('deduplicates repeated points with the same session id', () => {
    const series: ExerciseTrendSeries = {
      exercise_id: 'squat', name: 'Squat', grip: null, load_type: 'weighted', points: [
        { date: '2026-12-24', session_id: 'session-1', representative_weight_kg: 80, average_working_weight_kg: 75, extra_load_kg: null, total_reps: 20, working_sets: 3, volume_kg: 1500, max_reps: 8, source: 'workbook' },
        { date: '2026-12-24', session_id: 'session-1', representative_weight_kg: 82.5, average_working_weight_kg: 77.5, extra_load_kg: null, total_reps: 20, working_sets: 3, volume_kg: 1550, max_reps: 8, source: 'local' },
      ],
    };
    const merged = mergeExerciseTrends([series], []);
    expect(merged[0].points).toHaveLength(1);
    expect(merged[0].points[0]).toMatchObject({ session_id: 'session-1', representative_weight_kg: 82.5 });
  });
});

import { buildWorkoutLog } from '../src/services/logExport';
import { createWorkoutSession } from '../src/db/database';
import { parseDashboardFeed, validateDashboardFeed } from '../src/services/dashboardFeedSchema';
import { DEFAULT_PLAN } from '../src/data/defaultPlan';
import type { ActualCardio, DashboardFeedV2, DashboardFeedV3 } from '../src/types/dashboardFeed';
import type { LoadType } from '../src/types/workout';

function v2Feed(): DashboardFeedV2 {
  return {
    schema_version: 'dashboard-feed.v1', feed_revision: 2, feed_id: 'v2-test',
    generated_at: '2026-12-25T10:00:00+08:00', timezone: 'Asia/Shanghai', coach_note: null,
    period_summary: null,
    energy_profile: {
      bmr_kcal: 1700, sedentary_baseline_kcal: 2000, sedentary_range_kcal: [1950, 2050],
      strength_session_default_kcal: 200, stairs_floor_level: 6, stairs_up_kcal: 14,
      stairs_down_kcal: 4, stairs_roundtrip_kcal: 18, commute_note: null, is_estimated: true,
    },
    training_progress: {
      bench_8x8_normal: [{ date: '2026-12-25', avg_weight_kg: 60, working_sets: 8, total_reps: null, target_reps: 8, last_set_rir: null, passed: null }],
      bench_8x8_narrow: [], recent_days_completed: 1, recent_days_planned: 2,
    },
    period_energy_summary: {
      window_days: 8, complete_diet_days: 1, total_intake_kcal: 1900, total_estimated_tdee_kcal: 2200,
      total_estimated_deficit_kcal: 300, avg_daily_deficit_kcal: 300, theoretical_fat_loss_kg: 0.04,
      morning_weight_series: [{ date: '2026-12-25', weight_kg: null }], is_estimated: true, note: null,
    },
    days: {
      '2026-12-25': {
        date: '2026-12-25', training: null, nutrition: null,
        energy_balance: {
          intake_kcal: null, diet_complete: false, baseline_tdee_kcal: 2000, strength_kcal: null,
          cardio_kcal: null, stairs_up_count: 0, stairs_down_count: 0, stairs_kcal: 0,
          estimated_tdee_kcal: null, estimated_tdee_range_kcal: null, estimated_deficit_kcal: null,
          status: 'incomplete', morning_weight_kg: null, is_estimated: true, note: null,
        },
        actual_training: {
          has_workout: true, session_label: '自重核心训练', duration_min: null, total_volume_kg: null,
          working_sets_count: 3, warmup_sets_count: 0, avg_rir: null, last_set_rir: null,
          exercises: [{ name: '俯卧撑', load_type: 'bodyweight', working_sets: 3, warmup_sets: 0,
            total_reps: null, volume_kg: null, note: null, sets: [
              { set_index: 1, is_warmup: false, load_type: 'bodyweight', weight_kg: null, extra_load_kg: null, reps: null, rir: null, stability: true, note: null },
              { set_index: 2, is_warmup: false, load_type: 'bodyweight', weight_kg: null, extra_load_kg: null, reps: 10, rir: null, stability: false, note: null },
              { set_index: 3, is_warmup: false, load_type: 'bodyweight', weight_kg: null, extra_load_kg: null, reps: null, rir: null, stability: null, note: null },
            ] }], cardio: [],
        },
        actual_nutrition: { has_logs: true, diet_complete: false,
          totals: { kcal: null, protein_g: null, carbs_g: null, fat_g: null },
          meals: [{ meal_type: '早餐', totals: { kcal: 500, protein_g: 25, carbs_g: 60, fat_g: 15 }, items: [
            { food_code: 'oats', name: '燕麦', quantity_g: null, kcal: null, protein_g: null, carbs_g: null, fat_g: null, confidence: null, note: null },
          ] }],
        },
      },
    },
  };
}

describe('dashboard-feed revision 2 and 3 compatibility', () => {
  test.each([2, 3])('preserves daily steps alongside revision %s without changing calories', (revision) => {
    const feed = v2Feed();
    const energy = feed.days['2026-12-25'].energy_balance!;
    Object.assign(energy, { steps: 0, steps_source: 'health_connect', steps_updated_at: '2026-12-25T01:00:00Z' });
    const payload = { ...feed, feed_revision: revision, history_series: { weight: [], energy: [] }, exercise_trends: [] };
    expect(validateDashboardFeed(payload).days['2026-12-25'].energy_balance).toMatchObject({ steps: 0, estimated_deficit_kcal: null });
    energy.steps = -1;
    expect(() => validateDashboardFeed(payload)).toThrow('energy_balance.steps');
  });

  test('validates the new energy, actual training and nutrition contract with nulls', () => {
    const feed = validateDashboardFeed(v2Feed()) as DashboardFeedV2;
    expect(feed).toMatchObject({ feed_revision: 2 });
    expect(feed.days['2026-12-25'].energy_balance?.estimated_deficit_kcal).toBeNull();
  });

  test('accepts revision 3 history and exercise trend series while keeping revision 2 fields', () => {
    const feed = {
      ...v2Feed(),
      feed_revision: 3 as const,
      history_series: {
        weight: [{ date: '2026-12-25', weight_kg: null }],
        energy: [{ date: '2026-12-25', intake_kcal: 1900, estimated_tdee_kcal: 2200, estimated_deficit_kcal: 300, diet_complete: true }],
      },
      exercise_trends: [{
        exercise_id: 'barbell_bench_press', name: '杠铃卧推', grip: '正常握', load_type: 'weighted' as const,
        points: [{ date: '2026-12-25', session_id: 'session-1', representative_weight_kg: 60,
          average_working_weight_kg: 57.5, extra_load_kg: null, total_reps: 64, working_sets: 8,
          volume_kg: 3680, max_reps: 8, source: 'workbook' }],
      }],
    };
    const parsed = validateDashboardFeed(feed) as DashboardFeedV3;
    expect(parsed.feed_revision).toBe(3);
    expect((parsed as typeof feed).exercise_trends[0].points[0].session_id).toBe('session-1');
  });

  test('rejects unsupported revisions and invalid energy status', () => {
    expect(() => validateDashboardFeed({ ...v2Feed(), feed_revision: 4 } as unknown)).toThrow(/feed_revision/);
    const invalid = v2Feed();
    invalid.days['2026-12-25'].energy_balance!.status = 'unknown' as never;
    expect(() => validateDashboardFeed(invalid)).toThrow(/status/);
    const incompleteDeficit = {
      ...v2Feed(), feed_revision: 3 as const,
      history_series: { weight: [], energy: [{ date: '2026-12-25', intake_kcal: 1900, estimated_tdee_kcal: 2200, estimated_deficit_kcal: 300, diet_complete: false }] },
      exercise_trends: [],
    };
    expect(() => validateDashboardFeed(incompleteDeficit)).toThrow(/diet_complete/);
  });

  test('validates sparse bench progress, null weight, incomplete deficit and nested meals deterministically', () => {
    const feed = validateDashboardFeed(v2Feed()) as DashboardFeedV2;
    const entry = feed.days['2026-12-25'];
    expect(feed.training_progress.bench_8x8_normal).toHaveLength(1);
    expect(feed.period_energy_summary.morning_weight_series[0].weight_kg).toBeNull();
    expect(entry.energy_balance?.status).toBe('incomplete');
    expect(entry.energy_balance?.estimated_deficit_kcal).toBeNull();
    expect(entry.actual_nutrition?.totals).toEqual({ kcal: null, protein_g: null, carbs_g: null, fat_g: null });
    expect(entry.actual_training?.exercises[0].sets.map((set) => set.stability)).toEqual([true, false, null]);
    expect(entry.actual_training?.exercises[0].sets[0].reps).toBeNull();
  });
});

describe('dashboard cardio compatibility', () => {
  function withCardio(...cardio: ActualCardio[]) {
    const feed = v2Feed();
    feed.days['2026-12-25'].actual_training!.cardio = cardio;
    return feed;
  }

  test.each([
    { input: { device_active_kcal: 210.5 }, expected: 210.5 },
    { input: { active_kcal: 413.7 }, expected: 413.7 },
    { input: { device_active_kcal: 220, active_kcal: 315 }, expected: 220 },
    { input: { device_active_kcal: 0, active_kcal: 315 }, expected: 0 },
    { input: { device_active_kcal: null, active_kcal: 315 }, expected: 315 },
    { input: { device_active_kcal: null, active_kcal: null }, expected: null },
    { input: {}, expected: null },
  ])('normalizes $input to $expected kcal', ({ input, expected }) => {
    const row = { activity: '单车', duration_min: 20, intensity: null, ...input };
    const parsed = parseDashboardFeed(JSON.stringify(withCardio(row)));
    expect(parsed.days['2026-12-25'].actual_training!.cardio).toEqual([{ ...row, device_active_kcal: expected }]);
  });

  test('accepts optional and null metadata without mutating or dropping incoming fields', () => {
    const empty = { activity: null, duration_min: null, intensity: null, kcal_source: null,
      is_estimated: null, met: null, weight_kg: null, note: null };
    const measured = Object.freeze({ active_kcal: 125.5, kcal_source: 'device', is_estimated: false,
      met: 4.5, weight_kg: 70, note: '热身' });
    const parsed = validateDashboardFeed(withCardio(empty, measured, {}));
    expect(parsed.days['2026-12-25'].actual_training!.cardio).toEqual([
      { ...empty, device_active_kcal: null }, { ...measured, device_active_kcal: 125.5 }, { device_active_kcal: null },
    ]);
  });

  test.each([
    { device_active_kcal: -1 }, { active_kcal: -0.5 },
    { device_active_kcal: 100, active_kcal: -1 }, { device_active_kcal: -1, active_kcal: 100 },
    { device_active_kcal: Number.NaN }, { active_kcal: Infinity },
  ])('rejects an invalid calorie value even when the other alias is valid: %j', (input) => {
    expect(() => validateDashboardFeed(withCardio(input))).toThrow(/cardio\[0\]\.(device_)?active_kcal/);
  });
});

describe('bodyweight workout export', () => {
  test('exports bodyweight as zero external weight and bodyweight plus as extra load', () => {
    const exercise = { ...DEFAULT_PLAN.days[0].exercises[0], load_basis: '自重' as const, load_type: 'bodyweight' as const,
      warmup_sets: [], working_sets: [{ set_index: 1, target_weight_kg: null, target_reps: 8 }] };
    const day = { ...DEFAULT_PLAN.days[0], exercises: [exercise] };
    const session = createWorkoutSession(day, 'bodyweight-test', DEFAULT_PLAN.plan_id);
    session.ended_at = session.started_at;
    const set = session.exercises[0].sets[0].log;
    set.completed = true; set.actual_reps = 10;
    const bodyweight = buildWorkoutLog(session).exercises[0].sets[0];
    expect(buildWorkoutLog(session).exercises[0].load_basis).toBe('自重');
    expect(bodyweight).toMatchObject({ load_type: 'bodyweight', actual_weight_kg: 0, extra_load_kg: null });

    set.load_type = 'bodyweight_plus'; set.extra_load_kg = 7.5;
    const plus = buildWorkoutLog(session).exercises[0];
    expect(plus.load_basis).toBe('外加负重');
    expect(plus.sets[0]).toMatchObject({ load_type: 'bodyweight_plus', actual_weight_kg: 7.5, extra_load_kg: 7.5 });
  });

  function exportedBasis(loadBasis: string, types: Array<LoadType | undefined>, completed = types.map(() => true)) {
    const exercise = { ...DEFAULT_PLAN.days[0].exercises[0], load_basis: loadBasis as never, load_type: undefined,
      warmup_sets: [], working_sets: types.map((_, index) => ({ set_index: index + 1, target_weight_kg: null, target_reps: 8 })) };
    const session = createWorkoutSession({ ...DEFAULT_PLAN.days[0], exercises: [exercise] }, `basis-${Math.random()}`, DEFAULT_PLAN.plan_id);
    session.ended_at = session.started_at;
    session.exercises[0].sets.forEach((set, index) => {
      set.log.load_type = types[index]; set.log.completed = completed[index]; set.log.actual_reps = 10;
      set.log.actual_weight_kg = types[index] === 'weighted' ? 50 : null;
      set.log.extra_load_kg = types[index] === 'bodyweight_plus' ? 5 : null;
    });
    return buildWorkoutLog(session).exercises[0].load_basis;
  }

  test('uses completed groups for basis and handles mode switches without mixed bias', () => {
    const self = '\u81ea\u91cd';
    const plus = '\u5916\u52a0\u8d1f\u91cd';
    const weighted = '\u6760\u94c3\u603b\u91cd';
    expect(exportedBasis(self, ['bodyweight', 'weighted'], [true, false])).toBe(self);
    expect(exportedBasis(self, ['weighted'])).toBe(plus);
    expect(exportedBasis(weighted, ['weighted', 'bodyweight_plus'])).toBe(weighted);
    expect(exportedBasis(weighted, ['weighted', 'bodyweight_plus'], [false, true])).toBe(plus);
    expect(exportedBasis(weighted, ['bodyweight', 'bodyweight_plus'])).toBe(plus);
    expect(exportedBasis(weighted, ['bodyweight'])).toBe(self);
    expect(exportedBasis(weighted, [undefined, 'bodyweight'])).toBe(weighted);
    expect(exportedBasis(weighted, [undefined, 'bodyweight_plus'])).toBe(weighted);
  });
});

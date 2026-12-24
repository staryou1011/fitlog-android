import { buildWorkoutLog } from '../src/services/logExport';
import { createWorkoutSession } from '../src/db/database';
import { validateDashboardFeed } from '../src/services/dashboardFeedSchema';
import { DEFAULT_PLAN } from '../src/data/defaultPlan';
import type { DashboardFeedV2 } from '../src/types/dashboardFeed';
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

describe('dashboard-feed revision 2', () => {
  test('validates the new energy, actual training and nutrition contract with nulls', () => {
    const feed = validateDashboardFeed(v2Feed()) as DashboardFeedV2;
    expect(feed).toMatchObject({ feed_revision: 2 });
    expect(feed.days['2026-12-25'].energy_balance?.estimated_deficit_kcal).toBeNull();
  });

  test('rejects unsupported revisions and invalid energy status', () => {
    expect(() => validateDashboardFeed({ ...v2Feed(), feed_revision: 3 } as unknown)).toThrow(/feed_revision/);
    const invalid = v2Feed();
    invalid.days['2026-12-25'].energy_balance!.status = 'unknown' as never;
    expect(() => validateDashboardFeed(invalid)).toThrow(/status/);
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

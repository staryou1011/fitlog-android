import { DEFAULT_PLAN } from '../src/data/defaultPlan';
import { createWorkoutSession, groupPyramidSets } from '../src/db/database';
import { buildWorkoutLog } from '../src/services/logExport';
import { parseWorkoutPlan } from '../src/services/planImport';
import { correctRest, readRest, recordRest, startRest } from '../src/services/restTimer';
import type { WorkoutPlanV1 } from '../src/types/workout';

function planCopy(): WorkoutPlanV1 {
  return JSON.parse(JSON.stringify(DEFAULT_PLAN)) as WorkoutPlanV1;
}

describe('workout-plan.v1', () => {
  test('accepts the bundled four-day rotation and files with a UTF-8 BOM', () => {
    const plan = parseWorkoutPlan('\uFEFF' + JSON.stringify(DEFAULT_PLAN));
    expect(plan.days.map((day) => day.day_type)).toEqual(['推', '拉', '腿', '休']);
    expect(plan.days[0].exercises[0].working_sets).toHaveLength(8);
    expect(plan.days[2].exercises[2].alternatives?.[0].name).toBe('仰卧反向卷腹');
    expect(plan.days[3].exercises).toEqual([]);
  });

  test('reports invalid JSON, schema versions and unknown fields', () => {
    expect(() => parseWorkoutPlan('{broken')).toThrow(/JSON 格式错误/);
    expect(() => parseWorkoutPlan(JSON.stringify({ ...DEFAULT_PLAN, schema_version: 'v2' }))).toThrow(/schema_version/);
    expect(() => parseWorkoutPlan(JSON.stringify({ ...DEFAULT_PLAN, cycle_notes: 'typo' }))).toThrow(/cycle_notes.*未知字段/);
  });

  test('checks nested enum values and required nullable properties', () => {
    const changed = JSON.stringify(DEFAULT_PLAN).replace('"load_basis":"杠铃总重"', '"load_basis":"每手"');
    expect(() => parseWorkoutPlan(changed)).toThrow(/days\[0\].exercises\[0\].load_basis/);
    const plan = planCopy();
    Reflect.deleteProperty(plan.days[0].exercises[0].working_sets[0], 'target_weight_kg');
    expect(() => parseWorkoutPlan(JSON.stringify(plan))).toThrow(/target_weight_kg.*缺少/);
  });

  test('checks dates, ordered numeric ranges, non-negative seconds and unique indices', () => {
    const plan = planCopy();
    plan.created_at = '2026-02-30T12:00:00+08:00';
    expect(() => parseWorkoutPlan(JSON.stringify(plan))).toThrow(/created_at.*日历日期无效/);
    plan.created_at = DEFAULT_PLAN.created_at;
    const exercise = plan.days[0].exercises[0];
    exercise.recommended_rest_range_sec = [180, 120];
    expect(() => parseWorkoutPlan(JSON.stringify(plan))).toThrow(/recommended_rest_range_sec.*最小值/);
    exercise.recommended_rest_range_sec = null;
    exercise.recommended_rest_sec = -1;
    expect(() => parseWorkoutPlan(JSON.stringify(plan))).toThrow(/recommended_rest_sec.*整数/);
    exercise.recommended_rest_sec = 90;
    exercise.working_sets[1].set_index = exercise.working_sets[0].set_index;
    expect(() => parseWorkoutPlan(JSON.stringify(plan))).toThrow(/set_index.*重复/);
  });
});

describe('倒金字塔', () => {
  test('groups eight working sets into four ordered pairs', () => {
    const sets = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(groupPyramidSets(sets)).toEqual([[1, 2], [3, 4], [5, 6], [7, 8]]);
    expect(sets).toHaveLength(8);
  });

  test('keeps a final single set and handles an empty workout', () => {
    expect(groupPyramidSets([1, 2, 3])).toEqual([[1, 2], [3]]);
    expect(groupPyramidSets([])).toEqual([]);
  });
});

describe('wall-clock rest timer', () => {
  test('resumes from persisted wall time without background ticks', () => {
    const startedAt = 1_800_000_000_000;
    const rest = startRest(90, startedAt);
    expect(readRest(null, startedAt)).toEqual({ phase: 'Idle' });
    expect(readRest(rest, startedAt + 89499)).toMatchObject({ phase: 'Countdown', remainingSec: 1, elapsedSec: 89 });
    const restored = JSON.parse(JSON.stringify(rest)) as typeof rest;
    expect(readRest(restored, startedAt + 90000)).toMatchObject({ phase: 'Overtime', overtimeSec: 0, remainingSec: 0 });
    expect(readRest(restored, startedAt + 147600)).toMatchObject({ phase: 'Overtime', overtimeSec: 57, elapsedSec: 147 });
    const record = recordRest(restored, startedAt + 147600);
    expect(record).toMatchObject({ phase: 'Recorded', actualSec: 147, deltaSec: 57 });
    expect(readRest(record, startedAt + 600000)).toEqual(record);
  });

  test('keeps signed deltas, clamps a negative wall interval and supports manual correction', () => {
    const rest = startRest(120, 1000);
    expect(recordRest(rest, 90000)).toMatchObject({ actualSec: 89, deltaSec: -31 });
    expect(recordRest(rest, 999).actualSec).toBe(0);
    expect(correctRest(128, 120)).toEqual({ actualSec: 128, deltaSec: 8 });
    expect(correctRest(44, null)).toEqual({ actualSec: 44, deltaSec: null });
    expect(() => correctRest(2.5, 120)).toThrow(RangeError);
  });
});

describe('workout-log.v1', () => {
  test('includes the exact public schema, completed and unfinished sets, and cardio', () => {
    const started = new Date(2026, 11, 24, 23, 55);
    const session = createWorkoutSession(DEFAULT_PLAN.days[0], 'sess_42', DEFAULT_PLAN.plan_id, started);
    session.ended_at = new Date(started.getTime() + 12.5 * 60_000).toISOString();
    session.device_active_kcal = 112;
    session.session_notes = '收尾备注';
    session.cardio.push({ activity: '单车', duration_min: 6, intensity: '轻松', device_active_kcal: null, note: null });
    const [warmup, first, skipped, untouched] = session.exercises[0].sets;
    Object.assign(first.log, {
      completed: true, actual_weight_kg: 20, actual_reps: 7, rir: 1, form_stable: true,
      rest_before_recommended_sec: 120, rest_before_actual_sec: 137, rest_before_delta_sec: 17,
      completed_at: new Date(started.getTime() + 180_000).toISOString(), note: '收紧肩胛',
    });
    skipped.log.skipped_reason = '训练时跳过';

    const exportData = buildWorkoutLog(session);
    expect(Object.keys(exportData).sort()).toEqual([
      'schema_version', 'session_id', 'source_plan_id', 'date', 'timezone', 'round', 'day_type', 'started_at',
      'ended_at', 'duration_min', 'device_active_kcal', 'session_notes', 'exercises', 'cardio',
    ].sort());
    expect(exportData).toMatchObject({
      schema_version: 'workout-log.v1', session_id: 'sess_42', source_plan_id: DEFAULT_PLAN.plan_id,
      date: '2026-12-24', timezone: expect.any(String), round: 1, day_type: '推', started_at: started.toISOString(),
      ended_at: session.ended_at, duration_min: 12.5, device_active_kcal: 112, session_notes: '收尾备注',
      cardio: [{ activity: '单车', duration_min: 6, intensity: '轻松', device_active_kcal: null, note: null }],
    });
    const [bench] = exportData.exercises;
    expect(Object.keys(bench).sort()).toEqual(['exercise_id', 'name', 'grip', 'mode', 'load_basis', 'sets'].sort());
    expect(bench.sets).toHaveLength(9);
    expect(bench.sets[0]).toEqual(warmup.log);
    expect(bench.sets[1]).toEqual({
      set_type: '工作组', set_index: 1, completed: true, skipped_reason: null,
      planned_weight_kg: 20, planned_reps: 8, actual_weight_kg: 20, actual_reps: 7,
      rir: 1, form_stable: true, rest_before_recommended_sec: 120, rest_before_actual_sec: 137,
      rest_before_delta_sec: 17, completed_at: first.log.completed_at, note: '收紧肩胛',
    });
    expect(bench.sets[2]).toMatchObject({ completed: false, skipped_reason: '训练时跳过', actual_reps: null });
    expect(bench.sets[3]).toEqual(untouched.log);
    expect(bench.sets[3]).toMatchObject({ completed: false, skipped_reason: null, completed_at: null, actual_weight_kg: null });
    expect(buildWorkoutLog(session).session_id).toBe(exportData.session_id);
  });

  test('requires a finished session and exports rest days and free sessions', () => {
    const session = createWorkoutSession(DEFAULT_PLAN.days[3], 'sess_free', null);
    expect(() => buildWorkoutLog(session)).toThrow(/先结束训练/);
    session.ended_at = session.started_at;
    expect(buildWorkoutLog(session)).toMatchObject({
      session_id: 'sess_free', source_plan_id: null, day_type: '休', duration_min: 0, exercises: [], cardio: [],
    });
  });
});

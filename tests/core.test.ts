import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_PLAN } from '../src/data/defaultPlan';
import { createWorkoutSession, groupPyramidSets } from '../src/db/database';
import { moveExercise } from '../src/services/exerciseOrder';
import { buildWorkoutLog } from '../src/services/logExport';
import { parseTargetReps, parseWorkoutPlan } from '../src/services/planImport';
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

describe('exercise order', () => {
  test('ignores missing keys and moves past either end, including empty and single-item workouts', () => {
    const session = createWorkoutSession(DEFAULT_PLAN.days[0], 'bounds', null);
    const [first] = session.exercises;
    const last = session.exercises[session.exercises.length - 1];
    expect(moveExercise(session, first.key, -1)).toBe(session);
    expect(moveExercise(session, last.key, 1)).toBe(session);
    expect(moveExercise(session, 'removed', 1)).toBe(session);
    const single = { exercises: [first] };
    expect(moveExercise(single, first.key, -1)).toBe(single);
    expect(moveExercise(single, first.key, 1)).toBe(single);
    expect(moveExercise({ exercises: [] }, first.key, 1).exercises).toEqual([]);
  });

  test('moves by instance key without swapping drafts between repeated exercises or changing rest', () => {
    const day = DEFAULT_PLAN.days[0];
    const exercise = day.exercises[0];
    const session = createWorkoutSession({ ...day, exercises: [exercise, { ...exercise, order: 2 }] }, 'repeat', null);
    const [first, second] = session.exercises;
    first.sets[0].log.completed = true;
    session.activeRest = { ...startRest(90), completedSetKey: first.sets[0].key };
    Object.assign(second.sets[0].log, { actual_weight_kg: 15.5, actual_reps: 9, note: '草稿' });
    const moved = moveExercise(session, first.key, 1);
    expect(session.exercises[0]).toBe(first);
    expect(moved.exercises[0]).toBe(second);
    expect(moved.exercises[1]).toBe(first);
    expect(moved.activeRest).toBe(session.activeRest);
    expect(moveExercise(moved, first.key, -1)).toEqual(session);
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

describe('plan editor fields', () => {
  test('accepts named plans with expanded day types and round metadata in exported JSON', () => {
    const plan = { ...planCopy(), name: '全身力量训练', round: 3 };
    plan.days[0] = { ...plan.days[0], day_type: '全身', round: 3 };
    expect(parseWorkoutPlan(JSON.stringify(plan))).toEqual(plan);
  });

  test('accepts integer and range targets and rejects invalid entries', () => {
    expect(parseTargetReps('8')).toEqual({ target_reps: 8, target_reps_range: null });
    expect(parseTargetReps('8 – 12')).toEqual({ target_reps: null, target_reps_range: [8, 12] });
    expect(parseTargetReps('')).toEqual({ target_reps: null, target_reps_range: null });
    expect(() => parseTargetReps('12-8')).toThrow(/目标次数/);
    expect(() => parseTargetReps('0')).toThrow(/目标次数/);
  });
});

type Binding = string | number | null;
type DatabaseModule = typeof import('../src/db/database');

// Exercise the production SQL on SQLite where node:sqlite is available.
// The release workflow also runs this suite on Node 20, which lacks that module.
const nativeSqlite = process.getBuiltinModule?.('node:sqlite');
const describeSqlite = nativeSqlite ? describe : describe.skip;

describeSqlite('FitLog SQLite CRUD', () => {
  let sql: DatabaseSync;
  let db: DatabaseModule;

  beforeEach(async () => {
    sql = new nativeSqlite!.DatabaseSync(':memory:');
    jest.resetModules();
    jest.doMock('expo-sqlite', () => ({
      openDatabaseAsync: async () => ({
        execAsync: async (query: string) => sql.exec(query),
        getFirstAsync: async (query: string, ...parameters: Binding[]) => sql.prepare(query).get(...parameters) ?? null,
        getAllAsync: async (query: string, ...parameters: Binding[]) => sql.prepare(query).all(...parameters),
        runAsync: async (query: string, ...parameters: Binding[]) => {
          const result = sql.prepare(query).run(...parameters);
          return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
        },
        closeAsync: async () => sql.close(),
        withTransactionAsync: async (perform: () => Promise<void>) => {
          sql.exec('BEGIN');
          try {
            await perform();
            sql.exec('COMMIT');
          } catch (reason) {
            sql.exec('ROLLBACK');
            throw reason;
          }
        },
      }),
    }));
    db = await import('../src/db/database');
    await db.initializeDatabase();
  });

  afterEach(() => {
    delete globalThis.__FITLOG_EXERCISE_STORE__;
    sql.close();
  });

  function newPlan(id: string, created_at = '2026-12-25T12:00:00Z'): WorkoutPlanV1 {
    return { ...planCopy(), plan_id: id, name: id, created_at, round: 2 };
  }

  test('creates an inactive plan, edits its days and exercises, and persists explicit activation', async () => {
    const created = newPlan('custom-plan');
    await db.createPlan(created);
    expect(await db.listPlans()).toEqual([
      { plan: created, isFree: false, isActive: false },
      { plan: DEFAULT_PLAN, isFree: false, isActive: true },
    ]);
    await expect(db.createPlan(created)).rejects.toThrow(/已存在/);
    await expect(db.setActivePlan('missing')).rejects.toThrow(/找不到/);
    await db.setActivePlan(created.plan_id);
    const edited = {
      ...created, name: '更新后的计划', days: [{
        ...created.days[0], title: '更新后的训练日', day_type: '上肢' as const,
        exercises: created.days[0].exercises.slice(1).map((exercise, i) => ({ ...exercise, order: i + 1 })),
      }],
    };
    await db.savePlan(edited);
    expect((await db.listPlans()).find(({ isActive }) => isActive)?.plan).toEqual(edited);
    expect(sql.prepare('SELECT COUNT(*) AS n FROM plan_days WHERE plan_id = ?').get(created.plan_id)?.n).toBe(1);
    expect(sql.prepare('SELECT COUNT(*) AS n FROM plan_exercises WHERE plan_id = ?').get(created.plan_id)?.n)
      .toBe(edited.days[0].exercises.length);
    const active = await db.startWorkout(edited.plan_id, edited.days[0].day_id);
    expect(active.title).toBe(edited.days[0].title);
    expect(active.exercises.map(({ exercise_id }) => exercise_id))
      .toEqual(edited.days[0].exercises.map(({ exercise_id }) => exercise_id));
  });

  test('saves the edited order in a plan and a single-day template, including its calendar snapshot', async () => {
    const plan = newPlan('reordered');
    await db.createPlan(plan);
    const [day] = plan.days;
    const template = (await db.listDayTemplates()).find((item) =>
      item.source_plan_id === plan.plan_id && item.source_day_id === day.day_id)!;
    const draft = { exercises: day.exercises.map((exercise) => ({ key: String(exercise.order), exercise })) };
    const moved = moveExercise(draft, draft.exercises[0].key, 1);
    const exercises = moved.exercises.map(({ exercise }, position) => ({ ...exercise, order: position + 1 }));
    const edited = { ...day, exercises };
    await db.savePlan({ ...plan, days: [edited] });
    expect((await db.listPlans()).find((item) => item.plan.plan_id === plan.plan_id)?.plan.days).toEqual([edited]);
    await db.saveDayTemplate({ ...template, day: edited });
    expect((await db.listDayTemplates()).find((item) => item.template_id === template.template_id)?.day).toEqual(edited);
    const date = '2026-01-15';
    await db.setCalendarAssignment(date, 'template', template.template_id);
    const { planned } = await db.getDashboardDayWorkouts(date, null, false);
    const started = await db.startWorkout(planned!.planId, planned!.day.day_id, date);
    expect(started.exercises.map(({ exercise_id }) => exercise_id)).toEqual([
      day.exercises[1].exercise_id, day.exercises[0].exercise_id, day.exercises[2].exercise_id,
    ]);
  });

  test('rolls back a partial plan update and keeps the existing selection', async () => {
    const created = newPlan('editable');
    await db.savePlan(created, true);
    await expect(db.savePlan({ ...created, name: '无效', days: [created.days[0], created.days[0]] }, true)).rejects.toThrow();
    expect((await db.listPlans()).find(({ isActive }) => isActive)?.plan).toEqual(created);
  });

  test('falls back to the newest remaining plan and protects the last plan under queued deletes', async () => {
    const older = newPlan('older', '2026-12-27T12:00:00Z');
    const newer = newPlan('newer', '2026-12-28T12:00:00Z');
    await db.createPlan(older, true);
    await db.createPlan(newer);
    const existingSession = await db.startWorkout(older.plan_id, older.days[0].day_id);
    await db.deletePlan(older.plan_id);
    expect((await db.listPlans()).find(({ isActive }) => isActive)?.plan.plan_id).toBe(newer.plan_id);
    expect(await db.getWorkoutSession(existingSession.session_id)).toEqual(existingSession);
    expect(sql.prepare('SELECT COUNT(*) AS n FROM plan_exercises WHERE plan_id = ?').get(older.plan_id)?.n).toBe(0);
    const results = await Promise.allSettled([db.deletePlan(DEFAULT_PLAN.plan_id), db.deletePlan(newer.plan_id)]);
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
    await expect(db.deletePlan(newer.plan_id)).rejects.toThrow(/至少保留一份/);
    expect(await db.listPlans()).toEqual([{ plan: newer, isFree: false, isActive: true }]);
  });

  test('removes unfinished and completed workouts with their set rows and updates history stats', async () => {
    const [day] = DEFAULT_PLAN.days;
    const active = await db.startWorkout(DEFAULT_PLAN.plan_id, day.day_id);
    expect(await db.getActiveWorkout()).toEqual(active);
    await db.deleteWorkoutSession(active.session_id);
    expect(await db.getActiveWorkout()).toBeNull();
    expect(sql.prepare('SELECT COUNT(*) AS n FROM set_logs WHERE session_id = ?').get(active.session_id)?.n).toBe(0);
    await expect(db.saveWorkoutSession(active)).rejects.toThrow(/记录不存在/);

    const completed = await db.startWorkout(DEFAULT_PLAN.plan_id, day.day_id);
    completed.ended_at = new Date().toISOString();
    const working = completed.exercises[0].sets.find(({ log }) => log.set_type === '工作组')!;
    Object.assign(working.log, { completed: true, actual_weight_kg: 25, actual_reps: 8 });
    await db.saveWorkoutSession(completed);
    const history = await db.listWorkoutHistory();
    expect(history[0]).toMatchObject({
      session_id: completed.session_id, workingSets: 1, completedSets: 1, volumeKg: 200,
      totalSets: completed.exercises.flatMap(({ sets }) => sets).length,
    });
    expect(db.summarizeHistory(history)).toEqual({ total: 1, recent: 1, workingSets: 1 });
    await db.deleteWorkoutSession(completed.session_id);
    expect(await db.getWorkoutSession(completed.session_id)).toBeNull();
    expect(db.summarizeHistory(await db.listWorkoutHistory())).toEqual({ total: 0, recent: 0, workingSets: 0 });
    expect(sql.prepare('SELECT COUNT(*) AS n FROM set_logs').get()?.n).toBe(0);
  });

  test('keeps bodyweight history as reps without zero kilogram capacity', async () => {
    const [day] = DEFAULT_PLAN.days;
    const session = await db.startWorkout(DEFAULT_PLAN.plan_id, day.day_id);
    const exercise = session.exercises[0];
    exercise.load_basis = '自重';
    exercise.load_type = 'bodyweight';
    const working = exercise.sets.find(({ log }) => log.set_type === '工作组')!;
    Object.assign(working.log, { completed: true, actual_reps: 12, actual_weight_kg: null, load_type: 'bodyweight' });
    session.ended_at = new Date().toISOString();
    await db.saveWorkoutSession(session);
    const [history] = await db.listWorkoutHistory();
    expect(history).toMatchObject({ bodyweightReps: 12, bodyweightSets: 1, volumeKg: 0, bodyweightPlusVolumeKg: 0 });
  });

  test('marks a cloud upload pending after correcting a historical rest', async () => {
    const session = await db.startWorkout(DEFAULT_PLAN.plan_id, DEFAULT_PLAN.days[0].day_id);
    session.ended_at = new Date().toISOString();
    await db.saveWorkoutSession(session);
    const exercise = session.exercises[0];
    const set = exercise.sets.find(({ log }) => log.set_type === '\u5de5\u4f5c\u7ec4')!;
    await db.saveCloudUpload({
      session_id: session.session_id, path: 'inbox/workouts/test.json', payload_hash: 'hash', status: 'uploaded',
      remote_sha: 'remote-sha', attempts: 1, last_error: null, updated_at: new Date().toISOString(),
    });
    await db.correctHistoricalRest(session.session_id, exercise.key, set.key, 95);
    await expect(db.getCloudUpload(session.session_id)).resolves.toMatchObject({ status: 'pending', remote_sha: null });
  });

  test('edits and deletes custom exercises in SQLite and a connected fallback store', async () => {
    const copy = new Map<string, { id: string }>();
    globalThis.__FITLOG_EXERCISE_STORE__ = {
      save: async (exercise) => { copy.set(exercise.id, exercise); },
      remove: async (id) => { copy.delete(id); },
    };
    const item = { id: 'custom_test', name: '自制拉力训练' };
    await db.saveCustomExercise(item);
    const edited = { ...item, name: '自制绳索训练' };
    await db.saveCustomExercise(edited);
    expect(await db.listCustomExercises()).toEqual([edited]);
    expect(copy.get(item.id)).toEqual(edited);
    const builtInId = DEFAULT_PLAN.days[0].exercises[0].exercise_id;
    await expect(db.saveCustomExercise({ id: builtInId })).rejects.toThrow(/内置动作/);
    await expect(db.deleteCustomExercise(builtInId)).rejects.toThrow(/内置动作/);
    await db.deleteCustomExercise(item.id);
    expect(await db.listCustomExercises()).toEqual([]);
    expect(copy.has(item.id)).toBe(false);
  });

  test('leaves the SQLite custom exercise intact after a failed fallback delete', async () => {
    const item = { id: 'custom_retry', name: '自定义' };
    await db.saveCustomExercise(item);
    globalThis.__FITLOG_EXERCISE_STORE__ = { remove: async () => { throw new Error('文件无法删除'); } };
    await expect(db.deleteCustomExercise(item.id)).rejects.toThrow(/文件无法删除/);
    expect(await db.listCustomExercises()).toEqual([item]);
    delete globalThis.__FITLOG_EXERCISE_STORE__;
    await db.deleteCustomExercise(item.id);
    expect(await db.listCustomExercises()).toEqual([]);
  });

  test('persists physical set and exercise removal and exports a valid log with a rebuilt set', async () => {
    const [day] = DEFAULT_PLAN.days;
    let session = await db.startWorkout(DEFAULT_PLAN.plan_id, day.day_id);
    const [first, second] = session.exercises;
    const removed = first.sets[0];
    removed.log.completed = true;
    session.activeRest = { completedSetKey: removed.key, ...startRest(90) };
    await db.saveWorkoutSession(session);
    session = db.removeWorkoutItem(session, first.key, removed.key);
    expect(session.activeRest).toBeNull();
    session = db.removeWorkoutItem(session, second.key);
    await db.saveWorkoutSession(session);
    const reopened = await db.getActiveWorkout();
    expect(reopened).toEqual(session);
    expect(reopened?.exercises[0].sets.some(({ key }) => key === removed.key)).toBe(false);
    expect(reopened?.exercises.some(({ key }) => key === second.key)).toBe(false);
    expect(sql.prepare('SELECT COUNT(*) AS n FROM set_logs WHERE exercise_key = ?').get(second.key)?.n).toBe(0);

    for (const set of session.exercises[0].sets) session = db.removeWorkoutItem(session, first.key, set.key);
    expect(session.exercises[0].sets).toEqual([]);
    await db.saveWorkoutSession(session);
    session = (await db.getActiveWorkout())!;
    session.exercises[0].sets.push(db.createSessionSet('rebuilt', '工作组', {
      set_index: 1, target_weight_kg: 25, target_reps: 8,
    }));
    session.ended_at = new Date().toISOString();
    await db.saveWorkoutSession(session);
    const finished = (await db.getWorkoutSession(session.session_id))!;
    const json = JSON.parse(JSON.stringify(buildWorkoutLog(finished)));
    expect(json).toMatchObject({
      schema_version: 'workout-log.v1', session_id: session.session_id,
      exercises: [{ exercise_id: first.exercise_id, sets: [{
        set_index: 1, set_type: '工作组', planned_weight_kg: 25, planned_reps: 8,
      }] }, ...finished.exercises.slice(1).map(({ exercise_id }) => ({ exercise_id }))],
    });
    expect(json.exercises.some(({ exercise_id }: { exercise_id: string }) => exercise_id === second.exercise_id)).toBe(false);
  });
});

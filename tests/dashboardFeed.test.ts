import { randomUUID } from 'node:crypto';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import {
  clearDashboardCache, createBlankDay, createSessionExercise, createWorkoutSession, deleteDayTemplate, deletePlan, deleteWorkoutSession, getActiveWorkout,
  getDashboardCalendarWorkouts, getDashboardDays, getDashboardDayWorkouts, getDailySteps, getCloudUpload,
  listCloudUploads, saveCloudUpload, saveDailySteps,
  getCalendarAssignment, getDashboardSyncInfo, getWorkoutSession, initializeDatabase, listDayTemplates, listPlans,
  removeCalendarAssignment, saveDashboardFeed, saveDayTemplate, savePlan, saveWorkoutSession, setCalendarAssignment, deferCalendarAssignment, startWorkout,
} from '../src/db/database';
import { DEFAULT_PLAN } from '../src/data/defaultPlan';
import { previewEntries } from '../src/data/dashboardPreview';
import { calendarDates, isDashboardDate, localDateKey, moveDashboardDate, moveDashboardMonth } from '../src/services/dashboardDates';
import {
  configureDashboard, dashboardEndpoint, fetchDashboardFeed, importDashboardFeed, parseDashboardFeed, readConfiguredGitHubToken,
  refreshDashboardFeed, restoreDashboardPreview,
} from '../src/services/dashboardFeed';
import { calendarTraining, macroShares, mergeDashboardTraining, nutritionWithSwaps } from '../src/services/dashboardView';
import { moveExercise } from '../src/services/exerciseOrder';
import { uploadWorkoutLog } from '../src/services/githubWorkoutUpload';
import { buildActivityLog } from '../src/services/steps';
import { getTrendSnapshot } from '../src/services/trends';
import { buildWorkoutLog } from '../src/services/logExport';
import { startRest } from '../src/services/restTimer';
import type { DashboardFeedV1, DashboardSource } from '../src/types/dashboardFeed';

let mockSqlite: Database;
const mockSecrets = new Map<string, string>();

function readRows(sql: string, params: SqlValue[]) {
  const query = mockSqlite.prepare(sql, params);
  try {
    const rows = [];
    while (query.step()) rows.push(query.getAsObject());
    return rows;
  } finally {
    query.free();
  }
}

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql: string) => { mockSqlite.run(sql); },
    getFirstAsync: async (sql: string, ...params: SqlValue[]) => readRows(sql, params)[0] ?? null,
    getAllAsync: async (sql: string, ...params: SqlValue[]) => readRows(sql, params),
    runAsync: async (sql: string, ...params: SqlValue[]) => {
      mockSqlite.run(sql, params);
      return { changes: mockSqlite.getRowsModified() };
    },
    withTransactionAsync: async (fn: () => Promise<void>) => {
      mockSqlite.run('BEGIN');
      try {
        await fn();
        mockSqlite.run('COMMIT');
      } catch (error) {
        mockSqlite.run('ROLLBACK');
        throw error;
      }
    },
    closeAsync: async () => { mockSqlite.close(); },
  }),
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockSecrets.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { mockSecrets.set(key, value); },
  deleteItemAsync: async (key: string) => { mockSecrets.delete(key); },
}));

const date = '2024-02-29';
const previous = '2024-02-28';
const sampleDay = previewEntries(date)[0];
const sample: DashboardFeedV1 = {
  schema_version: 'dashboard-feed.v1',
  feed_id: 'test-dashboard',
  generated_at: '2024-02-29T09:25:00+08:00',
  coach_note: '测试面板',
  days: { [date]: sampleDay },
};
const source: DashboardSource = {
  mode: 'url', url: 'https://example.test/feed.json', repo: '', branch: '', path: '', autoSync: true,
};

function response(body: unknown, { status = 200, etag = 'W/"response"', url }: {
  status?: number; etag?: string; url?: string;
} = {}) {
  return {
    status, ok: status >= 200 && status < 300, url,
    headers: { get: (name: string) => name === 'etag' ? etag : null },
    text: jest.fn(async () => JSON.stringify(body)),
  };
}

describe('dashboard-feed.v1 schema', () => {
  test('accepts activity-only entries and validates optional step fields without fabricating energy', () => {
    const data = { steps: 0, steps_source: 'manual', steps_updated_at: '2024-02-29T09:25:00Z' };
    const wrap = (activity: unknown) => JSON.stringify({ ...sample, days: { [date]: { date, actual_activity: activity } } });
    expect(parseDashboardFeed(wrap(data)).days[date]).toEqual({ date, actual_activity: data });
    expect(parseDashboardFeed(wrap({ steps: null })).days[date].actual_activity?.steps).toBeNull();
    for (const bad of [{ steps: -1 }, { steps: 1.5 }, { steps: '0' }, { steps_updated_at: 'today' }]) {
      expect(() => parseDashboardFeed(wrap(bad))).toThrow('actual_activity');
    }
  });

  test('round-trips a UTF-8 feed and accepts omitted or nullable optional fields', () => {
    expect(parseDashboardFeed('\uFEFF' + JSON.stringify(sample))).toEqual(sample);
    const minimal = { ...sample, coach_note: null, days: { [date]: { date, nutrition: null } } };
    expect(parseDashboardFeed(JSON.stringify(minimal))).toEqual(minimal);
    expect(parseDashboardFeed(JSON.stringify({ ...sample, days: {} })).days).toEqual({});
  });

  test('accepts an explicitly empty synced plan and forward-compatible plan metadata', () => {
    const withNull = { ...sample, synced_plan: null, synced_plan_version: null };
    expect(parseDashboardFeed(JSON.stringify(withNull))).toMatchObject({ synced_plan: null, synced_plan_version: null });
    const withExtension = { ...sample, synced_plan: { ...DEFAULT_PLAN, future_metadata: { revision: 1 } } };
    expect(parseDashboardFeed(JSON.stringify(withExtension)).synced_plan?.plan_id).toBe(DEFAULT_PLAN.plan_id);
    expect(() => parseDashboardFeed(JSON.stringify({ ...sample, synced_plan: { ...DEFAULT_PLAN, days: [] } })))
      .toThrow('workout-plan.v1');
  });

  test.each([
    ['invalid JSON', '{'],
    ['unsupported version', JSON.stringify({ ...sample, schema_version: 'dashboard-feed.v2' })],
    ['invalid timestamp', JSON.stringify({ ...sample, generated_at: '2024-02-30T09:00:00Z' })],
    ['mismatched date', JSON.stringify({ ...sample, days: { [previous]: sampleDay } })],
    ['array instead of date map', JSON.stringify({ ...sample, days: [] })],
    ['negative nutrition', JSON.stringify({ ...sample, days: { [date]: {
      ...sampleDay, nutrition: { ...sampleDay.nutrition, target_kcal: -100 },
    } } })],
    ['wrong nested field type', JSON.stringify({ ...sample, days: { [date]: {
      ...sampleDay, nutrition: { ...sampleDay.nutrition, meals: [{ ...sampleDay.nutrition!.meals[0], items: ['rice'] }] },
    } } })],
  ])('rejects %s', (_, input) => {
    expect(() => parseDashboardFeed(input)).toThrow();
  });

  test('preserves missing logged amounts as null and keeps planned nutrition numeric', () => {
    const base = sampleDay.nutrition!;
    const logged = { kcal: 410, protein_g: null, carbs_g: null, fat_g: null, is_complete: false };
    function wrap(nutrition: unknown) {
      return JSON.stringify({ ...sample, days: { [date]: { ...sampleDay, nutrition } } });
    }
    expect(parseDashboardFeed(wrap({ ...base, logged_totals: logged })).days[date].nutrition?.logged_totals).toEqual(logged);
    const complete = { kcal: 410, protein_g: 30, carbs_g: 50, fat_g: 10 };
    expect(parseDashboardFeed(wrap({ ...base, logged_totals: complete })).days[date].nutrition?.logged_totals).toEqual(complete);
    expect(() => parseDashboardFeed(wrap({ ...base, planned_totals: { ...base.planned_totals, protein_g: null } }))).toThrow();
    expect(() => parseDashboardFeed(wrap({ ...base, logged_totals: { kcal: null } }))).toThrow();
    expect(parseDashboardFeed(wrap({ ...base, logged_totals: { ...logged, kcal: null } })).days[date].nutrition?.logged_totals?.kcal).toBeNull();
  });
  test('rejects an estimated deficit on an incomplete energy day', () => {
    const energy = {
      intake_kcal: 2000, diet_complete: true, baseline_tdee_kcal: 2200, strength_kcal: null,
      cardio_kcal: null, stairs_up_count: null, stairs_down_count: null, stairs_kcal: null,
      estimated_tdee_kcal: 2200, estimated_tdee_range_kcal: null, estimated_deficit_kcal: 200,
      status: 'deficit', morning_weight_kg: null, is_estimated: true, note: null,
    };
    const invalid = {
      ...sample,
      days: { [date]: { ...sampleDay, energy_balance: { ...energy, diet_complete: false, estimated_deficit_kcal: 120 } } },
    };
    expect(() => parseDashboardFeed(JSON.stringify(invalid))).toThrow('diet_complete=false');
  });
});

describe('feed transport', () => {
  test('fetches HTTPS JSON, with a caller-supplied bearer and ETag', async () => {
    const fetcher = jest.fn(async () => response(sample));
    const token = randomUUID();
    await expect(fetchDashboardFeed(dashboardEndpoint(source)!, { fetcher, token, etag: '"earlier"' }))
      .resolves.toEqual({ feed: sample, etag: 'W/"response"' });
    expect(fetcher).toHaveBeenCalledWith(source.url, expect.objectContaining({
      credentials: 'omit',
      headers: expect.objectContaining({ Accept: 'application/json', Authorization: 'Bearer ' + token, 'If-None-Match': '"earlier"' }),
    }));
  });

  test('accepts private LAN HTTP and protects the public HTTPS configuration', () => {
    expect(dashboardEndpoint({ ...source, url: 'http://192.168.0.12:8787/dashboard-feed.json' })?.protocol).toBe('http:');
    expect(dashboardEndpoint({ ...source, url: 'http://10.0.2.2:8787/dashboard-feed.json' })?.hostname).toBe('10.0.2.2');
    expect(() => dashboardEndpoint({ ...source, url: 'http://8.8.8.8/file' })).toThrow('HTTPS');
    expect(() => dashboardEndpoint({ ...source, url: 'ftp://example.test/file' })).toThrow();
    expect(() => dashboardEndpoint({ ...source, url: 'https://example.test@example.org/file' })).toThrow();
  });

  test.each(['raw', 'base64'])('reads GitHub Contents API %s and preserves Chinese text', async (encoding) => {
    const endpoint = dashboardEndpoint({ ...source, mode: 'github', repo: 'owner/repo', branch: 'feature/feed',
      path: 'weekly/营养计划.json' })!;
    const encoded = Buffer.from(JSON.stringify(sample), 'utf8').toString('base64').match(/.{1,60}/g)!.join('\n');
    const fetcher = jest.fn(async () => response(encoding === 'raw' ? sample : { encoding, content: encoded }));
    const token = randomUUID();
    await expect(fetchDashboardFeed(endpoint, { fetcher, token })).resolves.toHaveProperty('feed', sample);
    expect(fetcher).toHaveBeenCalledWith(
      'https://api.github.com/repos/owner/repo/contents/weekly/%E8%90%A5%E5%85%BB%E8%AE%A1%E5%88%92.json?ref=feature%2Ffeed',
      expect.objectContaining({ headers: expect.objectContaining({
        Accept: 'application/vnd.github.raw+json', Authorization: 'Bearer ' + token,
      }) }),
    );
  });

  test('handles ETags without reading a 304 body and reports HTTP failures', async () => {
    const notModified = response(null, { status: 304, etag: '"tag"' });
    await expect(fetchDashboardFeed(dashboardEndpoint(source)!, { etag: '"tag"', fetcher: async () => notModified }))
      .resolves.toEqual({ feed: null, etag: '"tag"' });
    expect(notModified.text).not.toHaveBeenCalled();
    await expect(fetchDashboardFeed(dashboardEndpoint(source)!, { fetcher: async () => response(null, { status: 403 }) }))
      .rejects.toThrow('访问权限');
    await expect(fetchDashboardFeed(dashboardEndpoint(source)!, { fetcher: async () => response(sample, {
      url: 'https://other.example.test/feed.json',
    }) })).rejects.toThrow('重定向');
  });

  test('times out a pending response body and aborts the request', async () => {
    let signal: AbortSignal | undefined;
    await expect(fetchDashboardFeed(dashboardEndpoint(source)!, {
      timeoutMs: 10,
      fetcher: async (_url, options) => {
        signal = options.signal;
        return { ...response(sample), text: () => new Promise<string>(() => {}) };
      },
    })).rejects.toThrow('超时');
    expect(signal?.aborted).toBe(true);
  });
});

describe('calendar and nutrition display', () => {
  test('aligns Monday–Sunday, including February leap day and the adjacent month', () => {
    const grid = calendarDates('2024-02');
    expect(grid.slice(0, 7)).toEqual([
      '2024-01-29', '2024-01-30', '2024-01-31', '2024-02-01', '2024-02-02', '2024-02-03', '2024-02-04',
    ]);
    expect(grid.slice(-7)).toEqual([
      '2024-02-26', '2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02', '2024-03-03',
    ]);
    expect(isDashboardDate('2025-02-29')).toBe(false);
    expect(calendarDates('2021-02')).toHaveLength(28);
    expect(calendarDates('2026-08')).toHaveLength(42);
    expect(moveDashboardDate('2024-03-01', -1)).toBe(date);
    expect(moveDashboardMonth('2026-12', 1)).toBe('2027-01');
  });

  test('recomputes the plan for meal swaps while preserving its baseline calibration', () => {
    const nutrition = sampleDay.nutrition!;
    const swapped = nutritionWithSwaps(nutrition, new Set([1]));
    expect(swapped).toEqual({ kcal: 1790, protein_g: 104, carbs_g: 218, fat_g: 56 });
    expect(macroShares(swapped).reduce((sum, share) => sum + share, 0)).toBe(100);
    expect(macroShares({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 })).toEqual([0, 0, 0]);
    expect(nutritionWithSwaps(nutrition, new Set())).toEqual(nutrition.planned_totals);
  });
});

describe('SQLite dashboard cache and upgrade', () => {
  const legacyWorkout = createWorkoutSession(
    DEFAULT_PLAN.days[0], 'legacy-workout', DEFAULT_PLAN.plan_id, new Date('2024-02-29T09:00:00Z'), date,
  );
  legacyWorkout.ended_at = '2024-02-29T09:30:00Z';
  const originalExercise = legacyWorkout.exercises[0];
  const originalSet = originalExercise.sets[0];
  originalSet.log.completed = true;

  beforeAll(async () => {
    const sqlite = await initSqlJs();
    mockSqlite = new sqlite.Database();
    mockSqlite.run(`
      PRAGMA user_version = 1;
      CREATE TABLE cloud_uploads (session_id TEXT PRIMARY KEY, path TEXT NOT NULL, payload_hash TEXT NOT NULL,
        status TEXT NOT NULL, remote_sha TEXT, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, updated_at TEXT NOT NULL);
      INSERT INTO cloud_uploads VALUES ('legacy', 'inbox/workouts/legacy.json', 'hash', 'uploaded', 'sha', 1, NULL, '2024-02-01');
      CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE workout_sessions (session_id TEXT PRIMARY KEY, started_at TEXT NOT NULL, ended_at TEXT, body TEXT NOT NULL);
      CREATE TABLE set_logs (session_id TEXT NOT NULL REFERENCES workout_sessions(session_id) ON DELETE CASCADE,
        exercise_key TEXT NOT NULL, position INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (session_id, exercise_key, position));
      INSERT INTO app_settings VALUES ('unrelated-preference', 'retained');
    `);
    mockSqlite.run('INSERT INTO workout_sessions VALUES (?, ?, ?, ?)', [
      legacyWorkout.session_id, legacyWorkout.started_at, legacyWorkout.ended_at,
      JSON.stringify({ ...legacyWorkout, exercises: legacyWorkout.exercises.map(({ sets, ...exercise }) => exercise) }),
    ]);
    mockSqlite.run('INSERT INTO set_logs VALUES (?, ?, ?, ?)', [legacyWorkout.session_id, originalExercise.key, 0, JSON.stringify(originalSet)]);
    await initializeDatabase();
  });

  beforeEach(async () => {
    await clearDashboardCache();
  });

  afterAll(() => mockSqlite?.close());

  test('preserves legacy sessions, completed sets, and unrelated settings during the additive migration', async () => {
    const record = await getWorkoutSession(legacyWorkout.session_id);
    expect(record?.exercises[0].sets[0]).toEqual(originalSet);
    expect(readRows('SELECT value FROM app_settings WHERE key = ?', ['unrelated-preference'])).toEqual([{ value: 'retained' }]);
    expect(readRows('PRAGMA user_version', [])).toEqual([{ user_version: 2 }]);
    expect(await getCloudUpload('legacy')).toMatchObject({ status: 'uploaded', remote_sha: 'sha', target: null });
    expect(await getDailySteps(date)).toEqual([]);
    expect(readRows("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('day_templates', 'day_template_exercises', 'calendar_assignments', 'cloud_uploads') ORDER BY name", [])).toEqual([
      { name: 'calendar_assignments' }, { name: 'cloud_uploads' }, { name: 'day_template_exercises' }, { name: 'day_templates' },
    ]);
    expect(await getDashboardCalendarWorkouts(date, date)).toMatchObject([{ day_id: legacyWorkout.day_id, ended_at: legacyWorkout.ended_at }]);
  });

  test('isolates activity from training, keeps pending edits across upload races and does not requeue unchanged days', async () => {
    const id = `activity:${date}`;
    await saveDailySteps([{ date, change: { health: 75 } }]);
    const initial = (await getDailySteps(date))[0];
    const log = buildActivityLog(initial)!;
    const queued = (await getCloudUpload(id))!;
    expect(queued).toMatchObject({ status: 'pending', path: `inbox/activity/${date}.json` });
    expect((await listCloudUploads()).some((item) => item.session_id === id)).toBe(false);
    expect(await listCloudUploads('pending')).toEqual([]);
    await saveDailySteps([{ date, change: { manual: 0 } }, { date, change: { health: 125 } }]);
    await saveCloudUpload({ ...queued, status: 'uploaded', remote_sha: 'sha', target: 'owner/repo:main' }, log);
    const pending = (await getCloudUpload(id))!;
    expect(pending).toMatchObject({ status: 'pending', remote_sha: 'sha' });
    const manual = (await getDailySteps(date))[0];
    expect(manual).toMatchObject({ hc_steps: 125, manual_steps: 0 });
    await saveCloudUpload({ ...pending, status: 'uploaded' }, buildActivityLog(manual)!);
    await saveDailySteps([{ date, change: { health: 135 } }]);
    expect((await getCloudUpload(id))?.status).toBe('uploaded');
    expect((await getDailySteps(date))[0].updated_at).toBe(manual.updated_at);
    await saveDashboardFeed({ ...sample, days: { [date]: { date, actual_activity: { steps: 300 } } } }, {});
    expect((await getTrendSnapshot(date, 7)).steps).toMatchObject({ count: 1, average: 0 });
    await saveDailySteps([{ date, change: { manual: null } }]);
    expect((await getTrendSnapshot(date, 7)).steps.average).toBe(135);
    await saveDailySteps([{ date, change: { health: null } }]);
    expect((await getTrendSnapshot(date, 7)).steps.average).toBe(300);
    expect(await getCloudUpload(id)).toBeNull();
    await clearDashboardCache();
    expect((await getTrendSnapshot(date, 7)).steps.average).toBeNull();
  });

  test('creates day templates and keeps manual calendar assignments above feed/default planning', async () => {
    const templates = await listDayTemplates();
    expect(templates.length).toBeGreaterThan(0);
    const template = templates[0];

    await setCalendarAssignment(date, 'template', template.template_id);
    expect(await getCalendarAssignment(date)).toMatchObject({
      assignment_type: 'template', template_id: template.template_id, source: 'manual',
    });
    expect(await getDashboardDayWorkouts(date, null, false)).toMatchObject({
      assignment: { assignment_type: 'template', source: 'manual' },
      planned: { planId: `calendar:${template.template_id}` },
    });
    await expect(startWorkout(`calendar:${template.template_id}`, template.day.day_id)).rejects.toThrow('需要训练日期');

    await setCalendarAssignment(date, 'rest');
    expect(await getDashboardDayWorkouts(date, null, false)).toMatchObject({
      assignment: { assignment_type: 'rest', source: 'manual' }, planned: null,
    });

    await setCalendarAssignment(date, 'template', template.template_id);
    await deferCalendarAssignment(date, previous);
    expect(await getCalendarAssignment(date)).toMatchObject({ assignment_type: 'clear', source: 'manual' });
    expect(await getCalendarAssignment(previous)).toMatchObject({
      assignment_type: 'template', template_id: template.template_id, source: 'manual',
    });
    await setCalendarAssignment(date, 'clear', null, 'default');
    await setCalendarAssignment(previous, 'clear', null, 'default');
    await setCalendarAssignment(date, 'template', template.template_id);
    await removeCalendarAssignment(date);
    expect(await getCalendarAssignment(date)).toBeNull();
    await deferCalendarAssignment(date, previous, { template_id: null, day_snapshot: DEFAULT_PLAN.days[0] });
    expect(await getCalendarAssignment(previous)).toMatchObject({
      assignment_type: 'template', template_id: expect.stringContaining('deferred:'),
      day_snapshot: expect.objectContaining({ day_id: expect.stringContaining(previous) }),
    });
    await removeCalendarAssignment(previous);
    await removeCalendarAssignment(date);
  });

  test('keeps edited and deleted templates stable across reseeding and excludes free days', async () => {
    const initial = (await listDayTemplates()).find((item) => item.is_builtin)!;
    await saveDayTemplate({ ...initial, name: '用户编辑后的模板' });
    await savePlan(DEFAULT_PLAN);
    expect((await listDayTemplates()).find((item) => item.template_id === initial.template_id)?.name)
      .toBe('用户编辑后的模板');

    const custom = { ...initial, template_id: 'custom:deleted-template', name: '待删除模板', is_builtin: false };
    await saveDayTemplate(custom);
    await deleteDayTemplate(custom.template_id);
    await savePlan(DEFAULT_PLAN);
    expect((await listDayTemplates()).some((item) => item.template_id === custom.template_id)).toBe(false);

    const free = await createBlankDay('自由训练', '休', 1);
    await savePlan(DEFAULT_PLAN);
    expect((await listDayTemplates()).some((item) => item.template_id.includes(free.planId))).toBe(false);
  });

  test('upserts by date, preserves dates outside payloads, and isolates cache clearing from workouts', async () => {
    await importDashboardFeed(JSON.stringify({ ...sample, days: { [date]: sampleDay, [previous]: { date: previous } } }));
    const updated = { ...sampleDay, training: { ...sampleDay.training!, title: '更新的推日' } };
    await importDashboardFeed(JSON.stringify({ ...sample, days: { [date]: updated } }));
    expect(await getDashboardDays(previous, date)).toEqual([{ date: previous }, updated]);
    expect(await getDashboardDays(date)).toEqual([updated]);
    expect(await getDashboardSyncInfo()).toMatchObject({ preview: false, count: 2 });
    await restoreDashboardPreview();
    expect(await getDashboardSyncInfo()).toMatchObject({ preview: true, count: 2 });
    await clearDashboardCache();
    expect(await getDashboardDays(previous, date)).toEqual([]);
    expect(await getWorkoutSession(legacyWorkout.session_id)).not.toBeNull();
  });

  test('keeps a late warm-up first across SQLite resume, completion, history, export and upload', async () => {
    const [day] = DEFAULT_PLAN.days;
    let session = await startWorkout(DEFAULT_PLAN.plan_id, day.day_id, '2024-03-01');
    const warmup = createSessionExercise({
      ...day.exercises[1], order: session.exercises.length + 1, exercise_id: 'pec_deck', name: '蝴蝶机热身',
    }, 'exercise:added');
    session.exercises.push(warmup);
    const completed = session.exercises[0].sets[0];
    completed.log.completed = true;
    session.activeRest = { ...startRest(90), completedSetKey: completed.key };
    await saveWorkoutSession(session);
    Object.assign(warmup.sets[0].log, { actual_weight_kg: 12.5, actual_reps: 8, note: '未完成' });
    const writes = [];
    for (let index = 0; index < day.exercises.length; index++) {
      session = moveExercise(session, warmup.key, -1);
      writes.push(saveWorkoutSession(session));
    }
    await Promise.all(writes);
    const expected = [warmup.exercise_id, ...day.exercises.map(({ exercise_id }) => exercise_id)];
    const resumed = (await getActiveWorkout())!;
    expect(resumed).toEqual(session);
    expect(resumed.exercises.map(({ exercise_id }) => exercise_id)).toEqual(expected);
    expect(resumed.exercises[0].sets[0].log).toMatchObject({ actual_weight_kg: 12.5, actual_reps: 8, note: '未完成' });
    expect(resumed.exercises[1].sets[0]).toEqual(completed);
    expect(await startWorkout(DEFAULT_PLAN.plan_id, day.day_id, session.date)).toEqual(resumed);

    await saveWorkoutSession({ ...resumed, activeRest: null, ended_at: new Date().toISOString() });
    expect(await getActiveWorkout()).toBeNull();
    const history = (await getWorkoutSession(session.session_id))!;
    expect(history.exercises).toEqual(resumed.exercises);
    const context = await getDashboardDayWorkouts(session.date, day.day_id, false);
    const merged = mergeDashboardTraining({
      day_id: day.day_id, day_type: day.day_type, title: day.title,
      exercises: day.exercises.map(({ exercise_id, name }) => ({ exercise_id, name, sets_summary: '3×8' })),
    }, context);
    expect(merged.status).toBe('completed');
    expect(merged.rows.map(({ actual }) => actual?.exercise_id)).toEqual(expected);
    expect(context.planned?.day).toEqual(day);
    const log = buildWorkoutLog(history);
    expect(log.schema_version).toBe('workout-log.v1');
    expect(log.exercises.map(({ exercise_id }) => exercise_id)).toEqual(expected);

    await configureDashboard({ ...source, mode: 'github', repo: 'owner/repo', branch: 'main', path: 'feed.json' }, randomUUID());
    const fetcher = jest.fn().mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ private: true, full_name: 'owner/repo' }) })
      .mockResolvedValueOnce({ status: 404 })
      .mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({}) });
    await uploadWorkoutLog(session.session_id, { fetcher });
    const put = JSON.parse(fetcher.mock.calls[2][1].body);
    expect(JSON.parse(Buffer.from(put.content, 'base64').toString('utf8'))).toEqual(log);
    await configureDashboard(source, '');
  });

  test('fuses a feed plan with actual local sets and provides the active local plan for starting workouts', async () => {
    const training = { ...sampleDay.training!, day_id: legacyWorkout.day_id,
      exercises: [{ exercise_id: originalExercise.exercise_id, name: '推举示例', sets_summary: '3×8' }] };
    const context = await getDashboardDayWorkouts(date, legacyWorkout.day_id, false);
    const model = mergeDashboardTraining(training, context);
    expect(model.status).toBe('completed');
    expect(model.rows[0].actual?.sets[0].log.completed).toBe(true);
    expect(model.planned?.day.day_id).toBe(legacyWorkout.day_id);
    expect(calendarTraining(training, await getDashboardCalendarWorkouts(date, date)))
      .toMatchObject({ type: '推', completed: true, active: false });
    const active = (await listPlans()).find((value) => value.isActive)!;
    const workout = await startWorkout(active.plan.plan_id, active.plan.days[1].day_id, previous);
    expect(workout.date).toBe(previous);
    const doing = await getDashboardDayWorkouts(previous, workout.day_id, false);
    expect(mergeDashboardTraining(undefined, doing)).toMatchObject({ status: 'active', session: { session_id: workout.session_id } });
    expect(await getDashboardDayWorkouts(localDateKey(), null, true)).toMatchObject({ hasActiveWorkout: true });
  });

  test('stores the credential separately, revalidates an ETag, and preserves data on connection or schema errors', async () => {
    const token = randomUUID();
    await configureDashboard(source, token);
    expect(JSON.stringify(readRows('SELECT * FROM app_settings', []))).not.toContain(token);
    expect([...mockSecrets.values()].join(' ')).toContain(token);
    await expect(refreshDashboardFeed({ fetcher: async () => response(sample) })).resolves.toMatch('同步成功');
    const fetcher = jest.fn(async () => response(null, { status: 304 }));
    await expect(refreshDashboardFeed({ fetcher })).resolves.toBe('面板已是最新');
    expect(fetcher).toHaveBeenCalledWith(source.url, expect.objectContaining({
      headers: expect.objectContaining({ 'If-None-Match': 'W/"response"', Authorization: 'Bearer ' + token }),
    }));
    await expect(refreshDashboardFeed({ fetcher: async () => { throw new TypeError('network'); } })).rejects.toThrow('连接失败');
    await expect(refreshDashboardFeed({ fetcher: async () => response({ ...sample, days: null }) })).rejects.toThrow('格式有误');
    expect(await getDashboardDays(date)).toEqual([sampleDay]);
    expect(await getDashboardSyncInfo()).toMatchObject({ count: 1, etag: 'W/"response"' });

    await configureDashboard({ ...source, url: 'https://next.example.test/feed', autoSync: false });
    expect([ ...mockSecrets.values() ]).toEqual([]);
    expect(await getDashboardSyncInfo()).toMatchObject({ etag: null });
    expect(await refreshDashboardFeed({ automatic: true, fetcher })).toBeNull();
    expect(await getDashboardDays(date)).toEqual([sampleDay]);
  });

  test('applies feed metadata updates and retains a prior coach note on partial updates', async () => {
    await saveDashboardFeed(sample, {});
    await saveDashboardFeed({ ...sample, coach_note: undefined, period_summary: null, days: {} }, {});
    expect(await getDashboardSyncInfo()).toMatchObject({ coachNote: sample.coach_note, period: null });
    await saveDashboardFeed({ ...sample, coach_note: null, days: {} }, {});
    expect(await getDashboardSyncInfo()).toMatchObject({ coachNote: null });
  });

  test('keeps cached feed generation time separate from sync checks and resets it when clearing cache', async () => {
    mockSqlite.run('INSERT OR REPLACE INTO app_settings VALUES (?, ?)', ['dashboard-sync', JSON.stringify({ preview: false })]);
    expect((await getDashboardSyncInfo()).feedGeneratedAt).toBeNull();
    await configureDashboard(source);
    await refreshDashboardFeed({ fetcher: async () => response(sample) });
    expect(await getDashboardSyncInfo()).toMatchObject({ feedGeneratedAt: sample.generated_at, lastSyncedAt: expect.any(String) });

    await refreshDashboardFeed({ fetcher: async () => response(null, { status: 304 }) });
    await expect(refreshDashboardFeed({ fetcher: async () => response(null, { status: 404 }) })).rejects.toThrow('HTTP 404');
    expect((await getDashboardSyncInfo()).feedGeneratedAt).toBe(sample.generated_at);

    const generated_at = '2024-02-29T10:55:00+08:00';
    await importDashboardFeed(JSON.stringify({ ...sample, generated_at }));
    expect((await getDashboardSyncInfo()).feedGeneratedAt).toBe(generated_at);
    await clearDashboardCache();
    expect((await getDashboardSyncInfo()).feedGeneratedAt).toBeNull();
  });

  test('does not reuse a non-GitHub credential for GitHub uploads', async () => {
    const token = randomUUID();
    await configureDashboard(source, token);
    await expect(readConfiguredGitHubToken()).resolves.toBeNull();
    await configureDashboard({ mode: 'github', repo: 'owner/repo', branch: 'main', path: 'dashboard-feed.json', url: '', autoSync: true }, token);
    await expect(readConfiguredGitHubToken()).resolves.toBe(token);
  });

  test('syncs a feed plan into the local library, binds matching dates, and preserves an active draft', async () => {
    const priorActive = await getActiveWorkout();
    if (priorActive) await deleteWorkoutSession(priorActive.session_id);
    const planId = `feed-plan-${randomUUID()}`;
    const plan = { ...DEFAULT_PLAN, plan_id: planId, created_at: '2024-02-29T09:25:00Z' };
    const planDay = plan.days[0];
    const synced = {
      ...sample,
      synced_plan: plan,
      synced_plan_version: '2024-02-29.1',
      days: { [date]: { date, training: { day_id: planDay.day_id, day_type: planDay.day_type, title: planDay.title, exercises: [] } } },
    } satisfies DashboardFeedV1;

    await saveDashboardFeed(synced, {});
    const template = (await listDayTemplates()).find((item) => item.template_id === `plan:${planId}:${planDay.day_id}`)!;
    expect(template.day.exercises[0].working_sets[0].target_weight_kg).toBe(planDay.exercises[0].working_sets[0].target_weight_kg);
    const context = await getDashboardDayWorkouts(date, planDay.day_id, false);
    expect(context.assignment).toMatchObject({ source: 'feed', template_id: template.template_id });
    expect(context.planned?.day.exercises[0].working_sets[0].target_weight_kg)
      .toBe(planDay.exercises[0].working_sets[0].target_weight_kg);

    const draft = await startWorkout(context.planned!.planId, context.planned!.day.day_id, date);
    draft.exercises[0].sets[0].log.actual_weight_kg = 42;
    await saveWorkoutSession(draft);
    const assignmentBefore = await getCalendarAssignment(date);
    await saveDashboardFeed(synced, {});
    expect(await getActiveWorkout()).toEqual(draft);
    expect(await getCalendarAssignment(date)).toEqual(assignmentBefore);
    await deleteWorkoutSession(draft.session_id);
  });

  test('keeps a manually edited synced template and manual calendar override across plan updates', async () => {
    const planId = `feed-plan-${randomUUID()}`;
    const plan = { ...DEFAULT_PLAN, plan_id: planId, created_at: '2024-02-29T09:25:00Z' };
    const planDay = plan.days[0];
    const feed = {
      ...sample,
      synced_plan: plan,
      synced_plan_version: 'v1',
      days: { [previous]: { date: previous, training: { template_day_id: planDay.day_id, day_type: planDay.day_type, title: planDay.title, exercises: [] } } },
    } satisfies DashboardFeedV1;
    await saveDashboardFeed(feed, {});
    const templateId = `plan:${planId}:${planDay.day_id}`;
    const template = (await listDayTemplates()).find((item) => item.template_id === templateId)!;
    await saveDayTemplate({ ...template, name: '用户手动模板', day: { ...template.day, title: '用户手动标题' } });
    const manualTemplate = (await listDayTemplates()).find((item) => item.template_id !== templateId)!;
    await setCalendarAssignment(previous, 'template', manualTemplate.template_id);
    const updated = {
      ...feed,
      synced_plan_version: 'v2',
      synced_plan: { ...plan, days: [{ ...planDay, title: '云端新标题' }, ...plan.days.slice(1)] },
    } satisfies DashboardFeedV1;
    await saveDashboardFeed(updated, {});
    expect((await listDayTemplates()).find((item) => item.template_id === templateId)?.name).toBe('用户手动模板');
    expect(await getCalendarAssignment(previous)).toMatchObject({ source: 'manual', template_id: manualTemplate.template_id });
  });

  test('preserves plan-day and exercise edits when a newer synced version arrives', async () => {
    const planId = `feed-plan-${randomUUID()}`;
    const plan = { ...DEFAULT_PLAN, plan_id: planId, created_at: '2024-02-29T09:25:00Z' };
    const day = plan.days[0];
    const feed = {
      ...sample, synced_plan: plan, synced_plan_version: 'v1',
      days: { [date]: { date, training: { day_id: day.day_id, day_type: day.day_type, title: day.title, exercises: [] } } },
    } satisfies DashboardFeedV1;
    await saveDashboardFeed(feed, {});
    const stored = (await listPlans()).find((item) => item.plan.plan_id === planId)!;
    const localDay = { ...stored.plan.days[0], title: '本地修改的日名称' };
    const localExercise = { ...localDay.exercises[0], name: '本地修改的动作', working_sets: localDay.exercises[0].working_sets.map((set, index) => index === 0 ? { ...set, target_weight_kg: 99 } : set) };
    mockSqlite.run('UPDATE plan_days SET body = ? WHERE plan_id = ? AND day_id = ?', [JSON.stringify({ ...localDay, exercises: undefined }), planId, day.day_id]);
    mockSqlite.run('UPDATE plan_exercises SET body = ? WHERE plan_id = ? AND day_id = ? AND position = ?', [JSON.stringify(localExercise), planId, day.day_id, localExercise.order]);
    const updated = {
      ...feed, synced_plan_version: 'v2',
      synced_plan: { ...plan, days: [{ ...day, title: '云端新名称' }, ...plan.days.slice(1)] },
    } satisfies DashboardFeedV1;
    await saveDashboardFeed(updated, {});
    const preserved = (await listPlans()).find((item) => item.plan.plan_id === planId)!;
    expect(preserved.plan.days[0].title).toBe('本地修改的日名称');
    expect(preserved.plan.days[0].exercises[0].name).toBe('本地修改的动作');
    expect(preserved.plan.days[0].exercises[0].working_sets[0].target_weight_kg).toBe(99);
  });

  test('matches a completed feed-calendar session through the synthetic snapshot day id', async () => {
    const priorActive = await getActiveWorkout();
    if (priorActive) await deleteWorkoutSession(priorActive.session_id);
    const planId = `feed-plan-${randomUUID()}`;
    const plan = { ...DEFAULT_PLAN, plan_id: planId, created_at: '2024-02-29T09:25:00Z' };
    const day = plan.days[0];
    const feed = {
      ...sample, synced_plan: plan, synced_plan_version: 'v1',
      days: { [date]: { date, training: { day_id: plan.days[1].day_id, template_day_id: day.day_id, day_type: day.day_type, title: day.title, exercises: [] } } },
    } satisfies DashboardFeedV1;
    await saveDashboardFeed(feed, {});
    const context = await getDashboardDayWorkouts(date, day.day_id, false);
    expect(context.planned?.day.title).toBe(day.title);
    expect(context.assignment?.template_id).toBe(`plan:${planId}:${day.day_id}`);
    const session = await startWorkout(context.planned!.planId, context.planned!.day.day_id, date);
    session.ended_at = '2024-02-29T10:00:00Z';
    await saveWorkoutSession(session);
    const merged = mergeDashboardTraining(feed.days[date].training, await getDashboardDayWorkouts(date, day.day_id, false));
    expect(merged.status).toBe('completed');
    expect(merged.session?.session_id).toBe(session.session_id);
    await deleteWorkoutSession(session.session_id);
  });

  test('removes stale feed assignments for rest or empty feeds and when clearing cache', async () => {
    const planId = `feed-plan-${randomUUID()}`;
    const plan = { ...DEFAULT_PLAN, plan_id: planId, created_at: '2024-02-29T09:25:00Z' };
    const day = plan.days[0];
    const feed = {
      ...sample, synced_plan: plan, synced_plan_version: 'v1',
      days: { [date]: { date, training: { day_id: day.day_id, day_type: day.day_type, title: day.title, exercises: [] } } },
    } satisfies DashboardFeedV1;
    await saveDashboardFeed(feed, {});
    expect(await getCalendarAssignment(date)).toMatchObject({ source: 'feed' });
    await saveDashboardFeed({ ...feed, synced_plan: null, days: { [date]: { date, training: null } } }, {});
    expect(await getCalendarAssignment(date)).toBeNull();
    await saveDashboardFeed(feed, {});
    expect(await getCalendarAssignment(date)).toMatchObject({ source: 'feed' });
    await clearDashboardCache();
    expect(await getCalendarAssignment(date)).toBeNull();
    const manualTemplate = (await listDayTemplates())[0];
    await setCalendarAssignment(previous, 'template', manualTemplate.template_id);
    await clearDashboardCache();
    expect(await getCalendarAssignment(previous)).toMatchObject({ source: 'manual' });
    await removeCalendarAssignment(previous);
  });

  test('does not resurrect a deleted synced plan on the same version', async () => {
    const planId = `feed-plan-${randomUUID()}`;
    const plan = { ...DEFAULT_PLAN, plan_id: planId, created_at: '2024-02-29T09:25:00Z' };
    const day = plan.days[0];
    const feed = {
      ...sample, synced_plan: plan, synced_plan_version: 'v1',
      days: { [date]: { date, training: { day_id: day.day_id, day_type: day.day_type, title: day.title, exercises: [] } } },
    } satisfies DashboardFeedV1;
    await saveDashboardFeed(feed, {});
    await deletePlan(planId);
    expect((await listPlans()).some((item) => item.plan.plan_id === planId)).toBe(false);
    await saveDashboardFeed(feed, {});
    expect((await listPlans()).some((item) => item.plan.plan_id === planId)).toBe(false);
    expect(await getCalendarAssignment(date)).toBeNull();
  });
});

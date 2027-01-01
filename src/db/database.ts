import type { SQLiteDatabase } from 'expo-sqlite';
import { DEFAULT_PLAN } from '../data/defaultPlan';
import { BUILTIN_EXERCISES } from '../data/exerciseLibrary';
import { correctRest, type ActiveRest } from '../services/restTimer';
import { isDashboardDate, localDateKey } from '../services/dashboardDates';
import { activityPath, buildActivityLog, changeSteps, uploadTarget, type DailySteps, type StepChange } from '../services/steps';
import type {
  DailyDashboardEntry, DashboardFeed, DashboardSource, DashboardHistorySeries, DashboardSyncState,
  ExerciseTrendPoint, ExerciseTrendSeries,
} from '../types/dashboardFeed';
import type {
  DayType, LoadType, LoggedCardioV1, LoggedSetV1, PlanDay, PlanExercise, PlanSetTemplate, SetType, WorkoutPlanV1,
} from '../types/workout';

export interface SessionSet {
  key: string;
  template: PlanSetTemplate;
  log: LoggedSetV1;
}

export interface SessionExercise {
  key: string;
  exercise_id: string;
  name: string;
  grip: PlanExercise['grip'];
  mode: PlanExercise['mode'];
  load_basis: PlanExercise['load_basis'];
  load_type?: LoadType;
  original: PlanExercise;
  recommendedRestSec: number;
  cues: string | null;
  sets: SessionSet[];
}

export interface WorkoutSession {
  session_id: string;
  source_plan_id: string | null;
  day_id: string;
  title: string;
  date: string;
  timezone: string;
  round: number;
  day_type: DayType;
  started_at: string;
  ended_at: string | null;
  device_active_kcal: number | null;
  session_notes: string | null;
  exercises: SessionExercise[];
  cardio: LoggedCardioV1[];
  activeRest: (ActiveRest & { completedSetKey: string; originalRest?: ActiveRest }) | null;
}

export type SessionSummary = Pick<WorkoutSession,
  'session_id' | 'day_id' | 'source_plan_id' | 'title' | 'date' | 'round' | 'day_type' | 'started_at' | 'ended_at'
> & { totalSets: number; completedSets: number; workingSets: number; volumeKg: number; bodyweightReps: number; bodyweightSets: number; bodyweightPlusVolumeKg: number };

export function summarizeHistory(history: readonly SessionSummary[], today = new Date()) {
  const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
  const dateKey = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-');
  const firstDate = dateKey(first);
  const lastDate = dateKey(today);
  return {
    total: history.length,
    recent: history.filter(({ date }) => date >= firstDate && date <= lastDate).length,
    workingSets: history.reduce((total, item) => total + item.workingSets, 0),
  };
}

export function removeWorkoutItem(session: WorkoutSession, exerciseKey: string, setKey?: string): WorkoutSession {
  const exercise = session.exercises.find(({ key }) => key === exerciseKey);
  if (!exercise || (setKey !== undefined && !exercise.sets.some(({ key }) => key === setKey))) return session;
  const removesRest = exercise.sets.some(({ key }) =>
    key === session.activeRest?.completedSetKey && (setKey === undefined || setKey === key));
  return {
    ...session,
    activeRest: removesRest ? null : session.activeRest,
    exercises: setKey === undefined
      ? session.exercises.filter(({ key }) => key !== exerciseKey)
      : session.exercises.map((item) => item.key === exerciseKey
        ? { ...item, sets: item.sets.filter(({ key }) => key !== setKey) }
        : item),
  };
}

export interface AppSettings {
  githubRepo: string;
  mirrorPrefix: string;
  keepAwake: boolean;
}

export interface WorkoutUploadConfig {
  repo: string;
  branch: string;
  rootPath: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  githubRepo: 'staryou1011/fitlog-android',
  mirrorPrefix: '',
  keepAwake: true,
};

type StoredSession = Omit<WorkoutSession, 'exercises'> & { exercises: Omit<SessionExercise, 'sets'>[] };
type StoredPlan = Omit<WorkoutPlanV1, 'days'>;
type StoredDay = Omit<PlanDay, 'exercises'>;

export function createSessionSet(key: string, type: SetType, template: PlanSetTemplate, loadType?: LoadType): SessionSet {
  const log: LoggedSetV1 = {
      set_type: type,
      set_index: template.set_index,
      completed: false,
      skipped_reason: null,
      planned_weight_kg: template.target_weight_kg,
      planned_reps: template.target_reps,
      actual_weight_kg: null,
      actual_reps: null,
      rir: null,
      form_stable: null,
      rest_before_recommended_sec: null,
      rest_before_actual_sec: null,
      rest_before_delta_sec: null,
      completed_at: null,
      note: null,
  };
  if (loadType) {
    log.load_type = loadType;
    log.extra_load_kg = null;
  }
  return {
    key,
    template,
    log,
  };
}

export function loadTypeForExercise(exercise: PlanExercise): LoadType | undefined {
  if (exercise.load_type) return exercise.load_type;
  if (exercise.load_basis === '自重') return 'bodyweight';
  if (exercise.load_basis === '外加负重') return 'bodyweight_plus';
  return undefined;
}

export function createSessionExercise(exercise: PlanExercise, key: string, original = exercise): SessionExercise {
  const sets: SessionSet[] = [];
  const loadType = loadTypeForExercise(exercise);
  const append = (type: SetType, templates: PlanSetTemplate[]) => {
    [...templates].sort((a, b) => a.set_index - b.set_index).forEach((template) => {
      sets.push(createSessionSet(`${key}:${type}:${template.set_index}`, type, template, loadType));
    });
  };
  append('热身', exercise.warmup_sets);
  append('工作组', exercise.working_sets);

  return {
    key,
    exercise_id: exercise.exercise_id,
    name: exercise.name,
    grip: exercise.grip,
    mode: exercise.mode,
    load_basis: exercise.load_basis,
    load_type: loadType,
    original,
    recommendedRestSec: exercise.recommended_rest_sec,
    cues: exercise.cues ?? null,
    sets,
  };
}

export function groupPyramidSets<T>(sets: readonly T[]): T[][] {
  const pairs: T[][] = [];
  for (let index = 0; index < sets.length; index += 2) pairs.push(sets.slice(index, index + 2));
  return pairs;
}

export function createWorkoutSession(
  day: PlanDay, sessionId: string, sourcePlanId: string | null, start = new Date(), date = localDateKey(start),
): WorkoutSession {
  return {
    session_id: sessionId,
    source_plan_id: sourcePlanId,
    day_id: day.day_id,
    title: day.title,
    date,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    round: day.round,
    day_type: day.day_type,
    started_at: start.toISOString(),
    ended_at: null,
    device_active_kcal: null,
    session_notes: null,
    exercises: [...day.exercises].sort((a, b) => a.order - b.order).map((exercise) =>
      createSessionExercise(exercise, String(exercise.order))),
    cardio: [],
    activeRest: null,
  };
}

const schema = `
  CREATE TABLE IF NOT EXISTS plans (
    plan_id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    is_free INTEGER NOT NULL DEFAULT 0,
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS plan_days (
    plan_id TEXT NOT NULL REFERENCES plans(plan_id) ON DELETE CASCADE,
    day_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (plan_id, day_id)
  );
  CREATE TABLE IF NOT EXISTS plan_exercises (
    plan_id TEXT NOT NULL,
    day_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (plan_id, day_id, position),
    FOREIGN KEY (plan_id, day_id) REFERENCES plan_days(plan_id, day_id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS workout_sessions (
    session_id TEXT PRIMARY KEY,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    body TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_active_workout ON workout_sessions((1)) WHERE ended_at IS NULL;
  CREATE INDEX IF NOT EXISTS workout_history ON workout_sessions(ended_at DESC);
  CREATE TABLE IF NOT EXISTS set_logs (
    session_id TEXT NOT NULL REFERENCES workout_sessions(session_id) ON DELETE CASCADE,
    exercise_key TEXT NOT NULL,
    position INTEGER NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (session_id, exercise_key, position)
  );
  CREATE TABLE IF NOT EXISTS custom_exercises (
    exercise_id TEXT PRIMARY KEY,
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS dashboard_days (
    date TEXT PRIMARY KEY,
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS day_templates (
    template_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    source_plan_id TEXT,
    source_day_id TEXT,
    day_type TEXT NOT NULL,
    body TEXT NOT NULL,
    is_builtin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE IF NOT EXISTS day_template_exercises (
    template_id TEXT NOT NULL REFERENCES day_templates(template_id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    exercise_id TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (template_id, position)
  );
  CREATE TABLE IF NOT EXISTS calendar_assignments (
    date TEXT PRIMARY KEY,
    assignment_type TEXT NOT NULL CHECK (assignment_type IN ('template', 'rest', 'clear')),
    template_id TEXT,
    day_snapshot TEXT,
    source TEXT NOT NULL CHECK (source IN ('manual', 'feed', 'default')),
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cloud_uploads (
    session_id TEXT PRIMARY KEY,
    path TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'uploaded', 'failed', 'conflict')),
    remote_sha TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS daily_steps (
    date TEXT PRIMARY KEY,
    timezone TEXT NOT NULL,
    manual_steps INTEGER CHECK (manual_steps >= 0),
    hc_steps INTEGER CHECK (hc_steps >= 0),
    sensor_steps INTEGER CHECK (sensor_steps >= 0),
    counter_base INTEGER, counter_last INTEGER, counter_boot INTEGER,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS calendar_assignment_range ON calendar_assignments(date);
  CREATE INDEX IF NOT EXISTS trend_sessions_date ON workout_sessions(json_extract(body, '$.date'));
  CREATE INDEX IF NOT EXISTS workout_calendar_date ON workout_sessions(json_extract(body, '$.date'));
`;

export interface DayTemplate {
  template_id: string;
  name: string;
  source_plan_id: string | null;
  source_day_id: string | null;
  day_type: DayType;
  day: PlanDay;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

export type CalendarAssignmentType = 'template' | 'rest' | 'clear';
export type CalendarAssignmentSource = 'manual' | 'feed' | 'default';

export type CloudUploadStatus = 'pending' | 'uploaded' | 'failed' | 'conflict';
export interface CloudUploadRecord {
  session_id: string;
  target?: string | null;
  conflict_sha?: string | null;
  path: string;
  payload_hash: string;
  status: CloudUploadStatus;
  remote_sha: string | null;
  attempts: number;
  last_error: string | null;
  updated_at: string;
}

export interface CalendarAssignment {
  date: string;
  assignment_type: CalendarAssignmentType;
  template_id: string | null;
  day_snapshot: PlanDay | null;
  source: CalendarAssignmentSource;
  updated_at: string;
}

async function ensureDayTemplateLibrary(db: SQLiteDatabase) {
  const plans = await readPlans(db, null);
  for (const local of plans) {
    if (local.isFree) continue;
    for (const day of local.plan.days) {
      const templateId = `plan:${local.plan.plan_id}:${day.day_id}`;
      const now = new Date().toISOString();
      const inserted = await db.runAsync(
        `INSERT OR IGNORE INTO day_templates
          (template_id, name, source_plan_id, source_day_id, day_type, body, is_builtin, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        templateId, day.title, local.plan.plan_id, day.day_id, day.day_type, JSON.stringify(day),
        local.plan.plan_id === DEFAULT_PLAN.plan_id ? 1 : 0, now, now,
      );
      if (inserted.changes <= 0) continue;
      for (const [position, exercise] of day.exercises.entries()) {
        await db.runAsync(
          `INSERT OR IGNORE INTO day_template_exercises (template_id, position, exercise_id, body) VALUES (?, ?, ?, ?)`,
          templateId, position, exercise.exercise_id, JSON.stringify(exercise),
        );
      }
    }
  }
}

type SyncedPlanState = {
  plan_id: string;
  version: string | null;
  fingerprint: string;
  deleted?: boolean;
};

function syncedPlanStateKey(planId: string) {
  return `dashboard-synced-plan:${planId}`;
}

function syncedPlanFullKey(planId: string) {
  return `dashboard-synced-plan-full:${planId}`;
}

function syncedTemplateBodyKey(templateId: string) {
  return `dashboard-synced-template:${templateId}`;
}

function fingerprint(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

async function readAppSetting(db: SQLiteDatabase, key: string) {
  return (await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', key))?.value ?? null;
}

async function writeAppSetting(db: SQLiteDatabase, key: string, value: string) {
  await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', key, value);
}

function syncedTemplateId(planId: string, dayId: string) {
  return `plan:${planId}:${dayId}`;
}

async function writeSyncedTemplate(db: SQLiteDatabase, plan: WorkoutPlanV1, day: PlanDay) {
  const templateId = syncedTemplateId(plan.plan_id, day.day_id);
  const body = JSON.stringify(day);
  const baseline = await readAppSetting(db, syncedTemplateBodyKey(templateId));
  const existing = await db.getFirstAsync<{
    name: string; body: string; deleted_at: string | null;
  }>('SELECT name, body, deleted_at FROM day_templates WHERE template_id = ?', templateId);
  const name = day.title || plan.name?.trim() || plan.plan_id;
  if (existing && (existing.deleted_at || !baseline || baseline !== `${existing.name}\n${existing.body}`)) return;
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO day_templates
      (template_id, name, source_plan_id, source_day_id, day_type, body, is_builtin, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)
     ON CONFLICT(template_id) DO UPDATE SET name = excluded.name, source_plan_id = excluded.source_plan_id,
       source_day_id = excluded.source_day_id, day_type = excluded.day_type, body = excluded.body,
       updated_at = excluded.updated_at, deleted_at = NULL`,
    templateId, name, plan.plan_id, day.day_id, day.day_type, body, existing ? now : new Date(plan.created_at).toISOString(), now,
  );
  await db.runAsync('DELETE FROM day_template_exercises WHERE template_id = ?', templateId);
  for (const [position, exercise] of day.exercises.entries()) {
    await db.runAsync(
      'INSERT INTO day_template_exercises (template_id, position, exercise_id, body) VALUES (?, ?, ?, ?)',
      templateId, position, exercise.exercise_id, JSON.stringify(exercise),
    );
  }
  await writeAppSetting(db, syncedTemplateBodyKey(templateId), `${name}\n${body}`);
}

async function syncSyncedPlan(db: SQLiteDatabase, feed: DashboardFeed): Promise<string | null> {
  const source = feed.synced_plan;
  if (!source) return null;
  const sourceBody = JSON.stringify(source);
  const sourceFingerprint = fingerprint(sourceBody);
  const stateText = await readAppSetting(db, syncedPlanStateKey(source.plan_id));
  let state: SyncedPlanState | null = null;
  try { state = stateText ? JSON.parse(stateText) as SyncedPlanState : null; } catch { state = null; }
  const incomingVersion = feed.synced_plan_version ?? null;
  const versionMatches = Boolean(state && (incomingVersion !== null
    ? state.version === incomingVersion
    : state.version === null && state.fingerprint === sourceFingerprint));
  let storedPlanId = state?.plan_id;
  const existingSource = await db.getFirstAsync<{ body: string }>('SELECT body FROM plans WHERE plan_id = ?', source.plan_id);
  if (!storedPlanId) {
    storedPlanId = existingSource ? `synced:${source.plan_id}` : source.plan_id;
    if (await db.getFirstAsync('SELECT 1 FROM plans WHERE plan_id = ?', storedPlanId)) {
      storedPlanId = `synced:${source.plan_id}:${sourceFingerprint}`;
    }
  }
  let stored = await db.getFirstAsync<{ body: string }>('SELECT body FROM plans WHERE plan_id = ?', storedPlanId);
  if (state && !stored && !versionMatches) {
    storedPlanId = `synced:${source.plan_id}:${sourceFingerprint}`;
    if (await db.getFirstAsync('SELECT 1 FROM plans WHERE plan_id = ?', storedPlanId)) {
      storedPlanId = `synced:${source.plan_id}:${sourceFingerprint}:${Date.now().toString(36)}`;
    }
    stored = null;
  }
  if (state && versionMatches && (!stored || state.deleted)) return null;
  const sameVersion = Boolean(state && !state.deleted && versionMatches && stored);
  if (!sameVersion) {
    const localPlan = stored ? (await readPlans(db, storedPlanId))[0]?.plan : null;
    const previousPlan = await readAppSetting(db, syncedPlanFullKey(storedPlanId));
    const changedByUser = Boolean(localPlan && (!previousPlan || previousPlan !== fingerprint(JSON.stringify(localPlan))));
    if (changedByUser) {
      storedPlanId = `synced:${source.plan_id}:${sourceFingerprint}`;
      if (await db.getFirstAsync('SELECT 1 FROM plans WHERE plan_id = ?', storedPlanId)) {
        storedPlanId = `synced:${source.plan_id}:${sourceFingerprint}:${Date.now().toString(36)}`;
      }
    }
    const plan = { ...source, plan_id: storedPlanId };
    await writePlan(db, plan, false);
    for (const day of plan.days) await writeSyncedTemplate(db, plan, day);
    await writeAppSetting(db, syncedPlanFullKey(storedPlanId), fingerprint(JSON.stringify(plan)));
    await writeAppSetting(db, syncedPlanStateKey(source.plan_id), JSON.stringify({
      plan_id: storedPlanId, version: feed.synced_plan_version ?? null, fingerprint: sourceFingerprint,
      deleted: false,
    } satisfies SyncedPlanState));
  } else {
    storedPlanId = state!.plan_id;
  }
  return storedPlanId;
}

async function syncFeedCalendarAssignments(db: SQLiteDatabase, feed: DashboardFeed, storedPlanId: string | null) {
  const plan = storedPlanId && feed.synced_plan ? { ...feed.synced_plan, plan_id: storedPlanId } : null;
  const syncedId = storedPlanId ?? '';
  const templates = plan ? new Map(plan.days.map((day) => [syncedTemplateId(syncedId, day.day_id), day])) : null;
  if (plan && templates) for (const day of plan.days) templates.set(`plan:${feed.synced_plan!.plan_id}:${day.day_id}`, day);
  const byDayId = plan ? new Map(plan.days.map((day) => [day.day_id, day])) : null;
  for (const [date, entry] of Object.entries(feed.days)) {
    const current = await db.getFirstAsync<{
      assignment_type: CalendarAssignmentType; template_id: string | null; day_snapshot: string | null; source: CalendarAssignmentSource;
    }>('SELECT assignment_type, template_id, day_snapshot, source FROM calendar_assignments WHERE date = ?', date);
    if (current?.source === 'manual') continue;
    const training = entry.training;
    if (!plan || !byDayId || !templates || !training || training.status === 'rest') {
      if (current?.source === 'feed') await db.runAsync('DELETE FROM calendar_assignments WHERE date = ?', date);
      continue;
    }
    const day = (training.template_day_id ? byDayId.get(training.template_day_id) : undefined)
      ?? (training.day_id ? byDayId.get(training.day_id) : undefined)
      ?? (training.template_day_id ? templates.get(training.template_day_id) : undefined)
      ?? (training.day_id ? templates.get(training.day_id) : undefined);
    if (!day || day.day_type === '休') {
      if (current?.source === 'feed') await db.runAsync('DELETE FROM calendar_assignments WHERE date = ?', date);
      continue;
    }
    const templateId = syncedTemplateId(syncedId, day.day_id);
    const template = await db.getFirstAsync<{ body: string; deleted_at: string | null }>(
      'SELECT body, deleted_at FROM day_templates WHERE template_id = ?', templateId,
    );
    if (!template || template.deleted_at) {
      if (current?.source === 'feed') await db.runAsync('DELETE FROM calendar_assignments WHERE date = ?', date);
      continue;
    }
    const templateDay = JSON.parse(template.body) as PlanDay;
    const snapshot = JSON.stringify({ ...templateDay, day_id: `${templateId}:${date}` });
    if (current?.assignment_type === 'template' && current.template_id === templateId && current.day_snapshot === snapshot && current.source === 'feed') continue;
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT INTO calendar_assignments (date, assignment_type, template_id, day_snapshot, source, updated_at)
       VALUES (?, 'template', ?, ?, 'feed', ?)
       ON CONFLICT(date) DO UPDATE SET assignment_type = excluded.assignment_type,
         template_id = excluded.template_id, day_snapshot = excluded.day_snapshot,
         source = excluded.source, updated_at = excluded.updated_at`,
      date, templateId, snapshot, now,
    );
  }
}

let dbPromise: Promise<SQLiteDatabase> | undefined;
let queue: Promise<unknown> = Promise.resolve();

function getDatabase(): Promise<SQLiteDatabase> {
  dbPromise ??= (async () => {
    const { openDatabaseAsync } = await import('expo-sqlite');
    const db = await openDatabaseAsync('fitlog.db');
    try {
      await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
      await db.withTransactionAsync(async () => {
        await db.execAsync(schema);
        const seeded = await db.getFirstAsync('SELECT 1 FROM app_settings WHERE key = ?', 'bundled-plan-installed');
        if (!seeded) {
          await writePlan(db, DEFAULT_PLAN, false);
          await db.runAsync('INSERT INTO app_settings VALUES (?, ?)', 'bundled-plan-installed', 'true');
        }
        const selection = await db.getFirstAsync('SELECT 1 FROM app_settings WHERE key = ?', activePlanKey);
        if (!selection) {
          const initial = await readActivePlanId(db);
          if (initial) await selectPlan(db, initial);
        }
        await ensureDayTemplateLibrary(db);
        const schemaVersion = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
        if ((schemaVersion?.user_version ?? 0) < 2) {
          await db.execAsync(`ALTER TABLE cloud_uploads ADD COLUMN target TEXT;
            ALTER TABLE cloud_uploads ADD COLUMN conflict_sha TEXT;
            PRAGMA user_version = 2;`);
        }
      });
      return db;
    } catch (error) {
      await db.closeAsync();
      throw error;
    }
  })().catch((error: unknown) => {
    dbPromise = undefined;
    throw error;
  });
  return dbPromise;
}

function access<T>(operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
  // All calls use this queue so they cannot join an open Expo transaction.
  const result = queue.then(async () => operation(await getDatabase()));
  queue = result.catch(() => undefined);
  return result;
}

export function initializeDatabase(): Promise<void> {
  return access(async () => {});
}

async function randomId(db: SQLiteDatabase): Promise<string> {
  const row = await db.getFirstAsync<{ id: string }>('SELECT lower(hex(randomblob(16))) AS id');
  if (!row) throw new Error('无法生成记录编号');
  return row.id;
}

async function writePlan(db: SQLiteDatabase, { days, ...plan }: WorkoutPlanV1, isFree: boolean) {
  await db.runAsync(
    `INSERT INTO plans VALUES (?, ?, ?, ?) ON CONFLICT(plan_id) DO UPDATE
      SET created_at = excluded.created_at, is_free = excluded.is_free, body = excluded.body`,
    plan.plan_id, new Date(plan.created_at).toISOString(), Number(isFree), JSON.stringify(plan),
  );
  await db.runAsync('DELETE FROM plan_days WHERE plan_id = ?', plan.plan_id);
  for (const [position, { exercises, ...day }] of days.entries()) {
    await db.runAsync('INSERT INTO plan_days VALUES (?, ?, ?, ?)', plan.plan_id, day.day_id, position, JSON.stringify(day));
    for (const exercise of exercises) {
      await db.runAsync('INSERT INTO plan_exercises VALUES (?, ?, ?, ?)',
        plan.plan_id, day.day_id, exercise.order, JSON.stringify(exercise));
    }
  }
}

const activePlanKey = 'active-plan-id';

async function selectPlan(db: SQLiteDatabase, planId: string) {
  await db.runAsync('INSERT OR REPLACE INTO app_settings VALUES (?, ?)', activePlanKey, planId);
}

async function readActivePlanId(db: SQLiteDatabase): Promise<string | undefined> {
  const row = await db.getFirstAsync<{ plan_id: string }>(`
    SELECT plan_id FROM plans
    ORDER BY plan_id = (SELECT value FROM app_settings WHERE key = ?) DESC,
      is_free, created_at DESC, rowid DESC
    LIMIT 1
  `, activePlanKey);
  return row?.plan_id;
}

export function setActivePlan(planId: string): Promise<void> {
  return access(async (db) => {
    if (!await db.getFirstAsync('SELECT 1 FROM plans WHERE plan_id = ?', planId)) {
      throw new Error('找不到这个训练计划');
    }
    await selectPlan(db, planId);
  });
}

export function savePlan(plan: WorkoutPlanV1, activate = false): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    if (!plan.days.length) throw new Error('请至少添加一个训练日');
    await writePlan(db, plan, false);
    await ensureDayTemplateLibrary(db);
    if (activate) await selectPlan(db, plan.plan_id);
  }));
}

export function createPlan(plan: WorkoutPlanV1, activate = false): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    if (!plan.days.length) throw new Error('请至少添加一个训练日');
    if (await db.getFirstAsync('SELECT 1 FROM plans WHERE plan_id = ?', plan.plan_id)) {
      throw new Error('该训练计划编号已存在');
    }
    await writePlan(db, plan, false);
    await ensureDayTemplateLibrary(db);
    if (activate) await selectPlan(db, plan.plan_id);
  }));
}

export function deletePlan(planId: string): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    const activeId = await readActivePlanId(db);
    const fallback = await db.getFirstAsync<{ plan_id: string }>(
      'SELECT plan_id FROM plans WHERE plan_id <> ? ORDER BY created_at DESC, rowid DESC LIMIT 1', planId,
    );
    if (!fallback && activeId === planId) throw new Error('请至少保留一份训练计划');
    await db.runAsync('DELETE FROM plans WHERE plan_id = ?', planId);
    const states = await db.getAllAsync<{ key: string; value: string }>(
      "SELECT key, value FROM app_settings WHERE key LIKE 'dashboard-synced-plan:%'",
    );
    for (const stateRow of states) {
      try {
        const state = JSON.parse(stateRow.value) as SyncedPlanState;
        if (state.plan_id === planId) {
          await writeAppSetting(db, stateRow.key, JSON.stringify({ ...state, deleted: true } satisfies SyncedPlanState));
          await db.runAsync("DELETE FROM calendar_assignments WHERE source = 'feed' AND template_id LIKE ?", `plan:${planId}:%`);
        }
      } catch { /* Ignore unrelated settings. */ }
    }
    if (activeId === planId && fallback) await selectPlan(db, fallback.plan_id);
  }));
}

export function createBlankDay(title: string, dayType: DayType, round: number): Promise<{ planId: string; dayId: string }> {
  return access(async (db) => {
    const id = await randomId(db);
    const planId = `free-${id}`;
    const dayId = `day-${id}`;
    await db.withTransactionAsync(() => writePlan(db, {
      schema_version: 'workout-plan.v1',
      plan_id: planId,
      created_at: new Date().toISOString(),
      days: [{ day_id: dayId, round, day_type: dayType, title, bench_grip: null, pull_priority: null, exercises: [] }],
    }, true));
    return { planId, dayId };
  });
}

export interface LocalPlan {
  plan: WorkoutPlanV1;
  isFree: boolean;
  isActive: boolean;
}

async function readPlans(db: SQLiteDatabase, planId: string | null, activeId?: string): Promise<LocalPlan[]> {
  const rows = await db.getAllAsync<{
    plan_id: string;
    plan: string;
    is_free: number;
    day_id: string | null;
    day: string | null;
    exercise: string | null;
  }>(`
    SELECT p.plan_id, p.body AS plan, p.is_free, d.day_id, d.body AS day, e.body AS exercise
    FROM plans p LEFT JOIN plan_days d USING (plan_id)
    LEFT JOIN plan_exercises e ON e.plan_id = d.plan_id AND e.day_id = d.day_id
    WHERE (? IS NULL OR p.plan_id = ?)
    ORDER BY p.is_free, p.created_at DESC, p.plan_id, d.position, e.position
  `, planId, planId);
  const plans = new Map<string, LocalPlan>();
  for (const row of rows) {
    let entry = plans.get(row.plan_id);
    if (!entry) {
      const plan: StoredPlan = JSON.parse(row.plan);
      entry = { plan: { ...plan, days: [] }, isFree: Boolean(row.is_free), isActive: row.plan_id === activeId };
      plans.set(row.plan_id, entry);
    }
    if (row.day && row.day_id) {
      let day = entry.plan.days[entry.plan.days.length - 1];
      if (day?.day_id !== row.day_id) {
        const metadata: StoredDay = JSON.parse(row.day);
        day = { ...metadata, exercises: [] };
        entry.plan.days.push(day);
      }
      if (row.exercise) day.exercises.push(JSON.parse(row.exercise) as PlanExercise);
    }
  }
  return Array.from(plans.values());
}

export function listPlans(): Promise<LocalPlan[]> {
  return access(async (db) => readPlans(db, null, await readActivePlanId(db)));
}

async function readDayTemplateRows(db: SQLiteDatabase): Promise<DayTemplate[]> {
  const rows = await db.getAllAsync<{
    template_id: string; name: string; source_plan_id: string | null; source_day_id: string | null;
    day_type: DayType; body: string; is_builtin: number; created_at: string; updated_at: string;
  }>('SELECT template_id, name, source_plan_id, source_day_id, day_type, body, is_builtin, created_at, updated_at FROM day_templates WHERE deleted_at IS NULL ORDER BY is_builtin DESC, updated_at DESC, name');
  return rows.map((row) => ({ ...row, day: JSON.parse(row.body) as PlanDay, is_builtin: Boolean(row.is_builtin) }));
}

export function listDayTemplates(): Promise<DayTemplate[]> {
  return access((db) => readDayTemplateRows(db));
}

export function saveDayTemplate(template: DayTemplate): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT INTO day_templates
        (template_id, name, source_plan_id, source_day_id, day_type, body, is_builtin, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(template_id) DO UPDATE SET name = excluded.name, day_type = excluded.day_type,
         body = excluded.body, updated_at = excluded.updated_at, deleted_at = NULL`,
      template.template_id, template.name, template.source_plan_id, template.source_day_id,
      template.day_type, JSON.stringify(template.day), template.is_builtin ? 1 : 0,
      template.created_at || now, now,
    );
    await db.runAsync('DELETE FROM day_template_exercises WHERE template_id = ?', template.template_id);
    for (const [position, exercise] of template.day.exercises.entries()) {
      await db.runAsync('INSERT INTO day_template_exercises (template_id, position, exercise_id, body) VALUES (?, ?, ?, ?)',
        template.template_id, position, exercise.exercise_id, JSON.stringify(exercise));
    }
  }));
}

export function deleteDayTemplate(templateId: string): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    const row = await db.getFirstAsync<{ is_builtin: number }>('SELECT is_builtin FROM day_templates WHERE template_id = ?', templateId);
    if (row?.is_builtin) throw new Error('预置日计划不能删除，请先复制后编辑');
    const now = new Date().toISOString();
    await db.runAsync('UPDATE day_templates SET deleted_at = ?, updated_at = ? WHERE template_id = ?', now, now, templateId);
    await db.runAsync("DELETE FROM calendar_assignments WHERE source = 'feed' AND template_id = ?", templateId);
  }));
}

function mapCalendarAssignment(row: {
  date: string; assignment_type: CalendarAssignmentType; template_id: string | null;
  day_snapshot: string | null; source: CalendarAssignmentSource; updated_at: string;
}): CalendarAssignment {
  return { ...row, day_snapshot: row.day_snapshot ? JSON.parse(row.day_snapshot) as PlanDay : null };
}

export function getCalendarAssignment(date: string): Promise<CalendarAssignment | null> {
  return access(async (db) => {
    const row = await db.getFirstAsync<{
      date: string; assignment_type: CalendarAssignmentType; template_id: string | null;
      day_snapshot: string | null; source: CalendarAssignmentSource; updated_at: string;
    }>('SELECT date, assignment_type, template_id, day_snapshot, source, updated_at FROM calendar_assignments WHERE date = ?', date);
    return row ? mapCalendarAssignment(row) : null;
  });
}

export function listCalendarAssignments(first: string, last: string): Promise<CalendarAssignment[]> {
  return access(async (db) => {
    const rows = await db.getAllAsync<{
      date: string; assignment_type: CalendarAssignmentType; template_id: string | null;
      day_snapshot: string | null; source: CalendarAssignmentSource; updated_at: string;
    }>('SELECT date, assignment_type, template_id, day_snapshot, source, updated_at FROM calendar_assignments WHERE date BETWEEN ? AND ? ORDER BY date', first, last);
    return rows.map(mapCalendarAssignment);
  });
}

export function setCalendarAssignment(
  date: string, assignmentType: CalendarAssignmentType, templateId: string | null = null,
  source: CalendarAssignmentSource = 'manual',
): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    if (assignmentType === 'template' && !templateId) throw new Error('请选择日计划模板');
    let snapshot: PlanDay | null = null;
    if (assignmentType === 'template' && templateId) {
      const row = await db.getFirstAsync<{ body: string }>('SELECT body FROM day_templates WHERE template_id = ? AND deleted_at IS NULL', templateId);
      if (!row) throw new Error('找不到日计划模板');
      snapshot = JSON.parse(row.body) as PlanDay;
    }
    const updatedAt = new Date().toISOString();
    await db.runAsync(
      `INSERT INTO calendar_assignments (date, assignment_type, template_id, day_snapshot, source, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET assignment_type = excluded.assignment_type,
         template_id = excluded.template_id, day_snapshot = excluded.day_snapshot,
         source = excluded.source, updated_at = excluded.updated_at`,
      date, assignmentType, templateId, snapshot ? JSON.stringify({ ...snapshot, day_id: `${templateId}:${date}` }) : null, source, updatedAt,
    );
  }));
}

export function deferCalendarAssignment(
  fromDate: string,
  toDate: string,
  fallback?: { template_id: string | null; day_snapshot: PlanDay },
): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    const row = await db.getFirstAsync<{
      assignment_type: CalendarAssignmentType; template_id: string | null; day_snapshot: string | null;
    }>('SELECT assignment_type, template_id, day_snapshot FROM calendar_assignments WHERE date = ?', fromDate);
    if ((!row || row.assignment_type === 'clear') && !fallback) throw new Error('\u6ca1\u6709\u53ef\u987a\u5ef6\u7684\u8bad\u7ec3');
    const assignmentType = row?.assignment_type ?? 'template';
    if (assignmentType !== 'template') throw new Error('\u5f53\u5929\u6392\u671f\u4e0d\u662f\u53ef\u987a\u5ef6\u7684\u8bad\u7ec3');
    const templateId = row?.template_id ?? fallback?.template_id ?? `deferred:${fromDate}:${toDate}`;
    const day = row?.day_snapshot ? JSON.parse(row.day_snapshot) as PlanDay : fallback?.day_snapshot;
    if (!day) throw new Error('\u6ca1\u6709\u53ef\u987a\u5ef6\u7684\u8bad\u7ec3');
    const snapshot = { ...day, day_id: `${templateId ?? day.day_id}:${toDate}` };
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT INTO calendar_assignments (date, assignment_type, template_id, day_snapshot, source, updated_at)
       VALUES (?, 'template', ?, ?, 'manual', ?)
       ON CONFLICT(date) DO UPDATE SET assignment_type = excluded.assignment_type,
         template_id = excluded.template_id, day_snapshot = excluded.day_snapshot,
         source = excluded.source, updated_at = excluded.updated_at`,
      toDate, templateId, JSON.stringify(snapshot), now,
    );
    await db.runAsync(
      `INSERT INTO calendar_assignments (date, assignment_type, template_id, day_snapshot, source, updated_at)
       VALUES (?, 'clear', NULL, NULL, 'manual', ?)
       ON CONFLICT(date) DO UPDATE SET assignment_type = 'clear', template_id = NULL,
         day_snapshot = NULL, source = 'manual', updated_at = excluded.updated_at`,
      fromDate, now,
    );
  }));
}

export function removeCalendarAssignment(date: string): Promise<void> {
  return access((db) => db.runAsync('DELETE FROM calendar_assignments WHERE date = ?', date).then(() => undefined));
}

export function getDailySteps(first: string, last = first) {
  return access((db) => db.getAllAsync<DailySteps>('SELECT * FROM daily_steps WHERE date BETWEEN ? AND ? ORDER BY date', first, last));
}

export function counterEnabled() {
  return access(async (db) => Boolean(await db.getFirstAsync("SELECT 1 FROM app_settings WHERE key = 'step-counter' AND value = 'true'")));
}

export function setCounterEnabled(enabled: boolean) {
  return access(async (db) => {
    await db.runAsync("INSERT OR REPLACE INTO app_settings VALUES ('step-counter', ?)", JSON.stringify(enabled));
  });
}

export function saveDailySteps(changes: Array<{ date: string; change: StepChange }>) {
  return access((db) => db.withTransactionAsync(async () => {
    const now = new Date();
    const target = uploadTarget(await readDashboardSetting(db, 'dashboard-source', DEFAULT_DASHBOARD_SOURCE));
    for (const { date, change } of changes) {
      const previous = await db.getFirstAsync<DailySteps>('SELECT * FROM daily_steps WHERE date = ?', date);
      const row = changeSteps(date, previous, change, now);
      if (!row || previous && (Object.keys(row) as Array<keyof DailySteps>).every((key) => row[key] === previous[key])) continue;
      await db.runAsync(`INSERT OR REPLACE INTO daily_steps
        (date, timezone, manual_steps, hc_steps, sensor_steps, counter_base, counter_last, counter_boot, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, date, row.timezone, row.manual_steps, row.hc_steps, row.sensor_steps,
        row.counter_base, row.counter_last, row.counter_boot, row.updated_at);
      const before = buildActivityLog(previous);
      const log = buildActivityLog(row);
      if (before?.source === log?.source && before?.steps === log?.steps) continue;
      const id = `activity:${date}`;
      if (!log) {
        await db.runAsync('DELETE FROM cloud_uploads WHERE session_id = ?', id);
        continue;
      }
      await db.runAsync(`INSERT INTO cloud_uploads (session_id, path, payload_hash, status, updated_at, target)
        VALUES (?, ?, '', 'pending', ?, ?) ON CONFLICT(session_id) DO UPDATE SET
        status = CASE WHEN status = 'conflict' THEN status ELSE 'pending' END,
        target = coalesce(target, excluded.target), payload_hash = '', last_error = NULL, updated_at = excluded.updated_at`,
        id, activityPath(date), row.updated_at, target);
    }
  }));
}

export function getCloudUpload(sessionId: string): Promise<CloudUploadRecord | null> {
  return access(async (db) => db.getFirstAsync<CloudUploadRecord>(
    'SELECT * FROM cloud_uploads WHERE session_id = ?', sessionId,
  ));
}

export function listCloudUploads(status?: CloudUploadStatus): Promise<CloudUploadRecord[]> {
  return access(async (db) => status
    ? db.getAllAsync<CloudUploadRecord>("SELECT * FROM cloud_uploads WHERE session_id NOT LIKE 'activity:%' AND status = ? ORDER BY updated_at DESC", status)
    : db.getAllAsync<CloudUploadRecord>("SELECT * FROM cloud_uploads WHERE session_id NOT LIKE 'activity:%' ORDER BY updated_at DESC"));
}

export function listQueuedUploads() {
  return access((db) => db.getAllAsync<CloudUploadRecord>(
    "SELECT * FROM cloud_uploads WHERE status IN ('pending', 'failed') ORDER BY attempts, updated_at DESC"));
}

export function saveCloudUpload(record: CloudUploadRecord, expectedActivity?: { steps: number; source: string; updated_at: string }): Promise<void> {
  return access(async (db) => {
    if (expectedActivity) {
      const latest = buildActivityLog(await db.getFirstAsync<DailySteps>('SELECT * FROM daily_steps WHERE date = ?', record.session_id.slice(9)));
      if (!latest) return;
      if (latest.updated_at !== expectedActivity.updated_at || latest.steps !== expectedActivity.steps || latest.source !== expectedActivity.source) {
        record = { ...record, status: 'pending', payload_hash: '', last_error: '本地步数已修改，等待重新上传' };
      }
    }
    await db.runAsync(
      `INSERT INTO cloud_uploads (session_id, path, payload_hash, status, remote_sha, attempts, last_error, updated_at, target, conflict_sha)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET path = excluded.path, payload_hash = excluded.payload_hash,
         status = excluded.status, remote_sha = excluded.remote_sha, attempts = excluded.attempts,
         last_error = excluded.last_error, updated_at = excluded.updated_at, target = excluded.target, conflict_sha = excluded.conflict_sha`,
      record.session_id, record.path, record.payload_hash, record.status, record.remote_sha,
      record.attempts, record.last_error, record.updated_at, record.target ?? null, record.conflict_sha ?? null,
    );
  });
}

function serializeSession(session: WorkoutSession): string {
  const metadata: StoredSession = {
    ...session,
    exercises: session.exercises.map(({ sets, ...exercise }) => exercise),
  };
  return JSON.stringify(metadata);
}

async function writeSets(db: SQLiteDatabase, session: WorkoutSession) {
  const stored = await db.getAllAsync<{ exercise_key: string; position: number; body: string }>(
    'SELECT exercise_key, position, body FROM set_logs WHERE session_id = ?', session.session_id,
  );
  const pending = new Map(stored.map((row) => [JSON.stringify([row.exercise_key, row.position]), row]));
  for (const exercise of session.exercises) {
    for (const [position, set] of exercise.sets.entries()) {
      const key = JSON.stringify([exercise.key, position]);
      const body = JSON.stringify(set);
      if (pending.get(key)?.body !== body) {
        await db.runAsync(`INSERT INTO set_logs VALUES (?, ?, ?, ?)
          ON CONFLICT(session_id, exercise_key, position) DO UPDATE SET body = excluded.body`,
        session.session_id, exercise.key, position, body);
      }
      pending.delete(key);
    }
  }
  for (const row of pending.values()) {
    await db.runAsync('DELETE FROM set_logs WHERE session_id = ? AND exercise_key = ? AND position = ?',
      session.session_id, row.exercise_key, row.position);
  }
}

async function readSession(db: SQLiteDatabase, sessionId: string | null): Promise<WorkoutSession | null> {
  const row = sessionId === null
    ? await db.getFirstAsync<{ body: string }>('SELECT body FROM workout_sessions WHERE ended_at IS NULL')
    : await db.getFirstAsync<{ body: string }>('SELECT body FROM workout_sessions WHERE session_id = ?', sessionId);
  if (!row) return null;

  const session: StoredSession = JSON.parse(row.body);
  const rows = await db.getAllAsync<{ exercise_key: string; body: string }>(
    'SELECT exercise_key, body FROM set_logs WHERE session_id = ? ORDER BY exercise_key, position', session.session_id,
  );
  const setsByExercise = new Map<string, SessionSet[]>();
  for (const { exercise_key, body } of rows) {
    const sets = setsByExercise.get(exercise_key) ?? [];
    sets.push(JSON.parse(body) as SessionSet);
    setsByExercise.set(exercise_key, sets);
  }
  return {
    ...session,
    exercises: session.exercises.map((exercise) => {
      const loadType = exercise.load_type ?? (exercise.load_basis === '自重'
        ? 'bodyweight' : exercise.load_basis === '外加负重' ? 'bodyweight_plus' : undefined);
      const sets = (setsByExercise.get(exercise.key) ?? []).map((set) => loadType && !set.log.load_type
        ? { ...set, log: { ...set.log, load_type: loadType, extra_load_kg: null } }
        : set);
      return { ...exercise, load_type: loadType, sets };
    }),
  };
}

export function getActiveWorkout(): Promise<WorkoutSession | null> {
  return access((db) => readSession(db, null));
}

export function getWorkoutSession(sessionId: string): Promise<WorkoutSession | null> {
  return access((db) => readSession(db, sessionId));
}

export function startWorkout(planId: string, dayId: string, date?: string): Promise<WorkoutSession> {
  return access(async (db) => {
    const active = await readSession(db, null);
    if (active) {
      if (date && (active.date !== date || active.day_id !== dayId)) throw new Error('请先结束正在进行的训练');
      return active;
    }
    if (date && !isDashboardDate(date)) throw new Error('训练日期无效');
    if (planId.startsWith('calendar:') && !date) throw new Error('手动日历排期需要训练日期');
    let sourcePlanId: string | null = planId;
    let day: PlanDay | undefined;
    if (planId.startsWith('calendar:') && date) {
      const assignment = await db.getFirstAsync<{ assignment_type: CalendarAssignmentType; day_snapshot: string | null; template_id: string | null }>(
        'SELECT assignment_type, day_snapshot, template_id FROM calendar_assignments WHERE date = ?', date,
      );
      if (assignment?.assignment_type === 'template' && assignment.day_snapshot) {
        day = JSON.parse(assignment.day_snapshot) as PlanDay;
        sourcePlanId = assignment.template_id;
      }
    } else {
      const [entry] = await readPlans(db, planId);
      day = entry?.plan.days.find((item) => item.day_id === dayId);
      sourcePlanId = entry?.isFree ? null : planId;
    }
    if (!day) throw new Error('找不到这个训练日');

    const session = createWorkoutSession(day, await randomId(db), sourcePlanId, new Date(), date);
    await db.withTransactionAsync(async () => {
      await db.runAsync('INSERT INTO workout_sessions VALUES (?, ?, ?, ?)',
        session.session_id, session.started_at, null, serializeSession(session));
      await writeSets(db, session);
    });
    return session;
  });
}

export function saveWorkoutSession(session: WorkoutSession): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      'UPDATE workout_sessions SET body = ?, ended_at = ? WHERE session_id = ? AND ended_at IS NULL',
      serializeSession(session), session.ended_at, session.session_id,
    );
    if (!result.changes) throw new Error('这次训练已结束或记录不存在');
    await writeSets(db, session);
  }));
}

export function deleteWorkoutSession(sessionId: string): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM workout_sessions WHERE session_id = ?', sessionId);
  }));
}

export function correctHistoricalRest(sessionId: string, exerciseKey: string, setKey: string, actualSec: number): Promise<WorkoutSession> {
  return access(async (db) => {
    const session = await readSession(db, sessionId);
    const exercise = session?.exercises.find(({ key }) => key === exerciseKey);
    const position = exercise?.sets.findIndex(({ key }) => key === setKey) ?? -1;
    if (!session?.ended_at || !exercise || position < 0) throw new Error('找不到已结束训练的该组记录');
    const set = exercise.sets[position];
    const { deltaSec } = correctRest(actualSec, set.log.rest_before_recommended_sec);
    set.log.rest_before_actual_sec = actualSec;
    set.log.rest_before_delta_sec = deltaSec;
    await db.runAsync('UPDATE set_logs SET body = ? WHERE session_id = ? AND exercise_key = ? AND position = ?',
      JSON.stringify(set), sessionId, exerciseKey, position);
    await db.runAsync(
      `UPDATE cloud_uploads
       SET status = 'pending', remote_sha = NULL, last_error = ?, updated_at = ?
       WHERE session_id = ?`,
      '本地记录已修改，等待重新上传', new Date().toISOString(), sessionId,
    );
    return session;
  });
}

export function listWorkoutHistory(): Promise<SessionSummary[]> {
  return access(async (db) => {
    const rows = await db.getAllAsync<{ body: string; exercise_key: string | null; set_body: string | null }>(`
      SELECT s.body, l.exercise_key, l.body AS set_body
      FROM workout_sessions s LEFT JOIN set_logs l ON l.session_id = s.session_id
      WHERE s.ended_at IS NOT NULL ORDER BY s.ended_at DESC, s.session_id, l.position
    `);
    const grouped = new Map<string, { body: string; sets: Array<{ exercise_key: string; body: string }> }>();
    for (const row of rows) {
      const session = JSON.parse(row.body) as StoredSession;
      const current = grouped.get(session.session_id) ?? { body: row.body, sets: [] };
      if (row.exercise_key && row.set_body) current.sets.push({ exercise_key: row.exercise_key, body: row.set_body });
      grouped.set(session.session_id, current);
    }
    return Array.from(grouped.values()).map(({ body, sets }) => {
      const session = JSON.parse(body) as StoredSession;
      const { session_id, source_plan_id, day_id, title, date, round, day_type, started_at, ended_at } = session;
      let completedSets = 0;
      let workingSets = 0;
      let volumeKg = 0;
      let bodyweightReps = 0;
      let bodyweightSets = 0;
      let bodyweightPlusVolumeKg = 0;
      for (const row of sets) {
        const entry = JSON.parse(row.body) as SessionSet;
        const exercise = session.exercises.find((item) => item.key === row.exercise_key);
        const log = entry.log;
        if (!log.completed) continue;
        completedSets += 1;
        if (log.set_type === '\u5de5\u4f5c\u7ec4') workingSets += 1;
        const loadType = log.load_type ?? exercise?.load_type
          ?? (exercise?.load_basis === '\u81ea\u91cd' ? 'bodyweight' : exercise?.load_basis === '\u5916\u52a0\u8d1f\u91cd' ? 'bodyweight_plus' : 'weighted');
        const reps = log.actual_reps ?? 0;
        if (loadType === 'bodyweight') {
          bodyweightSets += 1;
          bodyweightReps += reps;
        } else if (loadType === 'bodyweight_plus') {
          const extra = log.extra_load_kg ?? log.actual_weight_kg ?? 0;
          bodyweightPlusVolumeKg += extra * reps;
          volumeKg += extra * reps;
        } else {
          volumeKg += (log.actual_weight_kg ?? log.planned_weight_kg ?? 0) * reps;
        }
      }
      return { session_id, source_plan_id, day_id, title, date, round, day_type, started_at, ended_at,
        totalSets: sets.length, completedSets, workingSets, volumeKg, bodyweightReps, bodyweightSets, bodyweightPlusVolumeKg };
    });
  });
}

export function getLocalExerciseTrends(first: string, last: string): Promise<ExerciseTrendSeries[]> {
  return access(async (db) => {
    const rows = await db.getAllAsync<{ session_id: string; body: string }>(
      "SELECT session_id, body FROM workout_sessions WHERE ended_at IS NOT NULL AND json_extract(body, '$.date') BETWEEN ? AND ? ORDER BY json_extract(body, '$.date'), session_id",
      first, last,
    );
    const sessionIds = rows.map(({ session_id }) => session_id);
    const setRows = sessionIds.length ? await db.getAllAsync<{ session_id: string; exercise_key: string; body: string }>(
      "SELECT session_id, exercise_key, body FROM set_logs WHERE session_id IN (" + sessionIds.map(() => '?').join(',') + ") ORDER BY session_id, exercise_key, position",
      ...sessionIds,
    ) : [];
    const setsBySession = new Map<string, Map<string, SessionSet[]>>();
    for (const row of setRows) {
      const byExercise = setsBySession.get(row.session_id) ?? new Map<string, SessionSet[]>();
      const sets = byExercise.get(row.exercise_key) ?? [];
      sets.push(JSON.parse(row.body) as SessionSet);
      byExercise.set(row.exercise_key, sets);
      setsBySession.set(row.session_id, byExercise);
    }
    const series = new Map<string, ExerciseTrendSeries>();
    for (const row of rows) {
      const stored = JSON.parse(row.body) as StoredSession;
      const session = {
        ...stored,
        exercises: stored.exercises.map((exercise) => ({
          ...exercise,
          sets: setsBySession.get(stored.session_id)?.get(exercise.key) ?? [],
        })),
      } as WorkoutSession;
      if (!session.ended_at) continue;
      for (const exercise of session.exercises) {
        const working = exercise.sets.filter(({ log }) => log.completed && log.set_type === '\u5de5\u4f5c\u7ec4');
        if (!working.length) continue;
        const fallbackType: LoadType = exercise.load_type ?? (exercise.load_basis === '\u81ea\u91cd' ? 'bodyweight'
          : exercise.load_basis === '\u5916\u52a0\u8d1f\u91cd' ? 'bodyweight_plus' : 'weighted');
        const loadCounts = new Map<LoadType, number>();
        for (const { log } of working) {
          const type = log.load_type ?? fallbackType;
          loadCounts.set(type, (loadCounts.get(type) ?? 0) + 1);
        }
        const loadType = Array.from(loadCounts.entries()).sort((left, right) => right[1] - left[1])[0]?.[0] ?? fallbackType;
        const completed = working.filter(({ log }) => (log.load_type ?? fallbackType) === loadType);
        const weights = completed.map(({ log }) => log.actual_weight_kg ?? log.planned_weight_kg)
          .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
        const extras = completed.map(({ log }) => log.extra_load_kg ?? (loadType === 'bodyweight_plus' ? log.actual_weight_kg : null))
          .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
        const reps = completed.map(({ log }) => log.actual_reps)
          .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
        const volume = completed.reduce((sum, { log }) => {
          const value = loadType === 'bodyweight_plus'
            ? log.extra_load_kg ?? log.actual_weight_kg
            : loadType === 'weighted' ? log.actual_weight_kg ?? log.planned_weight_kg : null;
          return sum + (typeof value === 'number' && Number.isFinite(value) ? value * (log.actual_reps ?? 0) : 0);
        }, 0);
        const point: ExerciseTrendPoint = {
          date: session.date, session_id: session.session_id,
          representative_weight_kg: loadType === 'weighted' ? (weights.length ? Math.max(...weights) : null) : null,
          average_working_weight_kg: loadType === 'weighted' && weights.length ? weights.reduce((sum, value) => sum + value, 0) / weights.length : null,
          extra_load_kg: loadType === 'bodyweight_plus' && extras.length ? Math.max(...extras) : null,
          total_reps: reps.length ? reps.reduce((sum, value) => sum + value, 0) : null,
          working_sets: completed.length, volume_kg: loadType === 'bodyweight' ? null : volume,
          max_reps: reps.length ? Math.max(...reps) : null, source: 'local',
        };
        const key = exercise.exercise_id + '|' + exercise.grip;
        const entry = series.get(key) ?? {
          exercise_id: exercise.exercise_id, name: exercise.name, grip: exercise.grip, load_type: loadType, points: [],
        };
        entry.points.push(point);
        series.set(key, entry);
      }
    }
    return Array.from(series.values());
  });
}

export function listCustomExercises<T extends { id: string }>(): Promise<T[]> {
  return access(async (db) => {
    const rows = await db.getAllAsync<{ body: string }>('SELECT body FROM custom_exercises ORDER BY exercise_id');
    return rows.map(({ body }) => JSON.parse(body) as T);
  });
}

interface ExerciseStore {
  save?: (exercise: { id: string }) => Promise<void>;
  remove?: (id: string) => Promise<void>;
}

declare global {
  var __FITLOG_EXERCISE_STORE__: ExerciseStore | undefined;
}

export function saveCustomExercise<T extends { id: string }>(exercise: T): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    if (BUILTIN_EXERCISES.some(({ id }) => id === exercise.id)) throw new Error('内置动作不可编辑');
    await db.runAsync('INSERT OR REPLACE INTO custom_exercises VALUES (?, ?)', exercise.id, JSON.stringify(exercise));
    await globalThis.__FITLOG_EXERCISE_STORE__?.save?.(exercise);
  }));
}

export function deleteCustomExercise(exerciseId: string): Promise<void> {
  return access((db) => db.withTransactionAsync(async () => {
    if (BUILTIN_EXERCISES.some(({ id }) => id === exerciseId)) throw new Error('内置动作不可删除');
    await db.runAsync('DELETE FROM custom_exercises WHERE exercise_id = ?', exerciseId);
    await globalThis.__FITLOG_EXERCISE_STORE__?.remove?.(exerciseId);
  }));
}

export function getAppSettings(): Promise<AppSettings> {
  return access(async (db) => {
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', 'preferences');
    return row ? { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) as Partial<AppSettings> } : { ...DEFAULT_SETTINGS };
  });
}

export function saveAppSettings(settings: AppSettings): Promise<void> {
  return access(async (db) => {
    await db.runAsync('INSERT OR REPLACE INTO app_settings VALUES (?, ?)', 'preferences', JSON.stringify(settings));
  });
}

const DEFAULT_WORKOUT_UPLOAD_CONFIG: WorkoutUploadConfig = { repo: '', branch: 'main', rootPath: 'inbox/workouts' };

export function getWorkoutUploadConfig(): Promise<WorkoutUploadConfig> {
  return access(async (db) => {
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', 'workout-upload');
    return row ? { ...DEFAULT_WORKOUT_UPLOAD_CONFIG, ...JSON.parse(row.value) as Partial<WorkoutUploadConfig> } : DEFAULT_WORKOUT_UPLOAD_CONFIG;
  });
}

export function saveWorkoutUploadConfig(config: WorkoutUploadConfig): Promise<void> {
  return access((db) => db.runAsync('INSERT OR REPLACE INTO app_settings VALUES (?, ?)', 'workout-upload', JSON.stringify({
    repo: config.repo.trim(), branch: config.branch.trim() || 'main', rootPath: config.rootPath.trim() || 'inbox/workouts',
  })).then(() => undefined));
}

export const DEFAULT_DASHBOARD_SOURCE: DashboardSource = {
  mode: 'url', url: '', repo: '', branch: '', path: '', autoSync: true,
};
const defaultDashboardState: DashboardSyncState = {
  preview: true, lastSyncedAt: null, feedGeneratedAt: null, etag: null, error: null, coachNote: null, period: null,
  feedRevision: 1, energyProfile: null, trainingProgress: null, periodEnergySummary: null,
  historySeries: null, exerciseTrends: null,
};

async function readDashboardSetting<T>(db: SQLiteDatabase, key: string, defaults: T): Promise<T> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', key);
  return row ? { ...defaults, ...JSON.parse(row.value) } : { ...defaults };
}

async function readDashboardState(db: SQLiteDatabase) {
  return readDashboardSetting(db, 'dashboard-sync', defaultDashboardState);
}

async function updateDashboardState(db: SQLiteDatabase, patch: Partial<DashboardSyncState>) {
  const state = { ...await readDashboardState(db), ...patch };
  await db.runAsync('INSERT OR REPLACE INTO app_settings VALUES (?, ?)', 'dashboard-sync', JSON.stringify(state));
}

export function getDashboardSource() {
  return access((db) => readDashboardSetting(db, 'dashboard-source', DEFAULT_DASHBOARD_SOURCE));
}

export function saveDashboardSource(source: DashboardSource, resetEtag: boolean) {
  return access((db) => db.withTransactionAsync(async () => {
    await db.runAsync('INSERT OR REPLACE INTO app_settings VALUES (?, ?)', 'dashboard-source', JSON.stringify(source));
    if (resetEtag) await updateDashboardState(db, { etag: null, error: null });
  }));
}

export function getDashboardSyncInfo() {
  return access(async (db) => {
    const state = await readDashboardState(db);
    const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM dashboard_days');
    return { ...state, count: row?.count ?? 0 };
  });
}

export function saveDashboardFeed(feed: DashboardFeed | null, patch: Partial<DashboardSyncState>) {
  return access((db) => db.withTransactionAsync(async () => {
    if (feed) {
      const syncedPlanId = await syncSyncedPlan(db, feed);
      await syncFeedCalendarAssignments(db, feed, syncedPlanId);
      for (const entry of Object.values(feed.days)) {
        await db.runAsync(
          `INSERT INTO dashboard_days (date, body) VALUES (?, ?)
           ON CONFLICT(date) DO UPDATE SET body = excluded.body`, entry.date, JSON.stringify(entry),
        );
      }
      if (feed.coach_note !== undefined) patch = { ...patch, coachNote: feed.coach_note };
      if (feed.period_summary !== undefined) patch = { ...patch, period: feed.period_summary };
      patch = { ...patch, feedGeneratedAt: feed.generated_at };
      if ('feed_revision' in feed && (feed.feed_revision === 2 || feed.feed_revision === 3)) {
        patch = {
          ...patch,
          feedRevision: feed.feed_revision,
          energyProfile: feed.energy_profile,
          trainingProgress: feed.training_progress,
          periodEnergySummary: feed.period_energy_summary,
          historySeries: feed.feed_revision === 3 ? feed.history_series : null,
          exerciseTrends: feed.feed_revision === 3 ? feed.exercise_trends : null,
        };
      } else {
        patch = {
          ...patch, feedRevision: 1, energyProfile: null, trainingProgress: null, periodEnergySummary: null,
          historySeries: null, exerciseTrends: null,
        };
      }
    }
    await updateDashboardState(db, patch);
  }));
}

export function clearDashboardCache() {
  return access((db) => db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM dashboard_days');
    await db.runAsync("DELETE FROM calendar_assignments WHERE source = 'feed'");
    await updateDashboardState(db, { ...defaultDashboardState, preview: false });
  }));
}

export function getDashboardDays(first: string, last = first) {
  return access(async (db) => {
    const rows = await db.getAllAsync<{ body: string }>(
      'SELECT body FROM dashboard_days WHERE date BETWEEN ? AND ? ORDER BY date', first, last,
    );
    return rows.map(({ body }) => JSON.parse(body) as DailyDashboardEntry);
  });
}

type CalendarWorkout = Pick<WorkoutSession, 'date' | 'day_type' | 'day_id' | 'ended_at'>;

export function getDashboardCalendarWorkouts(first: string, last: string) {
  return access((db) => db.getAllAsync<CalendarWorkout>(`
    SELECT json_extract(body, '$.date') AS date, json_extract(body, '$.day_type') AS day_type,
      json_extract(body, '$.day_id') AS day_id, ended_at
    FROM workout_sessions WHERE json_extract(body, '$.date') BETWEEN ? AND ?
    ORDER BY ended_at IS NULL DESC, started_at DESC, session_id
  `, first, last));
}

export function getDashboardDayWorkouts(date: string, dayId: string | null, useNextPlanDay: boolean) {
  return access(async (db) => {
    const rows = await db.getAllAsync<{ session_id: string }>(`
      SELECT session_id FROM workout_sessions WHERE json_extract(body, '$.date') = ?
      ORDER BY ended_at IS NULL DESC, started_at DESC, session_id
    `, date);
    const sessions: WorkoutSession[] = [];
    for (const { session_id } of rows) {
      const session = await readSession(db, session_id);
      if (session) sessions.push(session);
    }
    const activeWorkout = await db.getFirstAsync<{ session_id: string }>(
      'SELECT session_id FROM workout_sessions WHERE ended_at IS NULL',
    );
    const assignmentRow = await db.getFirstAsync<{
      assignment_type: CalendarAssignmentType; template_id: string | null; day_snapshot: string | null;
      source: CalendarAssignmentSource; updated_at: string;
    }>('SELECT assignment_type, template_id, day_snapshot, source, updated_at FROM calendar_assignments WHERE date = ?', date);
    const assignment = assignmentRow ? mapCalendarAssignment({ date, ...assignmentRow }) : null;
    let planId = await readActivePlanId(db);
    let day: PlanDay | undefined;
    if (assignment?.source === 'manual' || assignment?.source === 'feed') {
      if (assignment.assignment_type === 'template' && assignment.day_snapshot) {
        day = assignment.day_snapshot;
        planId = assignment.template_id ? `calendar:${assignment.template_id}` : undefined;
      } else {
        day = undefined;
        planId = undefined;
      }
    } else if (planId && (dayId || useNextPlanDay && !sessions.length)) {
      const [active] = await readPlans(db, planId);
      if (dayId) {
        day = active?.plan.days.find((value) => value.day_id === dayId);
        if (!day) {
          const match = await db.getFirstAsync<{ plan_id: string }>(`
            SELECT p.plan_id FROM plan_days d JOIN plans p USING (plan_id)
            WHERE d.day_id = ? AND p.is_free = 0 ORDER BY p.created_at DESC, p.plan_id LIMIT 1
          `, dayId);
          if (match) {
            planId = match.plan_id;
            const [plan] = await readPlans(db, planId);
            day = plan?.plan.days.find((value) => value.day_id === dayId);
          }
        }
      } else if (active?.plan.days.length) {
        const recent = await db.getFirstAsync<{ day_id: string }>(`
          SELECT json_extract(s.body, '$.day_id') AS day_id FROM workout_sessions s
          JOIN plan_days d ON d.plan_id = ? AND d.day_id = json_extract(s.body, '$.day_id')
          WHERE s.ended_at IS NOT NULL AND json_extract(s.body, '$.source_plan_id') = d.plan_id
            AND json_extract(s.body, '$.date') <= ?
          ORDER BY s.ended_at DESC, s.session_id LIMIT 1
        `, planId, date);
        const index = active.plan.days.findIndex((value) => value.day_id === recent?.day_id);
        day = active.plan.days[(index + 1) % active.plan.days.length];
      }
    }
    return { sessions, planned: day && planId ? { planId, day } : null, assignment, hasActiveWorkout: Boolean(activeWorkout) };
  });
}

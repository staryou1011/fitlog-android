import { fromByteArray, toByteArray } from 'base64-js';
import {
  getCloudUpload, getDailySteps, getDashboardSource, getWorkoutSession, getWorkoutUploadConfig,
  listQueuedUploads, saveCloudUpload, type CloudUploadRecord, type WorkoutUploadConfig,
} from '../db/database';
import { buildWorkoutLog } from './logExport';
import { dashboardEndpoint, readDashboardToken } from './dashboardFeed';
import { activityPath, buildActivityLog, uploadTarget, type ActivityLog } from './steps';
import type { DashboardSource } from '../types/dashboardFeed';

export type { WorkoutUploadConfig } from '../db/database';
export interface ContentsResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}
export type ContentsFetcher = (url: string, options: { method?: string; headers: Record<string, string>; body?: string }) => Promise<ContentsResponse>;
type UploadOptions = { forceOverwrite?: boolean; fetcher?: ContentsFetcher };

export function makeWorkoutUploadPath(date: string, sessionId: string, rootPath = 'inbox/workouts') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('训练日期格式无效');
  if (!/^[A-Za-z0-9_-]+$/.test(sessionId)) throw new Error('训练编号包含不安全文件名字符');
  const cleanRoot = rootPath.split('/').filter(Boolean);
  if (!cleanRoot.length || cleanRoot.some((part) => part === '.' || part === '..' || !/^[A-Za-z0-9._-]+$/.test(part))) throw new Error('上传目录格式无效');
  return `${cleanRoot.join('/')}/${date}_${sessionId}.json`;
}

export function hashWorkoutPayload(payload: string) {
  let hash = 2166136261;
  for (let index = 0; index < payload.length; index += 1) {
    hash ^= payload.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function normalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, normalizeJson(item)]));
  }
  return value;
}

export function samePayload(remote: string, local: string, sessionId?: string) {
  try {
    const remoteValue = JSON.parse(remote) as Record<string, unknown>;
    const localValue = JSON.parse(local) as Record<string, unknown>;
    if (sessionId && remoteValue.session_id !== sessionId) return false;
    return JSON.stringify(normalizeJson(remoteValue)) === JSON.stringify(normalizeJson(localValue));
  } catch {
    return !sessionId && remote.trim() === local.trim();
  }
}

function errorForStatus(status: number) {
  if (status === 401) return '上传失败，GitHub Token 无效或已过期';
  if (status === 403) return '上传失败，令牌没有 Contents: Read and write 权限';
  if (status === 404) return '上传失败，仓库、分支或目录不存在';
  if (status === 409 || status === 422) return '上传冲突，远端文件已变化，请重试';
  return `上传失败（HTTP ${status}）`;
}

const defaultFetcher: ContentsFetcher = async (url, options) => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function request() {
    const response = await fetch(url, { ...options, signal: controller.signal, credentials: 'omit', redirect: 'error' });
    if (response.url && response.url !== url) throw new Error('仓库地址已更改，请重新配置');
    const body = response.ok ? await response.json() : null;
    return { ok: response.ok, status: response.status, json: async () => body };
  }
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('上传超时')), 12_000);
    });
    return await Promise.race([request(), deadline]);
  } catch {
    throw new Error('上传连接失败或超时，请检查网络后重试');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
};

let pending: Promise<unknown> = Promise.resolve();
function serialize<T>(action: () => Promise<T>) {
  const result = pending.then(action);
  pending = result.catch(() => undefined);
  return result;
}

async function openPrivateRepo(source: DashboardSource, fetcher: ContentsFetcher) {
  if (source.mode !== 'github') throw new Error('请先配置 GitHub 私有仓看板源');
  const endpoint = dashboardEndpoint(source);
  if (!endpoint) throw new Error('请先配置 GitHub 同步地址');
  const token = await readDashboardToken(endpoint);
  if (!token) throw new Error('请先为当前看板源保存 GitHub Token');
  const base = `https://api.github.com/repos/${source.repo}`;
  const headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const response = await fetcher(base, { headers });
  if (!response.ok) throw new Error(errorForStatus(response.status));
  const repo = await response.json() as { private?: boolean; full_name?: string; default_branch?: string };
  if (repo?.private !== true || repo.full_name?.toLowerCase() !== source.repo.toLowerCase()) {
    throw new Error('未确认当前仓库为私有仓库，已停止上传');
  }
  const branch = source.branch || repo.default_branch;
  if (!branch) throw new Error('请先设置看板分支');
  return { base, source, headers, branch, fetcher, target: `${source.repo.toLowerCase()}:${branch}` };
}

type UploadClient = Awaited<ReturnType<typeof openPrivateRepo>>;

async function prepareUpload(source: DashboardSource, options: UploadOptions, id: string, path: string, activity?: ActivityLog) {
  try {
    return await openPrivateRepo(source, options.fetcher ?? defaultFetcher);
  } catch (error) {
    const previous = await getCloudUpload(id);
    const target = uploadTarget(source);
    if (target && path !== source.path && previous?.status !== 'conflict' && previous?.status !== 'uploaded'
      && (!previous?.target || previous.target === target)) {
      const message = error instanceof Error ? error.message : '私有仓检查失败';
      await saveCloudUpload({
        session_id: id, path, target, payload_hash: previous?.payload_hash ?? '', remote_sha: previous?.remote_sha ?? null,
        status: /连接失败|超时/.test(message) ? 'pending' : 'failed', attempts: (previous?.attempts ?? 0) + 1,
        last_error: message, updated_at: new Date().toISOString(),
      }, activity);
    }
    throw error;
  }
}

function checkWorkoutTarget(config: WorkoutUploadConfig, source: DashboardSource) {
  if (config.repo && config.repo.toLowerCase() !== source.repo.toLowerCase()) throw new Error('上传目标仓库与看板源不同，请先切换到目标仓库');
  if (config.branch && config.branch !== source.branch) throw new Error('上传目标分支与看板源不同，请先检查设置');
}

async function uploadFile(client: UploadClient, id: string, path: string, log: ActivityLog | ReturnType<typeof buildWorkoutLog>, force = false) {
  const { source, target, base, branch, fetcher, headers } = client;
  if (path === source.path) throw new Error('上传路径与看板文件冲突，已停止上传');
  const activity = log.schema_version === 'activity-log.v1' ? log : undefined;
  const saved = await getCloudUpload(id);
  const previous = saved?.target === target && saved.path === path ? saved : null;
  const payload = JSON.stringify(log, null, 2) + '\n';
  const endpoint = `${base}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  const record: CloudUploadRecord = {
    session_id: id, path, target, payload_hash: hashWorkoutPayload(payload), status: 'pending',
    remote_sha: previous?.remote_sha ?? null, attempts: (previous?.attempts ?? 0) + 1,
    updated_at: new Date().toISOString(), last_error: null,
  };
  async function finish(status: 'uploaded' | 'conflict', sha: string | null) {
    await saveCloudUpload({ ...record, status, ...(status === 'uploaded' ? { remote_sha: sha, attempts: 0 }
      : { conflict_sha: sha, last_error: '远端文件不同，请确认后覆盖' }) }, activity);
    return { status, path };
  }
  try {
    const current = await fetcher(`${endpoint}?ref=${encodeURIComponent(branch)}`, { headers });
    let sha: string | undefined;
    if (current.status === 200) {
      const file = await current.json() as { sha?: unknown; content?: unknown; type?: string };
      if (typeof file?.sha !== 'string' || !file.sha || file.type && file.type !== 'file' || typeof file.content !== 'string') {
        throw new Error('无法验证远端文件，请检查目录');
      }
      sha = file.sha;
      const remote = new TextDecoder('utf-8', { fatal: true }).decode(toByteArray(file.content.replace(/\s/g, '')));
      if (samePayload(remote, payload, activity ? undefined : id)) return finish('uploaded', sha);
      const confirmed = force && previous?.status === 'conflict' && previous.conflict_sha === sha;
      if (!confirmed && (!activity || previous?.remote_sha !== sha)) return finish('conflict', sha);
    } else if (current.status !== 404) throw new Error(errorForStatus(current.status));
    const result = await fetcher(endpoint, {
      method: 'PUT', headers,
      body: JSON.stringify({ message: `FitLog upload ${id}`, branch, content: fromByteArray(new TextEncoder().encode(payload)), sha }),
    });
    if (!result.ok) throw new Error(errorForStatus(result.status));
    const response = await result.json() as { content?: { sha?: string } };
    return finish('uploaded', response?.content?.sha ?? null);
  } catch (error) {
    const message = error instanceof Error ? error.message : '上传失败，请重试';
    const status = message.includes('冲突') ? 'conflict' : /Token|令牌|权限|仓库|目录/.test(message) ? 'failed' : 'pending';
    await saveCloudUpload({ ...record, status, last_error: message }, activity);
    throw error;
  }
}

async function uploadWorkout(client: UploadClient, sessionId: string, config: WorkoutUploadConfig, force = false) {
  checkWorkoutTarget(config, { ...client.source, branch: client.branch });
  const session = await getWorkoutSession(sessionId);
  if (!session) throw new Error('找不到这次训练记录');
  return uploadFile(client, sessionId, makeWorkoutUploadPath(session.date, sessionId, config.rootPath), buildWorkoutLog(session), force);
}

export function uploadWorkoutLog(sessionId: string, options: UploadOptions = {}) {
  return serialize(async () => {
    const source = await getDashboardSource();
    const config = await getWorkoutUploadConfig();
    checkWorkoutTarget(config, { ...source, branch: source.branch || config.branch });
    const session = await getWorkoutSession(sessionId);
    if (!session) throw new Error('找不到这次训练记录');
    const path = makeWorkoutUploadPath(session.date, sessionId, config.rootPath);
    const log = buildWorkoutLog(session);
    const client = await prepareUpload(source, options, sessionId, path);
    checkWorkoutTarget(config, { ...source, branch: client.branch });
    return uploadFile(client, sessionId, path, log, options.forceOverwrite);
  });
}

async function uploadDay(client: UploadClient, date: string, force = false) {
  const path = activityPath(date);
  const log = buildActivityLog((await getDailySteps(date))[0]);
  if (!log) throw new Error('没有可上传的完整步数');
  return uploadFile(client, `activity:${date}`, path, log, force);
}

export function uploadActivity(date: string, options: UploadOptions = {}) {
  return serialize(async () => {
    const source = await getDashboardSource();
    const path = activityPath(date);
    const log = buildActivityLog((await getDailySteps(date))[0]);
    if (!log) throw new Error('没有可上传的完整步数');
    const id = `activity:${date}`;
    const client = await prepareUpload(source, options, id, path, log);
    return uploadFile(client, id, path, log, options.forceOverwrite);
  });
}

export function uploadQueuedRecords(automatic: boolean, fetcher: ContentsFetcher = defaultFetcher) {
  return serialize(async () => {
    const source = await getDashboardSource();
    if (source.mode !== 'github' || !source.uploadActivity || automatic && (!source.autoSync || !source.autoUpload)) return null;
    const queue = await listQueuedUploads();
    if (!queue.length) return null;
    const client = await openPrivateRepo(source, fetcher);
    const config = await getWorkoutUploadConfig();
    const started = Date.now();
    let uploaded = 0;
    let skipped = 0;
    const eligible = queue.filter((row) => row.target === client.target || row.target === uploadTarget(source)
      || (!row.target && row.session_id.startsWith('activity:')));
    for (const row of eligible.slice(0, 8)) {
      if (Date.now() - started > 15_000) break;
      try {
        const result = row.session_id.startsWith('activity:')
          ? await uploadDay(client, row.session_id.slice(9))
          : await uploadWorkout(client, row.session_id, config);
        if (result.status === 'uploaded') uploaded++;
        else skipped++;
      } catch { skipped++; }
    }
    return { uploaded, pending: queue.length - uploaded, skipped };
  });
}

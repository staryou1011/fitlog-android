import { fromByteArray, toByteArray } from 'base64-js';
import { getCloudUpload, getDashboardSource, getWorkoutSession, getWorkoutUploadConfig, saveCloudUpload } from '../db/database';
import { buildWorkoutLog } from './logExport';
import { dashboardEndpoint, readConfiguredGitHubToken, readDashboardToken } from './dashboardFeed';

export interface WorkoutUploadConfig {
  repo: string;
  branch: string;
  rootPath: string;
}

export interface ContentsResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type ContentsFetcher = (url: string, options: { method?: string; headers: Record<string, string>; body?: string }) => Promise<ContentsResponse>;

const apiBase = 'https://api.github.com';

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

function parseContents(value: unknown): { content: string; sha: string | null } {
  if (!value || typeof value !== 'object') return { content: '', sha: null };
  const record = value as Record<string, unknown>;
  const content = typeof record.content === 'string' ? record.content.replace(/\s/g, '') : '';
  if (!content) return { content: '', sha: typeof record.sha === 'string' ? record.sha : null };
  try { return { content: new TextDecoder('utf-8', { fatal: true }).decode(toByteArray(content)), sha: typeof record.sha === 'string' ? record.sha : null }; }
  catch { return { content: '', sha: typeof record.sha === 'string' ? record.sha : null }; }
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
  if (status === 409) return '上传冲突，远端文件已变化，请重试';
  return `上传失败（HTTP ${status}）`;
}

async function defaultFetcher(url: string, options: Parameters<ContentsFetcher>[1]) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      credentials: 'omit',
    } as RequestInit);
    return { ok: response.ok, status: response.status, json: () => response.json() };
  } catch (error) {
    if (controller.signal.aborted) throw new Error('上传超时，请检查网络后重试');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function uploadWithConfig(sessionId: string, config: WorkoutUploadConfig, token: string, forceOverwrite: boolean, fetcher: ContentsFetcher) {
  const session = await getWorkoutSession(sessionId);
  if (!session) throw new Error('找不到这次训练记录');
  const log = buildWorkoutLog(session);
  const payload = JSON.stringify(log, null, 2) + '\n';
  const payloadHash = hashWorkoutPayload(payload);
  const path = makeWorkoutUploadPath(session.date, session.session_id, config.rootPath);
  const endpoint = `${apiBase}/repos/${config.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  const headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const current = await fetcher(`${endpoint}?ref=${encodeURIComponent(config.branch)}`, { headers });
  let remoteSha: string | null = null;
  let remotePayload = '';
  if (current.status === 200) {
    const parsed = parseContents(await current.json());
    remoteSha = parsed.sha;
    remotePayload = parsed.content;
    if (!forceOverwrite && samePayload(remotePayload, payload, sessionId)) {
      await saveCloudUpload({ session_id: sessionId, path, payload_hash: payloadHash, status: 'uploaded', remote_sha: remoteSha, attempts: 0, last_error: null, updated_at: new Date().toISOString() });
      return { status: 'uploaded' as const, path };
    }
    if (!forceOverwrite) {
      const record = await getCloudUpload(sessionId);
      await saveCloudUpload({ session_id: sessionId, path, payload_hash: payloadHash, status: 'conflict', remote_sha: remoteSha, attempts: (record?.attempts ?? 0) + 1, last_error: '远端文件内容不同，等待确认覆盖', updated_at: new Date().toISOString() });
      return { status: 'conflict' as const, path };
    }
  } else if (current.status !== 404) {
    throw new Error(errorForStatus(current.status));
  }
  const record = await getCloudUpload(sessionId);
  const result = await fetcher(endpoint, {
    method: 'PUT', headers,
    body: JSON.stringify({ message: `FitLog upload ${sessionId}`, branch: config.branch, content: fromByteArray(new TextEncoder().encode(payload)), ...(remoteSha ? { sha: remoteSha } : {}) }),
  });
  if (!result.ok) throw new Error(errorForStatus(result.status));
  const response = await result.json();
  const responseRecord = response && typeof response === 'object' ? response as Record<string, unknown> : {};
  const content = responseRecord.content && typeof responseRecord.content === 'object' ? responseRecord.content as Record<string, unknown> : {};
  await saveCloudUpload({ session_id: sessionId, path, payload_hash: payloadHash, status: 'uploaded', remote_sha: typeof content.sha === 'string' ? content.sha : remoteSha, attempts: (record?.attempts ?? 0) + 1, last_error: null, updated_at: new Date().toISOString() });
  return { status: 'uploaded' as const, path };
}

export async function uploadWorkoutLog(sessionId: string, options: { forceOverwrite?: boolean; fetcher?: ContentsFetcher } = {}) {
  const source = await getDashboardSource();
  const saved = await getWorkoutUploadConfig();
  const repo = saved.repo || source.repo;
  const branch = saved.branch || source.branch || 'main';
  if (source.mode !== 'github' && !repo) throw new Error('请先在设置中配置 GitHub 上传仓库');
  if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error('GitHub 仓库格式应为 owner/repo');
  if (saved.repo && source.mode === 'github' && source.repo && saved.repo !== source.repo) {
    throw new Error('上传目标仓库与看板源不同，请先切换到目标仓库并保存具有对应权限的 Token');
  }
  const endpoint = dashboardEndpoint({ ...source, mode: 'github', repo, branch, path: source.path || 'dashboard-feed.json' });
  if (!endpoint) throw new Error('请先配置 GitHub 同步地址');
  const token = await readDashboardToken(endpoint) ?? await readConfiguredGitHubToken();
  if (!token) throw new Error('请先保存 GitHub Token');
  const config: WorkoutUploadConfig = { repo, branch, rootPath: saved.rootPath || 'inbox/workouts' };
  const fetcher = options.fetcher ?? defaultFetcher;
  try { return await uploadWithConfig(sessionId, config, token, Boolean(options.forceOverwrite), fetcher); }
  catch (error) {
    const record = await getCloudUpload(sessionId);
    const message = error instanceof Error ? error.message : '上传失败，请重试';
    const session = await getWorkoutSession(sessionId);
    const path = session ? makeWorkoutUploadPath(session.date, session.session_id, config.rootPath) : record?.path ?? '';
    const failed = /HTTP 401|HTTP 403|HTTP 404|Token|令牌|权限|仓库|目录/.test(message);
    const conflict = message.includes('冲突');
    await saveCloudUpload({ session_id: sessionId, path, payload_hash: record?.payload_hash ?? '', status: conflict ? 'conflict' : failed ? 'failed' : 'pending', remote_sha: record?.remote_sha ?? null, attempts: (record?.attempts ?? 0) + 1, last_error: message, updated_at: new Date().toISOString() });
    throw error;
  }
}

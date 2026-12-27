import { toByteArray } from 'base64-js';
import {
  clearDashboardCache, getDashboardSource, getDashboardSyncInfo, saveDashboardFeed, saveDashboardSource,
} from '../db/database';
import type { DashboardFeed, DashboardSource } from '../types/dashboardFeed';
import { MAX_FEED_SIZE, parseDashboardFeed, readFeedJson, validateDashboardFeed } from './dashboardFeedSchema';

export { parseDashboardFeed } from './dashboardFeedSchema';

const credentialKey = 'dashboard-feed-credential-v1';
const githubContents = /^\/repos\/[^/]+\/[^/]+\/contents\/.+/;

function isGithubContentsEndpoint(value: string) {
  try {
    const endpoint = new URL(value);
    return endpoint.origin === 'https://api.github.com' && githubContents.test(endpoint.pathname);
  } catch {
    return false;
  }
}

function isLanHost(host: string) {
  const octets = host.split('.').map(Number);
  const [first, second] = octets;
  return host === 'localhost' || host.endsWith('.local') || host === '[::1]' || /^\[f[cd][0-9a-f]{2}:/.test(host)
    || (octets.length === 4 && octets.every((part) => Number.isInteger(part) && part >= 0 && part < 256)
      && (first === 10 || first === 127 || first === 192 && second === 168 || first === 172 && second >= 16 && second <= 31));
}

function httpEndpoint(input: string): URL {
  let url: URL;
  try {
    if (!/^https?:\/\/[^/]/i.test(input) || /[\u0000-\u0020\\]/.test(input)) throw new Error();
    url = new URL(input);
    if (url.username || url.password || /#/.test(input)) throw new Error();
  } catch {
    throw new Error('请输入有效的 HTTPS 或局域网 HTTP 地址，令牌请填写在单独的字段');
  }
  if (url.protocol === 'http:' && !isLanHost(url.hostname)) throw new Error('公网同步源需要使用 HTTPS');
  return url;
}

export function dashboardEndpoint(source: DashboardSource): URL | null {
  if (source.mode === 'url') return source.url ? httpEndpoint(source.url) : null;
  if (!source.repo && !source.path) return null;
  if (!/^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i.test(source.repo) || source.repo.split('/').some((value) => value === '.' || value === '..')) {
    throw new Error('GitHub 仓库格式应为 owner/repo');
  }
  const path = source.path.split('/');
  if (path.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error('请输入 GitHub 仓库中的文件路径，例如 feeds/dashboard-feed.json');
  }
  const branch = source.branch ? '?ref=' + encodeURIComponent(source.branch) : '';
  return new URL('https://api.github.com/repos/' + source.repo + '/contents/' + path.map(encodeURIComponent).join('/') + branch);
}

function normalizeSource(source: DashboardSource): DashboardSource {
  return {
    mode: source.mode, url: source.url.trim(), repo: source.repo.trim(),
    branch: source.branch.trim(), path: source.path.trim(), autoSync: source.autoSync,
    ...(source.mode === 'github' && source.uploadActivity ? { uploadActivity: true, autoUpload: Boolean(source.autoUpload) } : {}),
  };
}

function decodeGithubContents(text: string): DashboardFeed {
  const payload = readFeedJson(text);
  if (payload && typeof payload === 'object' && 'encoding' in payload && payload.encoding === 'base64' && 'content' in payload
    && !('schema_version' in payload)) {
    try {
      if (typeof payload.content !== 'string') throw new Error();
      const encoded = payload.content.replace(/\s/g, '');
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) || encoded.length % 4 !== 0) throw new Error();
      if (encoded.length > 4 * Math.ceil(MAX_FEED_SIZE / 3)) throw new Error();
      text = new TextDecoder('utf-8', { fatal: true }).decode(toByteArray(encoded));
    } catch {
      throw new Error('无法解码 GitHub 文件内容，请检查是否为 UTF-8 JSON');
    }
    return parseDashboardFeed(text);
  }
  if (text.length > MAX_FEED_SIZE) throw new Error('面板数据超过 5 MB');
  return validateDashboardFeed(payload);
}

interface FeedResponse {
  ok: boolean;
  status: number;
  url?: string;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

type FetchFeed = (url: string, options: {
  headers: Record<string, string>; signal: AbortSignal; credentials: 'omit';
}) => Promise<FeedResponse>;

async function nativeFetch(...args: Parameters<FetchFeed>): Promise<FeedResponse> {
  const { fetch } = await import('expo/fetch');
  return fetch(...args);
}

export async function fetchDashboardFeed(endpoint: URL, {
  token, etag, fetcher = nativeFetch, timeoutMs = 12_000,
}: { token?: string; etag?: string | null; fetcher?: FetchFeed; timeoutMs?: number } = {}) {
  const github = endpoint.origin === 'https://api.github.com' && githubContents.test(endpoint.pathname);
  const headers: Record<string, string> = {
    Accept: github ? 'application/vnd.github.raw+json' : 'application/json',
    'Cache-Control': 'no-store, no-cache',
  };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (etag) headers['If-None-Match'] = etag;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function readResponse() {
    let response: FeedResponse;
    try {
      response = await fetcher(endpoint.href, { headers, signal: controller.signal, credentials: 'omit' });
    } catch {
      throw new Error('连接失败，请检查网络与同步地址');
    }
    if (response.url && httpEndpoint(response.url).origin !== endpoint.origin) {
      throw new Error('同步地址重定向到了其他站点，请填写最终地址');
    }
    if (response.status === 304 && etag) return { feed: null, etag: response.headers.get('etag') ?? etag };
    if (!response.ok) {
      const hint = response.status === 401 || response.status === 403 ? '，请检查令牌与访问权限'
        : response.status === 404 ? '，请检查文件路径、分支与访问权限' : '';
      throw new Error(`同步服务器返回 HTTP ${response.status}${hint}`);
    }
    const limit = github ? MAX_FEED_SIZE * 2 : MAX_FEED_SIZE;
    if (Number(response.headers.get('content-length')) > limit) throw new Error('面板数据超过 5 MB');
    const body = await response.text().catch(() => { throw new Error('读取同步响应失败，请重试'); });
    if (body.length > limit) throw new Error('面板数据超过 5 MB');
    return {
      feed: github ? decodeGithubContents(body) : parseDashboardFeed(body),
      etag: response.headers.get('etag'),
    };
  }

  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('同步超时，请检查网络后重试'));
        controller.abort();
      }, timeoutMs);
    });
    return await Promise.race([readResponse(), deadline]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

interface StoredCredential { endpoint: string; token: string }

async function readCredential(): Promise<StoredCredential | null> {
  const secureStore = await import('expo-secure-store');
  const value = await secureStore.getItemAsync(credentialKey);
  return value ? JSON.parse(value) as StoredCredential : null;
}

export async function readDashboardToken(endpoint: URL): Promise<string | null> {
  const credential = await readCredential();
  return credential?.endpoint === endpoint.href ? credential.token : null;
}

export async function readConfiguredGitHubToken(): Promise<string | null> {
  const credential = await readCredential();
  return credential && isGithubContentsEndpoint(credential.endpoint) ? credential.token : null;
}

async function writeCredential(value: StoredCredential | null) {
  const secureStore = await import('expo-secure-store');
  if (value) await secureStore.setItemAsync(credentialKey, JSON.stringify(value), {
    keychainAccessible: secureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  else await secureStore.deleteItemAsync(credentialKey);
}

let pending: Promise<unknown> = Promise.resolve();
function serialize<T>(action: () => Promise<T>): Promise<T> {
  const result = pending.then(action);
  pending = result.catch(() => undefined);
  return result;
}

export async function readDashboardConfig() {
  const source = await getDashboardSource();
  const endpoint = dashboardEndpoint(source);
  const credential = endpoint ? await readCredential() : null;
  return { source, hasToken: Boolean(endpoint && credential?.endpoint === endpoint.href) };
}

async function saveConfig(draft: DashboardSource, newToken?: string) {
  const source = normalizeSource(draft);
  const endpoint = dashboardEndpoint(source)?.href;
  const oldSource = await getDashboardSource();
  const oldEndpoint = dashboardEndpoint(oldSource)?.href;
  const oldCredential = await readCredential();
  const token = newToken?.trim() ?? (oldCredential?.endpoint === endpoint ? oldCredential?.token : undefined);
  if (token && !/^[A-Za-z0-9._~+/-]+=*$/.test(token)) throw new Error('Bearer 令牌含有无效字符');
  if (token && !endpoint) throw new Error('请先填写同步地址');
  const nextCredential = token && endpoint ? { endpoint, token } : null;
  const changed = oldCredential?.token !== nextCredential?.token || oldCredential?.endpoint !== nextCredential?.endpoint;
  if (changed) await writeCredential(nextCredential);
  try {
    await saveDashboardSource(source, changed || oldEndpoint !== endpoint);
  } catch (error) {
    if (changed) await writeCredential(oldCredential);
    throw error;
  }
  return source;
}

export function configureDashboard(source: DashboardSource, token?: string) {
  return serialize(() => saveConfig(source, token));
}

async function sync(source: DashboardSource, fetcher?: FetchFeed) {
  const endpoint = dashboardEndpoint(source);
  if (!endpoint) throw new Error('请先设置同步地址，或导入本地面板 JSON');
  try {
    const [credential, cache] = await Promise.all([readCredential(), getDashboardSyncInfo()]);
    const { feed, etag } = await fetchDashboardFeed(endpoint, {
      token: credential?.endpoint === endpoint.href ? credential.token : undefined, etag: cache.etag, fetcher,
    });
    await saveDashboardFeed(feed, { preview: false, lastSyncedAt: new Date().toISOString(), etag, error: null });
    return feed ? `同步成功，已更新 ${Object.keys(feed.days).length} 天` : '面板已是最新';
  } catch (error) {
    await saveDashboardFeed(null, { error: error instanceof Error ? error.message : '同步失败，请重试' });
    throw error;
  }
}

export function refreshDashboardFeed({ automatic = false, fetcher }: { automatic?: boolean; fetcher?: FetchFeed } = {}) {
  return serialize(async () => {
    const source = await getDashboardSource();
    if (automatic && (!source.autoSync || !dashboardEndpoint(source))) return null;
    return sync(source, fetcher);
  });
}

export function testDashboardSource(source: DashboardSource, token?: string) {
  return serialize(async () => sync(await saveConfig(source, token)));
}

export function importDashboardFeed(text: string) {
  return serialize(async () => {
    const feed = parseDashboardFeed(text);
    await saveDashboardFeed(feed, { preview: false, etag: null, error: null });
    return `导入成功，已更新 ${Object.keys(feed.days).length} 天`;
  });
}

export async function pickDashboardFeedFile() {
  const [picker, fs] = await Promise.all([import('expo-document-picker'), import('expo-file-system')]);
  const file = await picker.getDocumentAsync({
    type: ['application/json', 'text/plain', 'application/octet-stream'], copyToCacheDirectory: true,
  });
  if (file.canceled) return null;
  const [{ uri, size }] = file.assets;
  try {
    if (size !== undefined && size > MAX_FEED_SIZE) throw new Error('面板文件超过 5 MB');
    return await importDashboardFeed(await fs.readAsStringAsync(uri));
  } finally {
    if (fs.cacheDirectory && uri.startsWith(fs.cacheDirectory)) {
      await fs.deleteAsync(uri, { idempotent: true }).catch(() => {});
    }
  }
}

export function restoreDashboardPreview() {
  return serialize(async () => {
    await saveDashboardFeed(null, { preview: true });
    return '已恢复示例预览';
  });
}

export function removeDashboardCache() {
  return serialize(async () => {
    await clearDashboardCache();
    return '已清空同步缓存';
  });
}

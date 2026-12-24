import appConfig from '../../app.json';

export const DEFAULT_GITHUB_REPO = 'staryou1011/fitlog-android';

export function getAppVersion(): string {
  return (require('expo-constants') as typeof import('expo-constants')).default.expoConfig?.version ?? appConfig.expo.version;
}

export interface ReleaseCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseName: string;
  releaseNotes: string;
  publishedAt: string;
  htmlUrl: string;
  apkAsset: {
    name: string;
    sizeBytes: number;
    downloadUrl: string;
  } | null;
}

export interface DownloadProgress {
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
}

const RELEASE_CHECK_TIMEOUT_MS = 10_000;
const SEMVER = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\da-z-]+(?:\.[\da-z-]+)*))?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?$/i;
const NUMBER_IDENTIFIER = /^\d+$/;
const HTTP_URL = /^https?:\/\/[^\s\\/?#]+(?:[/?#][^\s\\]*)?$/i;
let downloadSequence = 0;

function parseSemver(version: string) {
  const match = SEMVER.exec(version.trim());
  const prerelease = match?.[4]?.split('.') ?? [];
  if (!match || prerelease.some((part) => /^0\d+$/.test(part))) {
    throw new Error(`版本号格式无效（${version}）。`);
  }
  return { core: match.slice(1, 4), prerelease };
}

function compareIdentifiers(a: string, b: string): -1 | 0 | 1 {
  if (a === b) return 0;
  const aIsNumber = NUMBER_IDENTIFIER.test(a);
  const bIsNumber = NUMBER_IDENTIFIER.test(b);
  if (aIsNumber !== bIsNumber) return aIsNumber ? -1 : 1;
  if (aIsNumber && a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a < b ? -1 : 1;
}

export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const left = parseSemver(a);
  const right = parseSemver(b);
  for (let index = 0; index < left.core.length; index++) {
    const order = compareIdentifiers(left.core[index], right.core[index]);
    if (order !== 0) return order;
  }
  if (left.prerelease.length === 0 && right.prerelease.length > 0) return 1;
  if (right.prerelease.length === 0 && left.prerelease.length > 0) return -1;
  for (let index = 0; index < Math.min(left.prerelease.length, right.prerelease.length); index++) {
    const order = compareIdentifiers(left.prerelease[index], right.prerelease[index]);
    if (order !== 0) return order;
  }
  if (left.prerelease.length === right.prerelease.length) return 0;
  return left.prerelease.length < right.prerelease.length ? -1 : 1;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : null;
}

export function parseGitHubRelease(payload: unknown, currentVersion: string): ReleaseCheckResult {
  const release = asRecord(payload);
  if (typeof release?.tag_name !== 'string' || !release.tag_name.trim()) {
    throw new Error('GitHub 发布信息缺少版本号。');
  }

  const latestVersion = release.tag_name.trim();
  const assets: unknown[] = Array.isArray(release.assets) ? release.assets : [];
  let apkAsset: ReleaseCheckResult['apkAsset'] = null;
  for (const value of assets) {
    const asset = asRecord(value);
    const name = asset?.name;
    const downloadUrl = asset?.browser_download_url;
    if (typeof name !== 'string' || !/\.apk$/i.test(name) ||
        typeof downloadUrl !== 'string' || !HTTP_URL.test(downloadUrl)) {
      continue;
    }
    const size = asset?.size;
    const sizeBytes = typeof size === 'number' && Number.isSafeInteger(size) && size > 0 ? size : 0;
    const candidate = { name, sizeBytes, downloadUrl };
    if (/^fitlog-.*\.apk$/i.test(name)) {
      apkAsset = candidate;
      break;
    }
    apkAsset ??= candidate;
  }

  return {
    currentVersion,
    latestVersion,
    hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
    releaseName: typeof release.name === 'string' && release.name.trim() ? release.name : latestVersion,
    releaseNotes: typeof release.body === 'string' ? release.body : '',
    publishedAt: typeof release.published_at === 'string' ? release.published_at : '',
    htmlUrl: typeof release.html_url === 'string' ? release.html_url : '',
    apkAsset,
  };
}

export async function checkLatestRelease(options: {
  repo?: string;
  currentVersion?: string;
  apiBaseUrl?: string;
} = {}): Promise<ReleaseCheckResult> {
  const repo = options.repo?.trim() || DEFAULT_GITHUB_REPO;
  const apiBaseUrl = (options.apiBaseUrl?.trim() || 'https://api.github.com').replace(/\/+$/, '');
  const currentVersion = options.currentVersion ?? getAppVersion();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    throw new Error('GitHub 仓库应填写为「所有者/仓库名」。');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RELEASE_CHECK_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(`${apiBaseUrl}/repos/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) throw new Error('检查更新超时，请稍后重试。');
      throw new Error('无法连接 GitHub，请检查网络后重试。');
    }

    if (response.status === 404) throw new Error('该 GitHub 仓库暂无 Release。');
    if (response.status === 403 || response.status === 429) {
      throw new Error('GitHub API 请求受限，请稍后重试。');
    }
    if (!response.ok) throw new Error(`检查更新失败（HTTP ${response.status}）。`);

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (controller.signal.aborted) throw new Error('检查更新超时，请稍后重试。');
      throw new Error('GitHub 返回的发布信息格式无效。');
    }
    return parseGitHubRelease(payload, currentVersion);
  } finally {
    clearTimeout(timeout);
  }
}

export function buildDownloadUrl(rawUrl: string, mirrorPrefix?: string): string {
  const prefix = mirrorPrefix?.trim();
  if (!prefix) return rawUrl;
  if (!HTTP_URL.test(prefix) || /[?#]/.test(prefix)) {
    throw new Error('下载镜像前缀应填写为以 https:// 或 http:// 开头的网址，不含查询参数或锚点。');
  }
  return `${prefix.replace(/\/+$/, '')}/${rawUrl}`;
}

export async function downloadAndInstallApk(
  downloadUrl: string,
  apkFileName: string,
  onProgress?: (progress: DownloadProgress) => void,
  options?: { mirrorPrefix?: string },
): Promise<{ localUri: string; installerLaunched: boolean }> {
  const { Platform } = require('react-native') as typeof import('react-native');
  if (Platform.OS !== 'android') {
    throw new Error('应用内安装仅支持 Android，请使用「浏览器打开下载」。');
  }
  const url = buildDownloadUrl(downloadUrl, options?.mirrorPrefix);
  if (!HTTP_URL.test(downloadUrl)) throw new Error('APK 下载链接无效。');
  if (!/\.apk$/i.test(apkFileName) || /[/\\]/.test(apkFileName)) {
    throw new Error('APK 文件名无效，请使用「浏览器打开下载」。');
  }

  const FileSystem = require('expo-file-system') as typeof import('expo-file-system');
  if (!FileSystem.cacheDirectory) {
    throw new Error('无法访问应用缓存，请使用「浏览器打开下载」。');
  }
  const localUri = `${FileSystem.cacheDirectory}${Date.now()}-${downloadSequence++}-${encodeURIComponent(apkFileName)}`;
  let installerLaunched = false;
  try {
    const download = FileSystem.createDownloadResumable(url, localUri, {}, (event) => {
      const downloadedBytes = event.totalBytesWritten;
      const totalBytes = Math.max(0, event.totalBytesExpectedToWrite);
      const percent = totalBytes > 0 ? Math.min(100, (downloadedBytes / totalBytes) * 100) : 0;
      onProgress?.({ downloadedBytes, totalBytes, percent });
    });
    const result = await download.downloadAsync().catch(() => {
      throw new Error('APK 下载失败，请检查网络或使用「浏览器打开下载」。');
    });
    if (!result) throw new Error('APK 下载中断，请重试或使用「浏览器打开下载」。');
    if (result.status < 200 || result.status >= 300) {
      throw new Error(`APK 下载失败（HTTP ${result.status}），请使用「浏览器打开下载」。`);
    }

    try {
      const { startActivityAsync } = require('expo-intent-launcher') as typeof import('expo-intent-launcher');
      const contentUri = await FileSystem.getContentUriAsync(result.uri);
      const FLAG_GRANT_READ_URI_PERMISSION = 0x00000001;
      const FLAG_ACTIVITY_NEW_TASK = 0x10000000;
      await startActivityAsync('android.intent.action.VIEW', {
        data: contentUri,
        type: 'application/vnd.android.package-archive',
        flags: FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK,
      });
      installerLaunched = true;
      return { localUri: result.uri, installerLaunched };
    } catch {
      throw new Error('无法打开 Android 安装器。请在系统设置中允许 FitLog 安装未知应用，或使用「浏览器打开下载」。');
    }
  } finally {
    // The installer can still be reading the URI after Android returns control to FitLog.
    if (!installerLaunched) await FileSystem.deleteAsync(localUri, { idempotent: true }).catch(() => undefined);
  }
}

export async function openReleaseInBrowser(url: string): Promise<void> {
  if (!HTTP_URL.test(url)) throw new Error('链接无效，无法在浏览器中打开。');
  try {
    const { Linking } = require('react-native') as typeof import('react-native');
    await Linking.openURL(url);
  } catch {
    throw new Error('无法打开浏览器，请检查设备的浏览器设置。');
  }
}

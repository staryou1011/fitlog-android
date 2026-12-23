import * as FileSystem from 'expo-file-system';
import { startActivityAsync } from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';
import {
  buildDownloadUrl,
  checkLatestRelease,
  compareSemver,
  DEFAULT_GITHUB_REPO,
  downloadAndInstallApk,
  openReleaseInBrowser,
  parseGitHubRelease,
} from '../src/services/githubUpdater';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.2.0' } } }));
jest.mock('react-native', () => ({ Platform: { OS: 'android' }, Linking: { openURL: jest.fn() } }));
jest.mock('expo-file-system', () => ({
  cacheDirectory: 'file:///cache/',
  createDownloadResumable: jest.fn(),
  getContentUriAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: jest.fn() }));

const releaseUrl = 'https://github.com/staryou1011/fitlog-android/releases/tag/v0.3.0';
const apkUrl = 'https://github.com/staryou1011/fitlog-android/releases/download/v0.3.0/fitlog-v0.3.0.apk';
const release = {
  tag_name: 'v0.3.0',
  name: 'FitLog 0.3.0',
  body: '训练记录改进。',
  published_at: '2026-12-24T06:00:00Z',
  html_url: releaseUrl,
  assets: [
    { name: 'sha256sums.txt', size: 100, browser_download_url: `${releaseUrl}/sha256sums.txt` },
    { name: 'other.apk', size: 20, browser_download_url: `${releaseUrl}/other.apk` },
    { name: 'fitlog-v0.3.0.apk', size: 45_000_000, browser_download_url: apkUrl },
  ],
};

describe('compareSemver', () => {
  it.each([
    ['v0.1.0', '0.2.1', -1],
    ['  V0.2.1 ', '0.2.1', 0],
    ['v1.2.10', 'v1.2.9', 1],
    ['2.0.0', '1.999.99', 1],
    ['0.10.0', '0.9.99', 1],
    ['0.2.0', '0.2.0-rc.1', 1],
    ['0.2.0-rc.2', '0.2.0-rc.10', -1],
    ['0.2.0-rc', '0.2.0-rc.1', -1],
    ['0.2.0-beta.2', '0.2.0-beta.test', -1],
    ['0.2.0-beta', '0.2.0-rc', -1],
    ['0.2.0-rc.2+first', '0.2.0-rc.2+second', 0],
    ['0.2.0+first', '0.2.0+second', 0],
    ['0.2.0-rc.9007199254740992', '0.2.0-rc.9007199254740993', -1],
  ] as const)('compares %s and %s', (left, right, expected) => {
    expect(compareSemver(left, right)).toBe(expected);
    expect(compareSemver(right, left)).toBe(expected === 0 ? 0 : -expected);
  });

  it.each(['', 'latest', '0.1', '01.0.0', '1.0.0-rc.01', '1.0.0-alpha..1'])('rejects an invalid version %s', (version) => {
    expect(() => compareSemver(version, '1.0.0')).toThrow('版本号格式无效');
  });
});

describe('parseGitHubRelease', () => {
  it('prefers the FitLog APK and includes release metadata', () => {
    expect(parseGitHubRelease(release, '0.2.1')).toEqual({
      currentVersion: '0.2.1',
      latestVersion: 'v0.3.0',
      hasUpdate: true,
      releaseName: 'FitLog 0.3.0',
      releaseNotes: '训练记录改进。',
      publishedAt: '2026-12-24T06:00:00Z',
      htmlUrl: releaseUrl,
      apkAsset: { name: 'fitlog-v0.3.0.apk', sizeBytes: 45_000_000, downloadUrl: apkUrl },
    });
  });

  it('falls back to the first usable APK even with an uppercase extension', () => {
    const otherApk = { ...release.assets[1], name: 'other.APK' };
    expect(parseGitHubRelease({ ...release, assets: [
      { name: 'fitlog-broken.apk', browser_download_url: 'invalid URL' },
      otherApk,
    ] }, '0.2.1').apkAsset).toEqual({
      name: 'other.APK', sizeBytes: 20, downloadUrl: otherApk.browser_download_url,
    });
  });

  it.each(['0.3.0', '0.4.0'])('reports no update from %s', (currentVersion) => {
    expect(parseGitHubRelease(release, currentVersion).hasUpdate).toBe(false);
  });

  it('reports the new release even when no APK is available', () => {
    expect(parseGitHubRelease({ ...release, assets: release.assets.slice(0, 1) }, '0.2.1'))
      .toMatchObject({ hasUpdate: true, apkAsset: null });
  });

  it('handles omitted metadata and assets', () => {
    expect(parseGitHubRelease({ tag_name: 'v1.0.0' }, '1.0.0-rc.1')).toMatchObject({
      hasUpdate: true, releaseName: 'v1.0.0', releaseNotes: '', publishedAt: '', htmlUrl: '', apkAsset: null,
    });
  });

  it.each([null, {}, { tag_name: ' ' }])('rejects missing release versions', (payload) => {
    expect(() => parseGitHubRelease(payload, '1.0.0')).toThrow('缺少版本号');
  });
});

describe('buildDownloadUrl', () => {
  it.each([undefined, '', ' \t '])('downloads directly for an empty prefix', (prefix) => {
    expect(buildDownloadUrl(apkUrl, prefix)).toBe(apkUrl);
  });

  it.each(['https://mirror.example/git', ' https://mirror.example/git/// '])('joins the prefix and GitHub download URL', (prefix) => {
    expect(buildDownloadUrl(apkUrl, prefix)).toBe(`https://mirror.example/git/${apkUrl}`);
  });

  it.each(['mirror.example', 'file:///sdcard', 'https://mirror.example/?url='])('rejects an invalid prefix %s', (prefix) => {
    expect(() => buildDownloadUrl(apkUrl, prefix)).toThrow('下载镜像前缀');
  });
});

describe('checkLatestRelease', () => {
  const originalFetch = globalThis.fetch;
  const fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();

  beforeEach(() => {
    fetchMock.mockReset();
    globalThis.fetch = fetchMock;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('uses the default repository, installed version and GitHub JSON media type', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(release)));
    await expect(checkLatestRelease()).resolves.toMatchObject({ currentVersion: '0.2.0', hasUpdate: true });
    expect(fetchMock).toHaveBeenCalledWith(`https://api.github.com/repos/${DEFAULT_GITHUB_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: expect.any(AbortSignal),
    });
  });

  it('allows a custom repository and API base', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(release)));
    await expect(checkLatestRelease({
      repo: 'another/FitLog', apiBaseUrl: 'https://github.example/api/v3/', currentVersion: '0.3.0',
    })).resolves.toMatchObject({ hasUpdate: false });
    expect(fetchMock.mock.calls[0][0]).toBe('https://github.example/api/v3/repos/another/FitLog/releases/latest');
  });

  it.each([
    [404, '暂无 Release'],
    [403, '请求受限'],
    [429, '请求受限'],
    [500, 'HTTP 500'],
  ] as const)('reports a readable error for HTTP %s', async (status, message) => {
    fetchMock.mockResolvedValue(new Response(null, { status }));
    await expect(checkLatestRelease({ currentVersion: '0.1.0' })).rejects.toThrow(message);
  });

  it('reports a network failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(checkLatestRelease({ currentVersion: '0.1.0' })).rejects.toThrow('无法连接 GitHub');
  });

  it('reports invalid JSON', async () => {
    fetchMock.mockResolvedValue(new Response('invalid JSON'));
    await expect(checkLatestRelease({ currentVersion: '0.1.0' })).rejects.toThrow('发布信息格式无效');
  });

  it('aborts a request after ten seconds and reports a timeout', async () => {
    jest.useFakeTimers();
    fetchMock.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
    }));
    const result = checkLatestRelease({ currentVersion: '0.1.0' });
    const expectation = expect(result).rejects.toThrow('检查更新超时');
    await jest.advanceTimersByTimeAsync(10_000);
    await expectation;
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
});

describe('downloadAndInstallApk', () => {
  const fileName = 'fitlog-v0.3.0.apk';
  const contentUri = 'content://com.staryou1011.fitlog.FileSystemFileProvider/cached_expo_files/update.apk';
  const createDownload = jest.mocked(FileSystem.createDownloadResumable);
  const launch = jest.mocked(startActivityAsync);
  const deleteFile = jest.mocked(FileSystem.deleteAsync);

  beforeEach(() => {
    jest.resetAllMocks();
    createDownload.mockImplementation((_url, uri, _options, onProgress) => ({
      downloadAsync: async () => {
        onProgress?.({ totalBytesWritten: 25, totalBytesExpectedToWrite: 100 });
        return { uri, status: 200, headers: {} };
      },
    }) as FileSystem.DownloadResumable);
    jest.mocked(FileSystem.getContentUriAsync).mockResolvedValue(contentUri);
    deleteFile.mockResolvedValue(undefined);
    launch.mockResolvedValue({ resultCode: 0 });
  });

  afterEach(() => jest.restoreAllMocks());

  it('downloads through the mirror and launches the installer with a readable content URI', async () => {
    const progress = jest.fn();
    const result = await downloadAndInstallApk(apkUrl, fileName, progress, { mirrorPrefix: 'https://mirror.example' });
    expect(result.installerLaunched).toBe(true);
    expect(result.localUri).toMatch(/^file:\/\/\/cache\/.*fitlog-v0\.3\.0\.apk$/);
    expect(createDownload).toHaveBeenCalledWith(`https://mirror.example/${apkUrl}`, result.localUri, {}, expect.any(Function));
    expect(progress).toHaveBeenCalledWith({ downloadedBytes: 25, totalBytes: 100, percent: 25 });
    expect(FileSystem.getContentUriAsync).toHaveBeenCalledWith(result.localUri);
    expect(launch).toHaveBeenCalledWith('android.intent.action.VIEW', {
      data: contentUri, type: 'application/vnd.android.package-archive', flags: 0x10000001,
    });
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('offers a browser fallback and cleans the cache when the installer fails to launch', async () => {
    launch.mockRejectedValue(new Error('No activity handler'));
    await expect(downloadAndInstallApk(apkUrl, fileName)).rejects.toThrow('允许 FitLog 安装未知应用');
    expect(deleteFile).toHaveBeenCalledWith(createDownload.mock.calls[0][1], { idempotent: true });
    await openReleaseInBrowser(apkUrl);
    expect(Linking.openURL).toHaveBeenCalledWith(apkUrl);
  });

  it('offers browser download on non-Android devices without creating a local file', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await expect(downloadAndInstallApk(apkUrl, fileName)).rejects.toThrow('应用内安装仅支持 Android');
    expect(createDownload).not.toHaveBeenCalled();
  });
});

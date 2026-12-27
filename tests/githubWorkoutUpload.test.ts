jest.mock('../src/db/database', () => ({
  getCloudUpload: jest.fn(),
  getDailySteps: jest.fn(),
  listQueuedUploads: jest.fn(),
  getDashboardSource: jest.fn(),
  getWorkoutSession: jest.fn(),
  getWorkoutUploadConfig: jest.fn(),
  saveCloudUpload: jest.fn(),
}));
jest.mock('../src/services/logExport', () => ({ buildWorkoutLog: jest.fn() }));
jest.mock('../src/services/dashboardFeed', () => ({
  dashboardEndpoint: jest.fn(() => new URL('https://example.test/feed.json')),
  readDashboardToken: jest.fn(async () => 'test-token'),
}));

import { hashWorkoutPayload, makeWorkoutUploadPath, samePayload, uploadActivity, uploadQueuedRecords, uploadWorkoutLog } from '../src/services/githubWorkoutUpload';

const database = jest.requireMock('../src/db/database') as Record<string, jest.Mock>;
const logExport = jest.requireMock('../src/services/logExport') as Record<string, jest.Mock>;
const privateRepo = { ok: true, status: 200, json: async () => ({ private: true, full_name: 'owner/repo', default_branch: 'main' }) };

describe('daily activity private repository uploads', () => {
  const date = '2026-12-25';
  const path = `inbox/activity/${date}.json`;
  const source = { mode: 'github', repo: 'owner/repo', path: 'dashboard-feed.json', branch: 'main', autoSync: true };
  const row = { date, timezone: 'Asia/Shanghai', manual_steps: 0, hc_steps: 40, sensor_steps: 5, updated_at: '2026-12-25T11:10:00Z' };
  const log = { schema_version: 'activity-log.v1', date, timezone: row.timezone, steps: 0, source: 'manual', updated_at: row.updated_at };
  const pending = { session_id: `activity:${date}`, path, target: 'owner/repo:main', remote_sha: 'previous', status: 'pending' };
  const created = { ok: true, status: 201, json: async () => ({ content: { sha: 'written' } }) };
  const remote = (sha: string, payload = { ...log, steps: 22 }) => ({ ok: true, status: 200,
    json: async () => ({ content: Buffer.from(JSON.stringify(payload)).toString('base64'), sha }) });
  beforeEach(() => {
    database.getDashboardSource.mockResolvedValue(source);
    database.getDailySteps.mockResolvedValue([row]);
    database.getCloudUpload.mockResolvedValue(pending);
    database.listQueuedUploads.mockResolvedValue([pending]);
    database.saveCloudUpload.mockResolvedValue(undefined);
    database.getWorkoutUploadConfig.mockResolvedValue({ repo: '', branch: 'main', rootPath: 'inbox/workouts' });
  });

  test('creates one deterministic UTF-8 activity file and skips an identical remote value', async () => {
    const fetcher = jest.fn().mockResolvedValueOnce(privateRepo).mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce(created);
    await expect(uploadActivity(date, { fetcher })).resolves.toMatchObject({ status: 'uploaded', path });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['https://api.github.com/repos/owner/repo',
      `https://api.github.com/repos/owner/repo/contents/${path}?ref=main`, `https://api.github.com/repos/owner/repo/contents/${path}`]);
    const put = JSON.parse(fetcher.mock.calls[2][1].body);
    expect(put.sha).toBeUndefined();
    expect(put.branch).toBe('main');
    expect(JSON.parse(Buffer.from(put.content, 'base64').toString('utf8'))).toEqual(log);
    const unchanged = jest.fn().mockResolvedValueOnce(privateRepo).mockResolvedValueOnce(remote('written', log));
    await uploadActivity(date, { fetcher: unchanged });
    expect(unchanged).toHaveBeenCalledTimes(2);
    expect(database.saveCloudUpload).toHaveBeenLastCalledWith(expect.objectContaining({ remote_sha: 'written', status: 'uploaded' }), log);
  });

  test('updates its own SHA but requires fresh confirmation after external changes', async () => {
    const fetcher = jest.fn().mockResolvedValueOnce(privateRepo).mockResolvedValueOnce(remote('previous')).mockResolvedValueOnce(created);
    await uploadActivity(date, { fetcher });
    expect(JSON.parse(fetcher.mock.calls[2][1].body).sha).toBe('previous');
    const changed = jest.fn().mockResolvedValueOnce(privateRepo).mockResolvedValueOnce(remote('other'));
    await expect(uploadActivity(date, { fetcher: changed })).resolves.toMatchObject({ status: 'conflict' });
    database.getCloudUpload.mockResolvedValue({ ...pending, status: 'conflict', conflict_sha: 'other' });
    const race = jest.fn().mockResolvedValueOnce(privateRepo).mockResolvedValueOnce(remote('newer'));
    await expect(uploadActivity(date, { forceOverwrite: true, fetcher: race })).resolves.toMatchObject({ status: 'conflict' });
    expect(race).toHaveBeenCalledTimes(2);
    const confirmed = jest.fn().mockResolvedValueOnce(privateRepo).mockResolvedValueOnce(remote('other')).mockResolvedValueOnce(created);
    await uploadActivity(date, { forceOverwrite: true, fetcher: confirmed });
    expect(JSON.parse(confirmed.mock.calls[2][1].body).sha).toBe('other');
  });

  test.each([{ private: false, full_name: 'owner/repo' }, { private: true, full_name: 'owner/other' }, {}])(
    'blocks unverified repository %j before sending health data', async (repo) => {
      const fetcher = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => repo });
      await expect(uploadActivity(date, { fetcher })).rejects.toThrow('私有仓库');
      expect(fetcher).toHaveBeenCalledTimes(1);
    });

  test('never writes the feed or a sensor-only snapshot and does not reuse a URL credential', async () => {
    const fetcher = jest.fn().mockResolvedValue(privateRepo);
    database.getDashboardSource.mockResolvedValueOnce({ ...source, mode: 'url' });
    await expect(uploadActivity(date, { fetcher })).rejects.toThrow('私有仓');
    expect(fetcher).not.toHaveBeenCalled();
    database.getDashboardSource.mockResolvedValueOnce({ ...source, path });
    await expect(uploadActivity(date, { fetcher })).rejects.toThrow('看板文件');
    database.getDailySteps.mockResolvedValueOnce([{ ...row, manual_steps: null, hc_steps: null }]);
    await expect(uploadActivity(date, { fetcher })).rejects.toThrow('完整步数');
    expect(fetcher.mock.calls.every(([url]) => !url.includes('contents'))).toBe(true);
  });

  test('records an initial private-repository check failure for explicit retry without disclosing the token', async () => {
    const fetcher = jest.fn().mockResolvedValue({ ok: false, status: 403 });
    await expect(uploadActivity(date, { fetcher })).rejects.toThrow('Contents');
    expect(database.saveCloudUpload).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed', target: 'owner/repo:main', path, last_error: expect.stringContaining('Contents'),
    }), log);
    expect(JSON.stringify(database.saveCloudUpload.mock.calls)).not.toContain('test-token');
  });

  test('only retries authorized queues for the same repository and branch', async () => {
    const fetcher = jest.fn().mockResolvedValueOnce(privateRepo).mockResolvedValueOnce(remote('previous', log));
    await expect(uploadQueuedRecords(false, fetcher)).resolves.toBeNull();
    database.getDashboardSource.mockResolvedValue({ ...source, uploadActivity: true });
    await expect(uploadQueuedRecords(true, fetcher)).resolves.toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    database.listQueuedUploads.mockResolvedValue([pending, { ...pending, target: 'owner/repo:other' }]);
    await expect(uploadQueuedRecords(false, fetcher)).resolves.toMatchObject({ uploaded: 1, pending: 1 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe('GitHub workout upload primitives', () => {
  test('builds a deterministic safe path', () => {
    expect(makeWorkoutUploadPath('2026-12-25', 'abc_123')).toBe('inbox/workouts/2026-12-25_abc_123.json');
    expect(() => makeWorkoutUploadPath('2026/12/25', 'abc')).toThrow();
    expect(() => makeWorkoutUploadPath('2026-12-25', '../abc')).toThrow();
    expect(() => makeWorkoutUploadPath('2026-12-25', 'abc', '../inbox')).toThrow();
  });

  test('hashes identical payloads deterministically', () => {
    expect(hashWorkoutPayload('{"session_id":"a"}\n')).toBe(hashWorkoutPayload('{"session_id":"a"}\n'));
    expect(hashWorkoutPayload('{"session_id":"a"}\n')).not.toBe(hashWorkoutPayload('{"session_id":"b"}\n'));
  });

  test('compares canonical JSON keys and rejects a mismatched remote session', () => {
    expect(samePayload('{"session_id":"session_1","b":2,"a":1}', '{"a":1,"b":2,"session_id":"session_1"}', 'session_1')).toBe(true);
    expect(samePayload('{"session_id":"other","a":1}', '{"a":1,"session_id":"session_1"}', 'session_1')).toBe(false);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    database.getDashboardSource.mockResolvedValue({ mode: 'github', repo: 'owner/repo', branch: 'main', path: 'dashboard-feed.json' });
    database.getWorkoutUploadConfig.mockResolvedValue({ repo: '', branch: '', rootPath: 'inbox/workouts' });
    database.getWorkoutSession.mockResolvedValue({ session_id: 'session_1', date: '2026-12-25' });
    database.getCloudUpload.mockResolvedValue(null);
    database.saveCloudUpload.mockResolvedValue(undefined);
    logExport.buildWorkoutLog.mockReturnValue({ schema_version: 'workout-log.v1', session_id: 'session_1' });
  });

  test('treats an identical 200 remote file as idempotently uploaded', async () => {
    const payload = JSON.stringify(logExport.buildWorkoutLog(), null, 2) + '\n';
    const fetcher = jest.fn().mockResolvedValueOnce(privateRepo).mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ content: Buffer.from(payload).toString('base64'), sha: 'remote-sha' }),
    });

    await expect(uploadWorkoutLog('session_1', { fetcher })).resolves.toMatchObject({ status: 'uploaded' });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0]).toContain('?ref=main');
    expect(database.saveCloudUpload).toHaveBeenCalledWith(expect.objectContaining({ status: 'uploaded', remote_sha: 'remote-sha' }), undefined);
  });

  test('returns conflict for a different 200 remote file without overwriting', async () => {
    const fetcher = jest.fn().mockResolvedValueOnce(privateRepo).mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ content: Buffer.from('{"session_id":"other"}\\n').toString('base64'), sha: 'remote-sha' }),
    });

    await expect(uploadWorkoutLog('session_1', { fetcher })).resolves.toMatchObject({ status: 'conflict' });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(database.saveCloudUpload).toHaveBeenCalledWith(expect.objectContaining({ status: 'conflict' }), undefined);
  });

  test('creates a missing 404 file and records readable 403/409 failures', async () => {
    const createFetcher = jest.fn().mockResolvedValueOnce(privateRepo)
      .mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({ content: { sha: 'new-sha' } }) });
    await expect(uploadWorkoutLog('session_1', { fetcher: createFetcher })).resolves.toMatchObject({ status: 'uploaded' });
    expect(createFetcher).toHaveBeenCalledTimes(3);
    expect(createFetcher.mock.calls[1][0]).toContain('?ref=main');
    const putBody = JSON.parse(createFetcher.mock.calls[2][1].body as string);
    expect(putBody).toMatchObject({ message: expect.any(String), branch: 'main', content: expect.any(String) });

    expect(createFetcher.mock.calls[2][0]).not.toContain('?ref=');
    for (const status of [401, 403, 409]) {
      const failedFetcher = jest.fn().mockResolvedValueOnce(privateRepo).mockResolvedValue({ ok: false, status, json: async () => ({}) });
      await expect(uploadWorkoutLog('session_1', { fetcher: failedFetcher })).rejects.toThrow(status === 403 ? 'Contents' : status === 401 ? 'Token' : '\u51b2\u7a81');
      expect(database.saveCloudUpload).toHaveBeenLastCalledWith(expect.objectContaining({ status: status === 409 ? 'conflict' : 'failed' }), undefined);
    }
  });

  test('rejects a different upload repository before sending a token', async () => {
    database.getWorkoutUploadConfig.mockResolvedValue({ repo: 'other/repo', branch: 'main', rootPath: 'inbox/workouts' });
    await expect(uploadWorkoutLog('session_1')).rejects.toThrow('\u4e0a\u4f20\u76ee\u6807\u4ed3\u5e93\u4e0e\u770b\u677f\u6e90\u4e0d\u540c');
  });
});

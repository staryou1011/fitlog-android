jest.mock('../src/db/database', () => ({
  getCloudUpload: jest.fn(),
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

import { hashWorkoutPayload, makeWorkoutUploadPath, samePayload, uploadWorkoutLog } from '../src/services/githubWorkoutUpload';

const database = jest.requireMock('../src/db/database') as Record<string, jest.Mock>;
const logExport = jest.requireMock('../src/services/logExport') as Record<string, jest.Mock>;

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
    const fetcher = jest.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({ content: Buffer.from(payload).toString('base64'), sha: 'remote-sha' }),
    }));

    await expect(uploadWorkoutLog('session_1', { fetcher })).resolves.toMatchObject({ status: 'uploaded' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((fetcher.mock.calls as unknown[][])[0][0]).toContain('?ref=main');
    expect(database.saveCloudUpload).toHaveBeenCalledWith(expect.objectContaining({ status: 'uploaded', remote_sha: 'remote-sha' }));
  });

  test('returns conflict for a different 200 remote file without overwriting', async () => {
    const fetcher = jest.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({ content: Buffer.from('{"session_id":"other"}\\n').toString('base64'), sha: 'remote-sha' }),
    }));

    await expect(uploadWorkoutLog('session_1', { fetcher })).resolves.toMatchObject({ status: 'conflict' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(database.saveCloudUpload).toHaveBeenCalledWith(expect.objectContaining({ status: 'conflict' }));
  });

  test('creates a missing 404 file and records readable 403/409 failures', async () => {
    const createFetcher = jest.fn()
      .mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({ content: { sha: 'new-sha' } }) });
    await expect(uploadWorkoutLog('session_1', { fetcher: createFetcher })).resolves.toMatchObject({ status: 'uploaded' });
    expect(createFetcher).toHaveBeenCalledTimes(2);
    expect(createFetcher.mock.calls[0][0]).toContain('?ref=main');
    const putBody = JSON.parse(createFetcher.mock.calls[1][1].body as string);
    expect(putBody).toMatchObject({ message: expect.any(String), branch: 'main', content: expect.any(String) });

    expect(createFetcher.mock.calls[1][0]).not.toContain('?ref=');
    for (const status of [401, 403, 409]) {
      const failedFetcher = jest.fn(async () => ({ ok: false, status, json: async () => ({}) }));
      await expect(uploadWorkoutLog('session_1', { fetcher: failedFetcher })).rejects.toThrow(status === 403 ? 'Contents' : status === 401 ? 'Token' : '\u51b2\u7a81');
      expect(database.saveCloudUpload).toHaveBeenLastCalledWith(expect.objectContaining({ status: status === 409 ? 'conflict' : 'failed' }));
    }
  });

  test('rejects a different upload repository before sending a token', async () => {
    database.getWorkoutUploadConfig.mockResolvedValue({ repo: 'other/repo', branch: 'main', rootPath: 'inbox/workouts' });
    await expect(uploadWorkoutLog('session_1')).rejects.toThrow('\u4e0a\u4f20\u76ee\u6807\u4ed3\u5e93\u4e0e\u770b\u677f\u6e90\u4e0d\u540c');
  });
});

jest.mock('../src/services/dashboardFeed', () => ({ refreshDashboardFeed: jest.fn() }));
jest.mock('../src/services/githubWorkoutUpload', () => ({ uploadQueuedRecords: jest.fn() }));

import { foregroundGate, syncDashboard } from '../src/services/dashboardSync';
import { refreshDashboardFeed } from '../src/services/dashboardFeed';
import { uploadQueuedRecords } from '../src/services/githubWorkoutUpload';

const feed = jest.mocked(refreshDashboardFeed);
const uploads = jest.mocked(uploadQueuedRecords);
const status = { health: 'connected' as const, counter: 'off' as const };

describe('foreground synchronization', () => {
  test('throttles foreground events for 60s, not manual refresh or clock rollback', () => {
    const gate = foregroundGate();
    expect(gate(false, 0)).toBe(true);
    expect(gate(false, 59_999)).toBe(false);
    expect(gate(false, 60_000)).toBe(true);
    expect(gate(true, 60_001)).toBe(true);
    expect(gate(false, 60_002)).toBe(false);
    expect(gate(false, 12)).toBe(true);
  });

  test('reads the phone before draining the queue even when the feed fails', async () => {
    feed.mockRejectedValueOnce(new Error('连接失败'));
    const events: string[] = [];
    uploads.mockImplementationOnce(async () => { events.push('upload'); return { uploaded: 1, pending: 0, skipped: 0 }; });
    const result = await syncDashboard(true, async () => { events.push('phone'); return status; });
    expect(events).toEqual(['phone', 'upload']);
    expect(result).toMatchObject({ steps: status, failed: true, badge: '离线 · 已保留缓存' });
    expect(feed).toHaveBeenCalledWith({ automatic: true });
    expect(uploads).toHaveBeenCalledWith(true);
  });

  test('a missing sensor or a denied upload cannot suppress a successful feed result', async () => {
    feed.mockResolvedValueOnce('同步成功，已更新 1 天');
    uploads.mockRejectedValueOnce(new Error('请检查权限'));
    const result = await syncDashboard(false, async () => { throw new Error('no sensor'); });
    expect(result).toMatchObject({ failed: true, steps: null, badge: '有记录待传' });
    expect(result.text).toContain('已更新 1 天');
    expect(uploads).toHaveBeenCalledWith(false);
    feed.mockResolvedValueOnce('面板已是最新');
    uploads.mockResolvedValueOnce(null);
    expect((await syncDashboard(false, async () => status)).badge).toBe('已是最新');
  });
});

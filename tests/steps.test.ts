import { activityPath, buildActivityLog, changeSteps, selectSteps, stepTrend } from '../src/services/steps';

describe('daily steps', () => {
  const now = new Date(2026, 11, 25, 12);
  const date = '2026-12-25';
  const sample = (count: number, boot = 1, time = now.getTime()) => ({ sensor: { count, boot, time } });
  const feed = { date, actual_activity: { steps: 20 } };
  const baseline = changeSteps(date, null, sample(6000), now);
  const partial = changeSteps(date, baseline, sample(6040), now);
  const health = changeSteps(date, partial, { health: 55 }, now);

  test('prioritizes the manual lock, HC, feed and counter without summing or losing zero', () => {
    expect(selectSteps(null)).toEqual({ source: null, value: null });
    expect(selectSteps(baseline).value).toBeNull();
    expect(selectSteps(partial)).toEqual({ source: 'sensor', value: 40 });
    expect(buildActivityLog(partial)).toBeNull();
    expect(selectSteps(partial, feed)).toEqual({ source: 'feed', value: 20 });
    expect(selectSteps(health, feed)).toEqual({ source: 'health_connect', value: 55 });
    const override = changeSteps(date, health, { manual: 0 }, now);
    const next = changeSteps(date, override, { health: 111 }, new Date(now.getTime() + 1200));
    expect(buildActivityLog(next)).toMatchObject({ steps: 0, source: 'manual', updated_at: now.toISOString() });
    expect(selectSteps(changeSteps(date, next, { manual: null }, now), feed).value).toBe(111);
    expect(selectSteps(changeSteps(date, health, { health: 0 }, now)).value).toBe(0);
    expect(changeSteps(date, null, { health: null }, now)).toBeNull();
  });

  test('resets sensor baseline on reboot, regression and day boundary; stale samples do not count', () => {
    expect(selectSteps(changeSteps(date, partial, sample(9000, 2), now)).value).toBeNull();
    expect(selectSteps(changeSteps(date, partial, sample(5000), now)).value).toBeNull();
    expect(changeSteps(date, partial, sample(7000, 1, now.getTime() - 86_400_000), now)).toBe(partial);
    expect(changeSteps('2026-12-24', null, sample(8800), now)).toBeNull();
    expect(selectSteps(changeSteps(date, partial, sample(6040), now)).value).toBe(40);
  });

  test('validates file dates and local counts', () => {
    expect(() => activityPath('2026-02-29')).toThrow();
    expect(() => activityPath('../feed')).toThrow();
    expect(() => changeSteps('2026-12-26', null, { manual: 1 }, now)).toThrow();
    for (const manual of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => changeSteps(date, null, { manual }, now)).toThrow();
    }
  });

  test('preserves breaks including all-time gaps, ignores partial days and counts actual zero days in the average', () => {
    const days = [feed, { date: '2026-12-23', actual_activity: { steps: 0 } }];
    const result = stepTrend(days, [partial!], '2026-12-22', date);
    expect(result.points.map((point) => point.value)).toEqual([null, 0, null, 20]);
    expect(result).toMatchObject({ count: 2, average: 10 });
    expect(stepTrend(days, [], '0001-01-01', date).points.map((point) => point.value)).toEqual([0, null, 20]);
    expect(stepTrend([], [partial!], date, date)).toMatchObject({ partial: 1, count: 0, average: null });
  });
});

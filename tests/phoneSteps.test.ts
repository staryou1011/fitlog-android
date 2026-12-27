jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));
jest.mock('react-native', () => ({
  AppState: { currentState: 'active' }, Platform: { OS: 'android', Version: 34 },
  PermissionsAndroid: {
    check: jest.fn(), request: jest.fn(), RESULTS: { GRANTED: 'granted' },
    PERMISSIONS: { ACTIVITY_RECOGNITION: 'android.permission.ACTIVITY_RECOGNITION' },
  },
}));
jest.mock('../src/db/database', () => ({ counterEnabled: jest.fn(), saveDailySteps: jest.fn(), setCounterEnabled: jest.fn() }));

import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid } from 'react-native';
import { counterEnabled, saveDailySteps, setCounterEnabled } from '../src/db/database';
import { readPhoneSteps } from '../src/services/phoneSteps';
import { localDateKey, moveDashboardDate } from '../src/services/dashboardDates';

describe('phone step source permissions and degradation', () => {
  const native = { available: jest.fn(), readHealth: jest.fn(), readCounter: jest.fn() };
  const today = localDateKey();

  beforeEach(() => {
    jest.mocked(requireOptionalNativeModule).mockReturnValue(native);
    jest.mocked(PermissionsAndroid.check).mockResolvedValue(false);
    jest.mocked(counterEnabled).mockResolvedValue(false);
    native.available.mockResolvedValue({ health: true, counter: true });
  });

  test('does not prompt during silent/manual refresh and survives missing modules', async () => {
    await expect(readPhoneSteps()).resolves.toEqual({ health: 'permission', counter: 'off' });
    expect(PermissionsAndroid.request).not.toHaveBeenCalled();
    expect(native.readCounter).not.toHaveBeenCalled();
    expect(native.readHealth).not.toHaveBeenCalled();
    jest.mocked(requireOptionalNativeModule).mockReturnValueOnce(null);
    await expect(readPhoneSteps()).resolves.toEqual({ health: 'unavailable', counter: 'unavailable' });
  });

  test('requests only READ_STEPS when asked and accepts exactly seven local dates with null distinct from zero', async () => {
    jest.mocked(PermissionsAndroid.check).mockResolvedValue(true);
    const days = Array.from({ length: 8 }, (_, index) => moveDashboardDate(today, -index));
    native.readHealth.mockResolvedValue(Object.fromEntries(days.map((date, index) => [date, index === 1 ? null : index])));
    await expect(readPhoneSteps('health')).resolves.toMatchObject({ health: 'connected' });
    expect(PermissionsAndroid.request).toHaveBeenCalledTimes(1);
    expect(PermissionsAndroid.request).toHaveBeenCalledWith('android.permission.health.READ_STEPS');
    expect(jest.mocked(saveDailySteps).mock.calls[0][0]).toEqual(days.slice(0, 7).map((date, index) => ({ date, change: { health: index === 1 ? null : index } })));
    expect(native.readCounter).not.toHaveBeenCalled();
  });

  test('handles missing providers, denied sensor permission and nonresponsive hardware', async () => {
    native.available.mockResolvedValue({ health: false, counter: true });
    jest.mocked(PermissionsAndroid.request).mockResolvedValueOnce('denied');
    await expect(readPhoneSteps('counter')).resolves.toEqual({ health: 'unavailable', counter: 'permission' });
    expect(PermissionsAndroid.request).toHaveBeenCalledWith('android.permission.ACTIVITY_RECOGNITION');
    expect(setCounterEnabled).toHaveBeenCalledWith(false);
    expect(saveDailySteps).not.toHaveBeenCalled();
    jest.mocked(counterEnabled).mockResolvedValue(true);
    jest.mocked(PermissionsAndroid.check).mockResolvedValue(true);
    native.readCounter.mockImplementation(() => new Promise(() => {}));
    jest.useFakeTimers();
    try {
      const reading = readPhoneSteps();
      await jest.advanceTimersByTimeAsync(6000);
      await expect(reading).resolves.toMatchObject({ counter: 'waiting' });
      expect(saveDailySteps).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
  });

  test('HC failure retains cached readings and can still sample a previously authorized counter', async () => {
    jest.mocked(counterEnabled).mockResolvedValue(true);
    jest.mocked(PermissionsAndroid.check).mockResolvedValue(true);
    native.readHealth.mockRejectedValueOnce(new Error('unavailable'));
    const sensor = { count: 6700, boot: 24, time: Date.now() };
    native.readCounter.mockResolvedValueOnce(sensor);
    await expect(readPhoneSteps()).resolves.toEqual({ health: 'failed', counter: 'enabled' });
    expect(saveDailySteps).toHaveBeenCalledWith([{ date: today, change: { sensor } }]);
  });
});

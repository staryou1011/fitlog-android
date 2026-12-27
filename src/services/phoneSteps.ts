import { requireOptionalNativeModule } from 'expo';
import { AppState, Linking, PermissionsAndroid, Platform, type Permission } from 'react-native';
import { counterEnabled, saveDailySteps, setCounterEnabled } from '../db/database';
import { localDateKey, moveDashboardDate } from './dashboardDates';
import { validSteps, type CounterSample } from './steps';

interface NativeSteps {
  available(): Promise<{ health: boolean; counter: boolean }>;
  readHealth(): Promise<Record<string, number | null> | null>;
  readCounter(): Promise<CounterSample | null>;
}

export interface StepStatus {
  health: 'unavailable' | 'permission' | 'empty' | 'connected' | 'failed';
  counter: 'unavailable' | 'off' | 'permission' | 'waiting' | 'enabled';
}

const readSteps = 'android.permission.health.READ_STEPS' as Permission;
const activity = PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION;

async function bounded<T>(operation: Promise<T>, timeout: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeout); })]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}

export async function openStepSettings() {
  try {
    if (Number(Platform.Version) < 34) return await Linking.openSettings();
    const launcher = await import('expo-intent-launcher');
    await launcher.startActivityAsync('android.health.connect.action.MANAGE_HEALTH_PERMISSIONS', {
      extra: { 'android.intent.extra.PACKAGE_NAME': 'com.staryou1011.fitlog' },
    });
  } catch { await Linking.openSettings().catch(() => {}); }
}

export async function readPhoneSteps(request?: 'health' | 'counter' | 'disable'): Promise<StepStatus> {
  const status: StepStatus = { health: 'unavailable', counter: 'unavailable' };
  const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeSteps>('FitLogSteps') : null;
  if (!native) return status;
  const available = await bounded(native.available(), 2500);
  if (!available) return status;
  if (request === 'disable') await setCounterEnabled(false);
  if (request === 'health' && available.health) await PermissionsAndroid.request(readSteps);
  if (request === 'counter' && available.counter) {
    const allowed = Number(Platform.Version) < 29 || await PermissionsAndroid.request(activity) === PermissionsAndroid.RESULTS.GRANTED;
    await setCounterEnabled(allowed);
    if (!allowed) status.counter = 'permission';
  }
  const today = localDateKey();
  if (available.health) {
    status.health = 'permission';
    if (await PermissionsAndroid.check(readSteps)) {
      const days = AppState.currentState === 'background' ? null : await bounded(native.readHealth(), 6500);
      if (days) {
        const dates = Array.from({ length: 7 }, (_, index) => moveDashboardDate(today, -index));
        await saveDailySteps(dates.filter((date) => days[date] === null || validSteps(days[date]))
          .map((date) => ({ date, change: { health: days[date] } })));
        status.health = validSteps(days[today]) ? 'connected' : 'empty';
      } else status.health = 'failed';
    }
  }
  if (available.counter && status.counter !== 'permission') {
    status.counter = 'off';
    if (await counterEnabled()) {
      if (Number(Platform.Version) >= 29 && !await PermissionsAndroid.check(activity)) status.counter = 'permission';
      else if (status.health === 'connected') status.counter = 'enabled';
      else {
        const sample = AppState.currentState === 'background' ? null : await bounded(native.readCounter(), 5500);
        if (sample) await saveDailySteps([{ date: today, change: { sensor: sample } }]);
        status.counter = sample ? 'enabled' : 'waiting';
      }
    }
  }
  return status;
}

import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { readRest, type ActiveRest } from '../services/restTimer';

const channelId = 'set-rest';
const alerted = new Set<string>();
const canceled = new Set<string>();

export function initializeRestNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      if (notification.request.content.data.kind === 'fitlog-rest') {
        const { identifier } = notification.request;
        if (!alerted.has(identifier) && AppState.currentState === 'active') {
          alerted.add(identifier);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
      }
      return {
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        priority: Notifications.AndroidNotificationPriority.HIGH,
      };
    },
  });
}

export async function requestRestNotifications(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(channelId, {
      name: '组间休息结束',
      importance: Notifications.AndroidImportance.HIGH,
      enableVibrate: true,
      vibrationPattern: [0, 250, 100, 250],
      sound: 'default',
    });
  }
  const permissions = await Notifications.getPermissionsAsync();
  if (!permissions.granted && permissions.canAskAgain) await Notifications.requestPermissionsAsync();
}

export function restNotificationId(sessionId: string, rest: ActiveRest) {
  return `fitlog-rest-${sessionId}-${rest.startedAt}`;
}

export async function cancelRestNotification(sessionId: string, rest: ActiveRest) {
  const id = restNotificationId(sessionId, rest);
  canceled.add(id);
  alerted.delete(id);
  await Notifications.cancelScheduledNotificationAsync(id);
  await Notifications.dismissNotificationAsync(id);
}

export function useRestTimer(sessionId: string | undefined, rest: ActiveRest | null) {
  const [now, setNow] = useState(Date.now);
  const id = sessionId && rest ? restNotificationId(sessionId, rest) : undefined;
  const deadline = rest ? rest.startedAt + rest.recommendedSec * 1000 : undefined;

  useEffect(() => {
    if (!id || deadline === undefined) return;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (time >= deadline && AppState.currentState === 'active' && !alerted.has(id) && !canceled.has(id)) {
        alerted.add(id);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    };

    const timer = setInterval(tick, 200);
    tick();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });

    const schedule = async () => {
      if (deadline <= Date.now() || canceled.has(id)) return;
      const permission = await Notifications.getPermissionsAsync();
      if (!permission.granted || canceled.has(id)) return;
      const pending = await Notifications.getAllScheduledNotificationsAsync();
      if (deadline <= Date.now() || canceled.has(id) || pending.some((item) => item.identifier === id)) return;
      await Notifications.scheduleNotificationAsync({
        identifier: id,
        content: {
          title: '休息时间到',
          body: '准备好后开始下一组，FitLog 会记录实际休息时间。',
          data: { kind: 'fitlog-rest' },
          sound: 'default',
          priority: Notifications.AndroidNotificationPriority.HIGH,
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: deadline, channelId },
      });
      if (canceled.has(id)) await Notifications.cancelScheduledNotificationAsync(id);
    };
    void schedule().catch(() => {});

    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, [id, deadline]);

  return readRest(rest, now);
}

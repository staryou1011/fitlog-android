import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { getDashboardSyncInfo } from '../db/database';
import { foregroundGate, syncDashboard } from '../services/dashboardSync';
import { readPhoneSteps, type StepStatus } from '../services/phoneSteps';
import { errorMessage } from '../theme/theme';

type SyncInfo = Awaited<ReturnType<typeof getDashboardSyncInfo>>;
type Action = () => Promise<string | null>;

interface FeedContext {
  info: SyncInfo | null;
  busy: boolean;
  refreshing: boolean;
  badge: string | null;
  steps: StepStatus | null;
  connectSteps: (source: 'health' | 'counter' | 'disable') => Promise<void>;
  revision: number;
  feedback: { text: string; failed: boolean } | null;
  run: (action: Action) => Promise<void>;
  refresh: () => Promise<void>;
}

const DashboardFeedContext = createContext<FeedContext | null>(null);

export function DashboardFeedProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<SyncInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [badge, setBadge] = useState<string | null>(null);
  const [steps, setSteps] = useState<StepStatus | null>(null);
  const gate = useRef(foregroundGate());
  const [revision, setRevision] = useState(0);
  const [feedback, setFeedback] = useState<FeedContext['feedback']>(null);
  const running = useRef(false);

  useEffect(() => {
    if (badge !== '已更新' && badge !== '已是最新') return;
    const timeout = setTimeout(() => setBadge(null), 6000);
    return () => clearTimeout(timeout);
  }, [badge]);

  const run = useCallback(async (action: Action, silent = false) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    if (!silent) { setFeedback(null); setBadge(null); }
    try {
      const result = await action();
      if (!silent && result) setFeedback({ text: result, failed: false });
    } catch (error) {
      if (!silent) setFeedback({ text: errorMessage(error), failed: true });
    } finally {
      try {
        setInfo(await getDashboardSyncInfo());
        setRevision((value) => value + 1);
      } catch (error) {
        if (!silent) setFeedback({ text: errorMessage(error), failed: true });
      } finally {
        running.current = false;
        setBusy(false);
      }
    }
  }, []);

  const sync = useCallback(async (automatic: boolean) => {
    if (running.current || !gate.current(!automatic)) return;
    if (!automatic) setRefreshing(true);
    setFeedback(null);
    try {
      await run(async () => {
        const result = await syncDashboard(automatic, readPhoneSteps);
        setSteps(result.steps);
        setBadge(result.badge);
        if (!automatic && result.text) setFeedback({ text: result.text, failed: result.failed });
        return null;
      }, true);
    } finally { setRefreshing(false); }
  }, [run]);

  useEffect(() => {
    void getDashboardSyncInfo().then(setInfo).catch(() => {});
    void sync(true);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync(true);
    });
    return () => subscription.remove();
  }, [sync]);

  const refresh = useCallback(() => sync(false), [sync]);
  const connectSteps = useCallback((source: 'health' | 'counter' | 'disable') => run(async () => {
    setSteps(await readPhoneSteps(source));
    return null;
  }), [run]);

  return <DashboardFeedContext.Provider value={{ info, busy, refreshing, badge, steps, connectSteps, revision, feedback, refresh, run }}>
    {children}
  </DashboardFeedContext.Provider>;
}

export function useDashboardFeed() {
  const value = useContext(DashboardFeedContext);
  if (!value) throw new Error('看板同步尚未初始化');
  return value;
}

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getDashboardSyncInfo } from '../db/database';
import { refreshDashboardFeed } from '../services/dashboardFeed';
import { errorMessage } from '../theme/theme';

type SyncInfo = Awaited<ReturnType<typeof getDashboardSyncInfo>>;
type Action = () => Promise<string | null>;

interface FeedContext {
  info: SyncInfo | null;
  busy: boolean;
  revision: number;
  feedback: { text: string; failed: boolean } | null;
  run: (action: Action) => Promise<void>;
  refresh: () => Promise<void>;
}

const DashboardFeedContext = createContext<FeedContext | null>(null);

export function DashboardFeedProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<SyncInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [feedback, setFeedback] = useState<FeedContext['feedback']>(null);
  const running = useRef(false);

  const run = useCallback(async (action: Action, silent = false) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    if (!silent) setFeedback(null);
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

  useEffect(() => {
    void getDashboardSyncInfo().then(setInfo).catch(() => {});
    void run(() => refreshDashboardFeed({ automatic: true }), true);
  }, [run]);

  const refresh = useCallback(() => run(() => refreshDashboardFeed()), [run]);

  return <DashboardFeedContext.Provider value={{ info, busy, revision, feedback, refresh, run }}>
    {children}
  </DashboardFeedContext.Provider>;
}

export function useDashboardFeed() {
  const value = useContext(DashboardFeedContext);
  if (!value) throw new Error('看板同步尚未初始化');
  return value;
}

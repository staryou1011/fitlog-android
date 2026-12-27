import { refreshDashboardFeed } from './dashboardFeed';
import { uploadQueuedRecords } from './githubWorkoutUpload';
import type { StepStatus } from './phoneSteps';

export function foregroundGate() {
  let previous: number | undefined;
  return (manual: boolean, now = Date.now()) => {
    if (!manual && previous !== undefined && now >= previous && now - previous < 60_000) return false;
    previous = now;
    return true;
  };
}

export async function syncDashboard(automatic: boolean, readSteps: () => Promise<StepStatus>) {
  const feedRequest = refreshDashboardFeed({ automatic }).then(
    (text) => ({ text, failed: false }),
    (error: unknown) => ({ text: error instanceof Error ? error.message : '同步失败', failed: true }),
  );
  const steps = await readSteps().catch(() => null);
  const uploads = uploadQueuedRecords(automatic).then(
    (result) => ({ result, error: null }),
    (error: unknown) => ({ result: null, error: error instanceof Error ? error.message : '上传失败' }),
  );
  const [feed, upload] = await Promise.all([feedRequest, uploads]);
  const failed = feed.failed || Boolean(upload.error || upload.result?.skipped);
  const pending = upload.result?.pending ?? 0;
  const offline = feed.failed && /连接失败|超时/.test(feed.text ?? '');
  const badge = offline ? '离线 · 已保留缓存' : feed.failed ? '看板同步失败'
    : upload.error || pending ? '有记录待传' : feed.text?.includes('已是最新') ? '已是最新'
      : feed.text ? '已更新' : null;
  const text = [feed.text, upload.error, upload.result ? `已上传 ${upload.result.uploaded} 条，待处理 ${pending} 条` : null]
    .filter(Boolean).join(' · ');
  return { steps, failed, badge, text };
}

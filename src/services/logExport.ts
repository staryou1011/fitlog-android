import type { LoggedSetV1, WorkoutLogV1 } from '../types/workout';
import type { WorkoutSession } from '../db/database';

export function buildWorkoutLog(session: WorkoutSession): WorkoutLogV1 {
  if (!session.ended_at) throw new Error('请先结束训练再导出');
  return {
    schema_version: 'workout-log.v1',
    session_id: session.session_id,
    source_plan_id: session.source_plan_id,
    date: session.date,
    timezone: session.timezone,
    round: session.round,
    day_type: session.day_type,
    started_at: session.started_at,
    ended_at: session.ended_at,
    duration_min: Math.max(0, Math.round((Date.parse(session.ended_at) - Date.parse(session.started_at)) / 6000) / 10),
    device_active_kcal: session.device_active_kcal,
    session_notes: session.session_notes,
    exercises: session.exercises.map(({ exercise_id, name, grip, mode, load_basis, sets }) => ({
      exercise_id, name, grip, mode, load_basis,
      sets: sets.map(({ log }): LoggedSetV1 => log),
    })),
    cardio: session.cardio,
  };
}

export async function shareWorkoutLog(sessionId: string): Promise<void> {
  const [{ getWorkoutSession }, fs, sharing] = await Promise.all([
    import('../db/database'),
    import('expo-file-system'),
    import('expo-sharing'),
  ]);
  const session = await getWorkoutSession(sessionId);
  if (!session) throw new Error('找不到这次训练记录');
  if (!fs.cacheDirectory || !await sharing.isAvailableAsync()) {
    throw new Error('当前设备无法分享训练日志');
  }

  const directory = `${fs.cacheDirectory}fitlog/${encodeURIComponent(sessionId)}/`;
  await fs.makeDirectoryAsync(directory, { intermediates: true });
  const uri = `${directory}workout-log.v1.json`;
  await fs.writeAsStringAsync(uri, JSON.stringify(buildWorkoutLog(session), null, 2) + '\n', {
    encoding: fs.EncodingType.UTF8,
  });
  await sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: '导出 FitLog 训练日志' });
}

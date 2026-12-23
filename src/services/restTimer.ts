export interface ActiveRest {
  startedAt: number;
  recommendedSec: number;
}

export interface RestRecord extends ActiveRest {
  actualSec: number;
  deltaSec: number;
}

export type RestTimerState =
  | { phase: 'Idle' }
  | ({ phase: 'Countdown' | 'Overtime'; elapsedSec: number; remainingSec: number; overtimeSec: number } & ActiveRest)
  | ({ phase: 'Recorded' } & RestRecord);

export function startRest(recommendedSec: number, now = Date.now()): ActiveRest {
  if (!Number.isInteger(recommendedSec) || recommendedSec < 0) {
    throw new RangeError('推荐休息必须为非负整数秒');
  }
  return { startedAt: now, recommendedSec };
}

export function readRest(rest: ActiveRest | RestRecord | null, now = Date.now()): RestTimerState {
  if (!rest) return { phase: 'Idle' };
  if ('actualSec' in rest) return { ...rest, phase: 'Recorded' };

  const elapsedSec = Math.max(0, (now - rest.startedAt) / 1000);
  const remainingSec = Math.ceil(Math.max(0, rest.recommendedSec - elapsedSec));
  return {
    ...rest,
    phase: remainingSec > 0 ? 'Countdown' : 'Overtime',
    elapsedSec: Math.floor(elapsedSec),
    remainingSec,
    overtimeSec: Math.floor(Math.max(0, elapsedSec - rest.recommendedSec)),
  };
}

export function recordRest(rest: ActiveRest, now = Date.now()): RestTimerState & { phase: 'Recorded' } {
  const actualSec = Math.max(0, Math.floor((now - rest.startedAt) / 1000));
  return {
    ...rest,
    actualSec,
    deltaSec: actualSec - rest.recommendedSec,
    phase: 'Recorded',
  };
}

export function correctRest(actualSec: number, recommendedSec: number | null) {
  if (!Number.isSafeInteger(actualSec) || actualSec < 0) {
    throw new RangeError('实际休息必须为非负整数秒');
  }
  return { actualSec, deltaSec: recommendedSec === null ? null : actualSec - recommendedSec };
}

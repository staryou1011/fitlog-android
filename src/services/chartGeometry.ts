export type ChartValue = number | null;
export interface ChartPoint { x: number; y: number; value: number; }

export function finiteValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function chartTickValues(values: readonly unknown[], count = 5) {
  const present = values.map(finiteValue).filter((value): value is number => value !== null);
  if (!present.length) return [0, 1];
  let min = Math.min(...present), max = Math.max(...present);
  if (min === max) { min -= 1; max += 1; }
  const safeCount = Math.max(2, Math.floor(count));
  return Array.from({ length: safeCount }, (_, index) => max - (max - min) * index / (safeCount - 1));
}

export function sanitizeValues(values: readonly unknown[], nonNegative = false): ChartValue[] {
  return values.map((value) => {
    const clean = finiteValue(value);
    return clean === null ? null : nonNegative ? Math.max(0, clean) : clean;
  });
}

export function safeChartSize(value: unknown, fallback: number, minimum = 24): number {
  const clean = finiteValue(value);
  const safeFallback = finiteValue(fallback) ?? minimum;
  return Math.max(minimum, clean ?? safeFallback);
}

function bounds(values: readonly ChartValue[]) {
  const present = values.filter((value): value is number => value !== null);
  if (!present.length) return { min: 0, max: 1 };
  const min = Math.min(...present);
  const max = Math.max(...present);
  return min === max ? { min: min - 1, max: max + 1 } : { min, max };
}

export function lineGeometry(
  values: readonly unknown[],
  width = 320,
  height = 112,
  pad = 10,
  padX = pad,
  padY = pad,
  boundsOverride?: { min: number; max: number },
) {
  const safeWidth = safeChartSize(width, 320);
  const safeHeight = safeChartSize(height, 112);
  const safePad = Math.min(Math.max(0, finiteValue(pad) ?? 10), Math.min(safeWidth, safeHeight) / 2 - 1);
  const safePadX = Math.min(Math.max(0, finiteValue(padX) ?? safePad), safeWidth / 2 - 1);
  const safePadY = Math.min(Math.max(0, finiteValue(padY) ?? safePad), safeHeight / 2 - 1);
  const clean = sanitizeValues(values);
  const resolvedBounds = boundsOverride ?? bounds(clean);
  const min = Number.isFinite(resolvedBounds.min) ? resolvedBounds.min : 0;
  const maxCandidate = Number.isFinite(resolvedBounds.max) ? resolvedBounds.max : 1;
  const max = maxCandidate === min ? min + 1 : maxCandidate;
  const points = clean.map((value, index): ChartPoint | null => value === null ? null : {
    value,
    x: clean.length <= 1 ? safeWidth / 2 : safePadX + index * ((safeWidth - safePadX * 2) / (clean.length - 1)),
    y: safePadY + (safeHeight - safePadY * 2) * (1 - (value - min) / (max - min)),
  });
  const paths: string[] = [];
  const isolated: number[] = [];
  let run: ChartPoint[] = [];
  const flush = () => {
    if (run.length >= 2) paths.push(run.map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' '));
    else if (run.length === 1) isolated.push(points.indexOf(run[0]));
    run = [];
  };
  points.forEach((point) => point ? run.push(point) : flush());
  flush();
  return { width: safeWidth, height: safeHeight, pad: safePad, padX: safePadX, padY: safePadY, min, max, points, path: paths.join(' '), isolated };
}

export function trackPercentages(first: unknown, second: unknown) {
  const values = [finiteValue(first), finiteValue(second)].map((value) => Math.max(0, value ?? 0));
  const max = Math.max(1, ...values);
  return values.map((value) => Math.min(100, Math.max(0, value / max * 100)));
}

export function barLayout(count: number, width = 320, gap = 5, maxBarWidth = 56) {
  const safeWidth = safeChartSize(width, 320);
  const safeCount = Math.max(1, Number.isFinite(count) ? Math.floor(count) : 1);
  const requestedGap = Math.max(0, finiteValue(gap) ?? 5);
  const safeGap = Math.min(requestedGap, safeWidth / (safeCount + 1));
  const available = Math.max(0, safeWidth - safeGap * (safeCount + 1));
  const barWidth = Math.min(Math.max(0, finiteValue(maxBarWidth) ?? 56), available / safeCount);
  return { width: safeWidth, gap: safeGap, barWidth };
}

export function nonNegativeTotal(values: readonly unknown[]) {
  return sanitizeValues(values, true).reduce<number>((sum, value) => sum + (value ?? 0), 0);
}

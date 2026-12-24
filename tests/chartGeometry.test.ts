import { barLayout, lineGeometry, nonNegativeTotal, safeChartSize, sanitizeValues, trackPercentages } from '../src/services/chartGeometry';

describe('chart geometry sanitization', () => {
  test('cleans NaN and Infinity as null while preserving finite negatives for lines', () => {
    expect(sanitizeValues([1, Number.NaN, Number.POSITIVE_INFINITY, -2])).toEqual([1, null, null, -2]);
    const geometry = lineGeometry([Number.NaN, 4, 8, Number.POSITIVE_INFINITY]);
    expect(geometry.points.filter(Boolean)).toHaveLength(2);
    expect(geometry.path).toMatch(/^M .* L /);
    expect(geometry.path).not.toMatch(/NaN|Infinity/);
  });

  test('keeps a single point as a marker without a path', () => {
    const single = lineGeometry([null, 7, null]);
    expect(single.path).toBe('');
    expect(single.isolated).toEqual([1]);
    expect(single.points[1]).toMatchObject({ value: 7 });
    expect(lineGeometry([null, null]).path).toBe('');
  });

  test('breaks paths across null gaps and leaves isolated points unconnected', () => {
    const geometry = lineGeometry([1, 2, null, 4, null, 6, 7]);
    expect(geometry.path).toMatch(/^M .* L .* M .* L /);
    expect(geometry.isolated).toEqual([3]);
    const isolated = lineGeometry([1, null, 3]);
    expect(isolated.path).toBe('');
    expect(isolated.isolated).toEqual([0, 2]);
  });

  test('clamps dimensions, widths, negative bar values and zero totals', () => {
    expect(safeChartSize(Number.NaN, 100)).toBe(100);
    expect(safeChartSize(0, 100)).toBe(24);
    expect(Number.isFinite(safeChartSize(Number.POSITIVE_INFINITY, Number.NaN))).toBe(true);
    expect(barLayout(1, 320).barWidth).toBeLessThanOrEqual(56);
    expect(barLayout(7, 320).barWidth).toBeLessThanOrEqual(56);
    const dense = barLayout(1000, 320);
    expect(Number.isFinite(dense.barWidth)).toBe(true);
    expect(dense.barWidth).toBeGreaterThanOrEqual(0);
    expect(nonNegativeTotal([-4, Number.NaN, 0, 3])).toBe(3);
    expect(trackPercentages(-10, Number.NaN)).toEqual([0, 0]);
    expect(trackPercentages(100, 50)).toEqual([100, 50]);
  });
});

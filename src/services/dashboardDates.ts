function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function isDashboardDate(value: string) {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && dateKey(date) === value;
}

export function localDateKey(date = new Date()) {
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function moveDashboardDate(value: string, days: number) {
  const date = new Date(value + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return dashboardDateInRange(date, value);
}

export function moveDashboardMonth(month: string, delta: number) {
  const first = month + '-01';
  const date = new Date(first + 'T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + delta);
  return dashboardDateInRange(date, first).slice(0, 7);
}

function dashboardDateInRange(date: Date, fallback: string) {
  const year = date.getUTCFullYear();
  return year >= 1 && year <= 9999 ? dateKey(date) : fallback;
}

export function calendarDates(month: string): Array<string | null> {
  const date = new Date(month + '-01T00:00:00Z');
  const leading = (date.getUTCDay() + 6) % 7;
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  const length = Math.ceil((leading + date.getUTCDate()) / 7) * 7;
  date.setUTCDate(1 - leading);
  return Array.from({ length }, () => {
    const key = dashboardDateInRange(date, '') || null;
    date.setUTCDate(date.getUTCDate() + 1);
    return key;
  });
}

export function dateHeading(value: string) {
  const date = new Date(value + 'T00:00:00Z');
  return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日 周${'日一二三四五六'[date.getUTCDay()]}`;
}

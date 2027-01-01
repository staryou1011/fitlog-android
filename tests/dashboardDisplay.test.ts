import { isValidElement, type ReactNode } from 'react';
import { DashboardExerciseNotes } from '../src/components/DashboardExerciseNotes';
import { FeedGeneratedTime, SyncTime } from '../src/components/DashboardSync';

jest.mock('react-native', () => ({ Text: 'Text', View: 'View' }));
jest.mock('react-native-safe-area-context', () => ({}));
jest.mock('../src/theme/theme', () => ({ Badge: 'Badge', ui: {} }));
jest.mock('../src/hooks/useDashboardFeed', () => ({
  useDashboardFeed: () => ({ info: { lastSyncedAt: '2027-01-01T11:59:00+08:00' }, badge: '已是最新' }),
}));

function renderedText(node: ReactNode): string[] {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return isValidElement<{ children?: ReactNode }>(node) ? renderedText(node.props.children) : [];
}

describe('dashboard display', () => {
  test('renders the grip and an unrelated note', () => {
    expect(renderedText(DashboardExerciseNotes({ grip: '正常握', note: '末组 RIR 0' })))
      .toEqual(['正常握', '末组 RIR 0']);
  });

  test.each(['窄握 · 同重量8×8', '窄握：同重量8×8', '窄握 同重量8×8'])('renders a repeated grip prefix only once for %s', (note) => {
    expect(renderedText(DashboardExerciseNotes({ grip: '窄握', note }))).toEqual(['窄握', '同重量8×8']);
  });

  test('keeps the note when the plan has no separate grip, and hides blank or inapplicable details', () => {
    expect(renderedText(DashboardExerciseNotes({ note: '窄握 · 同重量8×8' }))).toEqual(['窄握 · 同重量8×8']);
    expect(renderedText(DashboardExerciseNotes({ grip: '不适用', note: ' 动作备注 ' }))).toEqual(['动作备注']);
    expect(DashboardExerciseNotes({ grip: '不适用', note: '   ' })).toBeNull();
    expect(renderedText(DashboardExerciseNotes({ grip: '窄握', note: '窄握' }))).toEqual(['窄握']);
    expect(renderedText(DashboardExerciseNotes({ grip: '窄握', note: '窄握距变化' }))).toEqual(['窄握', '窄握距变化']);
  });

  test('renders no row for a standalone inapplicable grip placeholder', () => {
    expect(DashboardExerciseNotes({ grip: '不适用', note: '不适用' })).toBeNull();
  });

  test('removes the inapplicable grip prefix while preserving the actual note', () => {
    expect(renderedText(DashboardExerciseNotes({ grip: '不适用', note: '不适用 · 最后两个有些借力了' })))
      .toEqual(['最后两个有些借力了']);
  });

  test('keeps a note that starts with the same characters without a separator', () => {
    expect(renderedText(DashboardExerciseNotes({ grip: '不适用', note: '不适用说明' }))).toEqual(['不适用说明']);
  });

  test('aligns the grip badge with the top of a multiline note', () => {
    const row = DashboardExerciseNotes({ grip: '窄握', note: '注意握距\n保持手腕稳定' });
    expect(row?.props.style).toEqual(expect.arrayContaining([{ alignItems: 'flex-start' }]));
  });

  test('shows the cached feed time separately from sync check time and tolerates an old cache', () => {
    const generated = renderedText(FeedGeneratedTime({ value: '2027-01-01T11:57:00+08:00' })).join('');
    expect(generated).toMatch(/^正文生成 202[67].*\d{2}:\d{2}$/);
    expect(renderedText(SyncTime({ showStatus: false })).join('')).toMatch(/^上次同步检查 .*\d{2}:\d{2}$/);
    expect(renderedText(FeedGeneratedTime({}))).toEqual(['正文生成时间未记录']);
    expect(renderedText(FeedGeneratedTime({ value: null }))).toEqual(['正文生成时间未记录']);
  });

  test('uses the missing feed time label for an invalid cache timestamp', () => {
    expect(renderedText(FeedGeneratedTime({ value: 'invalid timestamp' }))).toEqual(['正文生成时间未记录']);
  });
});

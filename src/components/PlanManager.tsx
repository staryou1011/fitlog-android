import { useCallback, useEffect, useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Text, View } from 'react-native';
import { PlanEditorModal } from './PlanEditorModal';
import { deletePlan, listPlans, setActivePlan, type LocalPlan } from '../db/database';
import { importWorkoutPlan, planName } from '../services/planImport';
import { Action, Badge, colors, confirmDelete, errorMessage, ui } from '../theme/theme';

export function PlanManager({ autoOpen = false, onChanged }: { autoOpen?: boolean | string; onChanged?: () => void }) {
  const [open, setOpen] = useState(Boolean(autoOpen));
  const [plans, setPlans] = useState<LocalPlan[]>([]);
  const [editor, setEditor] = useState<LocalPlan | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { if (autoOpen) setOpen(true); }, [autoOpen]);

  const refresh = useCallback(async () => {
    setPlans(await listPlans());
  }, []);

  useEffect(() => {
    if (!open) return;
    void refresh().catch((reason) => setError(errorMessage(reason)));
  }, [open, refresh]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  async function importFile() {
    const result = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', 'application/octet-stream'], copyToCacheDirectory: true });
    if (result.canceled) return;
    const uri = result.assets[0].uri;
    try {
      await importWorkoutPlan(await FileSystem.readAsStringAsync(uri));
      await refresh();
      onChanged?.();
    } finally {
      if (FileSystem.cacheDirectory && uri.startsWith(FileSystem.cacheDirectory)) {
        await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
      }
    }
  }

  async function sharePlan(entry: LocalPlan) {
    if (!FileSystem.cacheDirectory || !await Sharing.isAvailableAsync()) throw new Error('当前设备无法分享文件');
    const folder = `${FileSystem.cacheDirectory}fitlog-plans/${encodeURIComponent(entry.plan.plan_id)}/`;
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
    const path = `${folder}workout-plan.v1.json`;
    await FileSystem.writeAsStringAsync(path, JSON.stringify(entry.plan, null, 2) + '\n');
    await Sharing.shareAsync(path, { mimeType: 'application/json', dialogTitle: '分享训练计划' });
  }

  return <View style={ui.card}>
    <View style={ui.row}>
      <View style={ui.fill}><Text style={ui.label}>训练计划</Text><Text style={ui.heading}>管理、导入与分享</Text></View>
      <Action icon={open ? 'chevron-up' : 'chevron-down'} onPress={() => setOpen((value) => !value)}>{open ? '收起' : '展开'}</Action>
    </View>
    {open && <>
      <View style={ui.wrap}>
        <Action primary icon="plus" disabled={busy} onPress={() => setEditor(null)}>新建计划</Action>
        <Action icon="file-import-outline" disabled={busy} onPress={() => void run(importFile)}>导入 JSON</Action>
      </View>
      {plans.map((entry) => <View key={entry.plan.plan_id} style={{ gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
        <View style={ui.row}><View style={ui.fill}><Text style={ui.subtitle}>{planName(entry.plan)}</Text><Text style={ui.muted}>{entry.plan.days.length} 个训练日{entry.isFree ? ' · 自由训练' : ''}</Text></View>{entry.isActive && <Badge tone="accent">当前计划</Badge>}</View>
        {!!entry.plan.cycle_note && <Text style={ui.muted}>{entry.plan.cycle_note}</Text>}
        <View style={ui.wrap}>
          {!entry.isActive && <Action icon="swap-horizontal" disabled={busy} onPress={() => void run(async () => { await setActivePlan(entry.plan.plan_id); await refresh(); onChanged?.(); })}>设为当前</Action>}
          <Action icon="pencil-outline" disabled={busy} onPress={() => setEditor(entry)}>编辑</Action>
          <Action icon="share-variant-outline" disabled={busy} onPress={() => void run(() => sharePlan(entry))}>分享 JSON</Action>
          {plans.length > 1 && <Action danger icon="trash-can-outline" disabled={busy} onPress={() => confirmDelete('删除训练计划', `确定删除「${planName(entry.plan)}」？`, () => void run(async () => { await deletePlan(entry.plan.plan_id); await refresh(); onChanged?.(); }))}>删除</Action>}
        </View>
      </View>)}
      {!plans.length && <Text style={ui.muted}>暂无训练计划。</Text>}
      {!!error && <Text style={ui.warning} accessibilityLiveRegion="polite">{error}</Text>}
    </>}
    {editor !== undefined && <PlanEditorModal existing={editor?.plan} isActive={editor?.isActive ?? false}
      onClose={() => setEditor(undefined)} onSaved={async () => { await refresh(); onChanged?.(); }} />}
  </View>;
}

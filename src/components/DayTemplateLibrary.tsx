import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Action, Badge, colors, confirmDelete, errorMessage, ui } from '../theme/theme';
import { deleteDayTemplate, listDayTemplates, saveDayTemplate, type DayTemplate } from '../db/database';
import { PlanEditorModal } from './PlanEditorModal';
import type { WorkoutPlanV1 } from '../types/workout';

function planFromTemplate(template: DayTemplate): WorkoutPlanV1 {
  return {
    schema_version: 'workout-plan.v1', plan_id: template.source_plan_id ?? `template-edit-${template.template_id}`,
    created_at: template.created_at, name: template.name, days: [template.day],
  };
}

export function DayTemplateLibrary({ revision = 0, onChanged }: { revision?: number; onChanged?: () => void }) {
  const [templates, setTemplates] = useState<DayTemplate[]>([]);
  const [editor, setEditor] = useState<DayTemplate | null | undefined>(undefined);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try { setTemplates(await listDayTemplates()); }
    catch (reason) { setError(errorMessage(reason)); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh, revision]);
  async function saveFromPlan(plan?: WorkoutPlanV1) {
    if (!plan) return;
    const source = editor;
    for (const day of plan.days) {
      const templateId = source?.template_id ?? `custom:${plan.plan_id}:${day.day_id}`;
      await saveDayTemplate({
        template_id: templateId, name: plan.name?.trim() || day.title,
        source_plan_id: source?.source_plan_id ?? plan.plan_id, source_day_id: day.day_id, day_type: day.day_type,
        day, is_builtin: source?.is_builtin ?? false, created_at: source?.created_at ?? plan.created_at,
        updated_at: new Date().toISOString(),
      });
    }
    setEditor(undefined);
    await refresh();
    onChanged?.();
  }
  async function copy(template: DayTemplate) {
    try {
      await saveDayTemplate({ ...template, template_id: `custom:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, name: `${template.name} 副本`, source_plan_id: null, source_day_id: null, is_builtin: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      await refresh();
      onChanged?.();
    } catch (reason) { setError(errorMessage(reason)); }
  }
  function remove(template: DayTemplate) {
    confirmDelete('删除日计划模板', `确定删除“${template.name}”？`, () => void deleteDayTemplate(template.template_id).then(async () => { await refresh(); onChanged?.(); }).catch((reason) => setError(errorMessage(reason))));
  }
  return <View style={{ gap: 10 }}>
    <View style={ui.row}><View style={ui.fill}><Text style={ui.label}>日计划库</Text><Text style={ui.heading}>可复用单日模板</Text></View><Action primary icon="plus" onPress={() => setEditor(null)}>新建</Action></View>
    {!!error && <Text style={ui.warning}>{error}</Text>}
    {!templates.length && <Text style={ui.muted}>暂无日计划模板</Text>}
    {templates.map((template) => <View key={template.template_id} style={{ gap: 8, paddingTop: 10, borderTopWidth: 1, borderColor: colors.border }}>
      <View style={ui.row}><View style={ui.fill}><Text style={ui.subtitle}>{template.name}</Text><Text style={ui.muted}>{template.day.exercises.length} 个动作 · {template.day.day_type}</Text></View>{template.is_builtin && <Badge tone="info">预置</Badge>}</View>
      <View style={ui.wrap}><Action icon="pencil-outline" onPress={() => setEditor(template)}>编辑</Action><Action icon="content-copy" onPress={() => void copy(template)}>复制</Action>{!template.is_builtin && <Action danger icon="trash-can-outline" onPress={() => remove(template)}>删除</Action>}</View>
    </View>)}
    {editor !== undefined && <PlanEditorModal existing={editor ? planFromTemplate(editor) : undefined} isActive={false} persistPlan={false} singleDayTemplate onClose={() => setEditor(undefined)} onSaved={(plan) => saveFromPlan(plan)} />}
  </View>;
}

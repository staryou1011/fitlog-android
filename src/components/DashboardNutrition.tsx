import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { macroShares, nutrientKeys, nutritionWithSwaps } from '../services/dashboardView';
import { Action, Badge, colors, ui } from '../theme/theme';
import type { DashboardMeal, DashboardNutrition, DashboardPeriod, NutritionTotals } from '../types/dashboardFeed';

const nutrients = [
  { label: '热量', unit: 'kcal', color: colors.accent },
  { label: '蛋白', unit: 'g', color: colors.info },
  { label: '碳水', unit: 'g', color: colors.warning },
  { label: '脂肪', unit: 'g', color: '#BF9AFF' },
] as const;

function amount(value: number) {
  return Number(value.toFixed(1)).toString();
}

function MacroKpis({ totals }: { totals: NutritionTotals }) {
  const shares = macroShares(totals);
  return <>
    <View style={ui.row}>
      {nutrientKeys.map((key, index) => {
        const { label, unit, color } = nutrients[index];
        return <View key={key} style={styles.kpi} accessible accessibilityLabel={`${label} ${amount(totals[key])} ${unit}`}>
          <Text style={[ui.label, { color }]}>{label}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[ui.subtitle, styles.number]}>{amount(totals[key])}</Text>
          <Text style={ui.label}>{unit}</Text>
        </View>;
      })}
    </View>
    <Text style={ui.label}>三大营养素供能占比</Text>
    <View style={styles.bar}>
      {shares.map((share, index) => share > 0 && <View key={index}
        style={{ flex: share, backgroundColor: nutrients[index + 1].color }} />)}
    </View>
    <View style={[ui.wrap, { justifyContent: 'space-between' }]}>
      {shares.map((share, index) => <Text key={index}
        style={[ui.label, { color: nutrients[index + 1].color }]}>{nutrients[index + 1].label} {share}%</Text>)}
    </View>
  </>;
}

function MealCard({ meal, swapped, toggle }: { meal: DashboardMeal; swapped: boolean; toggle: (value: boolean) => void }) {
  const recipe = swapped && meal.alt_swap ? meal.alt_swap : meal;
  return <View style={ui.card}>
    <View style={[ui.wrap, { justifyContent: 'space-between' }]}>
      <View style={ui.wrap}>
        <Badge tone="accent">{meal.meal}</Badge>
        {!!recipe.cook_tag && <Badge>{recipe.cook_tag}</Badge>}
      </View>
      <Text style={ui.subtitle}>{recipe.kcal_text || `${amount(recipe.kcal)} kcal`}</Text>
    </View>
    {!!meal.alt_swap && <View style={styles.method}>
      <View style={ui.row}>
        <Text style={[ui.text, ui.fill]}>{meal.alt_swap.label}</Text>
        <Switch value={swapped} accessibilityLabel={`预览${meal.meal}替换：${meal.alt_swap.label}`} onValueChange={toggle}
          trackColor={{ false: colors.highlight, true: colors.accentBorder }} thumbColor={swapped ? colors.accent : colors.muted} />
      </View>
      {swapped && <Text style={ui.label}>已计入当天计划营养预览</Text>}
    </View>}
    {recipe.items.map(({ name, qty, state }, index) => <View key={index} style={[ui.row, styles.ingredient]}>
      <Text style={[ui.text, ui.fill]}>{name}</Text>
      {state ? <Badge>{state}</Badge> : null}
      <Text style={[ui.subtitle, styles.quantity]}>{qty}</Text>
    </View>)}
    {recipe.method ? <View style={styles.method}>
      <Text style={ui.label}>做法</Text><Text style={ui.text}>{recipe.method}</Text>
    </View> : null}
    <View style={ui.wrap}>
      <Badge tone="info">蛋白 {amount(recipe.protein_g)} g</Badge>
      <Badge tone="warning">碳水 {amount(recipe.carbs_g)} g</Badge>
      <Badge>脂肪 {amount(recipe.fat_g)} g</Badge>
    </View>
  </View>;
}

export function DashboardNutritionCards({ nutrition }: { nutrition: DashboardNutrition }) {
  const [swaps, setSwaps] = useState<ReadonlySet<number>>(() => new Set());
  const totals = nutritionWithSwaps(nutrition, swaps);
  const { logged_totals: logged } = nutrition;
  return <>
    <View style={ui.card}>
      <Text style={ui.label}>食谱与营养</Text>
      <Text style={ui.heading}>{nutrition.template_name}</Text>
      {nutrition.strategy_note ? <Text style={ui.text}>{nutrition.strategy_note}</Text> : null}
      <View style={ui.wrap}>
        <Badge tone="accent">目标 {nutrition.target_kcal_text || `${amount(nutrition.target_kcal)} kcal`}</Badge>
        {nutrition.oil_g != null && <Badge icon="water-outline">{swaps.size ? '原方案用油' : '烹调油'} {amount(nutrition.oil_g)} g</Badge>}
      </View>
      <MacroKpis totals={totals} />
    </View>
    {logged && <View style={ui.card}>
      <View style={[ui.wrap, { justifyContent: 'space-between' }]}>
        <Text style={ui.heading}>已摄入进度</Text>
        <Badge tone={logged.is_complete ? 'accent' : 'warning'}>{logged.is_complete ? '已记完整' : '部分记录'}</Badge>
      </View>
      {nutrientKeys.map((key, index) => {
        const goal = key === 'kcal' ? nutrition.target_kcal : totals[key];
        const { label, unit, color } = nutrients[index];
        const actual = logged[key];
        const ratio = goal > 0 && actual !== null ? Math.min(100, 100 * actual / goal) : null;
        return <View key={key} style={{ gap: 4 }}>
          <View style={ui.row}>
            <Text style={[ui.text, ui.fill]}>{label}</Text>
            <Text style={ui.muted}>{actual === null ? '未记' : `${amount(actual)} / ${amount(goal)} ${unit}`}</Text>
          </View>
          {ratio !== null && <View style={ui.track}><View style={[ui.progress, { width: `${ratio}%`, backgroundColor: color }]} /></View>}
        </View>;
      })}
      {logged.note ? <Text style={ui.muted}>{logged.note}</Text> : null}
    </View>}
    {nutrition.meals.map((meal, index) => <MealCard key={index} meal={meal} swapped={swaps.has(index)}
      toggle={(value) => setSwaps((current) => {
        const next = new Set(current);
        if (value) next.add(index);
        else next.delete(index);
        return next;
      })} />)}
  </>;
}

export function DashboardPeriodCard({ period }: { period: DashboardPeriod }) {
  const [expanded, setExpanded] = useState(false);
  const clear = period.inventory_clear_items ?? [];
  const remain = period.inventory_remain_items ?? [];
  return <View style={ui.card}>
    <Text style={ui.label}>周期日均营养</Text>
    <Text style={ui.heading}>{period.label}</Text>
    <View style={ui.wrap}>
      <Badge tone="accent">每日目标 {amount(period.target_kcal)} kcal</Badge>
      {!!period.estimated_deficit_text && <Badge tone="warning">{period.estimated_deficit_text}</Badge>}
    </View>
    <MacroKpis totals={{ kcal: period.avg_kcal, protein_g: period.avg_protein_g, carbs_g: period.avg_carbs_g, fat_g: period.avg_fat_g }} />
    {clear.length + remain.length > 0 && <>
      <Action icon={expanded ? 'chevron-up' : 'chevron-down'} selected={expanded}
        onPress={() => setExpanded(!expanded)}>食材库存</Action>
      {expanded && <>
        {clear.length > 0 && <Text style={ui.accent}>优先清零</Text>}
        {clear.map(({ name, qty }, index) => <Text key={index} style={ui.text}>{name} · {qty}</Text>)}
        {remain.length > 0 && <Text style={ui.accent}>预计余量</Text>}
        {remain.map(({ name, note }, index) => <Text key={index} style={ui.text}>{name} · {note}</Text>)}
      </>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  kpi: {
    flex: 1, alignItems: 'center', minWidth: 0, gap: 2, paddingVertical: 10, paddingHorizontal: 3,
    backgroundColor: colors.raised, borderColor: colors.border, borderWidth: 1, borderRadius: 12,
  },
  number: { fontSize: 19, fontWeight: '800' },
  bar: { backgroundColor: colors.highlight, height: 8, borderRadius: 6, overflow: 'hidden', flexDirection: 'row' },
  method: { backgroundColor: colors.raised, borderRadius: 12, padding: 10, gap: 3 },
  ingredient: { paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: colors.border },
  quantity: { flexShrink: 1, textAlign: 'right' },
});

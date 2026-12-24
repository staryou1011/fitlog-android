import { moveDashboardDate } from '../services/dashboardDates';
import type { DailyDashboardEntry, DashboardMeal, DashboardPeriod } from '../types/dashboardFeed';

const meals: DashboardMeal[] = [
  {
    meal: '早餐', cook_tag: '免开火', kcal: 455, protein_g: 27, carbs_g: 61, fat_g: 11,
    items: [{ name: '原味酸奶', qty: '200 g' }, { name: '燕麦片', qty: '55 g', state: '干重' },
      { name: '香蕉', qty: '100 g', state: '去皮' }],
    method: '把切片香蕉和燕麦拌入酸奶。',
  },
  {
    meal: '午餐', cook_tag: '一锅快炒', kcal: 580, protein_g: 45, carbs_g: 70, fat_g: 13,
    items: [{ name: '鸡胸肉', qty: '160 g', state: '生重' }, { name: '糙米饭', qty: '190 g', state: '熟重' },
      { name: '西兰花', qty: '180 g', state: '生重' }, { name: '烹调油', qty: '7 g' }],
    method: '鸡胸切丁炒熟，加入西兰花炒至断生，搭配糙米饭。',
    alt_swap: {
      label: '三文鱼到货后替换', cook_tag: '无油干煎', kcal: 620, protein_g: 34, carbs_g: 70, fat_g: 23,
      items: [{ name: '三文鱼', qty: '150 g', state: '生重' }, { name: '糙米饭', qty: '190 g', state: '熟重' },
        { name: '西兰花', qty: '180 g', state: '生重' }],
      method: '三文鱼两面煎熟，西兰花焯熟后与糙米饭同食。',
    },
  },
  {
    meal: '晚餐', cook_tag: '蒸煮', kcal: 545, protein_g: 35, carbs_g: 65, fat_g: 16,
    items: [{ name: '北豆腐', qty: '180 g', state: '沥干' }, { name: '鸡蛋', qty: '2 个' },
      { name: '红薯', qty: '250 g', state: '生重' }, { name: '菠菜', qty: '120 g', state: '生重' }],
    method: '红薯蒸熟，鸡蛋和豆腐蒸成羹，菠菜焯水。',
  },
  {
    meal: '加餐', cook_tag: '免开火', kcal: 170, protein_g: 8, carbs_g: 22, fat_g: 6,
    items: [{ name: '牛奶', qty: '200 ml' }, { name: '苹果', qty: '110 g', state: '去核' }],
    method: '洗净切块，搭配牛奶。',
  },
];

const planned_totals = { kcal: 1750, protein_g: 115, carbs_g: 218, fat_g: 46 };

export const previewPeriod: DashboardPeriod = {
  label: '四日饮食示例', target_kcal: 1750,
  avg_kcal: 1750, avg_protein_g: 115, avg_carbs_g: 218, avg_fat_g: 46,
  inventory_clear_items: [{ name: '北豆腐', qty: '1 盒' }],
  inventory_remain_items: [{ name: '燕麦片', note: '密封保存，留作下一周期早餐' }],
};

export function previewEntries(today: string): DailyDashboardEntry[] {
  return [
    { type: '推', title: '哑铃卧推', id: 'dumbbell_bench_press', rest: 90 },
    { type: '拉', title: '高位下拉', id: 'lat_pulldown', rest: 90 },
    { type: '腿', title: '高脚杯深蹲', id: 'goblet_squat', rest: 120 },
    { type: '休', title: '轻松活动', id: '', rest: 0 },
  ].map(({ type, title, id, rest }, index) => ({
    date: moveDashboardDate(today, index),
    training: {
      round: 1, day_type: type, title: type === '休' ? '休息日' : `${type}日示例`,
      subtitle: type === '休' ? '散步或轻柔拉伸' : undefined,
      status: type === '休' ? 'rest' : 'planned',
      exercises: id ? [{ exercise_id: id, name: title, sets_summary: '3×8–12', rest_sec: rest }] : [],
    },
    nutrition: {
      template_name: '家常搭配示例', strategy_note: '优先使用已有的豆腐和燕麦。',
      target_kcal: 1750, oil_g: 7, planned_totals, meals,
    },
  }));
}

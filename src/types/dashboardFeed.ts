import type { WorkoutPlanV1 } from './workout';

export interface NutritionTotals {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface DashboardRecipe extends NutritionTotals {
  cook_tag?: string | null;
  kcal_text?: string | null;
  items: Array<{ name: string; qty: string; state?: string | null }>;
  method: string;
}

export interface DashboardMeal extends DashboardRecipe {
  meal: string;
  alt_swap?: (DashboardRecipe & { label: string }) | null;
}

export interface DashboardNutrition {
  template_name: string;
  strategy_note?: string | null;
  target_kcal: number;
  target_kcal_text?: string | null;
  oil_g?: number | null;
  planned_totals: NutritionTotals;
  logged_totals?: ({ [K in keyof NutritionTotals]: number | null } & {
    is_complete?: boolean;
    note?: string | null;
  }) | null;
  meals: DashboardMeal[];
}

export interface DashboardExercise {
  exercise_id?: string | null;
  name: string;
  sets_summary: string;
  rest_sec?: number | null;
  note?: string | null;
}

export interface DashboardTraining {
  round?: number | null;
  day_id?: string | null;
  template_day_id?: string | null;
  day_type: string;
  title: string;
  subtitle?: string | null;
  status?: 'planned' | 'completed' | 'rest';
  summary_text?: string | null;
  exercises: DashboardExercise[];
}

export type EnergyStatus = 'deficit' | 'maintenance' | 'surplus' | 'incomplete';

export interface EnergyProfile {
  bmr_kcal: number;
  sedentary_baseline_kcal: number;
  sedentary_range_kcal: [number, number];
  strength_session_default_kcal: number;
  stairs_floor_level: number;
  stairs_up_kcal: number;
  stairs_down_kcal: number;
  stairs_roundtrip_kcal: number;
  commute_note?: string | null;
  is_estimated: boolean;
}

export interface FeedActivity {
  steps?: number | null;
  steps_source?: string | null;
  steps_updated_at?: string | null;
}

export interface EnergyBalance extends FeedActivity {
  intake_kcal: number | null;
  diet_complete: boolean;
  baseline_tdee_kcal: number | null;
  strength_kcal: number | null;
  cardio_kcal: number | null;
  stairs_up_count: number | null;
  stairs_down_count: number | null;
  stairs_kcal: number | null;
  estimated_tdee_kcal: number | null;
  estimated_tdee_range_kcal: [number, number] | null;
  estimated_deficit_kcal: number | null;
  status: EnergyStatus;
  morning_weight_kg: number | null;
  is_estimated: boolean;
  note?: string | null;
}

export type ActualLoadType = 'weighted' | 'bodyweight' | 'bodyweight_plus';

export interface ActualSet {
  set_index: number;
  is_warmup: boolean;
  load_type: ActualLoadType;
  weight_kg: number | null;
  extra_load_kg: number | null;
  reps: number | null;
  rir: number | null;
  stability: boolean | null;
  note?: string | null;
}

export interface ActualExercise {
  exercise_id?: string | null;
  name: string;
  grip?: string | null;
  load_basis?: string | null;
  load_type: ActualLoadType;
  working_sets: number;
  warmup_sets: number;
  total_reps: number | null;
  volume_kg: number | null;
  note?: string | null;
  sets: ActualSet[];
}

export interface ActualCardio {
  activity?: string | null;
  duration_min?: number | null;
  intensity?: string | null;
  device_active_kcal?: number | null;
  active_kcal?: number | null;
  kcal_source?: string | null;
  is_estimated?: boolean | null;
  met?: number | null;
  weight_kg?: number | null;
  note?: string | null;
}

export interface ActualTraining {
  has_workout: boolean;
  session_id?: string | null;
  session_label?: string | null;
  duration_min: number | null;
  total_volume_kg: number | null;
  working_sets_count: number | null;
  warmup_sets_count: number | null;
  avg_rir: number | null;
  last_set_rir: number | null;
  exercises: ActualExercise[];
  cardio: ActualCardio[];
}

export interface ActualFoodItem {
  food_code?: string | null;
  name: string;
  quantity_g: number | null;
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  confidence?: string | null;
  note?: string | null;
}

export type NullableNutritionTotals = { [K in keyof NutritionTotals]: number | null };

export interface ActualMeal {
  meal_type: string;
  totals: NutritionTotals;
  items: ActualFoodItem[];
}

export interface ActualNutrition {
  has_logs: boolean;
  diet_complete: boolean;
  totals: NullableNutritionTotals | null;
  meals: ActualMeal[];
}

export interface TrainingProgressPoint {
  date: string;
  avg_weight_kg: number | null;
  working_sets: number | null;
  total_reps: number | null;
  target_reps: number | null;
  last_set_rir: number | null;
  passed: boolean | null;
}

export interface TrainingProgress {
  bench_8x8_normal: TrainingProgressPoint[];
  bench_8x8_narrow: TrainingProgressPoint[];
  recent_days_completed: number | null;
  recent_days_planned: number | null;
}

export interface PeriodEnergySummary {
  window_days: number;
  complete_diet_days: number;
  total_intake_kcal: number | null;
  total_estimated_tdee_kcal: number | null;
  total_estimated_deficit_kcal: number | null;
  avg_daily_deficit_kcal: number | null;
  theoretical_fat_loss_kg: number | null;
  morning_weight_series: Array<{ date: string; weight_kg: number | null }>;
  is_estimated: boolean;
  note?: string | null;
}

export interface HistoryWeightPoint {
  date: string;
  weight_kg: number | null;
}

export interface HistoryEnergyPoint {
  date: string;
  intake_kcal: number | null;
  estimated_tdee_kcal: number | null;
  estimated_deficit_kcal: number | null;
  diet_complete: boolean;
}

export interface DashboardHistorySeries {
  weight: HistoryWeightPoint[];
  energy: HistoryEnergyPoint[];
}

export type ExerciseTrendSource = 'workbook' | 'local' | 'merged' | string;

export interface ExerciseTrendPoint {
  date: string;
  session_id: string | null;
  representative_weight_kg: number | null;
  average_working_weight_kg: number | null;
  extra_load_kg: number | null;
  total_reps: number | null;
  working_sets: number | null;
  volume_kg: number | null;
  max_reps: number | null;
  source: ExerciseTrendSource;
}

export interface ExerciseTrendSeries {
  exercise_id: string;
  name: string;
  grip: string | null;
  load_type: ActualLoadType;
  points: ExerciseTrendPoint[];
}

export interface DailyDashboardEntry {
  date: string;
  training?: DashboardTraining | null;
  nutrition?: DashboardNutrition | null;
  energy_balance?: EnergyBalance | null;
  actual_activity?: FeedActivity | null;
  actual_training?: ActualTraining | null;
  actual_nutrition?: ActualNutrition | null;
}

export interface DashboardPeriod {
  label: string;
  target_kcal: number;
  estimated_deficit_text?: string;
  avg_kcal: number;
  avg_protein_g: number;
  avg_carbs_g: number;
  avg_fat_g: number;
  inventory_clear_items?: Array<{ name: string; qty: string }>;
  inventory_remain_items?: Array<{ name: string; note: string }>;
}

export interface DashboardFeedV1 {
  schema_version: 'dashboard-feed.v1';
  feed_id: string;
  generated_at: string;
  timezone?: string;
  coach_note?: string | null;
  period_summary?: DashboardPeriod | null;
  synced_plan?: WorkoutPlanV1 | null;
  synced_plan_version?: string | null;
  days: Record<string, DailyDashboardEntry>;
}

export interface DashboardFeedV2 extends DashboardFeedV1 {
  feed_revision: 2;
  energy_profile: EnergyProfile;
  training_progress: TrainingProgress;
  period_energy_summary: PeriodEnergySummary;
}

export interface DashboardFeedV3 extends DashboardFeedV1 {
  feed_revision: 3;
  energy_profile: EnergyProfile;
  training_progress: TrainingProgress;
  period_energy_summary: PeriodEnergySummary;
  history_series: DashboardHistorySeries;
  exercise_trends: ExerciseTrendSeries[];
}

export type DashboardFeed = DashboardFeedV1 | DashboardFeedV2 | DashboardFeedV3;

export interface DashboardSource {
  mode: 'url' | 'github';
  url: string;
  repo: string;
  branch: string;
  path: string;
  autoSync: boolean;
  uploadActivity?: boolean;
  autoUpload?: boolean;
}

export interface DashboardSyncState {
  preview: boolean;
  lastSyncedAt: string | null;
  feedGeneratedAt: string | null;
  etag: string | null;
  error: string | null;
  coachNote: string | null;
  period: DashboardPeriod | null;
  feedRevision?: number;
  energyProfile?: EnergyProfile | null;
  trainingProgress?: TrainingProgress | null;
  periodEnergySummary?: PeriodEnergySummary | null;
  historySeries?: DashboardHistorySeries | null;
  exerciseTrends?: ExerciseTrendSeries[] | null;
}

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
  day_type: string;
  title: string;
  subtitle?: string | null;
  status?: 'planned' | 'completed' | 'rest';
  summary_text?: string | null;
  exercises: DashboardExercise[];
}

export interface DailyDashboardEntry {
  date: string;
  training?: DashboardTraining | null;
  nutrition?: DashboardNutrition | null;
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
  days: Record<string, DailyDashboardEntry>;
}

export interface DashboardSource {
  mode: 'url' | 'github';
  url: string;
  repo: string;
  branch: string;
  path: string;
  autoSync: boolean;
}

export interface DashboardSyncState {
  preview: boolean;
  lastSyncedAt: string | null;
  etag: string | null;
  error: string | null;
  coachNote: string | null;
  period: DashboardPeriod | null;
}

export type DayType = typeof DAY_TYPES[number];
export type GripType = '正常握' | '窄握' | '不适用';
export type LiftMode = '适应' | '同重量8×8' | '倒金字塔' | '常规';
export type SetType = '热身' | '工作组';
export type LoadBasis = '杠铃总重' | '单只哑铃' | '器械读数' | '外加负重' | '自重' | '助力';
export type LoadType = 'weighted' | 'bodyweight' | 'bodyweight_plus';
export type MuscleGroup = '胸' | '背' | '肩' | '腿' | '臀' | '手臂' | '核心' | '有氧';
export type EquipmentType = '杠铃' | '哑铃' | '固定器械' | '绳索' | '单杠/双杠' | '自重' | '壶铃' | '史密斯机' | '有氧器械';
export type CardioIntensity = '轻松' | '中等' | '较高' | '未记录';

export const DAY_TYPES = ['推', '拉', '腿', '休', '全身', '上肢', '下肢', '有氧'] as const;
export const GRIP_TYPES = ['正常握', '窄握', '不适用'] as const satisfies readonly GripType[];
export const LIFT_MODES = ['适应', '同重量8×8', '倒金字塔', '常规'] as const satisfies readonly LiftMode[];
export const SET_TYPES = ['热身', '工作组'] as const satisfies readonly SetType[];
export const LOAD_BASES = ['杠铃总重', '单只哑铃', '器械读数', '外加负重', '自重', '助力'] as const satisfies readonly LoadBasis[];
export const MUSCLE_GROUPS = ['胸', '背', '肩', '腿', '臀', '手臂', '核心', '有氧'] as const satisfies readonly MuscleGroup[];
export const EQUIPMENT_TYPES = ['杠铃', '哑铃', '固定器械', '绳索', '单杠/双杠', '自重', '壶铃', '史密斯机', '有氧器械'] as const satisfies readonly EquipmentType[];
export const CARDIO_INTENSITIES = ['轻松', '中等', '较高', '未记录'] as const satisfies readonly CardioIntensity[];

export interface PlanSetTemplate {
  set_index: number;
  target_weight_kg: number | null;
  target_reps: number | null;
  target_reps_range?: [number, number] | null;
  target_rir?: number | null;
  recommended_rest_sec?: number | null;
  note?: string | null;
}

export interface PlanExerciseAlternative {
  exercise_id: string;
  name: string;
  load_basis: LoadBasis;
  load_type?: LoadType;
  target_sets?: number;
  target_reps_range?: [number, number];
  recommended_rest_sec?: number;
  reason?: string;
}

export interface PlanExercise {
  order: number;
  exercise_id: string;
  name: string;
  optional?: boolean;
  grip: GripType;
  mode: LiftMode;
  load_basis: LoadBasis;
  load_type?: LoadType;
  cues?: string | null;
  last_summary?: string | null;
  recommended_rest_sec: number;
  recommended_rest_range_sec?: [number, number] | null;
  alternatives?: PlanExerciseAlternative[];
  warmup_sets: PlanSetTemplate[];
  working_sets: PlanSetTemplate[];
}

export interface PlanDay {
  day_id: string;
  round: number;
  day_type: DayType;
  title: string;
  bench_grip: '正常握' | '窄握' | null;
  pull_priority: '垂直优先' | '水平优先' | null;
  coach_notes?: string | null;
  exercises: PlanExercise[];
}

export interface WorkoutPlanV1 {
  schema_version: 'workout-plan.v1';
  plan_id: string;
  created_at: string;
  created_by?: string;
  name?: string;
  round?: number;
  cycle_note?: string;
  days: PlanDay[];
}

export interface LoggedSetV1 {
  set_type: SetType;
  set_index: number;
  completed: boolean;
  skipped_reason?: string | null;
  planned_weight_kg: number | null;
  planned_reps: number | null;
  actual_weight_kg: number | null;
  actual_reps: number | null;
  rir: number | null;
  form_stable: boolean | null;
  rest_before_recommended_sec: number | null;
  rest_before_actual_sec: number | null;
  rest_before_delta_sec: number | null;
  completed_at: string | null;
  note: string | null;
  /** Added in v0.4.0. Omitted by legacy sessions and normalized on read. */
  load_type?: LoadType;
  extra_load_kg?: number | null;
}

export interface LoggedExerciseV1 {
  exercise_id: string;
  name: string;
  grip: GripType;
  mode: LiftMode;
  load_basis: LoadBasis;
  sets: LoggedSetV1[];
}

export interface LoggedCardioV1 {
  activity: string;
  duration_min: number;
  intensity: CardioIntensity;
  device_active_kcal: number | null;
  note: string | null;
}

export interface WorkoutLogV1 {
  schema_version: 'workout-log.v1';
  session_id: string;
  source_plan_id: string | null;
  date: string; // YYYY-MM-DD local
  timezone: string; // e.g. Asia/Shanghai
  round: number;
  day_type: DayType;
  started_at: string;
  ended_at: string;
  duration_min: number;
  device_active_kcal: number | null;
  session_notes: string | null;
  exercises: LoggedExerciseV1[];
  cardio: LoggedCardioV1[];
}

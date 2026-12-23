/**
 * 通用动作库共享类型（w2-exercise-lib 独占维护）。
 *
 * 说明：本文件中的基础枚举与 `src/types/workout.ts`（由 w1-app-core 维护）
 * 保持逐字一致。使用结构类型（而非运行时依赖）保证两个模块合并后完全兼容、
 * 零冲突，同时也可在独立分支上单独通过类型检查。
 */

/** 与 `src/types/workout.ts` 的 GripType 保持一致 */
export type GripType = '正常握' | '窄握' | '不适用';

/** 与 `src/types/workout.ts` 的 LoadBasis 保持一致 */
export type LoadBasis =
  | '杠铃总重'
  | '单只哑铃'
  | '器械读数'
  | '外加负重'
  | '自重'
  | '助力';

/** 与 `src/types/workout.ts` 的 MuscleGroup 保持一致 */
export type MuscleGroup =
  | '胸'
  | '背'
  | '肩'
  | '腿'
  | '臀'
  | '手臂'
  | '核心'
  | '有氧';

/** 与 `src/types/workout.ts` 的 EquipmentType 保持一致 */
export type EquipmentType =
  | '杠铃'
  | '哑铃'
  | '固定器械'
  | '绳索'
  | '单杠/双杠'
  | '自重'
  | '壶铃'
  | '史密斯机'
  | '有氧器械';

/** 覆盖全部 24 种离线双阶段矢量动作示意的姿势键 */
export type IllustrationPoseKey =
  | 'bench_press'
  | 'incline_press'
  | 'chest_fly'
  | 'push_up'
  | 'dip'
  | 'pull_up'
  | 'lat_pulldown'
  | 'row'
  | 'deadlift'
  | 'face_pull'
  | 'overhead_press'
  | 'lateral_raise'
  | 'squat'
  | 'lunge'
  | 'leg_press'
  | 'leg_curl'
  | 'leg_extension'
  | 'calf_raise'
  | 'hip_thrust'
  | 'bicep_curl'
  | 'tricep_extension'
  | 'core_raise'
  | 'plank'
  | 'cardio';

/** 全部 24 种示意姿势键（顺序与 PRD 3.4 一致） */
export const ILLUSTRATION_POSE_KEYS: IllustrationPoseKey[] = [
  'bench_press',
  'incline_press',
  'chest_fly',
  'push_up',
  'dip',
  'pull_up',
  'lat_pulldown',
  'row',
  'deadlift',
  'face_pull',
  'overhead_press',
  'lateral_raise',
  'squat',
  'lunge',
  'leg_press',
  'leg_curl',
  'leg_extension',
  'calf_raise',
  'hip_thrust',
  'bicep_curl',
  'tricep_extension',
  'core_raise',
  'plank',
  'cardio',
];

export interface ExerciseDefinition {
  id: string;
  /** 标准中文名（核心计划动作须与健身追踪.xlsx 完全一致） */
  name: string;
  english_name: string;
  /** 常见中文/英文别名，用于模糊搜索 */
  aliases: string[];
  muscle_group: MuscleGroup;
  secondary_muscles: MuscleGroup[];
  equipment: EquipmentType;
  default_load_basis: LoadBasis;
  /** 默认握距口径（无握距概念的动作填 '不适用'） */
  default_grip: GripType;
  default_rest_sec: number;
  /** 2–4 条实用中文动作要点 */
  cues: string[];
  illustration_key: IllustrationPoseKey;
  is_custom?: boolean;
  custom_photo_uri?: string | null;
}

/** 新建自定义动作的输入（由 ExercisePickerModal / 动作库页构造） */
export interface CustomExerciseInput {
  /** 可选的显式 id；不传时自动生成 custom_ 前缀唯一 id */
  id?: string;
  name: string;
  english_name?: string;
  aliases?: string[];
  muscle_group: MuscleGroup;
  secondary_muscles?: MuscleGroup[];
  equipment: EquipmentType;
  default_load_basis?: LoadBasis;
  default_grip?: GripType;
  default_rest_sec?: number;
  cues?: string[];
  illustration_key?: IllustrationPoseKey;
  custom_photo_uri?: string | null;
}

export interface ExerciseSearchOptions {
  query?: string;
  muscleGroup?: MuscleGroup | '全部';
  equipment?: EquipmentType | '全部';
}

/** 动作库可选的外部存储适配器（便于上层 DB 注入，无需静态依赖 src/db） */
export interface CustomExerciseStore {
  list?: () =>
    | CustomExerciseStoreItem[]
    | Promise<CustomExerciseStoreItem[]>;
  save?: (exercise: ExerciseDefinition) => void | Promise<void>;
}

export type CustomExerciseStoreItem = ExerciseDefinition;

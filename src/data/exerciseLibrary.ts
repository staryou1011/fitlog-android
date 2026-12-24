import rawExercises from './exercises.json';
import type {
  CustomExerciseInput,
  EquipmentType,
  ExerciseDefinition,
  ExerciseSearchOptions,
  GripType,
  IllustrationPoseKey,
  LoadBasis,
  LoadType,
  MuscleGroup,
} from '../types/exercise';

/** 内置通用中文动作库（129 项，覆盖 8 大肌群与全部 24 种示意姿势） */
export const BUILTIN_EXERCISES: ExerciseDefinition[] =
  rawExercises as unknown as ExerciseDefinition[];

export const MUSCLE_GROUPS: MuscleGroup[] = [
  '胸',
  '背',
  '肩',
  '腿',
  '臀',
  '手臂',
  '核心',
  '有氧',
];

export const EQUIPMENT_TYPES: EquipmentType[] = [
  '杠铃',
  '哑铃',
  '固定器械',
  '绳索',
  '单杠/双杠',
  '自重',
  '壶铃',
  '史密斯机',
  '有氧器械',
];

const VALID_MUSCLE_GROUPS = new Set<string>(MUSCLE_GROUPS);
const VALID_EQUIPMENT_TYPES = new Set<string>(EQUIPMENT_TYPES);

const DEFAULT_REST_BY_MUSCLE: Record<MuscleGroup, number> = {
  胸: 120,
  背: 90,
  肩: 75,
  腿: 120,
  臀: 90,
  手臂: 60,
  核心: 45,
  有氧: 45,
};

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function uniqueTrimmed(values: string[] | undefined): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    if (typeof raw !== 'string') {
      continue;
    }
    const value = raw.trim();
    if (!value) {
      continue;
    }
    const key = value.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(value);
  }
  return result;
}

function buildHaystack(exercise: ExerciseDefinition): string {
  return [
    exercise.id,
    exercise.id.replace(/_/g, ' '),
    exercise.name,
    exercise.english_name,
    ...(Array.isArray(exercise.aliases) ? exercise.aliases : []),
  ]
    .join(' ')
    .toLowerCase();
}

function matchesTokens(exercise: ExerciseDefinition, tokens: string[]): boolean {
  if (tokens.length === 0) {
    return true;
  }
  const haystack = buildHaystack(exercise);
  return tokens.every((token) => haystack.includes(token));
}

/**
 * 合并内置动作与自定义动作（按 id 去重，自定义动作可覆盖同 id 内置项）。
 */
export function getAllExercises(
  customExercises: ExerciseDefinition[] = []
): ExerciseDefinition[] {
  const merged = new Map<string, ExerciseDefinition>();
  for (const exercise of BUILTIN_EXERCISES) {
    merged.set(exercise.id, exercise);
  }
  if (Array.isArray(customExercises)) {
    for (const exercise of customExercises) {
      if (!exercise || !exercise.id) {
        continue;
      }
      merged.set(exercise.id, exercise);
    }
  }
  return Array.from(merged.values());
}

/**
 * 按 id、中文名、英文名或别名查找动作。
 * 优先精确匹配，其次进行不区分大小写的模糊匹配。
 */
export function findExerciseByIdOrName(
  query: string,
  customExercises: ExerciseDefinition[] = []
): ExerciseDefinition | undefined {
  const normalized = normalizeText(query);
  if (!normalized) {
    return undefined;
  }
  const all = getAllExercises(customExercises);
  const exact = all.find((exercise) => {
    if (normalizeText(exercise.id) === normalized) return true;
    if (normalizeText(exercise.name) === normalized) return true;
    if (normalizeText(exercise.english_name) === normalized) return true;
    return (exercise.aliases ?? []).some(
      (alias) => normalizeText(alias) === normalized
    );
  });
  if (exact) {
    return exact;
  }
  const tokens = normalized.split(/\s+/).filter(Boolean);
  return all.find((exercise) => matchesTokens(exercise, tokens));
}

/**
 * 搜索动作：支持中文名、英文名、别名不区分大小写模糊匹配，
 * 并支持肌群 / 器械组合筛选。多个关键词之间为 AND 关系。
 */
export function searchExercises(
  options: ExerciseSearchOptions = {},
  customExercises: ExerciseDefinition[] = []
): ExerciseDefinition[] {
  const { query = '', muscleGroup = '全部', equipment = '全部' } = options;
  const normalizedQuery = normalizeText(query);
  const tokens = normalizedQuery
    ? normalizedQuery.split(/\s+/).filter(Boolean)
    : [];
  const filterMuscle =
    muscleGroup && muscleGroup !== '全部' ? muscleGroup : undefined;
  const filterEquipment =
    equipment && equipment !== '全部' ? equipment : undefined;

  return getAllExercises(customExercises).filter((exercise) => {
    if (filterMuscle && exercise.muscle_group !== filterMuscle) {
      return false;
    }
    if (filterEquipment && exercise.equipment !== filterEquipment) {
      return false;
    }
    return matchesTokens(exercise, tokens);
  });
}

function inferIllustrationKey(
  muscleGroup: MuscleGroup,
  equipment: EquipmentType
): IllustrationPoseKey {
  switch (muscleGroup) {
    case '胸':
      return equipment === '自重' ? 'push_up' : 'bench_press';
    case '背':
      return equipment === '单杠/双杠' ? 'pull_up' : 'row';
    case '肩':
      return 'overhead_press';
    case '腿':
      return 'squat';
    case '臀':
      return 'hip_thrust';
    case '手臂':
      return 'bicep_curl';
    case '核心':
      return 'plank';
    case '有氧':
    default:
      return 'cardio';
  }
}

function inferLoadBasis(equipment: EquipmentType): LoadBasis {
  switch (equipment) {
    case '杠铃':
    case '史密斯机':
      return '杠铃总重';
    case '哑铃':
    case '壶铃':
      return '单只哑铃';
    case '单杠/双杠':
    case '自重':
      return '自重';
    case '固定器械':
    case '绳索':
    case '有氧器械':
    default:
      return '器械读数';
  }
}

function inferLoadType(loadBasis: LoadBasis, equipment: EquipmentType): LoadType {
  if (loadBasis === '自重') return 'bodyweight';
  if (loadBasis === '外加负重') return 'bodyweight_plus';
  if (equipment === '自重' || equipment === '单杠/双杠') return 'bodyweight';
  return 'weighted';
}

function inferGripType(equipment: EquipmentType): GripType {
  switch (equipment) {
    case '杠铃':
    case '史密斯机':
    case '单杠/双杠':
      return '正常握';
    default:
      return '不适用';
  }
}

function generateCustomId(): string {
  const stamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 8);
  return `custom_${stamp}_${random}`;
}

/**
 * 将表单输入规范化为可持久化的 ExerciseDefinition。
 * 缺省字段（英文名、负重口径、握距、休息秒数、示意图与要点）会自动补全。
 */
export function createCustomExerciseDraft(
  input: CustomExerciseInput
): ExerciseDefinition {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) {
    throw new Error('动作名称不能为空');
  }
  if (!VALID_MUSCLE_GROUPS.has(input.muscle_group)) {
    throw new Error('请选择有效的肌群');
  }
  if (!VALID_EQUIPMENT_TYPES.has(input.equipment)) {
    throw new Error('请选择有效的器械类型');
  }

  const equipment = input.equipment;
  const muscleGroup = input.muscle_group;
  const secondaryCandidate = Array.isArray(input.secondary_muscles)
    ? input.secondary_muscles
    : [];
  const secondaryMuscles = Array.from(
    new Set(
      secondaryCandidate.filter(
        (group): group is MuscleGroup =>
          VALID_MUSCLE_GROUPS.has(group) && group !== muscleGroup
      )
    )
  );

  const providedCues = uniqueTrimmed(input.cues).slice(0, 4);
  const cues =
    providedCues.length > 0
      ? providedCues
      : ['动作全程保持核心稳定与控制', '根据自身感受调整重量与次数'];

  const aliases = uniqueTrimmed(input.aliases).filter(
    (alias) => alias.toLowerCase() !== name.toLowerCase()
  );

  const restSec =
    typeof input.default_rest_sec === 'number' &&
    Number.isFinite(input.default_rest_sec) &&
    input.default_rest_sec > 0
      ? Math.round(input.default_rest_sec)
      : DEFAULT_REST_BY_MUSCLE[muscleGroup];

  const illustrationKey =
    input.illustration_key ?? inferIllustrationKey(muscleGroup, equipment);

  const id =
    typeof input.id === 'string' && input.id.trim()
      ? input.id.trim()
      : generateCustomId();

  return {
    id,
    name,
    english_name:
      (typeof input.english_name === 'string' && input.english_name.trim()) ||
      name,
    aliases,
    muscle_group: muscleGroup,
    secondary_muscles: secondaryMuscles,
    equipment,
    default_load_basis: input.default_load_basis ?? inferLoadBasis(equipment),
    default_load_type: input.default_load_type ?? inferLoadType(input.default_load_basis ?? inferLoadBasis(equipment), equipment),
    default_grip: input.default_grip ?? inferGripType(equipment),
    default_rest_sec: restSec,
    cues,
    illustration_key: illustrationKey,
    is_custom: true,
    custom_photo_uri: input.custom_photo_uri ?? null,
  };
}

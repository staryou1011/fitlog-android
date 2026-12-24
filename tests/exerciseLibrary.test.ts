import {
  BUILTIN_EXERCISES,
  EQUIPMENT_TYPES,
  MUSCLE_GROUPS,
  createCustomExerciseDraft,
  findExerciseByIdOrName,
  getAllExercises,
  searchExercises,
} from '../src/data/exerciseLibrary';
import type {
  ExerciseDefinition,
  IllustrationPoseKey,
  MuscleGroup,
} from '../src/types/exercise';
import { ILLUSTRATION_POSE_KEYS } from '../src/types/exercise';

const VALID_LOAD_BASIS = [
  '杠铃总重',
  '单只哑铃',
  '器械读数',
  '外加负重',
  '自重',
  '助力',
];
const VALID_GRIP = ['正常握', '窄握', '不适用'];

const REQUIRED_CORE_EXERCISES: Array<[string, string]> = [
  ['barbell_bench_press', '平板杠铃卧推'],
  ['dumbbell_lateral_raise', '侧平举'],
  ['push_up', '俯卧撑'],
  ['pull_up_overhand', '正手引体'],
  ['chin_up_underhand', '反手引体'],
  ['chest_supported_row', '胸托划船'],
  ['barbell_back_squat', '深蹲'],
  ['romanian_deadlift', '罗马尼亚硬拉'],
  ['hanging_knee_raise', '悬垂屈膝举腿'],
  ['reverse_crunch', '仰卧反向卷腹'],
];

const MUSCLE_MINIMUMS: Record<MuscleGroup, number> = {
  胸: 15,
  背: 16,
  肩: 14,
  腿: 18,
  臀: 10,
  手臂: 14,
  核心: 12,
  有氧: 8,
};

describe('内置动作库数据完整性', () => {
  it('内置动作数量在 110–130 之间且不少于 100', () => {
    expect(BUILTIN_EXERCISES.length).toBeGreaterThanOrEqual(110);
    expect(BUILTIN_EXERCISES.length).toBeLessThanOrEqual(130);
    expect(BUILTIN_EXERCISES.length).toBeGreaterThanOrEqual(100);
  });

  it('动作 id 唯一', () => {
    const ids = BUILTIN_EXERCISES.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('每个动作均无空字段且枚举值合法', () => {
    const validMuscles = new Set<string>(MUSCLE_GROUPS);
    const validEquipment = new Set<string>(EQUIPMENT_TYPES);
    const validLoadBasis = new Set<string>(VALID_LOAD_BASIS);
    const validGrip = new Set<string>(VALID_GRIP);
    const validPoses = new Set<string>(ILLUSTRATION_POSE_KEYS);

    for (const exercise of BUILTIN_EXERCISES) {
      expect(exercise.id.trim().length).toBeGreaterThan(0);
      expect(exercise.name.trim().length).toBeGreaterThan(0);
      expect(exercise.english_name.trim().length).toBeGreaterThan(0);
      expect(exercise.aliases.length).toBeGreaterThan(0);
      for (const alias of exercise.aliases) {
        expect(alias.trim().length).toBeGreaterThan(0);
      }
      expect(validMuscles.has(exercise.muscle_group)).toBe(true);
      expect(Array.isArray(exercise.secondary_muscles)).toBe(true);
      for (const secondary of exercise.secondary_muscles) {
        expect(validMuscles.has(secondary)).toBe(true);
      }
      expect(validEquipment.has(exercise.equipment)).toBe(true);
      expect(validLoadBasis.has(exercise.default_load_basis)).toBe(true);
      expect(validGrip.has(exercise.default_grip)).toBe(true);
      expect(exercise.default_rest_sec).toBeGreaterThan(0);
      expect(exercise.cues.length).toBeGreaterThanOrEqual(2);
      expect(exercise.cues.length).toBeLessThanOrEqual(4);
      for (const cue of exercise.cues) {
        expect(cue.trim().length).toBeGreaterThan(0);
      }
      expect(validPoses.has(exercise.illustration_key)).toBe(true);
    }
  });

  it('覆盖 8 大肌群且各肌群达到最低数量', () => {
    for (const group of MUSCLE_GROUPS) {
      const count = BUILTIN_EXERCISES.filter(
        (item) => item.muscle_group === group
      ).length;
      expect(count).toBeGreaterThanOrEqual(MUSCLE_MINIMUMS[group]);
    }
    expect(MUSCLE_GROUPS).toHaveLength(8);
  });

  it('覆盖全部 24 种示意姿势键', () => {
    expect(ILLUSTRATION_POSE_KEYS).toHaveLength(24);
    const usedKeys = new Set<IllustrationPoseKey>(
      BUILTIN_EXERCISES.map((item) => item.illustration_key)
    );
    for (const key of ILLUSTRATION_POSE_KEYS) {
      expect(usedKeys.has(key)).toBe(true);
    }
  });

  it('覆盖主要器械类型', () => {
    const usedEquipment = new Set(
      BUILTIN_EXERCISES.map((item) => item.equipment)
    );
    for (const type of EQUIPMENT_TYPES) {
      expect(usedEquipment.has(type)).toBe(true);
    }
  });

  it('包含常见拓展动作（抽样）', () => {
    const requiredNames = [
      '上斜杠铃卧推',
      '上斜哑铃卧推',
      '哑铃飞鸟',
      '龙门架夹胸',
      '双杠臂屈伸',
      '高位下拉',
      '坐姿划船',
      '杠铃划船',
      '单臂哑铃划船',
      '直臂下压',
      '面拉',
      '山羊挺身',
      '杠铃推举',
      '哑铃推举',
      '阿诺德推举',
      '蝴蝶机反向飞鸟',
      '前蹲',
      '哈克深蹲',
      '保加利亚分腿蹲',
      '倒蹬腿举',
      '腿屈伸',
      '俯卧腿弯举',
      '坐姿腿弯举',
      '站姿提踵',
      '坐姿提踵',
      '杠铃臀推',
      '传统硬拉',
      '相扑硬拉',
      '杠铃弯举',
      '锤式弯举',
      '绳索下压',
      '过头臂屈伸',
      '平板支撑',
      '卷腹',
      '健腹轮',
      '坡度快走',
      '室内单车',
      '划船机',
      '椭圆机',
    ];
    const names = new Set(BUILTIN_EXERCISES.map((item) => item.name));
    for (const name of requiredNames) {
      expect(names.has(name)).toBe(true);
    }
  });
});

describe('10 个核心 / 替代动作精确匹配', () => {
  for (const [id, name] of REQUIRED_CORE_EXERCISES) {
    it(`${id} => ${name}`, () => {
      const matched = BUILTIN_EXERCISES.find((item) => item.id === id);
      expect(matched).toBeDefined();
      expect(matched?.name).toBe(name);
      const byName = findExerciseByIdOrName(name);
      expect(byName?.id).toBe(id);
    });
  }
});

describe('搜索与组合筛选', () => {
  it('搜索下斜卷腹并为内置自重动作提供默认模式', () => {
    expect(searchExercises({ query: '\u4e0b\u659c\u5377\u8179' }).map((item) => item.id)).toContain('decline_sit_up');
    expect(findExerciseByIdOrName('push_up')?.default_load_type).toBe('bodyweight');
    expect(findExerciseByIdOrName('decline_sit_up')?.default_load_type).toBe('bodyweight');
  });

  it('中文名模糊搜索', () => {
    const results = searchExercises({ query: '卧推' });
    const ids = results.map((item) => item.id);
    expect(ids).toContain('barbell_bench_press');
    expect(ids).toContain('incline_barbell_bench_press');
    expect(ids).toContain('dumbbell_bench_press');
    expect(results.every((item) => item.name.includes('卧推'))).toBe(true);
  });

  it('英文名搜索不区分大小写', () => {
    const lower = searchExercises({ query: 'bench press' });
    const upper = searchExercises({ query: 'BENCH PRESS' });
    expect(lower.map((item) => item.id)).toEqual(
      upper.map((item) => item.id)
    );
    expect(lower.map((item) => item.id)).toContain('barbell_bench_press');
    expect(searchExercises({ query: 'pull up' }).map((item) => item.id)).toContain(
      'pull_up_overhand'
    );
  });

  it('别名搜索不区分大小写', () => {
    expect(searchExercises({ query: 'RDL' }).map((item) => item.id)).toContain(
      'romanian_deadlift'
    );
    expect(
      searchExercises({ query: 'rdl' }).map((item) => item.id)
    ).toContain('romanian_deadlift');
    expect(searchExercises({ query: '引体向上' }).length).toBeGreaterThan(0);
    expect(findExerciseByIdOrName('RDL')?.id).toBe('romanian_deadlift');
    expect(findExerciseByIdOrName('barbell_bench_press')?.name).toBe(
      '平板杠铃卧推'
    );
  });

  it('肌群与器械组合筛选准确', () => {
    const filtered = searchExercises({
      muscleGroup: '胸',
      equipment: '哑铃',
    });
    expect(filtered.length).toBeGreaterThan(0);
    expect(
      filtered.every(
        (item) => item.muscle_group === '胸' && item.equipment === '哑铃'
      )
    ).toBe(true);
    expect(filtered.map((item) => item.id)).toContain('dumbbell_bench_press');

    const chestEquipmentFiltered = searchExercises({
      query: '划船',
      muscleGroup: '背',
      equipment: '杠铃',
    });
    expect(chestEquipmentFiltered.map((item) => item.id)).toContain(
      'barbell_row'
    );
    expect(
      chestEquipmentFiltered.every(
        (item) =>
          item.muscle_group === '背' &&
          item.equipment === '杠铃' &&
          `${item.name}${item.english_name}${item.aliases.join('')}`.includes(
            '划船'
          )
      )
    ).toBe(true);

    expect(
      searchExercises({ muscleGroup: '有氧', equipment: '杠铃' })
    ).toHaveLength(0);
  });

  it('“全部”筛选返回全部内置动作', () => {
    expect(
      searchExercises({ query: '', muscleGroup: '全部', equipment: '全部' })
    ).toHaveLength(BUILTIN_EXERCISES.length);
    expect(searchExercises({})).toHaveLength(BUILTIN_EXERCISES.length);
  });

  it('未匹配时返回空数组且查找返回 undefined', () => {
    expect(searchExercises({ query: '绝对不存在的动作名称XYZ' })).toEqual([]);
    expect(findExerciseByIdOrName('绝对不存在的动作名称XYZ')).toBeUndefined();
    expect(findExerciseByIdOrName('   ')).toBeUndefined();
  });
});

describe('自定义动作创建与合并', () => {
  const customExercise: ExerciseDefinition = createCustomExerciseDraft({
    name: '测试站姿器械夹胸',
    english_name: 'Test Machine Fly',
    aliases: ['测试夹胸', 'Test Fly', '测试夹胸'],
    muscle_group: '胸',
    secondary_muscles: ['肩', '胸'],
    equipment: '固定器械',
    default_load_basis: '器械读数',
    default_grip: '不适用',
    default_rest_sec: 75,
    cues: ['贴紧靠背保持稳定', '合拢时停顿挤压'],
    custom_photo_uri: 'file:///local/photo.jpg',
  });

  it('自动补齐字段并保持输入内容', () => {
    expect(customExercise.id.startsWith('custom_')).toBe(true);
    expect(customExercise.name).toBe('测试站姿器械夹胸');
    expect(customExercise.is_custom).toBe(true);
    expect(customExercise.custom_photo_uri).toBe('file:///local/photo.jpg');
    expect(customExercise.default_rest_sec).toBe(75);
    expect(customExercise.secondary_muscles).toEqual(['肩']);
    expect(customExercise.aliases).toEqual(['测试夹胸', 'Test Fly']);
    expect(customExercise.illustration_key).toBe('bench_press');
  });

  it('缺省字段可自动推断', () => {
    const draft = createCustomExerciseDraft({
      name: '自创深蹲变式',
      muscle_group: '腿',
      equipment: '杠铃',
    });
    expect(draft.english_name).toBe('自创深蹲变式');
    expect(draft.default_load_basis).toBe('杠铃总重');
    expect(draft.default_grip).toBe('正常握');
    expect(draft.default_rest_sec).toBe(120);
    expect(draft.cues.length).toBeGreaterThanOrEqual(2);
    expect(draft.illustration_key).toBe('squat');
    expect(draft.default_load_type).toBe('weighted');
  });

  it('保留自重加负重的自定义动作模式', () => {
    const draft = createCustomExerciseDraft({
      name: '自定义双杠', muscle_group: '胸', equipment: '自重',
      default_load_basis: '外加负重', default_load_type: 'bodyweight_plus',
    });
    expect(draft.default_load_type).toBe('bodyweight_plus');
    expect(draft.default_load_basis).toBe('外加负重');
  });

  it('空名称或非法枚举会抛出错误', () => {
    expect(() =>
      createCustomExerciseDraft({
        name: '   ',
        muscle_group: '胸',
        equipment: '杠铃',
      })
    ).toThrow();
    expect(() =>
      createCustomExerciseDraft({
        name: '非法肌群测试',
        muscle_group: '不存在' as MuscleGroup,
        equipment: '杠铃',
      })
    ).toThrow();
  });

  it('合并后进入列表并可被中文 / 别名 / 组合筛选搜索到', () => {
    const all = getAllExercises([customExercise]);
    expect(all).toHaveLength(BUILTIN_EXERCISES.length + 1);
    expect(all.some((item) => item.id === customExercise.id)).toBe(true);

    const byName = searchExercises(
      { query: '测试站姿器械夹胸' },
      [customExercise]
    );
    expect(byName.map((item) => item.id)).toContain(customExercise.id);

    const byAlias = searchExercises({ query: 'test fly' }, [customExercise]);
    expect(byAlias.map((item) => item.id)).toContain(customExercise.id);

    const byCombo = searchExercises(
      {
        query: '测试夹胸',
        muscleGroup: '胸',
        equipment: '固定器械',
      },
      [customExercise]
    );
    expect(byCombo.map((item) => item.id)).toContain(customExercise.id);

    expect(
      searchExercises(
        { muscleGroup: '胸', equipment: '固定器械' },
        [customExercise]
      ).map((item) => item.id)
    ).toContain(customExercise.id);

    expect(findExerciseByIdOrName(customExercise.id, [customExercise])?.name).toBe(
      '测试站姿器械夹胸'
    );
    expect(
      findExerciseByIdOrName('测试站姿器械夹胸', [customExercise])?.id
    ).toBe(customExercise.id);
  });

  it('同 id 自定义动作覆盖内置项且不产生重复', () => {
    const override: ExerciseDefinition = {
      ...customExercise,
      id: 'push_up',
      name: '我的自定义俯卧撑',
    };
    const all = getAllExercises([override]);
    expect(all).toHaveLength(BUILTIN_EXERCISES.length);
    expect(all.filter((item) => item.id === 'push_up')).toHaveLength(1);
    expect(findExerciseByIdOrName('push_up', [override])?.name).toBe(
      '我的自定义俯卧撑'
    );
  });
});

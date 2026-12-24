import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { BUILTIN_EXERCISES } from '../src/data/exerciseLibrary';

const mapFile = resolve(__dirname, '../src/data/exerciseMediaMap.ts');
const assetsDir = resolve(__dirname, '../assets/exercises');
const requires = [
  ...readFileSync(mapFile, 'utf8').matchAll(/\brequire\(['"]\.\.\/\.\.\/assets\/exercises\/([a-z0-9_-]+\.png)['"]\)/g),
];

const assetIds = new Map([...new Set(requires.map(([, filename]) => filename))].map(
  (filename, index) => [filename, index + 1],
));
// Metro assigns local asset IDs to JPEG requires during bundling.
for (const [filename, assetId] of assetIds) {
  const path = resolve(assetsDir, filename);
  if (existsSync(path)) jest.doMock(path, () => assetId);
}

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Animated: { Image: 'Animated.Image' },
  Image: 'Image',
  Linking: { openURL: jest.fn().mockResolvedValue(undefined) },
  Pressable: 'Pressable',
  Text: 'Text',
  View: 'View',
  StyleSheet: { create: (value: object) => value, hairlineWidth: 1, absoluteFillObject: {} },
}));

const { EXERCISE_MEDIA_MAP, getExerciseMedia, hasExerciseMedia }: typeof import('../src/data/exerciseMediaMap') =
  require('../src/data/exerciseMediaMap');

const componentPath = resolve(__dirname, '../src/components/ExerciseIllustration.tsx');
const componentSource = readFileSync(componentPath, 'utf8');
// Expo leaves JSX for Metro. Compile this component for Jest's Node environment.
const { outputText } = ts.transpileModule(componentSource, {
  fileName: componentPath,
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
});
const componentModule = { exports: {} as typeof import('../src/components/ExerciseIllustration') };
const componentRequire = (path: string) => require(path.startsWith('.') ? resolve(dirname(componentPath), path) : path);
new Function('require', 'exports', outputText)(componentRequire, componentModule.exports);
const { ExerciseIllustration, ILLUSTRATION_POSE_KEYS, MUSCLE_HIGHLIGHT_COLORS } = componentModule.exports;

const CORE_IDS = [
  'barbell_bench_press',
  'close_grip_bench_press',
  'incline_dumbbell_bench_press',
  'cable_crossover',
  'lat_pulldown',
  'seated_cable_row',
  'face_pull',
  'barbell_back_squat',
  'romanian_deadlift',
  'hanging_knee_raise',
  'reverse_crunch',
];

describe('offline exercise media', () => {
  it('uses canonical IDs from the 129 exercise definitions', () => {
    const exerciseIds = new Set(BUILTIN_EXERCISES.map(({ id }) => id));
    expect(exerciseIds.size).toBe(129);
    expect([...CORE_IDS, ...Object.keys(EXERCISE_MEDIA_MAP)].every((id) => exerciseIds.has(id))).toBe(true);
  });

  it('covers the eleven core actions with two frames each', () => {
    for (const id of CORE_IDS) {
      expect(EXERCISE_MEDIA_MAP[id]?.frames).toHaveLength(2);
      expect(hasExerciseMedia({ id })).toBe(true);
    }
  });

  it('bundles only reviewed 512px PNGs, with static references and under the budget', () => {
    const files = new Set(assetIds.keys());
    const bundled = readdirSync(assetsDir).filter((filename) => filename.endsWith('.png'));
    expect(new Set(bundled)).toEqual(files);

    let size = 0;
    for (const filename of files) {
      const bytes = readFileSync(resolve(assetsDir, filename));
      size += bytes.length;
      expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(bytes.readUInt32BE(16)).toBe(512);
      expect(bytes.readUInt32BE(20)).toBe(512);
    }
    expect(size).toBeLessThanOrEqual(10_000_000);
    const expectedIds = new Set(assetIds.values());
    for (const [id, { frames, sourceId }] of Object.entries(EXERCISE_MEDIA_MAP)) {
      expect(sourceId.trim()).not.toBe('');
      expect(frames.every((frame) => typeof frame === 'number' && expectedIds.has(frame))).toBe(true);
      expect(frames).toEqual(frames.map((_, i) => assetIds.get(`${id}_${i}.png`)));
    }
  });

  it('returns null for a missing or unknown ID and for an empty custom URI', () => {
    expect(getExerciseMedia()).toBeNull();
    expect(getExerciseMedia(null)).toBeNull();
    expect(getExerciseMedia({ id: 'toString' })).toBeNull();
    expect(hasExerciseMedia({ id: 'custom_without_photo', custom_photo_uri: '  ' })).toBe(false);
  });

  it('resolves the bundled frames and gives a custom photo priority', () => {
    const id = CORE_IDS[0];
    const { frames } = EXERCISE_MEDIA_MAP[id];
    const uri = 'file:///photos/bench.jpg';
    expect(getExerciseMedia({ id })).toEqual({ kind: 'builtin', frames });
    expect(hasExerciseMedia({ custom_photo_uri: uri })).toBe(true);
    expect(getExerciseMedia({ id, custom_photo_uri: uri })).toEqual({ kind: 'custom', uri });

    const thumbnail = ExerciseIllustration({ exercise: { id }, compact: true });
    const thumbnailImage = thumbnail?.props.children[0].props.children[0].props.children;
    expect(thumbnailImage.props).toMatchObject({ source: frames[0], resizeMode: 'contain' });
    const detail = ExerciseIllustration({ exercise: { id } });
    expect(detail?.props.children[0].props.frames).toEqual(frames);
    expect(detail?.props.children[0].props.showControls).toBe(true);
  });

  it('keeps an attribution link for static holds and enables all frames for multi-step movements', () => {
    const staticHold = ExerciseIllustration({ exercise: { id: 'plank' } });
    expect(EXERCISE_MEDIA_MAP.plank.frames).toHaveLength(1);
    const credit = staticHold?.props.children[0].props.children[1].props.children;
    const creditProps = credit.type().props;
    expect(creditProps.accessibilityLabel).toContain('CC BY-SA 4.0');
    creditProps.onPress();
    expect(require('react-native').Alert.alert).toHaveBeenCalledWith(
      '动作示范图',
      expect.stringContaining('FitLog'),
      expect.arrayContaining([expect.objectContaining({ text: '许可' }), expect.objectContaining({ text: '图源' })]),
    );

    const detail = ExerciseIllustration({ exercise: { id: 'burpee' } });
    expect(EXERCISE_MEDIA_MAP.burpee.frames).toHaveLength(3);
    expect(detail?.props.children[0].props.frames).toEqual(EXERCISE_MEDIA_MAP.burpee.frames);
  });

  it('returns no view for an exercise without photos even if an old pose key is supplied', () => {
    expect(ExerciseIllustration({})).toBeNull();
    expect(ExerciseIllustration({ exercise: { id: 'box_squat' } })).toBeNull();
    expect(ExerciseIllustration({
      exercise: { id: 'custom_without_photo', muscle_group: '胸' },
      poseKey: 'bench_press',
      showMuscleBadge: true,
    })).toBeNull();
  });

  it('renders a custom photo with its label', () => {
    const uri = 'file:///photos/pull.jpg';
    const view = ExerciseIllustration({ exercise: { id: 'custom_pull', custom_photo_uri: uri } });
    expect(view?.props.children[0].props).toMatchObject({ source: { uri }, resizeMode: 'cover' });
    expect(view?.props.children[1].props.children.props.children).toBe('自定义实拍');
  });

  it('exports legacy keys and colors without a vector renderer', () => {
    expect(ILLUSTRATION_POSE_KEYS).toHaveLength(24);
    expect(Object.keys(MUSCLE_HIGHLIGHT_COLORS)).toHaveLength(8);
    expect(componentSource).not.toContain('react-native-svg');
  });
});

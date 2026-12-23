# FitLog Android MVP — 产品开发需求、架构契约与验收标准

> 本文件为全项目唯一需求与接口真相源（Single Source of Truth）。所有并行开发子代理必须严格遵循本文档定义的数据协议、TypeScript 共享接口、文件归属边界与验收标准。

---

## 1. 产品目标与交付范围（v0.1.0 MVP Demo）

打造一款 **100% 离线优先、零账号、单手低摩擦** 的 Android 力量训练记录 App（独立可安装 APK），并打通与本地 `健身/` 工作区的双向 AI 教练闭环：

1. **计划导入与四日轮转**：导入 `workout-plan.v1.json`（文件选择 / 粘贴 JSON / 预装第 1 轮示例），按「推 → 拉 → 腿 → 休」轮转展示，支持临场增删动作、切换替代动作、临时加减组数。
2. **通用中文动作库（100+ 内置 + 自定义扩展）**：内置 ≥100 个常见力量/器械/哑铃/杠铃/自重/核心/有氧动作（完整覆盖胸/背/肩/腿/臀/手臂/核心/有氧，并精确包含用户计划核心动作标准名），提供离线双阶段矢量动作示意、目标肌群、动作要点与搜索筛选；支持用户在 App 内随时新增自定义动作并绑定本地照片，**无需更新 App 即可扩展动作**。
3. **单手极简逐组打卡**：热身组/工作组分区；计划值只读参考，实做重量支持 `-2.5 / -1.25 / +1.25 / +2.5 kg` 步进与直输；实做次数快捷步进；勾选完成 `[✓]` 立即触发休息计时；1 秒点选 `RIR (0/1/2/3/4+)`、`动作稳定 (是/否)` 与单组备注；支持卧推 `正常握 / 窄握` 与 `适应 / 同重量8×8 / 倒金字塔`（4 对视觉分组）。
4. **双维度组间休息计时器（推荐 vs 实际）**：墙钟时间戳驱动（锁屏/切后台误差 < 1s），倒计时归零后触发 Android 高优先级通知 + 震动，并自动转入超时正计时，直至开始下一组或勾选下一组才落盘 `rest_before_actual_sec` 与 `rest_before_delta_sec`，且支持事后手动修正。
5. **练后收尾与全量 JSON 导出**：支持选填整体备注、设备活动热量（kcal）与力量后有氧；一键生成并通过系统分享导出 `workout-log.v1.json`（含唯一 `session_id` 防重与未完成组留痕）。
6. **应用内 GitHub APK 更新接口**：从 `https://api.github.com/repos/staryou1011/fitlog-android/releases/latest` 检查新版本，对比 semver，展示更新日志与 APK 大小，支持应用内带进度条下载 APK（支持可配置代理前缀及浏览器兜底下载）并直接拉起 Android 安装器。
7. **CI 自动构建可下载 Demo APK**：GitHub Actions 自动执行 `expo prebuild --platform android` + Gradle Release 构建并发布带 `.apk` 附件的 GitHub Release（`v0.1.0`），用户手机可直接下载安装。

---

## 2. 技术栈与锁定版本

- **App 框架**：Expo SDK 52 (`expo` ~52.0.x) + React Native 0.76 + TypeScript (`strict: true`) + Expo Router v4 (`expo-router` ~4.0.x)
- **本地存储**：`expo-sqlite`（SQLite WAL 模式，同步/异步 API 封装）
- **系统能力**：`expo-notifications`、`expo-haptics`、`expo-document-picker`、`expo-file-system`、`expo-sharing`、`expo-intent-launcher`、`expo-image-picker`、`expo-keep-awake`、`expo-constants`、`react-native-svg`
- **测试框架**：`jest` + `ts-jest`（纯 TypeScript 单元测试，可在 Node 20/24 环境下无模拟器直接跑通）
- **CI 环境**：GitHub Actions `ubuntu-latest`，Node `20`，Java `17`（Temurin）
- **Android 标识**：
  - `package`: `com.staryou1011.fitlog`
  - `version`: `0.1.0` (`versionCode`: `1`)
  - GitHub 仓库：`staryou1011/fitlog-android`
  - 必需权限：`POST_NOTIFICATIONS`、`VIBRATE`、`REQUEST_INSTALL_PACKAGES`、`INTERNET`

---

## 3. 共享 TypeScript 数据契约（所有 Worker 必须严格遵守）

所有共享类型统一定义于 `src/types/workout.ts`（由 `w1-app-core` 负责维护，其他 Worker 按下方精确字段名对接）：

### 3.1 枚举类型
```ts
export type DayType = '推' | '拉' | '腿' | '休';
export type GripType = '正常握' | '窄握' | '不适用';
export type LiftMode = '适应' | '同重量8×8' | '倒金字塔' | '常规';
export type SetType = '热身' | '工作组';
export type LoadBasis = '杠铃总重' | '单只哑铃' | '器械读数' | '外加负重' | '自重' | '助力';
export type MuscleGroup = '胸' | '背' | '肩' | '腿' | '臀' | '手臂' | '核心' | '有氧';
export type EquipmentType = '杠铃' | '哑铃' | '固定器械' | '绳索' | '单杠/双杠' | '自重' | '壶铃' | '史密斯机' | '有氧器械';
export type CardioIntensity = '轻松' | '中等' | '较高' | '未记录';
```

### 3.2 `workout-plan.v1` 输入契约
```ts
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
  cycle_note?: string;
  days: PlanDay[];
}
```

### 3.3 `workout-log.v1` 输出契约
```ts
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
```

### 3.4 通用动作库契约（`src/types/exercise.ts` & `src/data/exerciseLibrary.ts`）
```ts
export type IllustrationPoseKey =
  | 'bench_press' | 'incline_press' | 'chest_fly' | 'push_up' | 'dip'
  | 'pull_up' | 'lat_pulldown' | 'row' | 'deadlift' | 'face_pull'
  | 'overhead_press' | 'lateral_raise' | 'squat' | 'lunge' | 'leg_press'
  | 'leg_curl' | 'leg_extension' | 'calf_raise' | 'hip_thrust'
  | 'bicep_curl' | 'tricep_extension' | 'core_raise' | 'plank' | 'cardio';

export interface ExerciseDefinition {
  id: string;
  name: string;               // 标准中文名（核心计划动作须与健身追踪.xlsx完全一致）
  english_name: string;
  aliases: string[];          // 常见别名，用于模糊搜索
  muscle_group: MuscleGroup;
  secondary_muscles: MuscleGroup[];
  equipment: EquipmentType;
  default_load_basis: LoadBasis;
  default_grip: GripType;
  default_rest_sec: number;
  cues: string[];             // 2-4 条中文动作要点
  illustration_key: IllustrationPoseKey;
  is_custom?: boolean;
  custom_photo_uri?: string | null;
}
```

`src/data/exerciseLibrary.ts` 必须导出以下纯函数接口（供 `w1` 与 `w2` 解耦调用）：
- `BUILTIN_EXERCISES: ExerciseDefinition[]`（≥100 项）
- `getAllExercises(customExercises?: ExerciseDefinition[]): ExerciseDefinition[]`
- `findExerciseByIdOrName(query: string, customExercises?: ExerciseDefinition[]): ExerciseDefinition | undefined`
- `searchExercises(options: { query?: string; muscleGroup?: MuscleGroup | '全部'; equipment?: EquipmentType | '全部' }, customExercises?: ExerciseDefinition[]): ExerciseDefinition[]`

### 3.5 GitHub APK 更新接口契约（`src/services/githubUpdater.ts`）
```ts
export interface ReleaseCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseName: string;
  releaseNotes: string;
  publishedAt: string;
  htmlUrl: string;
  apkAsset: {
    name: string;
    sizeBytes: number;
    downloadUrl: string;
  } | null;
}

export interface DownloadProgress {
  downloadedBytes: number;
  totalBytes: number;
  percent: number; // 0-100
}
```

`src/services/githubUpdater.ts` 必须导出：
- `DEFAULT_GITHUB_REPO = 'staryou1011/fitlog-android'`
- `compareSemver(a: string, b: string): -1 | 0 | 1`
- `checkLatestRelease(options?: { repo?: string; currentVersion?: string; apiBaseUrl?: string }): Promise<ReleaseCheckResult>`
- `buildDownloadUrl(rawUrl: string, mirrorPrefix?: string): string`
- `downloadAndInstallApk(downloadUrl: string, apkFileName: string, onProgress?: (p: DownloadProgress) => void, options?: { mirrorPrefix?: string }): Promise<{ localUri: string; installerLaunched: boolean }>`

---

## 4. 并行子代理职责与严格文件归属表（防合并冲突）

| Worker | 工作区 / 分支 | 模型 | 独占拥有路径（仅编辑这些文件） | 禁止触碰 |
| :--- | :--- | :--- | :--- | :--- |
| **`w0-sync`** | `C:\Users\25971\Desktop\健身`（文件夹工作区） | `pi` (`sudengdeepseek/deepseek-v4.1-flash-1214`) | `plans/2026-12_r1.plan.json`、`raw_logs/.gitkeep`、`workouts/.gitkeep`、`scripts/sync_workout_log.py`、`scripts/test_sync_workout_log.py`、`scripts/README.md` | **严禁直接修改真实 `健身追踪.xlsx`**（测试必须使用临时副本）、严禁修改 `AGENTS.md` 和 `使用说明.md` |
| **`w1-app-core`** | `fitlog-android` worktree `w1-app-core` | `codex` (`gpt-6.2-sol`) | `package.json`、`app.json`、`tsconfig.json`、`babel.config.js`、`jest.config.js`、`src/types/workout.ts`、`src/db/*`、`src/services/planImport.ts`、`src/services/logExport.ts`、`src/services/restTimer.ts`、`src/hooks/*`、`src/data/defaultPlan.ts`、`app/_layout.tsx`、`app/(tabs)/_layout.tsx`、`app/(tabs)/index.tsx`、`app/(tabs)/history.tsx`、`app/(tabs)/settings.tsx`、`app/workout/[dayId].tsx`、`tests/core.test.ts` | 不写 `src/data/exercises.json`、`src/data/exerciseLibrary.ts`、`src/components/Exercise*`、`app/(tabs)/exercises.tsx`、`src/services/githubUpdater.ts`、`src/components/UpdateModal.tsx`、`plugins/*`、`.github/*` |
| **`w2-exercise-lib`** | `fitlog-android` worktree `w2-exercise-lib` | `pi` (`sudengdeepseek/deepseek-v4.1-flash-1214`) | `src/types/exercise.ts`、`src/data/exercises.json`、`src/data/exerciseLibrary.ts`、`src/components/ExerciseIllustration.tsx`、`src/components/ExercisePickerModal.tsx`、`app/(tabs)/exercises.tsx`、`tests/exerciseLibrary.test.ts` | 不改 `package.json`、`app.json`、`src/db/*`、`app/(tabs)/index.tsx`、`app/workout/*`、`.github/*` |
| **`w3-updater-ci`** | `fitlog-android` worktree `w3-updater-ci` | `codex` (`gpt-6.2-sol`) | `src/services/githubUpdater.ts`、`src/components/UpdateModal.tsx`、`plugins/withApkInstaller.js`、`.github/workflows/android-apk-release.yml`、`tests/githubUpdater.test.ts` | 不改 `package.json`、`src/db/*`、`src/data/*`、`app/(tabs)/index.tsx`、`app/workout/*` |

> **集成阶段（由协调者在 4 个 Worker 全部交付并通过自测后调度集成 Worker 执行）**：
> 将 `w1-app-core`、`w2-exercise-lib`、`w3-updater-ci` 合并至 `main`，在 `app/(tabs)/settings.tsx` 接通 `UpdateModal`、在 `app/workout/[dayId].tsx` 接通 `ExercisePickerModal` + `ExerciseIllustration`、在 `app.json` 注册 `./plugins/withApkInstaller`，运行完整 `tsc --noEmit` + `npm test`，打 `v0.1.0` tag 推送 GitHub 触发 CI 自动构建并发布 Release APK。

---

## 5. 验收标准（Definition of Done）

1. **Phase 0 同步管线（`w0-sync`）**：
   - `健身/plans/`、`raw_logs/`、`workouts/`、`scripts/` 全部就绪，`plans/2026-12_r1.plan.json` 合法可读。
   - `python -m unittest scripts/test_sync_workout_log.py` 全通过，验证：① `session_id` 幂等防重；② Markdown 详单与月历生成正确；③ 写入副本 `健身追踪.xlsx` 后原 8 张表、数据验证、Q–V 公式列完好无损且仅写入 `completed: true` 行；④ 真实 `健身追踪.xlsx` 修改时间戳未变动。
2. **App 核心逻辑与 UI（`w1-app-core`）**：
   - TypeScript 严格检查通过，核心单元测试通过（计划校验、倒金字塔分组、墙钟休息计时器状态机与锁屏漂移测试、日志导出 Schema 校验）。
   - 支持预装 Round 1 计划开箱即测 + 外部 JSON 导入 + 练完一键导出分享。
3. **通用动作库（`w2-exercise-lib`）**：
   - 内置动作数 ≥ 100，覆盖全部 8 大肌群与主要器械，包含计划内全部 10 个核心/替代动作且中文名与 `健身追踪.xlsx` 100% 一致。
   - 支持中文/英文/别名搜索、按肌群/器械筛选、双阶段离线 SVG 动作示意，以及新增自定义动作（含本地照片 URI）接口。
   - `tests/exerciseLibrary.test.ts` 全通过。
4. **GitHub APK 更新与 CI 发布（`w3-updater-ci`）**：
   - `tests/githubUpdater.test.ts` 全通过（semver 对比、Release JSON 解析、APK asset 筛选、镜像 URL 拼接、无更新/无 APK 边界处理）。
   - GitHub Actions workflow 在推送 `v0.1.0` tag 后**全绿跑通**，成功生成并上传可下载安装的 `fitlog-v0.1.0.apk` 至 GitHub Releases。

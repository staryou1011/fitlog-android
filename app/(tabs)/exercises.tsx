import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system';
import { ExerciseIllustration } from '../../src/components/ExerciseIllustration';
import {
  BUILTIN_EXERCISES,
  EQUIPMENT_TYPES,
  MUSCLE_GROUPS,
  createCustomExerciseDraft,
  searchExercises,
} from '../../src/data/exerciseLibrary';
import type { CustomExerciseStore } from '../../src/types/exercise';
import type {
  EquipmentType,
  ExerciseDefinition,
  LoadBasis,
  MuscleGroup,
} from '../../src/types/exercise';

const LOAD_BASIS_OPTIONS: LoadBasis[] = [
  '杠铃总重',
  '单只哑铃',
  '器械读数',
  '外加负重',
  '自重',
  '助力',
];

/**
 * 集成阶段可由上层注入全局存储适配器（例如基于 SQLite 的实现）：
 * `globalThis.__FITLOG_EXERCISE_STORE__ = { list, save }`
 * 未注入时自动退回本机 JSON 文件持久化，保证离线可用。
 */
function getExternalStore(): CustomExerciseStore | null {
  const scope = globalThis as typeof globalThis & {
    __FITLOG_EXERCISE_STORE__?: CustomExerciseStore;
  };
  const store = scope.__FITLOG_EXERCISE_STORE__;
  return store && typeof store === 'object' ? store : null;
}

function customExercisesFilePath(): string | null {
  const base = FileSystem.documentDirectory;
  if (!base) {
    return null;
  }
  return `${base}fitlog-custom-exercises.json`;
}

async function readCustomExercisesFromFile(): Promise<ExerciseDefinition[]> {
  const path = customExercisesFilePath();
  if (!path) {
    return [];
  }
  try {
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) {
      return [];
    }
    const raw = await FileSystem.readAsStringAsync(path);
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is ExerciseDefinition =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as ExerciseDefinition).id === 'string' &&
        typeof (item as ExerciseDefinition).name === 'string'
    );
  } catch {
    return [];
  }
}

async function writeCustomExercisesToFile(
  exercises: ExerciseDefinition[]
): Promise<void> {
  const path = customExercisesFilePath();
  if (!path) {
    throw new Error('本机文件存储不可用');
  }
  await FileSystem.writeAsStringAsync(path, JSON.stringify(exercises));
}

function ChoicePill({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.pill, active && styles.pillActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.pillText, active && styles.pillTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

interface CustomExerciseFormModalProps {
  visible: boolean;
  onClose: () => void;
  onSave: (exercise: ExerciseDefinition) => Promise<void>;
}

function CustomExerciseFormModal({
  visible,
  onClose,
  onSave,
}: CustomExerciseFormModalProps) {
  const [name, setName] = useState('');
  const [muscle, setMuscle] = useState<MuscleGroup>('胸');
  const [equipment, setEquipment] = useState<EquipmentType>('杠铃');
  const [loadBasis, setLoadBasis] = useState<LoadBasis>('杠铃总重');
  const [cuesText, setCuesText] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setName('');
      setMuscle('胸');
      setEquipment('杠铃');
      setLoadBasis('杠铃总重');
      setCuesText('');
      setPhotoUri(null);
      setSaving(false);
    }
  }, [visible]);

  const handleEquipment = (next: EquipmentType) => {
    setEquipment(next);
    if (next === '杠铃' || next === '史密斯机') {
      setLoadBasis('杠铃总重');
    } else if (next === '哑铃' || next === '壶铃') {
      setLoadBasis('单只哑铃');
    } else if (next === '自重' || next === '单杠/双杠') {
      setLoadBasis('自重');
    } else {
      setLoadBasis('器械读数');
    }
  };

  const pickPhoto = async (mode: 'library' | 'camera') => {
    try {
      if (mode === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('需要相机权限', '请允许 FitLog 使用相机拍摄动作照片。');
          return;
        }
      } else {
        const permission =
          await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('需要相册权限', '请允许 FitLog 读取相册以选择动作照片。');
          return;
        }
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.75,
      };
      const result =
        mode === 'camera'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      if (!result.canceled) {
        const uri = result.assets?.[0]?.uri;
        if (uri) {
          setPhotoUri(uri);
        }
      }
    } catch {
      Alert.alert('无法选择照片', '请检查相册或相机权限后重试。');
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert('请填写动作名称', '动作名称不能为空。');
      return;
    }
    const cues = cuesText
      .split(/\n|；|;/)
      .map((item) => item.trim())
      .filter(Boolean);
    let draft: ExerciseDefinition;
    try {
      draft = createCustomExerciseDraft({
        name,
        muscle_group: muscle,
        equipment,
        default_load_basis: loadBasis,
        cues,
        custom_photo_uri: photoUri,
      });
    } catch (error) {
      Alert.alert(
        '无法创建动作',
        error instanceof Error ? error.message : '请检查填写内容。'
      );
      return;
    }
    setSaving(true);
    try {
      await onSave(draft);
      setSaving(false);
      onClose();
    } catch (error) {
      setSaving(false);
      Alert.alert(
        '保存失败',
        error instanceof Error ? error.message : '自定义动作未能保存，请稍后重试。'
      );
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.modalHeader}>
          <Pressable
            onPress={onClose}
            style={styles.headerAction}
            accessibilityRole="button"
          >
            <Text style={styles.headerActionText}>取消</Text>
          </Pressable>
          <Text style={styles.modalHeaderTitle}>新增自定义动作</Text>
          <View style={styles.headerAction} />
        </View>
        <ScrollView
          contentContainerStyle={styles.formContent}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.fieldLabel}>动作名称 *</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="例如：坐姿器械夹胸"
            placeholderTextColor="#94A3B8"
            style={styles.input}
            maxLength={40}
          />

          <Text style={styles.fieldLabel}>主肌群 *</Text>
          <View style={styles.wrapRow}>
            {MUSCLE_GROUPS.map((group) => (
              <ChoicePill
                key={group}
                label={group}
                active={muscle === group}
                onPress={() => setMuscle(group)}
              />
            ))}
          </View>

          <Text style={styles.fieldLabel}>器械类型 *</Text>
          <View style={styles.wrapRow}>
            {EQUIPMENT_TYPES.map((type) => (
              <ChoicePill
                key={type}
                label={type}
                active={equipment === type}
                onPress={() => handleEquipment(type)}
              />
            ))}
          </View>

          <Text style={styles.fieldLabel}>默认负重口径 *</Text>
          <View style={styles.wrapRow}>
            {LOAD_BASIS_OPTIONS.map((basis) => (
              <ChoicePill
                key={basis}
                label={basis}
                active={loadBasis === basis}
                onPress={() => setLoadBasis(basis)}
              />
            ))}
          </View>

          <Text style={styles.fieldLabel}>动作要点（每行一条，可选）</Text>
          <TextInput
            value={cuesText}
            onChangeText={setCuesText}
            placeholder={'保持核心收紧\n动作全程控制速度'}
            placeholderTextColor="#94A3B8"
            style={[styles.input, styles.textArea]}
            multiline
            textAlignVertical="top"
            maxLength={300}
          />

          <Text style={styles.fieldLabel}>动作照片（可选）</Text>
          {photoUri ? (
            <View style={styles.photoPreviewRow}>
              <Image
                source={{ uri: photoUri }}
                style={styles.photoPreview}
                resizeMode="cover"
              />
              <Pressable
                onPress={() => setPhotoUri(null)}
                style={styles.removePhotoButton}
                accessibilityRole="button"
              >
                <Text style={styles.removePhotoText}>移除照片</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.photoButtonRow}>
            <Pressable
              onPress={() => pickPhoto('library')}
              style={styles.secondaryButton}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryButtonText}>从相册选择</Text>
            </Pressable>
            <Pressable
              onPress={() => pickPhoto('camera')}
              style={styles.secondaryButton}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryButtonText}>拍照</Text>
            </Pressable>
          </View>

          <Pressable
            onPress={handleSave}
            disabled={saving || !name.trim()}
            style={[
              styles.primaryButton,
              (saving || !name.trim()) && styles.primaryButtonDisabled,
            ]}
            accessibilityRole="button"
          >
            <Text style={styles.primaryButtonText}>
              {saving ? '保存中…' : '保存到动作库'}
            </Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

export interface ExerciseLibraryScreenProps {
  customExercises?: ExerciseDefinition[];
  onCreateCustomExercise?: (
    exercise: ExerciseDefinition
  ) => void | Promise<void>;
}

export function ExerciseLibraryScreen({
  customExercises: injectedCustom,
  onCreateCustomExercise,
}: ExerciseLibraryScreenProps = {}) {
  const { width: windowWidth } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [muscleGroup, setMuscleGroup] = useState<MuscleGroup | '全部'>('全部');
  const [equipment, setEquipment] = useState<EquipmentType | '全部'>('全部');
  const [customExercises, setCustomExercises] = useState<ExerciseDefinition[]>(
    injectedCustom ?? []
  );
  const [detailExercise, setDetailExercise] =
    useState<ExerciseDefinition | null>(null);
  const [addVisible, setAddVisible] = useState(false);

  useEffect(() => {
    if (injectedCustom) {
      setCustomExercises(injectedCustom);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const store = getExternalStore();
        if (store?.list) {
          const listed = await store.list();
          if (!cancelled && Array.isArray(listed)) {
            setCustomExercises(listed);
          }
          return;
        }
        const fileList = await readCustomExercisesFromFile();
        if (!cancelled) {
          setCustomExercises(fileList);
        }
      } catch {
        // 本地存储不可用时仍然允许浏览内置动作库
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [injectedCustom]);

  const filtered = useMemo(
    () =>
      searchExercises(
        { query, muscleGroup, equipment },
        customExercises
      ),
    [query, muscleGroup, equipment, customExercises]
  );

  const handleSaveCustom = useCallback(
    async (exercise: ExerciseDefinition) => {
      if (onCreateCustomExercise) {
        await onCreateCustomExercise(exercise);
      } else {
        const store = getExternalStore();
        if (store?.save) {
          await store.save(exercise);
        } else {
          await writeCustomExercisesToFile([exercise, ...customExercises]);
        }
      }
      setCustomExercises((prev) =>
        prev.some((item) => item.id === exercise.id)
          ? prev
          : [exercise, ...prev]
      );
    },
    [onCreateCustomExercise, customExercises]
  );

  const detailWidth = Math.min(Math.max(windowWidth - 48, 220), 340);
  const detailHeight = Math.round(detailWidth * 0.78);

  const renderItem = ({ item }: { item: ExerciseDefinition }) => (
    <Pressable
      onPress={() => setDetailExercise(item)}
      style={styles.card}
      accessibilityRole="button"
      accessibilityLabel={`查看动作 ${item.name}`}
    >
      <ExerciseIllustration
        exercise={item}
        width={82}
        height={74}
        autoPlay={false}
        showToggle={false}
        showMuscleBadge={false}
        style={styles.cardImage}
      />
      <View style={styles.cardInfo}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {item.name}
          </Text>
          {item.is_custom ? (
            <View style={styles.customTag}>
              <Text style={styles.customTagText}>自定义</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.cardSubtitle} numberOfLines={1}>
          {item.english_name}
        </Text>
        <View style={styles.tagRow}>
          <Text style={styles.muscleTag}>{item.muscle_group}</Text>
          <Text style={styles.equipTag}>{item.equipment}</Text>
          <Text style={styles.restTag}>休息 {item.default_rest_sec}s</Text>
        </View>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.pageHeader}>
        <View style={styles.pageHeaderText}>
          <Text style={styles.pageTitle}>动作库</Text>
          <Text style={styles.pageSubtitle}>
            离线通用动作库 · 自带 {BUILTIN_EXERCISES.length} 个动作，可随时扩展
          </Text>
        </View>
        <Pressable
          onPress={() => setAddVisible(true)}
          style={styles.addButton}
          accessibilityRole="button"
          accessibilityLabel="新增自定义动作"
        >
          <Text style={styles.addButtonText}>＋ 新增</Text>
        </Pressable>
      </View>

      <View style={styles.controls}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="搜索中文名 / 英文名 / 别名"
          placeholderTextColor="#94A3B8"
          style={styles.searchInput}
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="while-editing"
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.pillRow}
          style={styles.filterScroll}
        >
          <ChoicePill
            label="全部肌群"
            active={muscleGroup === '全部'}
            onPress={() => setMuscleGroup('全部')}
          />
          {MUSCLE_GROUPS.map((group) => (
            <ChoicePill
              key={group}
              label={group}
              active={muscleGroup === group}
              onPress={() => setMuscleGroup(group)}
            />
          ))}
        </ScrollView>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.pillRow}
          style={styles.filterScroll}
        >
          <ChoicePill
            label="全部器械"
            active={equipment === '全部'}
            onPress={() => setEquipment('全部')}
          />
          {EQUIPMENT_TYPES.map((type) => (
            <ChoicePill
              key={type}
              label={type}
              active={equipment === type}
              onPress={() => setEquipment(type)}
            />
          ))}
        </ScrollView>
        <View style={styles.statsRow}>
          <Text style={styles.statsText}>共 {filtered.length} 个动作</Text>
          <Text style={styles.statsSubText}>
            内置 {BUILTIN_EXERCISES.length} · 自定义 {customExercises.length}
          </Text>
        </View>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={14}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>没有找到匹配的动作</Text>
            <Text style={styles.emptyHint}>
              试试更换关键词或筛选条件，也可以新增自定义动作。
            </Text>
          </View>
        }
      />

      <CustomExerciseFormModal
        visible={addVisible}
        onClose={() => setAddVisible(false)}
        onSave={handleSaveCustom}
      />

      <Modal
        visible={detailExercise !== null}
        animationType="slide"
        onRequestClose={() => setDetailExercise(null)}
      >
        <SafeAreaView style={styles.safeArea}>
          <View style={styles.modalHeader}>
            <Pressable
              onPress={() => setDetailExercise(null)}
              style={styles.headerAction}
              accessibilityRole="button"
            >
              <Text style={styles.headerActionText}>关闭</Text>
            </Pressable>
            <Text style={styles.modalHeaderTitle}>动作详情</Text>
            <View style={styles.headerAction} />
          </View>
          {detailExercise ? (
            <ScrollView contentContainerStyle={styles.detailContent}>
              <View style={styles.detailHero}>
                <ExerciseIllustration
                  exercise={detailExercise}
                  width={detailWidth}
                  height={detailHeight}
                  autoPlay
                  style={styles.detailIllustration}
                />
              </View>
              <View style={styles.detailTitleRow}>
                <Text style={styles.detailTitle}>{detailExercise.name}</Text>
                {detailExercise.is_custom ? (
                  <View style={styles.customTag}>
                    <Text style={styles.customTagText}>自定义</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.detailEnglish}>
                {detailExercise.english_name}
              </Text>
              {detailExercise.aliases.length > 0 ? (
                <Text style={styles.detailAliases}>
                  别名：{detailExercise.aliases.join(' / ')}
                </Text>
              ) : null}

              <View style={styles.detailTags}>
                <Text style={styles.muscleTag}>
                  主肌群 · {detailExercise.muscle_group}
                </Text>
                <Text style={styles.equipTag}>
                  器械 · {detailExercise.equipment}
                </Text>
              </View>

              <View style={styles.infoCard}>
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>协同肌群</Text>
                  <Text style={styles.infoValue}>
                    {detailExercise.secondary_muscles.length > 0
                      ? detailExercise.secondary_muscles.join(' / ')
                      : '无'}
                  </Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>默认负重口径</Text>
                  <Text style={styles.infoValue}>
                    {detailExercise.default_load_basis}
                  </Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>默认握距</Text>
                  <Text style={styles.infoValue}>
                    {detailExercise.default_grip}
                  </Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>推荐组间休息</Text>
                  <Text style={styles.infoValue}>
                    {detailExercise.default_rest_sec} 秒
                  </Text>
                </View>
              </View>

              <Text style={styles.sectionTitle}>动作要点</Text>
              <View style={styles.cuesCard}>
                {detailExercise.cues.map((cue, index) => (
                  <View key={`${detailExercise.id}-detail-cue-${index}`} style={styles.cueRow}>
                    <Text style={styles.cueIndex}>{index + 1}</Text>
                    <Text style={styles.cueText}>{cue}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.detailHint}>
                点击上方示意图可切换起始 / 结束姿势，或使用底部按钮播放与暂停。
              </Text>
            </ScrollView>
          ) : null}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

export default function ExercisesScreen() {
  return <ExerciseLibraryScreen />;
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  pageHeader: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pageHeaderText: {
    flex: 1,
    gap: 3,
  },
  pageTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#0F172A',
  },
  pageSubtitle: {
    fontSize: 11,
    color: '#64748B',
  },
  addButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#2563EB',
  },
  addButtonText: {
    fontSize: 13,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  controls: {
    paddingHorizontal: 16,
    paddingBottom: 8,
    gap: 8,
  },
  searchInput: {
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    fontSize: 14,
    color: '#0F172A',
  },
  filterScroll: {
    flexGrow: 0,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 12,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pillActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  pillText: {
    fontSize: 12,
    color: '#475569',
  },
  pillTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  statsText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  statsSubText: {
    fontSize: 11,
    color: '#94A3B8',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 28,
    gap: 10,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 8,
    gap: 10,
  },
  cardImage: {
    borderRadius: 12,
  },
  cardInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardTitle: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  customTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: '#FEF3C7',
  },
  customTagText: {
    fontSize: 10,
    color: '#B45309',
    fontWeight: '700',
  },
  cardSubtitle: {
    fontSize: 11,
    color: '#94A3B8',
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 2,
  },
  muscleTag: {
    fontSize: 10,
    color: '#2563EB',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
    fontWeight: '600',
  },
  equipTag: {
    fontSize: 10,
    color: '#475569',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  restTag: {
    fontSize: 10,
    color: '#64748B',
  },
  chevron: {
    fontSize: 22,
    color: '#CBD5E1',
    paddingHorizontal: 4,
  },
  emptyBox: {
    paddingVertical: 56,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
  emptyHint: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  modalHeader: {
    height: 52,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  headerAction: {
    minWidth: 52,
    paddingVertical: 8,
  },
  headerActionText: {
    fontSize: 15,
    color: '#2563EB',
    fontWeight: '600',
  },
  modalHeaderTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
  },
  formContent: {
    padding: 16,
    paddingBottom: 36,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginTop: 14,
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
  },
  textArea: {
    minHeight: 90,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  photoPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  photoPreview: {
    width: 96,
    height: 72,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
  },
  removePhotoButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  removePhotoText: {
    fontSize: 12,
    color: '#DC2626',
    fontWeight: '600',
  },
  photoButtonRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryButton: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    fontSize: 13,
    color: '#334155',
    fontWeight: '600',
  },
  primaryButton: {
    marginTop: 18,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonDisabled: {
    backgroundColor: '#93C5FD',
  },
  primaryButtonText: {
    fontSize: 15,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  detailContent: {
    padding: 16,
    paddingBottom: 36,
    gap: 8,
  },
  detailHero: {
    alignItems: 'center',
  },
  detailIllustration: {
    borderRadius: 20,
  },
  detailTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  detailTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
    flexShrink: 1,
  },
  detailEnglish: {
    fontSize: 13,
    color: '#64748B',
  },
  detailAliases: {
    fontSize: 12,
    color: '#94A3B8',
  },
  detailTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  infoCard: {
    marginTop: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    gap: 12,
  },
  infoLabel: {
    fontSize: 12,
    color: '#64748B',
  },
  infoValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '600',
    color: '#0F172A',
  },
  sectionTitle: {
    marginTop: 10,
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  cuesCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    padding: 12,
    gap: 10,
  },
  cueRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  cueIndex: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EFF6FF',
    color: '#2563EB',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 18,
    overflow: 'hidden',
  },
  cueText: {
    flex: 1,
    fontSize: 13,
    color: '#334155',
    lineHeight: 19,
  },
  detailHint: {
    marginTop: 8,
    fontSize: 11,
    color: '#94A3B8',
    lineHeight: 16,
  },
});

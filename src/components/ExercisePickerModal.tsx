import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ExerciseIllustration } from './ExerciseIllustration';
import {
  EQUIPMENT_TYPES,
  MUSCLE_GROUPS,
  createCustomExerciseDraft,
  searchExercises,
} from '../data/exerciseLibrary';
import type {
  EquipmentType,
  ExerciseDefinition,
  LoadBasis,
  MuscleGroup,
} from '../types/exercise';

const LOAD_BASIS_OPTIONS: LoadBasis[] = [
  '杠铃总重',
  '单只哑铃',
  '器械读数',
  '外加负重',
  '自重',
  '助力',
];

export interface ExercisePickerModalProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (exercise: ExerciseDefinition) => void;
  /** 新建自定义动作后交由上层持久化（DB / 文件 / 全局状态均可） */
  onCreateCustomExercise?: (
    exercise: ExerciseDefinition
  ) => ExerciseDefinition | void | Promise<ExerciseDefinition | void>;
  customExercises?: ExerciseDefinition[];
  title?: string;
  initialMuscleGroup?: MuscleGroup | '全部';
  initialEquipment?: EquipmentType | '全部';
}

function FilterPill({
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

export function ExercisePickerModal({
  visible,
  onClose,
  onSelect,
  onCreateCustomExercise,
  customExercises = [],
  title = '选择动作',
  initialMuscleGroup = '全部',
  initialEquipment = '全部',
}: ExercisePickerModalProps) {
  const [query, setQuery] = useState('');
  const [muscleGroup, setMuscleGroup] = useState<MuscleGroup | '全部'>(
    initialMuscleGroup
  );
  const [equipment, setEquipment] = useState<EquipmentType | '全部'>(
    initialEquipment
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [localCustom, setLocalCustom] = useState<ExerciseDefinition[]>([]);

  // 新建自定义动作表单状态
  const [formName, setFormName] = useState('');
  const [formMuscle, setFormMuscle] = useState<MuscleGroup>('胸');
  const [formEquipment, setFormEquipment] = useState<EquipmentType>('杠铃');
  const [formLoadBasis, setFormLoadBasis] =
    useState<LoadBasis>('杠铃总重');
  const [formCues, setFormCues] = useState('');
  const [formPhotoUri, setFormPhotoUri] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setQuery('');
      setMuscleGroup(initialMuscleGroup);
      setEquipment(initialEquipment);
      setExpandedId(null);
    }
  }, [visible, initialMuscleGroup, initialEquipment]);

  const resetForm = useCallback(() => {
    setFormName('');
    setFormMuscle('胸');
    setFormEquipment('杠铃');
    setFormLoadBasis('杠铃总重');
    setFormCues('');
    setFormPhotoUri(null);
    setSaving(false);
  }, []);

  const mergedCustom = useMemo(() => {
    const map = new Map<string, ExerciseDefinition>();
    for (const item of localCustom) {
      if (item && item.id) {
        map.set(item.id, item);
      }
    }
    for (const item of customExercises) {
      if (item && item.id) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values());
  }, [customExercises, localCustom]);

  const filtered = useMemo(
    () =>
      searchExercises(
        { query, muscleGroup, equipment },
        mergedCustom
      ),
    [query, muscleGroup, equipment, mergedCustom]
  );

  const handleSelect = useCallback(
    (exercise: ExerciseDefinition) => {
      onSelect(exercise);
      onClose();
    },
    [onSelect, onClose]
  );

  const handleFormEquipment = (next: EquipmentType) => {
    setFormEquipment(next);
    // 根据器械自动给出推荐负重口径，用户仍可手动覆盖
    if (next === '杠铃' || next === '史密斯机') {
      setFormLoadBasis('杠铃总重');
    } else if (next === '哑铃' || next === '壶铃') {
      setFormLoadBasis('单只哑铃');
    } else if (next === '自重' || next === '单杠/双杠') {
      setFormLoadBasis('自重');
    } else {
      setFormLoadBasis('器械读数');
    }
  };

  const pickPhoto = async (mode: 'library' | 'camera') => {
    try {
      if (mode === 'camera') {
        const permission =
          await ImagePicker.requestCameraPermissionsAsync();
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
          setFormPhotoUri(uri);
        }
      }
    } catch {
      Alert.alert('无法选择照片', '请检查相册或相机权限后重试。');
    }
  };

  const handleSaveCustom = async () => {
    const name = formName.trim();
    if (!name) {
      Alert.alert('请填写动作名称', '动作名称不能为空。');
      return;
    }
    const cues = formCues
      .split(/\n|；|;/)
      .map((item) => item.trim())
      .filter(Boolean);

    let draft: ExerciseDefinition;
    try {
      draft = createCustomExerciseDraft({
        name,
        muscle_group: formMuscle,
        equipment: formEquipment,
        default_load_basis: formLoadBasis,
        cues,
        custom_photo_uri: formPhotoUri,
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
      const saved = await onCreateCustomExercise?.(draft) ?? draft;
      setLocalCustom((prev) => [...prev, saved]);
      resetForm();
      setCreating(false);
      setQuery('');
      setMuscleGroup('全部');
      setEquipment('全部');
      handleSelect(saved);
    } catch {
      setSaving(false);
      Alert.alert('保存失败', '自定义动作未能保存，请稍后重试。');
    }
  };

  const renderExercise = ({ item }: { item: ExerciseDefinition }) => {
    const expanded = expandedId === item.id;
    return (
      <View style={styles.card}>
        <View style={styles.cardRow}>
          <Pressable
            onPress={() => handleSelect(item)}
            style={styles.cardMain}
            accessibilityRole="button"
            accessibilityLabel={`选择动作 ${item.name}`}
          >
            <ExerciseIllustration
              exercise={item}
              width={78}
              height={70}
              autoPlay={false}
              showToggle={false}
              showMuscleBadge={false}
              style={styles.thumb}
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
                <Text style={styles.restTag}>
                  休息 {item.default_rest_sec}s
                </Text>
              </View>
            </View>
          </Pressable>
          <Pressable
            onPress={() =>
              setExpandedId((prev) => (prev === item.id ? null : item.id))
            }
            style={styles.detailToggle}
            accessibilityRole="button"
            accessibilityLabel={`查看 ${item.name} 详情`}
          >
            <Text style={styles.detailToggleText}>
              {expanded ? '收起' : '详情'}
            </Text>
          </Pressable>
        </View>

        {expanded ? (
          <View style={styles.expanded}>
            <View style={styles.expandedTop}>
              <ExerciseIllustration
                exercise={item}
                width={136}
                height={112}
                autoPlay
                style={styles.expandedImage}
              />
              <View style={styles.expandedMeta}>
                <Text style={styles.metaLine}>
                  主肌群：{item.muscle_group}
                </Text>
                <Text style={styles.metaLine}>
                  协同：
                  {item.secondary_muscles.length > 0
                    ? item.secondary_muscles.join(' / ')
                    : '无'}
                </Text>
                <Text style={styles.metaLine}>器械：{item.equipment}</Text>
                <Text style={styles.metaLine}>
                  负重口径：{item.default_load_basis}
                </Text>
                <Text style={styles.metaLine}>
                  默认握距：{item.default_grip}
                </Text>
              </View>
            </View>
            <Text style={styles.cuesTitle}>动作要点</Text>
            {item.cues.map((cue, index) => (
              <Text key={`${item.id}-cue-${index}`} style={styles.cueItem}>
                · {cue}
              </Text>
            ))}
            <Pressable
              onPress={() => handleSelect(item)}
              style={styles.selectButton}
              accessibilityRole="button"
            >
              <Text style={styles.selectButtonText}>
                选择该动作加入训练日
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={() => {
        if (saving) return;
        if (creating) {
          setCreating(false);
          resetForm();
        } else {
          onClose();
        }
      }}
    >
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.header}>
            <Pressable
              disabled={saving}
              onPress={() => {
                if (creating) {
                  setCreating(false);
                  resetForm();
                } else {
                  onClose();
                }
              }}
              style={styles.headerButton}
              accessibilityRole="button"
              accessibilityLabel="返回或关闭"
            >
              <Text style={styles.headerButtonText}>
                {creating ? '返回' : '关闭'}
              </Text>
            </Pressable>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {creating ? '新建自定义动作' : title}
            </Text>
            <View style={styles.headerButton} />
          </View>

          {creating ? (
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.formContent}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.fieldLabel}>动作名称 *</Text>
              <TextInput
                value={formName}
                onChangeText={setFormName}
                placeholder="例如：坐姿器械夹胸"
                placeholderTextColor="#94A3B8"
                style={styles.input}
                maxLength={40}
              />

              <Text style={styles.fieldLabel}>主肌群 *</Text>
              <View style={styles.wrapRow}>
                {MUSCLE_GROUPS.map((group) => (
                  <FilterPill
                    key={group}
                    label={group}
                    active={formMuscle === group}
                    onPress={() => setFormMuscle(group)}
                  />
                ))}
              </View>

              <Text style={styles.fieldLabel}>器械类型 *</Text>
              <View style={styles.wrapRow}>
                {EQUIPMENT_TYPES.map((type) => (
                  <FilterPill
                    key={type}
                    label={type}
                    active={formEquipment === type}
                    onPress={() => handleFormEquipment(type)}
                  />
                ))}
              </View>

              <Text style={styles.fieldLabel}>默认负重口径 *</Text>
              <View style={styles.wrapRow}>
                {LOAD_BASIS_OPTIONS.map((basis) => (
                  <FilterPill
                    key={basis}
                    label={basis}
                    active={formLoadBasis === basis}
                    onPress={() => setFormLoadBasis(basis)}
                  />
                ))}
              </View>

              <Text style={styles.fieldLabel}>动作要点（每行一条，可选）</Text>
              <TextInput
                value={formCues}
                onChangeText={setFormCues}
                placeholder={'保持核心收紧\n动作全程控制速度'}
                placeholderTextColor="#94A3B8"
                style={[styles.input, styles.textArea]}
                multiline
                textAlignVertical="top"
                maxLength={300}
              />

              <Text style={styles.fieldLabel}>动作照片（可选）</Text>
              {formPhotoUri ? (
                <View style={styles.photoPreviewRow}>
                  <Image
                    source={{ uri: formPhotoUri }}
                    style={styles.photoPreview}
                    resizeMode="cover"
                  />
                  <Pressable
                    onPress={() => setFormPhotoUri(null)}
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

              <Text style={styles.formHint}>
                保存后将自动加入动作库，并可用于任意训练日；数据完全保存在本机。
              </Text>

              <Pressable
                onPress={handleSaveCustom}
                disabled={saving || !formName.trim()}
                style={[
                  styles.primaryButton,
                  (saving || !formName.trim()) && styles.primaryButtonDisabled,
                ]}
                accessibilityRole="button"
              >
                <Text style={styles.primaryButtonText}>
                  {saving ? '保存中…' : '保存并选择'}
                </Text>
              </Pressable>
              <View style={styles.formBottomSpacer} />
            </ScrollView>
          ) : (
            <>
              <View style={styles.searchArea}>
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
                <View style={styles.muscleRow}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.pillRow}
                  >
                    <FilterPill
                      label="全部肌群"
                      active={muscleGroup === '全部'}
                      onPress={() => setMuscleGroup('全部')}
                    />
                    {MUSCLE_GROUPS.map((group) => (
                      <FilterPill
                        key={group}
                        label={group}
                        active={muscleGroup === group}
                        onPress={() => setMuscleGroup(group)}
                      />
                    ))}
                  </ScrollView>
                </View>
                <View style={styles.equipmentRow}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.pillRow}
                  >
                    <FilterPill
                      label="全部器械"
                      active={equipment === '全部'}
                      onPress={() => setEquipment('全部')}
                    />
                    {EQUIPMENT_TYPES.map((type) => (
                      <FilterPill
                        key={type}
                        label={type}
                        active={equipment === type}
                        onPress={() => setEquipment(type)}
                      />
                    ))}
                  </ScrollView>
                </View>
                <View style={styles.toolbar}>
                  <Text style={styles.resultCount}>
                    共 {filtered.length} 个动作
                  </Text>
                  <Pressable
                    onPress={() => {
                      resetForm();
                      setCreating(true);
                    }}
                    style={styles.createButton}
                    accessibilityRole="button"
                    accessibilityLabel="新建自定义动作"
                  >
                    <Text style={styles.createButtonText}>
                      ＋ 新建自定义动作
                    </Text>
                  </Pressable>
                </View>
              </View>

              <FlatList
                data={filtered}
                keyExtractor={(item) => item.id}
                renderItem={renderExercise}
                contentContainerStyle={styles.listContent}
                keyboardShouldPersistTaps="handled"
                initialNumToRender={12}
                ListEmptyComponent={
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyTitle}>没有找到匹配的动作</Text>
                    <Text style={styles.emptyHint}>
                      可以更换关键词或筛选条件，也可以直接新建自定义动作。
                    </Text>
                  </View>
                }
              />
            </>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  flex: {
    flex: 1,
  },
  header: {
    height: 52,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  headerButton: {
    minWidth: 52,
    paddingVertical: 8,
  },
  headerButtonText: {
    fontSize: 15,
    color: '#2563EB',
    fontWeight: '600',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
  },
  searchArea: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
  },
  searchInput: {
    height: 42,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 14,
    fontSize: 14,
    color: '#0F172A',
  },
  muscleRow: {
    marginTop: 10,
  },
  equipmentRow: {
    marginTop: 6,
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
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: 'transparent',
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
  toolbar: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  resultCount: {
    fontSize: 12,
    color: '#64748B',
  },
  createButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#2563EB',
  },
  createButtonText: {
    fontSize: 12,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  listContent: {
    padding: 14,
    paddingBottom: 28,
    gap: 10,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 8,
  },
  cardMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    gap: 10,
  },
  thumb: {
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
  detailToggle: {
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  detailToggleText: {
    fontSize: 12,
    color: '#2563EB',
    fontWeight: '600',
  },
  expanded: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E8F0',
    padding: 12,
    gap: 6,
    backgroundColor: '#FCFDFE',
  },
  expandedTop: {
    flexDirection: 'row',
    gap: 12,
  },
  expandedImage: {
    borderRadius: 12,
  },
  expandedMeta: {
    flex: 1,
    justifyContent: 'center',
    gap: 3,
  },
  metaLine: {
    fontSize: 11,
    color: '#475569',
    lineHeight: 16,
  },
  cuesTitle: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  cueItem: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 18,
  },
  selectButton: {
    marginTop: 6,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectButtonText: {
    fontSize: 13,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  emptyBox: {
    paddingVertical: 48,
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
  formContent: {
    padding: 16,
    paddingBottom: 32,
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
  formHint: {
    marginTop: 14,
    fontSize: 11,
    color: '#94A3B8',
    lineHeight: 16,
  },
  primaryButton: {
    marginTop: 16,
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
  formBottomSpacer: {
    height: 20,
  },
});

export default ExercisePickerModal;

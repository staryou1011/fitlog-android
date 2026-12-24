import { useCallback, useImperativeHandle, useMemo, useRef, useState, type MutableRefObject } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as FileSystem from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from 'expo-router';
import { ActivityIndicator, Alert, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ExerciseIllustration } from './ExerciseIllustration';
import { createCustomExerciseDraft, searchExercises } from '../data/exerciseLibrary';
import { hasExerciseMedia } from '../data/exerciseMediaMap';
import { deleteCustomExercise, listCustomExercises, saveCustomExercise } from '../db/database';
import { Action, Badge, colors, confirmDelete, errorMessage, tap, ui } from '../theme/theme';
import type { EquipmentType, ExerciseDefinition, MuscleGroup } from '../types/exercise';
import { EQUIPMENT_TYPES, LOAD_BASES, MUSCLE_GROUPS, type LoadType } from '../types/workout';

const backupDirectory = FileSystem.documentDirectory && `${FileSystem.documentDirectory}fitlog-exercises/`;
const backupName = (id: string) => `${encodeURIComponent(id)}.json`;

if (backupDirectory) {
  const directory = backupDirectory;
  globalThis.__FITLOG_EXERCISE_STORE__ ??= {
    save: async (exercise) => {
      await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
      const uri = directory + backupName(exercise.id);
      const temporary = uri + '.tmp';
      try {
        await FileSystem.writeAsStringAsync(temporary, JSON.stringify(exercise));
        await FileSystem.moveAsync({ from: temporary, to: uri });
      } finally {
        await FileSystem.deleteAsync(temporary, { idempotent: true });
      }
    },
    remove: async (id) => FileSystem.deleteAsync(directory + backupName(id), { idempotent: true }),
  };
}

async function readCustomExercises() {
  try {
    return await listCustomExercises<ExerciseDefinition>();
  } catch (error) {
    if (!backupDirectory || !(await FileSystem.getInfoAsync(backupDirectory)).exists) throw error;
    const files = await FileSystem.readDirectoryAsync(backupDirectory);
    return Promise.all(files.filter((file) => file.endsWith('.json')).map(async (file) =>
      JSON.parse(await FileSystem.readAsStringAsync(backupDirectory + file)) as ExerciseDefinition));
  }
}

const listeners = new Set<() => void>();

export function useExerciseCatalog() {
  const [items, setItems] = useState<ExerciseDefinition[]>([]);
  const [error, setError] = useState('');
  useFocusEffect(useCallback(() => {
    let live = true;
    const refresh = () => {
      void readCustomExercises().then(
        (list) => { if (live) { setItems(list); setError(''); } },
        (reason) => { if (live) setError(errorMessage(reason)); },
      );
    };
    listeners.add(refresh);
    refresh();
    return () => { live = false; listeners.delete(refresh); };
  }, []));
  return { items, error };
}

async function cleanPhoto(uri: string | null | undefined, id: string) {
  const prefix = FileSystem.documentDirectory && `${FileSystem.documentDirectory}exercise-${encodeURIComponent(id)}`;
  if (uri && prefix && (uri.startsWith(prefix + '.') || uri.startsWith(prefix + '-'))) {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  }
}

async function saveExercise(draft: ExerciseDefinition, previous: ExerciseDefinition | null) {
  let photo = draft.custom_photo_uri;
  let copied: string | undefined;
  try {
    if (photo && photo !== previous?.custom_photo_uri) {
      if (!FileSystem.documentDirectory) throw new Error('本机照片存储不可用');
      const extension = photo.match(/\.[a-z0-9]+$/i)?.[0] ?? '.jpg';
      copied = `${FileSystem.documentDirectory}exercise-${encodeURIComponent(draft.id)}-${Date.now()}${extension}`;
      await FileSystem.copyAsync({ from: photo, to: copied });
      photo = copied;
    }
    const saved = { ...draft, custom_photo_uri: photo ?? null };
    await saveCustomExercise(saved);
    listeners.forEach((refresh) => refresh());
    if (photo !== previous?.custom_photo_uri) {
      await cleanPhoto(previous?.custom_photo_uri, draft.id).catch(() => {});
    }
    return saved;
  } catch (reason) {
    await cleanPhoto(copied, draft.id).catch(() => {});
    throw reason;
  }
}

async function removeExercise(exercise: ExerciseDefinition) {
  await deleteCustomExercise(exercise.id);
  listeners.forEach((refresh) => refresh());
  await cleanPhoto(exercise.custom_photo_uri, exercise.id);
}

function FilterRow<T extends string>({ allLabel, options, value, change }: {
  allLabel: string; options: readonly T[]; value: T | '全部'; change: (value: T | '全部') => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.filters}>
      <Action pill selected={value === '全部'} onPress={() => change('全部')}>{allLabel}</Action>
      {options.map((item) => <Action key={item} pill selected={value === item} onPress={() => change(item)}>{item}</Action>)}
    </ScrollView>
  );
}

export function ExerciseDetails({ exercise }: { exercise: ExerciseDefinition }) {
  const { width } = useWindowDimensions();
  return (
    <>
      <Text style={ui.title}>{exercise.name}</Text>
      {exercise.english_name !== exercise.name && <Text style={ui.muted}>{exercise.english_name}</Text>}
      {hasExerciseMedia(exercise) && (
        <ExerciseIllustration exercise={exercise} width={Math.min(width - 40, 450)} height={238} style={styles.detailImage} />
      )}
      <View style={ui.card}>
        <View style={ui.wrap}>
          <Badge tone="accent">{exercise.muscle_group} · 主肌群</Badge>
          {exercise.secondary_muscles.map((group) => <Badge key={group}>{group} · 协同</Badge>)}
        </View>
        <View style={ui.wrap}>
          <Badge icon="dumbbell">{exercise.equipment}</Badge>
          <Badge>{exercise.default_load_basis}</Badge>
          <Badge icon="timer-outline">{exercise.default_rest_sec} 秒</Badge>
        </View>
        {exercise.default_grip !== '不适用' && <Text style={ui.muted}>默认握距 · {exercise.default_grip}</Text>}
      </View>
      <View style={ui.card}>
        <Text style={ui.heading}>动作要领</Text>
        {exercise.cues.map((cue, index) => (
          <View key={index} style={ui.row}>
            <MaterialCommunityIcons name="circle-small" size={18} color={colors.accent} />
            <Text style={[ui.text, ui.fill]}>{cue}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

function ExerciseEditor({ exercise, busy, onSave }: {
  exercise: ExerciseDefinition | null; busy: boolean; onSave: (draft: ExerciseDefinition) => void;
}) {
  const [name, setName] = useState(exercise?.name ?? '');
  const [muscle, setMuscle] = useState<MuscleGroup>(exercise?.muscle_group ?? '胸');
  const [equipment, setEquipment] = useState<EquipmentType>(exercise?.equipment ?? '杠铃');
  const [basis, setBasis] = useState(exercise?.default_load_basis ?? '杠铃总重');
  const [loadType, setLoadType] = useState<LoadType>(exercise?.default_load_type ?? (basis === '自重' ? 'bodyweight' : basis === '外加负重' ? 'bodyweight_plus' : 'weighted'));
  const [cues, setCues] = useState(exercise?.cues.join('\n') ?? '');
  const [photo, setPhoto] = useState(exercise?.custom_photo_uri ?? null);
  const [error, setError] = useState('');
  const photoLock = useRef(false);

  async function pickPhoto(camera: boolean) {
    if (photoLock.current) return;
    photoLock.current = true;
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        throw new Error('请允许 FitLog 使用相机拍摄动作照片');
      }
      const pick = camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const result = await pick({ mediaTypes: ['images'], allowsEditing: true, aspect: [4, 3], quality: 0.8 });
      if (!result.canceled) setPhoto(result.assets[0].uri);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      photoLock.current = false;
    }
  }

  function submit() {
    try {
      onSave(createCustomExerciseDraft({
        ...exercise, name, muscle_group: muscle, equipment, default_load_basis: basis, default_load_type: loadType,
        english_name: exercise?.english_name === exercise?.name ? undefined : exercise?.english_name,
        illustration_key: undefined,
        default_grip: equipment === exercise?.equipment ? exercise.default_grip : undefined,
        cues: cues.split(/[\n；;]/), custom_photo_uri: photo,
      }));
      setError('');
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  return (
    <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
      <View style={ui.card}>
        <Text style={ui.label}>动作名称</Text>
        <TextInput style={ui.input} value={name} onChangeText={setName} maxLength={40}
          accessibilityLabel="动作名称" placeholder="例如 坐姿器械夹胸" placeholderTextColor={colors.muted} />
        <Text style={ui.label}>主肌群</Text>
        <View style={ui.wrap}>
          {MUSCLE_GROUPS.map((group) => <Action pill key={group} selected={muscle === group} onPress={() => setMuscle(group)}>{group}</Action>)}
        </View>
        <Text style={ui.label}>器械</Text>
        <View style={ui.wrap}>
          {EQUIPMENT_TYPES.map((item) => <Action pill key={item} selected={equipment === item} onPress={() => {
            setEquipment(item);
            const draft = createCustomExerciseDraft({ name: '动作', muscle_group: muscle, equipment: item });
            setBasis(draft.default_load_basis);
            setLoadType(draft.default_load_type ?? 'weighted');
          }}>{item}</Action>)}
        </View>
        <Text style={ui.label}>默认负重模式</Text>
        <View style={ui.wrap}>
          {([['weighted', '负重'], ['bodyweight', '自重'], ['bodyweight_plus', '自重+']] as const).map(([value, label]) => (
            <Action pill key={value} selected={loadType === value} onPress={() => {
              setLoadType(value);
              if (value === 'bodyweight') setBasis('自重');
              if (value === 'bodyweight_plus') setBasis('外加负重');
            }}>{label}</Action>
          ))}
        </View>
        <Text style={ui.label}>默认负重口径</Text>
        <View style={ui.wrap}>
          {LOAD_BASES.map((item) => <Action pill key={item} selected={basis === item} onPress={() => {
            setBasis(item);
            setLoadType(item === '自重' ? 'bodyweight' : item === '外加负重' ? 'bodyweight_plus' : 'weighted');
          }}>{item}</Action>)}
        </View>
      </View>
      <View style={ui.card}>
        <Text style={ui.label}>动作要领（每行一条）</Text>
        <TextInput style={[ui.input, styles.note]} value={cues} onChangeText={setCues} maxLength={300}
          accessibilityLabel="动作要领" placeholder="例如 保持核心收紧" placeholderTextColor={colors.muted} multiline />
        <Text style={ui.label}>动作照片（选填）</Text>
        {photo && <View style={ui.row}>
          <Image source={{ uri: photo }} style={styles.photo} />
          <Action danger onPress={() => setPhoto(null)}>移除照片</Action>
        </View>}
        <View style={ui.wrap}>
          <Action icon="image-outline" onPress={() => void pickPhoto(false)}>相册</Action>
          <Action icon="camera-outline" onPress={() => void pickPhoto(true)}>拍照</Action>
        </View>
      </View>
      {!!error && <Text style={ui.warning} accessibilityLiveRegion="polite">{error}</Text>}
      <Action primary disabled={busy} onPress={submit}>{busy ? '正在保存…' : '保存动作'}</Action>
    </ScrollView>
  );
}

export function ExerciseLibraryView({ title = '动作库', onClose, onSelect, backRef }: {
  title?: string; onClose?: () => void; onSelect?: (exercise: ExerciseDefinition) => void;
  backRef?: MutableRefObject<(() => void) | null>;
}) {
  const { items, error } = useExerciseCatalog();
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<MuscleGroup | '全部'>('全部');
  const [equipment, setEquipment] = useState<EquipmentType | '全部'>('全部');
  const [detail, setDetail] = useState<ExerciseDefinition | null>(null);
  const [editor, setEditor] = useState<{ exercise: ExerciseDefinition | null } | null>(null);
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const filtered = useMemo(() => searchExercises({ query, muscleGroup: muscle, equipment }, items),
    [query, muscle, equipment, items]);

  function back() {
    if (lock.current) return;
    if (editor) setEditor(null);
    else if (detail) setDetail(null);
    else onClose?.();
  }
  useImperativeHandle(backRef, () => back);

  async function mutate(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    try {
      await action();
    } catch (reason) {
      Alert.alert('操作未完成', errorMessage(reason));
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  const hasOverlay = Boolean(editor || detail);
  const overlay = hasOverlay && (
    <KeyboardAvoidingView style={ui.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={ui.toolbar}>
        <Action icon="arrow-left" label="返回" disabled={pending} onPress={back} />
        <Text style={[ui.heading, ui.fill]}>{editor ? (editor.exercise ? '编辑动作' : '新建动作') : '动作详情'}</Text>
        {pending && !editor && <ActivityIndicator color={colors.accent} />}
      </View>
      {editor ? (
        <ExerciseEditor exercise={editor.exercise} busy={pending} onSave={(draft) => void mutate(async () => {
          const saved = await saveExercise(draft, editor.exercise);
          setEditor(null);
          if (editor.exercise || !onSelect) setDetail(saved);
          else onSelect(saved);
        })} />
      ) : detail && (
        <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
          <ExerciseDetails exercise={detail} />
          {onSelect && <Action primary icon="plus" onPress={() => onSelect(detail)}>选择该动作</Action>}
          {detail.is_custom && (
            <View style={ui.wrap}>
              <Action icon="pencil-outline" disabled={pending} onPress={() => setEditor({ exercise: detail })}>编辑动作</Action>
              <Action danger icon="trash-can-outline" disabled={pending} onPress={() => confirmDelete(
                '删除自定义动作', `确定删除「${detail.name}」？已保存的训练计划和历史记录仍可查看。`,
                () => void mutate(async () => { await removeExercise(detail); setDetail(null); }),
              )}>删除动作</Action>
            </View>
          )}
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );

  return (
    <View style={ui.screen}>
      <View style={[ui.fill, onClose && hasOverlay && styles.hidden]}>
        <View style={ui.toolbar}>
          {onClose && <Action icon="arrow-left" label="返回" onPress={back} />}
          <Text numberOfLines={1} style={[onClose ? ui.heading : ui.title, ui.fill]}>{title}</Text>
          <Action icon="plus" primary onPress={() => setEditor({ exercise: null })}>新建动作</Action>
        </View>
        <View style={styles.search}>
          <View style={[ui.row, styles.searchField]}>
            <MaterialCommunityIcons name="magnify" size={22} color={colors.muted} />
            <TextInput value={query} onChangeText={setQuery} placeholder="搜索动作名称或别名"
              accessibilityLabel="搜索动作" placeholderTextColor={colors.muted} autoCorrect={false}
              autoCapitalize="none" style={[ui.input, ui.fill, styles.searchInput]} />
            {!!query && <Action icon="close" label="清空搜索" onPress={() => setQuery('')} />}
          </View>
          <FilterRow allLabel="全部肌群" options={MUSCLE_GROUPS} value={muscle} change={setMuscle} />
          <FilterRow allLabel="全部器械" options={EQUIPMENT_TYPES} value={equipment} change={setEquipment} />
          <Text style={ui.label}>{filtered.length} 个动作</Text>
          {!!error && <Text style={ui.warning}>{error}</Text>}
        </View>
        <FlatList data={filtered} keyExtractor={(item) => item.id} keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ListEmptyComponent={<View style={ui.card}><Text style={ui.subtitle}>未找到动作</Text>
            <Text style={ui.muted}>试试其他关键词或清除筛选条件。</Text></View>}
          renderItem={({ item }) => (
            <View style={[ui.card, ui.row, styles.item]}>
              <Pressable accessibilityRole="button" onPress={() => {
                tap();
                if (onSelect) onSelect(item);
                else setDetail(item);
              }} style={({ pressed }) => [ui.row, ui.fill, styles.itemMain, pressed && styles.pressed]}>
                {hasExerciseMedia(item) && (
                  <ExerciseIllustration exercise={item} compact width={64} height={62} />
                )}
                <View style={ui.fill}>
                  <Text style={ui.subtitle}>{item.name}</Text>
                  {item.english_name !== item.name && <Text style={ui.muted} numberOfLines={1}>{item.english_name}</Text>}
                  <View style={[ui.wrap, styles.tags]}>
                    <Badge>{item.muscle_group}</Badge><Badge>{item.equipment}</Badge>
                    {item.is_custom && <Badge tone="accent">自定义</Badge>}
                  </View>
                </View>
                {!onSelect && <MaterialCommunityIcons name="chevron-right" size={20} color={colors.muted} />}
              </Pressable>
              {onSelect && <Action icon="information-outline" label={`查看 ${item.name} 详情`} onPress={() => setDetail(item)} />}
            </View>
          )} />
      </View>
      {onClose ? overlay : hasOverlay && (
        <Modal visible animationType="slide" onRequestClose={back}>
          <SafeAreaView style={ui.screen}>{overlay}</SafeAreaView>
        </Modal>
      )}
    </View>
  );
}

export function ExercisePickerModal({ visible, onClose, onSelect, title = '选择动作' }: {
  visible: boolean; onClose: () => void; onSelect: (exercise: ExerciseDefinition) => void; title?: string;
}) {
  const backRef = useRef<(() => void) | null>(null);
  if (!visible) return null;
  return (
    <Modal visible animationType="slide" onRequestClose={() => (backRef.current ?? onClose)()}>
      <SafeAreaView style={ui.screen}>
        <ExerciseLibraryView title={title} onClose={onClose} backRef={backRef}
          onSelect={(exercise) => { onSelect(exercise); onClose(); }} />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  search: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 9, gap: 7 },
  searchField: { backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 11 },
  searchInput: { borderWidth: 0, paddingHorizontal: 0 },
  filters: { gap: 6, alignItems: 'center' },
  list: { gap: 10, paddingHorizontal: 18, paddingBottom: 24 },
  item: { padding: 11 },
  itemMain: { minHeight: 66 },
  pressed: { opacity: 0.65 },
  tags: { gap: 4, marginTop: 5 },
  hidden: { display: 'none' },
  detailImage: { alignSelf: 'center' },
  note: { minHeight: 90, textAlignVertical: 'top' },
  photo: { width: 100, height: 74, borderRadius: 11 },
});

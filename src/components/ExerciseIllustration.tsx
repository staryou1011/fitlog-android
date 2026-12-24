import React, { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { BUILTIN_EXERCISE_MEDIA_CREDITS, getExerciseMedia } from '../data/exerciseMediaMap';
import type { ExerciseMediaEntry } from '../data/exerciseMediaMap';
import { colors } from '../theme/colors';
import type { ExerciseDefinition, IllustrationPoseKey, MuscleGroup } from '../types/exercise';

export { ILLUSTRATION_POSE_KEYS } from '../types/exercise';

export const MUSCLE_HIGHLIGHT_COLORS: Record<MuscleGroup, string> = {
  胸: '#EF4444',
  背: '#3B82F6',
  肩: '#F59E0B',
  腿: '#10B981',
  臀: '#EC4899',
  手臂: '#8B5CF6',
  核心: '#F97316',
  有氧: '#06B6D4',
};

export interface ExerciseIllustrationProps {
  exercise?: Partial<ExerciseDefinition> | null;
  compact?: boolean;
  size?: number;
  width?: number;
  height?: number;
  aspectRatio?: number;
  autoPlay?: boolean;
  showControls?: boolean;
  /** @deprecated Use showControls. */
  showToggle?: boolean;
  /** @deprecated Photo selection uses exercise.id. */
  poseKey?: IllustrationPoseKey;
  muscleGroup?: MuscleGroup;
  showMuscleBadge?: boolean;
  highlightColor?: string;
  style?: StyleProp<ViewStyle>;
  onPoseChange?: (pose: 'start' | 'end') => void;
}

function phaseLabel(index: number, frameCount: number) {
  if (index === 0) return '起始';
  if (index === frameCount - 1) return '发力';
  return frameCount === 3 ? '过渡' : `过渡 ${index}`;
}

function openArtworkLink(url: string) {
  Linking.openURL(url).catch(() => Alert.alert('无法打开链接', url));
}

function ArtworkCredit() {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="图源与许可，Bryl Lim、Everkinetic，CC BY-SA 4.0"
      hitSlop={4}
      onPress={() => {
        Alert.alert(
          '动作示范图',
          '图稿来自 Bryl Lim 的 Workout Guide，其中部分改编自 Everkinetic。FitLog 选取并调整了帧顺序，转换为统一浅底的 PNG。图稿沿用 CC BY-SA 4.0。',
          [
            { text: '关闭', style: 'cancel' },
            { text: '许可', onPress: () => openArtworkLink('https://creativecommons.org/licenses/by-sa/4.0/') },
            { text: '图源', onPress: () => openArtworkLink(BUILTIN_EXERCISE_MEDIA_CREDITS) },
          ],
        );
      }}
      style={styles.controlButton}
    >
      <Text style={styles.controlText}>CC</Text>
    </Pressable>
  );
}

function DemoFrames({
  frames,
  name,
  autoPlay,
  showControls,
  highlightColor,
  onPoseChange,
}: {
  frames: ExerciseMediaEntry['frames'];
  name: string;
  autoPlay: boolean;
  showControls: boolean;
  highlightColor?: string;
  onPoseChange?: ExerciseIllustrationProps['onPoseChange'];
}) {
  const [phase, setPhase] = useState(0);
  const [playing, setPlaying] = useState(autoPlay);
  const [opacity] = useState(() => new Animated.Value(1));
  const onPoseChangeRef = useRef(onPoseChange);
  const frameCount = frames.length;

  useEffect(() => {
    onPoseChangeRef.current = onPoseChange;
  }, [onPoseChange]);

  useEffect(() => {
    setPlaying(autoPlay);
  }, [autoPlay]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setPhase((current) => (current + 1) % frameCount), 1400);
    return () => clearInterval(timer);
  }, [frameCount, playing]);

  useEffect(() => {
    if (phase === 0) onPoseChangeRef.current?.('start');
    if (phase === frameCount - 1) onPoseChangeRef.current?.('end');
    opacity.setValue(phase === 0 ? 1 : 0.72);
    const transition = Animated.timing(opacity, {
      toValue: 1,
      duration: 170,
      useNativeDriver: true,
    });
    transition.start();
    return () => transition.stop();
  }, [frameCount, opacity, phase]);

  return (
    <>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${name} · ${phaseLabel(phase, frameCount)}姿势`}
        style={styles.artworkStage}
      >
        <Animated.Image
          source={frames[phase]}
          resizeMode="contain"
          fadeDuration={0}
          style={[styles.photo, { opacity }]}
        />
      </View>
      <View style={styles.controls}>
        {showControls && (
          <>
            <View style={styles.segment}>
              {frames.map((_, index) => {
                const label = phaseLabel(index, frameCount);
                return (
                  <Pressable
                    key={index}
                    accessibilityRole="button"
                    accessibilityLabel={`显示${label}姿势`}
                    accessibilityState={{ selected: phase === index }}
                    onPress={() => {
                      setPlaying(false);
                      setPhase(index);
                    }}
                    style={[
                      styles.phaseButton,
                      phase === index && styles.selectedPhase,
                      phase === index && highlightColor && { borderColor: highlightColor },
                    ]}
                  >
                    <Text numberOfLines={1} style={[styles.controlText, phase === index && styles.selectedText]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playing ? '暂停动作演示' : '播放动作演示'}
              hitSlop={3}
              onPress={() => setPlaying((current) => !current)}
              style={styles.controlButton}
            >
              <Text style={styles.controlText}>{playing ? 'Ⅱ' : '▶'}</Text>
            </Pressable>
          </>
        )}
        <ArtworkCredit />
      </View>
    </>
  );
}

export function ExerciseIllustration({
  exercise,
  compact = false,
  size = compact ? 72 : 180,
  width = size,
  height,
  aspectRatio = 1,
  autoPlay = true,
  showControls,
  showToggle = true,
  muscleGroup = exercise?.muscle_group,
  showMuscleBadge = false,
  highlightColor,
  style,
  onPoseChange,
}: ExerciseIllustrationProps) {
  const media = getExerciseMedia(exercise);
  if (!media) return null;

  const name = exercise?.name ?? '动作';
  const dimensions = { width, height: height ?? width / aspectRatio };

  if (media.kind === 'custom') {
    return (
      <View style={[styles.container, compact && styles.compactContainer, dimensions, style]}>
        <Image
          source={{ uri: media.uri }}
          resizeMode="cover"
          style={styles.photo}
          accessibilityLabel={`${name} · 自定义实拍`}
        />
        <View style={[styles.photoLabel, compact && styles.compactPhotoLabel]} pointerEvents="none">
          <Text style={[styles.labelText, compact && styles.compactLabelText]}>自定义实拍</Text>
        </View>
      </View>
    );
  }

  const thumbnail = compact || (!autoPlay && !(showControls ?? showToggle));
  const showDemo = !thumbnail && media.frames.length > 1;
  return (
    <View style={[styles.container, thumbnail && styles.compactContainer, dimensions, style]}>
      {showDemo ? (
        <DemoFrames
          key={exercise?.id}
          frames={media.frames}
          name={name}
          autoPlay={autoPlay}
          showControls={showControls ?? showToggle}
          highlightColor={highlightColor}
          onPoseChange={onPoseChange}
        />
      ) : (
        <>
          <View style={[styles.artworkStage, thumbnail && styles.thumbnailStage]}>
            <Image source={media.frames[0]} resizeMode="contain" style={styles.photo} accessibilityLabel={`${name} · 动作示范`} />
          </View>
          {!thumbnail && <View style={styles.controls}><ArtworkCredit /></View>}
        </>
      )}
      {!thumbnail && showMuscleBadge && muscleGroup && (
        <View style={styles.muscleBadge} pointerEvents="none">
          <View style={[styles.badgeDot, { backgroundColor: highlightColor ?? MUSCLE_HIGHLIGHT_COLORS[muscleGroup] }]} />
          <Text style={styles.labelText}>{muscleGroup}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.raised,
  },
  compactContainer: { borderRadius: 11 },
  artworkStage: {
    flex: 1,
    margin: 5,
    borderRadius: 13,
    overflow: 'hidden',
    backgroundColor: '#F7F5F0',
  },
  thumbnailStage: { margin: 0, borderRadius: 0 },
  photo: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  controls: {
    paddingHorizontal: 6,
    paddingBottom: 5,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 4,
  },
  segment: {
    flexDirection: 'row',
    gap: 2,
    padding: 2,
    borderRadius: 18,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  phaseButton: {
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 40,
    minWidth: 40,
    paddingHorizontal: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  selectedPhase: {
    backgroundColor: colors.accentWash,
    borderColor: colors.accentBorder,
  },
  controlButton: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 44,
    height: 44,
    borderRadius: 999,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  controlText: { color: colors.text, fontSize: 11, fontWeight: '700' },
  selectedText: { color: colors.accent },
  photoLabel: {
    position: 'absolute',
    bottom: 7,
    right: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: colors.overlay,
  },
  compactPhotoLabel: { bottom: 3, right: 3, paddingHorizontal: 4, paddingVertical: 2 },
  labelText: { color: colors.text, fontSize: 11, fontWeight: '600' },
  compactLabelText: { fontSize: 9 },
  muscleBadge: {
    position: 'absolute',
    top: 7,
    left: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: colors.overlay,
  },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
});

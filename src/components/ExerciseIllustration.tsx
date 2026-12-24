import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ImageSourcePropType, StyleProp, ViewStyle } from 'react-native';
import { getExerciseMedia } from '../data/exerciseMediaMap';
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

const PHASES = [
  { label: '起始', pose: 'start' },
  { label: '发力', pose: 'end' },
] as const;

function DemoFrames({
  frames,
  name,
  autoPlay,
  showControls,
  highlightColor,
  onPoseChange,
}: {
  frames: [ImageSourcePropType, ImageSourcePropType];
  name: string;
  autoPlay: boolean;
  showControls: boolean;
  highlightColor?: string;
  onPoseChange?: ExerciseIllustrationProps['onPoseChange'];
}) {
  const [phase, setPhase] = useState(0);
  const [playing, setPlaying] = useState(autoPlay);
  const [opacity] = useState(() => new Animated.Value(0));
  const onPoseChangeRef = useRef(onPoseChange);

  useEffect(() => {
    onPoseChangeRef.current = onPoseChange;
  }, [onPoseChange]);

  useEffect(() => {
    setPlaying(autoPlay);
  }, [autoPlay]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setPhase((current) => 1 - current), 1400);
    return () => clearInterval(timer);
  }, [playing]);

  useEffect(() => {
    onPoseChangeRef.current?.(PHASES[phase].pose);
    const transition = Animated.timing(opacity, {
      toValue: phase,
      duration: 220,
      useNativeDriver: true,
    });
    transition.start();
    return () => transition.stop();
  }, [opacity, phase]);

  return (
    <>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${name} · ${PHASES[phase].label}姿势`}
        style={StyleSheet.absoluteFill}
      >
        <Image source={frames[0]} resizeMode="cover" fadeDuration={0} style={styles.photo} />
        <Animated.Image source={frames[1]} resizeMode="cover" fadeDuration={0} style={[styles.photo, { opacity }]} />
      </View>
      {showControls && (
        <View style={styles.controls}>
          <View style={styles.segment}>
            {PHASES.map(({ label, pose }, index) => (
              <Pressable
                key={pose}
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
                <Text style={styles.controlText}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={playing ? '暂停动作演示' : '播放动作演示'}
            hitSlop={4}
            onPress={() => setPlaying((current) => !current)}
            style={styles.playButton}
          >
            <Text style={styles.controlText}>{playing ? 'Ⅱ' : '▶'}</Text>
          </Pressable>
        </View>
      )}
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
      <View style={[styles.container, dimensions, style]}>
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

  const [start, end] = media.frames;
  const showDemo = !compact && end != null;
  return (
    <View style={[styles.container, dimensions, style]}>
      {showDemo ? (
        <DemoFrames
          key={exercise?.id}
          frames={[start, end]}
          name={name}
          autoPlay={autoPlay}
          showControls={showControls ?? showToggle}
          highlightColor={highlightColor}
          onPoseChange={onPoseChange}
        />
      ) : (
        <Image source={start} resizeMode="cover" style={styles.photo} accessibilityLabel={`${name} · 起始姿势`} />
      )}
      {!compact && showMuscleBadge && muscleGroup && (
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
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#465160',
    backgroundColor: '#131B27',
  },
  photo: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  controls: {
    position: 'absolute',
    bottom: 5,
    left: 5,
    right: 5,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  segment: {
    flexDirection: 'row',
    gap: 2,
    padding: 2,
    borderRadius: 18,
    backgroundColor: 'rgba(14, 20, 30, 0.91)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#64748B',
  },
  phaseButton: {
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 26,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  selectedPhase: {
    backgroundColor: '#40526D',
    borderColor: '#788CA9',
  },
  playButton: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 31,
    height: 31,
    borderRadius: 16,
    backgroundColor: 'rgba(14, 20, 30, 0.91)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#64748B',
  },
  controlText: { color: '#F5F7FA', fontSize: 11, fontWeight: '700' },
  photoLabel: {
    position: 'absolute',
    bottom: 7,
    right: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: 'rgba(14, 20, 30, 0.88)',
  },
  compactPhotoLabel: { bottom: 3, right: 3, paddingHorizontal: 4, paddingVertical: 2 },
  labelText: { color: '#F5F7FA', fontSize: 11, fontWeight: '600' },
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
    backgroundColor: 'rgba(14, 20, 30, 0.88)',
  },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
});

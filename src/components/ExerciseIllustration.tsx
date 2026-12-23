import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import Svg, {
  Circle,
  Ellipse,
  G,
  Line,
  Path,
  Rect,
} from 'react-native-svg';
import type {
  ExerciseDefinition,
  IllustrationPoseKey,
  MuscleGroup,
} from '../types/exercise';
import { ILLUSTRATION_POSE_KEYS } from '../types/exercise';

type Point = [number, number];

const BODY = '#0F172A';
const MUTED = '#64748B';
const BAR = '#334155';
const PLATE = '#64748B';
const FLOOR = '#CBD5E1';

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
  /** 传入动作定义即可自动读取姿势键、肌群与自定义照片 */
  exercise?: Pick<
    ExerciseDefinition,
    'illustration_key' | 'muscle_group' | 'custom_photo_uri'
  > | null;
  /** 也可直接指定姿势键（优先级高于 exercise.illustration_key） */
  poseKey?: IllustrationPoseKey;
  /** 目标发力肌群（优先级高于 exercise.muscle_group） */
  muscleGroup?: MuscleGroup;
  size?: number;
  width?: number;
  height?: number;
  /** 是否自动在起始/结束姿势间循环播放，默认 true */
  autoPlay?: boolean;
  /** 是否显示底部起始/结束与播放控制，默认 true */
  showToggle?: boolean;
  /** 是否显示左上角目标肌群角标，默认 true */
  showMuscleBadge?: boolean;
  highlightColor?: string;
  style?: StyleProp<ViewStyle>;
  onPoseChange?: (pose: 'start' | 'end') => void;
}

function pathFrom(points: Point[]): string {
  return points
    .map(([x, y], index) => `${index === 0 ? 'M' : 'L'} ${x} ${y}`)
    .join(' ');
}

function Limb({
  points,
  color = BODY,
  width = 5,
  opacity = 1,
}: {
  points: Point[];
  color?: string;
  width?: number;
  opacity?: number;
}) {
  return (
    <Path
      d={pathFrom(points)}
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      opacity={opacity}
    />
  );
}

function Head({
  x,
  y,
  r = 8.5,
  color = BODY,
}: {
  x: number;
  y: number;
  r?: number;
  color?: string;
}) {
  return (
    <Circle
      cx={x}
      cy={y}
      r={r}
      fill="#FFFFFF"
      stroke={color}
      strokeWidth={4}
    />
  );
}

function Barbell({
  x1,
  y1,
  x2,
  y2,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}) {
  return (
    <G>
      <Line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={BAR}
        strokeWidth={4}
        strokeLinecap="round"
      />
      <Circle cx={x1} cy={y1} r={10} fill={PLATE} />
      <Circle cx={x2} cy={y2} r={10} fill={PLATE} />
      <Circle cx={x1} cy={y1} r={3.5} fill="#F8FAFC" opacity={0.6} />
      <Circle cx={x2} cy={y2} r={3.5} fill="#F8FAFC" opacity={0.6} />
    </G>
  );
}

function Dumbbell({
  x,
  y,
  angle = 0,
}: {
  x: number;
  y: number;
  angle?: number;
}) {
  return (
    <G transform={`rotate(${angle} ${x} ${y})`}>
      <Line
        x1={x - 8}
        y1={y}
        x2={x + 8}
        y2={y}
        stroke={BAR}
        strokeWidth={4}
        strokeLinecap="round"
      />
      <Circle cx={x - 9} cy={y} r={4.5} fill={PLATE} />
      <Circle cx={x + 9} cy={y} r={4.5} fill={PLATE} />
    </G>
  );
}

function Bench({
  x,
  y,
  width,
}: {
  x: number;
  y: number;
  width: number;
}) {
  return (
    <G>
      <Rect
        x={x}
        y={y}
        width={width}
        height={9}
        rx={4}
        fill="#CBD5E1"
        stroke="#94A3B8"
        strokeWidth={1.5}
      />
      <Line
        x1={x + 12}
        y1={y + 9}
        x2={x + 12}
        y2={140}
        stroke="#94A3B8"
        strokeWidth={3}
        strokeLinecap="round"
      />
      <Line
        x1={x + width - 12}
        y1={y + 9}
        x2={x + width - 12}
        y2={140}
        stroke="#94A3B8"
        strokeWidth={3}
        strokeLinecap="round"
      />
    </G>
  );
}

function Arrow({ d }: { d: string }) {
  return (
    <Path
      d={d}
      stroke="#94A3B8"
      strokeWidth={2.5}
      strokeLinecap="round"
      fill="none"
      strokeDasharray="4 4"
    />
  );
}

function Floor() {
  return (
    <Line
      x1={14}
      y1={140}
      x2={186}
      y2={140}
      stroke={FLOOR}
      strokeWidth={2}
      strokeLinecap="round"
    />
  );
}

function highlightSpot(muscle: MuscleGroup | undefined): {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
} | null {
  switch (muscle) {
    case '胸':
      return { cx: 98, cy: 78, rx: 28, ry: 18 };
    case '背':
      return { cx: 104, cy: 80, rx: 26, ry: 22 };
    case '肩':
      return { cx: 100, cy: 66, rx: 26, ry: 15 };
    case '腿':
      return { cx: 104, cy: 112, rx: 32, ry: 20 };
    case '臀':
      return { cx: 106, cy: 98, rx: 26, ry: 18 };
    case '手臂':
      return { cx: 96, cy: 86, rx: 24, ry: 22 };
    case '核心':
      return { cx: 102, cy: 88, rx: 24, ry: 22 };
    case '有氧':
      return { cx: 100, cy: 80, rx: 38, ry: 36 };
    default:
      return null;
  }
}

/**
 * 24 种动作双阶段矢量场景。
 * start（end=false）与 end（end=true）使用同一坐标系，便于切换与交叉对比。
 */
function renderScene(
  key: IllustrationPoseKey,
  end: boolean,
  accent: string
): React.ReactNode {
  switch (key) {
    case 'bench_press': {
      const barY = end ? 86 : 54;
      const elbow: Point = end ? [70, 85] : [84, 78];
      const hand: Point = [88, barY];
      return (
        <G>
          <Floor />
          <Bench x={38} y={108} width={96} />
          <Head x={58} y={96} />
          <Limb points={[[72, 100], [112, 104]]} />
          <Limb points={[[112, 104], [130, 86], [134, 138]]} />
          <Limb points={[[80, 98], elbow, hand]} color={accent} width={5.5} />
          <Barbell x1={42} y1={barY} x2={158} y2={barY} />
          <Arrow d={end ? 'M 150 60 Q 160 74 150 86' : 'M 150 88 Q 160 74 150 58'} />
        </G>
      );
    }

    case 'incline_press': {
      const barY = end ? 74 : 46;
      const elbow: Point = end ? [72, 78] : [88, 66];
      return (
        <G>
          <Floor />
          <Path
            d="M 42 116 L 120 78"
            stroke="#CBD5E1"
            strokeWidth={10}
            strokeLinecap="round"
          />
          <Line x1={110} y1={92} x2={110} y2={140} stroke="#94A3B8" strokeWidth={3} />
          <Head x={74} y={70} />
          <Limb points={[[88, 86], [112, 106]]} />
          <Limb points={[[112, 106], [132, 92], [138, 138]]} />
          <Limb points={[[94, 88], elbow, [94, barY]]} color={accent} width={5.5} />
          <Barbell x1={46} y1={barY} x2={154} y2={barY} />
          <Arrow d={end ? 'M 152 54 Q 162 64 152 76' : 'M 152 78 Q 162 64 152 50'} />
        </G>
      );
    }

    case 'chest_fly': {
      const leftHand: Point = end ? [82, 60] : [48, 78];
      const rightHand: Point = end ? [94, 60] : [122, 78];
      return (
        <G>
          <Floor />
          <Bench x={38} y={108} width={98} />
          <Head x={56} y={96} />
          <Limb points={[[70, 100], [112, 104]]} />
          <Limb points={[[112, 104], [130, 86], [134, 138]]} />
          <Limb points={[[84, 98], [end ? 74 : 62, 78], leftHand]} color={accent} />
          <Limb points={[[84, 98], [end ? 102 : 110, 78], rightHand]} color={accent} />
          <Dumbbell x={leftHand[0]} y={leftHand[1]} angle={end ? 90 : 45} />
          <Dumbbell x={rightHand[0]} y={rightHand[1]} angle={end ? 90 : -45} />
          <Arrow d={end ? 'M 46 54 Q 86 24 130 54' : 'M 58 48 Q 86 30 112 48'} />
        </G>
      );
    }

    case 'push_up': {
      const shoulderY = end ? 112 : 96;
      const hipY = end ? 124 : 116;
      const elbow: Point = end ? [74, 120] : [100, 118];
      return (
        <G>
          <Floor />
          <Head x={80} y={end ? 102 : 86} />
          <Limb points={[[92, shoulderY], [128, hipY], [158, end ? 136 : 134]]} />
          <Limb points={[[92, shoulderY], elbow, [102, 138]]} color={accent} width={5.5} />
          <Limb points={[[92, shoulderY], [end ? 78 : 86, 78], [102, 138]]} opacity={0.25} />
          <Arrow d={end ? 'M 70 100 L 70 118' : 'M 70 118 L 70 100'} />
        </G>
      );
    }

    case 'dip': {
      const shoulderY = end ? 92 : 68;
      const hipY = end ? 118 : 94;
      const elbowL: Point = end ? [78, 78] : [86, 76];
      const elbowR: Point = end ? [122, 78] : [114, 76];
      return (
        <G>
          <Floor />
          <Line x1={46} y1={86} x2={154} y2={86} stroke={BAR} strokeWidth={5} strokeLinecap="round" />
          <Line x1={56} y1={86} x2={56} y2={140} stroke="#94A3B8" strokeWidth={4} />
          <Line x1={144} y1={86} x2={144} y2={140} stroke="#94A3B8" strokeWidth={4} />
          <Head x={100} y={shoulderY - 16} />
          <Limb points={[[100, shoulderY], [100, hipY]]} />
          <Limb points={[[100, hipY], [92, hipY + 14], [92, Math.min(hipY + 32, 136)]]} />
          <Limb points={[[100, hipY], [108, hipY + 14], [108, Math.min(hipY + 32, 136)]]} />
          <Limb points={[[100, shoulderY], elbowL, [74, 86]]} color={accent} />
          <Limb points={[[100, shoulderY], elbowR, [126, 86]]} color={accent} />
          <Arrow d={end ? 'M 170 78 L 170 98' : 'M 170 98 L 170 78'} />
        </G>
      );
    }

    case 'pull_up': {
      const shoulderY = end ? 46 : 66;
      const hipY = end ? 76 : 96;
      const elbowL: Point = end ? [76, 52] : [88, 50];
      const elbowR: Point = end ? [124, 52] : [112, 50];
      return (
        <G>
          <Line x1={50} y1={34} x2={150} y2={34} stroke={BAR} strokeWidth={5} strokeLinecap="round" />
          <Line x1={58} y1={34} x2={58} y2={22} stroke="#94A3B8" strokeWidth={3} />
          <Line x1={142} y1={34} x2={142} y2={22} stroke="#94A3B8" strokeWidth={3} />
          <Head x={100} y={shoulderY - 14} />
          <Limb points={[[100, shoulderY], [100, hipY]]} />
          <Limb points={[[100, hipY], [94, hipY + 18], [94, hipY + 36]]} />
          <Limb points={[[100, hipY], [106, hipY + 18], [106, hipY + 36]]} />
          <Limb points={[[100, shoulderY], elbowL, [82, 34]]} color={accent} />
          <Limb points={[[100, shoulderY], elbowR, [118, 34]]} color={accent} />
          <Arrow d={end ? 'M 168 54 L 168 36' : 'M 168 36 L 168 54'} />
        </G>
      );
    }

    case 'lat_pulldown': {
      const barY = end ? 84 : 48;
      const elbowL: Point = end ? [74, 94] : [82, 66];
      const elbowR: Point = end ? [126, 94] : [118, 66];
      return (
        <G>
          <Floor />
          <Line x1={160} y1={20} x2={160} y2={140} stroke="#94A3B8" strokeWidth={4} />
          <Line x1={160} y1={24} x2={104} y2={24} stroke="#94A3B8" strokeWidth={4} />
          <Circle cx={104} cy={26} r={5} fill="#FFFFFF" stroke={MUTED} strokeWidth={2.5} />
          <Line x1={104} y1={30} x2={100} y2={barY} stroke={MUTED} strokeWidth={2} />
          <Rect x={148} y={70} width={22} height={6} rx={2} fill="#CBD5E1" />
          <Rect x={148} y={82} width={22} height={6} rx={2} fill="#CBD5E1" />
          <Rect x={74} y={118} width={36} height={7} rx={3} fill="#CBD5E1" />
          <Line x1={92} y1={125} x2={92} y2={140} stroke="#94A3B8" strokeWidth={3} />
          <Head x={100} y={72} />
          <Limb points={[[100, 86], [100, 116]]} />
          <Limb points={[[100, 116], [124, 112], [128, 138]]} />
          <Limb points={[[100, 86], elbowL, [80, barY]]} color={accent} />
          <Limb points={[[100, 86], elbowR, [120, barY]]} color={accent} />
          <Barbell x1={64} y1={barY} x2={136} y2={barY} />
          <Arrow d={end ? 'M 168 54 L 168 72' : 'M 168 72 L 168 54'} />
        </G>
      );
    }

    case 'row': {
      const barY = end ? 92 : 122;
      const elbow: Point = end ? [106, 88] : [88, 104];
      return (
        <G>
          <Floor />
          <Head x={68} y={76} />
          <Limb points={[[82, 84], [112, 102]]} />
          <Limb points={[[112, 102], [128, 118], [132, 138]]} />
          <Limb points={[[112, 102], [120, 120], [122, 138]]} opacity={0.3} />
          <Limb points={[[84, 86], elbow, [86, barY]]} color={accent} width={5.5} />
          <Limb points={[[84, 86], [96, end ? 84 : 100], [86, barY]]} opacity={0.25} />
          <Barbell x1={54} y1={barY} x2={116} y2={barY} />
          <Arrow d={end ? 'M 54 106 Q 46 98 54 88' : 'M 54 116 Q 46 108 54 98'} />
        </G>
      );
    }

    case 'deadlift': {
      if (!end) {
        return (
          <G>
            <Floor />
            <Head x={70} y={60} />
            <Limb points={[[84, 70], [114, 94]]} />
            <Limb points={[[114, 94], [102, 116], [108, 138]]} />
            <Limb points={[[114, 94], [122, 116], [126, 138]]} opacity={0.3} />
            <Limb points={[[84, 72], [82, 100], [86, 128]]} color={accent} />
            <Limb points={[[84, 72], [96, 100], [98, 128]]} color={accent} opacity={0.55} />
            <Barbell x1={58} y1={130} x2={138} y2={130} />
            <Arrow d="M 166 120 L 166 82" />
          </G>
        );
      }
      return (
        <G>
          <Floor />
          <Head x={102} y={44} />
          <Limb points={[[102, 58], [102, 90]]} />
          <Limb points={[[102, 90], [102, 114], [106, 138]]} />
          <Limb points={[[102, 90], [96, 114], [92, 138]]} opacity={0.3} />
          <Limb points={[[102, 62], [104, 84], [106, 108]]} color={accent} />
          <Barbell x1={56} y1={108} x2={144} y2={108} />
        </G>
      );
    }

    case 'face_pull': {
      const hand: Point = end ? [102, 64] : [128, 68];
      const elbow: Point = end ? [116, 54] : [112, 70];
      return (
        <G>
          <Floor />
          <Line x1={160} y1={22} x2={160} y2={140} stroke="#94A3B8" strokeWidth={4} />
          <Circle cx={160} cy={68} r={6} fill="#FFFFFF" stroke={MUTED} strokeWidth={2.5} />
          <Line x1={160} y1={68} x2={hand[0]} y2={hand[1]} stroke={MUTED} strokeWidth={2} />
          <Head x={90} y={52} />
          <Limb points={[[94, 66], [94, 102]]} />
          <Limb points={[[94, 102], [96, 120], [98, 138]]} />
          <Limb points={[[94, 102], [88, 120], [86, 138]]} opacity={0.3} />
          <Limb points={[[94, 68], elbow, hand]} color={accent} width={5.5} />
          <Line x1={hand[0] - 4} y1={hand[1]} x2={hand[0] + 4} y2={hand[1]} stroke={BAR} strokeWidth={3} strokeLinecap="round" />
          <Arrow d={end ? 'M 130 52 L 112 58' : 'M 112 58 L 130 52'} />
        </G>
      );
    }

    case 'overhead_press': {
      const barY = end ? 30 : 64;
      const elbowL: Point = end ? [82, 52] : [76, 86];
      const elbowR: Point = end ? [118, 52] : [124, 86];
      return (
        <G>
          <Floor />
          <Head x={100} y={52} />
          <Limb points={[[100, 68], [100, 102]]} />
          <Limb points={[[100, 102], [92, 120], [90, 138]]} />
          <Limb points={[[100, 102], [108, 120], [110, 138]]} />
          <Limb points={[[88, 70], elbowL, [80, barY]]} color={accent} width={5.5} />
          <Limb points={[[112, 70], elbowR, [120, barY]]} color={accent} width={5.5} />
          <Barbell x1={58} y1={barY} x2={142} y2={barY} />
          <Arrow d={end ? 'M 168 60 L 168 38' : 'M 168 38 L 168 60'} />
        </G>
      );
    }

    case 'lateral_raise': {
      const handL: Point = end ? [46, 70] : [74, 106];
      const handR: Point = end ? [154, 70] : [126, 106];
      const elbowL: Point = end ? [68, 68] : [78, 86];
      const elbowR: Point = end ? [132, 68] : [122, 86];
      return (
        <G>
          <Floor />
          <Head x={100} y={42} />
          <Limb points={[[100, 58], [100, 98]]} />
          <Limb points={[[100, 98], [88, 118], [86, 138]]} />
          <Limb points={[[100, 98], [112, 118], [114, 138]]} />
          <Limb points={[[88, 64], elbowL, handL]} color={accent} width={5.5} />
          <Limb points={[[112, 64], elbowR, handR]} color={accent} width={5.5} />
          <Dumbbell x={handL[0]} y={handL[1]} angle={end ? 0 : 90} />
          <Dumbbell x={handR[0]} y={handR[1]} angle={end ? 0 : 90} />
          <Arrow d={end ? 'M 52 104 Q 38 86 44 70' : 'M 44 74 Q 38 88 50 102'} />
          <Arrow d="M 148 104 Q 162 86 156 70" />
        </G>
      );
    }

    case 'squat': {
      const shoulderY = end ? 84 : 62;
      const hipY = end ? 112 : 94;
      const barY = end ? 80 : 58;
      const headY = end ? 68 : 46;
      const headX = end ? 90 : 100;
      return (
        <G>
          <Floor />
          <Head x={headX} y={headY} />
          <Limb points={[[headX + 6, shoulderY], [end ? 118 : 102, hipY]]} />
          <Limb points={[[end ? 118 : 102, hipY], [end ? 100 : 104, 118], [106, 138]]} />
          <Limb points={[[headX + 6, shoulderY], [end ? 84 : 84, hipY + 8], [end ? 92 : 88, hipY + 20]]} color={accent} opacity={0.6} />
          <Limb points={[[end ? 118 : 102, hipY], [end ? 122 : 112, 120], [126, 138]]} opacity={0.3} />
          <Barbell x1={end ? 50 : 58} y1={barY} x2={end ? 132 : 142} y2={barY} />
          <Arrow d={end ? 'M 174 84 L 174 112' : 'M 174 112 L 174 84'} />
        </G>
      );
    }

    case 'lunge': {
      const hipY = end ? 104 : 94;
      const shoulderY = end ? 74 : 64;
      const headY = end ? 58 : 48;
      return (
        <G>
          <Floor />
          <Head x={end ? 98 : 100} y={headY} />
          <Limb points={[[end ? 98 : 100, shoulderY], [end ? 96 : 100, hipY]]} />
          {end ? (
            <>
              <Limb points={[[96, hipY], [124, 106], [126, 138]]} color={accent} />
              <Limb points={[[96, hipY], [78, 126], [66, 134]]} color={accent} />
              <Limb points={[[98, shoulderY], [86, 86], [88, 102]]} />
              <Limb points={[[98, shoulderY], [110, 86], [112, 100]]} />
              <Dumbbell x={88} y={104} angle={90} />
              <Dumbbell x={112} y={102} angle={90} />
            </>
          ) : (
            <>
              <Limb points={[[100, hipY], [106, 114], [110, 138]]} color={accent} />
              <Limb points={[[100, hipY], [96, 114], [92, 138]]} color={accent} />
              <Limb points={[[100, shoulderY], [84, 78], [82, 96]]} />
              <Limb points={[[100, shoulderY], [116, 78], [118, 96]]} />
              <Dumbbell x={82} y={98} angle={90} />
              <Dumbbell x={118} y={98} angle={90} />
            </>
          )}
          <Arrow d={end ? 'M 170 92 L 170 110' : 'M 170 110 L 170 92'} />
        </G>
      );
    }

    case 'leg_press': {
      const knee: Point = end ? [112, 88] : [96, 62];
      const foot: Point = [146, 84];
      return (
        <G>
          <Floor />
          <Line x1={34} y1={128} x2={54} y2={140} stroke="#94A3B8" strokeWidth={4} />
          <Path
            d="M 36 118 L 70 118 L 56 92"
            stroke="#CBD5E1"
            strokeWidth={9}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <Path
            d="M 140 52 L 162 112"
            stroke={BAR}
            strokeWidth={7}
            strokeLinecap="round"
          />
          <Circle cx={152} cy={64} r={12} fill={PLATE} />
          <Circle cx={152} cy={64} r={4} fill="#F8FAFC" opacity={0.6} />
          <Head x={48} y={74} />
          <Limb points={[[58, 86], [74, 110]]} />
          <Limb points={[[74, 110], knee, foot]} color={accent} width={5.5} />
          <Limb points={[[74, 110], end ? [106, 98] : [94, 78], foot]} opacity={0.28} />
          <Arrow d={end ? 'M 62 56 L 86 66' : 'M 86 66 L 62 56'} />
        </G>
      );
    }

    case 'leg_curl': {
      const foot: Point = end ? [148, 76] : [154, 98];
      return (
        <G>
          <Floor />
          <Bench x={36} y={104} width={102} />
          <Head x={52} y={92} />
          <Limb points={[[66, 97], [112, 100]]} />
          <Limb points={[[112, 100], [132, 96], foot]} color={accent} width={5.5} />
          <Circle cx={foot[0]} cy={foot[1]} r={7} fill="#CBD5E1" stroke={MUTED} strokeWidth={2.5} />
          <Arrow d={end ? 'M 166 92 L 154 76' : 'M 154 76 L 166 92'} />
        </G>
      );
    }

    case 'leg_extension': {
      const foot: Point = end ? [136, 94] : [136, 128];
      return (
        <G>
          <Floor />
          <Rect x={62} y={102} width={38} height={8} rx={3} fill="#CBD5E1" stroke="#94A3B8" strokeWidth={1.5} />
          <Line x1={68} y1={110} x2={68} y2={140} stroke="#94A3B8" strokeWidth={3} />
          <Line x1={62} y1={70} x2={62} y2={102} stroke="#94A3B8" strokeWidth={6} strokeLinecap="round" />
          <Head x={76} y={58} />
          <Limb points={[[78, 72], [84, 102]]} />
          <Limb points={[[84, 102], [108, 106], foot]} color={accent} width={5.5} />
          <Circle cx={foot[0]} cy={foot[1]} r={7} fill="#CBD5E1" stroke={MUTED} strokeWidth={2.5} />
          <Line x1={112} y1={112} x2={132} y2={112} stroke="#94A3B8" strokeWidth={3} strokeLinecap="round" />
          <Arrow d={end ? 'M 162 116 L 162 96' : 'M 162 96 L 162 116'} />
        </G>
      );
    }

    case 'calf_raise': {
      const offset = end ? -8 : 0;
      return (
        <G>
          <Floor />
          <Rect x={76} y={128} width={48} height={12} rx={2} fill="#CBD5E1" stroke="#94A3B8" strokeWidth={1.5} />
          <Head x={100} y={42 + offset} />
          <Limb points={[[100, 58 + offset], [100, 92 + offset]]} />
          <Limb points={[[100, 92 + offset], [100, 112 + offset], end ? [98, 118] : [98, 128]]} color={accent} width={5.5} />
          <Limb points={[[end ? 98 : 98, end ? 118 : 128], [114, end ? 132 : 130]]} color={accent} />
          <Arrow d={end ? 'M 152 128 L 152 112' : 'M 152 112 L 152 128'} />
        </G>
      );
    }

    case 'hip_thrust': {
      const hipY = end ? 88 : 116;
      const barY = end ? 84 : 112;
      return (
        <G>
          <Floor />
          <Rect x={34} y={102} width={42} height={9} rx={4} fill="#CBD5E1" stroke="#94A3B8" strokeWidth={1.5} />
          <Line x1={44} y1={111} x2={44} y2={140} stroke="#94A3B8" strokeWidth={3} />
          <Line x1={66} y1={111} x2={66} y2={140} stroke="#94A3B8" strokeWidth={3} />
          <Head x={52} y={94} />
          <Limb points={[[66, 98], [104, hipY]]} color={accent} width={5.5} />
          <Limb points={[[104, hipY], [130, end ? 100 : 104], [140, 138]]} color={accent} />
          <Limb points={[[104, hipY], [112, end ? 106 : 110], [116, 132]]} opacity={0.28} />
          <Barbell x1={70} y1={barY} x2={142} y2={barY} />
          <Arrow d={end ? 'M 160 112 L 160 88' : 'M 160 88 L 160 112'} />
        </G>
      );
    }

    case 'bicep_curl': {
      const hand: Point = end ? [128, 68] : [126, 112];
      return (
        <G>
          <Floor />
          <Head x={96} y={44} />
          <Limb points={[[96, 60], [96, 98]]} />
          <Limb points={[[96, 98], [86, 118], [84, 138]]} />
          <Limb points={[[96, 98], [106, 118], [108, 138]]} />
          <Limb points={[[84, 84], [76, 98], [74, 116]]} opacity={0.35} />
          <Limb points={[[110, 64], [122, 88], hand]} color={accent} width={5.5} />
          <Dumbbell x={hand[0]} y={hand[1]} angle={end ? 0 : 90} />
          <Arrow d={end ? 'M 154 106 Q 166 88 154 70' : 'M 154 74 Q 166 90 154 108'} />
        </G>
      );
    }

    case 'tricep_extension': {
      const hand: Point = end ? [108, 24] : [84, 52];
      const elbow: Point = end ? [106, 48] : [108, 48];
      return (
        <G>
          <Floor />
          <Head x={94} y={56} />
          <Limb points={[[96, 72], [96, 102]]} />
          <Limb points={[[96, 102], [88, 120], [86, 138]]} />
          <Limb points={[[96, 102], [104, 120], [106, 138]]} />
          <Limb points={[[100, 72], elbow, hand]} color={accent} width={5.5} />
          <Dumbbell x={hand[0]} y={hand[1]} angle={end ? 0 : 90} />
          <Arrow d={end ? 'M 134 58 Q 140 40 130 28' : 'M 130 28 Q 142 42 134 58'} />
        </G>
      );
    }

    case 'core_raise': {
      const knee: Point = end ? [114, 82] : [100, 118];
      const foot: Point = end ? [108, 104] : [100, 136];
      return (
        <G>
          <Line x1={50} y1={32} x2={150} y2={32} stroke={BAR} strokeWidth={5} strokeLinecap="round" />
          <Line x1={58} y1={32} x2={58} y2={20} stroke="#94A3B8" strokeWidth={3} />
          <Line x1={142} y1={32} x2={142} y2={20} stroke="#94A3B8" strokeWidth={3} />
          <Head x={100} y={44} />
          <Limb points={[[100, 58], [end ? 96 : 100, 92]]} />
          <Limb points={[[end ? 96 : 100, 92], knee, foot]} color={accent} width={5.5} />
          <Limb points={[[100, 58], [88, 46], [82, 32]]} />
          <Limb points={[[100, 58], [112, 46], [118, 32]]} />
          <Arrow d={end ? 'M 156 112 Q 166 96 156 82' : 'M 156 84 Q 166 98 156 112'} />
        </G>
      );
    }

    case 'plank': {
      const hipY = end ? 114 : 122;
      const shoulderY = end ? 102 : 106;
      return (
        <G>
          <Floor />
          <Head x={70} y={shoulderY - 8} />
          <Limb points={[[84, shoulderY], [126, hipY], [158, 134]]} color={accent} width={5.5} />
          <Limb points={[[88, shoulderY + 6], [86, 126], [104, 136]]} />
          <Arrow d={end ? 'M 140 122 L 140 108' : 'M 140 108 L 140 122'} />
        </G>
      );
    }

    case 'cardio': {
      const frontKnee: Point = end ? [118, 112] : [122, 108];
      const frontFoot: Point = end ? [122, 132] : [128, 132];
      const backKnee: Point = end ? [86, 104] : [88, 110];
      const backFoot: Point = end ? [76, 118] : [78, 122];
      return (
        <G>
          <Floor />
          <Rect x={50} y={132} width={104} height={6} rx={3} fill="#94A3B8" />
          <Line x1={148} y1={86} x2={148} y2={132} stroke="#94A3B8" strokeWidth={4} />
          <Line x1={148} y1={86} x2={132} y2={78} stroke="#94A3B8" strokeWidth={4} />
          <Rect x={124} y={70} width={26} height={16} rx={4} fill="#CBD5E1" stroke="#94A3B8" strokeWidth={2} />
          <Head x={92} y={42} />
          <Limb points={[[96, 58], [102, 90]]} color={accent} width={5.5} />
          <Limb points={[[102, 90], frontKnee, frontFoot]} color={accent} />
          <Limb points={[[102, 90], backKnee, backFoot]} color={accent} />
          <Limb points={[[96, 60], [82, 72], [74, 84]]} />
          <Limb points={[[96, 60], [114, 62], [126, 52]]} />
          <Arrow d="M 38 96 L 46 96" />
          <Arrow d="M 34 112 L 44 112" />
        </G>
      );
    }

    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

export function ExerciseIllustration({
  exercise,
  poseKey,
  muscleGroup,
  size = 180,
  width,
  height,
  autoPlay = true,
  showToggle = true,
  showMuscleBadge = true,
  highlightColor,
  style,
  onPoseChange,
}: ExerciseIllustrationProps) {
  const [phase, setPhase] = useState<0 | 1>(0);
  const [playing, setPlaying] = useState(autoPlay);
  const onPoseChangeRef = useRef(onPoseChange);

  useEffect(() => {
    onPoseChangeRef.current = onPoseChange;
  }, [onPoseChange]);

  useEffect(() => {
    onPoseChangeRef.current?.(phase === 0 ? 'start' : 'end');
  }, [phase]);

  useEffect(() => {
    setPlaying(autoPlay);
  }, [autoPlay]);

  const resolvedPose: IllustrationPoseKey =
    poseKey ?? exercise?.illustration_key ?? 'bench_press';
  const resolvedMuscle: MuscleGroup | undefined =
    muscleGroup ?? exercise?.muscle_group;
  const photoUri = exercise?.custom_photo_uri ?? undefined;
  const accent = useMemo(
    () =>
      highlightColor ??
      (resolvedMuscle ? MUSCLE_HIGHLIGHT_COLORS[resolvedMuscle] : '#EF4444'),
    [highlightColor, resolvedMuscle]
  );

  useEffect(() => {
    if (!playing || photoUri || !autoPlay) {
      return;
    }
    const timer = setInterval(() => {
      setPhase((prev) => (prev === 0 ? 1 : 0));
    }, 1050);
    return () => clearInterval(timer);
  }, [playing, photoUri, autoPlay]);

  const w = width ?? size;
  const h = height ?? size;
  const end = phase === 1;
  const spot = highlightSpot(resolvedMuscle);

  const handleTap = () => {
    setPlaying(false);
    setPhase((prev) => (prev === 0 ? 1 : 0));
  };

  const handleSelectPhase = (next: 0 | 1) => {
    setPlaying(false);
    setPhase(next);
  };

  if (photoUri) {
    return (
      <View
        style={[styles.container, { width: w, height: h }, style]}
      >
        <Image
          source={{ uri: photoUri }}
          style={{ width: w, height: h }}
          resizeMode="cover"
        />
        {showMuscleBadge && resolvedMuscle ? (
          <View style={styles.badgeRow}>
            <View
              style={[styles.badgeDot, { backgroundColor: accent }]}
            />
            <Text style={styles.badgeText}>{resolvedMuscle} · 照片</Text>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[styles.container, { width: w, height: h }, style]}>
      <Pressable
        onPress={handleTap}
        accessibilityRole="button"
        accessibilityLabel={`${resolvedMuscle ?? '动作'}${end ? '结束' : '起始'}姿势示意，点击切换`}
        style={{ width: w, height: h }}
      >
        <Svg
          width={w}
          height={h}
          viewBox="0 0 200 160"
          preserveAspectRatio="xMidYMid meet"
        >
          <Rect x={0} y={0} width={200} height={160} fill="#F8FAFC" />
          {spot ? (
            <>
              <Ellipse
                cx={spot.cx}
                cy={spot.cy}
                rx={spot.rx}
                ry={spot.ry}
                fill={accent}
                opacity={0.2}
              />
              <Ellipse
                cx={spot.cx}
                cy={spot.cy}
                rx={spot.rx}
                ry={spot.ry}
                fill="none"
                stroke={accent}
                strokeWidth={1.5}
                strokeDasharray="3 3"
                opacity={0.55}
              />
            </>
          ) : null}
          {renderScene(resolvedPose, end, accent)}
        </Svg>
      </Pressable>

      {showMuscleBadge && resolvedMuscle ? (
        <View style={styles.badgeRow} pointerEvents="none">
          <View style={[styles.badgeDot, { backgroundColor: accent }]} />
          <Text style={styles.badgeText}>{resolvedMuscle}</Text>
        </View>
      ) : null}

      {showToggle ? (
        <View style={styles.bottomBar}>
          <View style={styles.phaseSwitch}>
            <Pressable
              onPress={() => handleSelectPhase(0)}
              style={[
                styles.phasePill,
                phase === 0 && { borderColor: accent, backgroundColor: '#FFFFFF' },
              ]}
              accessibilityRole="button"
              accessibilityLabel="显示起始姿势"
            >
              <Text
                style={[
                  styles.phaseText,
                  phase === 0 && { color: accent, fontWeight: '700' },
                ]}
              >
                起始
              </Text>
            </Pressable>
            <Pressable
              onPress={() => handleSelectPhase(1)}
              style={[
                styles.phasePill,
                phase === 1 && { borderColor: accent, backgroundColor: '#FFFFFF' },
              ]}
              accessibilityRole="button"
              accessibilityLabel="显示结束姿势"
            >
              <Text
                style={[
                  styles.phaseText,
                  phase === 1 && { color: accent, fontWeight: '700' },
                ]}
              >
                结束
              </Text>
            </Pressable>
          </View>
          <Pressable
            onPress={() => setPlaying((prev) => !prev)}
            style={styles.playButton}
            accessibilityRole="button"
            accessibilityLabel={playing ? '暂停动作演示' : '播放动作演示'}
          >
            <Text style={styles.playButtonText}>{playing ? 'Ⅱ' : '▶'}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export { ILLUSTRATION_POSE_KEYS };

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeRow: {
    position: 'absolute',
    left: 7,
    top: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#334155',
  },
  bottomBar: {
    position: 'absolute',
    left: 6,
    right: 6,
    bottom: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  phaseSwitch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  phasePill: {
    backgroundColor: 'rgba(255,255,255,0.88)',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  phaseText: {
    fontSize: 10,
    color: '#64748B',
  },
  playButton: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  playButtonText: {
    fontSize: 10,
    color: '#334155',
    fontWeight: '700',
  },
});

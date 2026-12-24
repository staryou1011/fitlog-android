import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { StyleSheet, View } from 'react-native';
import { colors } from '../theme/theme';
import { barLayout, lineGeometry, nonNegativeTotal, safeChartSize, sanitizeValues, trackPercentages } from '../services/chartGeometry';
import type { ChartValue } from '../services/chartGeometry';
export { barLayout, lineGeometry, nonNegativeTotal, safeChartSize, sanitizeValues, trackPercentages } from '../services/chartGeometry';
export type { ChartValue } from '../services/chartGeometry';

function pointTextAnchor(x: number, width: number): 'start' | 'middle' | 'end' {
  const edge = Math.min(width / 2, Math.max(18, width * 0.08));
  return x <= edge ? 'start' : x >= width - edge ? 'end' : 'middle';
}

export function SparkLine({ values, color = colors.accent, width = 320, height = 112, label }: {
  values: ChartValue[]; color?: string; width?: number; height?: number; label: string;
}) {
  const geometry = lineGeometry(values, width, height);
  const validCount = geometry.points.filter(Boolean).length;
  return <View accessible accessibilityLabel={label} style={styles.chart}>
    <Svg width="100%" height={geometry.height} viewBox={`0 0 ${geometry.width} ${geometry.height}`}>
      <Line x1={geometry.pad} x2={geometry.width - geometry.pad} y1={geometry.height - geometry.pad} y2={geometry.height - geometry.pad} stroke={colors.border} />
      <Line x1={geometry.pad} x2={geometry.pad} y1={geometry.pad} y2={geometry.height - geometry.pad} stroke={colors.border} />
      {geometry.path && <Path d={geometry.path} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />}
      {geometry.points.map((point, index) => point && <G key={index}>
        <Circle cx={point.x} cy={point.y} r={validCount === 1 || geometry.isolated.includes(index) ? 5 : 3.5} fill={color} />
        {(validCount === 1 || geometry.isolated.includes(index)) && <SvgText x={point.x} y={Math.max(12, point.y - 9)} fill={color} fontSize="10" textAnchor={pointTextAnchor(point.x, geometry.width)}>{point.value.toFixed(1)}</SvgText>}
      </G>)}
    </Svg>
  </View>;
}

export function DualTrack({ first, second, firstColor = colors.accent, secondColor = colors.info, label }: {
  first: number | null; second: number | null; firstColor?: string; secondColor?: string; label: string;
}) {
  const [firstPercent, secondPercent] = trackPercentages(first, second);
  return <View accessible accessibilityLabel={label} style={styles.dualTrack}>
    <View style={styles.trackRow}><View style={[styles.trackFill, { width: `${firstPercent}%`, backgroundColor: firstColor }]} /></View>
    <View style={styles.trackRow}><View style={[styles.trackFill, { width: `${secondPercent}%`, backgroundColor: secondColor }]} /></View>
  </View>;
}

export function StackedBar({ segments, colorsBySegment, label }: {
  segments: Array<number | null>; colorsBySegment: string[]; label: string;
}) {
  const clean = sanitizeValues(segments, true);
  const total = clean.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  return <View accessible accessibilityLabel={label} style={styles.stacked}>
    {clean.map((value, index) => value !== null && value > 0 && total > 0 && <View key={index}
      style={[styles.stackSegment, { flex: value, backgroundColor: colorsBySegment[index] ?? colors.subtle }]} />)}
  </View>;
}

export function Donut({ values, colorsBySegment, size = 150, label }: {
  values: number[]; colorsBySegment: string[]; size?: number; label: string;
}) {
  const safeSize = safeChartSize(size, 150);
  const clean = sanitizeValues(values, true);
  const total = clean.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const radius = Math.max(1, safeSize / 2 - 12);
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return <View accessible accessibilityLabel={label} style={styles.donut}>
    <Svg width={safeSize} height={safeSize} viewBox={`0 0 ${safeSize} ${safeSize}`}>
      <Circle cx={safeSize / 2} cy={safeSize / 2} r={radius} fill="none" stroke={colors.highlight} strokeWidth={Math.min(18, radius * 2)} />
      {total > 0 && clean.map((value, index) => {
        if (value === null || value <= 0) return null;
        const length = circumference * value / total;
        const dashOffset = -offset;
        offset += length;
        return <Circle key={index} cx={safeSize / 2} cy={safeSize / 2} r={radius} fill="none"
          stroke={colorsBySegment[index] ?? colors.subtle} strokeWidth={Math.min(18, radius * 2)} strokeDasharray={`${length} ${Math.max(0, circumference - length)}`}
          strokeDashoffset={dashOffset} strokeLinecap="butt" rotation="-90" origin={`${safeSize / 2}, ${safeSize / 2}`} />;
      })}
    </Svg>
  </View>;
}

export function BarChart({ values, colorsByBar, width = 320, height = 128, label }: {
  values: ChartValue[]; colorsByBar?: string[]; width?: number; height?: number; label: string;
}) {
  const clean = sanitizeValues(values, true);
  const geometry = lineGeometry([], width, height);
  const layout = barLayout(clean.length, geometry.width);
  const max = Math.max(1, ...clean.map((value) => value ?? 0));
  return <View accessible accessibilityLabel={label} style={styles.chart}>
    <Svg width="100%" height={geometry.height} viewBox={`0 0 ${geometry.width} ${geometry.height}`}>
      <Line x1={5} x2={geometry.width - 5} y1={geometry.height - 8} y2={geometry.height - 8} stroke={colors.border} />
      {clean.map((value, index) => value !== null && <Rect key={index} x={layout.gap + index * (layout.barWidth + layout.gap)}
        y={geometry.height - 8 - (geometry.height - 20) * value / max} width={layout.barWidth} height={(geometry.height - 20) * value / max}
        rx={4} fill={colorsByBar?.[index] ?? colors.accent} />)}
    </Svg>
  </View>;
}

export function StackedBars({ rows, colorsBySegment, width = 320, height = 128, label }: {
  rows: Array<Array<number | null>>; colorsBySegment: string[]; width?: number; height?: number; label: string;
}) {
  const cleanRows = rows.map((row) => sanitizeValues(row, true));
  const totals = cleanRows.map((row) => row.reduce<number>((sum, value) => sum + (value ?? 0), 0));
  const max = Math.max(1, ...totals);
  const geometry = lineGeometry([], width, height);
  const layout = barLayout(cleanRows.length, geometry.width);
  return <View accessible accessibilityLabel={label} style={styles.chart}>
    <Svg width="100%" height={geometry.height} viewBox={`0 0 ${geometry.width} ${geometry.height}`}>
      <Line x1={5} x2={geometry.width - 5} y1={geometry.height - 8} y2={geometry.height - 8} stroke={colors.border} />
      {cleanRows.map((row, rowIndex) => {
        let top = geometry.height - 8;
        return <G key={rowIndex}>{row.map((value, index) => {
          if (value === null || value <= 0) return null;
          const segmentHeight = (geometry.height - 20) * value / max;
          top -= segmentHeight;
          return <Rect key={index} x={layout.gap + rowIndex * (layout.barWidth + layout.gap)} y={top} width={layout.barWidth} height={segmentHeight}
            rx={index === row.length - 1 ? 4 : 0} fill={colorsBySegment[index] ?? colors.subtle} />;
        })}</G>;
      })}
    </Svg>
  </View>;
}

const styles = StyleSheet.create({
  chart: { width: '100%', paddingVertical: 4 },
  dualTrack: { gap: 8 },
  trackRow: { height: 12, borderRadius: 999, overflow: 'hidden', backgroundColor: colors.highlight },
  trackFill: { height: '100%', borderRadius: 999 },
  stacked: { height: 14, width: '100%', flexDirection: 'row', overflow: 'hidden', borderRadius: 999, backgroundColor: colors.highlight },
  stackSegment: { height: '100%' },
  donut: { alignItems: 'center', justifyContent: 'center' },
});

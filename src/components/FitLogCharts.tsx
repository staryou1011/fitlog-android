import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { colors } from '../theme/theme';
import { barLayout, chartTickValues, lineGeometry, nonNegativeTotal, safeChartSize, sanitizeValues, trackPercentages } from '../services/chartGeometry';
import type { ChartValue } from '../services/chartGeometry';

export { barLayout, chartTickValues, lineGeometry, nonNegativeTotal, safeChartSize, sanitizeValues, trackPercentages } from '../services/chartGeometry';
export type { ChartValue } from '../services/chartGeometry';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

export interface ChartDatum { date?: string; value: ChartValue; }

function pointTextAnchor(x: number, width: number): 'start' | 'middle' | 'end' {
  const edge = Math.min(width / 2, Math.max(18, width * 0.08));
  return x <= edge ? 'start' : x >= width - edge ? 'end' : 'middle';
}
function finiteValues(values: ChartValue[]) { return values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value)); }
const tickValues = chartTickValues;
function formatValue(value: number, unit?: string) {
  const digits = Math.abs(value) >= 100 ? 0 : 1;
  return `${value.toFixed(digits)}${unit ? ` ${unit}` : ''}`;
}
function formatDate(value?: string, index?: number) { return value ? value.slice(5, 10) : index == null ? '' : String(index + 1); }
function useChartProgress(key: string) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    progress.stopAnimation();
    progress.setValue(0);
    const animation = Animated.timing(progress, { toValue: 1, duration: 280, useNativeDriver: false });
    animation.start();
    return () => { progress.stopAnimation(); };
  }, [key, progress]);
  return progress;
}
function sampleDateIndexes(length: number) {
  if (length <= 1) return length ? [0] : [];
  const stride = Math.max(1, Math.ceil(length / 5));
  const indexes = Array.from({ length }, (_, index) => index).filter((index) => index % stride === 0);
  if (indexes.at(-1) !== length - 1) indexes.push(length - 1);
  return indexes;
}
function dateX(index: number, length: number, width: number, padX: number) {
  return length <= 1 ? width / 2 : padX + index * ((width - padX * 2) / (length - 1));
}

function LineChart({ data, color, width, height, label, unit, dates, legend }: {
  data: ChartDatum[]; color: string; width: number; height: number; label: string; unit?: string; dates?: string[]; legend?: string;
}) {
  const values = data.map((item) => item.value);
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const chartWidth = measuredWidth ?? width;
  const geometry = lineGeometry(values, chartWidth, height, 14, 56, 14);
  const validCount = geometry.points.filter(Boolean).length;
  const ticks = tickValues(values);
  const [selected, setSelected] = useState<number | null>(null);
  const progress = useChartProgress(`${label}|${JSON.stringify(values)}|${JSON.stringify(dates ?? [])}`);
  useEffect(() => setSelected(null), [label, JSON.stringify(values), JSON.stringify(dates ?? [])]);
  const tooltip = selected == null ? null : geometry.points[selected];
  const tooltipLeft = tooltip ? Math.max(4, Math.min(geometry.width - 124, tooltip.x - 58)) : 0;
  const tooltipTop = tooltip ? Math.max(3, tooltip.y - 58) : 0;
  const allDates = dates ?? data.map((item) => item.date);
  return <View accessible accessibilityLabel={label} style={styles.chart} onLayout={(event) => {
    const next = Math.max(24, event.nativeEvent.layout.width);
    if (Math.abs(next - (measuredWidth ?? 0)) > 1) setMeasuredWidth(next);
  }}>
    {legend && <View style={styles.chartLegend}><View style={[styles.legendDot, { backgroundColor: color }]} /><Text style={styles.legendText}>{legend}</Text>{validCount > 0 && <Text style={styles.legendValue}>{formatValue(finiteValues(values).at(-1)!, unit)}</Text>}</View>}
    <Animated.View style={{ height: geometry.height + 30, opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [5, 0] }) }] }}>
      <Svg width="100%" height={geometry.height + 30} viewBox={`0 0 ${geometry.width} ${geometry.height + 30}`}>
        {ticks.map((tick, index) => {
          const y = geometry.padY + (geometry.height - geometry.padY * 2) * index / (ticks.length - 1);
          return <G key={`tick-${index}`}><Line x1={geometry.padX} x2={geometry.width - geometry.padX} y1={y} y2={y} stroke={colors.border} strokeDasharray="3 4" /><SvgText x={2} y={y + 4} fill={colors.muted} fontSize="10" textAnchor="start">{formatValue(tick, unit)}</SvgText></G>;
        })}
        <Line x1={geometry.padX} x2={geometry.width - geometry.padX} y1={geometry.height - geometry.padY} y2={geometry.height - geometry.padY} stroke={colors.border} />
        {geometry.path && <Path d={geometry.path} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />}
        {geometry.points.map((point, index) => point && <G key={index}>
          <Circle cx={point.x} cy={point.y} r={14} fill="transparent" onPress={() => setSelected(index)} />
          <Circle cx={point.x} cy={point.y} r={validCount === 1 || geometry.isolated.includes(index) ? 5 : 3.5} fill={color} />
          {(validCount === 1 || geometry.isolated.includes(index)) && <SvgText x={point.x} y={Math.max(12, point.y - 9)} fill={color} fontSize="10" textAnchor={pointTextAnchor(point.x, geometry.width)}>{formatValue(point.value, unit)}</SvgText>}
        </G>)}
        {sampleDateIndexes(allDates.length).map((index) => <SvgText key={`date-${index}`} x={dateX(index, allDates.length, geometry.width, geometry.padX)} y={geometry.height + 20} fill={colors.muted} fontSize="10" textAnchor={pointTextAnchor(dateX(index, allDates.length, geometry.width, geometry.padX), geometry.width)}>{formatDate(allDates[index], index)}</SvgText>)}
      </Svg>
      {tooltip && <Pressable accessibilityRole="button" accessibilityLabel={`${formatDate(allDates[selected ?? 0], selected ?? undefined)} ${formatValue(tooltip.value, unit)}`} onPress={() => setSelected(null)} style={[styles.tooltip, { left: tooltipLeft, top: tooltipTop }]}><Text style={styles.tooltipDate}>{formatDate(allDates[selected ?? 0], selected ?? undefined)}</Text><Text style={styles.tooltipValue}>{formatValue(tooltip.value, unit)}</Text></Pressable>}
    </Animated.View>
  </View>;
}

export function SparkLine({ values, color = colors.accent, width = 320, height = 112, label, dates, unit, legend }: {
  values: ChartValue[]; color?: string; width?: number; height?: number; label: string; dates?: string[]; unit?: string; legend?: string;
}) { return <LineChart data={values.map((value, index) => ({ value, date: dates?.[index] }))} color={color} width={width} height={height} label={label} unit={unit} dates={dates} legend={legend ?? label} />; }

export function DualLegend({ firstColor, secondColor, firstLegend, secondLegend, summary }: {
  firstColor: string; secondColor: string; firstLegend: string; secondLegend: string; summary?: string;
}) {
  return <View>
    <View style={styles.chartLegend}>
      <View style={[styles.legendDot, { backgroundColor: firstColor }]} /><Text style={styles.legendText}>{firstLegend}</Text>
      <View style={[styles.legendDot, { backgroundColor: secondColor }]} /><Text style={styles.legendText}>{secondLegend}</Text>
    </View>
    {Boolean(summary) && <Text style={[styles.legendValue, { textAlign: 'right' }]}>{summary}</Text>}
  </View>;
}

export function DualLine({ first, second, dates, firstColor = colors.accent, secondColor = colors.info, firstLegend = '摄入', secondLegend = '公式估算消耗', unit = 'kcal', label, width = 320, height = 132 }: {
  first: ChartValue[]; second: ChartValue[]; dates?: string[]; firstColor?: string; secondColor?: string; firstLegend?: string; secondLegend?: string; unit?: string; label: string; width?: number; height?: number;
}) {
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const chartWidth = measuredWidth ?? width;
  const values = [...first, ...second];
  const geometry = lineGeometry(values, chartWidth, height, 14, 56, 14);
  const firstGeometry = lineGeometry(first, chartWidth, height, 14, 56, 14, { min: geometry.min, max: geometry.max });
  const secondGeometry = lineGeometry(second, chartWidth, height, 14, 56, 14, { min: geometry.min, max: geometry.max });
  const [selected, setSelected] = useState<number | null>(null);
  const progress = useChartProgress(`${label}|${JSON.stringify(first)}|${JSON.stringify(second)}|${JSON.stringify(dates ?? [])}`);
  useEffect(() => setSelected(null), [label, JSON.stringify(first), JSON.stringify(second), JSON.stringify(dates ?? [])]);
  const allDates = dates ?? [];
  const point = selected == null ? null : dateX(selected, Math.max(first.length, second.length), geometry.width, geometry.padX);
  const tooltipLeft = point == null ? 0 : Math.max(4, Math.min(geometry.width - 124, point - 58));
  return <View accessible accessibilityLabel={label} style={styles.chart} onLayout={(event) => { const next = Math.max(24, event.nativeEvent.layout.width); if (Math.abs(next - (measuredWidth ?? 0)) > 1) setMeasuredWidth(next); }}>
    <DualLegend firstColor={firstColor} secondColor={secondColor} firstLegend={firstLegend} secondLegend={secondLegend} />
    <Animated.View style={{ height: geometry.height + 30, opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [5, 0] }) }] }}>
      <Svg width="100%" height={geometry.height + 30} viewBox={`0 0 ${geometry.width} ${geometry.height + 30}`}>
        {tickValues(values).map((tick, index, ticks) => { const y = geometry.padY + (geometry.height - geometry.padY * 2) * index / (ticks.length - 1); return <G key={`dual-tick-${index}`}><Line x1={geometry.padX} x2={geometry.width - geometry.padX} y1={y} y2={y} stroke={colors.border} strokeDasharray="3 4" /><SvgText x={2} y={y + 4} fill={colors.muted} fontSize="10">{formatValue(tick, unit)}</SvgText></G>; })}
        {Array.from({ length: Math.max(first.length, second.length) }, (_, index) => <Circle key={`hot-${index}`} cx={dateX(index, Math.max(first.length, second.length), geometry.width, geometry.padX)} cy={firstGeometry.points[index]?.y ?? secondGeometry.points[index]?.y ?? geometry.height / 2} r={14} fill="transparent" onPress={() => setSelected(index)} />)}
        {firstGeometry.path && <Path d={firstGeometry.path} fill="none" stroke={firstColor} strokeWidth={3} strokeLinecap="round" />}
        {secondGeometry.path && <Path d={secondGeometry.path} fill="none" stroke={secondColor} strokeWidth={3} strokeLinecap="round" />}
        {firstGeometry.points.map((point, index) => point && <Circle key={`first-point-${index}`} cx={point.x} cy={point.y} r={firstGeometry.points.filter(Boolean).length === 1 || firstGeometry.isolated.includes(index) ? 5 : 3.5} fill={firstColor} onPress={() => setSelected(index)} />)}
        {secondGeometry.points.map((point, index) => point && <Circle key={`second-point-${index}`} cx={point.x} cy={point.y} r={secondGeometry.points.filter(Boolean).length === 1 || secondGeometry.isolated.includes(index) ? 5 : 3.5} fill={secondColor} onPress={() => setSelected(index)} />)}
        {sampleDateIndexes(allDates.length).map((index) => <SvgText key={`dual-date-${index}`} x={dateX(index, allDates.length, geometry.width, geometry.padX)} y={geometry.height + 20} fill={colors.muted} fontSize="10" textAnchor="middle">{formatDate(allDates[index], index)}</SvgText>)}
      </Svg>
      {selected != null && <Pressable onPress={() => setSelected(null)} style={[styles.tooltip, { left: tooltipLeft, top: 3 }]}><Text style={styles.tooltipDate}>{formatDate(allDates[selected], selected)}</Text><Text style={[styles.tooltipValue, { color: firstColor }]}>{first[selected] == null ? '未记' : formatValue(first[selected]!, unit)}</Text><Text style={[styles.tooltipValue, { color: secondColor }]}>{second[selected] == null ? '未记' : formatValue(second[selected]!, unit)}</Text></Pressable>}
    </Animated.View>
  </View>;
}

export function DualTrack({ first, second, firstColor = colors.accent, secondColor = colors.info, label }: { first: number | null; second: number | null; firstColor?: string; secondColor?: string; label: string; }) { const [firstPercent, secondPercent] = trackPercentages(first, second); return <View accessible accessibilityLabel={label} style={styles.dualTrack}><View style={styles.trackRow}><View style={[styles.trackFill, { width: `${firstPercent}%`, backgroundColor: firstColor }]} /></View><View style={styles.trackRow}><View style={[styles.trackFill, { width: `${secondPercent}%`, backgroundColor: secondColor }]} /></View></View>; }
export function StackedBar({ segments, colorsBySegment, label }: { segments: Array<number | null>; colorsBySegment: string[]; label: string; }) { const clean = sanitizeValues(segments, true); const total = clean.reduce<number>((sum, value) => sum + (value ?? 0), 0); return <View accessible accessibilityLabel={label} style={styles.stacked}>{clean.map((value, index) => value !== null && value > 0 && total > 0 && <View key={index} style={[styles.stackSegment, { flex: value, backgroundColor: colorsBySegment[index] ?? colors.subtle }]} />)}</View>; }
export function Donut({ values, colorsBySegment, size = 150, label }: { values: number[]; colorsBySegment: string[]; size?: number; label: string; }) {
  const safeSize = safeChartSize(size, 150); const clean = sanitizeValues(values, true); const total = clean.reduce<number>((sum, value) => sum + (value ?? 0), 0); const radius = Math.max(1, safeSize / 2 - 12); const circumference = 2 * Math.PI * radius; const progress = useChartProgress(`${label}|${JSON.stringify(values)}`); let offset = 0;
  return <View accessible accessibilityLabel={label} style={styles.donut}><Svg width={safeSize} height={safeSize} viewBox={`0 0 ${safeSize} ${safeSize}`}><Circle cx={safeSize / 2} cy={safeSize / 2} r={radius} fill="none" stroke={colors.highlight} strokeWidth={Math.min(18, radius * 2)} />{total > 0 && clean.map((value, index) => { if (value === null || value <= 0) return null; const length = circumference * value / total; const dashOffset = -offset; offset += length; return <AnimatedCircle key={index} cx={safeSize / 2} cy={safeSize / 2} r={radius} fill="none" stroke={colorsBySegment[index] ?? colors.subtle} strokeWidth={Math.min(18, radius * 2)} strokeDasharray={`${length} ${Math.max(0, circumference - length)}`} strokeDashoffset={progress.interpolate({ inputRange: [0, 1], outputRange: [circumference, dashOffset] }) as unknown as number} strokeLinecap="butt" rotation="-90" origin={`${safeSize / 2}, ${safeSize / 2}`} />; })}</Svg></View>;
}
export function BarChart({ values, colorsByBar, width = 320, height = 128, label, dates, unit }: { values: ChartValue[]; colorsByBar?: string[]; width?: number; height?: number; label: string; dates?: string[]; unit?: string; }) {
  const clean = sanitizeValues(values, false); const [measuredWidth, setMeasuredWidth] = useState<number | null>(null); const chartWidth = measuredWidth ?? width; const geometry = lineGeometry([], chartWidth, height, 10, 52, 10); const finite = finiteValues(clean); const min = Math.min(0, ...(finite.length ? finite : [0])); const max = Math.max(0, ...(finite.length ? finite : [1])); const range = max - min || 1; const plotTop = geometry.padY; const plotBottom = geometry.height - geometry.padY; const plotHeight = plotBottom - plotTop; const zeroY = plotBottom - ((0 - min) / range) * plotHeight; const layout = barLayout(clean.length, geometry.width - geometry.padX * 2); const progress = useChartProgress(`${label}|${JSON.stringify(values)}`); const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => setSelected(null), [label, JSON.stringify(values), JSON.stringify(dates ?? [])]);
  const allDates = dates ?? []; const tooltipValue = selected == null ? null : clean[selected]; const tooltipX = selected == null ? 0 : geometry.padX + layout.gap + selected * (layout.barWidth + layout.gap) + layout.barWidth / 2;
  return <View accessible accessibilityLabel={label} style={styles.chart} onLayout={(event) => { const next = Math.max(24, event.nativeEvent.layout.width); if (Math.abs(next - (measuredWidth ?? 0)) > 1) setMeasuredWidth(next); }}><View style={{ height: geometry.height + 28 }}><Svg width="100%" height={geometry.height + 28} viewBox={`0 0 ${geometry.width} ${geometry.height + 28}`}>
    {tickValues([min, max], 5).map((tick, index) => { const y = plotBottom - ((tick - min) / range) * plotHeight; return <G key={`bar-tick-${index}`}><Line x1={geometry.padX} x2={geometry.width - geometry.padX} y1={y} y2={y} stroke={colors.border} strokeDasharray="3 4" /><SvgText x={2} y={y + 4} fill={colors.muted} fontSize="10">{formatValue(tick, unit)}</SvgText></G>; })}
    <Line x1={geometry.padX} x2={geometry.width - geometry.padX} y1={zeroY} y2={zeroY} stroke={colors.text} strokeWidth={1.5} />
    {clean.map((value, index) => value !== null && <AnimatedRect key={index} x={geometry.padX + layout.gap + index * (layout.barWidth + layout.gap)} y={value >= 0 ? progress.interpolate({ inputRange: [0, 1], outputRange: [zeroY, zeroY - (value / range) * plotHeight] }) as unknown as number : zeroY} width={layout.barWidth} height={progress.interpolate({ inputRange: [0, 1], outputRange: [0, Math.abs(value) / range * plotHeight] }) as unknown as number} rx={Math.min(4, layout.barWidth / 2)} fill={colorsByBar?.[index] ?? (value >= 0 ? colors.accent : colors.warning)} />)}
    {clean.map((value, index) => value !== null && <Rect key={`hit-${index}`} x={geometry.padX + layout.gap + index * (layout.barWidth + layout.gap) - 7} y={plotTop} width={Math.max(layout.barWidth + 14, 14)} height={plotHeight} fill="transparent" onPress={() => setSelected(index)} />)}
    {sampleDateIndexes(allDates.length).map((index) => <SvgText key={`bar-date-${index}`} x={geometry.padX + dateX(index, allDates.length, geometry.width - geometry.padX * 2, 0)} y={geometry.height + 19} fill={colors.muted} fontSize="10" textAnchor="middle">{formatDate(allDates[index], index)}</SvgText>)}
  </Svg>{tooltipValue !== null && selected != null && <Pressable onPress={() => setSelected(null)} style={[styles.tooltip, { left: Math.max(4, Math.min(geometry.width - 124, tooltipX - 58)), top: Math.max(3, zeroY - 54) }]}><Text style={styles.tooltipDate}>{formatDate(allDates[selected], selected)}</Text><Text style={[styles.tooltipValue, { color: colorsByBar?.[selected] ?? (tooltipValue >= 0 ? colors.accent : colors.warning) }]}>{formatValue(tooltipValue, unit)}</Text></Pressable>}</View></View>;
}
export function StackedBars({ rows, colorsBySegment, width = 320, height = 128, label, dates }: { rows: Array<Array<number | null>>; colorsBySegment: string[]; width?: number; height?: number; label: string; dates?: string[]; }) { const cleanRows = rows.map((row) => sanitizeValues(row, true)); const totals = cleanRows.map((row) => row.reduce<number>((sum, value) => sum + (value ?? 0), 0)); const max = Math.max(1, ...totals); const geometry = lineGeometry([], width, height, 10); const layout = barLayout(cleanRows.length, geometry.width); const progress = useChartProgress(`${label}|${JSON.stringify(rows)}`); return <View accessible accessibilityLabel={label} style={styles.chart}><View style={{ height: geometry.height + 26 }}><Svg width="100%" height={geometry.height + 26} viewBox={`0 0 ${geometry.width} ${geometry.height + 26}`}>{[0, 0.5, 1].map((fraction) => <Line key={fraction} x1={5} x2={geometry.width - 5} y1={geometry.height - 8 - (geometry.height - 20) * fraction} y2={geometry.height - 8 - (geometry.height - 20) * fraction} stroke={colors.border} strokeDasharray="3 4" />)}{cleanRows.map((row, rowIndex) => { let top = geometry.height - 8; return <G key={rowIndex}>{row.map((value, index) => { if (value === null || value <= 0) return null; const segmentHeight = (geometry.height - 20) * value / max; top -= segmentHeight; return <AnimatedRect key={index} x={layout.gap + rowIndex * (layout.barWidth + layout.gap)} y={top} width={layout.barWidth} height={progress.interpolate({ inputRange: [0, 1], outputRange: [0, segmentHeight] }) as unknown as number} rx={index === row.length - 1 ? 4 : 0} fill={colorsBySegment[index] ?? colors.subtle} />; })}</G>; })}{(dates ?? []).map((date, index) => <SvgText key={index} x={layout.gap + index * (layout.barWidth + layout.gap) + layout.barWidth / 2} y={geometry.height + 18} fill={colors.muted} fontSize="10" textAnchor="middle">{formatDate(date, index)}</SvgText>)}</Svg></View></View>; }

const styles = StyleSheet.create({ chart: { width: '100%', paddingVertical: 4 }, chartLegend: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 }, legendDot: { width: 8, height: 8, borderRadius: 4 }, legendText: { color: colors.text, fontSize: 12, fontWeight: '700', flex: 1 }, legendValue: { color: colors.muted, fontSize: 12, fontVariant: ['tabular-nums'] }, tooltip: { position: 'absolute', minWidth: 108, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.accentBorder }, tooltipDate: { color: colors.muted, fontSize: 10 }, tooltipValue: { color: colors.text, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] }, unitLabel: { color: colors.muted, fontSize: 10, textAlign: 'right' }, dualTrack: { gap: 8 }, trackRow: { height: 12, borderRadius: 999, overflow: 'hidden', backgroundColor: colors.highlight }, trackFill: { height: '100%', borderRadius: 999 }, stacked: { height: 14, width: '100%', flexDirection: 'row', overflow: 'hidden', borderRadius: 999, backgroundColor: colors.highlight }, stackSegment: { height: '100%' }, donut: { alignItems: 'center', justifyContent: 'center' } });

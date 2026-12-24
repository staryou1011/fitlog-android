import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { dateHeading, localDateKey } from '../services/dashboardDates';
import { colors, tap, ui } from '../theme/theme';

export function DashboardQuickLink({ calendar = false }: { calendar?: boolean }) {
  const date = localDateKey();
  return <Pressable accessibilityRole="button" onPress={() => {
    tap();
    router.push({ pathname: '/day/[date]', params: { date } });
  }} style={({ pressed }) => [ui.card, ui.row, styles.link, pressed && { opacity: 0.65 }]}>
    <View style={styles.icon}><MaterialCommunityIcons name="food-apple-outline" color={colors.accent} size={23} /></View>
    <View style={ui.fill}>
      {calendar && <Text style={ui.label}>{dateHeading(date)}</Text>}
      <Text style={ui.subtitle}>{calendar ? '今日训吃面板' : '今日食谱与日历面板'}</Text>
    </View>
    <MaterialCommunityIcons name="chevron-right" color={colors.accent} size={24} />
  </Pressable>;
}

const styles = StyleSheet.create({
  link: { gap: 12, padding: 12, borderColor: colors.accentBorder },
  icon: { backgroundColor: colors.accentWash, borderRadius: 12, padding: 9 },
});

import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Tabs } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, tap, type IconName } from '../../src/theme/theme';

function tabIcon(name: IconName) {
  return ({ color, focused }: { color: string; focused: boolean }) => (
    <View style={{
      minWidth: 48, height: 29, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
      backgroundColor: focused ? colors.accentWash : 'transparent',
    }}>
      <MaterialCommunityIcons name={name} color={color} size={21} />
    </View>
  );
}

export default function TabsLayout() {
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs screenListeners={{ tabPress: tap }} screenOptions={{
      headerShown: false,
      tabBarHideOnKeyboard: true,
      tabBarActiveTintColor: colors.accent,
      tabBarInactiveTintColor: colors.muted,
      tabBarStyle: { height: 61 + bottom, backgroundColor: colors.panel, borderTopColor: colors.border, paddingTop: 4 },
      tabBarItemStyle: { minHeight: 48, paddingBottom: 4 },
      tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
    }}>
      <Tabs.Screen name="dashboard" options={{
        title: '看板',
        tabBarIcon: tabIcon('calendar-month-outline'),
      }} />
      <Tabs.Screen name="trends" options={{
        title: '趋势',
        tabBarIcon: tabIcon('chart-line'),
      }} />
      <Tabs.Screen name="exercises" options={{
        title: '动作库',
        tabBarIcon: tabIcon('book-open-variant'),
      }} />
      <Tabs.Screen name="history" options={{
        title: '历史',
        tabBarIcon: tabIcon('calendar-clock-outline'),
      }} />
      <Tabs.Screen name="settings" options={{
        title: '设置',
        tabBarIcon: tabIcon('cog-outline'),
      }} />
      <Tabs.Screen name="index" options={{ href: null }} />
    </Tabs>
  );
}

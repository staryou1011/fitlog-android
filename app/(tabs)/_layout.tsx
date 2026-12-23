import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Tabs } from 'expo-router';
import { colors } from '../_layout';

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: colors.accent,
      tabBarInactiveTintColor: colors.muted,
      tabBarStyle: { backgroundColor: colors.panel, borderTopColor: colors.border },
      tabBarItemStyle: { minHeight: 48 },
      tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
    }}>
      <Tabs.Screen name="index" options={{
        title: '今日训练',
        tabBarIcon: (props) => <MaterialCommunityIcons name="dumbbell" {...props} />,
      }} />
      <Tabs.Screen name="exercises" options={{
        title: '动作库',
        tabBarIcon: (props) => <MaterialCommunityIcons name="book-open-variant" {...props} />,
      }} />
      <Tabs.Screen name="history" options={{
        title: '历史',
        tabBarIcon: (props) => <MaterialCommunityIcons name="history" {...props} />,
      }} />
      <Tabs.Screen name="settings" options={{
        title: '设置',
        tabBarIcon: (props) => <MaterialCommunityIcons name="cog-outline" {...props} />,
      }} />
    </Tabs>
  );
}

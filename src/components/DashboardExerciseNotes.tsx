import { Text, View } from 'react-native';
import { Badge, ui } from '../theme/theme';

export function DashboardExerciseNotes({ grip, note }: { grip?: string | null; note?: string | null }) {
  const gripLabel = grip?.trim();
  const label = gripLabel === '不适用' ? undefined : gripLabel;
  let description = note?.trim() ?? '';
  if (gripLabel && description.startsWith(gripLabel)) {
    const suffix = description.slice(gripLabel.length);
    const withoutSeparator = suffix.replace(/^[\s·・•:：、,，;；|/—–-]+/, '');
    if (!suffix || suffix !== withoutSeparator) description = withoutSeparator;
  }
  if (!label && !description) return null;

  return <View style={[ui.wrap, { alignItems: 'flex-start' }]}>
    {!!label && <Badge tone="info">{label}</Badge>}
    {!!description && <Text style={[ui.muted, ui.fill]}>{description}</Text>}
  </View>;
}

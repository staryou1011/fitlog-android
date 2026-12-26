import { View } from 'react-native';
import { Action, ui } from '../theme/theme';

export function ExerciseOrderControls({ name, position, count, disabled, onMove }: {
  name: string; position: number; count: number; disabled: boolean; onMove: (direction: -1 | 1) => void;
}) {
  const label = `第 ${position + 1} 个动作「${name}」`;
  return (
    <View style={ui.row}>
      <Action icon="arrow-up" label={`上移${label}`} disabled={disabled || position === 0}
        onPress={() => onMove(-1)}>上移</Action>
      <Action icon="arrow-down" label={`下移${label}`} disabled={disabled || position === count - 1}
        onPress={() => onMove(1)}>下移</Action>
    </View>
  );
}

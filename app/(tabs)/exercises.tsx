import { SafeAreaView } from 'react-native-safe-area-context';
import { ExerciseLibraryView } from '../../src/components/ExercisePickerModal';
import { ui } from '../../src/theme/theme';

export default function ExercisesScreen() {
  return (
    <SafeAreaView style={ui.screen} edges={['top', 'right', 'left']}>
      <ExerciseLibraryView />
    </SafeAreaView>
  );
}

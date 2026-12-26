export function moveExercise<T extends { exercises: { key: string }[] }>(
  source: T, exerciseKey: string, direction: -1 | 1,
): T {
  const index = source.exercises.findIndex(({ key }) => key === exerciseKey);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= source.exercises.length) return source;
  const exercises = [...source.exercises];
  [exercises[index], exercises[target]] = [exercises[target], exercises[index]];
  return { ...source, exercises };
}

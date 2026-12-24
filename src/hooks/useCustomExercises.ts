import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import * as FileSystem from 'expo-file-system';
import { listCustomExercises, saveCustomExercise } from '../db/database';
import type { ExerciseDefinition } from '../types/exercise';

export function useCustomExercises() {
  const [customExercises, setCustomExercises] = useState<ExerciseDefinition[]>([]);
  const [customExerciseError, setCustomExerciseError] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    void listCustomExercises<ExerciseDefinition>().then(
      (items) => {
        if (!active) return;
        setCustomExercises(items);
        setCustomExerciseError('');
      },
      () => {
        if (active) setCustomExerciseError('无法读取自定义动作，请重新进入页面后重试。');
      },
    );
    return () => { active = false; };
  }, []));

  const createCustomExercise = useCallback(async (draft: ExerciseDefinition) => {
    let photoUri: string | undefined;
    try {
      if (draft.custom_photo_uri) {
        if (!FileSystem.documentDirectory) throw new Error('本机照片存储不可用');
        const extension = draft.custom_photo_uri.match(/\.[a-z0-9]+$/i)?.[0] ?? '.jpg';
        photoUri = `${FileSystem.documentDirectory}exercise-${encodeURIComponent(draft.id)}${extension}`;
        await FileSystem.copyAsync({ from: draft.custom_photo_uri, to: photoUri });
      }
      const exercise = { ...draft, custom_photo_uri: photoUri ?? null };
      await saveCustomExercise(exercise);
      setCustomExercises((items) => [exercise, ...items.filter((item) => item.id !== exercise.id)]);
      return exercise;
    } catch (reason) {
      if (photoUri) await FileSystem.deleteAsync(photoUri, { idempotent: true }).catch(() => {});
      throw reason;
    }
  }, []);

  return { customExercises, customExerciseError, createCustomExercise };
}

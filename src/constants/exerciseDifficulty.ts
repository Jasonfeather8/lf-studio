import { ExerciseDifficulty } from '../types';

export const EXERCISE_DIFFICULTY_OPTIONS: { value: ExerciseDifficulty; label: string }[] = [
  { value: 'facil', label: 'Fácil' },
  { value: 'intermediario', label: 'Intermediário' },
  { value: 'avancado', label: 'Avançado' },
];

export const EXERCISE_DIFFICULTY_LABELS: Record<ExerciseDifficulty, string> = {
  facil: 'Fácil',
  intermediario: 'Intermediário',
  avancado: 'Avançado',
};

/** Rótulo legível para exibição; null quando o nível não foi informado. */
export function getExerciseDifficultyLabel(value?: string | null): string | null {
  if (!value) return null;
  return EXERCISE_DIFFICULTY_LABELS[value as ExerciseDifficulty] ?? null;
}

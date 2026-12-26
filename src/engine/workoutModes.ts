/**
 * Everything that differs between the workout modes, kept free of React Native
 * imports so the timer engine and the background service share it.
 *
 * intervals — work/rest rounds
 * emom      — a new round starts every `workDuration` seconds, `reps` times
 * amrap     — one work block of `workDuration` seconds; rounds are tapped in
 * fortime   — one work block counting up, capped at `workDuration` (0 = no cap)
 */
import type { PhaseType, Workout, WorkoutMode } from '../types'

// An uncapped For Time block still needs a length; no session gets near a day.
export const UNCAPPED_SECONDS = 24 * 60 * 60

export function getWorkoutMode(workout: Pick<Workout, 'mode'>): WorkoutMode {
  return workout.mode ?? 'intervals'
}

export function isUncapped(mode: WorkoutMode, duration: number): boolean {
  return mode === 'fortime' && duration >= UNCAPPED_SECONDS
}

/** True while the clock should show time spent rather than time left. */
export function countsUp(mode: WorkoutMode, phase: PhaseType): boolean {
  return mode === 'fortime' && phase === 'work'
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds))
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  const ss = s.toString().padStart(2, '0')
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${ss}`
  return `${m}:${ss}`
}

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

export interface PhaseStep {
  type: PhaseType
  duration: number // seconds
  rep: number      // which rep this belongs to (1-based), 0 for warmup/cooldown
}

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

export function buildSequence(workout: Workout): PhaseStep[] {
  const steps: PhaseStep[] = []
  const mode = getWorkoutMode(workout)
  const intervals = mode === 'intervals' && workout.intervals?.length ? workout.intervals : null
  const skipLastRest = workout.skipLastRest !== false

  if (workout.warmupDuration > 0) {
    steps.push({ type: 'warmup', duration: workout.warmupDuration, rep: 0 })
  }

  if (mode === 'amrap' || mode === 'fortime') {
    const duration = workout.workDuration > 0 ? workout.workDuration : UNCAPPED_SECONDS
    steps.push({ type: 'work', duration, rep: 1 })
  } else if (mode === 'emom') {
    for (let i = 1; i <= workout.reps; i++) {
      steps.push({ type: 'work', duration: workout.workDuration, rep: i })
    }
  } else if (intervals) {
    intervals.forEach((interval, index) => {
      const rep = index + 1
      steps.push({ type: 'work', duration: interval.workDuration, rep })
      const shouldAddRest = index < intervals.length - 1 || !skipLastRest
      if (shouldAddRest && interval.restDuration > 0) {
        steps.push({ type: 'rest', duration: interval.restDuration, rep })
      }
    })
  } else {
    for (let i = 1; i <= workout.reps; i++) {
      steps.push({ type: 'work', duration: workout.workDuration, rep: i })
      const shouldAddRest = i < workout.reps || !skipLastRest
      if (shouldAddRest && workout.restDuration > 0) {
        steps.push({ type: 'rest', duration: workout.restDuration, rep: i })
      }
    }
  }

  if (workout.cooldownDuration > 0) {
    steps.push({ type: 'cooldown', duration: workout.cooldownDuration, rep: 0 })
  }

  return steps
}

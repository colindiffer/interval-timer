import type { PhaseType, Workout } from '../types'
import { getWorkoutMode, UNCAPPED_SECONDS } from './workoutModes'

export interface PhaseStep {
  type: PhaseType
  duration: number // seconds
  rep: number      // rep within its set (1-based), 0 before the first
  set: number      // which set this belongs to (1-based)
}

/**
 * Flattens a workout into the steps the timer runs through, for every mode.
 * Sets and rests only apply to intervals.
 * `getReadySeconds` adds a lead-in, but only when there is no warm-up to serve as one.
 */
export function buildSequence(workout: Workout, getReadySeconds = 0): PhaseStep[] {
  const steps: PhaseStep[] = []
  const mode = getWorkoutMode(workout)
  const isIntervals = mode === 'intervals'
  const isOpenBlock = mode === 'amrap' || mode === 'fortime'
  const rounds = isIntervals && workout.intervals?.length
    ? workout.intervals
    : Array.from({ length: isOpenBlock ? 1 : workout.reps }, () => ({
        workDuration: isOpenBlock && workout.workDuration <= 0 ? UNCAPPED_SECONDS : workout.workDuration,
        restDuration: isIntervals ? workout.restDuration : 0,
      }))
  const sets = isIntervals ? Math.max(1, workout.sets ?? 1) : 1
  const skipLastRest = workout.skipLastRest !== false

  if (workout.warmupDuration > 0) {
    steps.push({ type: 'warmup', duration: workout.warmupDuration, rep: 0, set: 1 })
  } else if (getReadySeconds > 0) {
    steps.push({ type: 'ready', duration: getReadySeconds, rep: 0, set: 1 })
  }

  for (let set = 1; set <= sets; set++) {
    rounds.forEach((round, index) => {
      const rep = index + 1
      steps.push({ type: 'work', duration: round.workDuration, rep, set })

      const endsSet = rep === rounds.length
      // The break between sets replaces the last round's own rest.
      const restDuration = endsSet && set < sets
        ? workout.setRestDuration || round.restDuration
        : round.restDuration
      const skip = endsSet && set === sets && skipLastRest
      if (!skip && restDuration > 0) {
        steps.push({ type: 'rest', duration: restDuration, rep, set })
      }
    })
  }

  if (workout.cooldownDuration > 0) {
    steps.push({ type: 'cooldown', duration: workout.cooldownDuration, rep: rounds.length, set: sets })
  }

  return steps
}

/** Length of the workout itself, without any get-ready lead-in or uncapped block. */
export function workoutSeconds(workout: Workout): number {
  return buildSequence(workout).reduce(
    (sum, step) => sum + (step.duration >= UNCAPPED_SECONDS ? 0 : step.duration),
    0,
  )
}

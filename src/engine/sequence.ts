import type { PhaseType, Workout } from '../types'

export interface PhaseStep {
  type: PhaseType
  duration: number // seconds
  rep: number      // rep within its set (1-based), 0 before the first
  set: number      // which set this belongs to (1-based)
}

/**
 * Flattens a workout into the steps the timer runs through.
 * `getReadySeconds` adds a lead-in, but only when there is no warm-up to serve as one.
 */
export function buildSequence(workout: Workout, getReadySeconds = 0): PhaseStep[] {
  const steps: PhaseStep[] = []
  const rounds = workout.intervals?.length
    ? workout.intervals
    : Array.from({ length: workout.reps }, () => ({
        workDuration: workout.workDuration,
        restDuration: workout.restDuration,
      }))
  const sets = Math.max(1, workout.sets ?? 1)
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

/** Length of the workout itself, without any get-ready lead-in. */
export function workoutSeconds(workout: Workout): number {
  return buildSequence(workout).reduce((sum, step) => sum + step.duration, 0)
}

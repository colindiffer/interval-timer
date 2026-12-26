import type { LiveActivityState } from '../../modules/live-activity'
import type { PhaseType, WorkoutMode } from '../types'
import { countsUp } from './workoutModes'

interface Input {
  mode: WorkoutMode
  phase: PhaseType
  phaseName: string
  colorHex: string
  countdown: number
  phaseDuration: number
  currentRep: number
  totalReps: number
  currentSet: number
  totalSets: number
  isPaused: boolean
}

/** The Live Activity payload for a moment in a workout. */
export function liveActivityState(input: Input): LiveActivityState {
  const up = countsUp(input.mode, input.phase)
  const spent = input.phaseDuration - input.countdown

  return {
    phaseName: input.phaseName,
    phaseColorHex: input.colorHex,
    endTime: (Date.now() + Math.max(input.countdown, 1) * 1000) / 1000,
    // Progress runs across every set, not just the current one.
    phaseIndex: input.currentRep > 0 ? (input.currentSet - 1) * input.totalReps + input.currentRep - 1 : 0,
    totalPhases: input.totalReps * input.totalSets || 1,
    isPaused: input.isPaused,
    // While paused the widget shows this number as the clock.
    pausedSecondsRemaining: input.isPaused ? (up ? spent : input.countdown) : 0,
    ...(up && !input.isPaused ? { startTime: (Date.now() - spent * 1000) / 1000 } : {}),
  }
}

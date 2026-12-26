import { t } from '../i18n'
import { PhaseType, WorkoutMode } from '../types'

// Shorter work intervals get no halfway call — it would crowd the final countdown.
export const HALFWAY_MIN_DURATION = 30

/** What to say when a phase starts. */
export function phaseCueText(
  phase: PhaseType,
  rep: number,
  totalReps: number,
  isLastSet: boolean,
  mode: WorkoutMode,
): string {
  if (phase === 'work' && isLastSet && totalReps > 1 && rep === totalReps) return t('voice.lastRound')
  if (phase === 'work' && mode === 'emom') return t('voice.round', { count: rep })
  return t(`voice.${phase}`)
}

/** True on the one tick that marks the middle of a long enough work interval. */
export function isHalfway(phase: PhaseType, countdown: number, phaseDuration: number): boolean {
  return (
    phase === 'work'
    && phaseDuration >= HALFWAY_MIN_DURATION
    && countdown === Math.floor(phaseDuration / 2)
  )
}

import { Platform, Vibration } from 'react-native'
import { PhaseType } from '../types'

// Fixed at three, independent of the spoken/beeped countdown setting.
const WARNING_SECONDS = 3

// iOS ignores durations and always buzzes for ~400ms, so a long buzz there is
// two played back to back.
const SHORT_MS = 150
const LONG_PATTERN = Platform.OS === 'ios' ? [0, 450] : [0, 900]

/** True on each of the last three ticks before a work phase. */
export function isWorkWarningTick(nextPhase: PhaseType | null, countdown: number): boolean {
  return nextPhase === 'work' && countdown > 0 && countdown <= WARNING_SECONDS
}

/** One short buzz — three of these, a second apart, lead into work. */
export function buzzShort(): void {
  Vibration.vibrate(SHORT_MS)
}

/** One long buzz — work is over. */
export function buzzLong(): void {
  Vibration.vibrate(LONG_PATTERN)
}

/** Call when a phase starts. Work and warm-up are silent here. */
export function buzzForPhaseStart(phase: PhaseType): void {
  if (phase === 'rest' || phase === 'cooldown') buzzLong()
}

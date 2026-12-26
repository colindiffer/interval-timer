import type { FirebaseAuthTypes } from '@react-native-firebase/auth'
import { analytics } from './firebase'
import type { AppSettings, LocalePreference, Workout } from '../types'

type AnalyticsValue = string | number
type AnalyticsParams = Record<string, AnalyticsValue | undefined | null | boolean>

function normalizeParams(params?: AnalyticsParams): Record<string, AnalyticsValue> | undefined {
  if (!params) return undefined

  const normalized = Object.entries(params).reduce<Record<string, AnalyticsValue>>((acc, [key, value]) => {
    if (value === undefined || value === null) return acc
    acc[key] = typeof value === 'boolean' ? String(value) : value
    return acc
  }, {})

  return Object.keys(normalized).length > 0 ? normalized : undefined
}

export async function trackEvent(name: string, params?: AnalyticsParams): Promise<void> {
  try {
    await analytics().logEvent(name, normalizeParams(params))
  } catch (error) {
    console.warn(`Analytics event failed: ${name}`, error)
  }
}

export async function trackScreen(screenName: string): Promise<void> {
  try {
    await analytics().logScreenView({
      screen_name: screenName,
      screen_class: screenName,
    })
  } catch (error) {
    console.warn(`Analytics screen tracking failed: ${screenName}`, error)
  }
}

export async function setAnalyticsUser(user: FirebaseAuthTypes.User | null): Promise<void> {
  try {
    if (user?.uid) {
      await analytics().setUserId(user.uid)
    }
    await analytics().setUserProperty('auth_state', user ? 'signed_in' : 'signed_out')
  } catch (error) {
    console.warn('Analytics user update failed', error)
  }
}

export function workoutAnalyticsParams(workout: Workout) {
  return {
    workout_id: workout.id,
    workout_name: workout.name,
    is_preset: workout.isPreset,
    reps: workout.reps,
    sets: workout.sets ?? 1,
    mode: workout.mode ?? 'intervals',
    has_custom_intervals: Boolean(workout.intervals?.length),
    skip_last_rest: workout.skipLastRest !== false,
    warmup_seconds: workout.warmupDuration,
    work_seconds: workout.workDuration,
    rest_seconds: workout.restDuration,
    cooldown_seconds: workout.cooldownDuration,
  }
}

export function settingsAnalyticsValue(
  value: AppSettings['darkMode'] | LocalePreference | string | number | boolean | object,
): string | number {
  if (typeof value === 'boolean') return String(value)
  if (typeof value === 'string' || typeof value === 'number') return value
  return 'custom'
}

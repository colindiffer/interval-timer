import React, { useEffect, useRef, useState, useCallback } from 'react'
import {
  View, Text, StyleSheet, TouchableOpacity, StatusBar, AppState, AppStateStatus, Platform,
} from 'react-native'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { NativeStackScreenProps } from '@react-navigation/native-stack'
import Svg, { Path } from 'react-native-svg'

import { RootStackParamList } from '../navigation/types'
import { AppSettings, TimerState, Workout, WorkoutMode } from '../types'
import { timerEngine } from '../engine/TimerEngine'
import { buildSequence, countsUp, formatClock, isUncapped } from '../engine/workoutModes'
import { liveActivityState } from '../engine/liveActivityState'
import * as Haptics from 'expo-haptics'
import {
  getWorkouts, getFavourites, toggleFavourite,
  addHistoryEntry, setLastWorkoutId, generateId, getSettings, DEFAULT_SETTINGS,
} from '../data/storage'
import { Spacing, Radius, FontSize, FontWeight, useColors, useTheme } from '../theme'
import CircularTimer from '../components/CircularTimer'
import ExitButton from '../components/ExitButton'
import { cuePlayer } from '../audio/cuePlayer'
import { isHalfway, phaseCueText } from '../audio/voiceCues'
import { buzzForPhaseStart, buzzLong, buzzShort, isWorkWarningTick } from '../audio/vibrationCues'
import {
  startBackgroundTimer, stopBackgroundTimer, readBackgroundState,
  isBackgroundTimerRunning, pauseBackgroundTimer, resumeBackgroundTimer,
  skipBackgroundStep, BgPhaseStep, BgTimerState, ensureNotificationPermission, persistLiveActivityId,
} from '../engine/BackgroundTimerService'
import {
  getLiveActivitySupportStatus, isLiveActivitySupported, startLiveActivity, updateLiveActivity, endLiveActivity,
} from '../../modules/live-activity'
import { t, useI18n } from '../i18n'
import { trackEvent, workoutAnalyticsParams } from '../lib/analytics'

type Props = NativeStackScreenProps<RootStackParamList, 'ActiveWorkout'>

// Taps closer together than this are a bounce, not another round.
const ROUND_TAP_DEBOUNCE_MS = 700
const REST_EXTENSION_SECONDS = 10

function formatDuration(seconds: number): string {
  if (seconds === 0) return ''
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  if (m === 0) return `${s}s`
  if (s === 0) return `${m} min`
  return `${m}m ${s}s`
}

function formatTotal(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

function mergeBgState(previous: TimerState | null, bgState: BgTimerState): TimerState | null {
  if (!previous) return null

  return {
    ...previous,
    status: bgState.status,
    currentPhase: bgState.currentPhase,
    countdown: bgState.countdown,
    phaseDuration: bgState.phaseDuration,
    currentRep: bgState.currentRep,
    totalReps: bgState.totalReps,
    elapsedTotal: bgState.elapsedTotal,
    nextPhase: bgState.nextPhase,
    nextPhaseDuration: bgState.nextPhaseDuration,
    workoutName: bgState.workoutName,
  }
}

interface IosBackgroundSnapshot {
  sequence: BgPhaseStep[]
  stepIndex: number
  countdown: number
  elapsedTotal: number
  capturedAt: number
}

function phaseLabel(phase: string, mode: WorkoutMode): string {
  if (phase === 'work' && mode !== 'intervals') return t(`mode.${mode}`)
  if (phase === 'work') return t('common.work')
  if (phase === 'rest') return t('common.rest')
  if (phase === 'warmup') return t('common.warmup')
  if (phase === 'cooldown') return t('common.cooldown')
  return phase
}

function nextPhaseLabel(phase: string, mode: WorkoutMode, currentPhase: string): string {
  if (phase === 'work' && mode !== 'intervals') {
    return currentPhase === 'work'
      ? t('workout.nextRound')
      : t('workout.nextMode', { mode: t(`mode.${mode}`) })
  }
  if (phase === 'work') return t('workout.nextWork')
  if (phase === 'rest') return t('workout.nextRest')
  if (phase === 'warmup') return t('workout.nextWarmup')
  if (phase === 'cooldown') return t('workout.nextCooldown')
  return phase
}

function advanceIosBackgroundSnapshot(snapshot: IosBackgroundSnapshot): {
  stepIndex: number
  countdown: number
  status: TimerState['status']
  elapsedTotal: number
} {
  const elapsed = Math.max(0, Math.floor((Date.now() - snapshot.capturedAt) / 1000))

  if (snapshot.sequence.length === 0) {
    return {
      stepIndex: 0,
      countdown: 0,
      status: 'complete',
      elapsedTotal: snapshot.elapsedTotal,
    }
  }

  let remaining = elapsed
  let stepIndex = snapshot.stepIndex
  let countdown = snapshot.countdown
  let status: TimerState['status'] = 'running'

  while (remaining > 0) {
    if (remaining < countdown) {
      countdown -= remaining
      remaining = 0
      break
    }

    remaining -= countdown
    stepIndex += 1

    if (stepIndex >= snapshot.sequence.length) {
      return {
        stepIndex: snapshot.sequence.length - 1,
        countdown: 0,
        status: 'complete',
        elapsedTotal: snapshot.elapsedTotal + elapsed,
      }
    }

    countdown = snapshot.sequence[stepIndex].duration
  }

  return {
    stepIndex,
    countdown,
    status,
    elapsedTotal: snapshot.elapsedTotal + elapsed,
  }
}

export default function ActiveWorkoutScreen({ route, navigation }: Props) {
  useI18n()
  const C = useColors()
  const { theme } = useTheme()
  const styles = createStyles(C)
  // SafeAreaView measures zero insets while this full-screen modal slides in, so pad from
  // the app-level provider instead.
  const insets = useSafeAreaInsets()
  const safeAreaPadding = { paddingTop: insets.top, paddingBottom: insets.bottom }
  const { workoutId } = route.params

  const [timerState, setTimerState] = useState<TimerState | null>(null)
  const [isFavourite, setIsFavourite] = useState(false)
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [workout, setWorkout] = useState<Workout | null>(null)
  const [isBackgroundControlled, setIsBackgroundControlled] = useState(false)
  const startTimeRef = useRef<number>(0)
  const hasStartedRef = useRef(false)
  // AMRAP rounds and the For Time result live here, mirrored in refs for the
  // engine listeners and the unmount handler.
  const [rounds, setRounds] = useState(0)
  const [resultSeconds, setResultSeconds] = useState<number | null>(null)
  const roundsRef = useRef(0)
  const resultRef = useRef<number | null>(null)
  const lastRoundTapRef = useRef(0)
  const allowCloseRef = useRef(false)
  const prevCountdownRef = useRef<number | null>(null)
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS)
  const workoutRef = useRef<Workout | null>(null)
  const appStateRef = useRef<AppStateStatus>(AppState.currentState)
  const liveActivityIdRef = useRef<string | null>(null)
  const liveActivityIssueReportedRef = useRef(false)
  const iosBackgroundSnapshotRef = useRef<IosBackgroundSnapshot | null>(null)

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  // A missing Live Activity only costs the Lock Screen tile — the workout keeps
  // running either way, so this stays a diagnostic and never interrupts the user.
  const reportLiveActivityIssue = useCallback((title: string, message: string, error?: unknown) => {
    console.warn(title, message, error)
    if (liveActivityIssueReportedRef.current) return
    liveActivityIssueReportedRef.current = true
    void trackEvent('live_activity_unavailable', { title, message })
  }, [])

  useEffect(() => {
    void ensureNotificationPermission()
  }, [])

  const updateRounds = useCallback((next: number) => {
    roundsRef.current = Math.max(0, next)
    setRounds(roundsRef.current)
  }, [])

  const updateResult = useCallback((next: number | null) => {
    resultRef.current = next
    setResultSeconds(next)
  }, [])

  // Writes the current session to history, at most once per run.
  const recordSession = useCallback(() => {
    const state = timerEngine.getState()
    if (!hasStartedRef.current || state.status === 'idle') return
    hasStartedRef.current = false

    const elapsed = startTimeRef.current
      ? Math.round((Date.now() - startTimeRef.current) / 1000)
      : Math.round(state.elapsedTotal)

    // AMRAP and For Time are done once their work block is, cool-down or not.
    const workBlockDone = (state.mode === 'amrap' && state.currentPhase === 'cooldown')
      || (state.mode === 'fortime' && resultRef.current !== null)

    void addHistoryEntry({
      id:              generateId(),
      workoutId,
      workoutName:     state.workoutName,
      timestamp:       Date.now(),
      completed:       state.status === 'complete' || workBlockDone,
      durationSeconds: elapsed,
      mode:            state.mode,
      rounds:          state.mode === 'amrap' ? roundsRef.current : undefined,
      resultSeconds:   state.mode === 'fortime' ? resultRef.current ?? undefined : undefined,
    })
  }, [workoutId])

  useEffect(() => {
    if (!isBackgroundControlled) return

    let disposed = false

    const syncFromBackground = async () => {
      const bgState = await readBackgroundState()
      if (!bgState || disposed) return
      setTimerState(previous => mergeBgState(previous, bgState) ?? previous)
    }

    void syncFromBackground()
    const intervalId = setInterval(() => {
      void syncFromBackground()
    }, 250)

    return () => {
      disposed = true
      clearInterval(intervalId)
    }
  }, [isBackgroundControlled])

  // ── Background / foreground handling ────────────────────────────────────────
  useEffect(() => {
    const handleAppStateChange = async (nextState: AppStateStatus) => {
      const prevState = appStateRef.current
      appStateRef.current = nextState

      const engineState = timerEngine.getState()
      const isLeavingForeground = prevState === 'active' && nextState !== 'active'
      const isReturningToForeground = prevState !== 'active' && nextState === 'active'

      // Background the session into the foreground service so the workout
      // continues from the notification shade instead of PiP.
      if (
        isLeavingForeground
        && workoutRef.current
        && engineState.status === 'running'
      ) {
        try {
          const workout = workoutRef.current
          const { sequence: seq, stepIndex: currentStep } = timerEngine.getSequence()

          if (Platform.OS === 'android') {
            const notificationsAllowed = await ensureNotificationPermission()
            if (!notificationsAllowed) {
              console.warn('Background timer skipped because notification permission was denied.')
              return
            }

            const currentSettings = settingsRef.current

            await startBackgroundTimer({
              sequence:    seq,
              stepIndex:   currentStep,
              countdown:   engineState.countdown,
              status:      'running',
              totalReps:   engineState.totalReps,
              currentRep:  engineState.currentRep,
              workoutName: engineState.workoutName,
              elapsedTotal: engineState.elapsedTotal,
              mode: engineState.mode,
              audio: {
                soundCues: currentSettings.soundCues,
                voiceCues: workout.voiceCues !== undefined ? workout.voiceCues : currentSettings.voiceCues,
                countdownBeeps: currentSettings.countdownBeeps,
                finalCountdown: currentSettings.finalCountdown,
                soundTheme: workout.soundTheme ?? currentSettings.soundTheme,
                vibrationCues: currentSettings.vibrationCues,
              },
              phaseColors: currentSettings.phaseColors,
            })

            setIsBackgroundControlled(true)
            timerEngine.pause()
          } else {
            // Avoid the iOS background audio/service path and reconcile by wall clock on resume.
            iosBackgroundSnapshotRef.current = {
              sequence: seq,
              stepIndex: currentStep,
              countdown: engineState.countdown,
              elapsedTotal: engineState.elapsedTotal,
              capturedAt: Date.now(),
            }
            timerEngine.pause()
          }
        } catch (error) {
          console.error('Failed to start background timer service', error)
        }
      }

      if (isReturningToForeground) {
        if (Platform.OS === 'android' && (isBackgroundTimerRunning() || isBackgroundControlled)) {
          const bgState = await readBackgroundState()
          if (bgState) {
            if (bgState.resultSeconds !== undefined) updateResult(bgState.resultSeconds)
            timerEngine.jumpToPosition(
              bgState.stepIndex,
              bgState.countdown,
              bgState.status,
              bgState.elapsedTotal
            )
          }
          await stopBackgroundTimer()
          setIsBackgroundControlled(false)
        } else if (Platform.OS === 'ios' && iosBackgroundSnapshotRef.current) {
          const restored = advanceIosBackgroundSnapshot(iosBackgroundSnapshotRef.current)
          iosBackgroundSnapshotRef.current = null
          timerEngine.jumpToPosition(
            restored.stepIndex,
            restored.countdown,
            restored.status,
            restored.elapsedTotal
          )
        }
      }
    }

    const sub = AppState.addEventListener('change', handleAppStateChange)
    return () => sub.remove()
  }, [isBackgroundControlled])

  // Load workout and subscribe to engine on mount
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', event => {
      if (allowCloseRef.current) return
      event.preventDefault()
    })

    return unsubscribe
  }, [navigation])

  useEffect(() => {
    let cancelled = false

    async function init() {
      const [workouts, favs, appSettings] = await Promise.all([
        getWorkouts(),
        getFavourites(),
        getSettings(),
      ])
      if (cancelled) return

      const found = workouts.find(w => w.id === workoutId)
      if (!found) return

      setSettings(appSettings)
      setWorkout(found)
      workoutRef.current = found
      setIsFavourite(favs.includes(workoutId))
      await setLastWorkoutId(workoutId)

      // Load but do NOT start — user taps the circle to start
      timerEngine.load(found)
    }

    init()

    const unsubTick = timerEngine.onTick(state => {
      const currentSettings = settingsRef.current
      const previousCountdown = prevCountdownRef.current

      const isCountdownTick = (
        state.status === 'running'
        && currentSettings.finalCountdown > 0
        && previousCountdown !== null
        && state.countdown < previousCountdown
        && state.countdown > 0
        && state.countdown <= currentSettings.finalCountdown
      )

      const w = workoutRef.current
      const effectiveTheme = w?.soundTheme ?? currentSettings.soundTheme
      const effectiveVoice = w?.voiceCues !== undefined ? w.voiceCues : currentSettings.voiceCues

      if (isCountdownTick && currentSettings.soundCues && currentSettings.countdownBeeps) {
        cuePlayer.play(effectiveTheme)
      }

      if (isCountdownTick && effectiveVoice) {
        cuePlayer.speak(String(state.countdown))
      } else if (
        effectiveVoice
        && state.status === 'running'
        && previousCountdown !== null
        && state.countdown < previousCountdown
        && isHalfway(state.currentPhase, state.countdown, state.phaseDuration)
      ) {
        cuePlayer.speak(t('voice.halfway'))
      }

      if (
        currentSettings.vibrationCues
        && state.status === 'running'
        && previousCountdown !== null
        && state.countdown < previousCountdown
        && isWorkWarningTick(state.nextPhase, state.countdown)
      ) {
        buzzShort()
      }

      prevCountdownRef.current = state.countdown

      if (!hasStartedRef.current && state.status === 'running') {
        hasStartedRef.current = true
        startTimeRef.current = Date.now()
        if (workoutRef.current) {
          void trackEvent('workout_started', {
            ...workoutAnalyticsParams(workoutRef.current),
            source: 'active',
          })
        }

        // Start Live Activity on first run tick
        if (isLiveActivitySupported() && !liveActivityIdRef.current && workoutRef.current) {
          const phaseColor = currentSettings.phaseColors[state.currentPhase as keyof typeof currentSettings.phaseColors]
            ?? currentSettings.phaseColors.work
          startLiveActivity({
            workoutName: state.workoutName,
            initialState: liveActivityState({
              mode: state.mode,
              phase: state.currentPhase,
              phaseName: phaseLabel(state.currentPhase, state.mode),
              colorHex: phaseColor,
              countdown: state.countdown,
              phaseDuration: state.phaseDuration,
              currentRep: state.currentRep,
              totalReps: state.totalReps,
              isPaused: false,
            }),
          }).then(async id => {
            if (!id) {
              const status = await getLiveActivitySupportStatus()
              const reasonDetail = status.reason === 'activities_disabled'
                ? 'Live Activities are disabled on this iPhone or for this app. Check Settings > Touch ID & Passcode > Allow Access When Locked > Live Activities, and also the app-specific Live Activities setting if it appears.'
                : status.reason === 'ios_version_too_old'
                  ? `Live Activities require iOS 16.2 or later. This device reports iOS ${status.osVersion ?? 'unknown'}.`
                  : 'The Live Activity did not start. The timer will keep running in the background, but nothing will appear on the Lock Screen.'
              reportLiveActivityIssue('Live Activity unavailable', reasonDetail)
              return
            }

            liveActivityIdRef.current = id
            void persistLiveActivityId(id)
          }).catch(async error => {
            const status = await getLiveActivitySupportStatus()
            const deviceContext = Platform.OS === 'ios'
              ? `Status: ${status.reason}${status.osVersion ? ` on iOS ${status.osVersion}` : ''}.`
              : 'This device is not using the iOS Live Activity path.'
            reportLiveActivityIssue(
              'Live Activity failed to start',
              `${deviceContext} The workout will still run, but the Lock Screen tile was not created.`,
              error,
            )
          })
        } else if (Platform.OS === 'ios' && !liveActivityIdRef.current && workoutRef.current) {
          void getLiveActivitySupportStatus().then(status => {
            if (!status.isAvailable) {
              const message = status.reason === 'activities_disabled'
                ? 'Live Activities are currently disabled on this iPhone or for this app, so nothing can appear on the Lock Screen.'
                : `Live Activities are unavailable on this device configuration${status.osVersion ? ` (iOS ${status.osVersion})` : ''}.`
              reportLiveActivityIssue('Live Activity unavailable', message)
            }
          })
        }
      }
      setTimerState({ ...state })
    })

    const unsubPhase = timerEngine.onPhaseChange((phase) => {
      // A new step (including a replayed one) must not count as a countdown tick.
      prevCountdownRef.current = null
      // A work block that starts, or is replayed, starts with a clean score.
      if (phase === 'work') {
        const { mode } = timerEngine.getState()
        if (mode === 'amrap') updateRounds(0)
        if (mode === 'fortime') updateResult(null)
      }
      const currentSettings = settingsRef.current
      const w = workoutRef.current
      const effectiveTheme = w?.soundTheme ?? currentSettings.soundTheme
      const effectiveVoice = w?.voiceCues !== undefined ? w.voiceCues : currentSettings.voiceCues
      if (currentSettings.soundCues) {
        cuePlayer.play(effectiveTheme)
      }
      if (effectiveVoice) {
        const { currentRep, totalReps, mode } = timerEngine.getState()
        cuePlayer.speak(phaseCueText(phase, currentRep, totalReps, mode))
      }
      if (currentSettings.vibrationCues) {
        buzzForPhaseStart(phase)
      }

      // Update Live Activity for new phase
      const engineState = timerEngine.getState()
      if (liveActivityIdRef.current && engineState.status === 'running') {
        const phaseColor = currentSettings.phaseColors[phase as keyof typeof currentSettings.phaseColors]
          ?? currentSettings.phaseColors.work
        updateLiveActivity(liveActivityIdRef.current, liveActivityState({
          mode: engineState.mode,
          phase,
          phaseName: phaseLabel(phase, engineState.mode),
          colorHex: phaseColor,
          countdown: engineState.countdown,
          phaseDuration: engineState.phaseDuration,
          currentRep: engineState.currentRep,
          totalReps: engineState.totalReps,
          isPaused: false,
        })).catch(() => {})
      }
    })

    const unsubComplete = timerEngine.onComplete(() => {
      const currentSettings = settingsRef.current
      const w = workoutRef.current
      const state = timerEngine.getState()
      void trackEvent('workout_completed', {
        workout_id: workoutId,
        workout_name: state.workoutName,
        elapsed_seconds: Math.round(state.elapsedTotal),
        total_reps: state.totalReps,
        mode: state.mode,
        rounds: state.mode === 'amrap' ? roundsRef.current : undefined,
        result_seconds: state.mode === 'fortime' ? resultRef.current : undefined,
      })
      const effectiveVoice = w?.voiceCues !== undefined ? w.voiceCues : currentSettings.voiceCues
      if (effectiveVoice) {
        cuePlayer.speak(t('voice.complete'))
      }
      // Without a cool-down, this is the only signal that the last work phase ended.
      if (currentSettings.vibrationCues && state.currentPhase === 'work') {
        buzzLong()
      }
      if (liveActivityIdRef.current) {
        endLiveActivity(liveActivityIdRef.current).catch(() => {})
        liveActivityIdRef.current = null
        void persistLiveActivityId(null)
      }
    })

    return () => {
      cancelled = true
      unsubTick()
      unsubPhase()
      unsubComplete()
    }
  }, [workoutId])

  // Save history and clean up background service on unmount
  useEffect(() => {
    return () => {
      void deactivateKeepAwake()
      stopBackgroundTimer()
      iosBackgroundSnapshotRef.current = null

      if (liveActivityIdRef.current) {
        endLiveActivity(liveActivityIdRef.current).catch(() => {})
        liveActivityIdRef.current = null
        void persistLiveActivityId(null)
      }

      recordSession()
      timerEngine.stop()
    }
  }, [])

  // Keep screen on while running, allow sleep when paused/complete/idle
  useEffect(() => {
    if (timerState?.status === 'running') {
      void activateKeepAwakeAsync()
    } else {
      void deactivateKeepAwake()
    }
  }, [timerState?.status])

  // Circle only starts or resumes — never pauses. Prevents accidental mid-workout pauses.
  // In AMRAP, a tap during the work block counts a round.
  const handleCircleTap = useCallback(() => {
    const { status, mode, currentPhase } = timerEngine.getState()
    const now = Date.now()
    if (status === 'idle' || status === 'paused') {
      lastRoundTapRef.current = now // a double tap to start is not a round
      timerEngine.start()
      return
    }

    if (status !== 'running' || mode !== 'amrap' || currentPhase !== 'work') return
    if (now - lastRoundTapRef.current < ROUND_TAP_DEBOUNCE_MS) return
    lastRoundTapRef.current = now
    updateRounds(roundsRef.current + 1)
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {})
  }, [updateRounds])

  // Phase changes only push to the Live Activity while running, and +10s rest is not
  // a phase change, so manual controls push the current position themselves.
  const syncLiveActivity = useCallback(() => {
    const state = timerEngine.getState()
    if (!liveActivityIdRef.current || state.status === 'complete') return

    const { phaseColors } = settingsRef.current
    updateLiveActivity(liveActivityIdRef.current, liveActivityState({
      mode: state.mode,
      phase: state.currentPhase,
      phaseName: phaseLabel(state.currentPhase, state.mode),
      colorHex: phaseColors[state.currentPhase] ?? phaseColors.work,
      countdown: state.countdown,
      phaseDuration: state.phaseDuration,
      currentRep: state.currentRep,
      totalReps: state.totalReps,
      isPaused: state.status === 'paused',
    })).catch(() => {})
  }, [])

  const handlePauseResume = useCallback(async () => {
    if (isBackgroundControlled) {
      const bgState = await readBackgroundState()
      if (!bgState) return

      if (bgState.status === 'running') {
        await trackEvent('workout_paused', {
          workout_id: workoutId,
          workout_name: bgState.workoutName,
          phase: bgState.currentPhase,
          rep: bgState.currentRep,
          seconds_left: bgState.countdown,
        })
        await pauseBackgroundTimer()
      } else if (bgState.status === 'paused') {
        await trackEvent('workout_resumed', {
          workout_id: workoutId,
          workout_name: bgState.workoutName,
          phase: bgState.currentPhase,
          rep: bgState.currentRep,
          seconds_left: bgState.countdown,
        })
        await resumeBackgroundTimer()
      }
      return
    }

    const state = timerEngine.getState()
    if (state.status === 'running') {
      await trackEvent('workout_paused', {
        workout_id: workoutId,
        workout_name: state.workoutName,
        phase: state.currentPhase,
        rep: state.currentRep,
        seconds_left: state.countdown,
      })
      timerEngine.pause()
      // Update Live Activity to show paused state
      syncLiveActivity()
      return
    }

    if (state.status === 'idle' || state.status === 'paused') {
      await trackEvent(state.status === 'paused' ? 'workout_resumed' : 'workout_started', {
        workout_id: workoutId,
        workout_name: state.workoutName,
        phase: state.currentPhase,
        rep: state.currentRep,
        seconds_left: state.countdown,
        source: state.status === 'paused' ? 'active' : 'circle_or_button',
      })
      timerEngine.start()
      // Update Live Activity back to running
      syncLiveActivity()
    }
  }, [isBackgroundControlled, syncLiveActivity])

  const handleSkip = useCallback(async () => {
    const state = timerEngine.getState()
    // Not awaited: a second tap in the gap would skip the next phase too.
    void trackEvent('workout_skipped', {
      workout_id: workoutId,
      workout_name: state.workoutName,
      phase: state.currentPhase,
      rep: state.currentRep,
      seconds_left: state.countdown,
    })
    if (isBackgroundControlled) {
      await skipBackgroundStep()
      return
    }

    // Skipping a For Time work block is finishing it.
    const current = timerEngine.getState()
    if (countsUp(current.mode, current.currentPhase)) {
      updateResult(current.phaseDuration - current.countdown)
    }
    timerEngine.skipToNextStep()
    syncLiveActivity()
  }, [isBackgroundControlled, syncLiveActivity])

  // The background service only runs while the app is away, so these act on the engine alone.
  const handleStepControl = useCallback((control: 'back' | 'restart' | 'add_rest') => {
    if (isBackgroundControlled) return
    const state = timerEngine.getState()
    void trackEvent(`workout_${control}`, {
      workout_id: workoutId,
      workout_name: state.workoutName,
      phase: state.currentPhase,
      rep: state.currentRep,
      seconds_left: state.countdown,
    })

    if (control === 'back') timerEngine.previousStep()
    else if (control === 'restart') timerEngine.restartStep()
    else timerEngine.extendRest(REST_EXTENSION_SECONDS)

    syncLiveActivity()
  }, [isBackgroundControlled, syncLiveActivity])

  const handleExit = useCallback(() => {
    const state = timerEngine.getState()
    void trackEvent('workout_exited', {
      workout_id: workoutId,
      workout_name: state.workoutName,
      status: state.status,
      elapsed_seconds: Math.round(state.elapsedTotal),
    })
    allowCloseRef.current = true
    navigation.goBack()
  }, [navigation])

  const handleToggleFavourite = useCallback(async () => {
    const updated = await toggleFavourite(workoutId)
    setIsFavourite(updated.includes(workoutId))
    if (workoutRef.current) {
      await trackEvent('workout_favourite', {
        ...workoutAnalyticsParams(workoutRef.current),
        source: 'active',
        is_favourite: updated.includes(workoutId),
      })
    }
  }, [workoutId])

  const handleStartAgain = useCallback(async () => {
    const workouts = await getWorkouts()
    const workout = workouts.find(w => w.id === workoutId)
    if (!workout) return
    await trackEvent('workout_restarted', {
      ...workoutAnalyticsParams(workout),
      source: 'complete_screen',
    })
    recordSession()
    updateRounds(0)
    updateResult(null)
    hasStartedRef.current = false
    startTimeRef.current = 0
    timerEngine.load(workout)
  }, [workoutId])

  if (!timerState) {
    return <View style={[styles.root, { backgroundColor: C.bg }]} />
  }

  const isDone  = timerState.status === 'complete'
  const { mode } = timerState
  const isOpenBlock = (mode === 'amrap' || mode === 'fortime') && timerState.currentPhase === 'work'
  const inProgress = timerState.status === 'running' || timerState.status === 'paused'
  // An open block is ended with Finish (For Time) or by its cap, never skipped.
  const canSkip = !isOpenBlock && timerState.nextPhase !== null
  const canGoBack = timerEngine.canGoBack()
  const showNextDuration = !isUncapped(mode, timerState.nextPhaseDuration)

  // Completion screen
  if (isDone) {
    return (
      <View style={[styles.root, { backgroundColor: C.bg }, safeAreaPadding]}>
        <StatusBar barStyle={theme === 'dark' ? 'light-content' : 'dark-content'} />
        <View style={styles.doneContainer}>
          <View style={[styles.doneCircle, { backgroundColor: settings.phaseColors.complete }]}>
            <View style={styles.doneCheck}>
              <Svg width={72} height={72} viewBox="0 0 72 72" fill="none">
                <Path
                  d="M22 36 L32 46 L50 28"
                  stroke="#FFFFFF"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </View>
            <Text style={styles.doneName}>{timerState.workoutName}</Text>
            {mode === 'amrap' ? (
              // The last round is often tapped late, so it can be fixed here.
              <View style={styles.roundsRow}>
                <TouchableOpacity style={styles.roundsBtn} onPress={() => updateRounds(rounds - 1)} hitSlop={8}>
                  <Text style={styles.roundsBtnText}>−</Text>
                </TouchableOpacity>
                <Text style={styles.doneStats}>{t('workout.roundCount', { count: rounds })}</Text>
                <TouchableOpacity style={styles.roundsBtn} onPress={() => updateRounds(rounds + 1)} hitSlop={8}>
                  <Text style={styles.roundsBtnText}>+</Text>
                </TouchableOpacity>
              </View>
            ) : mode === 'fortime' ? (
              <Text style={styles.doneStats}>
                {resultSeconds === null ? t('workout.capReached') : t('workout.finishedIn')}
              </Text>
            ) : timerState.totalReps > 1 ? (
              <Text style={styles.doneStats}>
                {t(mode === 'emom' ? 'workout.roundsComplete' : 'workout.repsComplete', { count: timerState.totalReps })}
              </Text>
            ) : null}
            <Text style={styles.doneTime}>
              {mode === 'fortime' && resultSeconds !== null
                ? formatClock(resultSeconds)
                : formatTotal(timerState.elapsedTotal)}
            </Text>
          </View>
          <TouchableOpacity style={styles.doneBtn} onPress={handleStartAgain}>
            <Text style={styles.doneBtnText}>{t('workout.startAgain')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.doneSecondaryBtn}
            onPress={() => {
              allowCloseRef.current = true
              navigation.goBack()
            }}
          >
            <Text style={styles.doneSecondaryText}>{t('workout.backToLibrary')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    )
  }

  return (
    <View style={styles.root}>
      <StatusBar barStyle={theme === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={[styles.safe, safeAreaPadding]}>

        {/* Top bar */}
        <View style={styles.topBar}>
          {/* Star / favourite */}
          <TouchableOpacity
            onPress={handleToggleFavourite}
            style={styles.topBtn}
            hitSlop={12}
          >
            <Svg width={22} height={22} viewBox="0 0 20 20" fill="none">
              <Path
                d="M10 2.8L12.15 7.16L16.95 7.86L13.48 11.25L14.3 16.02L10 13.76L5.7 16.02L6.52 11.25L3.05 7.86L7.85 7.16L10 2.8Z"
                fill={isFavourite ? '#FBBF24' : 'none'}
                stroke={isFavourite ? '#FBBF24' : C.textTertiary}
                strokeWidth={1.6}
                strokeLinejoin="round"
              />
            </Svg>
          </TouchableOpacity>

          <Text style={styles.workoutName} numberOfLines={1}>
            {timerState.workoutName}
          </Text>

          {/* Pause/resume stays small so the central timer remains primary. */}
          {timerState.status !== 'idle' && timerState.status !== 'complete' ? (
            <TouchableOpacity
              onPress={() => void handlePauseResume()}
              style={styles.pauseBtn}
              hitSlop={8}
            >
              <Text style={styles.pauseBtnText}>
                {timerState.status === 'paused' ? t('workout.resume') : t('workout.pause')}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.topBtnPlaceholder} />
          )}
        </View>

        {/* Circular timer — tap to start/pause */}
        <View style={styles.timerArea}>
          <CircularTimer
            state={timerState}
            onPress={handleCircleTap}
            rounds={rounds}
            phaseColors={{
              ...settings.phaseColors,
              ...(workout?.workColor ? { work: workout.workColor } : {}),
              ...(workout?.restColor ? { rest: workout.restColor } : {}),
            }}
          />
        </View>

        {/* Next phase info */}
        <View style={styles.nextArea}>
          {timerState.nextPhase ? (
            <>
              <Text style={styles.nextLabel}>
                {nextPhaseLabel(timerState.nextPhase, mode, timerState.currentPhase)}
              </Text>
              {showNextDuration ? (
                <Text style={styles.nextDuration}>
                  {formatDuration(timerState.nextPhaseDuration)}
                </Text>
              ) : null}
            </>
          ) : isOpenBlock ? null : (
            <Text style={styles.nextLabel}>{t('workout.lastPhase')}</Text>
          )}
          {inProgress ? (
            <View style={styles.controls}>
              {/* Always takes up its row, so the buttons below don't move between phases. */}
              {mode === 'fortime' && isOpenBlock ? (
                <TouchableOpacity
                  style={[styles.controlBtn, styles.finishBtn]}
                  onPress={() => void handleSkip()}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.controlBtnText, styles.finishBtnText]}>{t('workout.finish')}</Text>
                </TouchableOpacity>
              ) : mode === 'amrap' && isOpenBlock ? (
                <TouchableOpacity
                  style={[styles.controlBtn, rounds === 0 && styles.controlDisabled]}
                  onPress={() => updateRounds(rounds - 1)}
                  disabled={rounds === 0}
                  activeOpacity={0.7}
                >
                  <Text style={styles.controlBtnText}>{t('workout.undoRound')}</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.controlBtn, timerState.currentPhase !== 'rest' && styles.controlHidden]}
                  onPress={() => handleStepControl('add_rest')}
                  disabled={timerState.currentPhase !== 'rest'}
                  activeOpacity={0.7}
                >
                  <Text style={styles.controlBtnText}>{t('workout.addRest', { count: REST_EXTENSION_SECONDS })}</Text>
                </TouchableOpacity>
              )}
              <View style={styles.controlRow}>
                <TouchableOpacity
                  style={[styles.controlBtn, !canGoBack && styles.controlDisabled]}
                  onPress={() => handleStepControl('back')}
                  disabled={!canGoBack}
                  activeOpacity={0.7}
                >
                  <Text style={styles.controlBtnText}>{t('workout.back')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.controlBtn}
                  onPress={() => handleStepControl('restart')}
                  activeOpacity={0.7}
                >
                  <Text style={styles.controlBtnText}>{t('workout.restart')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.controlBtn, !canSkip && styles.controlDisabled]}
                  onPress={() => void handleSkip()}
                  disabled={!canSkip}
                  activeOpacity={0.7}
                >
                  <Text style={styles.controlBtnText}>{t('workout.skipAhead')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </View>

        {/* Exit */}
        <View style={styles.exitArea}>
          <ExitButton onExit={handleExit} />
        </View>

      </View>
    </View>
  )
}

function createStyles(C: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: C.bg,
    },
    safe: {
      flex: 1,
      backgroundColor: C.bg,
    },
    topBar: {
      flexDirection:     'row',
      alignItems:        'center',
      justifyContent:    'space-between',
      paddingHorizontal: Spacing.lg,
      paddingTop:        Spacing.sm,
      paddingBottom:     Spacing.md,
    },
    workoutName: {
      flex:         1,
      fontSize:     FontSize.sm,
      fontWeight:   FontWeight.medium,
      color:        C.textSecondary,
      textAlign:    'center',
      marginHorizontal: Spacing.sm,
    },
    topBtn: {
      width:           40,
      height:          40,
      alignItems:      'center',
      justifyContent:  'center',
    },
    topBtnPlaceholder: {
      width: 40,
    },
    pauseBtn: {
      paddingVertical:   6,
      paddingHorizontal: Spacing.sm,
      borderRadius:      20,
      borderWidth:       1,
      borderColor:       'rgba(239,68,68,0.6)',
    },
    pauseBtnText: {
      fontSize:      FontSize.xs,
      fontWeight:    FontWeight.semibold,
      color:         'rgba(239,68,68,0.9)',
      letterSpacing: 0.5,
    },
    timerArea: {
      flex:           1,
      alignItems:     'center',
      justifyContent: 'center',
    },
    nextArea: {
      alignItems:    'center',
      paddingBottom: Spacing.lg,
      gap:           2,
    },
    nextLabel: {
      fontSize:   FontSize.md,
      fontWeight: FontWeight.medium,
      color:      C.textSecondary,
    },
    nextDuration: {
      fontSize: FontSize.sm,
      color:    C.textTertiary,
    },
    controls: {
      marginTop:         Spacing.md,
      alignItems:        'center',
      gap:               Spacing.sm,
      paddingHorizontal: Spacing.md,
    },
    controlRow: {
      flexDirection:  'row',
      flexWrap:       'wrap',
      justifyContent: 'center',
      gap:            Spacing.sm,
    },
    controlBtn: {
      paddingHorizontal: Spacing.md,
      paddingVertical:   Spacing.sm,
      borderRadius:      Radius.pill,
      borderWidth:       1,
      borderColor:       C.border,
      backgroundColor:   C.bgCard,
    },
    controlBtnText: {
      fontSize:   FontSize.sm,
      fontWeight: FontWeight.semibold,
      color:      C.accent,
    },
    finishBtn: {
      paddingHorizontal: Spacing.xxl,
      borderColor:       C.accent,
      backgroundColor:   C.accent,
    },
    finishBtnText: {
      color: C.accentText,
    },
    roundsRow: {
      flexDirection: 'row',
      alignItems:    'center',
      gap:           Spacing.md,
    },
    roundsBtn: {
      width:           36,
      height:          36,
      borderRadius:    18,
      alignItems:      'center',
      justifyContent:  'center',
      backgroundColor: 'rgba(255,255,255,0.2)',
    },
    roundsBtnText: {
      fontSize:   FontSize.xl,
      fontWeight: FontWeight.bold,
      color:      '#FFFFFF',
    },
    controlDisabled: {
      opacity: 0.35,
    },
    controlHidden: {
      opacity: 0,
    },
    exitArea: {
      paddingBottom: Spacing.xl,
      alignItems:    'center',
    },
    doneContainer: {
      flex:            1,
      alignItems:      'center',
      justifyContent:  'center',
      gap:             Spacing.md,
      paddingHorizontal: Spacing.xl,
    },
    doneCircle: {
      width:           '88%',
      maxWidth:        360,
      aspectRatio:     1,
      borderRadius:    999,
      alignItems:      'center',
      justifyContent:  'center',
      gap:             Spacing.sm,
      paddingHorizontal: Spacing.xl,
      paddingVertical: Spacing.xxl,
    },
    doneCheck: {
      marginBottom: Spacing.md,
    },
    doneName: {
      fontSize:   FontSize.xxl,
      fontWeight: FontWeight.bold,
      color:      '#FFFFFF',
      textAlign:  'center',
    },
    doneStats: {
      fontSize: FontSize.lg,
      color:    'rgba(255,255,255,0.84)',
      textAlign: 'center',
    },
    doneTime: {
      fontSize:   FontSize.xxl,
      fontWeight: FontWeight.heavy,
      color:      '#FFFFFF',
      fontVariant: ['tabular-nums'],
    },
    doneBtn: {
      marginTop:         Spacing.xl,
      backgroundColor:   '#FFFFFF',
      borderRadius:      100,
      paddingVertical:   Spacing.md,
      paddingHorizontal: Spacing.xxl,
    },
    doneBtnText: {
      fontSize:   FontSize.lg,
      fontWeight: FontWeight.semibold,
      color:      C.accent,
    },
    doneSecondaryBtn: {
      paddingVertical: Spacing.sm,
    },
    doneSecondaryText: {
      fontSize: FontSize.md,
      color:    C.textSecondary,
    },
  })
}

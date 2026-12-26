import { AppState, AppStateStatus, Platform } from 'react-native'
import {
  getTrackingPermissionsAsync,
  PermissionStatus,
  requestTrackingPermissionsAsync,
} from 'expo-tracking-transparency'

// iOS silently refuses to present the ATT prompt unless the app is foreground
// active, so a request fired while the splash screen is still up resolves to
// DENIED without ever showing the dialog.
function waitUntilActive(timeoutMs = 10000): Promise<boolean> {
  if (AppState.currentState === 'active') return Promise.resolve(true)

  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let subscription: ReturnType<typeof AppState.addEventListener> | null = null

    const finish = (didBecomeActive: boolean) => {
      if (timer) clearTimeout(timer)
      subscription?.remove()
      resolve(didBecomeActive)
    }

    subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') finish(true)
    })

    timer = setTimeout(() => finish(AppState.currentState === 'active'), timeoutMs)
  })
}

let pendingRequest: Promise<PermissionStatus | null> | null = null

async function requestOnce(): Promise<PermissionStatus | null> {
  const current = await getTrackingPermissionsAsync()
  if (current.status !== PermissionStatus.UNDETERMINED) {
    return current.status
  }

  const becameActive = await waitUntilActive()
  if (!becameActive) {
    // Leave the status UNDETERMINED so the next foreground pass can prompt.
    return null
  }

  const next = await requestTrackingPermissionsAsync()
  return next.status
}

export async function requestTrackingPermissionIfNeeded(): Promise<PermissionStatus | null> {
  if (Platform.OS !== 'ios') {
    return null
  }

  // Concurrent callers must share one request — iOS only ever shows the prompt once.
  if (!pendingRequest) {
    pendingRequest = requestOnce()
      .catch(error => {
        console.warn('Tracking permission request failed', error)
        return null
      })
      .finally(() => {
        pendingRequest = null
      })
  }

  return pendingRequest
}

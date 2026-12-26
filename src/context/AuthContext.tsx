import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import auth from '@react-native-firebase/auth'
import type { FirebaseAuthTypes } from '@react-native-firebase/auth'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  signInWithGoogle,
  getGoogleSignInErrorMessage,
  isGoogleSignInCancelled,
  signInWithApple,
  getAppleSignInErrorMessage,
  isAppleSignInCancelled,
  signInWithEmail,
  createAccountWithEmail,
  sendPasswordReset,
  signOut as authSignOut,
  assertRecentSignIn,
  deleteCurrentUser,
  isAppleAuthAvailable,
} from '../auth/authService'
import { clearLocalAccountData, deleteAccountData, syncOnSignIn } from '../data/syncService'
import { setAnalyticsUser, trackEvent } from '../lib/analytics'

const GUEST_KEY = '@auth_guest'

// ─── Types ────────────────────────────────────────────────────────────────────

interface AuthContextValue {
  user:           FirebaseAuthTypes.User | null
  isGuest:        boolean
  loading:        boolean
  appleAvailable: boolean
  signInGoogle:        () => Promise<void>
  signInApple:         () => Promise<void>
  signInEmail:         (email: string, password: string) => Promise<void>
  createAccountEmail:  (email: string, password: string) => Promise<void>
  resetPassword:       (email: string) => Promise<void>
  continueAsGuest:     () => Promise<void>
  signOut:             () => Promise<void>
  deleteAccount:       () => Promise<void>
  getGoogleErrorMessage: (error: unknown) => string
  isGoogleCancel: (error: unknown) => boolean
  getAppleErrorMessage: (error: unknown) => string
  isAppleCancel: (error: unknown) => boolean
}

// ─── Context ──────────────────────────────────────────────────────────────────

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user,    setUser]    = useState<FirebaseAuthTypes.User | null>(null)
  const [isGuest, setIsGuest] = useState(false)
  const [loading, setLoading] = useState(true)

  const appleAvailable = isAppleAuthAvailable()

  useEffect(() => {
    // Restore guest flag
    AsyncStorage.getItem(GUEST_KEY)
      .then(val => {
        if (val === 'true') setIsGuest(true)
      })
      .catch(error => {
        console.warn('Failed to restore guest session', error)
      })

    const loadingFallback = setTimeout(() => {
      setLoading(current => {
        if (current) {
          console.warn('Auth state restore timed out; continuing without cached session.')
        }
        return false
      })
    }, 5000)

    // Firebase persists its own session — this fires immediately with
    // the cached user (or null) so we can gate the navigator.
    const unsubscribe = auth().onAuthStateChanged(u => {
      clearTimeout(loadingFallback)
      setUser(u)
      setLoading(false)
      void setAnalyticsUser(u)
    })

    return () => {
      clearTimeout(loadingFallback)
      unsubscribe()
    }
  }, [])

  const signInGoogle = useCallback(async () => {
    await signInWithGoogle()
    await AsyncStorage.removeItem(GUEST_KEY)
    setIsGuest(false)
    const uid = auth().currentUser?.uid
    if (uid) syncOnSignIn(uid).catch(console.error)
    await trackEvent('auth_sign_in', { method: 'google' })
  }, [])

  const signInApple = useCallback(async () => {
    await signInWithApple()
    await AsyncStorage.removeItem(GUEST_KEY)
    setIsGuest(false)
    const uid = auth().currentUser?.uid
    if (uid) syncOnSignIn(uid).catch(console.error)
    await trackEvent('auth_sign_in', { method: 'apple' })
  }, [])

  const signInEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmail(email, password)
    await AsyncStorage.removeItem(GUEST_KEY)
    setIsGuest(false)
    const uid = auth().currentUser?.uid
    if (uid) syncOnSignIn(uid).catch(console.error)
    await trackEvent('auth_sign_in', { method: 'email' })
  }, [])

  const createAccountEmail = useCallback(async (email: string, password: string) => {
    await createAccountWithEmail(email, password)
    await AsyncStorage.removeItem(GUEST_KEY)
    setIsGuest(false)
    const uid = auth().currentUser?.uid
    if (uid) syncOnSignIn(uid).catch(console.error)
    await trackEvent('auth_sign_up', { method: 'email' })
  }, [])

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordReset(email)
    await trackEvent('auth_password_reset', { method: 'email' })
  }, [])

  const continueAsGuest = useCallback(async () => {
    await AsyncStorage.setItem(GUEST_KEY, 'true')
    setIsGuest(true)
    await trackEvent('auth_guest_continue')
  }, [])

  const signOut = useCallback(async () => {
    await authSignOut()
    await AsyncStorage.removeItem(GUEST_KEY)
    setIsGuest(false)
    await trackEvent('auth_sign_out')
  }, [])

  const deleteAccount = useCallback(async () => {
    const uid = auth().currentUser?.uid
    if (!uid) throw new Error('No signed-in user found.')

    await assertRecentSignIn()
    await deleteAccountData(uid)
    await deleteCurrentUser()
    await clearLocalAccountData()
    await AsyncStorage.removeItem(GUEST_KEY)
    setIsGuest(false)
    await trackEvent('auth_delete_account')
  }, [])

  return (
    <AuthContext.Provider value={{
      user, isGuest, loading, appleAvailable,
      signInGoogle, signInApple, signInEmail, createAccountEmail, resetPassword,
      continueAsGuest, signOut, deleteAccount,
      getGoogleErrorMessage: getGoogleSignInErrorMessage,
      isGoogleCancel: isGoogleSignInCancelled,
      getAppleErrorMessage: getAppleSignInErrorMessage,
      isAppleCancel: isAppleSignInCancelled,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

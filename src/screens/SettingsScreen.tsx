import React, { useCallback, useRef, useState } from 'react'
import {
  View, Text, StyleSheet, ScrollView, Switch, TouchableOpacity,
  TextInput, Alert, ActivityIndicator, Linking, Platform,
} from 'react-native'
import * as StoreReview from 'expo-store-review'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect } from '@react-navigation/native'
import { AppleButton } from '@invertase/react-native-apple-authentication'

import { AppSettings, LocalePreference, PhaseColorKey, SoundThemeId } from '../types'
import { DEFAULT_SETTINGS, getSettings, saveSettings } from '../data/storage'
import {
  DEFAULT_PHASE_COLORS,
  FontSize,
  FontWeight,
  PHASE_COLOR_OPTIONS,
  Radius,
  Spacing,
  useColors,
  useTheme,
} from '../theme'
import { cuePlayer } from '../audio/cuePlayer'
import AdBanner from '../components/AdBanner'
import { useAuth } from '../context/AuthContext'
import { usePurchases } from '../context/PurchaseContext'
import Logo from '../components/Logo'
import { GoogleIcon } from '../components/AuthIcons'
import { pushToCloud, pullFromCloud } from '../data/syncService'
import { t, useI18n } from '../i18n'
import { settingsAnalyticsValue, trackEvent } from '../lib/analytics'

const APP_VERSION = '1.0.7'
const APP_STORE_URL = 'https://apps.apple.com/app/id6761573911'
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.differapps.intervaltimer'
const SUPPORT_URL = 'https://colindiffer.github.io/flash-support.html'
const PRIVACY_POLICY_URL = 'https://colindiffer.github.io/privacy_policy_interval_timer.html'
const FINAL_COUNT_OPTIONS = [0, 3, 5]
const GET_READY_OPTIONS = [0, 5, 10]
const SOUND_THEMES: SoundThemeId[] = [
  'beep',
  'bell',
  'gong',
  'whistle',
]
const LANGUAGE_LABELS: Record<Exclude<LocalePreference, 'system'>, string> = {
  en: 'English',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  'pt-BR': 'Português (Brasil)',
  ja: '日本語',
}
const PHASE_ROWS: Array<{ key: PhaseColorKey; labelKey: string; valueKey: string }> = [
  { key: 'warmup', labelKey: 'settings.phase.warmupLabel', valueKey: 'settings.phase.warmupValue' },
  { key: 'work', labelKey: 'settings.phase.workLabel', valueKey: 'settings.phase.workValue' },
  { key: 'rest', labelKey: 'settings.phase.restLabel', valueKey: 'settings.phase.restValue' },
  { key: 'cooldown', labelKey: 'settings.phase.cooldownLabel', valueKey: 'settings.phase.cooldownValue' },
  { key: 'complete', labelKey: 'settings.phase.completeLabel', valueKey: 'settings.phase.completeValue' },
]

export default function SettingsScreen() {
  const C = useColors()
  const styles = createStyles(C)
  const { darkModeSetting, setDarkMode } = useTheme()
  const { locale, localeSetting, setLocale } = useI18n()
  const {
    user,
    signInGoogle,
    signInApple,
    signInEmail,
    createAccountEmail,
    resetPassword,
    signOut,
    deleteAccount,
    appleAvailable,
    getGoogleErrorMessage,
    isGoogleCancel,
    getAppleErrorMessage,
    isAppleCancel,
  } = useAuth()
  const {
    adFree,
    loading: purchasesLoading,
    privacyChoicesAvailable,
    storeConnected,
    removeAdsProduct,
    cachedRemoveAdsPrice,
    purchaseBusy,
    restoreBusy: restoringPurchases,
    statusMessage: purchaseStatusMessage,
    statusTone: purchaseStatusTone,
    buyRemoveAds,
    openPrivacyChoices,
    restorePurchases,
  } = usePurchases()
  const [signingIn, setSigningIn]   = useState(false)
  const [deletingAccount, setDeletingAccount] = useState(false)
  const [authMode, setAuthMode]     = useState<'login' | 'register'>('login')
  const [email, setEmail]           = useState('')
  const [password, setPassword]     = useState('')
  const [emailError, setEmailError] = useState('')
  const [settings, setSettings]     = useState<AppSettings>(DEFAULT_SETTINGS)
  type BtnState = 'idle' | 'busy' | 'done' | 'error'
  const [syncState,    setSyncState]    = useState<BtnState>('idle')
  const [restoreState, setRestoreState] = useState<BtnState>('idle')
  const syncTimer    = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restoreTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleSync = useCallback(async () => {
    if (!user || syncState === 'busy') return
    setSyncState('busy')
    await trackEvent('cloud_sync', { action: 'push_started' })
    try {
      await pushToCloud(user.uid)
      setSyncState('done')
      await trackEvent('cloud_sync', { action: 'push_success' })
    } catch {
      setSyncState('error')
      await trackEvent('cloud_sync', { action: 'push_error' })
    } finally {
      if (syncTimer.current) clearTimeout(syncTimer.current)
      syncTimer.current = setTimeout(() => setSyncState('idle'), 3000)
    }
  }, [user, syncState])

  const handleRestore = useCallback(async () => {
    if (!user || restoreState === 'busy') return
    Alert.alert(
      t('settings.restoreConfirmTitle'),
      t('settings.restoreConfirmBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.restore'),
          style: 'destructive',
          onPress: async () => {
            setRestoreState('busy')
            await trackEvent('cloud_sync', { action: 'pull_started' })
            try {
              await pullFromCloud(user.uid)
              setRestoreState('done')
              await trackEvent('cloud_sync', { action: 'pull_success' })
            } catch {
              setRestoreState('error')
              await trackEvent('cloud_sync', { action: 'pull_error' })
            } finally {
              if (restoreTimer.current) clearTimeout(restoreTimer.current)
              restoreTimer.current = setTimeout(() => setRestoreState('idle'), 3000)
            }
          },
        },
      ],
    )
  }, [user, restoreState])

  useFocusEffect(useCallback(() => {
    getSettings().then(setSettings)
  }, []))

  const update = async (partial: Partial<AppSettings>) => {
    const updated = { ...settings, ...partial }
    setSettings(updated)
    if (partial.darkMode !== undefined) {
      setDarkMode(partial.darkMode)
    }
    await saveSettings(partial)
    await Promise.all(
      Object.entries(partial).map(([key, value]) => (
        trackEvent('settings_updated', {
          setting: key,
          value: value === undefined ? '' : settingsAnalyticsValue(value as string | number | boolean),
        })
      ))
    )
  }

  const audioMode = settings.voiceCues
    ? t('settings.soundMode.voice')
    : settings.soundCues
      ? t('settings.soundMode.sound')
      : t('settings.soundMode.none')

  const setAudioMode = (mode: string) => {
    if (mode === t('settings.soundMode.sound')) update({ soundCues: true, voiceCues: false, countdownBeeps: true })
    if (mode === t('settings.soundMode.voice')) update({ soundCues: false, voiceCues: true, countdownBeeps: true })
    if (mode === t('settings.soundMode.none')) update({ soundCues: false, voiceCues: false, countdownBeeps: false })
  }

  const removeAdsSummary = adFree
    ? t('settings.removeAdsOwned')
    : purchasesLoading
      ? t('settings.storeLoading')
      : removeAdsProduct
        ? t('settings.removeAdsPrice', { price: removeAdsProduct.displayPrice })
        : cachedRemoveAdsPrice
          ? t('settings.removeAdsPrice', { price: cachedRemoveAdsPrice })
        : t('settings.oneOffPurchase')
  const hasLivePrice = Boolean(removeAdsProduct || cachedRemoveAdsPrice)
  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title}>{t('settings.title')}</Text>
          <Text style={styles.subtitle}>{t('settings.subtitle')}</Text>
        </View>

        {user ? (
          <View style={styles.accountCard}>
            {/* Name + email */}
            <View style={styles.accountRow}>
              <View style={styles.accountInfo}>
                <Text style={styles.accountName} numberOfLines={1}>
                  {user.displayName ?? user.email ?? t('settings.signedIn')}
                </Text>
                {user.email ? (
                  <Text style={styles.accountEmail} numberOfLines={1}>{user.email}</Text>
                ) : null}
              </View>
              <TouchableOpacity style={styles.signOutBtn} onPress={signOut} activeOpacity={0.7}>
                <Text style={styles.signOutText}>{t('settings.signOut')}</Text>
              </TouchableOpacity>
            </View>

            {/* Divider */}
            <View style={styles.accountDivider} />

            {/* Sync row */}
            <View style={styles.syncRow}>
              <View style={styles.syncInfo}>
                <Text style={styles.syncTitle}>{t('settings.syncToCloud')}</Text>
                <Text style={styles.syncSub}>
                  {syncState === 'busy'  ? t('settings.uploading')
                  : syncState === 'done'  ? t('settings.cloudUpdated')
                  : syncState === 'error' ? t('settings.failedRetry')
                  : t('settings.overwriteCloud')}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.syncBtn, syncState === 'busy' && { opacity: 0.5 }]}
                onPress={handleSync}
                disabled={syncState === 'busy'}
                activeOpacity={0.7}
              >
                {syncState === 'busy' ? (
                  <ActivityIndicator size="small" color={C.accent} />
                ) : (
                  <Text style={[
                    styles.syncBtnText,
                    syncState === 'done'  && { color: '#22C55E' },
                    syncState === 'error' && { color: C.danger },
                  ]}>
                    {syncState === 'done' ? t('common.done') : syncState === 'error' ? t('settings.retry') : t('settings.sync')}
                  </Text>
                )}
              </TouchableOpacity>
            </View>

            <View style={styles.accountDivider} />

            {/* Restore row */}
            <View style={styles.syncRow}>
              <View style={styles.syncInfo}>
                <Text style={styles.syncTitle}>{t('settings.restoreFromCloud')}</Text>
                <Text style={styles.syncSub}>
                  {restoreState === 'busy'  ? t('settings.restoring')
                  : restoreState === 'done'  ? t('settings.workoutsRestored')
                  : restoreState === 'error' ? t('settings.failedRetry')
                  : t('settings.replaceLocalWorkouts')}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.syncBtn, restoreState === 'busy' && { opacity: 0.5 }]}
                onPress={handleRestore}
                disabled={restoreState === 'busy'}
                activeOpacity={0.7}
              >
                {restoreState === 'busy' ? (
                  <ActivityIndicator size="small" color={C.accent} />
                ) : (
                  <Text style={[
                    styles.syncBtnText,
                    restoreState === 'done'  && { color: '#22C55E' },
                    restoreState === 'error' && { color: C.danger },
                  ]}>
                    {restoreState === 'done' ? t('common.done') : restoreState === 'error' ? t('settings.retry') : t('settings.restore')}
                  </Text>
                )}
              </TouchableOpacity>
            </View>

            <View style={styles.accountDivider} />

            <TouchableOpacity
              style={[styles.deleteAccountRow, deletingAccount && styles.deleteAccountRowDisabled]}
              activeOpacity={0.7}
              disabled={deletingAccount}
              onPress={() => {
                Alert.alert(
                  t('settings.deleteAccountTitle'),
                  t('settings.deleteAccountBody'),
                  [
                    { text: t('common.cancel'), style: 'cancel' },
                    {
                      text: t('settings.deleteAccountAction'),
                      style: 'destructive',
                      onPress: async () => {
                        setDeletingAccount(true)
                        try {
                          await deleteAccount()
                          await trackEvent('auth_delete_confirmed')
                          Alert.alert(
                            t('settings.accountDeletedTitle'),
                            t('settings.accountDeletedBody'),
                          )
                        } catch (error: any) {
                          const code = String(error?.code ?? '')
                          const message = String(error?.message ?? '')
                          const needsRecentLogin = code === 'auth/requires-recent-login'
                            || message.toLowerCase().includes('recent login')

                          Alert.alert(
                            t('settings.deleteAccountFailedTitle'),
                            needsRecentLogin
                              ? t('settings.deleteAccountFailedRecentLogin')
                              : t('settings.deleteAccountFailedGeneric'),
                          )
                        } finally {
                          setDeletingAccount(false)
                        }
                      },
                    },
                  ],
                )
              }}
            >
              <View style={styles.rowText}>
                <Text style={styles.deleteAccountLabel}>{t('settings.deleteAccount')}</Text>
                <Text style={styles.rowDescription}>{t('settings.deleteAccountDescription')}</Text>
              </View>
              {deletingAccount ? (
                <ActivityIndicator color={C.danger} />
              ) : (
                <Text style={styles.deleteAccountAction}>{t('settings.deleteAccountAction')}</Text>
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.signInBlock}>
            {/* Header */}
            <View style={styles.signInLogoRow}>
              <Logo size={36} />
              <View style={styles.signInTextBlock}>
                <Text style={styles.signInHeading}>{t('settings.saveYourWorkouts')}</Text>
                <Text style={styles.signInSub}>{t('settings.syncAcrossDevices')}</Text>
              </View>
            </View>

            {/* Tab toggle */}
            <View style={styles.authTabRow}>
              <TouchableOpacity
                style={[styles.authTab, authMode === 'login' && styles.authTabActive]}
                onPress={() => { setAuthMode('login'); setEmailError('') }}
                activeOpacity={0.7}
              >
                <Text style={[styles.authTabText, authMode === 'login' && styles.authTabTextActive]}>{t('settings.logIn')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.authTab, authMode === 'register' && styles.authTabActive]}
                onPress={() => { setAuthMode('register'); setEmailError('') }}
                activeOpacity={0.7}
              >
                <Text style={[styles.authTabText, authMode === 'register' && styles.authTabTextActive]}>{t('settings.createAccount')}</Text>
              </TouchableOpacity>
            </View>

            {/* Email + password */}
            <TextInput
              style={[styles.authInput, emailError ? styles.authInputError : null]}
              placeholder={t('settings.email')}
              placeholderTextColor={C.textTertiary}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              value={email}
              onChangeText={t => { setEmail(t); setEmailError('') }}
            />
            <TextInput
              style={styles.authInput}
              placeholder={t('settings.password')}
              placeholderTextColor={C.textTertiary}
              secureTextEntry
              autoCapitalize="none"
              value={password}
              onChangeText={setPassword}
            />
            {emailError ? <Text style={styles.authErrorText}>{emailError}</Text> : null}

            <TouchableOpacity
              style={[styles.emailSubmitBtn, signingIn && { opacity: 0.6 }]}
              disabled={signingIn}
              activeOpacity={0.85}
              onPress={async () => {
                if (!email.trim() || !password) {
                  setEmailError(t('settings.enterEmailAndPassword'))
                  return
                }
                setSigningIn(true)
                setEmailError('')
                try {
                  if (authMode === 'login') {
                    await signInEmail(email.trim(), password)
                  } else {
                    await createAccountEmail(email.trim(), password)
                  }
                } catch (e: any) {
                  const code = e?.code ?? ''
                  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
                    setEmailError(t('settings.incorrectEmailOrPassword'))
                  } else if (code === 'auth/email-already-in-use') {
                    setEmailError(t('settings.accountAlreadyExists'))
                  } else if (code === 'auth/weak-password') {
                    setEmailError(t('settings.passwordTooShort'))
                  } else if (code === 'auth/invalid-email') {
                    setEmailError(t('settings.invalidEmail'))
                  } else {
                    setEmailError(e?.message ?? t('settings.somethingWentWrong'))
                  }
                } finally {
                  setSigningIn(false)
                }
              }}
            >
              <Text style={styles.emailSubmitText}>
                {authMode === 'login' ? t('settings.logIn') : t('settings.createAccount')}
              </Text>
            </TouchableOpacity>

            {authMode === 'login' ? (
              <TouchableOpacity
                onPress={async () => {
                  if (!email.trim()) {
                    setEmailError(t('settings.enterEmailToReset'))
                    return
                  }
                  try {
                    await resetPassword(email.trim())
                    Alert.alert(t('settings.emailSent'), t('settings.resetPasswordSent', { email: email.trim() }))
                  } catch {
                    setEmailError(t('settings.resetEmailFailed'))
                  }
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.forgotText}>{t('settings.forgotPassword')}</Text>
              </TouchableOpacity>
            ) : null}

            {/* Divider */}
            <View style={styles.orRow}>
              <View style={styles.orLine} />
              <Text style={styles.orText}>{t('common.or')}</Text>
              <View style={styles.orLine} />
            </View>

            {/* Social */}
            <TouchableOpacity
              style={[styles.googleBtn, signingIn && { opacity: 0.6 }]}
              onPress={async () => {
                setSigningIn(true)
                try {
                  await signInGoogle()
                } catch (error) {
                  if (!isGoogleCancel(error)) {
                    setEmailError(getGoogleErrorMessage(error))
                  }
                } finally {
                  setSigningIn(false)
                }
              }}
              activeOpacity={0.85}
              disabled={signingIn}
            >
              <View style={styles.socialBtnContent}>
                <GoogleIcon />
                <Text style={styles.googleBtnText}>{t('settings.continueWithGoogle')}</Text>
              </View>
            </TouchableOpacity>
            {appleAvailable ? (
              <View style={[styles.appleBtnWrap, signingIn && { opacity: 0.6 }]}>
                {signingIn ? (
                  <View style={styles.appleBtnLoading}>
                    <ActivityIndicator color={C.textPrimary} />
                  </View>
                ) : (
                  <AppleButton
                    buttonStyle={AppleButton.Style.WHITE_OUTLINE}
                    buttonType={AppleButton.Type.CONTINUE}
                    cornerRadius={Radius.pill}
                    style={styles.appleNativeBtn}
                    onPress={async () => {
                      setSigningIn(true)
                      try {
                        await signInApple()
                      } catch (error) {
                        if (!isAppleCancel(error)) {
                          setEmailError(getAppleErrorMessage(error))
                        }
                      } finally {
                        setSigningIn(false)
                      }
                    }}
                  />
                )}
              </View>
            ) : null}
          </View>
        )}

        <SectionHeader title={t('settings.theme')} subtitle={t('settings.themeSubtitle')} />
        <View style={styles.panel}>
          <PillSelector
            options={[t('settings.light'), t('settings.dark'), t('settings.system')]}
            selected={darkModeSetting === false ? t('settings.light') : darkModeSetting === true ? t('settings.dark') : t('settings.system')}
            onSelect={option => {
              if (option === t('settings.light')) update({ darkMode: false })
              if (option === t('settings.dark')) update({ darkMode: true })
              if (option === t('settings.system')) update({ darkMode: 'system' })
            }}
          />
          <Divider />
          <InfoRow
            label={t('settings.currentMode')}
            value={darkModeSetting === false ? t('settings.light') : darkModeSetting === true ? t('settings.dark') : t('settings.system')}
          />
        </View>

        <SectionHeader title={t('settings.language')} subtitle={t('settings.languageSubtitle')} />
        <View style={styles.panel}>
          <LanguageSelector
            selected={localeSetting}
              onSelect={value => {
                setSettings(current => ({ ...current, locale: value }))
                setLocale(value)
                void trackEvent('settings_updated', {
                  setting: 'locale',
                  value: settingsAnalyticsValue(value),
                })
              }}
            />
          <Divider />
          <InfoRow
            label={t('settings.currentLanguage')}
            value={getLanguageLabel(locale)}
          />
        </View>

        <SectionHeader title={t('settings.sound')} subtitle={t('settings.soundSubtitle')} />
        <View style={styles.panel}>
          <PillSelector
            options={[t('settings.soundMode.sound'), t('settings.soundMode.voice'), t('settings.soundMode.none')]}
            selected={audioMode}
            onSelect={setAudioMode}
          />
          {audioMode === t('settings.soundMode.sound') ? (
            <>
              <Divider />
              <SoundThemeSelector
                selected={settings.soundTheme}
                onSelect={async theme => {
                  await update({ soundTheme: theme })
                  cuePlayer.play(theme)
                }}
              />
            </>
          ) : null}
          {audioMode !== t('settings.soundMode.none') ? (
            <>
              <Divider />
              <StepperRow
                label={t('settings.finalCount')}
                value={settings.finalCountdown}
                options={FINAL_COUNT_OPTIONS}
                valueLabel={settings.finalCountdown === 0 ? t('common.off') : `${settings.finalCountdown}`}
                onDecrease={() => {
                  const index = FINAL_COUNT_OPTIONS.indexOf(settings.finalCountdown)
                  const next = FINAL_COUNT_OPTIONS[Math.max(0, index - 1)]
                  update({ finalCountdown: next })
                }}
                onIncrease={() => {
                  const index = FINAL_COUNT_OPTIONS.indexOf(settings.finalCountdown)
                  const next = FINAL_COUNT_OPTIONS[Math.min(FINAL_COUNT_OPTIONS.length - 1, index + 1)]
                  update({ finalCountdown: next })
                }}
              />
            </>
          ) : null}
          <Divider />
          <StepperRow
            label={t('settings.getReady')}
            value={settings.getReadySeconds}
            options={GET_READY_OPTIONS}
            valueLabel={settings.getReadySeconds === 0 ? t('common.off') : t('common.secondsShort', { count: settings.getReadySeconds })}
            onDecrease={() => {
              const index = GET_READY_OPTIONS.indexOf(settings.getReadySeconds)
              update({ getReadySeconds: GET_READY_OPTIONS[Math.max(0, index - 1)] })
            }}
            onIncrease={() => {
              const index = GET_READY_OPTIONS.indexOf(settings.getReadySeconds)
              update({ getReadySeconds: GET_READY_OPTIONS[Math.min(GET_READY_OPTIONS.length - 1, index + 1)] })
            }}
          />
          <Divider />
          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.rowLabel}>{t('settings.vibration')}</Text>
              <Text style={styles.rowDescription}>{t('settings.vibrationHelp')}</Text>
            </View>
            <Switch
              value={settings.vibrationCues}
              onValueChange={value => { void update({ vibrationCues: value }) }}
              trackColor={{ true: C.accent }}
            />
          </View>
        </View>

        <SectionHeader title={t('settings.colors')} subtitle={t('settings.colorsSubtitle')} />
        <View style={styles.panel}>
          {PHASE_ROWS.map((row, index) => (
            <React.Fragment key={row.key}>
              <ColorPickerRow
                label={t(row.labelKey)}
                value={t(row.valueKey)}
                selected={settings.phaseColors?.[row.key] ?? DEFAULT_PHASE_COLORS[row.key]}
                onSelect={color => update({
                  phaseColors: {
                    ...settings.phaseColors,
                    [row.key]: color,
                  },
                })}
              />
              {index < PHASE_ROWS.length - 1 ? <Divider /> : null}
            </React.Fragment>
          ))}
        </View>

        <SectionHeader title={t('settings.premium')} subtitle={t('settings.premiumSubtitle')} />
        <View style={styles.panel}>
          <View style={styles.purchaseHeader}>
            <View style={styles.rowText}>
              <Text style={styles.rowLabel}>{t('settings.removeAds')}</Text>
              <Text style={styles.rowDescription}>{t('settings.removeAdsDetails')}</Text>
            </View>
            {!adFree ? (
              <View style={styles.purchaseMeta}>
                <Text style={[styles.purchasePrice, !hasLivePrice && styles.purchasePriceMuted]}>
                  {removeAdsSummary}
                </Text>
                {hasLivePrice && (
                  <Text style={styles.taxNote}>{t('settings.priceIncludesTax')}</Text>
                )}
              </View>
            ) : null}
          </View>
          <Divider />
          <View style={styles.purchaseActionRow}>
            <TouchableOpacity
              style={[
                styles.purchasePrimaryBtn,
                (purchaseBusy || purchasesLoading || adFree || !removeAdsProduct) && styles.purchaseBtnDisabled,
              ]}
              onPress={() => { void buyRemoveAds() }}
              activeOpacity={0.85}
              disabled={purchaseBusy || purchasesLoading || adFree || !removeAdsProduct}
            >
              {purchaseBusy ? (
                <ActivityIndicator color={C.accentText} />
              ) : (
                <Text style={styles.purchasePrimaryText}>
                  {adFree
                    ? t('settings.owned')
                    : removeAdsProduct
                      ? t('settings.removeAdsFor', { price: removeAdsProduct.displayPrice })
                      : t('settings.buyNow')}
                </Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.purchaseSecondaryBtn,
                (restoringPurchases || purchasesLoading || !storeConnected) && styles.purchaseBtnDisabled,
              ]}
              onPress={() => { void restorePurchases() }}
              activeOpacity={0.85}
              disabled={restoringPurchases || purchasesLoading || !storeConnected}
            >
              {restoringPurchases ? (
                <ActivityIndicator color={C.accent} />
              ) : (
                <Text style={styles.purchaseSecondaryText}>{t('settings.restorePurchases')}</Text>
              )}
            </TouchableOpacity>
          </View>
          {purchaseStatusMessage ? (
            <>
              <Divider />
              <Text
                style={[
                  styles.purchaseStatus,
                  purchaseStatusTone === 'success'
                    ? styles.purchaseStatusSuccess
                    : purchaseStatusTone === 'error'
                      ? styles.purchaseStatusError
                      : styles.purchaseStatusNeutral,
                ]}
              >
                {purchaseStatusMessage}
              </Text>
            </>
          ) : null}
        </View>

        <SectionHeader title={t('settings.misc')} subtitle={t('settings.miscSubtitle')} />
        <View style={styles.panel}>
          <LinkRow
            label={t('settings.rateApp')}
            onPress={async () => {
              await trackEvent('misc_link_opened', { target: 'rate_app' })
              if (await StoreReview.hasAction()) {
                await StoreReview.requestReview()
              } else {
                await Linking.openURL(Platform.OS === 'ios' ? APP_STORE_URL : PLAY_STORE_URL)
              }
            }}
          />
          <Divider />
          <LinkRow
            label={t('settings.support')}
            onPress={() => {
              void trackEvent('misc_link_opened', { target: 'support' })
              Linking.openURL(SUPPORT_URL)
            }}
          />
          <Divider />
          <LinkRow
            label={t('settings.sendFeedback')}
            onPress={() => {
              void trackEvent('misc_link_opened', { target: 'feedback_email' })
              Linking.openURL(
                'mailto:support@differapps.com?subject=Flash%20Interval%20Timer%20Workout%20Feedback'
              )
            }}
          />
          <Divider />
          <LinkRow
            label={t('settings.privacyPolicy')}
            onPress={() => {
              void trackEvent('misc_link_opened', { target: 'privacy_policy' })
              Linking.openURL(PRIVACY_POLICY_URL)
            }}
          />
          <Divider />
          <LinkRow
            label={t('settings.privacyChoices')}
            note={privacyChoicesAvailable ? t('settings.review') : undefined}
            onPress={() => {
              void openPrivacyChoices().then(shown => {
                if (!shown) {
                  Alert.alert(
                    t('settings.privacyChoices'),
                    t('settings.privacyChoicesUnavailable'),
                  )
                }
              })
            }}
          />
          <Divider />
          <InfoRow label={t('settings.version')} value={APP_VERSION} />
        </View>
      </ScrollView>
      <AdBanner />
    </SafeAreaView>
  )
}

function SectionHeader({ title, subtitle }: { title: string; subtitle: string }) {
  const C = useColors()
  const styles = createStyles(C)

  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.sectionSubtitle}>{subtitle}</Text>
    </View>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  const C = useColors()
  const styles = createStyles(C)

  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  )
}

function LinkRow({ label, note, onPress }: { label: string; note?: string; onPress?: () => void }) {
  const C = useColors()
  const styles = createStyles(C)

  return (
    <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={onPress}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.linkRight}>
        {note ? <Text style={styles.rowNote}>{note}</Text> : null}
        <Text style={styles.chevron}>›</Text>
      </View>
    </TouchableOpacity>
  )
}

function SwitchRow({
  label,
  description,
  value,
  onToggle,
}: {
  label: string
  description?: string
  value: boolean
  onToggle: (value: boolean) => void
}) {
  const C = useColors()
  const styles = createStyles(C)

  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {description ? <Text style={styles.rowDescription}>{description}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onToggle}
        trackColor={{ false: C.bgCardAlt, true: C.accent }}
        thumbColor="#FFFFFF"
        ios_backgroundColor={C.bgCardAlt}
      />
    </View>
  )
}

function StepperRow({
  label,
  value,
  valueLabel,
  options,
  onDecrease,
  onIncrease,
}: {
  label: string
  value: number
  valueLabel: string
  options: number[]
  onDecrease: () => void
  onIncrease: () => void
}) {
  const C = useColors()
  const styles = createStyles(C)

  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.stepper}>
        <TouchableOpacity style={styles.stepperBtn} onPress={onDecrease} disabled={value === options[0]}>
          <Text style={[styles.stepperBtnText, value === options[0] && styles.stepperDisabled]}>−</Text>
        </TouchableOpacity>
        <View style={styles.stepperValueWrap}>
          <Text style={styles.stepperValue}>{valueLabel}</Text>
        </View>
        <TouchableOpacity style={styles.stepperBtn} onPress={onIncrease} disabled={value === options[options.length - 1]}>
          <Text style={[styles.stepperBtnText, value === options[options.length - 1] && styles.stepperDisabled]}>+</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

function ColorPickerRow({
  label,
  value,
  selected,
  onSelect,
}: {
  label: string
  value: string
  selected: string
  onSelect: (color: string) => void
}) {
  const C = useColors()
  const styles = createStyles(C)

  return (
    <View style={styles.colorRow}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowDescription}>{value}</Text>
      </View>
      <View style={styles.colorOptions}>
        {PHASE_COLOR_OPTIONS.map(color => {
          const active = color === selected
          return (
            <TouchableOpacity
              key={`${label}-${color}`}
              style={[
                styles.colorOption,
                { backgroundColor: color },
                active && styles.colorOptionActive,
              ]}
              onPress={() => onSelect(color)}
              activeOpacity={0.8}
            >
              {active ? <View style={styles.colorOptionInner} /> : null}
            </TouchableOpacity>
          )
        })}
      </View>
    </View>
  )
}

function SoundThemeSelector({
  selected,
  onSelect,
}: {
  selected: SoundThemeId
  onSelect: (theme: SoundThemeId) => void | Promise<void>
}) {
  const C = useColors()
  const styles = createStyles(C)

  return (
    <View style={styles.soundThemeList}>
      {SOUND_THEMES.map(theme => {
        const active = theme === selected
        return (
          <TouchableOpacity
            key={theme}
            style={styles.soundThemeRow}
            onPress={() => onSelect(theme)}
            activeOpacity={0.7}
          >
            <View style={styles.soundThemeLeft}>
              <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
                {active ? <View style={styles.radioInner} /> : null}
              </View>
              <View style={styles.soundThemeText}>
                <Text style={styles.rowLabel}>{t(`settings.soundTheme.${theme}`)}</Text>
                <Text style={styles.rowDescription}>{t(`settings.soundThemeNote.${theme}`)}</Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.tryBtn}
              onPress={() => cuePlayer.play(theme)}
              activeOpacity={0.7}
            >
              <Text style={styles.tryBtnText}>{t('settings.try')}</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        )
      })}
    </View>
  )
}

function LanguageSelector({
  selected,
  onSelect,
}: {
  selected: LocalePreference
  onSelect: (locale: LocalePreference) => void
}) {
  const C = useColors()
  const styles = createStyles(C)
  const options: LocalePreference[] = ['system', 'en', 'es', 'fr', 'de', 'pt-BR', 'ja']

  return (
    <View style={styles.soundThemeList}>
      {options.map(option => {
        const active = option === selected
        return (
          <TouchableOpacity
            key={option}
            style={styles.soundThemeRow}
            onPress={() => onSelect(option)}
            activeOpacity={0.7}
          >
            <View style={styles.soundThemeLeft}>
              <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
                {active ? <View style={styles.radioInner} /> : null}
              </View>
              <View style={styles.soundThemeText}>
                <Text style={styles.rowLabel}>{getLanguageLabel(option, t('settings.system'))}</Text>
              </View>
            </View>
          </TouchableOpacity>
        )
      })}
    </View>
  )
}

function PillSelector({
  options,
  selected,
  onSelect,
}: {
  options: string[]
  selected: string
  onSelect: (option: string) => void
}) {
  const C = useColors()
  const styles = createStyles(C)

  return (
    <View style={styles.pillWrap}>
      {options.map(option => {
        const active = option === selected
        return (
          <TouchableOpacity
            key={option}
            style={[styles.pill, active && styles.pillActive]}
            onPress={() => onSelect(option)}
            activeOpacity={0.7}
          >
            <Text style={[styles.pillText, active && styles.pillTextActive]}>{option}</Text>
          </TouchableOpacity>
        )
      })}
    </View>
  )
}

function Divider() {
  const C = useColors()
  const styles = createStyles(C)
  return <View style={styles.divider} />
}

function getLanguageLabel(locale: LocalePreference, systemLabel = t('settings.system')): string {
  if (locale === 'system') return systemLabel
  return LANGUAGE_LABELS[locale]
}

function createStyles(C: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: C.bg,
    },
    scroll: {
      flex: 1,
    },
    content: {
      paddingHorizontal: Spacing.md,
      paddingBottom: Spacing.xxl,
    },
    header: {
      paddingTop: Spacing.lg,
      paddingBottom: Spacing.lg,
      gap: 8,
    },
    title: {
      fontSize: 34,
      fontWeight: FontWeight.heavy,
      color: C.textPrimary,
    },
    subtitle: {
      fontSize: FontSize.md,
      color: C.textSecondary,
      lineHeight: 22,
      maxWidth: '90%',
    },
    sectionHeader: {
      marginTop: Spacing.lg,
      marginBottom: Spacing.sm,
      gap: 2,
    },
    sectionTitle: {
      fontSize: FontSize.lg,
      fontWeight: FontWeight.bold,
      color: C.textPrimary,
    },
    sectionSubtitle: {
      fontSize: FontSize.sm,
      color: C.textSecondary,
      lineHeight: 20,
    },
    panel: {
      backgroundColor: C.bgCard,
      borderRadius: 22,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderWidth: 1,
      borderColor: C.border,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Spacing.md,
      gap: Spacing.md,
    },
    rowText: {
      flex: 1,
      gap: 2,
    },
    rowLabel: {
      fontSize: FontSize.md,
      fontWeight: FontWeight.semibold,
      color: C.textPrimary,
    },
    rowDescription: {
      fontSize: FontSize.sm,
      color: C.textSecondary,
      lineHeight: 20,
    },
    rowValue: {
      fontSize: 18,
      fontWeight: FontWeight.medium,
      color: C.accent,
    },
    colorRow: {
      paddingVertical: Spacing.md,
      gap: Spacing.sm,
    },
    colorOptions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      paddingTop: 2,
    },
    colorOption: {
      width: 28,
      height: 28,
      borderRadius: 14,
      borderWidth: 2,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
    },
    colorOptionActive: {
      borderColor: C.textPrimary,
    },
    colorOptionInner: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: 'rgba(255,255,255,0.92)',
    },
    rowNote: {
      fontSize: FontSize.sm,
      color: C.textTertiary,
      marginRight: Spacing.xs,
    },
    linkRight: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    chevron: {
      fontSize: FontSize.xl,
      color: C.textTertiary,
    },
    soundThemeList: {
      paddingVertical: Spacing.xs,
      gap: Spacing.xs,
    },
    soundThemeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.md,
      paddingVertical: Spacing.xs,
    },
    soundThemeLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    soundThemeText: {
      flex: 1,
      gap: 2,
    },
    radioOuter: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 2,
      borderColor: C.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: C.bg,
    },
    radioOuterActive: {
      borderColor: C.accent,
    },
    radioInner: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: C.accent,
    },
    tryBtn: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 7,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
    },
    tryBtnText: {
      fontSize: FontSize.sm,
      fontWeight: FontWeight.semibold,
      color: C.accent,
    },
    divider: {
      height: 1,
      backgroundColor: C.separator,
      marginLeft: 0,
    },
    pillWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.sm,
      paddingTop: Spacing.xs,
      paddingBottom: Spacing.sm,
    },
    pill: {
      paddingHorizontal: Spacing.md,
      paddingVertical: 10,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
    },
    pillActive: {
      backgroundColor: C.accent,
      borderColor: C.accent,
    },
    pillText: {
      fontSize: FontSize.sm,
      fontWeight: FontWeight.medium,
      color: C.textSecondary,
    },
    pillTextActive: {
      color: C.accentText,
    },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    stepperBtn: {
      width: 38,
      height: 38,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: C.bg,
      borderWidth: 1,
      borderColor: C.border,
    },
    stepperBtnText: {
      fontSize: 22,
      fontWeight: FontWeight.bold,
      color: C.textPrimary,
      lineHeight: 24,
    },
    stepperDisabled: {
      color: C.textTertiary,
    },
    stepperValueWrap: {
      minWidth: 48,
      alignItems: 'center',
    },
    stepperValue: {
      fontSize: 24,
      fontWeight: FontWeight.heavy,
      color: C.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    accountCard: {
      backgroundColor:   C.bgCard,
      borderRadius:      18,
      borderWidth:       1,
      borderColor:       C.border,
      marginBottom:      Spacing.md,
      overflow:          'hidden',
    },
    accountRow: {
      flexDirection:     'row',
      alignItems:        'center',
      justifyContent:    'space-between',
      paddingVertical:   Spacing.md,
      paddingHorizontal: Spacing.md,
    },
    accountDivider: {
      height:          1,
      backgroundColor: C.separator,
    },
    syncRow: {
      flexDirection:     'row',
      alignItems:        'center',
      justifyContent:    'space-between',
      paddingVertical:   Spacing.md,
      paddingHorizontal: Spacing.md,
      gap:               Spacing.md,
    },
    syncInfo: {
      flex: 1,
      gap:  2,
    },
    syncTitle: {
      fontSize:   FontSize.md,
      fontWeight: FontWeight.semibold,
      color:      C.textPrimary,
    },
    syncSub: {
      fontSize:   FontSize.sm,
      color:      C.textSecondary,
      lineHeight: 18,
    },
    syncBtn: {
      minWidth:          72,
      paddingVertical:   Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius:      Radius.pill,
      borderWidth:       1,
      borderColor:       C.border,
      alignItems:        'center',
      justifyContent:    'center',
    },
    syncBtnText: {
      fontSize:   FontSize.sm,
      fontWeight: FontWeight.semibold,
      color:      C.accent,
    },
    accountInfo: {
      flex: 1,
      gap:  2,
    },
    accountName: {
      fontSize:   FontSize.md,
      fontWeight: FontWeight.semibold,
      color:      C.textPrimary,
    },
    accountEmail: {
      fontSize: FontSize.sm,
      color:    C.textSecondary,
    },
    signOutBtn: {
      paddingVertical:   Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius:      Radius.pill,
      borderWidth:       1,
      borderColor:       C.border,
    },
    signOutText: {
      fontSize:   FontSize.sm,
      fontWeight: FontWeight.medium,
      color:      C.textSecondary,
    },
    deleteAccountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.md,
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.md,
    },
    deleteAccountRowDisabled: {
      opacity: 0.6,
    },
    deleteAccountLabel: {
      fontSize: FontSize.md,
      fontWeight: FontWeight.semibold,
      color: C.danger,
    },
    deleteAccountAction: {
      fontSize: FontSize.sm,
      fontWeight: FontWeight.semibold,
      color: C.danger,
    },
    signInBlock: {
      backgroundColor:   C.bgCard,
      borderRadius:      18,
      padding:           Spacing.md,
      marginBottom:      Spacing.md,
      gap:               Spacing.sm,
      borderWidth:       1,
      borderColor:       C.border,
    },
    signInLogoRow: {
      flexDirection: 'row',
      alignItems:    'center',
      gap:           Spacing.sm,
      marginBottom:  Spacing.xs,
    },
    signInTextBlock: {
      flex: 1,
      gap:  2,
    },
    signInHeading: {
      fontSize:   FontSize.md,
      fontWeight: FontWeight.bold,
      color:      C.textPrimary,
    },
    signInSub: {
      fontSize: FontSize.sm,
      color:    C.textSecondary,
    },
    googleBtn: {
      height:          46,
      borderRadius:    Radius.pill,
      backgroundColor: '#ffffff',
      alignItems:      'center',
      justifyContent:  'center',
      shadowColor:     '#000',
      shadowOpacity:   0.10,
      shadowRadius:    6,
      shadowOffset:    { width: 0, height: 2 },
      elevation:       2,
    },
    socialBtnContent: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
    },
    googleBtnText: {
      fontSize:   FontSize.sm,
      fontWeight: FontWeight.semibold,
      color:      '#1a1a1a',
    },
    appleBtnWrap: {
      height: 46,
      borderRadius: Radius.pill,
      overflow: 'hidden',
    },
    appleNativeBtn: {
      width: '100%',
      height: '100%',
    },
    appleBtnLoading: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
    },
    authTabRow: {
      flexDirection:   'row',
      borderRadius:    Radius.pill,
      backgroundColor: C.bg,
      borderWidth:     1,
      borderColor:     C.border,
      overflow:        'hidden',
    },
    authTab: {
      flex:            1,
      paddingVertical: 10,
      alignItems:      'center',
      justifyContent:  'center',
    },
    authTabActive: {
      backgroundColor: C.accent,
    },
    authTabText: {
      fontSize:   FontSize.sm,
      fontWeight: FontWeight.medium,
      color:      C.textSecondary,
    },
    authTabTextActive: {
      color:      C.accentText,
      fontWeight: FontWeight.semibold,
    },
    authInput: {
      height:            46,
      borderRadius:      Radius.md,
      borderWidth:       1,
      borderColor:       C.border,
      backgroundColor:   C.bg,
      paddingHorizontal: Spacing.md,
      fontSize:          FontSize.md,
      color:             C.textPrimary,
    },
    authInputError: {
      borderColor: '#EF4444',
    },
    authErrorText: {
      fontSize:  FontSize.sm,
      color:     '#EF4444',
      marginTop: -2,
    },
    emailSubmitBtn: {
      height:          46,
      borderRadius:    Radius.pill,
      backgroundColor: C.accent,
      alignItems:      'center',
      justifyContent:  'center',
    },
    emailSubmitText: {
      fontSize:   FontSize.sm,
      fontWeight: FontWeight.semibold,
      color:      C.accentText,
    },
    forgotText: {
      fontSize:  FontSize.sm,
      color:     C.accent,
      textAlign: 'center',
      paddingVertical: 2,
    },
    orRow: {
      flexDirection: 'row',
      alignItems:    'center',
      gap:           Spacing.sm,
      marginVertical: 2,
    },
    orLine: {
      flex:            1,
      height:          1,
      backgroundColor: C.separator,
    },
    orText: {
      fontSize: FontSize.sm,
      color:    C.textTertiary,
    },
    purchaseHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: Spacing.md,
      paddingVertical: Spacing.md,
    },
    purchaseMeta: {
      flexShrink: 0,
      alignItems: 'flex-end',
      maxWidth: '45%',
      minWidth: 120,
    },
    purchasePrice: {
      fontSize: FontSize.md,
      fontWeight: FontWeight.bold,
      color: C.accent,
      textAlign: 'right',
      lineHeight: 24,
    },
    purchasePriceMuted: {
      color: C.textSecondary,
      fontWeight: FontWeight.semibold,
    },
    taxNote: {
      fontSize: FontSize.xs,
      color: C.textTertiary,
      textAlign: 'right',
      marginTop: 4,
      maxWidth: 140,
      lineHeight: 16,
    },
    purchaseActionRow: {
      flexDirection: 'row',
      gap: Spacing.sm,
      paddingVertical: Spacing.md,
    },
    purchasePrimaryBtn: {
      flex: 1.35,
      minHeight: 46,
      borderRadius: Radius.pill,
      backgroundColor: C.accent,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Spacing.md,
    },
    purchaseSecondaryBtn: {
      flex: 1,
      minHeight: 46,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Spacing.md,
    },
    purchaseBtnDisabled: {
      opacity: 0.45,
    },
    purchasePrimaryText: {
      fontSize: FontSize.sm,
      fontWeight: FontWeight.semibold,
      color: C.accentText,
      textAlign: 'center',
    },
    purchaseSecondaryText: {
      fontSize: FontSize.sm,
      fontWeight: FontWeight.semibold,
      color: C.accent,
      textAlign: 'center',
    },
    purchaseStatus: {
      fontSize: FontSize.sm,
      lineHeight: 20,
      paddingTop: Spacing.md,
      paddingBottom: Spacing.xs,
    },
    purchaseStatusNeutral: {
      color: C.textSecondary,
    },
    purchaseStatusSuccess: {
      color: '#22C55E',
    },
    purchaseStatusError: {
      color: C.danger,
    },
  })
}

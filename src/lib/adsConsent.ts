import { Platform } from 'react-native'
import {
  AdsConsent,
  AdsConsentPrivacyOptionsRequirementStatus,
} from 'react-native-google-mobile-ads'

export interface AdsConsentState {
  canRequestAds: boolean
  privacyOptionsRequired: boolean
}

export async function gatherAdsConsent(): Promise<AdsConsentState> {
  if (Platform.OS === 'web') {
    return {
      canRequestAds: false,
      privacyOptionsRequired: false,
    }
  }

  try {
    await AdsConsent.gatherConsent()
  } catch {
    // Fall back to the previous session's consent state if the refresh fails.
  }

  const info = await AdsConsent.getConsentInfo()

  return {
    canRequestAds: info.canRequestAds,
    privacyOptionsRequired:
      info.privacyOptionsRequirementStatus === AdsConsentPrivacyOptionsRequirementStatus.REQUIRED,
  }
}

export async function showAdsPrivacyOptions(): Promise<boolean> {
  if (Platform.OS === 'web') return false

  const info = await AdsConsent.getConsentInfo()
  if (info.privacyOptionsRequirementStatus !== AdsConsentPrivacyOptionsRequirementStatus.REQUIRED) {
    return false
  }

  await AdsConsent.showPrivacyOptionsForm()
  return true
}

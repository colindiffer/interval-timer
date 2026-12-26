import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  ErrorCode,
  fetchProducts as fetchStoreProducts,
  finishTransaction,
  getAvailablePurchases as queryAvailablePurchases,
  Product,
  Purchase,
  requestPurchase,
  restorePurchases as restoreStorePurchases,
  useIAP,
} from 'expo-iap'
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Platform } from 'react-native'
import { t } from '../i18n'
import { gatherAdsConsent, showAdsPrivacyOptions } from '../lib/adsConsent'
import { initializeMobileAds } from '../lib/ads'
import { requestTrackingPermissionIfNeeded } from '../lib/tracking'
import {
  hasRemoveAdsEntitlement,
  isRemoveAdsPurchase,
  REMOVE_ADS_PRODUCT_ID,
  REMOVE_ADS_PRODUCT_IDS,
} from '../lib/purchases'
import { trackEvent } from '../lib/analytics'

const ENTITLEMENTS_KEY = 'purchase_entitlements_v1'
const LAST_REMOVE_ADS_PRICE_KEY = 'last_remove_ads_price_v1'

type StatusTone = 'neutral' | 'success' | 'error'

interface PurchaseContextValue {
  adFree: boolean
  loading: boolean
  canRequestAds: boolean
  privacyChoicesAvailable: boolean
  storeConnected: boolean
  removeAdsProduct: Product | null
  cachedRemoveAdsPrice: string
  purchaseBusy: boolean
  restoreBusy: boolean
  statusMessage: string
  statusTone: StatusTone
  buyRemoveAds: () => Promise<void>
  restorePurchases: () => Promise<void>
  openPrivacyChoices: () => Promise<boolean>
}

interface StoredEntitlements {
  adFree: boolean
}

const PurchaseContext = createContext<PurchaseContextValue | null>(null)

function isOneTimeProduct(product: { type?: string } | null | undefined): product is Product {
  return product?.type === 'in-app'
}

function getPurchaseMessage(error: { code?: ErrorCode | string; message?: string }): { text: string; tone: StatusTone } {
  const message = error.message?.toLowerCase() ?? ''

  switch (error.code) {
    case ErrorCode.UserCancelled:
      return { text: '', tone: 'neutral' }
    case ErrorCode.AlreadyOwned:
      return { text: t('settings.purchaseAlreadyOwned'), tone: 'success' }
    case ErrorCode.ItemUnavailable:
    case ErrorCode.SkuNotFound:
      return { text: t('settings.purchaseUnavailable'), tone: 'error' }
    case ErrorCode.BillingUnavailable:
    case ErrorCode.IapNotAvailable:
      return { text: t('settings.storeUnavailable'), tone: 'error' }
    case ErrorCode.NetworkError:
    case ErrorCode.ServiceDisconnected:
    case ErrorCode.ServiceError:
      return { text: t('settings.purchaseConnectionIssue'), tone: 'error' }
    case ErrorCode.Pending:
      return { text: t('settings.purchasePending'), tone: 'neutral' }
    default:
      if (message.includes('billing is not prepared')) {
        return { text: t('settings.storeUnavailable'), tone: 'error' }
      }
      return { text: t('settings.purchaseFailedGeneric'), tone: 'error' }
  }
}

export function PurchaseProvider({ children }: { children: React.ReactNode }) {
  const forceAdFreeForIosScreenshots = Platform.OS === 'ios'
    && process.env.EXPO_PUBLIC_IOS_SCREENSHOT_AD_FREE === '1'

  const [adFree, setAdFree] = useState(forceAdFreeForIosScreenshots)
  const [hydrated, setHydrated] = useState(false)
  const [syncingStore, setSyncingStore] = useState(false)
  const [purchaseBusy, setPurchaseBusy] = useState(false)
  const [restoreBusy, setRestoreBusy] = useState(false)
  const [removeAdsProduct, setRemoveAdsProduct] = useState<Product | null>(null)
  const [cachedRemoveAdsPrice, setCachedRemoveAdsPrice] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [statusTone, setStatusTone] = useState<StatusTone>('neutral')
  const [canRequestAds, setCanRequestAds] = useState(Platform.OS !== 'web')
  const [privacyChoicesAvailable, setPrivacyChoicesAvailable] = useState(false)

  const { connected } = useIAP({
    onPurchaseSuccess: async (purchase: Purchase) => {
      if (!isRemoveAdsPurchase(purchase)) return

      try {
        if (purchase.purchaseState === 'pending') {
          setStatusMessage(t('settings.purchasePending'))
          setStatusTone('neutral')
          return
        }

        await saveEntitlements({ adFree: true })
        setAdFree(true)
        await finishTransaction({ purchase, isConsumable: false })

        const purchases = await queryAvailablePurchases({ onlyIncludeActiveItemsIOS: true })
        const owned = hasRemoveAdsEntitlement(purchases ?? [])
        await saveEntitlements({ adFree: owned })
        setAdFree(owned)
        setStatusMessage(owned ? t('settings.purchaseSuccess') : t('settings.removeAdsOwned'))
        setStatusTone('success')
        await trackEvent('purchase_remove_ads', {
          result: owned ? 'success' : 'owned',
          store: Platform.OS,
        })
      } catch (error: any) {
        const purchaseError = getPurchaseMessage({
          code: error?.code,
          message: error?.message,
        })
        setStatusMessage(purchaseError.text)
        setStatusTone(purchaseError.tone)
        await trackEvent('purchase_remove_ads', {
          result: 'error',
          store: Platform.OS,
          code: error?.code ?? 'unknown',
        })
      } finally {
        setPurchaseBusy(false)
      }
    },
    onPurchaseError: error => {
      const purchaseError = getPurchaseMessage(error)
      setStatusMessage(purchaseError.text)
      setStatusTone(purchaseError.tone)
      setPurchaseBusy(false)
      void trackEvent('purchase_remove_ads', {
        result: 'error',
        store: Platform.OS,
        code: error.code ?? 'unknown',
      })

      if (error.code === ErrorCode.AlreadyOwned) {
        void refreshEntitlements()
      }
    },
    onError: (error: Error) => {
      const purchaseError = getPurchaseMessage({ message: error.message })
      setStatusMessage(purchaseError.text)
      setStatusTone(purchaseError.tone)
      setPurchaseBusy(false)
      setRestoreBusy(false)
      void trackEvent('purchase_store_error', {
        store: Platform.OS,
        message: error.message,
      })
    },
  })

  const saveEntitlements = useCallback(async (next: StoredEntitlements) => {
    await AsyncStorage.setItem(ENTITLEMENTS_KEY, JSON.stringify(next))
  }, [])

  const saveCachedPrice = useCallback(async (price: string) => {
    if (!price) return
    setCachedRemoveAdsPrice(price)
    await AsyncStorage.setItem(LAST_REMOVE_ADS_PRICE_KEY, price)
  }, [])

  const refreshEntitlements = useCallback(async () => {
    if (forceAdFreeForIosScreenshots || Platform.OS === 'web' || !connected) return

    setSyncingStore(true)
    try {
      const [products, purchases] = await Promise.all([
        fetchStoreProducts({ skus: REMOVE_ADS_PRODUCT_IDS, type: 'in-app' }),
        queryAvailablePurchases({ onlyIncludeActiveItemsIOS: true }),
      ])

      const product = (products ?? []).filter(isOneTimeProduct).find(item => item.id === REMOVE_ADS_PRODUCT_ID) ?? null
      const owned = hasRemoveAdsEntitlement(purchases ?? [])

      setRemoveAdsProduct(product)
      setAdFree(owned)
      await saveEntitlements({ adFree: owned })
      if (product?.displayPrice) {
        await saveCachedPrice(product.displayPrice)
      }

      if (!product && !owned && statusTone !== 'success') {
        setStatusMessage('')
        setStatusTone('neutral')
      } else if (statusTone !== 'success') {
        setStatusMessage('')
        setStatusTone('neutral')
      }
    } catch (error: any) {
      const purchaseError = getPurchaseMessage({
        code: error?.code,
        message: error?.message,
      })
      setStatusMessage(purchaseError.text)
      setStatusTone(purchaseError.tone)
    } finally {
      setSyncingStore(false)
    }
  }, [connected, forceAdFreeForIosScreenshots, saveCachedPrice, saveEntitlements, statusTone])

  useEffect(() => {
    if (forceAdFreeForIosScreenshots) {
      setAdFree(true)
      setHydrated(true)
      return
    }

    AsyncStorage.getItem(ENTITLEMENTS_KEY)
      .then(async raw => {
        if (raw) {
          const parsed = JSON.parse(raw) as StoredEntitlements
          setAdFree(Boolean(parsed.adFree))
        }

        const storedPrice = await AsyncStorage.getItem(LAST_REMOVE_ADS_PRICE_KEY)
        if (storedPrice) {
          setCachedRemoveAdsPrice(storedPrice)
        }
      })
      .finally(() => setHydrated(true))
  }, [forceAdFreeForIosScreenshots])

  useEffect(() => {
    if (!hydrated || Platform.OS === 'web') return

    let cancelled = false

    // App measurement is held back by GADDelayAppMeasurementInit, so nothing that
    // could track the user is collected until the ads SDK is initialised below.
    // ATT therefore has to resolve first — and after the UMP form, so the two
    // dialogs never compete for the screen.
    const requestTracking = async () => {
      const status = await requestTrackingPermissionIfNeeded()
      if (status) {
        await trackEvent('att_permission_result', { status })
      }
    }

    const prepareAds = async () => {
      if (adFree) {
        await requestTracking()
        return
      }

      const consent = await gatherAdsConsent()
      if (cancelled) return

      setCanRequestAds(consent.canRequestAds)
      setPrivacyChoicesAvailable(consent.privacyOptionsRequired)

      await requestTracking()
      if (cancelled) return

      if (consent.canRequestAds) {
        await initializeMobileAds().catch(() => undefined)
      }
    }

    prepareAds().catch(() => {
      if (!cancelled) {
        setCanRequestAds(false)
        setPrivacyChoicesAvailable(false)
      }
    })

    return () => {
      cancelled = true
    }
  }, [hydrated, adFree])

  useEffect(() => {
    if (!hydrated || !connected) return
    void refreshEntitlements()
  }, [connected, hydrated, refreshEntitlements])

  const buyRemoveAds = useCallback(async () => {
    if (Platform.OS === 'web') return
    if (forceAdFreeForIosScreenshots) {
      setStatusMessage(t('settings.removeAdsOwned'))
      setStatusTone('success')
      return
    }
    if (adFree) {
      setStatusMessage(t('settings.removeAdsOwned'))
      setStatusTone('success')
      return
    }

    setPurchaseBusy(true)
    setStatusMessage('')
    setStatusTone('neutral')
    await trackEvent('purchase_remove_ads', {
      result: 'started',
      store: Platform.OS,
    })

    try {
      await requestPurchase({
        request: {
          apple: { sku: REMOVE_ADS_PRODUCT_ID },
          google: { skus: [REMOVE_ADS_PRODUCT_ID] },
        },
        type: 'in-app',
      })
    } catch (error: any) {
      const purchaseError = getPurchaseMessage({
        code: error?.code,
        message: error?.message,
      })
      setStatusMessage(purchaseError.text)
      setStatusTone(purchaseError.tone)
      setPurchaseBusy(false)
      await trackEvent('purchase_remove_ads', {
        result: 'error',
        store: Platform.OS,
        code: error?.code ?? 'unknown',
      })
    }
  }, [adFree, forceAdFreeForIosScreenshots])

  const restorePurchases = useCallback(async () => {
    if (Platform.OS === 'web') return
    if (forceAdFreeForIosScreenshots) {
      setStatusMessage(t('settings.removeAdsOwned'))
      setStatusTone('success')
      return
    }

    setRestoreBusy(true)
    setStatusMessage('')
    setStatusTone('neutral')
    await trackEvent('purchase_restore', {
      result: 'started',
      store: Platform.OS,
    })

    try {
      await restoreStorePurchases()
      const purchases = await queryAvailablePurchases({ onlyIncludeActiveItemsIOS: true })
      const owned = hasRemoveAdsEntitlement(purchases ?? [])

      setAdFree(owned)
      await saveEntitlements({ adFree: owned })
      setStatusMessage(owned ? t('settings.purchasesRestored') : t('settings.noPurchasesToRestore'))
      setStatusTone(owned ? 'success' : 'neutral')
      await trackEvent('purchase_restore', {
        result: owned ? 'restored' : 'none_found',
        store: Platform.OS,
      })
    } catch (error: any) {
      const purchaseError = getPurchaseMessage({
        code: error?.code,
        message: error?.message,
      })
      setStatusMessage(purchaseError.text)
      setStatusTone(purchaseError.tone)
      await trackEvent('purchase_restore', {
        result: 'error',
        store: Platform.OS,
        code: error?.code ?? 'unknown',
      })
    } finally {
      setRestoreBusy(false)
    }
  }, [forceAdFreeForIosScreenshots, saveEntitlements])

  const openPrivacyChoices = useCallback(async () => {
    const shown = await showAdsPrivacyOptions().catch(() => false)
    await trackEvent('privacy_choices_opened', {
      shown,
      store: Platform.OS,
    })
    if (shown) {
      const consent = await gatherAdsConsent().catch(() => ({
        canRequestAds: false,
        privacyOptionsRequired: false,
      }))
      setCanRequestAds(consent.canRequestAds)
      setPrivacyChoicesAvailable(consent.privacyOptionsRequired)
      if (consent.canRequestAds) {
        await initializeMobileAds().catch(() => undefined)
      }
    }
    return shown
  }, [])

  const value = useMemo<PurchaseContextValue>(() => ({
    adFree,
    loading: !hydrated || syncingStore,
    canRequestAds,
    privacyChoicesAvailable,
    storeConnected: connected,
    removeAdsProduct,
    cachedRemoveAdsPrice,
    purchaseBusy,
    restoreBusy,
    statusMessage,
    statusTone,
    buyRemoveAds,
    restorePurchases,
    openPrivacyChoices,
  }), [
    adFree,
    hydrated,
    syncingStore,
    canRequestAds,
    privacyChoicesAvailable,
    connected,
    removeAdsProduct,
    cachedRemoveAdsPrice,
    purchaseBusy,
    restoreBusy,
    statusMessage,
    statusTone,
    buyRemoveAds,
    restorePurchases,
    openPrivacyChoices,
  ])

  return (
    <PurchaseContext.Provider value={value}>
      {children}
    </PurchaseContext.Provider>
  )
}

export function usePurchases(): PurchaseContextValue {
  const ctx = useContext(PurchaseContext)
  if (!ctx) throw new Error('usePurchases must be used inside PurchaseProvider')
  return ctx
}

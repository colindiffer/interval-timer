import React from 'react'
import { usePurchases } from '../context/PurchaseContext'
import TestBannerAd from './TestBannerAd'

export default function InlineAdCard() {
  const { adFree, loading, canRequestAds } = usePurchases()
  if (adFree || loading || !canRequestAds) return null
  return <TestBannerAd variant="inline" />
}

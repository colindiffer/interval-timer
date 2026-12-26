import { Platform } from 'react-native'

type BannerVariant = 'footer' | 'inline'

const bannerUnitIds: Record<BannerVariant, { ios?: string; android?: string }> = {
  footer: {
    ios:
      process.env.EXPO_PUBLIC_ADMOB_IOS_BANNER_FOOTER_UNIT_ID
      ?? 'ca-app-pub-7047560171408604/2457739960',
    android:
      process.env.EXPO_PUBLIC_ADMOB_ANDROID_BANNER_FOOTER_UNIT_ID
      ?? 'ca-app-pub-7047560171408604/5679037661',
  },
  inline: {
    ios:
      process.env.EXPO_PUBLIC_ADMOB_IOS_BANNER_INLINE_UNIT_ID
      ?? 'ca-app-pub-7047560171408604/2537631018',
    android:
      process.env.EXPO_PUBLIC_ADMOB_ANDROID_BANNER_INLINE_UNIT_ID
      ?? 'ca-app-pub-7047560171408604/3052874320',
  },
}

export function getBannerUnitId(variant: BannerVariant): string | null {
  if (Platform.OS === 'ios') {
    return bannerUnitIds[variant].ios ?? null
  }

  if (Platform.OS === 'android') {
    return bannerUnitIds[variant].android ?? null
  }

  return null
}

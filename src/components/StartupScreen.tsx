import React, { useEffect, useRef, useState } from 'react'
import { Animated, Easing, Image, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { FontSize, FontWeight, Radius, Spacing, useColors } from '../theme'
import Logo from './Logo'

const LOADING_DURATION_MS = 3000
const STUDIO_HOLD_MS = 1500
const STUDIO_FADE_MS = 400

export default function StartupScreen() {
  const C = useColors()
  const styles = createStyles(C)
  const progress = useRef(new Animated.Value(0)).current
  const studioOpacity = useRef(new Animated.Value(1)).current
  const [studioDone, setStudioDone] = useState(false)

  useEffect(() => {
    Animated.timing(studioOpacity, {
      toValue: 0,
      delay: STUDIO_HOLD_MS,
      duration: STUDIO_FADE_MS,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setStudioDone(true)
    })
  }, [studioOpacity])

  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: LOADING_DURATION_MS,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: false,
    }).start()
  }, [progress])

  const width = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  })

  return (
    <View style={styles.root}>
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.content}>
        <View style={styles.logoShell}>
          <Logo size={108} />
        </View>
        <Text style={styles.title}>Flash Interval Timer</Text>
        <View style={styles.track}>
          <Animated.View style={[styles.fill, { width }]} />
        </View>
      </View>
    </SafeAreaView>
      {studioDone ? null : (
        // DifferApps studio mark, shown on every launch before the app's own loading screen
        <Animated.View style={[styles.studio, { opacity: studioOpacity }]}>
          <Image
            source={require('../../assets/differapps-splash.png')}
            style={styles.studioImage}
            resizeMode="cover"
            accessibilityLabel="DifferApps"
          />
        </Animated.View>
      )}
    </View>
  )
}

function createStyles(C: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: C.bg,
    },
    studio: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: '#03071F',
    },
    studioImage: {
      width: '100%',
      height: '100%',
    },
    content: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Spacing.xl,
      gap: Spacing.lg,
    },
    logoShell: {
      width: 148,
      height: 148,
      borderRadius: 44,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: C.bgCard,
      borderWidth: 1,
      borderColor: C.border,
    },
    logo: {
      width: 108,
      height: 108,
    },
    title: {
      fontSize: FontSize.xl,
      fontWeight: FontWeight.heavy,
      color: C.textPrimary,
      textAlign: 'center',
    },
    track: {
      width: '78%',
      maxWidth: 280,
      height: 10,
      borderRadius: Radius.pill,
      overflow: 'hidden',
      backgroundColor: C.bgCardAlt,
      borderWidth: 1,
      borderColor: C.border,
    },
    fill: {
      height: '100%',
      borderRadius: Radius.pill,
      backgroundColor: C.accent,
    },
  })
}

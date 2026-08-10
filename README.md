# Interval Timer

A phone-first interval timer focused on fast setup, clear mid-workout controls, and simple saved workouts.

> "What phase am I on, how long is left, and what comes next?"

## Current product shape
- iPhone, iPad, and Android
- Local-first runtime
- Simple but well designed
- Firebase native foundation added, with optional account sign-in and manual workout sync
- One-time `Remove ads` purchase is live in settings
- Current ad surfaces are still placeholder/test implementations
- No video ads

## Current stack
- Expo 54
- React Native 0.81.5
- TypeScript
- React Navigation
- AsyncStorage
- React Native Firebase (`app`, `analytics`, `auth`, `firestore`)
- `expo-av`
- `expo-build-properties`
- `expo-haptics`
- `react-native-svg`

## Current navigation
- `Library`
- `Create`
- `History`
- `Settings`

`Workout Builder` opens as a modal.
`Active Workout` is a full-screen modal with no back swipe.

## Current feature set
- Big circular countdown timer with progress around the edge
- Tap circle to start or resume
- Separate pause button
- Single-tap exit button
- Skip to next step
- Favourite toggle on timer and workout cards
- Quick-start `New workout` card on key tabs
- Presets open into the workout editor, not straight into the timer
- Saved workouts live in Library
- Advanced workout editing with custom set-by-set variations
- Quick advanced templates: descending rests, pyramid, negative split
- Skip last rest toggle
- Light, dark, and system display mode
- Per-phase colour selection in settings
- Multiple selectable sound themes
- Android background timer via persistent notification
- Android notification actions for `Pause` / `Resume` and `Skip`
- Android background countdown / phase audio cues

## Current data and backend state
- AsyncStorage is still the live source of truth for workouts, history, favourites, settings, and last workout
- Firebase packages are installed and wrapped in `src/lib/firebase.ts`
- Native Firebase files are present for iOS and Android
- Expo config is set up with `@react-native-firebase/app`
- Sign-in flow is built for Google, Apple, and email/password
- Firestore sync is available as an explicit manual upload/restore flow
- No analytics events are wired yet

## Current settings
- Theme: light, dark, system
- Audio mode: sound, voice, none
- Final count
- Sound theme selection
- Phase colour selection

## Ads
- Inline ad placeholders or test inventory in `Create`
- Inline ad placeholders or test inventory in `Library`
- Inline ad placeholders or test inventory in `History`
- Banner placeholder or test inventory in `Settings`
- No ads on active workout
- No video ads

## Current constraints
- Android background execution is implemented through a foreground service notification
- iOS background execution is still not implemented
- Android notification actions currently rely on a local patch inside `node_modules/react-native-background-actions`
- Audio uses local cue files and `expo-speech`; background cue behaviour is currently Android-focused
- Firebase currently handles sign-in and optional manual workout sync
- Native Firebase modules will need a dev build / native run once those code paths are used at runtime
- Watch support is not in scope yet
- Ad implementation still needs production inventory and final release validation

## Docs
- [Plan](./PLAN.md)
- [Wireframes](./WIREFRAMES.md)
- [Architecture](./ARCHITECTURE.md)

## Run
```powershell
npx expo start
```

## Type check
```powershell
npx tsc --noEmit
```
# AdMob unit IDs

Banner placements are wired through Expo public env vars. If these are missing, the app falls back to Google test ads.

- `EXPO_PUBLIC_ADMOB_IOS_BANNER_FOOTER_UNIT_ID`
- `EXPO_PUBLIC_ADMOB_ANDROID_BANNER_FOOTER_UNIT_ID`
- `EXPO_PUBLIC_ADMOB_IOS_BANNER_INLINE_UNIT_ID`
- `EXPO_PUBLIC_ADMOB_ANDROID_BANNER_INLINE_UNIT_ID`

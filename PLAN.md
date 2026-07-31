# Interval Timer - Current Plan

## Product definition

Phone-first interval timer for running and interval work.

The app should answer three things at a glance:
- what phase am I on
- how long is left
- what happens next

## Locked decisions
- Support iPhone and iPad on iOS, plus Android phones and tablets where the UI holds up
- Local-first storage today
- Keep the app simple
- Limit presets to 20
- Keep monetisation to a single one-time remove-ads purchase
- Keep ad surfaces simple and outside the active workout flow
- Never use video ads
- Firebase can be added underneath the app, but should not complicate the core timer UX

## What is already built

### Core timer
- Timer engine in TypeScript
- Warmup, work, rest, cooldown phases
- Pause, resume, stop
- Skip to next step
- Ready state on open, no auto-start
- History logging

### Navigation
- `Library`
- `Create`
- `History`
- `Settings`
- `Active Workout` as full-screen modal
- `Workout Builder` as modal

### Workout management
- Create workout
- Edit workout
- Duplicate workout into editor
- Save workout to library
- Favourite workouts
- Up to 20 presets
- Advanced custom intervals
- Advanced templates
- Skip last rest toggle

### Active workout UX
- Large circular timer
- Tap circle to start or resume
- Small deliberate pause button
- Single-tap exit button
- No swipe back
- Next phase preview
- Favourite toggle
- Android background notification handoff
- Android notification `Pause` / `Resume` and `Skip`
- Android background audio cues

### Settings
- Theme mode
- Audio mode selector
- Final countdown
- Sound theme choice
- Per-phase colour choice

### Firebase foundation
- `@react-native-firebase/app`
- `@react-native-firebase/analytics`
- `@react-native-firebase/auth`
- `@react-native-firebase/firestore`
- Native config files in place for iOS and Android
- Shared Firebase wrapper module in `src/lib/firebase.ts`
- Expo plugin config working with `@react-native-firebase/app`

### Storage and persistence
- AsyncStorage remains the active source of truth
- Workouts, history, favourites, settings, and last workout all persist locally
- Optional manual cloud sync is active through signed-in upload and restore actions

## Current backlog

### High priority
- Decide whether Firebase should stay limited to manual sync or expand further
- Decide the long-term source-of-truth plan before deepening Firestore integration
- Validate the existing sign-in and manual sync flow for release quality
- Move the local `react-native-background-actions` notification patch into a durable patching strategy
- Add explicit dev-build notes to the project flow once Firebase runtime usage begins
- Review all 20 presets and tighten the timings where needed
- Improve settings polish so old controls remain obvious
- Replace placeholder or test ad inventory with production-ready configuration
- Keep support and store metadata in step with the app release

### Medium priority
- Define analytics event naming before instrumenting screens
- Improve account and sync UX now that sign-in is live
- Let users preview a full phase colour theme, not just per-phase colour dots
- Improve history grouping and detail
- Add a better last-workout shortcut on create or library
- Tune the active timer layout further for light mode and larger iPad layouts
- Add a clearer active-state notification style and metadata polish

### Later
- iOS background execution
- Automatic cloud sync between devices
- Watch support
- Additional monetisation beyond remove-ads, if ever needed

## Working rules
- Active workout screen must stay distraction-free
- Never show ads during a workout
- Never force a multi-step start flow for common actions
- Presets should be editable before use
- Favourites should always surface somewhere visible
- Backend work must not make the timer dependent on network availability

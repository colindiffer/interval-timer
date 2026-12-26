# iOS Release Notes — 1.1 (21)

Context for the 1.1 (21) resubmission after Apple rejected 1.1 (20), plus the
native linking bug found while verifying it. Recorded here so future debugging
has local context inside the repo.

Branch: `release/1.1-21-att-fix`

| Commit | Change |
| --- | --- |
| `c4a531a` | Update Android upload certificate after Play key reset |
| `89ef49b` | Add account deletion data layer and harden storage reads |
| `bbebeee` | Resolve preset names at call time and keep analytics user id |
| `bf8d09c` | Stop interrupting workouts with Live Activity alerts |
| `93f57dc` | Request App Tracking Transparency before initialising ads |
| `5928c7d` | Fix Live Activity module never being autolinked |

---

## 1. App Store rejection — Guideline 2.1, App Tracking Transparency

Submission ID `960a705b-3b1a-4171-a55a-9caf12edf2ca`, reviewed August 14, 2026
on iPhone 17 Pro Max and iPad Air 11-inch (M3), iOS/iPadOS 26.6.

> The app uses the AppTrackingTransparency framework, but we are unable to
> locate the App Tracking Transparency permission request.

The reviewer was correct. Build 20 could not display the prompt.

### Root cause

**Nothing ever called for authorisation.** The ATT framework was in the binary
because the Google Mobile Ads SDK links it, which is why the reviewer could see
the framework but no prompt.

The misleading part is commit `428e520`, named *"Add ATT consent flow"*. It did
not add ATT. It added Google's **User Messaging Platform** consent flow
(`src/lib/adsConsent.ts`), which handles GDPR and ad personalisation. UMP and
ATT are separate mechanisms and neither substitutes for the other. The helper
`src/lib/tracking.ts` existed but had **zero callers**.

**Secondary cause, specific to local builds.** `f1bb427` dropped
`expo prebuild` from the dev loop, so `app.json` no longer feeds the native
project — `ios/` is now the source of truth. The committed `Info.plist` had no
`NSUserTrackingUsageDescription`, and iOS refuses to present the prompt without
it, returning `denied` silently. The key was present in `app.json` all along,
which is why this was easy to miss.

### Fix

- `src/lib/tracking.ts` — ATT helper, with two important guards:
  - **Waits for `AppState === 'active'`.** iOS silently refuses to present the
    prompt unless the app is foreground active, so a request fired during
    launch or behind the splash screen resolves to `denied` with no dialog
    ever appearing. This is the most common reason ATT "doesn't work" on a
    fresh install.
  - An in-flight promise guard, so concurrent callers share one request.
- `src/context/PurchaseContext.tsx` — the actual call, ordered
  **UMP consent → ATT → `initializeMobileAds()`**. Both halves of that order
  matter: ATT after the UMP form so the two modals never compete for the
  screen, and before ads init so no measurement data is collected first.
  `adFree` was removed from the effect's early return so ad-free users are
  still asked. Result logged as `att_permission_result`.
- `Info.plist` — added `NSUserTrackingUsageDescription`, set
  `GADDelayAppMeasurementInit` to `true`.
- `app.json` — added an explicit `expo-tracking-transparency` plugin entry.
  Inert for the local Xcode flow, present so the usage string survives if
  prebuild is ever reintroduced.

### Verifying the prompt

1. **Settings → Privacy & Security → Tracking → "Allow Apps to Request to
   Track" must be ON.** If it is off the prompt never appears and the status
   returns `denied`. Check this before concluding anything is broken.
2. Delete the app fully — this resets ATT state for the bundle ID.
3. Install, launch, and confirm the prompt appears before the Library screen.

Confirmed working on device on August 14, 2026. Console shows
`🟢 Registering module 'ExpoTrackingTransparency'` followed by
`🟢 Creating JS object for module 'ExpoTrackingTransparency'`.

### Recording for App Review

Apple asked for a screen recording, to go in **App Review Information → Notes**.
It must be:

- On a **physical device** — not the Simulator.
- From a **Release build** — a dev build shows the Expo developer menu, which
  appeared stacked behind the ATT prompt during testing and is not something to
  put in front of a reviewer.

Showing: fresh install launch → ATT prompt → user response → the flow that
follows.

---

## 2. Live Activity module was never autolinked

Found while verifying the ATT fix. Unrelated to the rejection, but it was in
the same binary and the Lock Screen feature was dead in **both** Debug and
Release.

### Symptom

`requireNativeModule('LiveActivity')` threw `native_module_missing`, surfacing
as a blocking mid-workout alert. `bf8d09c` demoted that to a console warning,
which fixed the interruption but also removed the only visible signal that the
feature was broken — hence chasing it down properly.

### Evidence

The device log lists every registered Expo module. `LiveActivity` was absent:

```
🟢 Registering module 'ExpoIap'
🟢 Registering module 'ExpoKeepAwake'
🟢 Registering module 'ExpoSpeech'
🟢 Registering module 'ExpoStoreReview'
🟢 Registering module 'ExpoTrackingTransparency'
```

Confirmed in the generated autolinking manifest, which listed no
`LiveActivityModule` in either configuration:

```
ios/Pods/Target Support Files/Pods-FlashIntervalTimerWorkout/ExpoModulesProvider.swift
```

The confusing part: the pod **was** in `Podfile.lock` and compiled fine. The
Swift built, it just was never registered with the JS runtime.

### Root cause

The podspec and Swift source sat at the module root:

```
modules/live-activity/
├── LiveActivity.podspec        ← wrong location
├── LiveActivityModule.swift    ← wrong location
├── expo-module.config.json
└── index.ts
```

Expo autolinking associates a module with its pod by finding the podspec in an
Apple subdirectory. With the files at the root, `expo-modules-autolinking
search` found the module but `resolve` dropped it — so it contributed no pod
and its module class never reached the provider.

A second, smaller problem: `expo-module.config.json` used the legacy
`"platforms": ["ios"]` with an `"ios"` key. Expo SDK 54 (54.0.33 here) uses
`"apple"`. Every working module in `node_modules` uses the `apple` form.

### Fix

Moved the Apple sources into `ios/` and updated the config:

```
modules/live-activity/
├── expo-module.config.json     { "platforms": ["apple"], "apple": { "modules": ["LiveActivityModule"] } }
├── index.ts
└── ios/
    ├── LiveActivity.podspec
    └── LiveActivityModule.swift
```

`s.source_files = '**/*.{swift}'` is relative to the podspec directory, so it
still resolves correctly after the move.

### Verifying

```
npx expo-modules-autolinking resolve -p apple --json
```

Resolved module count went 22 → 23, with
`live-activity -> ['LiveActivityModule']` and its pod. After `pod install`,
`LiveActivityModule.self` appears in `ExpoModulesProvider.swift` in both the
`EXPO_CONFIGURATION_DEBUG` and release branches.

At runtime, look for `🟢 Registering module 'LiveActivity'` in the log. **This
still needs confirming on device** — start a workout, lock the phone, check for
the Lock Screen tile.

### Note on the duplicated attributes type

`TimerActivityAttributes` is declared twice — once in
`modules/live-activity/ios/LiveActivityModule.swift` for the app side, once in
`ios/IntervalTimerWidget/TimerLiveActivity.swift` for the widget. ActivityKit
matches these across processes, so the two declarations **must stay in sync**.
Changing one without the other breaks the Lock Screen tile silently.

---

## 3. `edcbf4f` did not compile

Worth recording because it was invisible until checked. `edcbf4f` committed the
delete-account UI and its `AuthContext` wiring, but not the three functions
those import:

```
src/context/AuthContext.tsx(16,3):  TS2305: '../auth/authService' has no exported member 'deleteCurrentUser'
src/context/AuthContext.tsx(19,10): TS2305: '../data/syncService' has no exported member 'clearLocalAccountData'
src/context/AuthContext.tsx(19,33): TS2305: '../data/syncService' has no exported member 'deleteAccountData'
```

The implementations were sitting uncommitted in the working tree, so local
builds worked while `main` was broken for anyone else. `89ef49b` commits them.

Account deletion is also an Apple requirement — **Guideline 5.1.1(v)** — for any
app offering account creation, which Flash does via Google, Apple and email. It
cannot simply be dropped from a release.

Worth running `npx tsc --noEmit` before tagging a release build.

---

## 4. Where version numbers live

`f1bb427` dropped `expo prebuild`, so **`app.json` no longer drives the native
build**. For 1.1 (21) the numbers were set in three places:

| Location | Keys |
| --- | --- |
| `ios/FlashIntervalTimerWorkout/Info.plist` | `CFBundleShortVersionString`, `CFBundleVersion` — hardcoded for the app target |
| `project.pbxproj` (widget target) | `MARKETING_VERSION`, `CURRENT_PROJECT_VERSION` — the widget reads these via `$(...)` |
| `app.json` | `version`, `ios.buildNumber` — kept in sync, but not consumed by local builds |

The widget's version and build must match the app's or App Store validation
rejects the upload.

The repo was at 1.0.8 (17) while Apple had reviewed 1.1 (20), meaning build 20
was versioned in Xcode without committing. Watch for that drift.

Codemagic is no longer used. `codemagic.yaml` still contains a workflow that
runs `expo prebuild` and sets `buildNumber` from a UTC timestamp; it does not
reflect how builds are made now.

---

## 5. Build environment gotchas

**CocoaPods fails on Ruby 4.0.** CocoaPods 1.16.2 on Homebrew Ruby 4.0.3 throws
during `pod install`:

```
Unicode Normalization not appropriate for ASCII-8BIT (Encoding::CompatibilityError)
```

Workaround — force a UTF-8 locale:

```
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pod install
```

**Run npm commands from the repo root.** `npx tsc --noEmit` from the home
directory picks up no local TypeScript and prints "This is not the tsc command
you are looking for".

---

## 6. Open items

Not addressed in this release.

- **SKAdNetwork identifiers are missing.** The runtime log reports
  `50 required SKAdNetwork identifier(s) missing from Info.plist`. The
  `react-native-google-mobile-ads` plugin would inject these via
  `sk_ad_network_items`, but prebuild no longer runs, so they never reached
  `Info.plist`. This weakens ad attribution and therefore revenue. It does not
  affect review.
- **Delete-account strings are English only.** `t()` falls back to English, so
  nothing breaks, but es, fr, de, pt-BR and ja users see English on that row.
- **Firebase Analytics initialises before ATT resolves.** It will not read the
  IDFA without authorisation, so the current setup is the standard accepted
  implementation. Gating it behind
  `FIREBASE_ANALYTICS_COLLECTION_ENABLED=false` until ATT returns would be
  stricter if Apple pushes back.
- **`.idea/` is partly tracked.** `.idea/caches/deviceStreaming.xml` is in git
  and churns hundreds of lines per session. Worth gitignoring.
- **React Native Firebase namespaced API is deprecated.** The log is full of
  v22 migration warnings for `getApp()`, `logEvent()`, `setUserProperty()` and
  others. Removed in the next major.

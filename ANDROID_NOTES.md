# Android Build Notes

This file records the current Android-specific release setup and the main gotchas worth remembering.

## Current status

- Native Android project is committed in `android/`
- App version is driven from `app.json`
- `scripts/build-android-release.mjs` runs Expo prebuild, syncs `versionCode` and `versionName`, then builds `bundleRelease`
- Android background timing is implemented through a foreground service notification and native action bridge

## Release signing

Release builds must use a real upload keystore. The Gradle app module now expects these values:

- `FLASH_UPLOAD_STORE_FILE`
- `FLASH_UPLOAD_STORE_PASSWORD`
- `FLASH_UPLOAD_KEY_ALIAS`
- `FLASH_UPLOAD_KEY_PASSWORD`

You can provide them either as Gradle properties or environment variables.

If they are missing, `bundleRelease` and other release builds should fail early instead of silently producing a debug-signed artifact.

## Manifest cleanup

The main manifest intentionally keeps only the permissions needed for the current app flow:

- foreground service
- foreground service media playback
- internet
- audio settings
- post notifications
- vibrate
- wake lock
- Play billing

Debug-only overlay permission remains in the debug manifests where Expo tooling may need it.

## Known release follow-up

- AdMob IDs are still test IDs in `app.json` and the Android manifest metadata
- A final Android release build still needs Java/Android SDK available locally or in CI
- Play signing SHA keys must stay aligned with Firebase if Google sign-in is used in production

## Upload key reset on August 2, 2026

Google Play Console confirmed a new upload certificate for `com.differapps.intervaltimer`, valid from August 2, 2026 at 5:43 PM UTC.

- Upload MD5: `7C:12:83:A2:B2:60:B1:68:76:53:43:56:66:C8:FA:76`
- Upload SHA-1: `F3:01:99:47:C5:7D:59:19:4A:1D:A2:B6:38:6A:2D:56:4E:4A:CD:09`

Important:

- This was an upload key reset, not necessarily a Play App Signing certificate change
- Do not hand-edit `google-services.json` with guessed OAuth client IDs
- If locally signed Android release builds need Google sign-in, add the new upload fingerprint in Firebase, then re-download `google-services.json`
- If Play-distributed builds need Google sign-in, verify the Play App Signing fingerprints in Firebase separately

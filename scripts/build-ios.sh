#!/bin/bash
# Local iOS build script — replaces Codemagic for App Store / TestFlight uploads.
# Prerequisites: Xcode CLI tools, CocoaPods, valid Apple Distribution certificate
# and App Store provisioning profiles installed in Keychain/Xcode.
#
# Usage:
#   ./scripts/build-ios.sh           # archive + export IPA (App Store)
#   ./scripts/build-ios.sh testflight  # same, then upload to TestFlight via xcrun altool
set -e

ARCHIVE_PATH="build/ios/Flash.xcarchive"
EXPORT_PATH="build/ios/ipa"
EXPORT_OPTIONS="ExportOptions.plist"

echo "→ Pod install"
(cd ios && pod install)

WORKSPACE=$(find ios -name "*.xcworkspace" -maxdepth 1 | head -1)
SCHEME=$(basename "$WORKSPACE" .xcworkspace)
echo "→ Archiving $SCHEME"

mkdir -p build/ios

xcodebuild archive \
  -workspace "$WORKSPACE" \
  -scheme "$SCHEME" \
  -configuration Release \
  -archivePath "$ARCHIVE_PATH" \
  CLANG_ENABLE_EXPLICIT_MODULES=NO \
  -allowProvisioningUpdates \
  | xcpretty || xcodebuild archive \
      -workspace "$WORKSPACE" \
      -scheme "$SCHEME" \
      -configuration Release \
      -archivePath "$ARCHIVE_PATH" \
      CLANG_ENABLE_EXPLICIT_MODULES=NO \
      -allowProvisioningUpdates

echo "→ Exporting IPA"
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportOptionsPlist "$EXPORT_OPTIONS" \
  -exportPath "$EXPORT_PATH" \
  -allowProvisioningUpdates

echo "✓ IPA ready at $EXPORT_PATH"

if [ "${1}" = "testflight" ]; then
  IPA=$(find "$EXPORT_PATH" -name "*.ipa" | head -1)
  echo "→ Uploading $IPA to TestFlight"
  xcrun altool --upload-app \
    --type ios \
    --file "$IPA" \
    --apiKey "$APP_STORE_CONNECT_API_KEY_ID" \
    --apiIssuer "$APP_STORE_CONNECT_ISSUER_ID"
  echo "✓ Upload complete"
fi

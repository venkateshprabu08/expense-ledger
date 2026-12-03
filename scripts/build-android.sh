#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ ! -f .env ]]; then
  printf 'Create the production Firebase .env before building the installable release.\n' >&2
  exit 1
fi
node --input-type=module - <<'JS'
import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';
const config = parseEnv(readFileSync('.env', 'utf8'));
for (const name of ['FIREBASE_API_KEY', 'FIREBASE_AUTH_DOMAIN', 'FIREBASE_PROJECT_ID', 'FIREBASE_APP_ID', 'GOOGLE_WEB_CLIENT_ID']) {
  if (!(process.env['EXPO_PUBLIC_' + name] || config['EXPO_PUBLIC_' + name])) throw new Error('Missing EXPO_PUBLIC_' + name);
}
JS

: "${ANDROID_HOME:?Set ANDROID_HOME to the local Android SDK path.}"
: "${EXPENSE_KEYSTORE:?Set EXPENSE_KEYSTORE to the absolute path of the permanent signing keystore.}"
: "${EXPENSE_KEY_ALIAS:?Set EXPENSE_KEY_ALIAS to the release key alias.}"
test -f "$EXPENSE_KEYSTORE"
export EXPO_PUBLIC_DEMO_MODE=0
export EXPENSE_QA_APK=0
export EXPO_NO_TELEMETRY=1
npx --no-install expo prebuild --platform android --no-install
# Produce a genuinely unsigned release, then align and sign it locally.
node --input-type=module - <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const path = 'android/app/build.gradle';
const original = readFileSync(path, 'utf8');
const before = 'signingConfig signingConfigs.debug';
const index = original.lastIndexOf(before);
if (index < 0 && !original.includes('signingConfig null')) throw new Error('Review the generated Android release signing block.');
if (index >= 0 && !original.includes('signingConfig null')) {
  if (!original.slice(0, index).endsWith('            ')) throw new Error('Unexpected Android build configuration.');
  writeFileSync(path, original.slice(0, index) + 'signingConfig null' + original.slice(index + before.length));
}
JS
gradle_args=(-p android app:assembleRelease --console=plain)
if [[ -n "${EXPENSE_ANDROID_ARCHITECTURES:-}" ]]; then
  gradle_args+=("-PreactNativeArchitectures=$EXPENSE_ANDROID_ARCHITECTURES")
fi
if [[ "${EXPENSE_GRADLE_OFFLINE:-0}" == 1 ]]; then
  gradle_args+=(--offline)
fi
./android/gradlew "${gradle_args[@]}"
build_tools="$ANDROID_HOME/build-tools/37.0.0"
mkdir -p releases
aligned="$(mktemp -d "${TMPDIR:-/tmp}/expense-apk.XXXXXX")"
trap 'unlink "$aligned/aligned.apk" 2>/dev/null || true; rmdir "$aligned"' EXIT
apk="releases/expense-ledger-$(node -p "require('./app.json').expo.android.versionCode").apk"
"$build_tools/zipalign" -P 16 -f 4 android/app/build/outputs/apk/release/app-release-unsigned.apk "$aligned/aligned.apk"
if [[ -z "${EXPENSE_KEYSTORE_PASSWORD:-}" ]]; then
  if [[ -n "${EXPENSE_KEYSTORE_KEYCHAIN_SERVICE:-}" ]]; then
    printf 'Allow Keychain access on this Mac when prompted.\n'
    EXPENSE_KEYSTORE_PASSWORD="$(/usr/bin/security find-generic-password -s "$EXPENSE_KEYSTORE_KEYCHAIN_SERVICE" -a "$EXPENSE_KEY_ALIAS" -w)"
  else
    read -rs -p 'Keystore password: ' EXPENSE_KEYSTORE_PASSWORD
    printf '\n'
  fi
fi
export EXPENSE_KEYSTORE_PASSWORD
export EXPENSE_KEY_PASSWORD="${EXPENSE_KEY_PASSWORD:-$EXPENSE_KEYSTORE_PASSWORD}"
"$build_tools/apksigner" sign --ks "$EXPENSE_KEYSTORE" --ks-key-alias "$EXPENSE_KEY_ALIAS" \
  --ks-pass env:EXPENSE_KEYSTORE_PASSWORD --key-pass env:EXPENSE_KEY_PASSWORD --out "$apk" "$aligned/aligned.apk"
"$build_tools/apksigner" verify --verbose --print-certs "$apk"
printf 'Signed APK at %s\n' "$apk"

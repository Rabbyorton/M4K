#!/bin/bash
# M4K Remote Android manual APK build (no Gradle):
# aapt2 + javac + d8 + zipalign + apksigner.
# Output: ../dist/M4K-Remote-v2.2.apk
set -e
cd "$(dirname "$0")"
ROOT=$HOME/workspace/sheetsage2-android
SDK=$ROOT/toolchain/sdk
BT=$SDK/build-tools/34.0.0
AJAR=$SDK/platforms/android-34/android.jar
export JAVA_HOME=$ROOT/toolchain/jdk
export PATH=$JAVA_HOME/bin:$PATH

mkdir -p ../dist
rm -f ../dist/M4K-Remote-v2.1.apk ../dist/M4K-Remote-v2.1.apk.idsig
rm -rf build
mkdir -p build/classes build/dex build/gen

echo "== resources =="
$BT/aapt2 compile --dir res -o build/res.zip
$BT/aapt2 link -o build/base.apk -I $AJAR --manifest AndroidManifest.xml \
  --java build/gen build/res.zip

echo "== javac =="
find src build/gen -name '*.java' > build/sources.txt
javac -source 8 -target 8 -encoding UTF-8 -cp "$AJAR" -d build/classes @build/sources.txt

echo "== d8 =="
$BT/d8 --min-api 26 --lib $AJAR --output build/dex \
  $(find build/classes -name '*.class')

echo "== package =="
cp build/base.apk build/app-unsigned.apk
(cd build/dex && zip -q ../app-unsigned.apk classes*.dex)
$BT/zipalign -f -p 4 build/app-unsigned.apk build/app-aligned.apk

if [ -z "$M4K_KEYSTORE_PASS" ]; then
  read -r -s -p "Enter M4K keystore password: " M4K_KEYSTORE_PASS
  echo
fi
if [ -z "$M4K_KEYSTORE_PASS" ]; then
  echo "M4K_KEYSTORE_PASS is required" >&2
  exit 1
fi
export M4K_KEYSTORE_PASS
echo "== sign =="
if [ ! -f m4kremote.keystore ]; then
  keytool -genkeypair -keystore m4kremote.keystore -alias m4kremote \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$M4K_KEYSTORE_PASS" -keypass "$M4K_KEYSTORE_PASS" \
    -dname "CN=M4K Remote, O=Rabby Bhai, C=BD"
fi
$BT/apksigner sign --ks m4kremote.keystore --ks-pass env:M4K_KEYSTORE_PASS \
  --key-pass env:M4K_KEYSTORE_PASS --out ../dist/M4K-Remote-v2.2.apk build/app-aligned.apk
$BT/apksigner verify --print-certs ../dist/M4K-Remote-v2.2.apk | head -3
$BT/aapt2 dump badging ../dist/M4K-Remote-v2.2.apk | head -4
ls -la ../dist/M4K-Remote-v2.2.apk
sha256sum ../dist/M4K-Remote-v2.2.apk
echo "APK_BUILD_DONE"

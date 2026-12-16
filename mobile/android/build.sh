#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
base="$PWD/.local/phone-tooling"
tools="$base/tools"
work="$PWD/.local/android-build"
android="$PWD/mobile/android"
jdk="${JAVA_HOME:-$base/jdk/Contents/Home}"
platform="${ANDROID_JAR:-$tools/platform-36.jar}"
model="$PWD/.local/models/qwen.gguf"
light="${MOA_LIGHT:-0}"
output="dist/android/Moa.apk"
if [ ! -x "$jdk/bin/javac" ]; then echo 'JDK 21이 필요합니다. JAVA_HOME을 지정하세요.'; exit 1; fi
if [ ! -x "$tools/aapt2" ]; then echo '먼저 mobile/android/prepare.sh를 실행하세요.'; exit 1; fi
if [ ! -r "$platform" ]; then echo 'Android 16 참조 파일이 필요해요. mobile/android/prepare.sh를 실행하세요.'; exit 1; fi
if [ -z "${ANDROID_JAR:-}" ]; then
    echo "ead18e465e8a4c2b93a59d7d7a68c1830f3cd8f1b6bcdfd96f45d658ba979ce3  $platform" | shasum -a 256 -c -
fi
if [ "$light" = 1 ]; then
    output="dist/android/Moa-Light.apk"
else
    echo "ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a  $model" | shasum -a 256 -c -
fi
node mobile/web/build.mjs
mkdir -p "$work" dist/android
build="$(mktemp -d "$work/assemble-XXXXXXXX")"
trap 'rm -rf "$build"' EXIT
mkdir -p "$build"/{assets,classes,java,dex,res/drawable-nodpi}
cp -R "$android/res/." "$build/res/"
cp public/icon-512.png "$build/res/drawable-nodpi/moa.png"
cp dist/phone/{index.html,script.js,script.js.LEGAL.txt,font.woff2,style.css,moa.svg} "$build/assets/"
if [ "$light" != 1 ]; then
    cp dist/phone/wllama.wasm "$build/assets/"
    ln "$model" "$build/assets/qwen.gguf"
fi
"$tools/aapt2" compile --dir "$build/res" -o "$build/res.zip"
"$tools/aapt2" link -o "$build/base.apk" -I "$platform" --manifest "$android/AndroidManifest.xml" --java "$build/java" -A "$build/assets" -0 gguf -0 wasm "$build/res.zip"
"$jdk/bin/javac" --release 8 -encoding UTF-8 -cp "$platform" -d "$build/classes" "$build/java/kr/moa/preview/R.java" "$android/src/kr/moa/preview/"*.java
"$jdk/bin/java" -cp "$tools/r8.jar" com.android.tools.r8.D8 --min-api 28 --lib "$jdk" --lib "$platform" --output "$build/dex" "$build/classes/kr/moa/preview/"*.class
(cd "$build/dex" && zip -q "$build/base.apk" classes.dex)
python3 mobile/android/tools/align.py "$build/base.apk" "$build/aligned.apk"
"$jdk/bin/java" -cp "$tools/apksig.jar" mobile/android/tools/SignApk.java "$build/aligned.apk" "$output" .local/phone-signing/debug.p12
"$tools/aapt2" dump badging "$output" | sed -n '1,8p'
shasum -a 256 "$output"

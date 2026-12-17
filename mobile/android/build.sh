#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
base="$PWD/.local/phone-tooling"
tools="$base/tools"
work="$PWD/.local/android-build"
android="$PWD/mobile/android"

sha256_check() {
  local sum="$1" file="$2"
  if command -v sha256sum >/dev/null 2>&1; then
    echo "$sum  $file" | sha256sum -c -
  else
    echo "$sum  $file" | shasum -a 256 -c -
  fi
}

print_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1"
  else
    shasum -a 256 "$1"
  fi
}

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*)
    echo "Native Windows cannot build this APK. Use Ubuntu on WSL2 (x86_64) and run the same commands there." >&2
    exit 1
    ;;
esac

for cmd in python3 zip unzip; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Missing '$cmd'. Install it, then run this script again." >&2
    exit 1
  fi
done

if [ -n "${JAVA_HOME:-}" ] && [ -x "${JAVA_HOME}/bin/javac" ]; then
  jdk="$JAVA_HOME"
elif [ -x "$base/jdk/Contents/Home/bin/javac" ]; then
  jdk="$base/jdk/Contents/Home"
elif [ -x "$base/jdk/bin/javac" ]; then
  jdk="$base/jdk"
else
  echo "JDK 21 is required. Set JAVA_HOME or run mobile/android/prepare.sh." >&2
  exit 1
fi
if ! "$jdk/bin/javac" -version >/dev/null 2>&1; then
  echo "javac at $jdk does not run on this machine. Run mobile/android/prepare.sh again." >&2
  exit 1
fi
if ! "$jdk/bin/java" -version 2>&1 | grep -q 'version "21'; then
  echo "JDK 21 is required. Found a different Java at $jdk." >&2
  exit 1
fi

platform="${ANDROID_JAR:-$tools/platform-36.jar}"
model="$PWD/.local/models/qwen.gguf"
light="${MOA_LIGHT:-0}"
output="dist/android/Moa.apk"
if [ ! -x "$tools/aapt2" ]; then
  echo "Run mobile/android/prepare.sh first." >&2
  exit 1
fi
if ! "$tools/aapt2" version >/dev/null 2>&1; then
  echo "aapt2 does not run on this machine. Run mobile/android/prepare.sh again so it downloads the binary for this OS." >&2
  exit 1
fi
if [ ! -r "$platform" ]; then
  echo "The Android platform jar is missing. Run mobile/android/prepare.sh." >&2
  exit 1
fi
if [ -z "${ANDROID_JAR:-}" ]; then
  sha256_check ead18e465e8a4c2b93a59d7d7a68c1830f3cd8f1b6bcdfd96f45d658ba979ce3 "$platform"
fi
if [ "$light" = 1 ]; then
  output="dist/android/Moa-Light.apk"
else
  sha256_check ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a "$model"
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
  ln "$model" "$build/assets/qwen.gguf" 2>/dev/null || cp -a "$model" "$build/assets/qwen.gguf"
fi
"$tools/aapt2" compile --dir "$build/res" -o "$build/res.zip"
"$tools/aapt2" link -o "$build/base.apk" -I "$platform" --manifest "$android/AndroidManifest.xml" --java "$build/java" -A "$build/assets" -0 gguf -0 wasm "$build/res.zip"
"$jdk/bin/javac" --release 8 -encoding UTF-8 -cp "$platform" -d "$build/classes" "$build/java/kr/moa/preview/R.java" "$android/src/kr/moa/preview/"*.java
"$jdk/bin/java" -cp "$tools/r8.jar" com.android.tools.r8.D8 --min-api 28 --lib "$jdk" --lib "$platform" --output "$build/dex" "$build/classes/kr/moa/preview/"*.class
(cd "$build/dex" && zip -q "$build/base.apk" classes.dex)
python3 mobile/android/tools/align.py "$build/base.apk" "$build/aligned.apk"
"$jdk/bin/java" -cp "$tools/apksig.jar" mobile/android/tools/SignApk.java "$build/aligned.apk" "$output" .local/phone-signing/debug.p12
"$tools/aapt2" dump badging "$output" | sed -n '1,8p'
print_sha256 "$output"

#!/bin/bash
# macOS arm64. Tooling, checkpoints and local signing material stay outside Git.
set -euo pipefail
cd "$(dirname "$0")/../.."
base="$PWD/.local/phone-tooling"
tools="$base/tools"
mkdir -p "$tools" .local/models
fetch_checked() {
  local file="$1" sha="$2" url="$3"
  if [[ -f "$file" ]] && echo "$sha  $file" | shasum -a 256 -c - >/dev/null 2>&1; then return; fi
  local temp
  temp="$(mktemp "$file.download-XXXXXXXX")"
  curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 "$url" -o "$temp"
  echo "$sha  $temp" | shasum -a 256 -c -
  mv "$temp" "$file"
}
if [ -z "${JAVA_HOME:-}" ] && [ ! -x "$base/jdk/Contents/Home/bin/javac" ]; then
  fetch_checked "$base/jdk.tar.gz" 48067f2b7c958ed104a9d8a5749be7d25220b0a356b4d2d1bcfaab3e16ad0b14 \
    'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_aarch64_mac_hotspot_21.0.13.1_2.tar.gz'
  mkdir -p "$base/jdk"
  tar -xzf "$base/jdk.tar.gz" --strip-components=1 -C "$base/jdk"
fi
google='https://dl.google.com/dl/android/maven2/com/android/tools'
fetch_checked "$tools/aapt2.jar" 91fb66f4999d114c38713bb4429451e4f2bbe6cfd7c1931e43ee13f52234d426 "$google/build/aapt2/8.10.1-12782657/aapt2-8.10.1-12782657-osx.jar"
fetch_checked "$tools/r8.jar" ba8ec8958c4cf8d80168364f50c06742c7ef9313aae26eac0b9d28c309e04345 "$google/r8/8.10.24/r8-8.10.24.jar"
fetch_checked "$tools/apksig.jar" c070ed1394629d74641aa0906f60b2ffa1ee77e6366a1f93437f59717b1aeb89 "$google/build/apksig/8.10.1/apksig-8.10.1.jar"
if [ -z "${ANDROID_JAR:-}" ]; then
  fetch_checked "$tools/platform-36.jar" ead18e465e8a4c2b93a59d7d7a68c1830f3cd8f1b6bcdfd96f45d658ba979ce3 \
    'https://repo.maven.apache.org/maven2/org/robolectric/android-all/16-robolectric-13921718-2/android-all-16-robolectric-13921718-2.jar'
fi
unzip -p "$tools/aapt2.jar" aapt2 >"$tools/aapt2"
chmod +x "$tools/aapt2"
if [ "${MOA_LIGHT:-0}" != 1 ]; then
  fetch_checked "$PWD/.local/models/qwen.gguf" ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a \
    'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf'
fi

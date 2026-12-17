#!/bin/bash
# Linux x86_64 and macOS (Apple Silicon or Intel).
# Tooling, the optional model, and the debug key stay in .local/ and out of Git.
# Native Windows is refused: the debug signer needs POSIX file permissions.
# On Windows, use Ubuntu on WSL2 (x86_64) and run these commands there.
set -euo pipefail
cd "$(dirname "$0")/../.."
base="$PWD/.local/phone-tooling"
tools="$base/tools"
mkdir -p "$tools" .local/models

sha256_check() {
  local sum="$1" file="$2"
  if command -v sha256sum >/dev/null 2>&1; then
    echo "$sum  $file" | sha256sum -c -
  else
    echo "$sum  $file" | shasum -a 256 -c -
  fi
}

fetch_checked() {
  local file="$1" sha="$2" url="$3"
  if [[ -f "$file" ]] && sha256_check "$sha" "$file" >/dev/null 2>&1; then return; fi
  local temp
  temp="$(mktemp "$file.download-XXXXXXXX")"
  curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 "$url" -o "$temp"
  sha256_check "$sha" "$temp"
  mv "$temp" "$file"
}

jdk_runs() {
  [ -n "${1:-}" ] && [ -x "$1/bin/javac" ] && "$1/bin/javac" -version >/dev/null 2>&1
}

os="$(uname -s)"
arch="$(uname -m)"
case "$os" in
  MINGW*|MSYS*|CYGWIN*)
    echo "Native Windows cannot build this APK. Debug signing needs POSIX file permissions." >&2
    echo "Install Ubuntu on WSL2 (x86_64) and run the same commands inside the Linux filesystem." >&2
    exit 1
    ;;
esac

jdk_style=linux
case "$os-$arch" in
  Linux-x86_64|Linux-amd64)
    jdk_sha=bb8a93f9ae6e7a693b2b721e85dbeff26ae1a77447985a8d7afcdd9c7cf6222e
    jdk_file=OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz
    aapt_os=linux
    aapt_sha=52f864b7fd20a9ff09fc3db96162537a63c5b38ecc1c2549db4b491c6a517ff0
    ;;
  Darwin-arm64)
    jdk_style=mac
    jdk_sha=48067f2b7c958ed104a9d8a5749be7d25220b0a356b4d2d1bcfaab3e16ad0b14
    jdk_file=OpenJDK21U-jdk_aarch64_mac_hotspot_21.0.13.1_2.tar.gz
    aapt_os=osx
    aapt_sha=91fb66f4999d114c38713bb4429451e4f2bbe6cfd7c1931e43ee13f52234d426
    ;;
  Darwin-x86_64)
    jdk_style=mac
    jdk_sha=1b5eff1741bb83d32e2e19aade71452bb42e40f047c01d3e178d438304c9a26d
    jdk_file=OpenJDK21U-jdk_x64_mac_hotspot_21.0.13.1_2.tar.gz
    aapt_os=osx
    aapt_sha=91fb66f4999d114c38713bb4429451e4f2bbe6cfd7c1931e43ee13f52234d426
    ;;
  Linux-aarch64|Linux-arm64)
    echo "Linux on ARM is not supported: the pinned aapt2 binary is x86_64 only." >&2
    echo "Use Linux x86_64, macOS, or Windows through WSL2 on an x86_64 PC." >&2
    exit 1
    ;;
  *)
    echo "Unsupported system: $os $arch." >&2
    echo "Use Linux x86_64, macOS, or Windows through WSL2 (x86_64)." >&2
    exit 1
    ;;
esac

jdk_url="https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/${jdk_file}"
if [ "$jdk_style" = mac ]; then
  bundled="$base/jdk/Contents/Home"
else
  bundled="$base/jdk"
fi

if [ -n "${JAVA_HOME:-}" ]; then
  if ! jdk_runs "$JAVA_HOME"; then
    echo "JAVA_HOME is set but javac does not run: $JAVA_HOME" >&2
    exit 1
  fi
elif ! jdk_runs "$bundled"; then
  rm -rf "$base/jdk"
  fetch_checked "$base/jdk.tar.gz" "$jdk_sha" "$jdk_url"
  mkdir -p "$base/jdk"
  tar -xzf "$base/jdk.tar.gz" --strip-components=1 -C "$base/jdk"
  if ! jdk_runs "$bundled"; then
    echo "The downloaded JDK 21 did not produce a working javac at $bundled." >&2
    exit 1
  fi
fi

google='https://dl.google.com/dl/android/maven2/com/android/tools'
fetch_checked "$tools/aapt2.jar" "$aapt_sha" \
  "$google/build/aapt2/8.10.1-12782657/aapt2-8.10.1-12782657-${aapt_os}.jar"
fetch_checked "$tools/r8.jar" ba8ec8958c4cf8d80168364f50c06742c7ef9313aae26eac0b9d28c309e04345 \
  "$google/r8/8.10.24/r8-8.10.24.jar"
fetch_checked "$tools/apksig.jar" c070ed1394629d74641aa0906f60b2ffa1ee77e6366a1f93437f59717b1aeb89 \
  "$google/build/apksig/8.10.1/apksig-8.10.1.jar"
if [ -z "${ANDROID_JAR:-}" ]; then
  fetch_checked "$tools/platform-36.jar" ead18e465e8a4c2b93a59d7d7a68c1830f3cd8f1b6bcdfd96f45d658ba979ce3 \
    'https://repo.maven.apache.org/maven2/org/robolectric/android-all/16-robolectric-13921718-2/android-all-16-robolectric-13921718-2.jar'
fi
unzip -p "$tools/aapt2.jar" aapt2 >"$tools/aapt2"
chmod +x "$tools/aapt2"
if ! "$tools/aapt2" version >/dev/null 2>&1; then
  echo "aapt2 does not run on $os $arch." >&2
  exit 1
fi
if [ "${MOA_LIGHT:-0}" != 1 ]; then
  echo "Downloading Qwen3-0.6B Q4_K_M (about 397 MB) into .local/models/. Set MOA_LIGHT=1 to skip it."
  fetch_checked "$PWD/.local/models/qwen.gguf" ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a \
    'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf'
fi
echo "Android tools ready ($os $arch)."

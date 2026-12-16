#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
platform=${1:-iphonesimulator}
case "$platform" in
  iphonesimulator) target="$(uname -m)-apple-ios17.0-simulator" ;;
  iphoneos) target="arm64-apple-ios17.0" ;;
  *) echo "Usage: $0 [iphonesimulator|iphoneos]" >&2; exit 2 ;;
esac

sdk=$(xcrun --sdk "$platform" --show-sdk-path)
source_dir=../../dist/phone
app=".build/$platform/Moa.app"
files=(index.html script.js script.js.LEGAL.txt style.css font.woff2 moa.svg)
for file in "${files[@]}"; do
  if [[ ! -s "$source_dir/$file" || -L "$source_dir/$file" ]]; then
    echo "먼저 웹 자산을 빌드해 주세요. 확인할 파일은 dist/phone/$file 입니다." >&2
    exit 1
  fi
done
rm -rf "$app"
mkdir -p "$app/phone"
for file in "${files[@]}"; do
  cp "$source_dir/$file" "$app/phone/"
done
cp ../../public/apple-icon.png "$app/MoaIcon60@3x.png"
cp Info.plist "$app/"
if [[ "$platform" == iphoneos ]]; then
  plutil -replace CFBundleSupportedPlatforms.0 -string iPhoneOS "$app/Info.plist"
fi
plutil -lint "$app/Info.plist"
xcrun --sdk "$platform" swiftc -swift-version 6 -warnings-as-errors -parse-as-library \
  -target "$target" -sdk "$sdk" -O LocalWeb.swift Moa.swift -o "$app/Moa"
if [[ "$platform" == iphonesimulator ]]; then
  codesign --force --sign - --timestamp=none "$app"
  codesign --verify --strict "$app"
fi
xcrun vtool -show-build "$app/Moa"
echo "$PWD/$app"

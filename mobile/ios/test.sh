#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
./build.sh
assets=.build/iphonesimulator/Moa.app/phone
xcrun --sdk macosx swiftc -swift-version 6 -warnings-as-errors -parse-as-library \
  LocalWeb.swift Tests/WebProbe.swift -o .build/probe
id=$(uuidgen)
trap '.build/probe cleanup "$id"' EXIT
.build/probe write "$id" "$assets"
.build/probe read "$id" "$assets"

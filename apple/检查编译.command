#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
test -f Latice/www/index.html
xcodebuild -project Latice.xcodeproj -scheme Latice -configuration Debug \
    -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$HOME/Library/Developer/Xcode/DerivedData/latice-check" \
    CODE_SIGNING_ALLOWED=NO build

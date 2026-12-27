#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if ! xcodebuild -version >/dev/null 2>&1; then
    echo '请先在 Mac 上安装并打开 Xcode 16 或更新版本，完成首次配置。'
    exit 1
fi
project=(-project Latice.xcodeproj -scheme Latice -configuration Debug)
manual() {
    echo '请在 Xcode 的 Settings → Accounts 登录自己的 Apple 账号。'
    echo '选择 Latice 项目 → Latice 目标 → Signing & Capabilities → Team。'
    echo '连接并解锁设备，按提示信任电脑、开启开发者模式，选设备后按 ⌘R。'
    open Latice.xcodeproj
    exit 0
}
settings="$(xcodebuild "${project[@]}" -destination 'generic/platform=iOS' -showBuildSettings)"
team="$(printf '%s\n' "$settings" | awk '$1=="DEVELOPMENT_TEAM" {print $3; exit}')"
if [[ ! "$team" =~ ^[A-Z0-9]{10}$ ]]; then manual; fi
ids="$(xcodebuild "${project[@]}" -showdestinations | awk '/Ineligible destinations/{exit} /platform:iOS,/ && !/error:/ {print}' | sed -nE 's/.* id:([0-9A-Fa-f-]{24,40}),.*/\1/p' | sort -u)"
if [[ ! "$ids" =~ ^[0-9A-Fa-f-]{24,40}$ ]]; then manual; fi
printf '目标设备 %s，团队 %s。将让 Xcode 自动签名并安装 latice，确认继续吗？[y/N] ' "$ids" "$team"
read -r agree
[[ "$agree" == y || "$agree" == Y ]] || exit 0
build="$HOME/Library/Developer/Xcode/DerivedData/latice-$team"
xcodebuild "${project[@]}" -destination "platform=iOS,id=$ids" -derivedDataPath "$build" \
    -allowProvisioningUpdates -allowProvisioningDeviceRegistration build
app="$build/Build/Products/Debug-iphoneos/latice.app"
test -d "$app"
xcrun devicectl device install app --device "$ids" "$app"
echo '安装完成。请从设备主屏幕打开 latice。'

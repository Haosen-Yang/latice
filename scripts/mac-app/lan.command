#!/bin/sh
set -eu
base=$(CDPATH='' cd -- "$(dirname "$0")" && pwd -P)
case "$(/usr/bin/uname -m)" in
  arm64) cpu=arm64 ;;
  x86_64) cpu=x64 ;;
  *) printf '%s\n' '需要 Apple 芯片或 Intel 处理器的 Mac。' >&2; exit 1 ;;
esac
app=''
for path in "/Applications/latice.app" "$HOME/Applications/latice.app" "$base/latice.app"; do
  if [ -x "$path/Contents/Helpers/$cpu/node" ] && [ -f "$path/Contents/Resources/reader/server/start.mjs" ]; then
    app=$path
    break
  fi
done
if [ -z "$app" ]; then
  printf '%s\n' '找不到完整的 latice.app。请先将它拖入「应用程序」文件夹。' >&2
  exit 1
fi
printf '%s\n' '请先退出本机服务。局域网模式将通过 HTTP 提供阅读服务，仅供可信的私人网络使用。'
printf '%s' '要开启局域网访问吗？输入 Y 并按回车确认，其他输入将取消。 '
IFS= read -r choice || exit 0
case "$choice" in Y|y) ;; *) exit 0 ;; esac
unset NODE_OPTIONS NODE_PATH
exec "$app/Contents/Helpers/$cpu/node" "$app/Contents/Resources/reader/server/start.mjs" --lan

#!/bin/sh
set -eu
CDPATH='' cd -- "$(dirname "$0")"

# Finder 启动的终端可能没有加载 Homebrew 的路径。
export PATH="/opt/homebrew/opt/node@24/bin:/usr/local/opt/node@24/bin:$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
  echo '需要 Node.js 24 或更高版本。请安装 Node.js 24.18+，再重新打开本文件。' >&2
  exit 1
fi
if [ ! -f dist/index.html ] || [ ! -f server/index.mjs ] || [ ! -f server/progress.mjs ]; then
  echo '找不到阅读器文件，请完整解压后再启动。' >&2
  exit 1
fi

exec node --input-type=module - "$@" <<'NODE'
import { execFile } from 'node:child_process'
import { createReaderServer } from './server/index.mjs'

const args = process.argv.slice(2)
const lan = args.includes('--lan')
const port = Number(process.env.PORT || 4173)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT 必须是 1 到 65535 之间的整数。')
  process.exit(1)
}
const url = 'http://localhost:' + port + (args.includes('--note') ? '/?quick=note' : '/')
function openReader() {
  console.log('latice  ' + url)
  if (process.platform === 'darwin' && !process.env.READER_NO_OPEN) {
    execFile('/usr/bin/open', [url], (error) => {
      if (error) console.error('请在浏览器中手动打开上方地址。')
    })
  }
}

const server = createReaderServer({ localOnly: !lan })
server.once('error', async (error) => {
  if (error.code !== 'EADDRINUSE') throw error
  const page = await fetch('http://127.0.0.1:' + port + '/', {
    signal: AbortSignal.timeout(1800),
    redirect: 'error',
  }).then((response) => response.ok ? response.text() : '').catch(() => '')
  const legacy = page.includes('<title>墨屿阅读</title>')
  if (legacy || page.includes('<title>latice</title>')) {
    console.log(legacy
      ? '检测到旧版服务。要使用新版，请在原终端按 Ctrl+C，随后重新启动 latice。'
      : 'latice 已在运行。切换网络模式前请先在原终端按 Ctrl+C。')
    openReader()
  } else {
    console.error('端口 ' + port + ' 已被其他程序占用。请先释放端口或更改 PORT。')
    process.exitCode = 1
  }
})
server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(lan ? '已开启局域网访问，请仅在可信网络使用。' : '仅本机访问。')
  console.log('阅读时请保留此窗口，按 Ctrl+C 停止服务。')
  openReader()
})
NODE

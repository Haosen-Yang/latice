import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { startServer } from '../server/index.mjs'

const port = Number(process.env.PORT || 4173)
const url = 'http://localhost:' + port + (process.argv.includes('--note') ? '/?quick=note' : '/')
async function running() {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1800) })
    if (!response.ok) return false
    const page = await response.text()
    if (page.includes('<title>latice</title>')) return true
    if (!page.includes('<title>墨屿阅读</title>')) return false
    console.log('检测到旧版服务。要使用新版，请在原窗口按 Ctrl+C，随后重新启动 latice。')
    return true
  } catch {
    return false
  }
}
function open() {
  if (process.platform === 'win32' && !process.env.READER_NO_OPEN)
    spawn('explorer.exe', [url], { detached: true, windowsHide: true, stdio: 'ignore' }).unref()
}
if (!existsSync(new URL('../dist/index.html', import.meta.url))) {
  console.error('找不到编译后的页面。请完整解压，或先运行 npm ci 和 npm run build。')
  process.exitCode = 1
} else if (await running()) {
  console.log('阅读服务已在运行，打开 ' + url)
  open()
} else {
  const server = startServer({ port })
  server.once('listening', () => {
    console.log('latice 已启动。使用期间保留这个窗口，按 Ctrl+C 退出。')
    open()
  })
  server.once('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? '端口已被其他程序占用，请更改 PORT。' : error.message)
    process.exitCode = 1
  })
}

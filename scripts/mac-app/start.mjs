import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { createReaderServer } from './index.mjs'

const run = promisify(execFile)
const port = 4173
const address = 'http://localhost:' + port + '/'

// Do not switch ports for an upgrade. The browser associates the book collection with its exact origin.
export async function matchesEdition(base) {
  try {
    const options = { redirect: 'error', signal: AbortSignal.timeout(2400) }
    for (const file of ['index.html', 'reader-sw.js']) {
      const expected = await readFile(new URL('../dist/' + file, import.meta.url))
      const reply = await fetch(new URL(file, base), options)
      if (
        !reply.ok ||
        Number(reply.headers.get('content-length')) !== expected.length ||
        !expected.equals(Buffer.from(await reply.arrayBuffer()))
      )
        return false
    }
    const net = await fetch(new URL('/api/network', base), options)
    return net.ok && (await net.json()).localOnly === true
  } catch {
    return false
  }
}

export async function host({ port = 4173, dataDir, lan = false } = {}) {
  const server = createReaderServer({ localOnly: !lan, dataDir })
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', resolve)
    })
    return server
  } catch (error) {
    server.close()
    if (lan || error.code !== 'EADDRINUSE') throw error
    if (!(await matchesEdition('http://127.0.0.1:' + port + '/'))) throw error
    return null
  }
}

async function alert(message) {
  const script = [
    'on run argv',
    'display alert "latice" message (item 1 of argv) buttons {"好"} default button "好"',
    'end run',
  ]
  await run('/usr/bin/osascript', [...script.flatMap((line) => ['-e', line]), message])
}

async function launch() {
  const lan = process.argv[2] === '--lan'
  const server = await host({ lan })
  const open = async (path = '') => {
    try {
      await run('/usr/bin/open', [address + path])
    } catch {
      await alert('请在常用浏览器中打开 ' + address + path)
    }
  }
  if (!server) return open()
  if (lan) {
    console.log('局域网服务已开启。请使用书架菜单的二维码。按 Control+C 停止服务。')
    console.log('本机打开 ' + address)
    const stop = () => {
      server.close()
      server.closeAllConnections()
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    await open()
    return
  }
  const controller = new AbortController()
  const stop = () => controller.abort()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  // The system dialog belongs to a separate process. Launch the browser above it,
  // and keep the control window available to reopen a tab or end this local session.
  const script = [
    'try',
    'set readerMessage to "本机阅读服务运行中。关闭网页后，点「退出」即可停止服务。" & return & return & "http://localhost:4173"',
    'set answer to display dialog readerMessage with title "latice" buttons {"退出", "随手记", "打开书架"} default button "打开书架" cancel button "退出"',
    'return button returned of answer',
    'on error number -128',
    'return "退出"',
    'end try',
  ].flatMap((line) => ['-e', line])
  try {
    let path = ''
    while (!controller.signal.aborted) {
      const timer = setTimeout(() => void open(path), 350)
      try {
        const result = await run('/usr/bin/osascript', script, { signal: controller.signal })
        const choice = result.stdout.trim()
        if (choice === '退出') break
        path = choice === '随手记' ? '?quick=note' : ''
      } finally {
        clearTimeout(timer)
      }
    }
  } catch (error) {
    if (!controller.signal.aborted) throw error
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

if (import.meta.main)
  launch().catch(async (error) => {
    const message =
      error.code === 'EADDRINUSE'
        ? '4173 端口已被占用，请先退出旧版 latice 或使用该端口的程序。为了继续使用原来的书架，本次不会切换地址。'
        : '本机阅读服务无法启动。请检查应用是否完整，以及用户目录是否有可用空间。'
    console.error(message, error)
    await alert(message).catch(() => {})
    process.exitCode = 1
  })

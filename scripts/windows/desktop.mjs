// Installed beside index.mjs. The tray owns this server through its stdin pipe.
import { createReaderServer } from './index.mjs'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
const check = process.argv.includes('--verify')
const lan = !check && process.argv.includes('--lan')
const port = check ? 0 : 4173
async function existing() {
  for (const name of ['index.html', 'reader-sw.js']) {
    const response = await fetch('http://127.0.0.1:4173/' + name, {
      redirect: 'error',
      signal: AbortSignal.timeout(2400),
    })
    if (
      !response.ok ||
      (await response.text()) !== readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8')
    )
      return false
  }
  return true
}
try {
  const server = createReaderServer({ localOnly: !lan })
  try {
    server.listen(port, lan ? '0.0.0.0' : '127.0.0.1')
    await once(server, 'listening')
    const stop = () => {
      if (!server.listening) return
      server.close()
      server.closeIdleConnections()
      process.stdin.unref()
    }
    process.stdin.once('data', stop)
    process.stdin.once('end', stop)
    process.stdin.resume()
    console.log('READY ' + server.address().port)
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error
    const matches = await existing().catch(() => false)
    console.log(matches ? 'EXISTING' : 'OCCUPIED')
  }
} catch (error) {
  console.log('FAILED ' + (error.code || ''))
  process.exitCode = 1
}

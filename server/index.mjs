import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir, networkInterfaces } from 'node:os'
import { extname, join, relative, isAbsolute, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { openProgress } from './progress.mjs'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
}

function lanAddresses() {
  const interfaces = Object.entries(networkInterfaces())
  // Prefer the physical wireless adapter over virtual switches and VPNs.
  const rank = (name) =>
    /wlan|wi-?fi|无线/i.test(name) ? 0 : /virtual|vpn|switch|docker|tun/i.test(name) ? 2 : 1
  return interfaces
    .sort(([a], [b]) => rank(a) - rank(b))
    .flatMap(([, addresses]) => addresses)
    .filter(
      (a) =>
        a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address),
    )
    .map((a) => a.address)
}

async function sendFile(req, res, root, pathname) {
  const file = pathname === '/' ? 'index.html' : pathname.slice(1)
  if (/[\\:\0]/.test(file) || file.split('/').some((part) => !part || part.startsWith('.'))) return false
  const path = await realpath(join(root, file))
  const local = relative(root, path)
  if (local.startsWith('..') || isAbsolute(local)) return false
  const info = await stat(path)
  if (!info.isFile()) return false
  res.writeHead(200, {
    'Content-Type': contentTypes[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': 'no-cache',
  })
  if (req.method === 'HEAD') res.end()
  else await pipeline(createReadStream(path), res)
  return true
}

export function createReaderServer({
  localOnly = false,
  distDir = dist,
  dataDir = process.env.READER_DATA_DIR || join(homedir(), '.local-reader'),
  extraApi,
} = {}) {
  const progress = openProgress(dataDir)
  const root = resolve(distDir)
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cache-Control', 'no-store')
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }
    try {
      const { host, origin } = req.headers
      const [, hostname, port] = /^([\w.-]+|\[::1\])(?::(\d{1,5}))?$/i.exec(host) ?? []
      if (
        !hostname ||
        (!['localhost', '127.0.0.1', '[::1]'].includes(hostname) && !lanAddresses().includes(hostname))
      ) {
        return reply(403, { error: '请通过本机或局域网 IP 地址访问' })
      }
      if (origin && origin !== 'http://' + host && origin !== 'https://' + host) {
        return reply(403, { error: '不允许跨站请求' })
      }
      if (!req.url.startsWith('/') || req.url.startsWith('//')) return reply(400, { error: '无效的路径' })
      const pathname = decodeURIComponent(req.url.split('?')[0])
      if (pathname === '/api/network' && req.method === 'GET') {
        return reply(200, {
          localOnly,
          urls: localOnly ? [] : lanAddresses().map((ip) => 'http://' + ip + (port ? ':' + port : '') + '/'),
        })
      }
      if (pathname === '/api/sync') return await progress.sync(req, reply)
      if (pathname.startsWith('/api/')) {
        if (extraApi && (await extraApi(req, res, pathname))) return
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        if (await sendFile(req, res, root, pathname)) return
      }
      reply(404, { error: '未找到资源' })
    } catch (err) {
      if (res.headersSent || res.destroyed) return res.destroy()
      if (err instanceof URIError) return reply(400, { error: '无效的路径' })
      if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return reply(404, { error: '未找到资源' })
      console.error('阅读服务请求失败', err.code || err.name)
      reply(500, { error: '阅读服务内部错误' })
    }
  })
  server.on('close', progress.close)
  return server
}

export function startServer({ port = Number(process.env.PORT || 4173), ...options } = {}) {
  const server = createReaderServer(options)
  return server.listen(port, '0.0.0.0', () => {
    const { port } = server.address()
    console.log('电脑端  http://localhost:' + port + '/')
    for (const ip of lanAddresses()) console.log('局域网  http://' + ip + ':' + port + '/')
  })
}

if (import.meta.main) startServer()

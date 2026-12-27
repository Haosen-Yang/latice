import assert from 'node:assert/strict'
import { lstatSync, readdirSync } from 'node:fs'

// Both source archives must contain the inputs required by npm ci.
export const sourceRoots = [
  'src',
  'scripts',
  'tests',
  'server',
  'assets',
  'public',
  'docs',
  'index.html',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
  'ARTWORK.md',
  'README.md',
  '启动latice.command',
  '.gitignore',
  '.gitattributes',
]

const privateFile =
  /\.(?:p8|p12|pfx|p7b|p7c|cer|crt|csr|keystore|jks|key|pem|dpapi|mobileprovision|provisionprofile|sqlite\d*|db|log|bak)(?:$|[.-])/i
const localConfig =
  /^(?:(?:local|key|keystore)\.properties|id_(?:rsa|ed25519|ecdsa)|(?:credentials?|secrets?|passwords?|tokens?|service-account)\..+)$/i

export function assertArchivePath(path) {
  const parts = path.split('/')
  assert(!parts.some((p) => !p || (p.startsWith('.') && p !== '.gitignore' && p !== '.gitattributes')), path)
  assert(!/[\\:]/.test(path) && !privateFile.test(path) && !localConfig.test(parts.at(-1)), path)
}

export function* archiveFiles(roots) {
  for (const path of roots) {
    assertArchivePath(path)
    const entry = lstatSync(path)
    if (entry.isDirectory()) {
      for (const child of readdirSync(path)) {
        if (child.startsWith('.') || child === 'node_modules' || child === '__pycache__') continue
        if (path === 'public' && (child === 'fonts' || child === 'pdfjs')) continue
        yield* archiveFiles([path + '/' + child])
      }
    } else {
      assert(entry.isFile(), path)
      yield path
    }
  }
}

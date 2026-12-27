import { readFileSync, writeFileSync, copyFileSync, mkdirSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { zipSync, unzipSync } from 'fflate'
import { archiveFiles, assertArchivePath, sourceRoots } from './archive-files.mjs'
import { harmonySources } from './harmony-sources.mjs'
import { inspectHap, unsigned, www, prefix } from './verify-hap.mjs'

const hap = inspectHap(unsigned)
const files = {}
for (const name of archiveFiles(harmonySources().map((path) => 'harmony/' + path))) {
  files['latice-tablet/' + name] = readFileSync(name)
}
for (const [path, body] of Object.entries(hap)) {
  if (!path.startsWith(prefix)) continue
  assertArchivePath(path)
  files['latice-tablet/' + www + '/' + path.slice(prefix.length)] = body
}

// Both executables use the same C# source. Only the standalone assistant embeds a clean project.
if (process.platform === 'win32') {
  const temp = '.verify/huawei-easy'
  mkdirSync(temp, { recursive: true })
  const compiler = join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
  const compile = (out, extra = []) => execFileSync(compiler, [
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001', '/out:' + join(out),
    '/r:System.Web.Extensions.dll', '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll',
    ...extra, join('harmony', 'InstallAssistant.cs'),
  ], { windowsHide: true, stdio: 'inherit' })
  const project = Object.fromEntries(Object.entries(files).map(([key, value]) => [key.slice('latice-tablet/'.length), value]))
  const payload = zipSync(project, { level: 5, mtime: new Date(2025, 0, 1) })
  const id = createHash('sha256').update(payload).digest('hex').slice(0, 16)
  const archive = temp + '/project.zip'
  writeFileSync(archive, payload)
  const single = 'latice-华为平板安装助手.exe'
  compile(temp + '/' + single, ['/resource:' + join(archive) + ',project-' + id])
  copyFileSync(temp + '/' + single, single)
  compile(temp + '/assistant.exe')
  files['latice-tablet/华为平板安装助手.exe'] = readFileSync(temp + '/assistant.exe')
  console.log('Built Windows x64 assistants for clean DevEco project', id)
}
for (const name of archiveFiles(sourceRoots)) {
  // Other native launchers are built from separate projects.
  if (/^(scripts|tests)\/(?:package-)?(?:apple|android)(?:[./-]|$)/i.test(name)) continue
  files['latice-tablet/' + name] = readFileSync(name)
}
files['latice-tablet/请先阅读.md'] = readFileSync('harmony/README.md')
files['latice-tablet/THIRD_PARTY_NOTICES.txt'] = readFileSync(www + '/THIRD_PARTY_NOTICES.txt')
const name = 'latice-鸿蒙平板-DevEco工程.zip'
const output = 'latice-鸿蒙平板-未签名.hap'
writeFileSync(name, zipSync(files, { level: 5 }))
const unpacked = unzipSync(readFileSync(name))
assert.equal(Object.keys(files).length, Object.keys(unpacked).length)
for (const key of Object.keys(files)) assert(Buffer.from(unpacked[key]).equals(files[key]), key)
if (!existsSync(output) || !readFileSync(output).equals(readFileSync(unsigned))) copyFileSync(unsigned, output)
assert(readFileSync(output).equals(readFileSync(unsigned)))
console.log('Verified DevEco project archive with', Object.keys(files).length, 'files and unsigned HAP.')

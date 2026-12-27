// Run after npm run package:harmony on Windows. Only the fake hdc in our test folder is used.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { harmonySources } from '../scripts/harmony-sources.mjs'
import { unsigned, www } from '../scripts/verify-hap.mjs'

assert.equal(process.platform, 'win32')
const root = resolve('.verify/huawei-easy')
const exe = resolve('latice-华为平板安装助手.exe')
const packageZip = unzipSync(readFileSync('latice-鸿蒙平板-DevEco工程.zip'))
const helper = join(root, 'test-launcher.exe')
mkdirSync(root, { recursive: true })
writeFileSync(helper, packageZip['latice-tablet/华为平板安装助手.exe'])
const project = Object.keys(packageZip).filter(key => key.startsWith('latice-tablet/harmony/'))
const expected = [
  ...harmonySources().map(name => 'harmony/' + name),
  ...readdirSync(www, { recursive: true, withFileTypes: true }).filter(file => file.isFile())
    .map(file => join(file.parentPath, file.name).replaceAll('\\', '/')),
]
const relative = path => path.slice('latice-tablet/'.length)
assert.deepEqual(project.map(relative).sort(), expected.sort())
for (const path of Object.keys(packageZip)) {
  assert(!/(?:\.p12|\.pfx|\.csr|\.cer|\.crt|\.p7b|\.keystore|\.jks|\.pem|\.key|local\.properties|\.env|\.hap)$/i.test(path), path)
}
const run = (program, args, code, env = {}) => {
  const r = spawnSync(program, args, { windowsHide: true, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 60000 })
  if (r.error) throw r.error
  assert.equal(r.status, code, r.stderr + r.stdout)
  return r.stdout
}
const payload = readFileSync(join(root, 'project.zip'))
const id = createHash('sha256').update(payload).digest('hex').slice(0, 16)
const out = join(root, '解包 验证')
const folder = join(out, 'project-' + id)
run(exe, ['--extract-to', out], 0)
for (const path of project) {
  const name = relative(path)
  assert(readFileSync(join(folder, name)).equals(packageZip[path]), name)
  assert(readFileSync(name).equals(packageZip[path]), name)
}
assert.deepEqual(JSON.parse(readFileSync(join(folder, 'harmony/build-profile.json5'), 'utf8')).app.signingConfigs, [])
const sentinel = join(folder, 'harmony/local.properties')
writeFileSync(sentinel, '# local test only\n')
run(exe, ['--extract-to', out], 0)
assert.equal(readFileSync(sentinel, 'utf8'), '# local test only\n')
const fake = join(root, 'test-hdc.exe')
const source = join(root, 'test-hdc.cs')
writeFileSync(source, 'using System; class Test { static int Main(string[] args) { if(String.Join(" ",args)!="list targets") return 9; Console.WriteLine(Environment.GetEnvironmentVariable("TEST_DEVICES")); return 0; } }')
run(join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), ['/nologo', '/out:' + fake, source], 0)
const directory = join(folder, 'harmony')
const renamed = join(root, 'entry-default-signed.hap')
copyFileSync(unsigned, renamed)
for (const program of [exe, helper]) {
  for (const [count, targets] of ['[Empty]', 'TEST_A', 'TEST_A\nTEST_B'].entries()) {
    const status = run(program, ['--check', directory, '-', fake], 0, { TEST_DEVICES: targets })
    assert.match(status, new RegExp('检测到 ' + count + ' 台设备'))
    assert.doesNotMatch(status, /TEST_A|TEST_B/)
  }
  const refused = run(program, ['--check', directory, renamed, fake], 1, { TEST_DEVICES: 'TEST_A' })
  assert.match(refused, /未找到有效的签名块结构/)
}
assert(readFileSync(unsigned).equals(readFileSync('latice-鸿蒙平板-未签名.hap')))
console.log('Verified both Windows helpers, ' + expected.length + ' project files, local settings preservation, 0/1/2 mock devices, and renamed unsigned HAP rejection.')

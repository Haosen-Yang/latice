import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'

export const unsigned = 'harmony/entry/build/default/outputs/default/entry-default-unsigned.hap'
export const www = 'harmony/entry/src/main/resources/rawfile/www'
export const prefix = 'resources/rawfile/www/'
export function inspectHap(hap) {
  const files = unzipSync(readFileSync(hap))
  const info = JSON.parse(strFromU8(files['module.json']))
  assert.equal(info.app.bundleName, 'com.moyu.tabletreader')
  assert.equal(info.app.compileSdkType, 'HarmonyOS')
  assert.equal(info.app.minAPIVersion, 50000012)
  assert.deepEqual(info.module.deviceTypes, ['tablet'])
  assert.equal(info.module.mainElement, 'EntryAbility')
  assert(files['ets/modules.abc']?.length > 0)
  const entries = readdirSync(www, { recursive: true, withFileTypes: true }).filter((file) => file.isFile())
  assert.equal(Object.keys(files).filter((name) => name.startsWith(prefix)).length, entries.length)
  for (const file of entries) {
    const path = join(file.parentPath, file.name)
    const name = prefix + relative(www, path).split(sep).join('/')
    assert(files[name] && readFileSync(path).equals(files[name]), 'Resource mismatch in HAP: ' + name)
  }
  console.log(
    'Verified HarmonyOS ' +
      info.app.buildMode +
      ' HAP, ArkTS bytecode and ' +
      entries.length +
      ' identical offline assets.',
  )
  return files
}

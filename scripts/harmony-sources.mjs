import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'

// Explicit allowlist. Never package DevEco's local metadata, generated keys, or profiles.
export function harmonySources() {
  const profile = readFileSync('harmony/build-profile.json5', 'utf8')
  assert(
    !/storePassword|keyPassword|certpath|storeFile|\.p7b|\.p12|\.cer/i.test(profile),
    '本机工程已有签名配置，请使用未含签名材料的干净工程打包。',
  )
  assert.equal(JSON.parse(profile).app.signingConfigs.length, 0)
  return [
    '.gitignore',
    'README.md',
    'Install.ps1',
    'InstallAssistant.cs',
    'build-profile.json5',
    'hvigorfile.ts',
    'oh-package.json5',
    'hvigor/hvigor-config.json5',
    'AppScope/app.json5',
    'AppScope/resources/base/element/string.json',
    'AppScope/resources/base/media/moyu.png',
    'entry/build-profile.json5',
    'entry/hvigorfile.ts',
    'entry/oh-package.json5',
    'entry/src/main/module.json5',
    'entry/src/main/ets/entryability/EntryAbility.ets',
    'entry/src/main/ets/pages/Index.ets',
    'entry/src/main/ets/pages/LocalFiles.ets',
    'entry/src/main/ets/pages/ReaderBridge.ets',
    'entry/src/main/ets/pen/InkModel.ts',
    'entry/src/main/ets/pen/InkBoard.ets',
    'entry/src/main/resources/base/element/color.json',
    'entry/src/main/resources/base/element/string.json',
    'entry/src/main/resources/base/media/launch.png',
    ...['nib', 'marker', 'eraser', 'reference', 'undo', 'redo'].map(
      (name) => 'entry/src/main/resources/base/media/tool_' + name + '.svg',
    ),
    'entry/src/main/resources/base/profile/main_pages.json',
  ]
}

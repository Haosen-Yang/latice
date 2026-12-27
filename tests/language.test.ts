import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { languages, resolveLocale } from '../src/i18n'

describe('interface language', () => {
  it.each([
    ['zh-CN', 'zh-Hans'],
    ['zh-SG', 'zh-Hans'],
    ['zh-Hans-HK', 'zh-Hans'],
    ['zh-Hant-CN', 'zh-Hant'],
    ['zh_TW', 'zh-Hant'],
    ['zh-MO', 'zh-Hant'],
    ['zh-HK', 'zh-Hant'],
    ['ja-JP', 'ja'],
    ['ko-KR', 'ko'],
    ['fr-CA', 'fr'],
    ['de-AT', 'de'],
    ['es-MX', 'es'],
    ['ru-RU', 'ru'],
    ['en-GB', 'en'],
    ['it-IT', 'en'],
  ])('resolves %s to %s', (tag, expected) => {
    expect(resolveLocale([tag])).toBe(expected)
  })

  it('honors the order of browser preferences', () => {
    expect(resolveLocale(['pl-PL', 'es-CO', 'en-US'])).toBe('es')
    expect(resolveLocale([])).toBe('en')
  })

  it('shares exactly one set of keys across all offline language bundles', async () => {
    const { default: keys } = await import('../src/i18n/locales/en.json?keys')
    const bundles = import.meta.glob<string[]>('../src/i18n/locales/*.json', { import: 'default' })
    const locales = Object.keys(languages).filter((id) => id !== 'zh-Hans')
    expect(Object.keys(bundles)).toHaveLength(locales.length)
    expect(keys).toContain('界面语言')
    for (const locale of locales) {
      const path = 'src/i18n/locales/' + locale + '.json'
      const messages = JSON.parse(readFileSync(path, 'utf8'))
      expect(Object.keys(messages).sort(), locale).toEqual(keys)
      const values = await bundles['../' + path]()
      expect(values).toEqual(keys.map((key) => messages[key]))
      expect(values.every((text) => typeof text === 'string' && text.trim().length > 0)).toBe(true)
      for (const key of keys.filter((s) => s.includes('{engine}'))) {
        expect(messages[key].split('{engine}'), locale + ': ' + key).toHaveLength(2)
      }
    }
  })
})

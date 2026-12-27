import { useSyncExternalStore } from 'react'

export const languages = {
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  en: 'English',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  ru: 'Русский',
} as const
export type Locale = keyof typeof languages
export type LanguageChoice = Locale | 'system'
type Messages = Record<string, string>
const key = 'latice-ui-language'
const available = (s: string): s is Locale => Object.prototype.hasOwnProperty.call(languages, s)
const valid = (value?: string | null): value is LanguageChoice =>
  !!value && (available(value) || value === 'system')

// Script takes precedence over region: zh-Hans-HK and zh-Hant-CN are both valid.
export function resolveLocale(tags: readonly string[]): Locale {
  for (const tag of tags) {
    const [base, ...rest] = tag.toLowerCase().replaceAll('_', '-').split('-')
    if (base === 'zh') {
      if (rest.includes('hans')) return 'zh-Hans'
      if (rest.includes('hant') || rest.some((s) => ['tw', 'hk', 'mo'].includes(s))) return 'zh-Hant'
      return 'zh-Hans'
    }
    if (available(base)) return base
  }
  return 'en'
}
function systemLocale(): Locale {
  const native = window.LaticeReading?.systemLanguage?.()
  return resolveLocale(native ? [native] : [navigator.language, ...(navigator.languages || [])])
}
function savedChoice(): LanguageChoice {
  const native = window.LaticeReading?.language?.()
  if (valid(native)) return native
  try {
    const saved = localStorage.getItem(key)
    return valid(saved) ? saved : 'system'
  } catch {
    return 'system'
  }
}

let dictionary: Messages = {}
let active: Locale = 'zh-Hans'
let preference: LanguageChoice = 'system'
let device: Locale = 'zh-Hans'
const listeners = new Set<() => void>()
function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}
const snapshot = () => preference + '|' + active + '|' + device
export function useLocale() {
  useSyncExternalStore(subscribe, snapshot)
  return { active, preference, device }
}
export const interfaceLocale = () => active

// Only translate application-owned labels. The reader, notes, imports, tags,
// and stored identifiers never pass through a document-wide replacement.
export function uiText(text: string): string {
  if (active === 'zh-Hans' || !text || typeof text !== 'string') return text
  const k = text.trim()
  const value = dictionary[k]
  if (typeof value !== 'string') return text
  return k === text ? value : text.replace(k, () => value)
}
const loadMessages = import.meta.glob<string[]>('./locales/*.json', { import: 'default' })
async function readLanguage(locale: Locale): Promise<Messages> {
  const [{ default: keys }, values] = await Promise.all([
    import('./locales/en.json?keys'),
    loadMessages[`./locales/${locale}.json`](),
  ])
  if (keys.length !== values.length) throw new Error('Invalid language file')
  return Object.fromEntries(keys.map((key, i) => [key, values[i]]))
}
let revision = 0
async function applyLanguage(choice: LanguageChoice, persist = false) {
  const request = ++revision
  const locale = systemLocale()
  const next = choice === 'system' ? locale : choice
  const messages: Messages = next === active ? dictionary : next === 'zh-Hans' ? {} : await readLanguage(next)
  if (request !== revision) return
  if (persist) {
    const bridge = window.LaticeReading
    if (bridge?.setLanguage && !bridge.setLanguage(choice)) throw Error('language')
    try {
      localStorage.setItem(key, choice)
    } catch (e) {
      if (!bridge?.setLanguage) throw e
    }
  }
  device = locale
  dictionary = messages
  active = next
  preference = choice
  document.documentElement.lang = active
  document.documentElement.dataset.locale = active
  listeners.forEach((notify) => notify())
}
export const chooseLanguage = (value: LanguageChoice) => applyLanguage(value, true)
export function initializeLanguage() {
  const refresh = () => void applyLanguage(savedChoice()).catch(() => {})
  window.addEventListener('languagechange', refresh)
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) refresh()
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && systemLocale() !== device) refresh()
  })
  return applyLanguage(savedChoice()).catch(() => {
    document.documentElement.lang = active
  })
}

export const defaultVoice = {
  rate: 1,
  voice: '',
  continuous: true,
  follow: true,
  chinese: '',
  english: '',
}
export type Preference = typeof defaultVoice

export function voiceDefaults(saved: Partial<Preference>, native: boolean): Preference {
  const selection = (uri?: string) =>
    typeof uri === 'string' && (!native || uri.startsWith('local:')) ? uri : ''
  return {
    voice: selection(saved.voice),
    chinese: selection(saved.chinese),
    english: selection(saved.english),
    rate: Number.isFinite(saved.rate) && saved.rate! >= 0.5 && saved.rate! <= 2 ? saved.rate! : 1,
    continuous: saved.continuous !== false,
    follow: saved.follow !== false,
  }
}

export function spokenLanguage(text: string, fallback: string) {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja-JP'
  if (/\p{Script=Hangul}/u.test(text)) return 'ko-KR'
  if (/\p{Script=Han}/u.test(text)) return 'zh-CN'
  if (/\p{Script=Latin}/u.test(text)) return 'en-US'
  return fallback
}

export function chooseVoice(
  voices: SpeechSynthesisVoice[],
  prefs: Preference,
  text: string,
  fallback: string,
) {
  const lang = spokenLanguage(text, fallback)
  const family = lang.split(/[-_]/)[0].toLowerCase()
  const local = voices.filter((v) => v.localService)
  const preference = family === 'zh' ? prefs.chinese : family === 'en' ? prefs.english : ''
  const matches = local.filter((v) => v.lang.split(/[-_]/)[0].toLowerCase() === family)
  const voice = prefs.voice
    ? voices.find((v) => v.voiceURI === prefs.voice)
    : matches.find((v) => v.voiceURI === preference) ||
      matches.find((v) => v.default) ||
      matches.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
      matches[0] ||
      local.find((v) => v.default) ||
      local[0]
  return { voice, lang: voice?.lang || lang }
}

// A negative value counts chapters (or PDF pages), including the one
// currently playing. A positive value is a wall-clock interval in minutes.
export function sleepTarget(minutes: number, chapter: number, now: number) {
  return {
    until: minutes > 0 ? now + minutes * 60000 : 0,
    last: minutes < 0 ? chapter - minutes - 1 : Infinity,
  }
}

export function clockLabel(until: number, now: number) {
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60)
}

export type SavedListen = { chapter: number; index: number; offset: number; length: number }

export function usableListen(value: SavedListen | undefined, count: number) {
  return value &&
    [value.chapter, value.index, value.offset, value.length].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) &&
    value.chapter < count &&
    value.index < value.length &&
    value.offset < 140
    ? value
    : undefined
}

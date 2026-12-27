import { describe, expect, it } from 'vitest'
import { lines, safeOffset, firstVisible, visibleOffset, type Line } from '../src/spoken'
import {
  defaultVoice,
  chooseVoice,
  voiceDefaults,
  spokenLanguage,
  sleepTarget,
  clockLabel,
  usableListen,
} from '../src/voice-plan'
const speechVoice = (name: string, lang: string, localService = true): SpeechSynthesisVoice => ({
  voiceURI: (localService ? 'local:' : 'remote:') + name,
  name,
  lang,
  localService,
  default: !localService,
})

describe('朗读路线和睡眠边界', () => {
  it('按语种优先使用本机偏好，自动匹配不会选联网语音', () => {
    const voices = [
      speechVoice('one', 'zh-CN', false),
      speechVoice('two', 'zh-CN'),
      speechVoice('three', 'zh_CN'),
      speechVoice('en', 'en-GB'),
    ]
    const prefs = { ...defaultVoice, chinese: 'local:three', english: 'local:en' }
    expect(chooseVoice(voices, prefs, '淼。', 'en').voice?.name).toBe('three')
    expect(chooseVoice(voices, prefs, 'Winter.', 'zh').voice?.name).toBe('en')
    expect(chooseVoice(voices, { ...prefs, chinese: 'missing' }, '春。', 'zh').voice?.name).toBe('two')
    expect(chooseVoice([voices[0]], prefs, '春。', 'zh').voice).toBeUndefined()
    expect(spokenLanguage('𠮷', 'en')).toBe('zh-CN')
    expect(spokenLanguage('春の朝', 'zh')).toBe('ja-JP')
    expect(spokenLanguage('읽기', 'zh')).toBe('ko-KR')
  })
  it('迁移老语速与跟读偏好，本机朗读不沿用浏览器在线声音', () => {
    expect(voiceDefaults({ rate: 1.25, follow: false, voice: 'online' }, true)).toEqual({
      ...defaultVoice,
      rate: 1.25,
      follow: false,
    })
    expect(voiceDefaults({ rate: NaN, voice: 'local:甲' }, true)).toEqual({
      ...defaultVoice,
      voice: 'local:甲',
    })
  })
  it('当前章计入睡眠定时，按分钟时只计算一次绝对时间', () => {
    expect(sleepTarget(0, 5, 123)).toEqual({ until: 0, last: Infinity })
    expect(sleepTarget(-1, 5, 123).last).toBe(5)
    expect(sleepTarget(-3, 5, 123).last).toBe(7)
    const target = sleepTarget(30, 0, 123)
    expect(target.until).toBe(1800123)
    expect(clockLabel(target.until, 124)).toBe('30:00')
    expect(clockLabel(target.until, target.until - 59500)).toBe('01:00')
    expect(clockLabel(target.until, target.until + 1)).toBe('00:00')
  })
  it('保留 UTF-16 字位和本书有效的续听位置', () => {
    const position = { chapter: 1, index: 2, offset: 3, length: 4 }
    expect(usableListen(position, 2)).toEqual(position)
    expect(usableListen(position, 1)).toBeUndefined()
    expect(usableListen({ ...position, index: 4 }, 4)).toBeUndefined()
    expect(usableListen({ ...position, offset: -1 }, 4)).toBeUndefined()
    expect(safeOffset('林𠮷海', 2)).toBe(1)
    expect(safeOffset('林𠮷海', 3)).toBe(3)
  })
  it('横向分页从当前屏起读，保留跨屏句子，右翻左翻都不回上一屏', () => {
    for (const reverse of [true, false]) {
      const flow = {
        dataset: { reverse: String(reverse) },
        scrollLeft: reverse ? -330 : 330,
        getBoundingClientRect: () => ({ left: 0, right: 300 }),
      }
      const area = { scrollTop: 0, querySelector: () => flow } as unknown as HTMLElement
      const rangeAt = (start: number, end: number) => {
        const box = (i: number) =>
          i < 5 ? (reverse ? { left: 340, right: 354 } : { left: -64, right: -50 }) : { left: 40, right: 54 }
        return { getClientRects: () => [box(start), box(end - 1)] } as unknown as Range
      }
      const list = lines('甲乙。丙丁戊。己庚。', rangeAt)
      expect(firstVisible(list, area)).toBe(1)
      expect(visibleOffset(list[1], area)).toBe(2)
    }
  })
  it('竖排文字跟随分页流的纵向坐标', () => {
    const flow = {
      dataset: { vertical: 'vertical-rl' },
      scrollTop: 720,
      getBoundingClientRect: () => ({ top: 40 }),
    }
    const area = { scrollTop: 0, querySelector: () => flow } as unknown as HTMLElement
    const list: Line[] = [-620, -10, 94, 240].map((bottom) => ({
      text: '文。',
      range: () => ({ getClientRects: () => [{ bottom }] }) as unknown as Range,
    }))
    expect(firstVisible(list, area)).toBe(2)
  })
})

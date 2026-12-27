import { uiText } from './i18n'
import { player, systemVoice, utterance } from './native-voice'
import { revealPage } from './page-turn'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Mic,
  Gauge,
  Moon,
  Minus,
  Plus,
  History,
  ChevronDown,
} from 'lucide-react'
import { BookThumbnail } from './Study'
import type { Book } from './library'
import { Drawer } from './Panels'
import { readJson, type Content } from './library'
import { firstVisible, visibleOffset, safeOffset, fromArticle, lines, type Line } from './spoken'
import {
  defaultVoice,
  voiceDefaults,
  chooseVoice,
  sleepTarget,
  clockLabel,
  usableListen,
  type Preference,
  type SavedListen,
} from './voice-plan'
import './voice.css'

type Reader = {
  book: Book
  chapter: number
  content: Content
  go: (page: number) => void
  area: RefObject<HTMLElement | null>
  inner: RefObject<HTMLElement | null>
  notify: (text: string) => void
}
const key = 'moyu-voice'
const highlight = 'moyu-speaking'
type Session = {
  chapter: number
  list: Line[]
  index: number
  offset: number
  selection: boolean
  preview: boolean
  utterance?: SpeechSynthesisUtterance
  paused: boolean
  until: number
  last: number
  direction: 1 | -1
  empty: number
  resume?: SavedListen
  media?: string
  next?: { page: number; text: Promise<string | undefined> }
}

export function useVoice({ book, chapter, content, go, area, inner, notify }: Reader) {
  const engine = systemVoice
    ? player
    : typeof SpeechSynthesisUtterance === 'function'
      ? window.speechSynthesis
      : undefined
  const [prefs, setPrefs] = useState(() => voiceDefaults(readJson(key, defaultVoice), systemVoice))
  const settings = useRef(prefs)
  const [minutes, setMinutes] = useState(0)
  const timer = useRef<number>(undefined)
  const [paused, setPaused] = useState(false)
  const [current, setCurrent] = useState<Line>()
  const active = useRef<Session>(undefined)
  const count = content.pdf?.count ?? content.doc!.chapters.length
  const latestGo = useRef(go)
  latestGo.current = go
  const progressKey = 'latice-listen/' + book.id
  const titleOf = (index: number) => content.doc?.chapters[index]?.title || '第 ' + (index + 1) + ' 页'
  const saved = () => usableListen(readJson<SavedListen | undefined>(progressKey, undefined), count)
  function save(s: Session) {
    if (s.selection || !s.list[s.index]) return
    const position: SavedListen = {
      chapter: s.chapter,
      index: s.index,
      offset: s.offset,
      length: s.list.length,
    }
    // Keep only the numerical position. Neither book text nor the selected
    // passage should be copied into preferences.
    try {
      localStorage.setItem(progressKey, JSON.stringify(position))
    } catch {
      /* playback can continue */
    }
  }
  function updateMedia(s: Session) {
    const state = s.paused ? 'paused' : 'playing',
      rate = settings.current.rate
    const token = [state, s.chapter, rate, s.until].join('/')
    if (s.media === token) return
    s.media = token
    if (systemVoice)
      window.LaticeVoice?.media?.(
        state,
        s.preview ? 'latice' : book.title.slice(0, 510),
        s.preview ? '试听声音' : titleOf(s.chapter).slice(0, 510),
        rate,
        s.until,
      )
  }
  function cancel(s: Session) {
    if (s.utterance) {
      s.utterance = undefined
      engine!.cancel()
    }
    CSS.highlights?.delete(highlight)
  }
  function clear(remember = true) {
    const s = active.current
    active.current = undefined
    clearTimeout(timer.current)
    if (!s) return
    if (remember) save(s)
    cancel(s)
    if (systemVoice) window.LaticeVoice?.media?.('stopped', '', '', 1, 0)
  }
  function stop(message?: string, finished = false) {
    const s = active.current
    if (s && !s.selection && finished) {
      try {
        localStorage.removeItem(progressKey)
      } catch {
        /* see save */
      }
    }
    clear(!finished)
    setCurrent(undefined)
    setPaused(false)
    if (!s?.preview) setMinutes(0)
    if (message) notify(uiText(message))
  }
  function sleep(value: number) {
    const min = Math.max(-3, Math.min(180, Math.round(value) || 0))
    setMinutes(min)
    clearTimeout(timer.current)
    const s = active.current
    if (!s) return
    Object.assign(s, sleepTarget(min, s.chapter, Date.now()))
    if (min > 0)
      timer.current = window.setTimeout(() => {
        if (active.current === s) stop('定时已到，朗读结束')
      }, min * 60000)
    if (s.media) updateMedia(s)
  }
  function showLine(s: Session) {
    const line = s.list[s.index]
    setCurrent(line)
    setPaused(s.paused)
    const range = line.range?.(s.offset)
    if (!range || !area.current) return
    if ('highlights' in CSS && typeof Highlight !== 'undefined')
      CSS.highlights.set(highlight, new Highlight(range))
    if (!settings.current.follow) return
    const viewport = area.current.getBoundingClientRect()
    const target = range.getClientRects()[0] ?? range.getBoundingClientRect()
    // Stay on the same column without dispatching scroll and writing reading
    // progress for every sentence that is already visible.
    if (
      inner.current?.dataset.pages === 'true' &&
      target.top >= viewport.top - 1 &&
      target.bottom <= viewport.bottom + 1 &&
      target.left >= viewport.left - 1 &&
      target.right <= viewport.right + 1
    )
      return
    if (
      !revealPage(area.current, target) &&
      (target.top < viewport.top || target.bottom > viewport.bottom - 20)
    ) {
      area.current.scrollTop +=
        target.top -
        viewport.top -
        Math.min(0.18 * viewport.height, Math.max(0, viewport.height - target.height - 24))
    }
  }
  async function pdfText(page: number) {
    const pdf = content.pdf!
    return pdf.readingText?.(page) ?? pdf.text(page)
  }
  function prefetch(s: Session) {
    if (
      !content.pdf ||
      s.selection ||
      s.index + 3 < s.list.length ||
      (!Number.isFinite(s.last) && !settings.current.continuous) ||
      s.chapter >= s.last ||
      s.chapter + 1 >= count ||
      s.next?.page === s.chapter + 1
    )
      return
    const page = s.chapter + 1
    s.next = { page, text: pdfText(page).catch(() => undefined) }
  }
  function move(s: Session, target: number) {
    if (active.current !== s || s.selection || target < 0 || target >= count) return
    s.direction = target < s.chapter ? -1 : 1
    s.chapter = target
    s.list = []
    s.offset = s.index = 0
    CSS.highlights?.delete(highlight)
    setCurrent({ text: titleOf(target) })
    latestGo.current(target)
  }
  function advance(s: Session) {
    if (!s.selection && s.chapter + 1 < count) {
      if (s.chapter >= s.last || (!Number.isFinite(s.last) && !settings.current.continuous)) {
        // End-of-chapter sleeps resume at the start of the next chapter.
        try {
          localStorage.setItem(
            progressKey,
            JSON.stringify({ chapter: s.chapter + 1, index: 0, offset: 0, length: 1 }),
          )
        } catch {
          /* see save */
        }
        stop(s.chapter >= s.last ? '定时已到，朗读结束' : content.pdf ? '本页朗读完毕' : '本章朗读完毕')
      } else move(s, s.chapter + 1)
    } else stop(s.preview ? undefined : '朗读完毕', true)
  }
  function speak(s: Session) {
    if (s !== active.current) return
    if (s.until && Date.now() >= s.until) return stop('定时已到，朗读结束')
    const line = s.list[s.index]
    if (!line) return advance(s)
    showLine(s)
    updateMedia(s)
    if (s.paused) return
    const config = settings.current
    const speech = utterance(line.text.slice(s.offset))
    const voices = engine!.getVoices()
    const { voice, lang } = chooseVoice(voices, config, line.text, navigator.language)
    if (config.voice && !voice && (!systemVoice || voices.length))
      return stop('所选声音不可用，请重新选择声音')
    if (voice) speech.voice = voice
    speech.lang = lang
    speech.rate = config.rate
    s.utterance = speech
    const offset = s.offset
    speech.onboundary = (event) => {
      if (s.utterance === speech && event.charIndex < speech.text.length)
        s.offset = safeOffset(line.text, offset + event.charIndex)
    }
    speech.onend = () => {
      if (s.utterance !== speech || s !== active.current) return
      s.utterance = undefined
      s.index++
      s.offset = 0
      speak(s)
    }
    speech.onerror = (event) => {
      if (s.utterance === speech)
        stop(
          event.error === 'not-allowed'
            ? '浏览器未允许播放，请再次点按朗读'
            : '无法朗读，请检查系统语音包或更换声音',
        )
    }
    try {
      engine!.speak(speech)
      // Never prequeue across a voice, language or chapter boundary. Native
      // TTS can start the next sentence immediately, even while JS is painting.
      const next = s.list[s.index + 1]
      if (
        next &&
        engine &&
        'prefetch' in engine &&
        typeof engine.prefetch === 'function' &&
        (!s.until || s.until - Date.now() > 3000)
      ) {
        const choice = chooseVoice(voices, config, next.text, navigator.language)
        if (choice.lang === lang && choice.voice?.voiceURI === voice?.voiceURI) engine.prefetch(next.text)
      }
      if (s.index % 6 === 0) save(s)
      prefetch(s)
    } catch {
      stop('无法启动朗读，请检查系统语音设置')
    }
  }
  async function load(s: Session, selection: string, fromStart = false) {
    const page = s.chapter
    let list: Line[]
    try {
      if (selection) list = lines(selection)
      else if (content.pdf) {
        const text = (s.next?.page === page ? await s.next.text : undefined) ?? (await pdfText(page))
        if (s !== active.current || s.chapter !== page) return
        list = lines(text)
      } else {
        const article = inner.current?.querySelector('article')
        list = article ? fromArticle(article) : lines(inner.current?.innerText ?? '')
      }
    } catch {
      if (s === active.current) stop('无法读取本页文字')
      return
    }
    if (!list.length) {
      const target = page + s.direction
      if (fromStart && !selection && target >= 0 && target < count && target <= s.last && ++s.empty <= 8)
        return move(s, target)
      return stop('本页没有可朗读的文字，请换一页')
    }
    s.empty = 0
    s.list = list
    const resume = s.resume
    s.resume = undefined
    if (resume && resume.length === list.length && list[resume.index]) {
      s.index = resume.index
      s.offset = safeOffset(list[s.index].text, resume.offset)
    } else if (s.direction === -1) s.index = list.length - 1
    else if (!selection && !content.pdf && !fromStart && area.current) {
      s.index = firstVisible(list, area.current)
      s.offset = visibleOffset(list[s.index], area.current)
    }
    speak(s)
  }
  function start(selection: string, resume?: SavedListen, preview = false) {
    clear()
    const page = resume?.chapter ?? chapter
    const s: Session = {
      chapter: page,
      list: [],
      index: 0,
      selection: !!selection,
      preview,
      offset: 0,
      paused: false,
      until: 0,
      last: Infinity,
      direction: 1,
      empty: 0,
      resume,
    }
    active.current = s
    setCurrent({ text: '正在准备朗读…' })
    setPaused(false)
    if (!preview) sleep(selection && minutes < 0 ? 0 : minutes)
    if (page === chapter) void load(s, selection, !!resume)
    else latestGo.current(page)
  }
  function toggle() {
    const s = active.current
    if (!s) return
    s.paused = !s.paused
    if (s.paused) {
      save(s)
      cancel(s)
      setPaused(true)
      updateMedia(s)
    } else if (s.list.length) speak(s)
    else setPaused(false)
  }
  function seek(index: number) {
    const s = active.current
    if (!s || !s.list[index]) return
    cancel(s)
    s.index = index
    s.offset = 0
    speak(s)
  }
  function canSkip(delta: number) {
    const s = active.current
    if (!s?.list.length) return false
    const page = s.chapter + delta
    return !!s.list[s.index + delta] || (!s.selection && page >= 0 && page < count && page <= s.last)
  }
  function skip(delta: number) {
    const s = active.current
    if (!s || !canSkip(delta)) return
    if (s.list[s.index + delta]) return seek(s.index + delta)
    cancel(s)
    move(s, s.chapter + delta)
  }
  function change(patch: Partial<Preference>) {
    const next = { ...settings.current, ...patch }
    settings.current = next
    setPrefs(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      notify(uiText('本次设置已生效，未能保存到设备'))
    }
    const s = active.current
    if (s?.utterance && ('rate' in patch || 'voice' in patch || 'chinese' in patch || 'english' in patch)) {
      cancel(s)
      speak(s)
    } else if (s?.list.length && patch.follow) showLine(s)
  }
  useLayoutEffect(() => {
    const s = active.current
    if (!s) return
    if (s.chapter !== chapter) stop()
    else void load(s, '', true)
  }, [chapter])
  useLayoutEffect(() => {
    const leave = () => stop()
    const background = () => {
      const s = active.current
      if (!s) return
      if (document.hidden) save(s)
      else if (s.until && Date.now() >= s.until) stop('定时已到，朗读结束')
    }
    const control = (key: string) => {
      const s = active.current
      if (!s) return
      switch (key) {
        case 'play':
          if (s.paused) toggle()
          break
        case 'pause':
          if (!s.paused) toggle()
          break
        case 'stop':
          stop()
          break
        case 'sleep':
          stop('定时已到，朗读结束')
          break
        case 'next':
          skip(1)
          break
        case 'previous':
          skip(-1)
          break
      }
    }
    if (systemVoice) window.laticeSpeechControl = control
    addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', background)
    return () => {
      if (window.laticeSpeechControl === control) delete window.laticeSpeechControl
      removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', background)
      clear()
    }
  }, [content])
  return {
    current,
    paused,
    start,
    toggle,
    skip,
    canSkip,
    seek,
    session: active.current,
    stop,
    engine,
    prefs,
    change,
    minutes,
    sleep,
    saved,
    titleOf,
  }
}

function SleepLabel({ until }: { until: number }) {
  const [now, set] = useState(Date.now)
  useEffect(() => {
    const tick = () => set(Date.now())
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [])
  return <span className="voice-clock"> {uiText('· 剩余')} {clockLabel(until, now)}</span>
}

function SentenceSlider({ session, seek }: { session: Session; seek: (index: number) => void }) {
  const [pending, stage] = useState<number>()
  const index = pending ?? session.index
  const count = session.list.length
  const commit = (n: number) => {
    stage(undefined)
    if (n !== session.index) seek(n)
  }
  return (
    <div className="voice-position">
      <input
        aria-label={uiText('朗读进度')}
        type="range"
        min={0}
        max={Math.max(count - 1, 1)}
        disabled={count < 2}
        style={
          { '--voice-fill': (count > 1 ? (index / (count - 1)) * 100 : 100) + '%' } as React.CSSProperties
        }
        value={index}
        aria-valuetext={uiText('第 ') + (index + 1) + uiText(' 句，共 ') + count + uiText(' 句')}
        onChange={(e) => stage(e.currentTarget.valueAsNumber)}
        onPointerCancel={() => stage(undefined)}
        onPointerUp={(e) => commit(e.currentTarget.valueAsNumber)}
        onKeyUp={(e) => commit(e.currentTarget.valueAsNumber)}
        onBlur={() => {
          if (pending !== undefined) commit(pending)
        }}
      />
      <span>
        {index + 1} / {count}
      </span>
    </div>
  )
}

function SleepPicker({
  voice,
  unit,
  selected,
}: {
  voice: ReturnType<typeof useVoice>
  unit: string
  selected: boolean
}) {
  const minutes = voice.minutes
  const [custom, show] = useState(false)
  const [input, edit] = useState('')
  const presets = [5, 10, 15, 20, 30, 45, 60, 90]
  const value = Number(input)
  const valid = Number.isInteger(value) && value > 0 && value <= 180
  function submit() {
    if (!valid) return
    voice.sleep(value)
    show(false)
  }
  return (
    <>
      <label className="row">
        <Moon aria-hidden="true" />
        {uiText('定时关闭')}
        <select
          aria-label={uiText('定时关闭')}
          value={custom ? 'custom' : minutes}
          onChange={(e) => {
            const next = e.target.value
            show(next === 'custom')
            if (next !== 'custom') voice.sleep(Number(next))
          }}
        >
          <option value={0}>{uiText('不定时')}</option>
          {!selected && <option value={-1}>{uiText('读完本')}{unit}</option>}
          {!selected && <option value={-2}>{uiText('读完两')}{unit}{uiText('（含当前）')}</option>}
          {!selected && <option value={-3}>{uiText('读完三')}{unit}{uiText('（含当前）')}</option>}
          {presets.map((n) => (
            <option value={n} key={n}>
              {n} {uiText('分钟')}
            </option>
          ))}
          {minutes > 0 && !presets.includes(minutes) && <option value={minutes}>{minutes} {uiText('分钟')}</option>}
          <option value="custom">{uiText('自定义时长…')}</option>
        </select>
      </label>
      {custom && (
        <div className="voice-custom">
          <input
            aria-label={uiText('自定义分钟数')}
            autoFocus
            type="number"
            min={1}
            max={180}
            placeholder="1 – 180"
            inputMode="numeric"
            value={input}
            onChange={(e) => edit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
          />
          {uiText('分钟')}
          <button type="button" onClick={() => show(false)}>
            {uiText('取消')}
          </button>
          <button type="button" onClick={submit} disabled={!valid}>
            {uiText('设定')}
          </button>
        </div>
      )}
      {minutes < 0 && !selected && (
        <small>
          {uiText('定时优先，')}
          {minutes === -1
            ? uiText('读到本') + unit + uiText('末尾自动停止。')
            : uiText('从当前') + unit + uiText('算起，读完 ') + -minutes + ' ' + unit + uiText('后停止。')}
        </small>
      )}
    </>
  )
}

export function VoiceStrip({
  voice,
  visible,
  open,
}: {
  voice: ReturnType<typeof useVoice>
  visible: boolean
  open: () => void
}) {
  const { current, session, paused, prefs } = voice
  return (
    <div className="voice-strip" role="group" aria-label={uiText('朗读控制')}>
      <button type="button" aria-label={uiText('朗读设置')} className="voice-strip-title" onClick={open}>
        <span className="cut">{current?.text}</span>
        <small>
          {paused ? uiText('已暂停') : prefs.rate + '×'}
          {visible && !!session?.until && <SleepLabel until={session.until} />}
        </small>
      </button>
      <button type="button" aria-label={uiText('上一句')} disabled={!voice.canSkip(-1)} onClick={() => voice.skip(-1)}>
        <SkipBack />
      </button>
      <button type="button" aria-label={paused ? uiText('继续朗读') : uiText('暂停朗读')} onClick={voice.toggle}>
        {paused ? <Play /> : <Pause />}
      </button>
      <button type="button" aria-label={uiText('下一句')} disabled={!voice.canSkip(1)} onClick={() => voice.skip(1)}>
        <SkipForward />
      </button>
    </div>
  )
}

export function VoicePanel({
  book,
  voice,
  selection,
  paged,
  title,
  close,
}: {
  book: Book
  voice: ReturnType<typeof useVoice>
  selection: string
  paged: boolean
  title: string
  close: () => void
}) {
  const { engine, prefs, current, paused, change, session } = voice
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  useEffect(() => {
    if (!engine) return
    if (systemVoice) window.LaticeVoice?.prepare()
    const update = () => setVoices(engine.getVoices())
    update()
    engine.addEventListener('voiceschanged', update)
    return () => engine.removeEventListener('voiceschanged', update)
  }, [engine])
  const local = voices.filter((v) => v.localService)
  const online = voices.filter((v) => !v.localService)
  const selected = session ? session.selection : !!selection
  const preview = useRef(false)
  preview.current = !!session?.preview
  useEffect(
    () => () => {
      if (preview.current) voice.stop()
    },
    [],
  )
  function audition() {
    const language = local.find((v) => v.voiceURI === prefs.voice)?.lang || ''
    const sample = /^en/i.test(language)
      ? 'A quiet morning. Time to read.'
      : /^ja/i.test(language)
        ? '今日はいい天気ですね。'
        : /^ko/i.test(language)
          ? '조용한 아침입니다.'
          : '午后的风，轻轻翻过一页。' +
            (!prefs.voice && local.some((v) => /^en/i.test(v.lang)) ? 'A quiet afternoon.' : '')
    voice.start(sample, undefined, true)
  }
  const previous = !session && !selected ? voice.saved() : undefined
  const languages = [
    ['chinese', '中文', /^zh[-_]?/i],
    ['english', '英文', /^en[-_]?/i],
  ] as const
  const rates = [...new Set([0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, prefs.rate])].sort((a, b) => a - b)
  function rate(delta: number) {
    change({ rate: Math.min(2, Math.max(0.5, Math.round((prefs.rate + delta) * 100) / 100)) })
  }
  const label = session?.preview
    ? '试听声音'
    : paused
      ? '已暂停'
      : current
        ? '正在朗读'
        : selected
          ? '所选文字'
          : paged
            ? '从本页开头'
            : '从当前位置'
  const unit = paged ? '页' : '章'
  return (
    <Drawer title={uiText('朗读')} kind="voice" short close={close} done>
      {!engine ? (
        <p className="voice-empty">
          {uiText('当前浏览器没有提供语音合成。请使用支持系统朗读的浏览器，或安装系统语音包后重试。')}
        </p>
      ) : (
        <div className="voice-panel">
          <div className="voice-caption">
            <BookThumbnail book={book} />
            <div>
              <small>
                {uiText(label)}
                {!!session?.until && <SleepLabel until={session.until} />}
              </small>
              <p>{current?.text || selection || title}</p>
              {session && session.list.length > 0 && (
                <SentenceSlider key={session.chapter} session={session} seek={voice.seek} />
              )}
            </div>
          </div>
          {session ? (
            <div className="voice-transport">
              <button aria-label={uiText('上一句')} disabled={!voice.canSkip(-1)} onClick={() => voice.skip(-1)}>
                <SkipBack />
              </button>
              <button
                className="voice-play"
                aria-label={paused ? uiText('继续朗读') : uiText('暂停朗读')}
                disabled={!session.list.length}
                onClick={voice.toggle}
              >
                {paused ? <Play /> : <Pause />}
              </button>
              <button aria-label={uiText('下一句')} disabled={!voice.canSkip(1)} onClick={() => voice.skip(1)}>
                <SkipForward />
              </button>
              <button aria-label={uiText('停止朗读')} onClick={() => voice.stop()}>
                <Square />
              </button>
            </div>
          ) : (
            <button
              className="voice-play"
              aria-label={selection ? uiText('播放选文') : uiText('开始朗读')}
              onClick={() => {
                voice.start(selection)
                close()
              }}
            >
              <Play />
              {selection ? uiText('播放选文') : uiText('开始朗读')}
            </button>
          )}
          {previous && (
            <button
              className="voice-resume"
              type="button"
              onClick={() => {
                voice.start('', previous)
                close()
              }}
            >
              <History size={18} />
              <span>{uiText('续听 ·')} {voice.titleOf(previous.chapter)}</span>
              <small>{uiText('第')} {previous.index + 1} {uiText('句')}</small>
            </button>
          )}
          <div className="voice-options">
            <label className="row">
              <Mic aria-hidden="true" />
              {uiText('声音')}
              <select
                value={prefs.voice}
                aria-label={uiText('朗读声音')}
                onChange={(e) => change({ voice: e.target.value })}
              >
                <option value="">
                  {systemVoice || local.length ? uiText('自动匹配本机声音') : uiText('系统默认（可能联网）')}
                </option>
                {prefs.voice && !voices.some((v) => v.voiceURI === prefs.voice) && (
                  <option value={prefs.voice}>{uiText('此声音不可用')}</option>
                )}
                {[local, online].map(
                  (group, i) =>
                    group.length > 0 && (
                      <optgroup key={i} label={i ? uiText('在线声音') : uiText('本机声音')}>
                        {group.map((v) => (
                          <option key={v.voiceURI} value={v.voiceURI}>
                            {v.name} · {v.lang}
                          </option>
                        ))}
                      </optgroup>
                    ),
                )}
              </select>
            </label>
            {systemVoice && (
              <div className="voice-local">
                <small>
                  {local.length ? uiText('使用本机离线语音') : uiText('若无可用声音，请在系统设置中安装离线语音包。')}
                </small>
                {!session && local.length > 0 && (
                  <button type="button" aria-label={uiText('试听声音')} onClick={audition}>
                    <Play size={13} />
                    {uiText('试听')}
                  </button>
                )}
              </div>
            )}
            {!prefs.voice &&
              languages.some(([, , re]) => local.filter((v) => re.test(v.lang)).length > 1) && (
                <details className="voice-dual">
                  <summary>
                    {uiText('中英文分别选声')}
                    <ChevronDown size={16} />
                  </summary>
                  {languages.map(([field, label, re]) => {
                    const choices = local.filter((v) => re.test(v.lang))
                    if (!choices.length) return null
                    return (
                      <label className="row" key={field}>
                        {uiText(label)}
                        <select
                          value={prefs[field]}
                          aria-label={uiText(label) + uiText('声音')}
                          onChange={(e) => change({ [field]: e.target.value })}
                        >
                          <option value="">{uiText('自动选择')}</option>
                          {choices.map((v) => (
                            <option key={v.voiceURI} value={v.voiceURI}>
                              {v.name} · {v.lang}
                            </option>
                          ))}
                        </select>
                      </label>
                    )
                  })}
                </details>
              )}
            {!systemVoice &&
              !(prefs.voice ? local.some((v) => v.voiceURI === prefs.voice) : local.length > 0) && (
                <small>{uiText('此声音可能会将朗读文字发送给系统语音服务。')}</small>
              )}
            <div className="row voice-rate">
              <Gauge aria-hidden="true" />
              {uiText('语速')}
              <div>
                <button
                  type="button"
                  disabled={prefs.rate <= 0.5}
                  aria-label={uiText('减慢语速')}
                  onClick={() => rate(-0.05)}
                >
                  <Minus />
                </button>
                <select
                  value={prefs.rate}
                  aria-label={uiText('朗读语速')}
                  onChange={(e) => change({ rate: Number(e.target.value) })}
                >
                  {rates.map((n) => (
                    <option key={n} value={n}>
                      {n}×
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={prefs.rate >= 2}
                  aria-label={uiText('加快语速')}
                  onClick={() => rate(0.05)}
                >
                  <Plus />
                </button>
              </div>
            </div>
            {!session?.preview && <SleepPicker voice={voice} unit={unit} selected={selected} />}
          </div>
          {!selected && (
            <div className="voice-options">
              {voice.minutes >= 0 && (
                <>
                  <label className="row">
                    {uiText('自动读下一')}{unit}
                    <input
                      type="checkbox"
                      checked={prefs.continuous}
                      onChange={(e) => change({ continuous: e.target.checked })}
                    />
                  </label>
                </>
              )}
              {!paged && (
                <label className="row">
                  {uiText('跟随朗读滚动')}
                  <input
                    type="checkbox"
                    checked={prefs.follow}
                    onChange={(e) => change({ follow: e.target.checked })}
                  />
                </label>
              )}
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}

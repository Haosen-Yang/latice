import { uiText } from '../i18n'
import { android } from '../android'
import { ConnectionCheck } from './ConnectionCheck'
import { QuickNote } from '../notes/QuickNote'
import './enhancements.css'
import { BookThumbnail } from '../Study'
import { AnswerSettings, draftRates, ModelList, parseRates, type Connected } from './AnswerSettings'
import { Insight, useMemories } from './Memories'
import './companion-plus.css'
import './companion70.css'
import { appendMark, saveBook } from '../library'
import { removeUnmodified, undoLayout, type Undo } from './operations'
import { Check as Accept, ArrowUpLeft, KeyRound, Search } from 'lucide-react'
import { command } from '../keyboard'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  LoaderCircle,
  SquarePen,
  ChevronRight,
  Languages,
  Users,
  PanelsTopLeft,
  BookMarked,
  Settings2,
  Square,
  BookOpen,
  PencilLine,
  MessagesSquare,
  Layers,
  SlidersHorizontal,
  History,
  TextQuote,
} from 'lucide-react'
import { Drawer, type Prefs } from '../Panels'
import { notebook, errorMessage, loadContent, readJson, type Book, type Mark } from '../library'
import { ask, initial, endpoint, presets, type Turn, type Action, type Config } from './agent'
import { answerWithLinks, engines, modelSearchEngine, sharesModelKey, type Engine } from './web'
import type { Reading, Scope, Source } from './sources'
import { Result } from './Results'
import { Conversations, Templates } from './Collections'
import { wantsSearch } from './traces'
import { choose, clearSession, current, record, type Chat } from './history'
import './ai.css'

type Props = {
  initialSetup?: boolean
  back?: () => void
  close: () => void
  books: Book[]
  reading?: Reading
  jump: (source: Source) => void
  save: (book: Book, mark: Mark) => Promise<void>
  update?: (book: Book) => void
  prefs?: Prefs
  own?: boolean
  change?: (p: Prefs) => void
}
export let active: Connected | undefined
// The key always travels with its exact endpoint and never goes to storage.
let connected: Connected[] = []
const sameModel = (a: Config, b: Config) => a.url === b.url && a.model === b.model
const lastScopes = new Map<string, Scope>()
let checked: string[] = []
function forget() {
  active = undefined
  connected = []
  clearSession()
  lastScopes.clear()
  checked = []
}
const scopes: Record<Scope, string> = {
  selection: '所选文字',
  chapter: '本章 / 本页',
  through: '截至本章',
  book: '全书',
  library: '指定书籍',
  none: '只发问题',
}
const suggestions = [
  ['概括要点', '用三条要点概括，分别给出原文依据。', BookOpen],
  ['解释这段话', '用通俗的话解释这段文字，结合上下文举例。', MessagesSquare],
  ['人物关系图', '按我的阅读范围绘制人物关系图，注明人物之间的关系和依据，未交代的部分保留空白。', Users],
  ['翻译成中文', '翻译成自然流畅的中文，专有名词保留原文。', Languages],
  ['生成复习卡', '根据关键内容制作三张可自测的复习卡，每张附出处。', Layers],
  ['整理成笔记', '提炼核心观点、证据和一个值得追问的问题，起草一条笔记。', PencilLine],
  ['调阅读排版', '把字号调大两号，行距调到 2，背景换成暖纸。', SlidersHorizontal],
  ['对照阅读', '比较所选文档的观点、共同点和分歧，逐本给出原文证据。', PanelsTopLeft],
  ['回顾笔记', '查阅我的笔记，结合原文整理成一条复习笔记。', BookMarked],
  ['安排阅读计划', '我想每天安排 20 分钟阅读，请帮我制定一份可坚持的一周计划。', BookOpen],
  ['设计读书笔记', '请给我一份简短的读书笔记模板，包含观点、依据、疑问和行动。', PencilLine],
  ['准备读书会', '列出适用于读书会的五个开放问题，让参与者从具体段落展开讨论。', MessagesSquare],
  ['章节自测', '根据原文出五道自测题，附解析和出处。先让我自己作答。', Layers],
  ['知识提纲', '整理一份知识提纲，逐项列出概念、论据和出处，区分原文与推论。', BookMarked],
  ['对照提纲', '制作一份对照提纲，比较这几本书的共识与分歧，逐本标出依据。', PanelsTopLeft],
  ['思维导图', '整理成一张思维导图，分清主题、分支和例证，逐项标明出处。', PanelsTopLeft],
  [
    '笔记关联',
    '先查我在这些书里的笔记，再沿笔记之间的引用和反向引用整理思维导图。区分实际链接与推测的关联。',
    BookMarked,
  ],
  [
    '前情回顾',
    '请用简短的时间线回顾前情，列出最近的转折和仍未解答的问题，指出我读到了哪里。逐条标明原文出处。',
    History,
  ],
  ['联网考证', '请核查原文中的说法。分别列出书中原意、网络资料与仍待确认的部分，注明书中与网页出处。', Globe],
  [
    '回查伏笔',
    '在已提供的原文中回查前文线索，按时间列出呼应的细节。区分明确照应和猜测，不透露后续。',
    History,
  ],
  ['人物动机', '结合前文，解释当前人物的选择。把言行、动机推测和另一种可能的解释分开，逐条引用。', Users],
  [
    '辨析典故',
    '对照书中上下文，先释字词，再说明可能的典故。未能确认的出处请明确标明，给出可查证的关键词。',
    BookMarked,
  ],
  [
    '人物轨迹',
    '请按原文顺序整理主要人物的档案和时间线，给出每次关键选择的原句与出处。把明确交代、推测和未解疑问分开。',
    Users,
  ],
  [
    '整理对照表',
    '请将最重要的对比整理成一张可编辑的表格。每行只说一条有出处的内容，使用简短列名。',
    PanelsTopLeft,
  ],
  [
    '整理我的笔记',
    '查阅我的笔记与摘录，沿已有引用和反向引用梳理思路，提炼共识与分歧。请整理成一篇新的关联笔记，保留原笔记。',
    BookMarked,
  ],
] as const
export function Assistant({ close, ...context }: Props) {
  return <AssistantPane context={context} close={close} />
}
// Notes can configure the same in-memory key without closing the current draft
// or making any book, clip, or note available to the assistant.
export function AssistantSetup({ close }: { close: () => void }) {
  return <AssistantPane close={close} />
}
function AssistantPane({ close, context }: { close: () => void; context?: Omit<Props, 'close'> }) {
  const { books = [], reading, prefs, change, own } = context ?? {}
  const currentPrefs = useRef(prefs)
  currentPrefs.current = prefs
  const [config, configure] = useState<Config>(
    () => active?.config || { ...initial, ...readJson('moyu-api', {}) },
  )
  const [rates, setRates] = useState(() => draftRates(config))
  const [preference, setPreference] = useState(() => localStorage.getItem('latice-reading-preferences') || '')
  const [key, setKey] = useState(active?.key || '')
  const [engine, setEngine] = useState<Engine>(() => {
    if (active) return active.engine
    const saved = localStorage.getItem('latice-search-engine')
    if (saved === 'tavily' || saved === 'deepseek' || saved === 'zhipu') return saved
    return modelSearchEngine(config.url) || 'zhipu'
  })
  const [searchKey, setSearchKey] = useState(active?.searchKey || '')
  const [web, setWeb] = useState(false)
  const [keywords, setKeywords] = useState('')
  const [articles, readArticles] = useState(false)
  const shared = sharesModelKey(engine, config.url)
  const preset = presets.find((p) => p.url === config.url)?.url ?? ''
  const [edit, setEdit] = useState(!active || !context || !!context.initialSetup)
  const [collection, browse] = useState<'对话记录' | '我的提示词'>()
  const [visible, show] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [ids, pick] = useState(() => checked.filter((id) => books.some((b) => b.id === id)))
  const [picker, expand] = useState(!reading && (!android || !ids.length))
  const [query, search] = useState('')
  const term = query.trim().toLowerCase()
  const filtered = term
    ? books.filter((b) => (b.title + ' ' + (b.author || '')).toLowerCase().includes(term))
    : books
  const id = reading?.book.id || 'shelf'
  const [scope, select] = useState<Scope>(() =>
    reading?.selection
      ? 'selection'
      : reading
        ? android
          ? config.simple
            ? 'through'
            : lastScopes.get(id) || 'through'
          : config.simple
            ? 'chapter'
            : lastScopes.get(id) || 'chapter'
        : config.simple || (android && !books.length)
          ? 'none'
          : 'library',
  )
  const [notes, enable] = useState(false)
  const [question, write] = useState('')
  const [showAll, moreExamples] = useState(false)
  const [followId, followChat] = useState<string>()
  const [answerDraft, composeAnswer] = useState<{ title: string; note: string; key: string }>()
  const [savedAnswer, markSaved] = useState(() => new Set<string>())
  const [answerStatus, status] = useState('')
  const [error, report] = useState('')
  const [offerWeb, showOffer] = useState(false)
  const [pending, track] = useState<{ steps: string[]; calls: number; question: string }>()
  const ctrl = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const partial = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const options: Scope[] = reading
    ? [
        ...(reading.selection ? ['selection' as const] : []),
        'chapter',
        'through',
        'book',
        ...(android && books.length > 1 ? ['library' as const] : []),
        'none',
      ]
    : ['library', 'none']
  const protectedRange = android && scope === 'through'
  const canReadNotes = !protectedRange && !config.simple && !web && scope !== 'none' && scope !== 'selection'
  const withNotes = canReadNotes && notes
  const chosen = ids.map((id) => books.find((b) => b.id === id)).filter((b): b is Book => !!b)
  const memories = useMemories(
    android && !web && (scope === 'book' || (scope === 'library' && chosen.length > 0)),
    scope === 'library' ? chosen : reading ? [reading.book] : [],
    scope === 'library',
    preference,
    status,
    report,
    question,
    context?.jump,
  )
  const activeThreads = memories.active
  const api = active?.config || initial
  const memory = JSON.stringify([
    id,
    scope,
    scope === 'library' ? chosen.map((b) => b.id) : null,
    scope !== 'book' && scope !== 'none' ? reading?.at.chapter : null,
    scope === 'selection' ? [reading?.offset, reading?.selection?.slice(0, 12000)] : null,
    ...(protectedRange ? ['viewport', reading?.readEnd] : []),
    withNotes,
    api.simple,
    endpoint(api.url),
    api.model,
    ...(activeThreads.length ? ['questions', activeThreads] : []),
    ...(memories.included ? ['preferences', memories.included] : []),
  ])
  const [, refresh] = useState(0)
  const chat = current(memory)
  const turns = chat?.turns || []
  const follow = android && scope === 'none' && !!chat && chat.id === followId
  function redraw() {
    refresh((x) => x + 1)
  }
  function start(previous?: Chat) {
    showOffer(false)
    choose(memory, previous)
    setWeb(false)
    setKeywords('')
    followChat(undefined)
    write('')
    report('')
    browse(undefined)
    redraw()
  }
  function store(items: Turn[]) {
    const section =
      reading && !['book', 'none'].includes(scope)
        ? reading.content.doc?.chapters[reading.at.chapter]?.title || '第 ' + (reading.at.chapter + 1) + ' 页'
        : ''
    const title = reading?.book.title || chosen.map((b) => b.title).join('、')
    const label = [
      scope === 'none' && !reading ? '' : title,
      scope === 'chapter' && section ? '' : scopes[scope],
      section,
      withNotes ? '含笔记' : '',
    ]
      .filter(Boolean)
      .join(' · ')
    const provider = new URL(api.url).hostname + ' · ' + api.model + (api.simple ? ' · 单次问答' : '')
    void record(chat, { context: memory, label, provider }, items).catch(() => {
      report('无法更新本机记录，最新对话已临时保留。请检查可用空间或其他窗口中的更改。')
      redraw()
    })
    redraw()
  }
  useEffect(() => () => ctrl.current?.abort(), [])
  useEffect(() => {
    if (!answerStatus) return
    const timer = setTimeout(() => status(''), 1800)
    return () => clearTimeout(timer)
  }, [answerStatus])
  useEffect(() => {
    if (!edit && (pending || turns.length)) end.current?.scrollIntoView({ block: 'end' })
    else if (end.current?.parentElement) end.current.parentElement.scrollTop = 0
  }, [pending, turns.length, edit, memory, collection])
  useLayoutEffect(() => {
    const area = input.current
    if (!area) return
    const resize = () => {
      area.style.height = 'auto'
      area.style.height = area.scrollHeight + 'px'
    }
    resize()
    const footer = area.closest<HTMLElement>('.ai-foot')
    // When the keyboard shrinks the viewport, scroll only the local input
    // pane. Keep the question and its send control together.
    const reveal = () => {
      if (!footer || area !== document.activeElement) return
      const composer = area.parentElement!.getBoundingClientRect()
      const frame = footer.getBoundingClientRect()
      if (composer.bottom > frame.bottom) footer.scrollTop += composer.bottom - frame.bottom + 4
      else if (composer.top < frame.top) footer.scrollTop -= frame.top - composer.top
    }
    let width = area.clientWidth
    const observer = new ResizeObserver(() => {
      if (area.clientWidth !== width) {
        width = area.clientWidth
        resize()
      }
      reveal()
    })
    observer.observe(area)
    if (footer) observer.observe(footer)
    area.addEventListener('focus', reveal)
    return () => {
      observer.disconnect()
      area.removeEventListener('focus', reveal)
    }
  }, [question, edit, collection])
  function switchScope(s: Scope) {
    showOffer(false)
    moreExamples(false)
    memories.reset()
    if (android && s === 'through') {
      setWeb(false)
      setKeywords('')
    }
    if (s === 'library' && reading && !ids.length) {
      checked = [reading.book.id]
      pick(checked)
    }
    select(s)
    search('')
    followChat(undefined)
    enable(false)
    report('')
    if (reading && s !== 'selection') lastScopes.set(id, s)
    if (s === 'library') expand(true)
  }
  function selectProfile(next: Connected) {
    configure(next.config)
    setRates(draftRates(next.config))
    setKey(next.key)
    setSearchKey(next.searchKey)
    setEngine(next.engine)
    show(false)
    report('')
  }
  function apply() {
    try {
      if (!key.trim() || !config.model.trim()) throw Error('请填写密钥和模型名称。')
      endpoint(config.url)
      const next: Config = {
        url: config.url.trim(),
        model: config.model.trim(),
        simple: !!config.simple,
        stream: config.stream !== false,
        rounds: config.rounds || 4,
        rates: parseRates(rates),
      }
      const previous = connected.find((profile) => sameModel(next, profile.config))
      const profile = { config: next, key: key.trim(), engine, searchKey: shared ? '' : searchKey.trim() }
      localStorage.setItem('moyu-api', JSON.stringify(next))
      localStorage.setItem('latice-search-engine', engine)
      if (preference.trim())
        localStorage.setItem('latice-reading-preferences', preference.trim().slice(0, 500))
      else localStorage.removeItem('latice-reading-preferences')
      if (previous && previous.key !== profile.key) clearSession()
      if (active && (!sameModel(active.config, next) || active.key !== profile.key)) {
        memories.reset()
        followChat(undefined)
        enable(false)
        setWeb(false)
        setKeywords('')
      }
      if (preference.trim() !== preference) setPreference(preference.trim())
      connected = [profile, ...connected.filter((p) => !sameModel(p.config, next))].slice(0, 5)
      active = profile
      configure(next)
      if (next.simple && (scope === 'library' || scope === 'book' || (!android && scope === 'through')))
        switchScope(reading ? 'chapter' : 'none')
      if (!android && !web && !next.simple && !reading && scope === 'none' && !ids.length)
        switchScope('library')
      report('')
      show(false)
      if (context) setEdit(false)
      else close()
    } catch (e) {
      report(e instanceof TypeError ? '请检查接口地址。' : errorMessage(e))
    }
  }
  async function submit() {
    const q = question.trim()
    if (!q || !active || ctrl.current) return
    if (web && q === suggestions[18][1] && !keywords.trim()) {
      report('请输入要核实的人名、事件或具体说法。只把检索词交给搜索服务。')
      document.querySelector<HTMLInputElement>('.ai-web-query input')?.focus()
      return
    }
    if (scope === 'library' && !chosen.length) {
      report('请先勾选要查阅的书，或切换到「只发问题」。')
      expand(true)
      return
    }
    showOffer(false)
    const controller = new AbortController()
    ctrl.current = controller
    const { signal } = controller
    const readings: Reading[] = []
    report('')
    write('')
    expand(false)
    track({ steps: [], calls: 0, question: q })
    // Flush a single text node at most once per display frame; avoid
    // re-rendering the history for every token. Preserve manual scrollback.
    let frame = 0,
      preview = ''
    const streamText = (s: string) => {
      preview = s
      if (frame || signal.aborted) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const node = partial.current
        const pane = node?.closest('.ai-history')
        if (!node || !pane || signal.aborted) return
        const nearBottom = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 100
        node.textContent = preview
        if (nearBottom) pane.scrollTop = pane.scrollHeight
      })
    }
    try {
      if (scope === 'library') {
        for (const book of chosen) {
          signal.throwIfAborted()
          const content = await loadContent(book)
          readings.push({ book, content, at: { chapter: 0, ratio: 0, percent: 0 } })
        }
      } else if (reading && scope !== 'none')
        readings.push(
          protectedRange
            ? {
                ...reading,
                readEnd:
                  reading.readEnd ??
                  (reading.content.pdf || reading.content.doc?.layout === 'slides'
                    ? Number.MAX_SAFE_INTEGER
                    : 0),
              }
            : reading,
        )
      const result = await ask({
        config: active.config,
        key: active.key,
        web: web
          ? { engine, key: shared ? active.key : active.searchKey, query: keywords.trim() || q, articles }
          : undefined,
        question: q,
        history: turns,
        session: {
          readings,
          scope,
          notes: withNotes,
          threads: activeThreads,
          preferences: memories.included,
          prefs,
          follow,
          example: suggestions.some(([, prompt]) => prompt === q),
        },
        signal,
        progress: (steps, calls) => track({ steps, calls, question: q }),
        onText: streamText,
      })
      if (!signal.aborted) {
        store([...turns, result])
        setWeb(false)
        setKeywords('')
        readArticles(false)
      }
    } catch (e) {
      write(q)
      report(
        signal.aborted
          ? '已停止，问题已保留。'
          : e instanceof TypeError
            ? android
              ? '连接失败，请核对网络和 HTTPS 地址。'
              : '请求失败，请检查网络、接口地址和跨域设置。'
            : errorMessage(e),
      )
    } finally {
      cancelAnimationFrame(frame)
      if (scope === 'library') readings.forEach((r) => r.content.pdf?.destroy())
      ctrl.current = null
      track(undefined)
    }
  }
  async function confirm(action: Action): Promise<Undo | void> {
    if (!context) return
    if (action.kind === 'layout') {
      if (!prefs || !change) throw Error('请回到书中再应用排版。')
      change({ ...prefs, ...action.patch })
      return async () => {
        if (!currentPrefs.current) throw Error('请先打开原书。')
        change(undoLayout(currentPrefs.current, prefs, action.patch))
      }
    }
    const { source: s } = action
    const book = books.find((b) => b.id === s.bookId)
    if (!book) throw Error('书籍已移除。')
    const note =
      action.kind === 'card' ? '问　' + action.question + '\n答　' + action.answer : action.note.trim()
    const mark: Mark = {
      id: Date.now(),
      at: s.at,
      label: s.label,
      quote: note ? s.quote : '',
      offset: s.offset,
      note,
      color: note ? '#5e92cb' : undefined,
      ...(action.kind === 'note' && action.links?.length && note
        ? { links: action.detached ? undefined : action.links, hasTitle: true }
        : {}),
    }
    const update = context.update
    if (!update) return context.save(book, mark)
    const updated = await appendMark(book, mark)
    update(updated)
    const saved = updated.marks![0]
    return async () => update(await saveBook(book.id, (current) => removeUnmodified(current, saved)))
  }
  const prompts =
    scope === 'none'
      ? android
        ? [9, 10, 11]
        : []
      : scope === 'library'
        ? android && chosen.length < 2
          ? [0, 4, 5]
          : [7, 0, 4, 5]
        : scope === 'selection'
          ? [1, 3, 5, 4]
          : [0, 1, 2, 3, 4, 5, ...(prefs ? [6] : [])]
  if (withNotes) prompts.unshift(24, 8)
  if (!config.simple && !web && scope !== 'none') {
    prompts.splice(1, 0, 12, 15, scope === 'library' && chosen.length > 1 ? 14 : 13)
    if (withNotes && scope === 'library' && chosen.length > 1) prompts.unshift(16)
  }
  if (android && !web && scope !== 'none') {
    if (scope !== 'selection') prompts.push(22)
    if (!config.simple) prompts.push(23)
  }
  if (android && reading && (scope === 'chapter' || scope === 'through')) {
    if (scope === 'through') prompts.unshift(17)
    else prompts.splice(2, 0, 18)
  }
  if (android && scope === 'selection') prompts.splice(1, 0, 18)
  if (android && reading && ['chapter', 'through', 'book'].includes(scope)) prompts.push(19, 20, 21)
  if (android && scope === 'selection') prompts.splice(2, 0, 21)
  if (android && reading && scope === 'through') {
    const people = prompts.indexOf(2)
    if (people !== -1) prompts.splice(people, 1)
    prompts.splice(1, 0, 2)
  }
  const examples = prompts.filter(
    (i) =>
      (!(config.simple || web) || i < 4 || [9, 10, 11, 17, 18, 19, 20, 21, 22].includes(i)) &&
      !(android && scope === 'library' && !chosen.length),
  )
  const sending = !!pending
  function fill(value: string) {
    browse(undefined)
    write(value)
    requestAnimationFrame(() => input.current?.focus())
  }
  const page = !!reading?.content.pdf || reading?.content.doc?.layout === 'slides'
  useLayoutEffect(() => {
    if (android) document.querySelector('.sheet[data-kind="assistant"] .sheet-body')?.scrollTo(0, 0)
  }, [edit, collection])
  const keyEditor = (
    <div className="ai-secret">
      {android && <KeyRound size={20} aria-hidden="true" />}
      <label htmlFor="latice-api-key">API Key</label>
      <input
        id="latice-api-key"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        autoCorrect="off"
        type={visible ? 'text' : 'password'}
        placeholder={android ? uiText('输入或粘贴密钥') : 'sk-…'}
        value={key}
        onChange={(e) => setKey(e.target.value)}
      />
      <button
        type="button"
        className="ai-eye"
        aria-label={visible ? uiText('隐藏密钥') : uiText('显示密钥')}
        title={visible ? uiText('隐藏密钥') : uiText('显示密钥')}
        onClick={() => show(!visible)}
      >
        {visible ? <EyeOff /> : <Eye />}
      </button>
    </div>
  )
  function cancelSettings() {
    if (!active) return close()
    selectProfile(active)
    setPreference(localStorage.getItem('latice-reading-preferences') || '')
    report('')
    setClearing(false)
    show(false)
    setEdit(false)
  }
  function setNetwork(value: boolean) {
    report('')
    if (value && protectedRange) {
      showOffer(!offerWeb)
      return
    }
    if (value) memories.reset()
    setWeb(value)
    readArticles(false)
    setKeywords('')
    if (value) {
      enable(false)
      if (scope === 'library' && !chosen.length) switchScope('none')
    }
  }
  function openSearchSettings() {
    report('')
    setEdit(true)
    requestAnimationFrame(() => document.getElementById('latice-search-key')?.focus())
  }
  const needsSearchKey = web && !shared && !searchKey.trim()
  const toolbar = collection ? undefined : edit ? (
    <button
      className="ai-apply"
      type="submit"
      form="latice-assistant-settings"
      aria-label={uiText('应用设置')}
      title={uiText('应用设置')}
    >
      {android ? <Accept /> : uiText('应用')}
    </button>
  ) : (
    <div className="ai-tools">
      <button disabled={sending} title={uiText('对话记录')} aria-label={uiText('对话记录')} onClick={() => browse('对话记录')}>
        <History />
      </button>
      <button disabled={sending} title={uiText('新对话')} aria-label={uiText('新对话')} onClick={() => start()}>
        <SquarePen />
      </button>
    </div>
  )
  return (
    <Drawer
      title={collection || uiText('AI 阅读助手')}
      heading={android && !collection && edit && active ? uiText('接口设置') : undefined}
      back={android && !collection ? (edit && active && context ? cancelSettings : context?.back) : undefined}
      kind={android ? 'assistant' : undefined}
      close={close}
      action={toolbar}
    >
      {collection === '对话记录' ? (
        <Conversations
          context={edit ? undefined : memory}
          current={edit ? undefined : chat}
          resume={start}
          updated={redraw}
          back={() => browse(undefined)}
        />
      ) : collection === '我的提示词' ? (
        <Templates
          draft={edit ? '' : question}
          fill={edit ? undefined : fill}
          back={() => browse(undefined)}
        />
      ) : edit || !context ? (
        <form
          id="latice-assistant-settings"
          className="ai-settings"
          onSubmit={(e) => {
            e.preventDefault()
            apply()
          }}
        >
          {connected.length > 1 && <ModelList list={connected} config={config} select={selectProfile} />}
          <section>
            <div className="ai-section-title">
              <h3>{active ? uiText('模型与接口') : uiText('连接阅读助手')}</h3>
            </div>
            <div className="ai-cells">
              <label className="ai-choice">
                <span>{uiText('模型服务')}</span>
                <select
                  aria-label={uiText('模型服务')}
                  value={preset}
                  onChange={(e) => {
                    const selected = presets.find((p) => p.url === e.target.value)!
                    configure({ ...config, url: selected.url, model: selected.model })
                    setRates(draftRates(initial))
                    setKey('')
                    setSearchKey('')
                    setEngine(modelSearchEngine(selected.url) || engine)
                    show(false)
                    report('')
                  }}
                >
                  {presets.map((p) => (
                    <option key={p.label} value={p.url}>
                      {uiText(p.label)}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </label>
            </div>
            <div className="ai-cells ai-endpoint">
              <label>
                <span>{uiText('API 地址')}</span>
                <input
                  aria-label={uiText('API 地址')}
                  placeholder="https://…/v1"
                  inputMode="url"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoCorrect="off"
                  value={config.url}
                  onChange={(e) => {
                    setKey('')
                    show(false)
                    configure({ ...config, url: e.target.value })
                    setRates(draftRates(initial))
                  }}
                />
              </label>
              <label>
                <span>{uiText('模型名称')}</span>
                <input
                  aria-label={uiText('模型名称')}
                  placeholder={uiText('服务商提供的模型 ID')}
                  autoCapitalize="none"
                  spellCheck={false}
                  autoCorrect="off"
                  value={config.model}
                  onChange={(e) => {
                    configure({ ...config, model: e.target.value })
                    setRates(draftRates(initial))
                  }}
                />
              </label>
              {keyEditor}
            </div>
            <p className="hint">
              {uiText('密钥仅本次有效。')} {!active && (android ? uiText('点右上角完成。') : uiText('点右上角应用。'))}
            </p>
            <ConnectionCheck config={config} secret={key} />
            {error && (
              <p role="alert" className="error">
                {uiText(error)}
              </p>
            )}
          </section>
          <section>
            <div className="ai-section-title">
              <h3>{uiText('联网搜索')}</h3>
              <small>{uiText('可选')}</small>
            </div>
            <div className="ai-cells">
              <label className="ai-choice">
                <span>{uiText('搜索服务')}</span>
                <select
                  aria-label={uiText('搜索服务')}
                  value={engine}
                  onChange={(e) => {
                    setEngine(e.target.value as Engine)
                    setSearchKey('')
                    report('')
                  }}
                >
                  {Object.entries(engines).map(([id, label]) => (
                    <option key={id} value={id}>
                      {uiText(label)}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </label>
              {!shared && (
                <label>
                  <span>{uiText('搜索密钥')}</span>
                  <input
                    id="latice-search-key"
                    type="password"
                    value={searchKey}
                    autoComplete="off"
                    placeholder={uiText(engines[engine]) + ' API Key'}
                    onChange={(e) => setSearchKey(e.target.value)}
                  />
                </label>
              )}
            </div>
            <p className="hint">
              {shared ? uiText('共用{engine}密钥，需有搜索权限。').replace('{engine}', uiText(engines[engine])) : uiText('不填搜索密钥也能对话。')}{' '}
              {uiText('点「联网」只搜一次，可能另计费。')}
            </p>
          </section>
          <section>
            <div className="ai-cells">
              <label className="scope">
                {uiText('单次问答模式')}
                <input
                  type="checkbox"
                  checked={config.simple}
                  onChange={(e) => configure({ ...config, simple: e.target.checked })}
                />
              </label>
            </div>
            <p className="hint">{uiText('支持兼容 Chat Completions 的接口。模型不支持工具调用时，请开启单次问答。')}</p>
          </section>
          <AnswerSettings
            config={config}
            configure={configure}
            rates={rates}
            change={setRates}
            preference={preference}
            write={(s) => {
              memories.reset()
              setPreference(s)
            }}
          />
          <section>
            <div className="ai-cells ai-links">
              <button type="button" onClick={() => browse('对话记录')}>
                <History />
                {uiText('对话记录')}
                <ChevronRight />
              </button>
              <button type="button" onClick={() => browse('我的提示词')}>
                <TextQuote />
                {uiText('我的提示词')}
                <ChevronRight />
              </button>
            </div>
            <p className="hint">{uiText('临时对话在刷新后清除。手动保留的对话和提示词以明文保存在本机。')}</p>
          </section>
          {active &&
            (clearing ? (
              <div className="ai-confirm inline">
                <button type="button" onClick={() => setClearing(false)}>
                  {uiText('取消')}
                </button>
                <button
                  type="button"
                  className="ai-delete"
                  onClick={() => {
                    forget()
                    memories.reset()
                    setKey('')
                    setSearchKey('')
                    setNetwork(false)
                    show(false)
                    report('')
                    enable(false)
                    pick([])
                    write('')
                    setClearing(false)
                  }}
                >
                  {uiText('确认清除密钥和临时对话')}
                </button>
              </div>
            ) : (
              <button type="button" className="ai-delete" onClick={() => setClearing(true)}>
                {uiText('清除本次密钥和临时对话')}
              </button>
            ))}
        </form>
      ) : (
        <div className="ai-panel">
          <div className="ai-options" data-open={scope === 'library' && picker}>
            <div className="ai-scopes" role="group" aria-label={uiText('发送范围')}>
              {options
                .filter(
                  (s) =>
                    !config.simple ||
                    ['none', 'chapter', 'selection'].includes(s) ||
                    (android && s === 'through'),
                )
                .map((s) => (
                  <button
                    aria-label={
                      android && s === 'through'
                        ? uiText('已读 · 防剧透')
                        : android && s === 'selection'
                          ? scopes[s]
                          : android && reading && s === 'library'
                            ? uiText('多书对读')
                            : android && s === 'none'
                              ? uiText('只发问题')
                              : undefined
                    }
                    key={s}
                    aria-pressed={s === scope}
                    disabled={sending}
                    onClick={() => switchScope(s)}
                  >
                    {s === 'through' && page
                      ? uiText('截至本页')
                      : android && reading && s === 'library'
                        ? uiText('对读')
                        : android && reading && s === 'none'
                          ? uiText('仅问题')
                          : s === 'chapter'
                            ? page
                              ? uiText('本页')
                              : uiText('本章')
                            : android && s === 'selection'
                              ? uiText('选文')
                              : android && s === 'through'
                                ? uiText('已读')
                                : scopes[s]}
                  </button>
                ))}
            </div>
            <div className="ai-range">
              {scope === 'library' ? (
                <button
                  disabled={sending}
                  className="inline"
                  aria-expanded={picker}
                  onClick={() => expand(!picker)}
                >
                  <span className="cut">
                    {chosen.length ? chosen.map((b) => b.title).join('、') : uiText('选择书籍')}
                  </span>
                  <span className="ax-selected">{chosen.length}/4</span>
                  <ChevronDown size={14} />
                </button>
              ) : (
                <span className="cut">
                  {scope === 'none'
                    ? android && chat
                      ? uiText('不附书籍或笔记')
                      : uiText('不附原文、笔记或历史消息')
                    : scope === 'selection'
                      ? uiText('选中 ') + (reading?.selection?.length || 0) + uiText(' 字 · 最多 12,000 字')
                      : (scope === 'through'
                          ? page
                            ? uiText('截至本页 · ')
                            : android
                              ? uiText('截至当前屏 · ')
                              : uiText('含本章 · ')
                          : '') +
                        (reading?.content.doc?.chapters[reading.at.chapter].title ||
                          uiText('第 ') + ((reading?.at.chapter || 0) + 1) + uiText(' 页'))}
                </span>
              )}
              {android && scope === 'none' && chat && (
                <label className="inline ai-note-access ax-follow">
                  <input
                    type="checkbox"
                    checked={follow}
                    disabled={sending}
                    onChange={(e) => followChat(e.target.checked ? chat.id : undefined)}
                  />
                  {uiText('带上近 4 轮')}
                </label>
              )}
              {canReadNotes && (
                <label className="inline ai-note-access">
                  <input
                    type="checkbox"
                    checked={notes}
                    disabled={sending}
                    onChange={(e) => enable(e.target.checked)}
                  />
                  {uiText('可查文字笔记')}
                </label>
              )}
            </div>
            {scope === 'library' && picker && (
              <div className="ai-library" role="group" aria-label={uiText('选择书籍，最多四本')}>
                {android && books.length > 4 && (
                  <div className="ax-book-find">
                    <Search size={17} />
                    <input
                      type="search"
                      placeholder={uiText('搜索书名或作者')}
                      aria-label={uiText('搜索书名或作者')}
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                  </div>
                )}
                {!books.length && <p className="hint">{uiText('请先从首页导入书籍，或切换到「只发问题」。')}</p>}
                {!!books.length && !filtered.length && <p className="hint">{uiText('没有找到匹配的书籍。')}</p>}
                {filtered.map((b) => (
                  <label className="inline" key={b.id}>
                    <input
                      type="checkbox"
                      checked={ids.includes(b.id)}
                      disabled={sending || (!ids.includes(b.id) && ids.length >= 4)}
                      onChange={(e) => {
                        memories.reset()
                        checked = e.target.checked ? [...ids, b.id] : ids.filter((id) => id !== b.id)
                        pick(checked)
                        report('')
                      }}
                    />
                    {android && <BookThumbnail book={b} />}
                    <span className="cut">{b.title}</span>
                    <small>{b.format}</small>
                  </label>
                ))}
              </div>
            )}
          </div>
          <div className="ai-history" aria-label={uiText('阅读对话')}>
            {memories.render(sending)}
            {!turns.length && !pending && (
              <div className="ai-start">
                {android && reading && !['none', 'selection', 'library'].includes(scope) && (
                  <BookThumbnail book={reading.book} />
                )}
                <h3>
                  {scope === 'library'
                    ? android
                      ? chosen.length === 0
                        ? uiText('想读哪本书？')
                        : chosen.length === 1
                          ? chosen[0].title
                          : uiText('对读 ') + chosen.length + uiText(' 本书')
                      : uiText('多书对读')
                    : scope === 'none'
                      ? android
                        ? uiText('想问些什么？')
                        : uiText('只发送问题')
                      : scope === 'selection'
                        ? uiText('所选原文')
                        : reading?.book.title}
                </h3>
                {scope === 'selection' && <blockquote>{reading?.selection?.slice(0, 130)}</blockquote>}
                <p>
                  {scope === 'library'
                    ? android
                      ? chosen.length
                        ? uiText('输入问题，或选一个提问示例。')
                        : uiText('在上方勾选书籍，最多可对照 4 本。')
                      : uiText('勾选书籍后，可以比较观点、核对说法。')
                    : scope === 'none'
                      ? android
                        ? uiText('点选示例，修改后再发送。')
                        : uiText('输入问题，或从下方的「我的提示词」中选取。')
                      : scope === 'through'
                        ? android
                          ? uiText('防剧透已开启。仅检索已读原文，不联网，也不读取笔记。')
                          : uiText('检索只到本章或本页末尾，不调取后续章节。')
                        : uiText('轻点回答中的引文编号，可回到原文。')}
                </p>
                <div className="ai-prompts">
                  {examples.slice(0, android && !showAll ? 4 : examples.length).map((i) => {
                    const [label, text, Icon] = suggestions[i]
                    return (
                      <button
                        key={i}
                        className="inline"
                        onClick={() => {
                          if (i === 18) {
                            setNetwork(true)
                            write(text)
                            requestAnimationFrame(() =>
                              document.querySelector<HTMLInputElement>('.ai-web-query input')?.focus(),
                            )
                          } else fill(text)
                        }}
                      >
                        <Icon size={20} />
                        {uiText(label)}
                        {android && <ArrowUpLeft size={17} aria-hidden="true" />}
                      </button>
                    )
                  })}
                  {android && examples.length > 4 && (
                    <button
                      type="button"
                      className="inline more-prompts"
                      aria-expanded={showAll}
                      onClick={() => moreExamples(!showAll)}
                    >
                      {showAll ? uiText('收起') : uiText('更多提问方式')}
                      <ChevronDown size={17} />
                    </button>
                  )}
                </div>
              </div>
            )}
            {turns.map((turn, i) => (
              <div className="reading-response" key={chat!.id + '-' + i}>
                <Result
                  key={chat!.id + '-' + i}
                  turn={turn}
                  jump={context.jump}
                  confirm={confirm}
                  own={own}
                  retry={fill}
                  looseNote={
                    android
                      ? () =>
                          composeAnswer({
                            key: chat!.id + '-' + i,
                            title: turn.question.split('\n', 1)[0].slice(0, 36),
                            note: answerWithLinks(turn.answer, turn.web),
                          })
                      : undefined
                  }
                  saved={savedAnswer.has(chat!.id + '-' + i)}
                  disabled={sending}
                  pinControl={
                    android && reading && !['none', 'library'].includes(scope) && !turn.web ? (
                      <>
                        <button
                          className="inline keep-question"
                          disabled={sending}
                          aria-label={uiText('留到下一章再问')}
                          aria-pressed={memories.pinned(reading.book, turn.question)}
                          onClick={() => memories.toggle(reading.book, turn.question)}
                        >
                          <History size={16} />
                          {memories.pinned(reading.book, turn.question) ? uiText('已留存') : uiText('留存')}
                        </button>
                        <Insight book={reading.book} turn={turn} save={memories.save} disabled={sending} />
                      </>
                    ) : undefined
                  }
                  change={(next) => store(turns.map((t) => (t === turn ? next : t)))}
                />
              </div>
            ))}
            {pending && (
              <>
                <div className="ai-question">{pending.question}</div>
                <div ref={partial} aria-live="off" className="ax-stream" />
                <p className="inline hint" role="status">
                  <LoaderCircle className="spin" size={16} />
                  {pending.steps.at(-1) || (pending.calls ? uiText('正在分析…') : uiText('准备原文…'))}{' '}
                  {pending.calls ? uiText(' · 第 ') + pending.calls + uiText(' 次请求') : ''}
                </p>
              </>
            )}
            <div ref={end} />
          </div>
          <div className="ai-foot">
            {android && !sending && !offerWeb && !web && wantsSearch(question) && (
              <button className="ai-web-suggest" type="button" onClick={() => setNetwork(true)}>
                <Globe size={15} />
                {protectedRange ? uiText('涉及外部资料，查看联网选项') : uiText('需要外部资料？编辑联网检索词')}
              </button>
            )}
            {offerWeb && protectedRange && !sending && (
              <div className="ai-search-offer">
                <span>{uiText('联网可能透露后续情节。切换后仅发送问题，不附原文。')}</span>
                <div>
                  <button type="button" onClick={() => showOffer(false)}>
                    {uiText('保持防剧透')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      switchScope('none')
                      setWeb(true)
                      readArticles(false)
                      setKeywords('')
                    }}
                  >
                    {uiText('仅用问题联网')}
                  </button>
                </div>
              </div>
            )}
            {error && (
              <div className="error" role="alert">
                {uiText(error)}
              </div>
            )}
            {web && (
              <div className="ai-web-query">
                {needsSearchKey ? (
                  <button type="button" className="inline" onClick={openSearchSettings}>
                    {uiText('设置{engine}搜索密钥').replace('{engine}', uiText(engines[engine]))} <ChevronRight size={16} />
                  </button>
                ) : (
                  <>
                    <label>
                      <Search size={16} />
                      <input
                        aria-label={uiText('检索词')}
                        value={keywords}
                        disabled={sending}
                        onChange={(e) => setKeywords(e.target.value)}
                        placeholder={
                          question === suggestions[18][1] ? uiText('输入要核对的具体说法') : uiText('检索词，留空用本次问题')
                        }
                      />
                    </label>
                    {engine !== 'zhipu' && (
                      <button
                        type="button"
                        className="a7-search-depth"
                        aria-pressed={articles}
                        disabled={sending}
                        onClick={() => readArticles(!articles)}
                      >
                        <span>{uiText('核对正文')}</span>
                        <span>{articles ? uiText('最多 3 个网页') : uiText('仅用摘要')}</span>
                        <i aria-hidden="true" />
                      </button>
                    )}
                    <small>
                      {uiText(keywords.trim() ? '{engine}仅用检索词搜一次。' : '{engine}仅用问题全文搜一次。').replace('{engine}', uiText(engines[engine]))}{' '}
                      {scope !== 'none' && uiText('原文只发给模型。 ')}
                      {articles && engine !== 'zhipu' && uiText('仅发相关节选，可能增加费用。')}
                    </small>
                  </>
                )}
              </div>
            )}
            <div
              className="ai-compose"
              data-prose={question.length >= 15 || question.includes('\n') || undefined}
            >
              <button
                className="ai-prompts-key"
                disabled={sending}
                title={uiText('我的提示词')}
                aria-label={uiText('我的提示词')}
                onClick={() => browse('我的提示词')}
              >
                <TextQuote size={19} />
              </button>
              <button
                type="button"
                aria-pressed={web}
                aria-label={uiText('联网搜索')}
                className="ai-web-toggle"
                disabled={sending}
                onClick={() => setNetwork(!web)}
              >
                <Globe size={17} />
                {uiText('联网')}
              </button>
              <textarea
                ref={input}
                onFocus={() => {
                  if (android && chosen.length) expand(false)
                }}
                rows={1}
                placeholder={
                  turns.length && (scope !== 'none' || follow)
                    ? uiText('继续追问…')
                    : protectedRange
                      ? uiText('问问读到这里的内容…')
                      : uiText('输入你的问题…')
                }
                aria-label={uiText('输入你的问题')}
                disabled={sending}
                value={question}
                onChange={(e) => write(e.target.value)}
                onKeyDown={(e) => {
                  if (!needsSearchKey && command(e.nativeEvent, 'Enter')) {
                    e.preventDefault()
                    void submit()
                  }
                }}
              />
              {pending ? (
                <button
                  className="send-text"
                  aria-label={uiText('停止')}
                  title={uiText('停止')}
                  onClick={() => ctrl.current?.abort()}
                >
                  <Square fill="currentColor" size={14} />
                </button>
              ) : (
                <button
                  className="send-text"
                  aria-label={uiText('发送')}
                  title={uiText('发送 (Ctrl / ⌘ + Enter)')}
                  disabled={
                    !question.trim() || needsSearchKey || (android && scope === 'library' && !chosen.length)
                  }
                  onClick={submit}
                >
                  <ArrowUp size={20} />
                </button>
              )}
            </div>
            <div className="ai-provider">
              <button
                disabled={sending}
                title={uiText('接口设置')}
                aria-label={uiText('接口设置，当前模型 ') + config.model}
                onClick={() => {
                  report('')
                  setClearing(false)
                  setEdit(true)
                }}
              >
                <Settings2 />
                <span className="cut">{config.model}</span>
                <ChevronDown />
              </button>
              <small>
                {chat?.saved && uiText('已保留 · ')}
                {new URL(config.url).hostname}
                <span>
                  {web
                    ? uiText('联网问答')
                    : config.simple || scope === 'none'
                      ? uiText('单次请求')
                      : uiText('最多 ') + (config.rounds || 4) + uiText(' 次')}{' '}
                  {uiText('· 可能计费')}
                </span>
              </small>
            </div>
          </div>
        </div>
      )}
      {answerStatus && (
        <div role="status" className="ax-status">
          {answerStatus}
        </div>
      )}
      {context && answerDraft && (
        <QuickNote
          book={notebook}
          library={books}
          anchor={{ label: '随手记', quote: '', at: { chapter: 0, percent: 0, ratio: 0 } }}
          seed={answerDraft}
          close={() => composeAnswer(undefined)}
          notify={status}
          save={async (book, mark) => {
            await context.save(book, mark)
            markSaved((old) => new Set(old).add(answerDraft.key))
          }}
        />
      )}
    </Drawer>
  )
}

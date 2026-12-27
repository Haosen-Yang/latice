import type { Book, Content, Mark, Position } from '../library'
import { linkIndex, noteKey } from '../notes/link-index'
import { planTrace, traceScore } from './traces'
import { rankPassages } from './retrieval'
import { localVariants } from './han-search'
import { noteExcerpt } from './operations'

export type Scope = 'selection' | 'chapter' | 'through' | 'book' | 'library' | 'none'
export type Reading = {
  book: Book
  content: Content
  at: Position
  readEnd?: number
  selection?: string
  offset?: number
}
export type Source = {
  id: number
  bookId: string
  title: string
  label: string
  at: Position
  offset: number
  start?: number
  quote: string
  text: string
  note?: string
  /** Local backlink target. Never included in tool results. */
  noteId?: number
}
export type Args = Record<string, unknown>
const number = (n: unknown, min: number, max: number) =>
  typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : -1

// Reading positions use UTF-16. Keep both halves of a rare character
// together without moving the right boundary past the permitted page.
function edge(text: string, n: number) {
  return n > 0 && n < text.length && /[\uDC00-\uDFFF]/.test(text.charAt(n)) ? n - 1 : n
}
// Keep the current page in view, but reserve part of the same excerpt budget
// for a named term elsewhere in a long chapter. No extra document reads.
function findMention(text: string, question: string, start: number, limit: number) {
  const q = question.slice(0, 400)
  const terms = new Set<string>()
  for (const match of q.matchAll(/[“「『《"‘]([^”」』》"’\n]{2,60})[”」』》"’]/g)) terms.add(match[1])
  const plain = q.replace(
    /请问|请解释|指的是|是什么意思|为什么|是什么|怎么理解|如何理解|有什么|这段话|文中|书中|作者|原文|本章|根据|解释|介绍|关于|和|与|的|在|是|指/g,
    ' ',
  )
  for (const word of plain.match(/[\u3400-\u9fff]{2,16}|[a-zA-Z][\w.-]{2,40}/g) ?? []) {
    if (terms.size >= 10) break
    terms.add(word)
  }
  for (const term of terms) {
    const i = text.indexOf(term)
    if (i >= 0 && (i < start || i >= start + limit)) return i
  }
}

// Literal phrases are the strongest signal. Avoid using an entire natural
// language question as a search term and never query the network here.
export function searchTerms(question: string) {
  const text = question.slice(0, 380)
  const quoted = Array.from(text.matchAll(/[“「『《"‘]([^”」』》"’\n]{2,52})[”」』》"’]/g), (m) =>
    m[1].trim(),
  )
  const plain = text.replace(
    /请问|两本书|几本书|这本书|这些书|分别|如何|为什么|什么|怎么|解释|有哪些|对于|讲述|查找|提及|出现|比较|分析|提到|描述|描写|对照|看待|中的|一段|原文|作者|异同|相关|不同|关于|哪[里一]|什么|书中|根据|的|与|和|在|了|是|及|对/g,
    ' ',
  )
  return [
    ...new Set(
      [...quoted, ...(plain.match(/[\u3400-\u9fff]{2,10}|[a-zA-Z][\w.-]{2,40}/g) ?? [])].map((t) =>
        t.toLowerCase(),
      ),
    ),
  ]
    .filter(
      (t) =>
        t.length >= 2 &&
        !/^(两部作品|对比|书籍|观点|出处|人物|关系|动机|事件|问题|重点|一条|笔记|段落|要点|事实|联系|共同点|分歧|结论|举证|时间|顺序|the|and|this|that|from|with|what|when|where|how)$/.test(
          t,
        ),
    )
    .slice(0, 5)
}

// Each question gets its own allowlist. The model sees short document numbers, never local IDs.
export function sources(readings: Reading[], scope: Scope, allowNotes: boolean, signal: AbortSignal) {
  if (scope === 'through' && readings.some((r) => r.readEnd !== undefined)) allowNotes = false
  const passages: Source[] = []
  const variants = localVariants(signal)
  const noteSources = new Map<number, string>()
  const files = (scope === 'none' ? [] : scope === 'library' ? readings : readings.slice(0, 1)).map(
    (r, i) => {
      const { pdf, doc } = r.content
      const count = pdf?.count ?? doc!.chapters.length
      const from = scope === 'chapter' || scope === 'selection' ? r.at.chapter : 0
      const to = ['through', 'chapter', 'selection'].includes(scope) ? r.at.chapter : count - 1
      const label = (chapter: number) => doc?.chapters[chapter].title || '第 ' + (chapter + 1) + ' 页'
      // Bound total chapter text across selected books for this question.
      // Avoid parsing a typical EPUB again when an alias or tool needs it.
      const cache = new Map<number, string>()
      const cacheBudget = Math.max(200000, Math.floor(3000000 / (scope === 'library' ? readings.length : 1)))
      let cachedCharacters = 0
      async function read(chapter: number) {
        signal.throwIfAborted()
        if (chapter < from || chapter > to) throw Error('超出授权范围')
        if (scope === 'selection') return (r.selection || '').slice(0, 12000)
        const hit = cache.get(chapter)
        if (hit !== undefined) return hit
        let text: string
        // OCR corrections live in editable private notes. The ordinary
        // page text must never silently include them in a model request.
        if (pdf) text = (await pdf.text(chapter, !allowNotes)).replace(/\r?\n/g, '')
        else {
          const template = document.createElement('template')
          template.innerHTML = doc!.chapters[chapter].html
          text = template.content.textContent || ''
        }
        // Clip at the source, before any excerpt, mention lookup or tool call.
        if (scope === 'through' && chapter === r.at.chapter && r.readEnd !== undefined) {
          const end = Number.isSafeInteger(r.readEnd) && r.readEnd >= 0 ? r.readEnd : 0
          text = text.slice(0, edge(text, end))
        }
        signal.throwIfAborted()
        if (text.length <= cacheBudget) {
          while (cache.size >= 2048 || cachedCharacters + text.length > cacheBudget) {
            const oldest = cache.keys().next().value!
            cachedCharacters -= cache.get(oldest)!.length
            cache.delete(oldest)
          }
          cache.set(chapter, text)
          cachedCharacters += text.length
        }
        return text
      }
      function add(chapter: number, body: string, start: number, size: number, focus = start) {
        const end = edge(body, start + size)
        start = edge(body, start)
        const part = body.slice(start, end)
        if (!part.trim()) return
        const first = start + part.search(/\S/)
        const offset = Math.max(first, edge(body, focus))
        const quote = body
          .slice(offset, edge(body, Math.min(end, offset + 96)))
          .split(/\r?\n/)[0]
          .trimEnd()
        const ratio = body.length ? first / body.length : 0
        const at =
          scope === 'selection'
            ? r.at
            : { chapter, ratio, percent: (chapter + (pdf || doc?.layout === 'slides' ? 1 : ratio)) / count }
        return register({
          title: r.book.title,
          bookId: r.book.id,
          label: label(chapter) + (allowNotes && pdf?.corrections?.has(chapter) ? ' · 识别校订' : ''),
          at,
          offset: offset + (scope === 'selection' ? r.offset || 0 : 0),
          start: first + (scope === 'selection' ? r.offset || 0 : 0),
          quote,
          text: part.trim(),
        })
      }
      function outline(start = from) {
        return Array.from({ length: Math.min(30, to - start + 1) }, (_, j) => [
          start + j + 1,
          label(start + j).slice(0, 100),
        ])
      }
      return { id: i + 1, r, read, from, to, label, add, outline }
    },
  )
  function register(item: Omit<Source, 'id'>, localNoteKey?: string) {
    let source = passages.find(
      (p) =>
        noteSources.get(p.id) === localNoteKey &&
        p.bookId === item.bookId &&
        p.at.chapter === item.at.chapter &&
        p.offset === item.offset &&
        p.text === item.text &&
        p.note === item.note,
    )
    if (!source) {
      source = { id: passages.length + 1, ...item }
      passages.push(source)
    }
    return scope === 'selection'
      ? { source: source.id, text: source.text }
      : {
          source: source.id,
          book: source.title.slice(0, 160),
          section: source.at.chapter + 1,
          text: source.text,
          note: source.note,
        }
  }
  async function initial(
    simple = false,
    question = '',
    followUp = '',
    progress?: (message: string) => void,
    survey = false,
  ) {
    const result = []
    // Reserve one primary excerpt per selected document before adding
    // contextual hits or overview samples. A source number always refers
    // to the same passage in the prompt, citations, and saved study notes.
    const primary = []
    for (const f of files) {
      const chapter = f.r.at.chapter
      const text = await f.read(chapter)
      if (
        !text.trim() &&
        !allowNotes &&
        f.r.content.pdf?.corrections?.has(chapter) &&
        (scope === 'chapter' || scope === 'through')
      ) {
        throw Error(
          '本页只有保存在笔记里的识别文字。可选中需要的文字提问，也可以切换至「本页」并勾选「可查文字笔记」。',
        )
      }
      const limit =
        simple || scope === 'selection'
          ? 12000
          : scope === 'chapter'
            ? 6000
            : scope === 'library'
              ? 700
              : 2100
      const cursor = scope === 'through' ? text.length : Math.floor(f.r.at.ratio * text.length)
      const start = scope === 'selection' ? 0 : Math.max(0, Math.min(text.length - limit, cursor - 300))
      const mention = text.length > limit && question ? findMention(text, question, start, limit) : undefined
      const extra = mention === undefined ? 0 : Math.min(900, Math.floor(limit / 3))
      const near = Math.max(start, Math.min(cursor - 300, text.length - limit + extra))
      const end = Math.min(text.length, near + limit - extra)
      const first = near < end ? f.add(chapter, text, near, Math.min(1200, end - near)) : undefined
      primary.push({ f, chapter, text, cursor, near, end, mention, extra, first })
    }
    for (const { f, chapter, text, cursor, near, end, mention, extra, first } of primary) {
      const excerpts: ReturnType<typeof f.add>[] = first ? [first] : []
      for (let pos = near + 1200; pos < end; pos += 1200)
        excerpts.push(f.add(chapter, text, pos, Math.min(1200, end - pos)))
      const related =
        mention === undefined
          ? undefined
          : f.add(chapter, text, Math.max(0, mention - Math.floor(extra / 3)), extra, mention)
      if (related) excerpts.push(related)
      // Carry the end of the preceding chapter across a boundary, even for
      // models without tool calling. Include at most two short excerpts.
      if (scope === 'through') {
        const preceding = []
        for (let c = chapter - 1; c >= Math.max(0, chapter - 3) && preceding.length < 2; c--) {
          const before = await f.read(c)
          if (before.trim()) preceding.unshift(f.add(c, before, Math.max(0, before.length - 760), 760))
        }
        excerpts.unshift(...preceding)
        if (!excerpts.some(Boolean)) throw Error('已读范围还没有可提取的文字，请翻到有正文的书页再试。')
      }
      // Scan the entire authorized range, even when a book is still on its
      // first page. Previously a full-book request stopped at the current
      // chapter. No lookahead is possible through the clipped read function.
      let trace:
        { firstSection: number; lastSection: number; complete: boolean; matches: number[] } | undefined
      if (question && scope !== 'selection' && scope !== 'chapter') {
        const plan = planTrace(question, text.slice(Math.max(0, cursor - 540), cursor + 100), followUp)
        if (plan.enabled || ((scope === 'library' || scope === 'book') && plan.words.length && !survey)) {
          const exclude = [{ chapter, from: near, to: end }]
          if (mention !== undefined)
            exclude.push({
              chapter,
              from: Math.max(0, mention - Math.floor(extra / 3)),
              to: mention + extra - Math.floor(extra / 3),
            })
          const hits = await rankPassages({
            ...f,
            signal,
            plan,
            variants,
            limit: scope === 'library' ? (plan.spread ? 3 : 2) : plan.spread ? 6 : 4,
            exclude,
            progress: (i, n) => progress?.('检索《' + f.r.book.title.slice(0, 20) + '》 · ' + i + ' / ' + n),
          })
          const matches: number[] = []
          for (const hit of hits) {
            const body = await f.read(hit.chapter)
            const item = f.add(hit.chapter, body, Math.max(0, hit.at - 120), 420, hit.at)
            if (!item || excerpts.some((e) => e?.source === item.source)) continue
            excerpts.push(item)
            matches.push(item.source)
          }
          trace = { firstSection: f.from + 1, lastSection: f.to + 1, complete: true, matches }
        }
      }
      // A broad overview has no reliable search term. Sample across the
      // authorized book rather than presenting its opening as the whole.
      const samples: number[] = []
      if (survey && (scope === 'book' || scope === 'library')) {
        const count = scope === 'library' ? 2 : 4
        for (let i = 1; i <= count; i++) {
          const portion = i / count
          const target = Math.round(f.from + portion * (f.to - f.from))
          const body = await f.read(target)
          const start = Math.max(
            0,
            Math.round((body.length - 420) * (target === chapter || i === count ? portion : 0)),
          )
          if (target === chapter && start < end && start + 420 > near) continue
          const item = f.add(target, body, start, 420)
          if (!item || excerpts.some((e) => e?.source === item.source)) continue
          excerpts.push(item)
          samples.push(item.source)
        }
      }
      if (!text.trim() && (scope === 'selection' || (scope === 'chapter' && !allowNotes)))
        throw Error(
          import.meta.env.MODE === 'android'
            ? '当前没有可提取的文字。请先在 PDF 菜单或笔记选项中识别文字，核对后存为笔记再提问。'
            : '这里没有可提取的文字。扫描件和手写笔迹暂不支持识别。',
        )
      if (scope === 'selection') result.push({ excerpts })
      else
        result.push({
          document: f.id,
          title: f.r.book.title.slice(0, 160),
          sections: [f.from + 1, f.to + 1],
          outline: f.outline().slice(0, 10),
          current: chapter + 1,
          start: near,
          cursor,
          related: related?.source,
          trace,
          samples: samples.length ? samples : undefined,
          characters: text.length,
          excerpts: excerpts.filter(Boolean),
        })
    }
    return result
  }
  // Only expose source numbers over the wire. Construct the link graph lazily
  // from the same book and chapter allowlist as the text search.
  let graph: ReturnType<typeof linkIndex> | undefined
  function noteSource(book: Book, m: Mark, terms: string[] = []) {
    const localKey = noteKey({ bookId: book.id, id: m.id })
    const item = register(
      {
        title: book.title,
        bookId: book.id,
        label: m.label,
        at: m.at,
        offset: m.offset || 0,
        quote: m.quote.slice(0, 96),
        text: noteExcerpt(m.quote, terms, 300),
        note: noteExcerpt(m.note, terms, 600),
        noteId: m.id,
      },
      localKey,
    )
    noteSources.set(item.source, localKey)
    return item
  }
  // Never expose a note crossing a protected page, even via a backlink.
  function within(r: Reading, m: Mark, from: number, to: number) {
    if (m.at.chapter < from || m.at.chapter > to) return false
    if (scope !== 'through' || r.readEnd === undefined || m.at.chapter !== r.at.chapter) return true
    const offset = m.offset ?? m.at.textOffset
    return offset !== undefined && offset >= 0 && offset + Math.max(1, m.quote.length) <= r.readEnd
  }
  function relatedNotes(question: string) {
    if (!allowNotes || scope === 'none' || scope === 'selection' || scope === 'through') return []
    const topic = question.replace(
      /我的|我记的|这些书|所选书籍|做过的|关联|笔记|批注|摘录|查找|查阅|关于|有没有|有关|联系|引用|反向引用/g,
      ' ',
    )
    const terms = searchTerms(topic)
    const plan = planTrace(topic, '')
    const broad =
      /查阅我的笔记|先查我在这些书|回顾.*笔记|总结.*笔记|整理.*笔记/.test(question) || !plan.words.length
    return files.flatMap(({ r, from, to }) =>
      (r.book.marks ?? [])
        .filter((m) => within(r, m, from, to) && (m.note || m.quote))
        .map((mark) => {
          const body = (mark.note + ' ' + mark.quote).toLowerCase()
          const score =
            terms.filter((t) => body.includes(t)).length * 20 +
            traceScore(body.slice(0, 6000), plan).score +
            (mark.at.chapter === r.at.chapter ? 2 : 0) +
            (mark.pinned ? 1 : 0)
          return { mark, score }
        })
        .filter(({ score }) => broad || score > 3)
        .sort((a, b) => b.score - a.score || b.mark.id - a.mark.id)
        .slice(0, Math.max(1, Math.floor(5 / files.length)))
        .map(({ mark }) => noteSource(r.book, mark, terms)),
    )
  }
  async function lookup(name: string, args: Args, linkLimit = 8) {
    if (scope === 'none' || scope === 'selection') return { error: '当前范围不允许检索' }
    const targets = args.document === undefined ? files : files.filter((f) => f.id === args.document)
    if (!targets.length) return { error: '没有授权此文档' }
    const f = targets[0]
    const key = typeof args.query === 'string' ? args.query.trim().toLowerCase().slice(0, 80) : ''
    if (name === 'linked_notes' && allowNotes) {
      const origin = typeof args.source === 'number' ? noteSources.get(args.source) : undefined
      if (!origin) return { error: '请先查找笔记，再提供本轮返回的笔记 source 编号。' }
      graph ??= linkIndex(
        files.map(({ r, from, to }) => ({
          ...r.book,
          marks: (r.book.marks || []).filter((m) => within(r, m, from, to) && !!(m.note || m.quote)),
        })),
      )
      const results = []
      for (const [id, direction] of graph.get(origin)?.adjacent || []) {
        const node = graph.get(id)!
        if (!targets.some((t) => t.r.book.id === node.book.id)) continue
        results.push({
          ...noteSource(node.book, node.mark),
          direction: direction === 'both' ? '互相引用' : direction === 'out' ? '引用' : '被引用',
        })
        if (results.length === linkLimit) break
      }
      return results
    }
    if (name === 'list_notes' && allowNotes) {
      const terms = key.split(/\s+/)
      const quota = Math.floor(8 / targets.length)
      return targets.flatMap(({ r, from, to }) => {
        const matches = []
        for (const m of r.book.marks || []) {
          if (!within(r, m, from, to) || !(m.note || m.quote)) continue
          if (key) {
            const text = (m.note + '\n' + m.quote).toLowerCase()
            if (!terms.every((term) => text.includes(term))) continue
          }
          matches.push(noteSource(r.book, m, terms))
          if (matches.length === quota) break
        }
        return matches
      })
    }
    if (name === 'search_context') {
      if (!key) return { error: '请提供想要查找的事件或概念' }
      const plan = planTrace(key, '')
      const aliases = Array.isArray(args.terms)
        ? args.terms.filter((x): x is string => typeof x === 'string')
        : []
      const hits = []
      for (const file of targets) {
        const selected = await rankPassages({
          ...file,
          signal,
          plan,
          variants,
          aliases,
          limit: Math.floor(8 / targets.length),
        })
        for (const { chapter, at } of selected) {
          const body = await file.read(chapter)
          hits.push(file.add(chapter, body, Math.max(0, at - 120), 420, at))
        }
      }
      return hits.filter(Boolean)
    }
    if (name === 'search_text') {
      if (!key) return { error: '请给出原文关键词' }
      const hits = []
      for (const file of targets) {
        const quota = Math.floor(8 / targets.length)
        let found = 0
        for (let c = file.from; c <= file.to && found < quota; c++) {
          const body = await file.read(c)
          const lower = body.toLowerCase()
          let pos = lower.indexOf(key)
          for (let j = 0; j < 2 && pos >= 0 && found < quota; j++) {
            hits.push(file.add(c, body, Math.max(0, pos - 120), 420, pos))
            found++
            pos = lower.indexOf(key, pos + 300)
          }
          if ((c - file.from) % 12 === 11) await new Promise((resolve) => setTimeout(resolve, 0))
        }
      }
      return hits
    }
    const chapter = number(args.section, f.from + 1, f.to + 1) - 1
    if (chapter < 0) return { error: '章节或页码不在授权范围' }
    if (name === 'list_sections') return f.outline(chapter)
    if (name === 'read_section') {
      const body = await f.read(chapter)
      const start = number(args.start ?? 0, 0, body.length)
      if (start < 0) return { error: '起点超出长度', characters: body.length }
      return {
        characters: body.length,
        excerpts: [f.add(chapter, body, start, 1200), f.add(chapter, body, start + 1200, 1200)].filter(
          Boolean,
        ),
      }
    }
    return { error: '工具未开放' }
  }
  return { passages, initial, lookup, relatedNotes }
}

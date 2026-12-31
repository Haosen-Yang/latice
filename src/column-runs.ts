import { columnForOffset } from './reader-resume'
import { composing } from './keyboard'

// Long, flat text chapters can put thousands of paragraphs into one
// uninterruptible multicolumn layout. Separate the fragmentation contexts,
// retaining one continuous DOM text stream and the original chapter number.
// Keep tables, illustrations, section wrappers, publisher layout and vertical
// books in their original context.
export function columnRuns(html: string) {
  if (html.length < 75000) return html
  // cleanMarkup stores the EPUB body's language in a neutral wrapper.
  // Keep that language in every run, never duplicate an ID or a style.
  const lang = html.endsWith('</div>') ? /^<div lang="[a-z0-9-]+">/i.exec(html)?.[0] : undefined
  const body = lang ? html.slice(lang.length, -6) : html
  if (/<(?!\/?(?:p|h[1-6]|strong|span|em|b|i|a|sub|sup|small|u|ruby|rt|rp|br)\b)/i.test(body)) return html
  let start = 0
  const groups: string[] = []
  for (const end of body.matchAll(/<\/p>/gi)) {
    const index = end.index! + 4
    if (index - start < 12800 || body.length - index < 5200) continue
    groups.push(body.slice(start, index))
    start = index
  }
  if (!groups.length) return html
  groups.push(body.slice(start))
  return groups
    .map((block) => '<section data-column-run="">' + (lang ? lang + block + '</div>' : block) + '</section>')
    .join('')
}

// Preserve the original paragraph nodes, text offsets and fragmentation
// context. The hidden tail can be revealed without inserting a page break.
// A neutral wrapper is common in EPUBs, including our built-in books.
function paragraphs(article: HTMLElement) {
  if (!article.childElementCount) return
  let body = article
  while (body.childElementCount === 1 && body.firstElementChild?.matches('div,section')) {
    if (Array.from(body.childNodes).some((node) => node.nodeType === 3 && node.textContent?.trim())) return
    body = body.firstElementChild as HTMLElement
  }
  if (body.childElementCount < 3) return
  const blocks: HTMLElement[] = []
  for (const node of body.childNodes) {
    if (node.nodeType === 3 && !node.textContent?.trim()) continue
    if (!(node instanceof HTMLElement) || node.hidden || !node.matches('p,h1,h2,h3,h4,h5,h6')) return
    blocks.push(node)
  }
  return blocks
}

export function prepareColumns(
  flow: HTMLElement,
  canStage: boolean,
  redraw: () => void,
  moving: () => boolean,
  { progressive, resumeOffset }: { progressive?: boolean; resumeOffset?: number } = {},
) {
  const article = flow.firstElementChild
  if (!(article instanceof HTMLElement)) return
  const runs = article.firstElementChild?.hasAttribute('data-column-run')
    ? (Array.from(article.children) as HTMLElement[])
    : undefined
  // A font change can reuse the same run nodes. measure() replaces their
  // old margins before display, so the hidden tail can remain deferred.
  // A long chapter's first run alone can have dozens of pages. Reveal that
  // run by paragraph first, then retain its original boundaries and margins.
  const head = canStage && (runs || progressive) ? paragraphs(runs?.[0] ?? article) : undefined
  if (!runs && !head) return
  const groups = head ? (runs ? [...head, ...runs.slice(1)] : head) : runs!
  if (runs) article.dataset.columnRuns = ''
  let at = 0
  let frame = 0
  let timer = 0
  const gap = 32
  function boundary() {
    if (!head || at >= head.length) return at + 1
    // Keep the first shape pass small on a cold font cache. extendTo()
    // fills wider screens and later batches can afford a larger budget.
    let size = at ? 480 : 320
    let i = at
    while (i < head.length && (size > 0 || groups[i - 1].tagName !== 'P')) {
      size -= groups[i++].textContent?.length ?? 0
    }
    return i
  }
  function measure(from: number, to: number) {
    if (from === to) return
    for (let i = from; i < to; i++) groups[i].hidden = false
    if (!runs) return
    // The first head.length blocks share run zero. Compute the range of
    // affected runs and batch all layout reads before changing any margins.
    const offset = (head?.length ?? 1) - 1
    const first = Math.max(0, from - offset)
    const last = Math.max(1, to - offset)
    const pitch = flow.clientWidth + gap
    const margins = []
    for (let i = first; i < last; i++) {
      const pages = Math.max(1, Math.round((runs[i].scrollWidth + gap) / pitch))
      margins.push((pages - 1) * pitch + (i === runs.length - 1 ? 0 : gap))
    }
    for (let i = first; i < last; i++) {
      const right = margins[i - first] + 'px'
      if (runs[i].style.marginRight !== right) runs[i].style.marginRight = right
    }
  }
  function command(event: Event) {
    // A normal turn, or opening/dismissing the toolbar, doesn't need the
    // final page count. Seeking and saving explicitly request final geometry.
    if (event.target instanceof Element) {
      if (event.target.closest('[data-kind="reading-menu"],[data-kind="settings"],.study-side,.study-grip')) return
      if (event.type === 'pointerdown' && event.target.closest('.read-area')) return
    }
    if (event instanceof KeyboardEvent && composing(event)) return
    if (
      event instanceof KeyboardEvent &&
      [
        'ArrowLeft',
        'ArrowRight',
        ' ',
        'PageDown',
        'PageUp',
        '+',
        '=',
        '-',
        ',',
        'j',
        'J',
        'Escape',
        'Control',
        'Shift',
        'Meta',
        'Alt',
        't',
        'T',
      ].includes(event.key)
    )
      return
    finish()
  }
  function detach() {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    window.removeEventListener('pointerdown', command, true)
    window.removeEventListener('keydown', command, true)
    window.removeEventListener('wheel', command, true)
  }
  function finish() {
    if (at >= groups.length) return
    measure(at, groups.length)
    at = groups.length
    detach()
    redraw()
  }
  function schedule() {
    // Let the first page reach the compositor before shaping the next batch.
    frame = requestAnimationFrame(() => {
      clearTimeout(timer)
      timer = window.setTimeout(advance, 0)
    })
    // A backgrounded or power-limited WebView may skip multiple frames.
    // Yield between layout batches even when vsync delivery is throttled.
    timer = window.setTimeout(advance, 60)
  }
  function advance() {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    if (moving()) {
      timer = window.setTimeout(advance, 48)
      return
    }
    const end = boundary()
    if (end >= groups.length) return finish()
    measure(at, end)
    at = end
    schedule()
  }
  // An early turn may outrun idle layout. Extend only to its destination
  // and keep a guard page so the reader never lands on a partial column.
  function extendTo(page: number, pitch: number) {
    while (
      at < groups.length &&
      Math.round((flow.firstElementChild!.scrollWidth + gap) / pitch) - 1 <= page
    ) {
      const end = boundary()
      measure(at, end)
      at = end
    }
  }
  function ensurePage(page: number, pitch: number) {
    if (at >= groups.length) return
    extendTo(page, pitch)
    if (at >= groups.length) detach()
    redraw()
  }
  if (canStage) {
    if (resumeOffset === undefined) at = boundary()
    else {
      // Offsets count UTF-16 units in the unchanged article, including ruby.
      // Omitted whitespace between blocks can only reveal extra paragraphs.
      let remaining = resumeOffset + 320
      while (at < groups.length && remaining > 0) remaining -= groups[at++].textContent?.length ?? 0
    }
    for (let i = at; i < groups.length; i++) groups[i].hidden = true
    measure(0, at)
    // Reading innerWidth or any layout metric before hiding the tail would
    // force the browser to shape the whole chapter on this very first frame.
    if (at < groups.length && (head || resumeOffset !== undefined)) {
      const pitch = flow.clientWidth + gap
      const page = resumeOffset === undefined ? 0 : columnForOffset(flow, resumeOffset, pitch)
      if (page === undefined || page < 0) {
        // A stale offset must fall back to its original percentage against
        // the full chapter, never a percentage of the temporary prefix.
        measure(at, groups.length)
        at = groups.length
      } else extendTo(page, pitch)
    }
  } else {
    measure(0, groups.length)
    at = groups.length
  }
  if (at < groups.length) {
    schedule()
    // A command that needs chapter geometry always sees exact page counts.
    window.addEventListener('pointerdown', command, true)
    window.addEventListener('keydown', command, true)
    window.addEventListener('wheel', command, true)
  }
  return {
    finish,
    ensurePage,
    pending: () => at < groups.length,
    refresh: () => {
      if (runs) measure(0, at)
    },
    dispose: () => {
      detach()
      for (let i = at; i < groups.length; i++) groups[i].hidden = false
      delete article.dataset.columnRuns
    },
  }
}

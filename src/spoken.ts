/** Short utterances let the listener skip by sentence even when a voice has no boundary events. */
export type Line = { text: string; range?: (offset?: number, end?: number) => Range }

export function lines(text: string, rangeAt?: (start: number, end: number) => Range): Line[] {
  const result: Line[] = []
  const stops = /[。？！!?]+[”’」』"']*|[.]+[”’"']*(?=\s|$)|\n+/gu
  let start = 0
  const part = (end: number) => {
    const raw = text.slice(start, end)
    const trimmed = raw.trim()
    if (trimmed) {
      const a = start + raw.indexOf(trimmed)
      result.push({
        text: trimmed,
        range: rangeAt && ((start = 0, end = trimmed.length) => rangeAt(a + start, a + end)),
      })
    }
    start = end
  }
  const split = (end: number) => {
    while (end > start + 135) {
      let cut = start + 135
      while (cut > start + 65 && !/[\s，、,；;：:]/.test(text[cut - 1])) cut--
      if (cut === start + 65) cut = start + 135
      if (/[\uDC00-\uDFFF]/.test(text[cut])) cut++
      part(cut)
    }
    part(end)
  }
  for (const stop of text.matchAll(stops)) split(stop.index! + stop[0].length)
  split(text.length)
  return result
}

// Keep inline emphasis inside each sentence. Ranges point to the rendered text
// without ever inserting markup into the book or moving the user's selection.
export function fromArticle(article: Element) {
  const result: Line[] = []
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let block: Element | null = null
  let spans: { node: Text; start: number }[] = []
  let text = ''
  const flush = () => {
    if (!text) return
    const nodes = spans
    const nodeAt = (i: number) => {
      let lo = 0,
        hi = nodes.length
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1
        if (nodes[mid].start <= i) lo = mid
        else hi = mid
      }
      return nodes[lo]
    }
    const parts = lines(text, (start, end) => {
      const a = nodeAt(start),
        b = nodeAt(end - 1)
      const range = new Range()
      range.setStart(a.node, start - a.start)
      range.setEnd(b.node, end - b.start)
      return range
    })
    for (const line of parts) result.push(line)
    spans = []
    text = ''
  }
  let node
  while ((node = walker.nextNode())) {
    if (node.nodeName === 'BR') flush()
    if (
      !(node instanceof Text) ||
      !node.length ||
      node.parentElement?.closest('rt,rp,script,style,template,[hidden],[aria-hidden="true"]')
    )
      continue
    const parent = node.parentElement!.closest(
      'p,h1,h2,h3,h4,h5,h6,li,td,th,pre,div,blockquote,dt,dd,figcaption,section',
    )
    if (parent !== block) {
      flush()
      block = parent
    }
    spans.push({ node, start: text.length })
    text += node.data
  }
  flush()
  return result
}

// A column reader scrolls its flow, not the outer area. Test against
// the trailing rectangle so a sentence crossing the page boundary is kept.
function beforeScreen(area: HTMLElement) {
  const flow = area.querySelector<HTMLElement>(':scope > .flow[data-pages="true"]')
  if (flow && !flow.dataset.vertical) {
    if (Math.abs(flow.scrollLeft) < 2) return
    const box = flow.getBoundingClientRect()
    return flow.dataset.reverse === 'true'
      ? (r: DOMRect) => r.left >= box.right - 1
      : (r: DOMRect) => r.right <= box.left + 1
  }
  const scroller = flow ?? area
  if (scroller.scrollTop < 2) return
  const edge = scroller.getBoundingClientRect().top + 8
  return (r: DOMRect) => r.bottom <= edge
}
export function firstVisible(list: Line[], area: HTMLElement) {
  const earlier = beforeScreen(area)
  if (!list.length || !earlier) return 0
  let lo = 0,
    hi = list.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const range = list[mid].range!()
    const boxes = range.getClientRects()
    if (earlier(boxes[boxes.length - 1] ?? range.getBoundingClientRect())) lo = mid + 1
    else hi = mid
  }
  return lo
}
export function visibleOffset(line: Line, area: HTMLElement) {
  const earlier = beforeScreen(area)
  if (
    !earlier ||
    !line.range ||
    !earlier(line.range().getClientRects()[0] ?? line.range().getBoundingClientRect())
  )
    return 0
  let lo = 0,
    hi = line.text.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const range = line.range(mid, mid + 1)
    if (earlier(range.getClientRects()[0] ?? range.getBoundingClientRect())) lo = mid + 1
    else hi = mid
  }
  return safeOffset(line.text, lo)
}

export function safeOffset(text: string, offset: number) {
  if (!Number.isInteger(offset) || offset <= 0 || offset >= text.length) return 0
  return /[\udc00-\udfff]/.test(text[offset]) ? offset - 1 : offset
}

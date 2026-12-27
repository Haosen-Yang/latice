// Long, flat text chapters can put thousands of paragraphs into one
// uninterruptible multicolumn layout. Separate the fragmentation contexts,
// retaining one continuous DOM text stream and the original chapter number.
// Keep tables, illustrations, section wrappers, publisher layout and vertical
// books in their original context.
export function columnRuns(html: string) {
  if (
    html.length < 75000 ||
    /<(?!\/?(?:p|h[1-6]|strong|span|em|b|i|a|sub|sup|small|u|ruby|rt|rp|br)\b)/i.test(html)
  )
    return html
  let start = 0
  const groups: string[] = []
  for (const end of html.matchAll(/<\/p>/gi)) {
    const index = end.index! + 4
    if (index - start < 12800 || html.length - index < 5200) continue
    groups.push(html.slice(start, index))
    start = index
  }
  if (!groups.length) return html
  groups.push(html.slice(start))
  return groups.map((block) => '<section data-column-run="">' + block + '</section>').join('')
}

export function prepareColumns(
  flow: HTMLElement,
  startAtTop: boolean,
  redraw: () => void,
  moving: () => boolean,
) {
  const article = flow.firstElementChild
  if (!(article instanceof HTMLElement) || !article.firstElementChild?.hasAttribute('data-column-run')) return
  const groups = Array.from(article.children) as HTMLElement[]
  article.dataset.columnRuns = ''
  let at = 0
  let frame = 0
  let timer = 0
  const gap = 32
  function measure(from: number, to: number) {
    if (from === to) return
    for (let i = from; i < to; i++) groups[i].hidden = false
    const pitch = flow.clientWidth + gap
    const margins = []
    for (let i = from; i < to; i++) {
      const pages = Math.max(1, Math.round((groups[i].scrollWidth + gap) / pitch))
      margins.push((pages - 1) * pitch + (i === groups.length - 1 ? 0 : gap))
    }
    for (let i = from; i < to; i++) {
      const right = margins[i - from] + 'px'
      if (groups[i].style.marginRight !== right) groups[i].style.marginRight = right
    }
  }
  function command(event: Event) {
    // A turn within the measured first batch must never synchronously
    // paginate the rest of the book. Non-reading commands need the total.
    if (event.type === 'pointerdown' && event.target instanceof Element && event.target.closest('.read-area'))
      return
    if (
      event instanceof KeyboardEvent &&
      ['ArrowLeft', 'ArrowRight', ' ', 'PageDown', 'PageUp'].includes(event.key)
    )
      return
    finish()
  }
  function detach() {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    window.removeEventListener('pointerdown', command, true)
    window.removeEventListener('keydown', command, true)
    window.removeEventListener('wheel', finish, true)
  }
  function finish() {
    if (at >= groups.length) return
    measure(at, groups.length)
    at = groups.length
    detach()
    redraw()
  }
  function schedule() {
    frame = requestAnimationFrame(advance)
    // A backgrounded or power-limited WebView may skip multiple frames.
    // Yield between layout batches even when vsync delivery is throttled.
    timer = window.setTimeout(advance, 22)
  }
  function advance() {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    if (moving()) {
      timer = window.setTimeout(advance, 48)
      return
    }
    if (at + 1 >= groups.length) return finish()
    measure(at, at + 1)
    at++
    schedule()
  }
  if (startAtTop && !groups[0].style.marginRight) {
    for (let i = 1; i < groups.length; i++) groups[i].hidden = true
    measure(0, 1)
    at = 1
    schedule()
    // A command that needs chapter geometry always sees exact page counts.
    window.addEventListener('pointerdown', command, true)
    window.addEventListener('keydown', command, true)
    window.addEventListener('wheel', finish, true)
  } else {
    measure(0, groups.length)
    at = groups.length
  }
  return {
    finish,
    pending: () => at < groups.length,
    refresh: () => measure(0, at),
    dispose: () => {
      detach()
      delete article.dataset.columnRuns
    },
  }
}

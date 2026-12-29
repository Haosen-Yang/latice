import './motion.css'

const reduce = matchMedia('(prefers-reduced-motion: reduce)')

// Never make a reader wait for a transition. Input goes straight to the live UI.
function present(layer: HTMLElement, duration: number) {
  layer.setAttribute('aria-hidden', 'true')
  document.body.appendChild(layer)
  const finish = () => {
    window.clearTimeout(timer)
    layer.remove()
    removeEventListener('pointerdown', finish, true)
    removeEventListener('keydown', finish, true)
    removeEventListener('wheel', finish, true)
    reduce.removeEventListener('change', finish)
  }
  const timer = window.setTimeout(finish, duration + 100)
  addEventListener('pointerdown', finish, true)
  addEventListener('keydown', finish, true)
  addEventListener('wheel', finish, true)
  reduce.addEventListener('change', finish)
}

function duplicateCover(source: HTMLElement) {
  const cover = source.cloneNode(true) as HTMLElement
  const poster = source.closest<HTMLElement>('.book-feature[data-excerpt]')
  if (poster) {
    cover.classList.add('open-excerpt')
    for (const text of poster.querySelectorAll('.title-excerpt, .feature-name')) {
      const label = text.cloneNode(true) as HTMLElement
      if (label.matches('.title-excerpt')) label.style.fontSize = getComputedStyle(text).fontSize
      if (poster.closest('.app[data-label="false"]')) label.querySelector('span')?.remove()
      cover.appendChild(label)
    }
  }
  return cover
}
export function openVolume(source: HTMLElement, paper: string) {
  if (reduce.matches || document.hidden) return
  const r = source.getBoundingClientRect()
  if (!r.width || r.bottom <= 0 || r.top >= innerHeight) return
  const layer = document.createElement('div')
  layer.className = 'book-transition'
  layer.style.backgroundColor = paper
  const book = document.createElement('div')
  const cover = duplicateCover(source)
  const scale = Math.max(1, Math.min((innerWidth * 0.7) / r.width, (innerHeight * 0.72) / r.height))
  book.className = 'opening-volume'
  Object.assign(book.style, {
    left: r.x + 'px',
    top: r.y + 'px',
    width: r.width + 'px',
    height: r.height + 'px',
  })
  book.style.setProperty('--shift-x', innerWidth / 2 - r.x - r.width / 2 + 'px')
  book.style.setProperty('--shift-y', innerHeight / 2 - r.y - r.height / 2 + 'px')
  book.style.setProperty('--scale', String(scale))
  book.appendChild(cover)
  layer.appendChild(book)
  present(layer, 520)
}

export type BookArrival = { covered: Promise<void>; mounted: (pdf: boolean) => void; stop: () => void }
let active: BookArrival | undefined
let openingTicket = 1

function liftOnDevice(
  host: NonNullable<Window['LaticeReading']>,
  rect: DOMRect | undefined,
  paper: string,
  speed: number,
) {
  const ticket = ++openingTicket
  const w = Math.max(1, innerWidth),
    h = Math.max(1, innerHeight)
  host.beginBook!(
    ticket,
    parseInt(paper.slice(1), 16),
    (rect?.left ?? 0) / w,
    (rect?.top ?? 0) / h,
    (rect?.width ?? 0) / w,
    (rect?.height ?? 0) / h,
    Math.round(152 + Math.max(0, Math.min(340, speed)) * 0.32),
  )
  let uncover!: () => void
  const covered = new Promise<void>((done) => {
    uncover = done
  })
  const lift = window.setTimeout(uncover, rect ? 104 : 55)
  let frame = 0,
    limit = 0
  let finished = false
  function complete(painted: boolean) {
    if (finished) return
    finished = true
    clearTimeout(lift)
    uncover()
    clearTimeout(limit)
    cancelAnimationFrame(frame)
    document.removeEventListener('visibilitychange', stop)
    document.removeEventListener('latice-cancel-book', cancelOpening)
    document.removeEventListener('latice-pdf-ready', ready)
    window.removeEventListener('pointerdown', stop, true)
    window.removeEventListener('keydown', stop, true)
    window.removeEventListener('resize', rotate)
    reduce.removeEventListener('change', stop)
    if (active?.stop === stop) active = undefined
    host.finishBook!(ticket, painted)
  }
  function rotate() {
    if (Math.abs(innerWidth - w) > 32) stop()
  }
  function stop() {
    complete(false)
  }
  function cancelOpening(event: Event) {
    if ((event as CustomEvent<number>).detail !== ticket) return
    // Back cancels parsing, or exits the mounted reader if the first PDF
    // canvas is still painting. The ticket above excludes stale callbacks.
    window.laticeSystemBack?.()
    stop()
  }
  function ready() {
    if (!finished && !frame) frame = requestAnimationFrame(() => complete(true))
  }
  document.addEventListener('visibilitychange', stop)
  document.addEventListener('latice-cancel-book', cancelOpening)
  window.addEventListener('resize', rotate)
  window.addEventListener('pointerdown', stop, true)
  window.addEventListener('keydown', stop, true)
  reduce.addEventListener('change', stop)
  active = {
    stop,
    covered,
    mounted(pdf) {
      if (finished) return
      if (pdf && !document.querySelector('.moyu-pdf-page canvas')) {
        document.addEventListener('latice-pdf-ready', ready, { once: true })
        limit = window.setTimeout(ready, 1050)
      } else {
        void document.fonts.ready.then(ready)
        limit = window.setTimeout(ready, 110)
      }
    },
  }
  return active
}

// Start from the tapped cover while the document is being parsed. The two
// animations are joined at the first painted page, not by a guessed load time.
export function beginBook(
  cover: HTMLElement | null | undefined,
  paper: string,
  speed = 215,
): BookArrival | undefined {
  active?.stop()
  if (reduce.matches || document.hidden) return
  const source = cover?.isConnected ? cover : undefined
  const rect = source?.getBoundingClientRect()
  const hasCover =
    source && rect && rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight
  const host = window.LaticeReading
  if (
    import.meta.env.MODE === 'android' &&
    host?.beginBook &&
    host.finishBook &&
    /^#[\da-f]{6}$/i.test(paper)
  )
    return liftOnDevice(host, hasCover ? rect : undefined, paper, speed)
  const stage = document.createElement('div')
  stage.className = 'phone-opening'
  stage.setAttribute('aria-hidden', 'true')
  const sheet = document.createElement('div')
  sheet.className = 'arrival-paper'
  sheet.style.background = paper
  stage.append(sheet)
  let jacket: HTMLElement | undefined
  let book: HTMLElement | undefined
  let leaf: HTMLElement | undefined
  let from = ''
  const duration = 180 + Math.max(0, Math.min(340, speed)) * 0.28
  if (hasCover) {
    book = document.createElement('div')
    book.className = 'opening-volume'
    jacket = duplicateCover(source)
    // One hinge for the cover and its translucent flyleaf. Constrain the
    // magnification of small thumbnails, especially those in list view.
    leaf = document.createElement('div')
    leaf.className = 'opening-leaf'
    leaf.style.backgroundColor = paper
    const scale = Math.min(3.6, (innerWidth * 0.88) / rect.width, (innerHeight * 0.79) / rect.height)
    // Raster at the final size. The first frame uses the inverse transform
    // to sit exactly on the shelf, without scaling a low-res label up later.
    const dx = (rect.left + rect.width / 2 - innerWidth / 2) / scale
    const dy = (rect.top + rect.height / 2 - innerHeight / 2) / scale
    from = 'translate3d(' + dx + 'px,' + dy + 'px,0) scale(' + 1 / scale + ')'
    Object.assign(book.style, {
      zoom: String(scale),
      left: 'calc(50% - ' + rect.width / 2 + 'px)',
      top: 'calc(50% - ' + rect.height / 2 + 'px)',
      width: rect.width + 'px',
      height: rect.height + 'px',
      perspective: rect.width * 3.7 + 'px',
    })
    book.append(leaf, jacket)
    stage.appendChild(book)
  }
  document.body.append(stage)
  let stopped = false,
    mounted = false,
    started = false
  let resolveCovered!: () => void
  const covered = new Promise<void>((resolve) => {
    resolveCovered = resolve
  })
  const fade = sheet.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: hasCover ? 78 : 48,
    easing: 'ease-out',
    fill: 'both',
  })
  book?.animate([{ transform: from }, { transform: 'none' }], {
    duration: duration + 32,
    easing: 'cubic-bezier(.18,.68,.24,1)',
    fill: 'both',
  })
  const protect = window.setTimeout(clean, 3500)
  let frame = 0,
    readyTimer = 0
  function clean() {
    if (stopped) return
    stopped = true
    resolveCovered()
    clearTimeout(protect)
    clearTimeout(readyTimer)
    cancelAnimationFrame(frame)
    document.removeEventListener('latice-pdf-ready', painted)
    document.removeEventListener('visibilitychange', clean)
    window.removeEventListener('resize', clean)
    window.removeEventListener('pointerdown', clean, true)
    window.removeEventListener('keydown', clean, true)
    window.removeEventListener('wheel', clean, true)
    reduce.removeEventListener('change', clean)
    stage.remove()
    if (active?.stop === clean) active = undefined
  }
  function painted() {
    if (stopped || started || !mounted) return
    started = true
    clearTimeout(readyTimer)
    // The reader has its final layout. Let it paint behind the cover and
    // overlap the end of the lift with the turn, even on a warm re-open.
    frame = requestAnimationFrame(turn)
  }
  function turn() {
    if (stopped) return
    if (!jacket || !leaf) {
      sheet.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 112,
        easing: 'ease-out',
        fill: 'both',
      }).onfinish = clean
      return
    }
    // Only the two leaves move. Text stays at its final pixel coordinates.
    const hinge = 'cubic-bezier(.33,.04,.51,1)'
    jacket.animate(
      [
        { transform: 'rotateY(0deg)', opacity: 1 },
        { transform: 'rotateY(-61deg)', opacity: 1, offset: 0.5 },
        { transform: 'rotateY(-94deg)', opacity: 0, offset: 0.78 },
        { transform: 'rotateY(-122deg)', opacity: 0 },
      ],
      { duration, easing: hinge, fill: 'both' },
    )
    sheet.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: duration * 0.9,
      easing: 'cubic-bezier(.45,.04,.29,1)',
      fill: 'both',
    })
    leaf.animate(
      [
        { transform: 'rotateY(0deg)', opacity: 1 },
        { transform: 'rotateY(-56deg)', opacity: 0.97, offset: 0.4 },
        { transform: 'rotateY(-104deg)', opacity: 0.8, offset: 0.72 },
        { transform: 'rotateY(-144deg)', opacity: 0 },
      ],
      { duration, delay: 24, easing: hinge, fill: 'both' },
    ).onfinish = clean
  }
  fade.onfinish = () => resolveCovered()
  // If the WebView is backgrounded, release even when animations are suspended.
  document.addEventListener('visibilitychange', clean)
  window.addEventListener('resize', clean)
  window.addEventListener('pointerdown', clean, true)
  window.addEventListener('wheel', clean, { capture: true, passive: true })
  window.addEventListener('keydown', clean, true)
  reduce.addEventListener('change', clean)
  active = {
    stop: clean,
    covered,
    mounted(pdf) {
      if (stopped) return
      mounted = true
      if (pdf && !document.querySelector('.moyu-pdf-page canvas')) {
        document.addEventListener('latice-pdf-ready', painted, { once: true })
        readyTimer = window.setTimeout(painted, 950)
      } else {
        // Wait only for glyphs already requested by the first visible page.
        readyTimer = window.setTimeout(painted, 96)
        frame = requestAnimationFrame(() => {
          void document.fonts.ready.then(painted)
        })
      }
    },
  }
  return active
}
export function endBookMotion() {
  active?.stop()
}

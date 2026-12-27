import { installLaunch } from './launch'
import { primeGlyphs } from './prime-glyphs'

// Paint the brand before evaluating the reader, index or document parsers.
const root = document.documentElement
root.dataset.system = 'android'
if (window.LaticeReading?.lowMemory?.()) root.dataset.limited = '1'
let pressureTimer = 0
window.addEventListener('latice-memory-pressure', () => {
  root.dataset.limited = '1'
  clearTimeout(pressureTimer)
  pressureTimer = window.setTimeout(() => {
    if (!window.LaticeReading?.lowMemory?.()) delete root.dataset.limited
  }, 45000)
})
const saved = localStorage.getItem('moyu-night')
const dark = saved === null ? matchMedia('(prefers-color-scheme: dark)').matches : saved === 'true'
root.dataset.mode = dark ? 'dark' : 'light'
root.style.background = dark ? '#09090a' : '#fff'

// Decode the shelf artwork in parallel with the very small launch bundle.
function stored(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}') || {}
  } catch {
    return {}
  }
}
const design = stored('moyu-design')
if (design.covers !== 'modern') {
  const art = new Image()
  art.decoding = 'async'
  art.src =
    design.covers === 'classic' || (design.style === 'ink' && design.covers !== 'edition')
      ? '/covers.png'
      : '/editions.png'
  void art.decode().catch(() => {})
}
const fonts = document.createElement('link')
fonts.rel = 'stylesheet'
fonts.href = '/fonts/faces.css'
fonts.onload = () => {
  const reading = stored('moyu-pref')
  if (reading.font && reading.font !== '思源宋体') return
  const weight = reading.weight || 400,
    size = reading.size || 20
  const chinese = Array.from(new Set([weight, 600]), (n) =>
    document.fonts.load(n + ' ' + size + 'px "Noto Serif SC"', '书'),
  )
  const preload = Promise.all(chinese)
  void preload.catch(() => {})
  if (root.dataset.limited || !window.requestIdleCallback || !root.hasAttribute('data-prepared-books')) return
  if (reading.latin && reading.latin !== 'Source Serif 4') return
  const last = stored('moyu-last-section')
  // Don't open any user file on launch. For returning readers we prepare
  // only a known sample if it still starts at its first chapter.
  if (last.id && (!/^classic-\d+$/.test(last.id) || last.chapter)) return
  const warm = new AbortController()
  const stop = () => warm.abort()
  document.addEventListener('pointerdown', stop, { once: true })
  const latin = [weight, 700].map((n) => document.fonts.load(n + ' ' + size + 'px "Source Serif 4"', 'a'))
  void Promise.all([fetch('/books/openings.json').then((response) => response.json()), preload, ...latin])
    .then(([openings]) => {
      const glyphs = openings[last.id || 'classic-25192']
      if (!glyphs || warm.signal.aborted) return
      const font =
        weight +
        ' ' +
        size +
        'px "Source Serif 4","Noto Serif SC","Latice Han Serif","Latice Han Extended",system-ui,sans-serif'
      return primeGlyphs(glyphs, font, reading.letter ?? 0.5, warm.signal, true)
    })
    .catch(() => {}) // Preview only. The normal book load still reports errors.
    .finally(() => document.removeEventListener('pointerdown', stop))
}
document.head.appendChild(fonts)

const load = () => {
  void import('./main')
    .then(() => {
      root.style.background = ''
    })
    .catch(() => {
      const reload = document.createElement('button')
      reload.textContent = window.LaticeReading?.retryLabel?.() || '加载失败，点此重试'
      reload.onclick = () => location.reload()
      document.getElementById('root')!.appendChild(reload)
    })
}
// Back may arrive before the full reading controls module has loaded.
window.laticeSystemBack = () => {
  const launch = document.querySelector('.launch')
  if (!launch) return false
  launch.dispatchEvent(new Event('cancel'))
  return true
}
installLaunch(() => ({ launch: 'system', reopen: false }), load)

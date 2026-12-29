import { installLaunch } from './launch'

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
const dark = saved === null
  ? window.LaticeReading?.systemDark?.() ?? matchMedia('(prefers-color-scheme: dark)').matches
  : saved === 'true'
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
// Register available UI faces now. Actual reading fonts and chapter shaping
// are scheduled together for the visible book after the shelf is uncovered.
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
      document.dispatchEvent(new Event('latice-shelf-ready'))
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

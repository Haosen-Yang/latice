import sign from './latice.svg?raw'
import word from './latice-type.svg?raw'
import './launch.css'

const androidLaunch = import.meta.env.MODE === 'android'
let ready = !androidLaunch
let usedNativeIntro = false
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
type EndReason = 'done' | 'background' | 'skip'
let dismiss: ((reason: EndReason) => void) | undefined

function play(preview: boolean, ended?: (reason: EndReason) => void, startShelf?: () => void) {
  dismiss?.('skip')
  const layer: HTMLElement = document.createElement(preview ? 'dialog' : 'div')
  layer.className = 'launch'
  if (preview) layer.setAttribute('aria-label', 'latice 启动动画预览')
  else layer.setAttribute('aria-hidden', 'true')
  const host = window.LaticeReading
  const native =
    androidLaunch && !preview && !ready && !usedNativeIntro && !!host?.beginIntro && !!host.endIntro
  let elapsed = 0
  if (native) {
    usedNativeIntro = true
    elapsed = Number(host.beginIntro!(document.documentElement.dataset.mode === 'dark')) || 0
    layer.dataset.native = 'true'
  }
  const mark = native
    ? ''
    : androidLaunch
      ? '<div class="launch-book"><div class="launch-wing">' +
        sign +
        '</div><div class="launch-wing">' +
        sign +
        '</div></div>'
      : sign
  if (!native)
    layer.innerHTML =
      '<div class="latice-lockup">' + mark + '<div class="latice-name">' + word + '</div></div>'
  document.body.appendChild(layer)
  const modal = layer instanceof HTMLDialogElement ? layer : null
  modal?.showModal()

  let frame = 0
  let watchdog = 0
  let settle = 0
  let played = false
  const reveal = () => {
    if (!played || !(ready || preview)) return
    if (native) finish('done')
    else layer.dataset.reveal = 'true'
  }
  if (androidLaunch) document.addEventListener('latice-shelf-ready', reveal)
  const skip = () => {
    if (androidLaunch && !preview && !ready) {
      // A very early tap should show the library as soon as it is ready.
      // Keep the mark on screen until then, including on a cold WebView.
      played = true
      startShelf?.()
      return
    }
    finish('skip')
  }
  layer.addEventListener('cancel', skip, { once: true })
  const hidden = () => {
    if (document.hidden) finish('background')
  }
  const endedAnimation = (event: AnimationEvent) => {
    if (event.target === layer && event.animationName === (androidLaunch ? 'phone-reveal' : 'latice-reveal'))
      finish('done')
  }
  function finish(reason: EndReason) {
    if (dismiss !== finish) return
    dismiss = undefined
    cancelAnimationFrame(frame)
    clearTimeout(watchdog)
    clearTimeout(settle)
    document.removeEventListener('latice-shelf-ready', reveal)
    window.removeEventListener('pointerdown', skip, true)
    window.removeEventListener('keydown', skip, true)
    window.removeEventListener('wheel', skip, true)
    document.removeEventListener('visibilitychange', hidden)
    reduced.removeEventListener('change', skip)
    if (native) host!.endIntro!(reason === 'done')
    modal?.close()
    layer.remove()
    ended?.(reason)
  }
  dismiss = finish
  window.addEventListener('pointerdown', skip, true)
  window.addEventListener('keydown', skip, true)
  window.addEventListener('wheel', skip, { capture: true, passive: true })
  document.addEventListener('visibilitychange', hidden)
  reduced.addEventListener('change', skip)
  layer.addEventListener('animationend', endedAnimation)
  if (native) {
    // The platform draws its own leaves. Keep this transparent input target
    // above the library until both the native turn and shelf are ready.
    layer.dataset.playing = 'true'
    settle = window.setTimeout(
      () => {
        played = true
        reveal()
      },
      Math.max(0, 610 - elapsed),
    )
    watchdog = window.setTimeout(() => finish('done'), 4000)
    return
  }
  // Start only after a visible still frame has reached the compositor. A slow first
  // render cannot consume the animation while scripts and the library are loading.
  frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      if (document.hidden) {
        finish('background')
        return
      }
      layer.dataset.playing = 'true'
      if (androidLaunch) {
        settle = window.setTimeout(() => {
          played = true
          reveal()
        }, 620)
      }
      watchdog = window.setTimeout(() => finish('done'), 4200)
    })
  })
}

export function previewLaunch() {
  play(true)
}

export function installLaunch(settings: () => { launch?: string; reopen?: boolean }, boot?: () => void) {
  let bootTimer = 0
  const opened = (event: AnimationEvent) => {
    if (event.animationName === 'launch-leaf') startShelf()
  }
  const startShelf = () => {
    if (!boot) return
    clearTimeout(bootTimer)
    document.removeEventListener('animationend', opened)
    boot()
    boot = undefined
  }
  const quick = ['note', 'ink', 'marks', 'ai', 'stats'].includes(
    new URLSearchParams(location.search).get('quick') || '',
  )
  document.addEventListener(
    'latice-shelf-ready',
    () => {
      ready = true
    },
    { once: true },
  )
  let pending = !quick
  let leftAt: number | undefined
  function onHide() {
    leftAt ??= Date.now()
    dismiss?.('background')
  }
  function onShow(event?: Event) {
    if (document.hidden) return
    const options = settings()
    const restored = event?.type === 'pageshow' && (event as PageTransitionEvent).persisted
    const returning = restored || (leftAt !== undefined && Date.now() - leftAt >= 15000)
    leftAt = undefined
    if (!pending && !(returning && options.reopen !== false && !quick)) return
    pending = false
    const choice = options.launch || 'system'
    if (choice === 'off' || (choice !== 'always' && reduced.matches)) return
    if (document.querySelector('.reader,dialog[open],.shelf-search') || dismiss) return
    play(
      false,
      (reason) => {
        startShelf()
        pending = !androidLaunch && reason === 'background'
      },
      startShelf,
    )
  }
  document.addEventListener('visibilitychange', (e) => (document.hidden ? onHide() : onShow(e)))
  window.addEventListener('pagehide', onHide)
  window.addEventListener('pageshow', onShow)
  onShow()
  if (
    androidLaunch &&
    !usedNativeIntro &&
    (window.LaticeReading as { rememberAppearance?: unknown } | undefined)?.rememberAppearance
  )
    window.LaticeReading?.endIntro?.(false)
  // Keep module evaluation and the shelf's first layout out of the fold.
  // The tail of the animation already holds on the wordmark. A skip or
  // background transition starts the library immediately.
  if (boot && document.querySelector('.launch-book')) {
    document.addEventListener('animationend', opened)
    bootTimer = window.setTimeout(startShelf, 565)
  } else startShelf()
}

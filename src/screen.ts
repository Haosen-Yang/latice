import { useEffect, useLayoutEffect, useState } from 'react'
import { appleDevice } from './platform'
import { android } from './android'
import { editing } from './keyboard'
import { readJson } from './library'

export function useMedia(query: string) {
  const [media] = useState(() => window.matchMedia(query))
  const [matches, set] = useState(media.matches)
  useEffect(() => {
    const sync = () => set(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [media])
  return matches
}

export function tintBrowserBar(paper?: string) {
  const bar = document.querySelector('meta[name="theme-color"]')
  const root = document.documentElement
  // The default light shelf uses #fff. Always send its full RGB value back
  // to Android when leaving a tinted or dark page.
  const color = (paper || getComputedStyle(root).getPropertyValue('--bg').trim()).replace(
    /^#([a-f\d])([a-f\d])([a-f\d])$/i,
    '#$1$1$2$2$3$3',
  )
  bar?.setAttribute('content', color)
  if (import.meta.env.MODE === 'android' && window.LaticeReading?.tint) {
    const rgb = color.match(/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/)
    if (rgb) window.LaticeReading.tint((+rgb[1] << 16) | (+rgb[2] << 8) | +rgb[3])
    else if (/^#[a-f\d]{6}$/i.test(color)) window.LaticeReading.tint(parseInt(color.slice(1), 16))
  }
}

// Previous releases stored a boolean. Keep an explicit light/dark choice until reset.
export function useDisplayMode(style: string) {
  const browserDark = useMedia('(prefers-color-scheme: dark)')
  // Some WebViews report the host's fixed light theme even when Android
  // is dark. Use the same system setting as the native launch surface.
  const [deviceDark, setDeviceDark] = useState(() => android ? window.LaticeReading?.systemDark?.() : undefined)
  useLayoutEffect(() => {
    if (!android || !window.LaticeReading?.systemDark) return
    const sync = () => setDeviceDark(window.LaticeReading?.systemDark?.())
    sync()
    window.addEventListener('latice-color-scheme', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.removeEventListener('latice-color-scheme', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])
  const [choice, choose] = useState<boolean | null>(() => readJson('moyu-night', null))
  const dark = choice ?? deviceDark ?? browserDark
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.mode = dark ? 'dark' : 'light'
    tintBrowserBar(document.querySelector<HTMLElement>('.reader')?.style.backgroundColor)
  }, [dark, style])
  const night = (value: boolean | null) => {
    choose(value)
    if (value === null) localStorage.removeItem('moyu-night')
    else localStorage.setItem('moyu-night', JSON.stringify(value))
  }
  return { dark, night, automatic: choice === null }
}

// WebView may resize the layout viewport with the IME or leave the layout
// intact and shrink just the visible viewport. Never subtract an inset twice.
export function useKeyboardArea() {
  useLayoutEffect(() => {
    const vv = window.visualViewport
    if (!vv || (!android && !appleDevice)) return
    const root = document.documentElement
    let width = innerWidth,
      resting = innerHeight,
      frame = 0
    function clear() {
      if (!root.hasAttribute('data-keyboard')) return
      root.removeAttribute('data-keyboard')
      root.style.removeProperty('--key-top')
      root.style.removeProperty('--key-height')
    }
    const sync = () => {
      frame = 0
      const focused = editing(document.activeElement)
      if (Math.abs(innerWidth - width) > 24) {
        // A rotation or split-screen resize invalidates the previous height.
        width = innerWidth
        resting = innerHeight
      }
      if (!focused || innerHeight >= resting) resting = innerHeight
      const resized = android && focused && resting - innerHeight > 95
      const covered = innerHeight - vv.height > 85 && (focused || appleDevice)
      if (Math.abs(vv.scale - 1) > 0.02 || !(resized || covered)) return clear()
      root.toggleAttribute('data-keyboard', true)
      root.style.setProperty('--key-top', Math.max(0, Math.round(vv.offsetTop)) + 'px')
      root.style.setProperty('--key-height', Math.round(Math.min(vv.height, innerHeight)) + 'px')
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync)
    }
    const listeners: [EventTarget, string][] = [
      [vv, 'resize'],
      [vv, 'scroll'],
      [window, 'resize'],
      [document, 'focusin'],
      [document, 'focusout'],
    ]
    sync()
    for (const [target, event] of listeners) target.addEventListener(event, schedule)
    return () => {
      cancelAnimationFrame(frame)
      for (const [target, event] of listeners) target.removeEventListener(event, schedule)
      clear()
    }
  }, [])
}

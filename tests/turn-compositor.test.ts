import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageMotion, releasedPage, releaseVelocity, sampleSwipe } from '../src/page-turn'
import { turnProgress, turnVelocity } from '../src/turn-compositor'
import type { Prefs } from '../src/Panels'

const prefs = { turnSpeed: 215, turnEffect: 'slide' } as Prefs
const pitch = 348

function screen(reverse = false) {
  vi.stubGlobal('window', { setTimeout: () => 1 })
  vi.stubGlobal('document', { hidden: false })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const queue = vi.fn(() => 5)
  vi.stubGlobal('requestAnimationFrame', queue)
  function play() {
    return { currentTime: 0, cancel: vi.fn(), onfinish: null as null | (() => void) }
  }
  const page = vi.fn((_keys: Keyframe[], _options: KeyframeAnimationOptions) => play())
  const seam = vi.fn((_keys: Keyframe[], _options: KeyframeAnimationOptions) => play())
  const article = {
    tagName: 'ARTICLE',
    style: { clipPath: '' },
    hasAttribute: vi.fn(() => false),
    animate: page,
  }
  const edge = { hidden: true, style: {}, dataset: { paper: 'slide' }, animate: seam }
  const flow = {
    ownerDocument: { documentElement: { dataset: {} } },
    dataset: { pages: 'true', reverse: String(reverse) },
    scrollLeft: 0,
    style: { removeProperty() {} },
    firstElementChild: article,
    nextElementSibling: edge,
  } as unknown as HTMLElement
  return { flow, article, page, edge, seam, queue, motion: new PageMotion() }
}

afterEach(() => vi.unstubAllGlobals())

describe('翻页触摸历史', () => {
  it('不逐帧过桥，松手时只将合格横划交给 Android 匹配', () => {
    const pageVelocity = vi.fn(() => 0.83)
    vi.stubGlobal('window', { innerWidth: 360, LaticeReading: { pageVelocity } })
    const swipe = { down: 100, time: 100, lastX: 200, speed: 0 }
    for (let i = 1; i <= 8; i++) sampleSwipe(swipe, 200 - 3 * i, 100 + 9 * i)
    expect(releaseVelocity(swipe, 176, 179, 0, 0)).toBe(0)
    expect(releaseVelocity(swipe, 176, 179, 24, 70)).toBe(0)
    expect(pageVelocity).not.toHaveBeenCalled()
    expect(releaseVelocity(swipe, 176, 179, 24, 1)).toBe(0.83)
    expect(pageVelocity).toHaveBeenCalledExactlyOnceWith(24, 79, 360, swipe.speed)
  })

  it('抬手前最后一帧折返时优先跟手，旧版桥接仍可使用触摸速度', () => {
    const swipe = { down: 100, time: 234, lastX: 80, speed: 1.1 }
    vi.stubGlobal('window', { innerWidth: 360, LaticeReading: { pageVelocity: () => 1.2 } })
    expect(releaseVelocity(swipe, 96, 234, 90, 0)).toBe(0)
    expect(releaseVelocity(swipe, 96, 250, 90, 0)).toBe(-1)
    vi.stubGlobal('window', {})
    expect(releaseVelocity(swipe, 96, 256, 90, 0)).toBe(-1)
  })

  it('网页漏采最后一段轻扫时保留原生速度，真正停顿时不再续冲', () => {
    const pageVelocity = vi.fn(() => 0.85)
    vi.stubGlobal('window', { innerWidth: 360, LaticeReading: { pageVelocity } })
    const swipe = { down: 100, time: 165, lastX: 181, speed: -0.9 }
    expect(releaseVelocity(swipe, 176, 260, 24, 0)).toBe(0.85)
    expect(pageVelocity).toHaveBeenCalledExactlyOnceWith(24, 160, 360, 0)
    vi.stubGlobal('window', {})
    expect(releaseVelocity(swipe, 176, 260, 24, 0)).toBe(0)
  })

  it.each([1, -1])('两次网页采样之间折返时以手指实际减速为准，方向 %d', (sign) => {
    vi.stubGlobal('window', { innerWidth: 360, LaticeReading: { pageVelocity: () => -0.8 * sign } })
    const swipe = { down: 100, time: 148, lastX: 180, speed: 0.94 * sign }
    // The DOM coalesced a brief excursion and return to the same point.
    const v = releaseVelocity(swipe, 180, 180, 45 * sign, 0)
    expect(releasedPage(45 * sign, 0, v, 360)).toBe(0)
    // An explicit new movement in UP supersedes the last tracked MOVE.
    const renewed = releaseVelocity(swipe, 180 - 16 * sign, 165, 61 * sign, 0)
    expect(releasedPage(61 * sign, 0, renewed, 360)).toBe(sign)
  })
})

describe('横排合成动画', () => {
  it.each([1, -1])('翻到章节中段仍只绘制相邻两页，方向 %d', (sign) => {
    const { flow, motion, article, page, queue } = screen(sign < 0)
    const p = { ...prefs, reverseSwipe: sign < 0 }
    const from = sign * pitch * 38
    const to = sign * pitch * 39
    flow.scrollLeft = from
    motion.travel(flow, 'scrollLeft', to, p, 0, pitch)
    const left = Math.min(from, to) - 2
    const right = -Math.max(from, to) - 2
    expect(article.style.clipPath).toBe('inset(-3px ' + right + 'px -3px ' + left + 'px)')
    page.mock.results[0].value.onfinish()
    expect(article.style.clipPath).toBe('')
    motion.travel(flow, 'scrollLeft', 0, p, 0, pitch)
    expect(page).toHaveBeenCalledOnce()
    expect(queue).toHaveBeenCalledOnce()
    motion.stop()
  })

  it('淡化的暗处只换一次页，最后再恢复批注图层', () => {
    const { flow, motion, page, queue } = screen()
    Object.defineProperty(flow, 'animate', { value: page })
    const settled = vi.fn()
    const unlisten = motion.onRest(settled)
    motion.travel(flow, 'scrollLeft', pitch, { ...prefs, turnEffect: 'fade' }, 0, pitch)
    expect(flow.scrollLeft).toBe(0)
    expect(page.mock.calls[0][1].duration).toBe(prefs.turnSpeed * 0.4)
    const dimmed = page.mock.results[0].value.onfinish
    dimmed()
    expect(flow.scrollLeft).toBe(pitch)
    expect(settled).not.toHaveBeenCalled()
    dimmed()
    expect(page).toHaveBeenCalledTimes(2)
    page.mock.results[1].value.onfinish()
    expect(settled).toHaveBeenCalledOnce()
    expect(queue).not.toHaveBeenCalled()
    unlisten()
    motion.travel(flow, 'scrollLeft', 0, { ...prefs, turnEffect: 'fade' }, 0, pitch)
    motion.stop()
    expect(flow.scrollLeft).toBe(0)
    expect(settled).toHaveBeenCalledOnce()
  })

  it('在淡出时按住并回退，取消过的换页回调不会再翻到下一页', () => {
    const { flow, motion, page } = screen()
    Object.defineProperty(flow, 'animate', { value: page })
    const fading = { ...prefs, turnEffect: 'fade' }
    motion.travel(flow, 'scrollLeft', pitch, fading, 0, pitch)
    const dimmed = page.mock.results[0].value.onfinish
    page.mock.results[0].value.currentTime = prefs.turnSpeed * 0.2
    motion.hold(flow, fading, pitch)
    expect(Number(flow.style.opacity)).toBeCloseTo(0.59)
    motion.travel(flow, 'scrollLeft', 0, fading, 0, pitch)
    dimmed()
    expect(page).toHaveBeenCalledTimes(2)
    expect(flow.scrollLeft).toBe(0)
    expect(page.mock.calls[1][0][0].opacity).toBeCloseTo(0.59)
    page.mock.results[1].value.onfinish()
    expect(motion.moving).toBe(false)
  })

  it.each([false, true])('正文与页缝共用一条曲线，不逐帧写滚动位置，逆序 %s', (reverse) => {
    const { flow, motion, page, edge, seam, queue } = screen(reverse)
    const to = reverse ? -pitch : pitch
    motion.travel(flow, 'scrollLeft', to, { ...prefs, reverseSwipe: reverse }, 0, pitch)
    expect(page).toHaveBeenCalledOnce()
    expect(page.mock.calls[0][0][0].transform).toContain(to + 'px')
    expect(seam.mock.calls[0][1]).toEqual(page.mock.calls[0][1])
    const frames = seam.mock.calls[0][0]
    expect(frames[0].opacity).toBe('0')
    expect(frames.at(-1)!.opacity).toBe('0')
    expect(frames[4].opacity).toBe('1')
    expect(frames[4].transform).toContain('translate3d(0px')
    expect(queue).not.toHaveBeenCalled()
    expect(flow.scrollLeft).toBe(to)
    expect(motion.moving).toBe(true)
    page.mock.results[0].value.onfinish()
    expect(motion.moving).toBe(false)
    expect(edge.hidden).toBe(true)
    expect(flow.scrollLeft).toBe(to)
    expect(seam.mock.results[0].value.cancel).toHaveBeenCalledOnce()
  })

  it('途中再次落指按可见画面接管，取消老动画不得抢走新落点', () => {
    const { flow, motion, page, queue } = screen()
    motion.travel(flow, 'scrollLeft', pitch, prefs, 0, pitch)
    const first = page.mock.results[0].value
    const stale = first.onfinish
    first.currentTime = prefs.turnSpeed / 2
    motion.hold(flow, prefs, pitch)
    const caught = pitch * turnProgress(0.5, 1.84)
    expect(flow.scrollLeft).toBeCloseTo(caught)
    expect(first.cancel).toHaveBeenCalledOnce()
    motion.drag(flow, -60, prefs, 1, 6, pitch)
    motion.travel(flow, 'scrollLeft', 0, prefs, -0.9, pitch)
    expect(queue).toHaveBeenCalledOnce()
    expect(page.mock.calls[1][0][0].transform).toContain(String(60 - caught))
    stale()
    expect(motion.moving).toBe(true)
    page.mock.results[1].value.onfinish()
    expect(motion.moving).toBe(false)
    expect(flow.scrollLeft).toBe(0)
  })

  it('相邻页快速连点接力，反向时制动，后台中断仍落在最后指定页', () => {
    const { flow, motion, page, seam } = screen()
    motion.travel(flow, 'scrollLeft', pitch, prefs, 0, pitch)
    page.mock.results[0].value.currentTime = prefs.turnSpeed / 4
    motion.travel(flow, 'scrollLeft', 2 * pitch, prefs, 0, pitch)
    const next = page.mock.calls[1]
    const span = (2 - turnProgress(0.25, 1.84)) * pitch
    const slope = (turnVelocity(0.25, 1.84) * pitch) / span
    expect(Number(next[1].easing!.split(',')[1])).toBeCloseTo(slope / 3)
    expect(seam.mock.calls[1][0][1].offset).toBeGreaterThan(0)
    page.mock.results[1].value.currentTime = prefs.turnSpeed * 0.8
    motion.travel(flow, 'scrollLeft', 0, prefs, 0, pitch)
    expect(Number(page.mock.calls[2][1].easing!.split(',')[1])).toBeCloseTo(0.46 / 3)
    motion.stop()
    expect(flow.scrollLeft).toBe(0)
    expect(motion.moving).toBe(false)
  })

  it('分批排版的超长章节继续使用裁剪视口，不创建超宽动画图层', () => {
    const { article, flow, motion, page, queue } = screen()
    article.hasAttribute.mockReturnValue(true)
    motion.travel(flow, 'scrollLeft', pitch, prefs, 0, pitch)
    expect(page).not.toHaveBeenCalled()
    expect(queue).toHaveBeenCalledOnce()
    motion.stop()
    expect(flow.scrollLeft).toBe(pitch)
  })
})

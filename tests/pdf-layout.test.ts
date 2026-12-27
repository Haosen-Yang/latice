import { expect, it } from 'vitest'
import { columnBox, gutter, margins, pageBox } from '../src/pdf/layout'
it('裁边保留安全边距，封面、全页扫描与空白保留原比例', () => {
  const raster = new Uint8ClampedArray(200 * 300 * 4).fill(255)
  const scan = () => margins(raster, 200, 300)
  expect(scan()).toEqual(pageBox)
  for (let y = 45; y < 270; y++) for (let x = 24; x < 180; x++) raster[(200 * y + x) * 4] = 0
  const b = scan()
  expect(b.x).toBeCloseTo(0.093)
  expect(b.y).toBeCloseTo(0.123)
  expect(b.width).toBeCloseTo(0.834)
  expect(b.height).toBeCloseTo(0.804)
  raster[0] = 0
  expect(scan()).toEqual(b)
  for (let y = 10; y < 290; y++) raster[200 * y * 4] = 0
  expect(scan().x).toBe(0)
  raster.fill(30)
  expect(scan()).toEqual(pageBox)
})
it('裁边后每栏重叠，覆盖所有文字，切回原页不改变坐标', () => {
  const box = { x: 0.1, y: 0.2, width: 0.75, height: 0.63 }
  const a = columnBox(box, 'left'),
    b = columnBox(box, 'right')
  expect(a.x).toBe(box.x)
  expect(a.x + a.width).toBeGreaterThan(b.x)
  expect(b.x + b.width).toBeCloseTo(box.width + box.x)
  expect(columnBox(box, undefined)).toBe(box)
})
it('分析非对称双栏，不因跨栏页眉或一张空白页偏移分栏', () => {
  const raster = new Uint8ClampedArray(200 * 300 * 4).fill(255)
  const analyse = () => gutter(raster, 200, 300, pageBox)
  expect(analyse()).toBe(0.5)
  for (let y = 15; y < 270; y += 6)
    for (let x = 20; x < 180; x++) if (x < 104 || x >= 116 || y < 35) raster[(200 * y + x) * 4] = 0
  const split = analyse()
  expect(split).toBeCloseTo(0.55)
  expect(columnBox(pageBox, 'left', split).width).toBeCloseTo(0.59)
  expect(columnBox(pageBox, 'right', split).x).toBeCloseTo(0.51)
})

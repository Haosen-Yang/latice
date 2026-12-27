import { describe, expect, it } from 'vitest'
import { validPhotos } from '../src/notes/photo-data'

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8m8AAAAASUVORK5CYII='

describe('离线笔记图片', () => {
  it('校验备份中图片的实际尺寸', () => {
    const data = atob(png.split(',')[1])
    const resized = (width: number) =>
      'data:image/png;base64,' +
      btoa(data.slice(0, 18) + String.fromCharCode(width >> 8, width & 255) + data.slice(20))
    expect(validPhotos([resized(1801)])).toBe(false)
    expect(validPhotos([resized(0)])).toBe(false)
    expect(validPhotos(['data:image/jpeg;base64,' + btoa('\xff\xd8\xff\xe0\x00\x00\xff\xd9')])).toBe(false)
  })

  it('兼容旧版笔记，最多 6 张', () => {
    expect(validPhotos(undefined)).toBe(true)
    expect(validPhotos([])).toBe(true)
    expect(validPhotos(Array(6).fill(png))).toBe(true)
    expect(validPhotos(Array(7).fill(png))).toBe(false)
  })

  it('拒绝外链、伪装的 SVG、损坏的文件头和超限数据', () => {
    for (const value of [
      null,
      1,
      'https://example.org/1.png',
      'data:image/svg+xml;base64,PHN2Zy8+',
      'data:image/jpeg;base64,PHN2Zy8+',
      'data:image/png;base64,PHN2Zy8+',
      'data:image/png;base64,????',
      png.replace('png', 'jpeg'),
      png.slice(0, -4),
      png + 'A'.repeat(1400000),
    ])
      expect(validPhotos([value])).toBe(false)
    expect(validPhotos(png)).toBe(false)
  })
})

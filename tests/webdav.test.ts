import { describe, expect, it } from 'vitest'
import { mergeProgress, readPairing, pairingURL, directory, defaultDav } from '../src/webdav'
const id = 'a'.repeat(32)
const old = { progress: { chapter: 1, ratio: 0, percent: 0.05 }, updatedAt: 5, dirty: true }
const current = { progress: { chapter: 2, ratio: 0.5, percent: 0.17 }, updatedAt: 8 }
describe('进度文件', () => {
  it('配对只带目录和空间编号，拒绝夹带凭据', () => {
    const config = { space: id, url: defaultDav, user: 'reader@invalid', password: 'example-password' }
    const code = pairingURL(config)
    expect(readPairing(code)).toEqual({ space: id, url: defaultDav })
    const other = { space: id, url: 'https://example.org/dav/%E4%B9%A6/' }
    expect(readPairing(pairingURL(other))).toEqual(other)
    expect(readPairing('latice://sync#v1.' + id + '.' + encodeURIComponent(defaultDav))).toEqual({
      space: id,
      url: defaultDav,
    })
    expect(code).not.toContain('reader')
    expect(code).not.toContain('password')
    for (const url of [
      'http://bad.invalid/',
      'https://x:y@bad.invalid/',
      'https://example.org/?secret=value',
    ])
      expect(() => directory(url)).toThrow()
    expect(() => readPairing('latice://sync#other')).toThrow()
  })
  it('旧离线副本不能覆盖新进度，加入时优先取回云端', () => {
    expect(mergeProgress({ a: old }, { a: current })).toEqual({ combined: { a: current }, push: false })
    expect(mergeProgress({ a: { ...old, updatedAt: 100 } }, { a: current }, true).combined.a).toEqual(current)
  })
  it('同版本可向前翻回并上传，只写入位置', () => {
    const dirty = { ...old, updatedAt: current.updatedAt }
    const sync = mergeProgress({ a: dirty }, { a: current, b: current })
    expect(sync.push).toBe(true)
    expect(sync.combined.b).toEqual(current)
    expect(sync.combined.a.progress).toEqual(old.progress)
    expect(sync.combined.a.updatedAt).toBeGreaterThan(current.updatedAt)
    expect(sync.combined.a).not.toHaveProperty('dirty')
  })
  it('只同步可选的原文字符偏移，保留旧版百分比，不带书中文字', () => {
    const upload = (textOffset: number) => {
      const progress = { ...old.progress, textOffset, quote: '不上传', title: '不上传' }
      return mergeProgress({ a: { ...old, progress } }, {}).combined.a.progress
    }
    expect(upload(3714)).toEqual({ ...old.progress, textOffset: 3714 })
    expect(upload(-1)).toEqual(old.progress)
    expect(upload(1.3)).toEqual(old.progress)
  })
})

import { describe, expect, it } from 'vitest'
import { catalogFields, emptyCatalog, sameAsset } from '../src/transfer/mirror-store'
import { chunkSize } from '../src/transfer/vault'

const hash = 'a'.repeat(64)
const asset = { size: 17, parts: [hash] }
const valid = {
  books: { [hash]: { info: asset, source: { size: chunkSize + 1, parts: [hash, hash] } } },
  notes: { 'notebook#1': asset, 'classic-25192#54': asset, [hash+'#34']: asset },
  prefs: { global: asset, [hash]: asset },
}

describe('WebDAV 版本目录', () => {
  it('识别独立的源文件、书签、手写笔记与每本书的设置', () => {
    expect(catalogFields(valid)).toEqual(valid)
    expect(catalogFields(emptyCatalog())).toEqual(emptyCatalog())
  })
  it('拒绝可疑路径、错误的资源类型与不完整的分块', () => {
    for (const malformed of [
      { ...valid, notes: { '../note': asset } },
      { ...valid, books: { notebook: valid.books[hash] } },
      { ...valid, prefs: { api: asset } },
      { ...valid, notes: { 'notebook#42': { size: chunkSize+1, parts:[hash] } } },
      { ...valid, notes: { 'notebook#42': { size: 3, parts:['https://invalid.test'] } } },
    ]) expect(() => catalogFields(malformed)).toThrow()
  })
  it('不把未知数据重新发布到网盘', () => {
    const incoming = { ...valid, password: 'secret', prefs: { ...valid.prefs, global: { ...asset, text:'not a setting' } } }
    expect(catalogFields(incoming)).toEqual(valid)
  })
  it('比较所有块和总长度，不混淆前缀相同的文件', () => {
    expect(sameAsset(asset, { ...asset })).toBe(true)
    expect(sameAsset(asset, { ...asset, size:22 })).toBe(false)
    expect(sameAsset(valid.books[hash].source, { size:chunkSize+1, parts:[hash,'b'.repeat(64)] })).toBe(false)
  })
})

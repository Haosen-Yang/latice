// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import rawOffsets from '../scripts/shanhai-offsets.json'
import type { OldOffsets } from '../src/formats/common'
import { indexText, markTarget, resumeEdition } from '../src/page-anchors'
import { mergeProgress } from '../src/webdav'

const offsets = rawOffsets as OldOffsets
const at = (chapter: number, textOffset: number) => ({ chapter, textOffset, ratio: 0.25, percent: 0.15 })

describe('《山海经》校订本定位', () => {
  it('保留重复句的正确出现次序，转换后再次打开或同步不会再换算', () => {
    const first = resumeEdition(at(0, 150), offsets)
    const second = resumeEdition(at(0, 347), offsets)
    expect(first.textOffset).toBe(140)
    expect(second.textOffset).toBe(330)
    expect(resumeEdition(second, offsets)).toBe(second)
    const cloud = mergeProgress({ book: { progress: second, updatedAt: 0, dirty: true } }, {}).combined.book
      .progress
    expect(cloud).toEqual(second)
    expect(resumeEdition(cloud, offsets)).toBe(cloud)
  })
  it('兼容多字描述替换为扩展汉字，原摘录和笔记保持不变', () => {
    const old = Object.freeze({ at: at(0, 0), note: '原有笔记', quote: '【上鹿下旨】', offset: 120 })
    const match = markTarget(old, offsets)!
    const body = document.createElement('article')
    body.textContent = '山'.repeat(114) + '𪊨之水出焉' + old.quote
    expect(indexText(body)(match.quote, match.offset, match.mappedEnd)?.toString()).toBe('𪊨')
    expect(old.quote).toBe('【上鹿下旨】')
    expect(old.note).toBe('原有笔记')
  })
  it('书签跟随挪到另一篇的段落，两处重复排印也都能找回', () => {
    expect(markTarget({ at: at(12, 550), offset: 641, quote: '' }, offsets)).toMatchObject({
      chapter: 13,
      offset: 762,
      pageAnchor: true,
    })
    expect(resumeEdition(at(11, 175), offsets)).toMatchObject({ chapter: 12, textOffset: 573 })
    expect(resumeEdition(at(12, 13), offsets)).toMatchObject({ chapter: 11, textOffset: 693 })
    expect(resumeEdition(at(4, 1883), offsets).textOffset).toBe(1795)
    expect(resumeEdition(at(4, 1949), offsets).textOffset).toBe(1795)
  })
  it('新划线、全文命中、其他图书和无字符位置的进度均保留原值', () => {
    const hit = { at: at(0, 286), offset: 347, quote: '其名曰' }
    expect(markTarget(hit)?.offset).toBe(347)
    expect(markTarget({ ...hit, at: { ...hit.at, edition: 2 } }, offsets)?.offset).toBe(347)
    expect(resumeEdition(hit.at)).toBe(hit.at)
    const bare = { chapter: 2, ratio: 0.4, percent: 0.2 }
    expect(resumeEdition(bare, offsets)).toBe(bare)
  })
})

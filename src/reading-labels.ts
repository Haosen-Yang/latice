import { uiText } from './i18n'

// Translate app-generated counters only. A book or chapter title can itself
// be a word in the interface dictionary (for example “今天” or “首页”).
export function readingNumber(value: number | string, paged: boolean) {
  return uiText(paged ? '第 {n} 页' : '第 {n} 章').replace('{n}', String(value))
}

export function sectionLabel(
  title: string | undefined,
  automatic: boolean | undefined,
  chapter: number,
  paged: boolean,
) {
  if (title && !automatic) return title
  if (automatic && title === '正文') return uiText('正文')
  if (automatic && !paged && title) return uiText('第 {n} 节').replace('{n}', String(chapter + 1))
  return readingNumber(chapter + 1, paged)
}

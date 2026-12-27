import type { Entry } from './review'
import { noteTags } from './review'
import { linkIndex, contentForSearch } from './link-index'
import type { Book } from '../library'
import { taskCounts } from './writingText'

export type Lens = 'photo' | 'pen' | 'task' | 'linked' | 'recent' | 'pin'
export type Rule = { name: string; query: string; types: Lens[] }
export const ruleKey = 'latice-smart-notebooks'
export function savedRules(): Rule[] {
  return JSON.parse(localStorage.getItem(ruleKey) ?? '[]')
}

function lens(mark: Entry['mark'], type: Lens, linked: boolean, now: number) {
  switch (type) {
    case 'photo':
      return !!(mark.photos?.length || mark.sheets?.some((s) => s.photo))
    case 'pen':
      return !!mark.ink?.length
    case 'pin':
      return !!mark.pinned
    case 'linked':
      return linked
    case 'recent':
      return (mark.modifiedAt || mark.id) >= now - 7 * 86400000
    case 'task': {
      const task = taskCounts(mark.note)
      return task.done < task.total
    }
  }
}

export function smartMatches(entries: Entry[], books: readonly Book[], rule: Rule, now = Date.now()) {
  const terms = rule.query.trim().normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean)
  const index = rule.types.includes('linked') ? linkIndex(books) : undefined
  return entries.filter(({ key, mark, book }) => {
    if (!rule.types.every((type) => lens(mark, type, !!index?.get(key)?.adjacent.size, now))) return false
    if (!terms.length) return true
    const content =
      [book.title, book.author].join('\n').normalize('NFKC').toLowerCase() + '\n' + contentForSearch(mark)
    const tags = noteTags(mark.note)
    return terms.every((term) =>
      /^[#＃]/.test(term) ? tags.includes(term.slice(1)) : content.includes(term),
    )
  })
}

// A dictionary page is indexed by the first scalar of a word. A single
// lookup reads at most six pairs of small, local files inside a worker.
export type WindowText = { selection: string; before: string; after: string }
export type Word = { term: string; head: string; sounds: string[]; senses: string[]; inferred?: boolean }
export type WordResult = { target: string; entry?: Word; single?: Word; partial?: boolean }
export type WordRequest = WindowText & { target: string; seq: number }
type Dictionary = Record<string, string[]>
const pages = new Map<number, Promise<[Dictionary, Dictionary]>>()
const isHan = (text: string) => /^\p{Script=Han}+$/u.test(text)

export function around(root: HTMLElement | null, offset: number | undefined, selection: string): WindowText {
  const alone = { selection, before: '', after: '' }
  if (!root || offset === undefined || selection.length > 32 || !isHan(selection)) return alone
  const text = (root.querySelector('.moyu-pdf-text') ?? root).textContent ?? ''
  if (!text.startsWith(selection, offset)) return alone
  return {
    selection,
    before: text.slice(Math.max(0, offset - 18), offset).match(/\p{Script=Han}+$/u)?.[0] || '',
    after:
      text.slice(offset + selection.length, offset + selection.length + 18).match(/^\p{Script=Han}+/u)?.[0] ||
      '',
  }
}

function page(glyph: string) {
  const id = glyph.codePointAt(0)! % 128
  let value = pages.get(id)
  async function read(prefix: string): Promise<Dictionary> {
    const response = await fetch('/hanzi/words/' + prefix + id + '.json')
    if (!response.ok) throw new Error('离线词表未能读取')
    return response.json()
  }
  if (value) pages.delete(id)
  else
    value = Promise.all([read(''), read('p')]).catch((err) => {
      pages.delete(id)
      throw err
    })
  if (pages.size >= 10) pages.delete(pages.keys().next().value!)
  pages.set(id, value)
  return value
}

export function candidates({ selection, before, after }: WindowText, target: string) {
  const terms = new Set<string>()
  const exact = Array.from(selection)
  if (!selection.includes(target)) return [target]
  if (isHan(selection) && exact.length > 1 && exact.length <= 18) terms.add(selection)
  const local = before + selection + after
  const focus = before.length + selection.indexOf(target)
  const left = Array.from(local.slice(0, focus).match(/\p{Script=Han}+$/u)?.[0] || '').slice(-5)
  const right = Array.from(local.slice(focus).match(/^\p{Script=Han}+/u)?.[0] || '').slice(0, 6)
  const all = [...left, ...right]
  // Only contiguous words containing the selected glyph, longest first.
  for (let width = Math.min(all.length, 6); width >= 2; width--) {
    for (
      let start = Math.min(left.length, all.length - width);
      start >= 0 && start + width > left.length;
      start--
    ) {
      terms.add(all.slice(start, start + width).join(''))
    }
  }
  terms.add(target)
  return Array.from(terms)
}

export async function lookupWords(
  text: WindowText,
  target: string,
  transcribe: (term: string) => string,
): Promise<WordResult> {
  const terms = candidates(text, target)
  const plain = text.selection
  const pairs = new Map<string, [Dictionary, Dictionary]>()
  const initials = new Set(terms.map((term) => String.fromCodePoint(term.codePointAt(0)!)))
  await Promise.all(
    Array.from(initials, async (glyph) => {
      pairs.set(glyph, await page(glyph))
    }),
  )
  function resolve(term: string, literal = false): Word | undefined {
    const [dictionary, reading] = pairs.get(String.fromCodePoint(term.codePointAt(0)!))!
    const [head, ...senses] = dictionary[term] ?? []
    const sounds = reading[term] ?? []
    if (!literal && !senses.length && !sounds.length) return
    if (!sounds.length && term !== target) {
      const sound = transcribe(term)
      if (sound && !/\p{Script=Han}/u.test(sound))
        return { term, head: head || term, senses, sounds: [sound], inferred: true }
    }
    return { term, head: head || term, senses, sounds }
  }
  const single = resolve(target)
  for (const word of terms) {
    if (word === target) continue
    const entry = resolve(word)
    if (entry) return { target, entry, single }
  }
  // A selected phrase may have no article. Never invent a gloss, or a
  // pronunciation for an unrecognised ancient or supplementary-plane glyph.
  const entry =
    terms[0] === plain && plain !== target && Array.from(plain).length <= 12
      ? resolve(plain, true)
      : undefined
  return { target, entry: entry?.sounds.length ? entry : undefined, single }
}

import type { Article } from './paragraphs'

// The stored document remains plain text. Newlines separate runs when there
// is text on both sides of a picture; empty gaps consume no character.
export type Run = { text: string; offset: number; row: number; count: number }
export function textRuns({ note, photos = [], photoLines }: Article) {
  const rows = note ? note.split('\n') : []
  let at = 0,
    offset = 0
  return Array.from({ length: photos.length + 1 }, (_, i): Run => {
    const row = at
    at = Math.max(
      row,
      Math.min(rows.length, i === photos.length ? rows.length : (photoLines?.[i] ?? rows.length)),
    )
    const text = rows.slice(row, at).join('\n')
    const run = { text, row, offset: Math.min(note.length, offset), count: at - row }
    if (at > row) offset += text.length + 1
    return run
  })
}

export function atOffset(runs: Run[], position: number) {
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]
    if (run.count && position <= run.offset + run.text.length) return i
  }
  return runs.length - 1
}

function lines(text: string) {
  return text ? text.split('\n') : []
}
export function editRun(article: Article, runs: Run[], index: number, text: string) {
  const body = lines(article.note)
  const { row, count } = runs[index]
  const added = lines(text)
  const delta = added.length - count
  return {
    note: [...body.slice(0, row), ...added, ...body.slice(row + count)].join('\n'),
    photoLines: runs.slice(1).map((run, i) => run.row + (i >= index ? delta : 0)),
  }
}

export function insertInRun(article: Article, index: number, at: number, added: string[]) {
  const runs = textRuns(article)
  const run = runs[index]
  const here = Math.min(at, run.text.length)
  const before = run.text.slice(0, here),
    after = run.text.slice(here)
  const split = !!before && !!after && !before.endsWith('\n') && !after.startsWith('\n')
  const row = run.row + lines(before).length - Number(before.endsWith('\n'))
  const next = editRun(article, runs, index, split ? before + '\n' + after : run.text)
  const photos = article.photos?.slice() || []
  photos.splice(index, 0, ...added)
  next.photoLines.splice(index, 0, ...added.map(() => row))
  const sizes = article.photoSizes?.slice()
  sizes?.splice(index, 0, ...added.map(() => 100))
  return { ...next, photos, photoSizes: sizes }
}

export function moveImage(article: Article, index: number, row: number, slot: number) {
  const photos = article.photos!.slice()
  const photoLines = textRuns(article)
    .slice(1)
    .map((r) => r.row)
  const [photo] = photos.splice(index, 1)
  photoLines.splice(index, 1)
  const to = slot - Number(index < slot)
  photos.splice(to, 0, photo)
  photoLines.splice(to, 0, row)
  const sizes = article.photoSizes?.slice()
  if (sizes) sizes.splice(to, 0, ...sizes.splice(index, 1))
  return { photos, photoLines, photoSizes: sizes }
}

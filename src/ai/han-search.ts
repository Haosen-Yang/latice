type Pair = readonly [string, number]

// Use the same bundled dictionary as the reader, on a few query terms.
// Neither an entire chapter nor a user dictionary ever leaves the device.
// We search both spellings in the original text to preserve quote offsets.
function convert(words: string[], signal: AbortSignal) {
  return new Promise<string[][]>((resolve) => {
    if (!words.length || typeof Worker === 'undefined' || signal.aborted) return resolve([])
    let worker: Worker
    try {
      worker = new Worker(new URL('../han-convert.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      return resolve([])
    }
    const outputs: string[][] = []
    const finish = () => {
      clearTimeout(timer)
      worker.terminate()
      signal.removeEventListener('abort', finish)
      resolve(outputs)
    }
    const timer = setTimeout(finish, 3500)
    worker.onerror = () => finish()
    worker.onmessage = (e) => {
      const forms = (e.data.text as string).split('\n')
      if (forms.length === words.length) outputs.push(forms)
      if (outputs.length === 2) finish()
    }
    signal.addEventListener('abort', finish, { once: true })
    const text = words.join('\n')
    worker.postMessage({ text, target: 'cn' })
    worker.postMessage({ text, target: 'tw' })
  })
}

export function expandedWords(terms: Pair[], forms: string[][]) {
  const deduped = new Map(terms)
  terms.forEach(([, weight], i) => {
    for (const row of forms) {
      const term = row[i]
      if (term) deduped.set(term, Math.max(weight, deduped.get(term) ?? 0))
    }
  })
  return [...deduped]
}

// A single book group can reuse variants while we handle the question.
// This cache exists only as long as the scope-bound corpus object.
export function localVariants(signal: AbortSignal) {
  const forms = new Map<string, string[]>()
  return async (terms: Pair[]) => {
    const missing = terms
      .map(([word]) => word)
      .filter((word) => /\p{Script=Han}/u.test(word) && !word.includes('\n') && !forms.has(word))
    if (missing.length) {
      const rows = await convert(missing, signal)
      signal.throwIfAborted()
      missing.forEach((term, i) =>
        forms.set(
          term,
          rows.map((row) => row[i]),
        ),
      )
    }
    return expandedWords(
      terms,
      [0, 1].map((i) => terms.map(([term]) => forms.get(term)?.[i] || term)),
    )
  }
}

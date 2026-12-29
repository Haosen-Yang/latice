// Only remember glyphs that actually reached the font engine. A cancelled
// idle job can be resumed on tap. Never retain the book text or its order.
const warm = new Map<string, Set<string>>();

// Layout of an entire CJK chapter can otherwise make thousands of first-use
// glyph lookups in one frame. Shape unique characters in small tasks during
// the cover lift. The real article remains the sole source of pagination.
export async function primeGlyphs(
  html: string,
  font: string,
  spacing: number,
  signal: AbortSignal,
  mode: "idle" | "preview" | "full" = "full",
) {
  if (signal.aborted || document.hidden || html.length < 500) return;
  const idle = mode === "idle";
  const preview = mode === "preview";
  const text = html
    .slice(0, preview ? 1800 : idle ? 32000 : 15000)
    .replace(/<[^>]*>/g, "");
  const chars = [
    ...new Set(text.match(/[\u3000-\u9fff\uf900-\ufaff\u{20000}-\u{323af}]/gu)),
  ];
  if (chars.length < 100) return;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return;
  ctx.font = font;
  ctx.letterSpacing = spacing + "px";
  // Budget both individual tasks and total work between paints. During cold
  // GPU startup the first paint can itself take a while. Keep that delay off
  // the book's critical path by also allowing progress on a short timer.
  const limited = document.documentElement.dataset.limited;
  const face = ctx.font + "/" + spacing;
  const seen = warm.get(face) ?? new Set<string>();
  warm.delete(face);
  if (seen.size > (limited ? 1800 : 6000)) seen.clear();
  warm.set(face, seen);
  if (warm.size > (limited ? 1 : 3)) warm.delete(warm.keys().next().value!);
  const pending = chars.filter((c) => !seen.has(c));
  if (!pending.length) return;
  const end = Math.min(pending.length, limited ? 1600 : idle ? 3200 : 1800);
  // Bound time as well as glyph count on slow font engines. The caller
  // starts the cover in parallel and can cancel at any point.
  // Do not spend more time pre-shaping glyphs than the cover takes to lift.
  // On a slow device, prioritise the first viewport over the end of the chapter.
  const cutoff = idle
    ? Infinity
    : performance.now() + (preview ? 74 : limited ? 158 : 196);
  const channel = new MessageChannel();
  await new Promise<void>((done) => {
    let frame = 0;
    let timer = 0;
    let spare = 0;
    let i = 0;
    let spent = 0;
    function finish() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      if (spare) cancelIdleCallback(spare);
      channel.port1.close();
      channel.port2.close();
      signal.removeEventListener("abort", finish);
      document.removeEventListener("visibilitychange", finish);
      done();
    }
    function resume() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      spent = 0;
      channel.port2.postMessage(0);
    }
    function sample() {
      const start = performance.now();
      const deadline = start + (idle ? 1.8 : 2.6);
      do {
        const batch = pending.slice(i, i + 16).filter((c) => !seen.has(c));
        if (batch.length) ctx!.measureText(batch.join(""));
        for (const c of batch) seen.add(c);
        i += 16;
      } while (i < end && performance.now() < deadline);
      if (i >= end || performance.now() >= cutoff) return finish();
      spent += performance.now() - start;
      if (idle) spare = requestIdleCallback(sample, { timeout: 45 });
      else if (spent < 5) channel.port2.postMessage(0);
      else {
        frame = requestAnimationFrame(resume);
        timer = window.setTimeout(resume, 8);
      }
    }
    signal.addEventListener("abort", finish);
    document.addEventListener("visibilitychange", finish);
    channel.port1.onmessage = sample;
    if (idle) spare = requestIdleCallback(sample);
    else sample();
  });
}

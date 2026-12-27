import { fontFamily, type Prefs } from "./Panels";
import { localFamily } from "./appearance";
import { primeGlyphs } from "./prime-glyphs";

export function prepareChapter(
  html: string,
  p: Prefs,
  signal: AbortSignal,
  idle = false,
) {
  return primeGlyphs(
    html,
    p.weight +
      " " +
      p.size +
      "px " +
      fontFamily(p, localFamily(p.fontId), localFamily(p.latinId)),
    p.letter,
    signal,
    idle,
  );
}

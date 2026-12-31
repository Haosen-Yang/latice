import { fontFamily, type Prefs } from "./Panels";
import { localFamily } from "./appearance";
import { primeGlyphs } from "./prime-glyphs";

const previewLength = 1800;

// Only plain paragraphs can grow inside a live column without moving earlier
// lines. Figures, tables and authored layout keep their original flow.
export function progressiveText(html: string) {
  // A single unbroken paragraph has no safe point at which to pause.
  if (html.length < previewLength || html.length >= 75000) return false;
  const first = html.indexOf("</p>");
  return (
    first > 0 &&
    first <= previewLength &&
    !/<(?!\/?(?:div|section|p|h[1-6]|strong|span|em|b|i|a|sub|sup|small|u|ruby|rt|rp|br)\b)/i.test(
      html,
    )
  );
}

export function prepareChapter(
  html: string,
  p: Prefs,
  signal: AbortSignal,
  { idle, startAtTop }: { idle?: boolean; startAtTop?: boolean } = {},
) {
  const preview =
    startAtTop &&
    p.turnAxis === "horizontal" &&
    p.epubDirection !== "vertical-rl" &&
    !p.reverseSwipe &&
    p.publisherLayout !== "original" &&
    // Large chapters use independent column runs. Their first run also
    // starts with a small prefix, so avoid warming 15k characters before it.
    progressiveText(html.length >= 75000 ? html.slice(0, previewLength) : html);
  return primeGlyphs(
    html,
    p.weight +
      " " +
      p.size +
      "px " +
      fontFamily(p, localFamily(p.fontId), localFamily(p.latinId)),
    p.letter,
    signal,
    idle ? "idle" : preview ? "preview" : "full",
  );
}

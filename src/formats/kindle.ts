import type { ParsedDocument } from "./common";
import { cleanMarkup, hasBody } from "./markup";

export type KindleContent = {
  author: string;
  title: string;
  parts: string[];
  images: Map<string, string>;
  cover?: string;
};

// Inspect both headers of a dual-format Palm database before any text is
// decompressed. The filename alone cannot distinguish MOBI6 from KF8.
export function kindleHeader(bytes: Uint8Array) {
  const invalid = "Kindle 文件不完整，或不是 MOBI / AZW3 格式。";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (at: number) => view.getUint32(at);
  if (bytes.length < 94 || u32(60) !== 0x424f4f4b || u32(64) !== 0x4d4f4249)
    throw Error(invalid);
  const count = view.getUint16(76);
  if (count < 2 || bytes.length < 78 + 8 * count) throw Error(invalid);
  const starts = Array.from({ length: count }, (_, i) => u32(78 + 8 * i));
  starts.push(bytes.length);
  if (
    starts[0] < 78 + 8 * count ||
    starts.some((start, i) => i && start < starts[i - 1])
  )
    throw Error(invalid);
  let kf8 = false;
  let legacy = false;
  let cover: number | undefined;
  function inspect(i: number) {
    const pos = starts[i];
    const limit = starts[i + 1];
    if (!limit || limit - pos < 132 || u32(pos + 16) !== 0x4d4f4249)
      throw Error(invalid);
    if (view.getUint16(pos + 12))
      throw Error("不支持加密或受 DRM 保护的 Kindle 图书。");
    const records = view.getUint16(pos + 8);
    if (!records || records + i >= count) throw Error(invalid);
    kf8 = u32(pos + 36) >= 8;
    if (u32(pos + 4) > (kf8 ? 48 : 16) * 1024 * 1024)
      throw Error("Kindle 正文过大，请先拆分文件。");
    if (!(u32(pos + 128) & 64)) {
      legacy = !kf8;
      return;
    }
    const ext = pos + 16 + u32(pos + 20);
    if (ext + 12 > limit || u32(ext) !== 0x45585448) throw Error(invalid);
    const num = u32(ext + 8);
    let cursor = ext + 12;
    let boundary = 0xffffffff;
    for (let j = 0; j < num; j++) {
      if (cursor + 8 > limit) throw Error(invalid);
      const size = u32(cursor + 4);
      if (size < 8 || cursor + size > limit) throw Error(invalid);
      const type = u32(cursor);
      if (type === 121) {
        if (size !== 12) throw Error(invalid);
        boundary = u32(cursor + 8);
      }
      if (type === 201 && size === 12)
        cover = u32(starts[0] + 108) + u32(cursor + 8);
      cursor += size;
    }
    if (i === 0 && !kf8 && boundary !== 0xffffffff) {
      if (!boundary || boundary >= count) throw Error(invalid);
      inspect(boundary);
      if (!kf8) throw Error(invalid);
    }
  }
  inspect(0);
  return { kf8, legacy, starts, cover };
}

export async function parseKindle(
  bytes: Uint8Array<ArrayBuffer>,
  fallback: string,
): Promise<ParsedDocument> {
  const header = kindleHeader(bytes);
  const worker = new Worker(new URL("./kindle.worker.ts", import.meta.url), {
    type: "module",
  });
  const result = await new Promise<KindleContent>((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(Error("解析 Kindle 文件超时，请检查文件是否完好。")),
      45000,
    );
    worker.onmessage = ({ data }) => {
      clearTimeout(timer);
      if (data.error) reject(Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = () => {
      clearTimeout(timer);
      reject(Error("无法打开 Kindle 文件，请确认文件完整并重试。"));
    };
    worker.postMessage({ bytes, header }, [bytes.buffer]);
  }).finally(() => worker.terminate());
  const chapters: ParsedDocument["chapters"] = [];
  let time = performance.now();
  for (const part of result.parts) {
    const body = cleanMarkup(part, { image: (ref) => result.images.get(ref) });
    if (hasBody(body)) {
      const title = body
        .querySelector("h1,h2,h3,h4")
        ?.textContent?.trim()
        .slice(0, 140);
      chapters.push({
        title: title || "第 " + (chapters.length + 1) + " 节",
        html: body.innerHTML,
      });
    }
    if (performance.now() - time > 6) {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      time = performance.now();
    }
  }
  return {
    title: result.title || fallback,
    author: result.author,
    cover: result.cover,
    layout: "flow",
    chapters,
  };
}

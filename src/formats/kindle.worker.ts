import { initKf8File, initMobiFile } from "@lingo-reader/mobi-parser";
import type { kindleHeader, KindleContent } from "./kindle";

type Header = ReturnType<typeof kindleHeader>;
type Job = { bytes: Uint8Array<ArrayBuffer>; header: Header };

// Older unencrypted MOBI books have no optional EXTH block. The parser
// expects an object even for empty metadata. Supply a zero-record block to
// the parser's private copy and keep the imported file byte-for-byte intact.
function withMetadata(bytes: Uint8Array, starts: number[]) {
  const pos = starts[0];
  const insert = pos + 16 + new DataView(bytes.buffer).getUint32(pos + 20);
  if (insert < pos + 132 || insert > starts[1])
    throw Error("Invalid MOBI header");
  const copy = new Uint8Array(bytes.byteLength + 12);
  copy.set(bytes.subarray(0, insert));
  copy.set(bytes.subarray(insert), insert + 12);
  const v = new DataView(copy.buffer);
  v.setUint32(insert, 0x45585448);
  v.setUint32(insert + 4, 12);
  v.setUint32(pos + 128, v.getUint32(pos + 128) | 64);
  const title = v.getUint32(pos + 84);
  if (title + pos >= insert) v.setUint32(pos + 84, title + 12);
  for (let i = 1; i < starts.length - 1; i++)
    v.setUint32(78 + i * 8, starts[i] + 12);
  return copy;
}

function imageUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function decode({ bytes, header }: Job): Promise<KindleContent> {
  const { kf8, legacy, starts, cover } = header;
  const book = await (kf8 ? initKf8File : initMobiFile)(
    legacy ? withMetadata(bytes, starts) : bytes,
  );
  const images = new Map<string, string>();
  const blobs = new Map<string, Blob>();
  // This one-shot worker owns the parser's object URLs. Only retain local
  // raster data, never resolve links from the imported markup with fetch.
  const create = URL.createObjectURL;
  URL.createObjectURL = (source) => {
    const url = create(source);
    if (
      source instanceof Blob &&
      /^image\/(png|jpe?g|gif|bmp|webp|avif)$/i.test(source.type)
    )
      blobs.set(url, source);
    return url;
  };
  try {
    const info = book.getMetadata();
    let total = 0;
    const parts = book.getSpine().map((part) => {
      let html: string;
      try {
        html = book.loadChapter(part.id)?.html ?? "";
      } catch (error) {
        // A legacy chapter can contain images without a recindex. Keep its
        // text and let the same HTML sanitizer discard unresolvable images.
        if (!("text" in part)) throw error;
        html = part.text;
      }
      total += html.length;
      if (total > 48 * 1024 * 1024) throw Error("Oversized chapter data");
      return html;
    });
    for (const [url, blob] of blobs) {
      total += blob.size;
      if (total > 128 * 1024 * 1024) throw Error("Oversized resources");
      images.set(url, await imageUrl(blob));
    }
    let poster: string | undefined;
    if (cover != null && cover < starts.length - 1) {
      const data = bytes.subarray(starts[cover], starts[cover + 1]);
      const type =
        data[0] === 255 && data[1] === 216
          ? "image/jpeg"
          : data[0] === 137 && data[1] === 80
            ? "image/png"
            : "";
      if (type && data.length < 3 * 1024 * 1024)
        poster = await imageUrl(new Blob([data], { type }));
    }
    return {
      title: info.title.trim(),
      author: info.author.join("、"),
      parts,
      images,
      cover: poster,
    };
  } finally {
    URL.createObjectURL = create;
    book.destroy();
  }
}

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    self.postMessage({ result: await decode(data) });
  } catch {
    self.postMessage({
      error: "无法解析 Kindle 文件，请检查文件完整性和版本。",
    });
  }
};

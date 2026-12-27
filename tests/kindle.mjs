// Original miniature Palm database fixtures. No external ebooks or services.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { build } from "vite";
import { strToU8, zipSync } from "fflate";

function fixture(kf8, locked = false, legacy = false, illustrated = false) {
  const rec = Buffer.alloc(350);
  rec.writeUInt16BE(1);
  rec.writeUInt16BE(1, 8);
  rec.writeUInt16BE(4096, 10);
  rec.writeUInt16BE(locked ? 1 : 0, 12);
  rec.write("MOBI", 16);
  rec.writeUInt32BE(264, 20);
  rec.writeUInt32BE(2, 24);
  rec.writeUInt32BE(65001, 28);
  rec.writeUInt32BE(kf8 ? 8 : 6, 36);
  rec.writeUInt32BE(316, 84);
  rec.writeUInt32BE(5, 88);
  rec.write("Trail", 316);
  rec.writeUInt32BE(0xffffffff, 244);
  if (!legacy) {
    rec.writeUInt32BE(64, 128);
    rec.write("EXTH", 280);
    rec.writeUInt32BE(23, 284);
    rec.writeUInt32BE(1, 288);
    rec.writeUInt32BE(100, 292);
    rec.writeUInt32BE(11, 296);
    rec.write("云", 300);
  }
  const illustration = illustrated ? '<img recindex="00001" />' : "";
  const body = Buffer.from(
    "<html><head></head><body><h1>书页</h1><p>晴空</p>" +
      illustration +
      "<script>alert(1)</script></body></html>",
  );
  rec.writeUInt32BE(body.length, 4);
  const records = [rec, body];
  if (illustrated) {
    rec.writeUInt32BE(2, 108);
    rec.writeUInt32BE(35, 284);
    rec.writeUInt32BE(2, 288);
    rec.writeUInt32BE(201, 303);
    rec.writeUInt32BE(12, 307);
    records.push(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRQsAAAAASUVORK5CYII=",
        "base64",
      ),
    );
  }
  if (kf8) {
    rec.writeUInt32BE(2, 192);
    rec.writeUInt32BE(1, 196);
    rec.writeUInt32BE(3, 248);
    rec.writeUInt32BE(4, 252);
    const fdst = Buffer.alloc(20);
    fdst.write("FDST");
    fdst.writeUInt32BE(12, 4);
    fdst.writeUInt32BE(1, 8);
    fdst.writeUInt32BE(body.length, 16);
    records.push(fdst);
    const index = (count, tags = []) => {
      const buf = Buffer.alloc(68 + tags.length);
      buf.write("INDX");
      buf.writeUInt32BE(56, 4);
      buf.writeUInt32BE(count, 24);
      buf.writeUInt32BE(65001, 28);
      buf.write("TAGX", 56);
      buf.writeUInt32BE(12 + tags.length, 60);
      buf.writeUInt32BE(1, 64);
      buf.set(tags, 68);
      return buf;
    };
    const skel = Buffer.alloc(86);
    skel.write("INDX");
    skel.writeUInt32BE(56, 4);
    skel.writeUInt32BE(80, 20);
    skel.writeUInt32BE(1, 24);
    skel.set([1, 83, 3, 128, 128, 128 + body.length], 56);
    skel.write("IDXT", 80);
    skel.writeUInt16BE(56, 84);
    records.push(index(0), index(1, [1, 1, 1, 0, 6, 2, 2, 0]), skel);
  }
  const header = Buffer.alloc(80 + records.length * 8);
  header.write("BOOKMOBI", 60);
  header.writeUInt16BE(records.length, 76);
  let offset = header.length;
  records.forEach((record, i) => {
    header.writeUInt32BE(offset, 78 + i * 8);
    offset += record.length;
  });
  return Buffer.concat([header, ...records]);
}

const dir = resolve(".verify/kindle-formats");
await build({
  configFile: false,
  mode: "android",
  logLevel: "error",
  build: {
    outDir: dir,
    copyPublicDir: false,
    lib: {
      entry: "src/formats/index.ts",
      formats: ["es"],
      fileName: () => "index.js",
    },
  },
});
const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : undefined,
});
try {
  const page = await browser.newPage();
  const base = "https://latice.test/";
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (!url.startsWith(base)) return route.abort();
    if (url === base)
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html>",
      });
    await route.fulfill({
      contentType: "text/javascript",
      body: await readFile(resolve(dir, url.slice(base.length))),
    });
  });
  await page.goto(base);
  const parse = (file, bytes) =>
    page.evaluate(
      async ([name, data]) => {
        const { parseDocument } = await import("/index.js");
        return parseDocument(new File([Uint8Array.from(data)], name));
      },
      [file, [...bytes]],
    );
  for (const [name, kf8, legacy] of [
    ["demo.mobi", false],
    ["old.mobi", false, true],
    ["demo.azw3", true],
    ["dual.mobi", true],
  ]) {
    const result = await parse(name, fixture(kf8, false, legacy));
    assert.equal(result.title, "Trail");
    assert.equal(result.author, legacy ? "" : "云");
    assert.deepEqual(result.chapters, [
      { title: "书页", html: "<h1>书页</h1><p>晴空</p>" },
    ]);
  }
  await assert.rejects(parse("encrypted.mobi", fixture(false, true)), /DRM/);
  await assert.rejects(parse("encrypted.azw3", fixture(true, true)), /DRM/);
  await assert.rejects(
    parse("invalid.azw3", fixture(true).subarray(0, 80)),
    /不完整/,
  );
  const illustrated = await parse(
    "images.mobi",
    fixture(false, false, false, true),
  );
  assert.match(illustrated.cover, /^data:image\/png;base64,/);
  assert(illustrated.chapters[0].html.includes(illustrated.cover));
  console.log(
    "MOBI, legacy MOBI, KF8, sanitization, invalid data and DRM rejection passed",
  );
  const chart = strToU8(
    '<chart><ser><tx><v>月份</v></tx><cat><pt idx="2"><v>&lt;春&gt;</v></pt></cat><val><pt idx="2"><v>39</v></pt></val></ser><ser><val><pt idx="3"><v>47</v></pt></val></ser></chart>',
  );
  const slides = await parse(
    "test.pptx",
    zipSync({
      "ppt/presentation.xml": strToU8(
        '<presentation xmlns:r="rel"><sldIdLst><sldId r:id="s"/></sldIdLst></presentation>',
      ),
      "ppt/_rels/presentation.xml.rels": strToU8(
        '<rels><Relationship Id="s" Target="slides/slide1.xml"/></rels>',
      ),
      "ppt/slides/slide1.xml": strToU8(
        '<slide xmlns:r="rel"><spTree><sp><txBody><p><r><rPr baseline="-20000" i="1"/><t>2</t></r></p></txBody></sp><graphicFrame><chart r:id="c"/></graphicFrame><graphicFrame><relIds r:dm="a"/></graphicFrame></spTree></slide>',
      ),
      "ppt/slides/_rels/slide1.xml.rels": strToU8(
        '<rels><Relationship Id="c" Target="../charts/chart1.xml"/><Relationship Id="a" Target="../diagrams/data1.xml"/></rels>',
      ),
      "ppt/charts/chart1.xml": chart,
      "ppt/diagrams/data1.xml": strToU8(
        "<dm><pt><p><r><t>流程一</t></r></p></pt></dm>",
      ),
    }),
  );
  assert.match(slides.chapters[0].html, /<sub><em>2<\/em><\/sub>/);
  assert.match(slides.chapters[0].html, /&lt;春&gt;<\/th><td>39<\/td><td>—/);
  assert.match(slides.chapters[0].html, /<li>流程一<\/li>/);
  const word = await parse(
    "test.docx",
    zipSync({
      "[Content_Types].xml": strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
      ),
      "word/document.xml": strToU8(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>下划线</w:t></w:r></w:p></w:body></w:document>',
      ),
      "word/_rels/document.xml.rels": strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="c" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="charts/chart1.xml"/></Relationships>',
      ),
      "word/charts/chart1.xml": chart,
    }),
  );
  assert.match(word.chapters[0].html, /<u>下划线<\/u>/);
  assert.match(word.chapters.at(-1).html, /<td>47<\/td>/);
  console.log(
    "PPTX chart, SmartArt, subscript, italics and DOCX underline and chart passed",
  );
} finally {
  await browser.close();
}

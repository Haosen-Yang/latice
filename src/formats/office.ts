import type { Unzipped } from "fflate";
import {
  all,
  archiveImages,
  content,
  escapeText,
  first,
  localAttr,
  readArchive,
  resolvePath,
  xml,
  type ParsedDocument,
} from "./common";
import { htmlChapters } from "./markup";
import { prepareMath } from "./word-math";
import { wordOutline } from "./word-outline";
import { slideLayout } from "./slides";
import { chartPreview } from "./chart-preview";

const corePath = "docProps/core.xml";
function metadata(files: Unzipped, fallback: string) {
  const core = files[corePath] && xml(files[corePath], corePath);
  return {
    title: (core && content(first(core, "title"))) || fallback,
    author: (core && content(first(core, "creator"))) || undefined,
  };
}

export async function parseDocx(
  buffer: ArrayBuffer,
  fallback: string,
): Promise<ParsedDocument> {
  const files = readArchive(
    new Uint8Array(buffer),
    (name) =>
      name === corePath ||
      name === "word/document.xml" ||
      name === "word/_rels/document.xml.rels" ||
      /^word\/charts\/chart\d+\.xml$/.test(name),
  );
  const { default: mammoth } = await import("mammoth/mammoth.browser.min.js");
  const charts: string[] = [];
  const chartIds = new Map<string, number>();
  for (const [id, path] of relationships(files, "word/document.xml")) {
    if (!path.startsWith("word/charts/") || !files[path]) continue;
    const data = chartTable(files, path);
    if (!data) continue;
    chartIds.set(id, charts.length);
    charts.push(
      data.replace(
        "<table>",
        '<table data-book-id="word-chart-' + charts.length + '">',
      ),
    );
  }
  const math = prepareMath(buffer, files["word/document.xml"], chartIds);
  const result = await mammoth.convertToHtml(
    { arrayBuffer: math?.buffer ?? buffer },
    {
      externalFileAccess: false,
      includeEmbeddedStyleMap: false,
      styleMap: [
        ...[1, 2, 3, 4, 5, 6].flatMap((n) =>
          ["标题 ", "标题", "標題 ", "標題", "Heading"].map(
            (name) => "p[style-name='" + name + n + "'] => h" + n + ":fresh",
          ),
        ),
        "p[style-name='標題'] => h1:fresh",
        "p[style-name='副標題'] => h2:fresh",
        "highlight => mark",
        "p[style-name='标题'] => h1:fresh",
        "p[style-name='副标题'] => h2:fresh",
        "p[style-name='引用'] => blockquote > p:fresh",
        "p[style-name='Quote'] => blockquote > p:fresh",
        "p[style-name='题注'] => figcaption:fresh",
        "p[style-name='Caption'] => figcaption:fresh",
        "u => u",
        "strike => s",
      ],
    },
  );
  const chapters = htmlChapters(result.value, "正文");
  math?.restore(chapters);
  const toc = wordOutline(chapters);
  if (charts.length)
    chapters.push({ title: "图表数据", html: charts.join("") });
  return {
    ...metadata(files, fallback),
    chapters,
    toc,
    layout: "flow",
    warnings: result.messages.some((m) => m.type === "error")
      ? ["Word 文档中有部分内容无法转换。"]
      : undefined,
  };
}

// Use the embedded value cache, never an external spreadsheet. Point indices
// can have gaps, so match by index rather than zipping the series together.
function chartTable(files: Unzipped, path?: string) {
  if (!path || !files[path]) return "";
  const chart = xml(files[path], path);
  const rows = new Map<string, string>();
  function points(source?: Element | null) {
    const result = new Map<string, string>();
    if (source) {
      for (const pt of all(source, "pt")) {
        const id = pt.getAttribute("idx") || "0";
        result.set(id, content(first(pt, "v")));
      }
    }
    return result;
  }
  const series = all(chart, "ser")
    .slice(0, 64)
    .map((ser, i) => {
      const title = first(ser, "tx");
      const label = title && content(first(title, "v"));
      const cats = points(first(ser, "cat") || first(ser, "xVal"));
      const values = points(first(ser, "val") || first(ser, "yVal"));
      for (const id of values.keys())
        rows.set(id, cats.get(id) || rows.get(id) || String(Number(id) + 1));
      return { name: escapeText(label || "系列 " + (i + 1)), values };
    });
  if (!rows.size) return "";
  const title = first(chart, "title");
  const caption = title && all(title, "t").map(content).join("");
  const cells = [...rows]
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(
      ([id, label]) =>
        "<tr><th>" +
        escapeText(label) +
        "</th>" +
        series
          .map(
            ({ values }) =>
              "<td>" + escapeText(values.get(id) ?? "—") + "</td>",
          )
          .join("") +
        "</tr>",
    );
  return (
    "<table><caption>" +
    escapeText(caption || "图表数据") +
    "</caption><thead><tr><th>分类</th>" +
    series.map(({ name }) => "<th>" + name + "</th>").join("") +
    "</tr></thead><tbody>" +
    cells.join("") +
    "</tbody></table>"
  );
}

function relationships(files: Unzipped, path: string) {
  const relPath = path.replace(/([^/]+)$/, "_rels/$1.rels");
  const targets = new Map<string, string>();
  if (!files[relPath]) return targets;
  for (const rel of all(xml(files[relPath], relPath), "Relationship")) {
    const id = rel.getAttribute("Id");
    const target = rel.getAttribute("Target");
    if (id && target && rel.getAttribute("TargetMode") !== "External")
      targets.set(id, resolvePath(path, target));
  }
  return targets;
}

function paragraphs(
  shape: Element,
  jump?: (el: Element) => number | undefined,
) {
  return all(shape, "p")
    .map((p) => {
      const text = Array.from(p.children)
        .map((run) => {
          if (run.localName === "br") return "<br>";
          let value = escapeText(first(run, "t")?.textContent || "");
          if (!value) return "";
          const style = first(run, "rPr");
          if (style?.getAttribute("b") === "1")
            value = "<strong>" + value + "</strong>";
          if (style?.getAttribute("i") === "1")
            value = "<em>" + value + "</em>";
          if (style?.hasAttribute("u") && style.getAttribute("u") !== "none")
            value = "<u>" + value + "</u>";
          const baseline = Number(style?.getAttribute("baseline"));
          if (baseline > 0) value = "<sup>" + value + "</sup>";
          if (baseline < 0) value = "<sub>" + value + "</sub>";
          const target = style && jump?.(style);
          if (target != null)
            value = '<a data-chapter="' + target + '">' + value + "</a>";
          return value;
        })
        .join("")
        .trim();
      return text && (first(p, "buChar") ? "• " : "") + text;
    })
    .filter(Boolean);
}

function tableHtml(table: Element) {
  return (
    "<table>" +
    all(table, "tr")
      .map(
        (tr) =>
          "<tr>" +
          all(tr, "tc")
            .map((cell) => {
              if (
                cell.getAttribute("hMerge") === "1" ||
                cell.getAttribute("vMerge") === "1"
              )
                return "";
              const cols = Number(cell.getAttribute("gridSpan"));
              const rows = Number(cell.getAttribute("rowSpan"));
              const span =
                (Number.isInteger(cols) && cols > 1 && cols < 256
                  ? ' colspan="' + cols + '"'
                  : "") +
                (Number.isInteger(rows) && rows > 1 && rows < 256
                  ? ' rowspan="' + rows + '"'
                  : "");
              return (
                "<td" + span + ">" + paragraphs(cell).join("<br>") + "</td>"
              );
            })
            .join("") +
          "</tr>",
      )
      .join("") +
    "</table>"
  );
}

export function parsePptx(bytes: Uint8Array, fallback: string): ParsedDocument {
  const files = readArchive(
    bytes,
    (name) =>
      name === corePath ||
      (name.startsWith("ppt/") &&
        /\.(?:xml|rels|jpe?g|png|gif|webp|bmp|avif)$/i.test(name)),
  );
  const image = archiveImages(files);
  const presentation = "ppt/presentation.xml";
  const document = xml(files[presentation], presentation);
  const slidePaths = relationships(files, presentation);
  const slideSize = first(document, "sldSz");
  const layouts = new Map<string, Document>();
  function optional(path?: string) {
    if (!path || !files[path]) return;
    if (!layouts.has(path)) {
      try {
        layouts.set(path, xml(files[path], path));
      } catch {
        return;
      }
    }
    return layouts.get(path);
  }
  const theme = optional("ppt/theme/theme1.xml");
  const list = first(document, "sldIdLst");
  if (!list) throw new Error("PPTX 中没有幻灯片。");
  let missing = false;
  const order = all(list, "sldId");
  const indexByPath = new Map<string, number>();
  order.forEach((item, index) => {
    const path = slidePaths.get(localAttr(item, "id"));
    if (path) indexByPath.set(path, index);
  });
  const chapters = order.map((id, i) => {
    const path = slidePaths.get(localAttr(id, "id"));
    if (!path) throw new Error("找不到第 " + (i + 1) + " 页幻灯片。");
    const slide = xml(files[path], path);
    const targets = relationships(files, path);
    function jump(el: Element) {
      const link = first(el, "hlinkClick");
      const target = link && targets.get(localAttr(link, "id"));
      return target ? indexByPath.get(target) : undefined;
    }
    const shapes = first(slide, "spTree");
    let title = "";
    let firstText = "";
    function render(shape: Element): string {
      switch (shape.localName) {
        case "AlternateContent": {
          // Some suites wrap a supported drawing in compatibility markup.
          // Choose one representation so text does not appear twice.
          const version = first(shape, "Fallback") || first(shape, "Choice");
          return version
            ? Array.from(version.children).map(render).join("")
            : "";
        }
        case "grpSp":
        case "spTree":
          return Array.from(shape.children).map(render).join("");
        case "pic": {
          const blip = first(shape, "blip");
          const src =
            blip && image(targets.get(localAttr(blip, "embed")) || "");
          const alt = escapeText(
            first(shape, "cNvPr")?.getAttribute("descr") || "",
          ).replaceAll('"', "&quot;");
          if (src)
            return '<figure><img src="' + src + '" alt="' + alt + '"></figure>';
          missing = true;
          return alt
            ? "<figure><figcaption>" + alt + "</figcaption></figure>"
            : "";
        }
        case "graphicFrame": {
          const table = first(shape, "tbl");
          if (table) return tableHtml(table);
          const chart = first(shape, "chart");
          if (chart) {
            const data = chartTable(files, targets.get(localAttr(chart, "id")));
            if (data) return data;
          }
          const rel = first(shape, "relIds");
          const diagram = rel && targets.get(localAttr(rel, "dm"));
          if (diagram && files[diagram]) {
            const points = all(xml(files[diagram], diagram), "pt").flatMap(
              (item) => paragraphs(item,jump),
            );
            if (points.length)
              return "<ul><li>" + points.join("</li><li>") + "</li></ul>";
          }
          missing = true;
          return "";
        }
        case "sp":
        case "cxnSp": {
          const body = first(shape, "txBody");
          if (!body) return "";
          const lines = paragraphs(body, jump);
          if (!lines.length) return "";
          if (!firstText) firstText = content(first(body, "p"));
          const type = first(shape, "ph")?.getAttribute("type");
          if (type === "title" || type === "ctrTitle") {
            title ||= content(body);
            return "<h2>" + lines.join("<br>") + "</h2>";
          }
          return "<p>" + lines.join("</p><p>") + "</p>";
        }
        default:
          return "";
      }
    }
    const html = shapes && render(shapes);
    const layout = optional(
      Array.from(targets.values()).find((name) =>
        name.startsWith("ppt/slideLayouts/"),
      ),
    );
    const slideHtml =
      shapes &&
      html &&
      slideLayout(
        slide,
        slideSize,
        shapes,
        (shape) => {
          const blip = first(shape, "blip");
          return blip
            ? image(targets.get(localAttr(blip, "embed")) || "")
            : undefined;
        },
        layout,
        theme,
        (shape) => {
          const table = first(shape, "tbl");
          if (
            table &&
            all(table, "tr").length <= 18 &&
            all(table, "tc").length <= 130
          )
            return tableHtml(table);
          const chart = first(shape, "chart");
          const file = chart && optional(targets.get(localAttr(chart, "id")));
          return file ? chartPreview(file) : undefined;
        },
        jump,
      );
    // Speaker notes are private by default. Keep them out of chapter HTML,
    // search, speech, generated notes and AI until the reader opens them.
    const notesPath = Array.from(targets.values()).find((name) =>
      name.startsWith("ppt/notesSlides/"),
    );
    const notes = optional(notesPath);
    const speakerNotes = notes
      ? all(notes, "sp")
          .flatMap((shape) => {
            const role = first(shape, "ph")?.getAttribute("type");
            if (role && role !== "body") return [];
            const body = first(shape, "txBody");
            return body
              ? all(body, "p").map((p) =>
                  all(p, "t")
                    .map((t) => t.textContent)
                    .join("")
                    .trim(),
                )
              : [];
          })
          .filter(Boolean)
          .join("\n")
      : "";
    if (!html) missing = true;
    return {
      title: (title || firstText).slice(0, 80) || "第 " + (i + 1) + " 页",
      html: html || "<p>此页没有可提取的文字、图片或表格。</p>",
      slideHtml: slideHtml || undefined,
      ...(speakerNotes ? { speakerNotes } : {}),
    };
  });
  return {
    ...metadata(files, fallback),
    chapters,
    layout: "slides",
    warnings: missing
      ? ["PPTX 按页提取内容，部分图表、媒体或图片未显示。"]
      : undefined,
  };
}

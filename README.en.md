<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/latice-dark.svg">
    <img src="docs/images/latice-light.svg" width="224" alt="latice">
  </picture>
</p>

<p align="center"><strong>Keep a thought beside the line that sparked it.</strong></p>

<p align="center">
  <a href="README.md" lang="zh-Hans">简体中文</a> &nbsp;·&nbsp; <strong>English</strong>
  &ensp; / &ensp;
  <a href="https://github.com/Haosen-Yang/latice/releases/latest/download/latice-Android.apk"><strong>Download APK</strong></a>
  &nbsp;·&nbsp;
  <a href="#quick-start">Quick start</a>
</p>

![The latice bookshelf, a highlighted passage in Six Records of a Floating Life, and the note saved with it](docs/images/reading-en.webp)

latice is a local-first reader for books and documents. Mark a passage, write in the margin, and come back months later. Tap the note to read the passage in context. Reading, note-taking, and Chinese dictionary lookups work offline.

## Why latice?

Take one *t* out of *lattice* and you get **latice**. In the icon, eight tiles fold into an open book. The orange tile in the top right marks your place.

## Start with a sentence

Open the included *Six Records of a Floating Life* (浮生六记). Early in the first chapter, Shen Fu quotes a line about a spring dream that leaves no trace. On Android, tap the center of the page, choose **Notes → Pick sentence**, then tap that line. Write a note and tap **Done**. A small mark appears in the margin. Open the clipping in **Notes** to return to the passage.

- **Open a file directly.** Starting with latice 0.9.0 for Android, choose latice in your file manager to open an EPUB or PDF. Confirm to save it to your library. Open the same file again to resume where you left off.

- **Write as you read.** Circle a word with a stylus or press `Ctrl + N` for a quick note. Collect passages from different chapters in one note and jump back to each source. Export notes as Markdown, Word, or PDF.

- **Read Chinese classics.** Press and hold a character to look up its pronunciation, definitions, and other occurrences in the book. Save it with the original sentence. For scanned PDFs, run OCR offline and correct the text page by page.

- **Pick up on another device.** Connect a WebDAV account under **Profile → Sync progress**. Once your position has uploaded, the first device can go offline. Import the same file on the second device or [transfer the library](docs/guide.md#把原书和笔记一起换到新设备).

- **Ask about a passage.** Connect the [AI assistant](docs/guide.md#ai-阅读助手) to a Chat Completions-compatible provider. Choose how much of the book to share, compare books, or enable web search for a single question. Selected content and search queries go to the respective services. Charges may apply.

**Formats** &nbsp; EPUB, PDF, TXT, FB2, Markdown, Word, PowerPoint, spreadsheets, comics, and more. Office files are read by extracting their contents. Complex layouts may change. See [format support](docs/guide.md#文件支持范围).

**Interface** &nbsp; latice follows your system language by default. Switch under **Profile → App language** on Android or **Appearance → App language** elsewhere. Books and notes stay in their original language.

简体中文 · 繁體中文 · 日本語 · 한국어 · English · Français · Deutsch · Español · Русский

## Quick start

On Android or an APK-compatible HarmonyOS 4 phone, **[download the latest APK](https://github.com/Haosen-Yang/latice/releases/latest/download/latice-Android.apk)** and tap the file to install it. To upgrade, back up your library and notes, keep the existing app installed, and choose **Update** when prompted.

[Release notes and checksum](https://github.com/Haosen-Yang/latice/releases/latest) · [User guide (中文)](docs/guide.md)

| Platform | Getting started |
| --- | --- |
| [Android &amp; HarmonyOS&nbsp;4](android/README.md) | Android 8.0 or later, or an APK-compatible HarmonyOS 4 device, with a recent system WebView |
| [Desktop and mobile browsers](docs/guide.md#用手机接着读) | Run the service below on a computer. Keep it running when using it to sync browser reading positions |
| [iPhone and iPad](apple/README.md) | Use the [web app](docs/guide.md#在-iphone-和-ipad-上打开网页版本) or explore the Apple project. The native project still needs an Apple SDK build and device testing |
| [HarmonyOS tablets](harmony/README.md) | HarmonyOS 5.0 or later uses a separate HAP project. Sign it in DevEco Studio and authorize the tablet |

### Run locally

Install Node.js 24.18.0 or later and npm, then run these commands from the repository root.

```sh
npm ci
npm run build
npm start
```

Open [localhost:4173](http://localhost:4173/). The server listens on all network interfaces by default. Use a trusted network. Each browser, address, and port has its own library. Back up your books and notes before clearing data, uninstalling, or switching devices.

<details>
<summary><strong>Development, testing, and Android builds</strong></summary>

Installation prepares the fonts and PDF assets. For development, leave the server running and start `npm run dev` in a second terminal. Open the URL printed by Vite. Run `npm test` for the core and sync service tests.

```sh
npm run build:android
npm run test:android:assets
```

These commands build and test the Android reading interface. To produce `latice-Android.apk`, run `npm run package:android` on Windows with JDK 17, WSL Ubuntu 24.04, and Microsoft Edge. The first build creates a local signing key for the current Windows user. An in-place update requires the same signing key.

| Path | Contents |
| --- | --- |
| [src](src) | Reader, document parsers, notes, AI integrations, and sync |
| [android](android) · [apple](apple) · [harmony](harmony) | Platform projects and installation guides |
| [server](server) | Local web server and reading progress API |
| [assets](assets) · [public](public) | Fonts, sample books, offline dictionaries, icons, and artwork |
| [scripts](scripts) · [tests](tests) | Asset preparation, packaging, and automated tests |

</details>

[Development](docs/development.md) &nbsp;·&nbsp; [Data storage](docs/guide.md#数据保存在哪里) &nbsp;·&nbsp; [Credits](docs/resources.md)

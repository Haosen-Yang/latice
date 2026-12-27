# 资源来源与许可

本目录列出随项目提供的第三方资源及生成途径。各项资源沿用各自的许可条件。版本库中没有为项目自有代码指定开源许可证。

## 字典与字形

- [单字数据说明](../public/hanzi/NOTICE.txt)列出了字源、字形、读音数据和许可。
- [词典数据说明](../public/hanzi/words/NOTICE.txt)列出了中文维基词典、词组读音的来源和许可。词典释义采用 CC BY-SA 4.0。日常构建直接读取分片。
- [汉字补充字库](../assets/han/LICENSE.txt)与[仿宋字库](../assets/fang/fang-supplement-LICENSE.txt)保留上游授权。PDF 和 OCR 由依赖包提供，Android 打包脚本将相应说明写入安装包。

## 字体和插画

各字体使用本地字库，部分为字符子集，朱雀仿宋为预览版，缺字时浏览器使用回退字体。授权文件见 `dist/fonts/`，清单见 [font-list.json](../scripts/font-list.json)。新版默认书封和水墨插画由内置 imagegen 生成，源文件与提示词见 [ARTWORK.md](../ARTWORK.md)。

## 公版书与项目参考

内置《山海经》自 0.4.4 起使用[中文维基文库《山海經》](https://zh.wikisource.org/wiki/山海經)正文，去除注文、异文提示和网页导航，经 OpenCC 转简，沿用旧版 18 篇次序。原作属公有领域。中文维基文库贡献者的整理与本版改编按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 共享。逐篇版本链接保存在 [底本](../scripts/editions/shanhaijing.json)、[来源说明](../public/books/25288-source.txt)及 EPUB 内。运行 `node scripts/books.mjs --mountains` 可单独重建此书，内容变化时须一并核对书库包校验值和旧版定位表。

其余内置 EPUB 由 `scripts/books.mjs` 根据 Project Gutenberg 中文文本转简、分章和排版。原文和底本信息见 [《浮生六记》](https://www.gutenberg.org/ebooks/25192)、[《呐喊》](https://www.gutenberg.org/ebooks/27166)、[《唐诗三百首》](https://www.gutenberg.org/ebooks/52323)、[《诗经》](https://www.gutenberg.org/ebooks/23873)、[《史记》](https://www.gutenberg.org/ebooks/24226)。

离线汉字补充字形由 [Noto CJK](https://github.com/notofonts/noto-cjk)、[文津宋体](https://github.com/takushun-wu/WenJinMincho)、[遍黑体](https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project)、[霞鹜文楷屏幕版](https://github.com/lxgw/LxgwWenKai-Screen)和[朱雀仿宋](https://github.com/TrionesType/zhuque/releases/tag/v0.212)生成。版权和 OFL 许可随字体保存在 `assets/han` 和 `assets/fang`。日常构建由 `node scripts/fonts.mjs` 复制已切分字库，无须联网。重建分片可参考 `scripts/han-fonts.py` 和 `scripts/han-fangsong.py`。

底本有残缺和重复。《浮生六记》仅收前四卷，《史记》去除重复后分为 127 节，《呐喊》部分注释缺少原编号。自动整理结果未逐字校勘，引用时请核对原文。重建示例书时，将对应的 UTF-8 纯文本保存为 `.verify/编号.txt` 后运行 `node scripts/books.mjs`。

功能设计参考了开源项目 [Anx Reader](https://github.com/Anxcye/anx-reader)、[KOReader](https://github.com/koreader/koreader) 和 [Readest](https://github.com/readest/readest)。latice 使用自己的配对链接和进度接口，与这些阅读器的同步服务不互通。

## 界面设计参考

界面评审使用了社区指南 [review-hig-compliance](https://github.com/0xKoru/apple-hig-codex-skills/blob/main/skills/review-hig-compliance/SKILL.md)，网页的导航与控件参考了 [implement-apple-web-ui](https://github.com/0xKoru/apple-hig-codex-skills/blob/main/skills/implement-apple-web-ui/SKILL.md)，面板拖动和动效参考了 [apple-design](https://github.com/emilkowalski/skills/blob/main/skills/apple-design/SKILL.md)。这些指南只在开发时使用，应用运行时无需访问 GitHub。

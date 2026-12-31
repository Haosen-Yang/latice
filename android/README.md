# latice · 鸿蒙 4 和安卓手机

## 在手机上安装

在手机上 **[下载最新版 latice-Android.apk](https://github.com/Haosen-Yang/latice/releases/latest/download/latice-Android.apk)**，打开下载的文件，按系统提示安装。也可以用电脑下载，再通过 USB 把文件复制到手机的 Download 目录，在「文件管理」中打开。

[GitHub Releases](https://github.com/Haosen-Yang/latice/releases/latest) 提供更新说明和 APK 的 SHA-256 校验值。安装只需下载 `latice-Android.apk`。若提示安装受限，先核对文件来源、签名及设备管理限制，不用关闭手机的安全防护。

本包面向可运行 Android 应用的 HarmonyOS 4 手机和 Android 8.0 及以上设备，依赖较新的系统 WebView。无须 DevEco Studio、华为开发者账号或 Windows 安装助手。HarmonyOS 5 及以上机型能否经卓易通安装取决于设备，原生鸿蒙平板另有独立工程。iPhone 不支持 APK。

## 从旧版升级

latice 0.9.1 的 Android 版本号为 24，上一版 0.9.0 为 23。项目原有的安装包沿用 0.6.0 的应用标识和本地签名。更新前先在「我的 → 迁移与备份」导出重要内容，保留旧版应用，打开同一签名的 APK 并选择「更新」。自行构建会使用自己的签名。

在「我的」最下方点版本号可以查看新用法、运行环境和开源许可。已经下载了下一版 APK 时，可以从这里打开系统下载列表。应用不自动下载安装包。

## 打开后

- 先试读示例书，点右上角加号导入自己的书。系统返回键可退出阅读或关闭面板。
- 在支持快捷方式的桌面上长按 latice 图标，可继续阅读、随手记或手写。阅读中从桌面打开随手记，笔记会关联当前页。桌面不显示书名或笔记内容。
- 在文件管理器里点 EPUB、PDF 或 TXT，选「打开方式 → latice」，也可从其他应用分享文件给 latice。确认后文件存入本机书库，单独打开同一文件会回到上次的位置。编辑笔记时收到文件，回到书库再确认即可。
- 从其他应用分享文字给 latice，先预览再点「保存到笔记」，可以接着编辑。超长文本请分段分享或导入 TXT 文件。阅读时选中文字，点「…」再点分享图标，系统分享菜单只会收到所选文字。
- 在 PDF 上点橡皮可擦除整笔，再点一次可切换到局部擦。撤销后可恢复擦掉的部分。
- 批量导入时可以点停止或按系统返回。已存好的书会保留，点「继续导入」处理剩余文件。部分文件失败时可查看原因并单独重试。若发件应用没有授予读取权限，点「重新选择」从系统文件选择器打开。
- 在「我的 → 界面语言」切换[九种界面语言](../docs/guide.md#界面语言)。默认「跟随系统」，手机首选语言暂不支持时使用英语。切换语言不影响书籍正文和笔记。
- 在书库网格内双指缩放封面。长按封面后拖动可排序，松手可打开管理菜单。切到列表后，左滑可标记读完或移除图书。误移除时点底部的撤销。
- 外接键盘可用 Ctrl + 1 至 4 切换首页、书库、笔记和我的。按 Ctrl + N 记笔记，阅读时按 Ctrl + D 切换书签，按 Ctrl + 加减号调大小。Home 和 End 跳到本章首尾，加 Ctrl 跳到全书首尾。
- 点书页中央呼出或收起上下工具栏，点两侧翻页。点底部「设置」调字号、亮度和夜间模式，点「全部设置 → 界面」开关进度条和页边信息。
- 下拉书页添加书签，再下拉或拖动右上角的红色书签即可取消。中途向上收回会保留书签。纵向滚动时从右上方起手。
- 点「笔记」直接写本页想法，或点「选一句」再点原文。点页边标记继续编辑。笔记列表支持速记和逐行记待办。
- 在「我的 → 迁移与备份」保留原书、进度、书签和笔记。跨设备进度同步在「我的 → 进度同步」中设置。手机清除应用数据或卸载会移除本机资料，请在操作前备份。导出包含明文，请妥善保管。
- 阅读和笔记可以离线使用。手写压感和掌托防误触取决于设备和系统支持。
- 在阅读工具栏点「AI」，或打开「我的 → AI 阅读助手」。可选 DeepSeek、智谱、通义千问、OpenAI 或自定义兼容接口。使用 HTTPS 地址。只有点「联网」才会检索网页，发送前可改检索词。搜索与模型服务均可能计费。使用 [DeepSeek 官方接口](https://api-docs.deepseek.com/zh-cn/guides/search/) 或[智谱官方接口](https://docs.bigmodel.cn/cn/guide/tools/web-search)时可共用对应的 API 密钥，也可单独配置 [Tavily](https://docs.tavily.com/documentation/api-reference/endpoint/search)。检索词会发送给搜索服务，相关网页摘要和授权的阅读内容会交给所选模型。点回答下方的网页来源核对原文。

## 查字、摘录与原页手写

- 在 EPUB 或 TXT 正文里长按选择单字、词语或成语，点「查字」。离线词典会提示上下文读音和相邻词语。单字可以看读音、部首、笔画、相关字形和已收录的释义，查看全书中的用例，或记入生字笔记。繁简切换只改变选文预览。部分生僻字只有字形资料，多音字需要结合语境判断。
- 在横向翻页模式下，选中文字后点选文菜单的「更多 → 调整」，用「上页」「下页」扩展选区，再拖动两端微调。跨章可分次选中并点「摘录」，在同一份随读笔记里写下想法。每段都能跳回原文。
- 阅读时把触控笔落在字旁可以直接写，停笔后自动保存。用手指时点中央，在上方「更多 → 原页手写」进入，点对勾保存。新笔迹逐笔记录对应的文字位置，旧笔迹沿用原来的整组定位。点橡皮可直接擦掉新旧笔迹。再点一次橡皮，选「仅本次」可保护已保存的笔迹。擦错了可撤销。可以从笔记历史恢复旧版。跨行圈画在重新排版后可能需要调整。想在空白纸上画图或做长笔记，点下方「手写」。
- PDF 工具栏里的「批注」使用原始页面坐标。多栏 PDF 重排阅读时，如果表格或跨栏段落顺序不对，可以切回原顺序。扫描件可先离线识别，再校改文字。
- 在「我的 → 查找功能与用法」里搜索「原页手写」「生僻字」或「跨页」，选择一本书试用。
- 支持侧键的笔可以按住侧键落笔擦除，松开后下一笔恢复书写。侧键误触时可在手写设置里关闭「侧键擦除」。系统能识别笔尾橡皮时，翻转笔也能擦。原页、PDF 和手写本共用这套操作。

## 听书、AI 与离线恢复

- 听书时点书页中央可以暂停、跳句或打开朗读设置。中英文可选不同声音。系统媒体控件也可暂停、继续和跳句。睡眠定时可以按分钟或章节结束，锁屏后的播放时间受设备后台管理影响。
- 问 AI 时先选内容范围。做多书对读时，可以点引用回到各本书。联网查证时会区分网页原文和摘要。可点来源核对，引文与数字仍需自行判断。需要在线模型时请自行在设备中配置服务和密钥。
- 在「我的 → 迁移与备份 → 本机快照」查看历史版本。快照最多保留 32 个版本、合计约 192 MiB，含笔记等记录，不含原书。它们与应用数据保存在同一台设备，卸载前仍需另存备份。
- 「我的 → 进度同步」可连接 WebDAV。第一台设备成功上传后，即使它已关机，另一台设备也能从网盘取得最后同步的位置。两端需有同一份图书或另行同步书籍。离线期间尚未上传的更改要等原设备联网后才会共享。移除设备名称只整理列表，撤销访问请在网盘中撤销相应应用密码。

## 给下一次更新保留签名

APK 使用本机专为 latice 创建的 Android 密钥签名，未上架应用市场。更新时请保留相同的应用 ID、签名密钥和 Windows 用户配置，并提高 android/AndroidManifest.xml 中的 versionCode。安装包不包含私钥。不要把签名原件与安装包一起分享。

在本项目的 Windows 工作区运行 npm run package:android 即可构建并验证 APK。构建需要 JDK 17、WSL Ubuntu 24.04，以及用于测试的 Microsoft Edge。签名资料单独放在 %LOCALAPPDATA%\latice\signing，口令由 Windows 当前用户保护，避免删除或移动用户配置。

## 验证与维护

在项目根目录运行以下检查。电脑浏览器加载签名 APK 的本地资源，无法代替手机实测。第二条模拟用旧版写入图书、书签和笔记，再让新版读取。第三条记录启动、快速点按与反向翻页，计时过程中请避免同时构建。其余检查分别覆盖长章尚未排完时的跳转和退出、原页逐笔定位与橡皮保护、键盘输入，以及笔记画布的局部重绘。最后一条直接使用绘图模块。

```powershell
node tests/polish-android.mjs --apk latice-Android.apk
node tests/polish-android.mjs --apk latice-Android.apk --from 交付/latice-Android-0.6.0.apk --stress
node tests/motion-android.mjs --apk latice-Android.apk
node tests/motion-android.mjs --apk latice-Android.apk --gestures
node tests/motion-android.mjs --apk latice-Android.apk --first-open
node tests/android.mjs --apk latice-Android.apk --preload
node tests/android.mjs --apk latice-Android.apk --imports
node tests/android.mjs --apk latice-Android.apk --first-page
node tests/android.mjs --apk latice-Android.apk --language
node tests/android.mjs --apk latice-Android.apk --pdf-ink
node tests/android.mjs --apk latice-Android.apk --long-chapter
node tests/android.mjs --apk latice-Android.apk --margin-ink
node tests/android.mjs --apk latice-Android.apk --keyboard
node tests/ink-refresh.mjs
```

`--first-open` 在空书库环境中打开第一本示例书，默认把浏览器 CPU 降速两倍。输出依次包含首个正文帧、通知原生层揭开封面、整章展开的耗时（毫秒），以及开书期间最长任务和页数。比较两个 APK 时，请在同一台电脑上交错运行多次，核对书名和页数，比较中位数。此测试用模拟接口接收开书通知，无法测量手机屏幕实际呈现的时刻。

字典随安装包分片保存。日常构建直接使用 `public/hanzi`。需要重新生成时运行 `python scripts/han-lexicon.py`，脚本读取固定版本的 [Unihan](https://unicode.org/reports/tr38/)、[《说文解字》电子资料](https://github.com/shuowenjiezi/shuowen/tree/6553a350763ce4feca2c5d1cc2cad7e594dc2975) 和 [pinyin-data](https://github.com/mozillazg/pinyin-data)，并核对下载文件。词典另用 `node scripts/word-lexicon.mjs` 生成，词义来自[中文维基词典离线数据](https://danielgregorini.github.io/koreader-dicts/en/zh-zh/)，读音参考[词组拼音数据](https://github.com/mozillazg/phrase-pinyin-data)。来源与许可随应用提供，可在「我的 → 关于 latice → 开源组件与许可」查看。

首页两段固定书摘使用 Noto Serif SC 600 的小型字形子集，完整阅读字体和 OFL 许可随包保留。常规构建直接使用 `assets/shelf.woff2`。修改 `src/shelf-excerpts.json` 后，请在已完成 `npm ci` 且安装了 FontTools 与 Brotli 的环境中运行 `python scripts/shelf-font.py`，并一起提交生成的字体。

上述脚本在浏览器中运行 APK 内的界面资源。检查系统分享、文件授权、启动遮罩和笔按键时，还需要在 Android 系统中安装 APK。不同厂商的手写笔事件和动画帧率需以真机为准。

# latice · Apple 原生工程

此包供 iPhone 和 iPad 构建或调试。已包含阅读内核、字体和示例书，不需要 Node.js 或运行电脑服务。当前在 Windows 上准备，尚未用 Apple SDK 编译、签名和真机验证。暂时保留原书及旧版备份。

## 只有 iPad 时

使用「latice-iPad-Swift-Playground.zip」。先从 App Store 安装 [Swift Playground](https://apps.apple.com/cn/app/swift-playground/id908519492)。在 iPad 的「文件」中轻点 ZIP 解压，然后用 Swift Playground 打开 latice.swiftpm，点顶部的运行按钮。先用示例书试读，写一条测试笔记，再退出重开检查是否保留。

此方式每次需从 Swift Playground 运行。只供试用，请勿把唯一一份书或笔记存在此处。与已安装的网页 App 存储分开。iPhone 不能运行 iPad 版 Swift Playground。系统版本以设备所在地区 App Store 显示的要求为准。

## 有 Mac 时

使用「latice-苹果原生版-Xcode工程.zip」。解压后双击「安装到设备.command」。需要 Xcode 16 或以上和匹配的设备支持，工程的最低部署目标是 iOS / iPadOS 16。

- 首次未选择开发团队或设备不唯一时，脚本会打开 Latice.xcodeproj。在 Xcode → Settings → Accounts 登录个人 Apple 账号。选择 Latice 项目及同名目标，在 Signing & Capabilities 中保持 Automatically manage signing，选择 Team。连接并解锁 iPhone 或 iPad，按提示信任电脑并启用开发者模式，选择真机后按 ⌘R。也可直接打开工程走同一流程。
- 以后使用同一份工程和团队。仅连接一台设备时，双击脚本并确认即可请求 Xcode 自动签名和安装。脚本不存密码，不会上传应用。若系统版本不支持 devicectl，请直接从 Xcode 运行。
- 普通个人团队的描述文件有效期为 7 天。到期后用相同团队和 Bundle ID 覆盖安装，先导出书库，避免卸载。正式分发需要开发者计划、可用的唯一 Bundle ID 及 App Store Connect 授权。不要直接上传调试包。
- 仅检查构建时运行「检查编译.command」，使用 iOS 模拟器 SDK，不会连接设备或申请签名。Mac Catalyst 目标也已启用，未在 Mac 验证。

## 使用与迁移

- 原生首页支持搜索、继续阅读、导入、笔记和手写。「全部书库」打开内置的完整阅读界面。导入多本书时请用「全部书库」中的加号。
- 外接键盘在原生书架可用 ⌘O 导入、⌘N 随手记、⇧⌘P 手写、⌘B 笔记。手写时用 ⌘Z 撤销、⇧⌘Z 重做、⌘S 保存。仅用 Apple Pencil 书写可在手写板的更多菜单里切换。
- 从旧版先导出「迁移书库」文件，在原生书架打开「… → 迁移与备份 → 迁移书库」导入。副本按应用保存在本机，卸载前先备份。此版本未接入跨设备自动同步。
- SwiftUI 书架、系统文件面板与 PencilKit 手写板配合 WKWebView 内的共用阅读内核。原文件及笔记保存在应用自己的 WebKit 本地存储。阅读资源仅从本应用包加载，回环地址固定为 127.0.0.1:41739，不开放局域网。更改地址、端口或 Bundle ID 前请先备份。
- AI 需要网络和你自己配置的服务。使用时所选文本、问题及相关上下文可能发给该服务，请先核对服务地址和隐私条款。发布前按实际服务与数据使用情况复核隐私声明。

[Apple 账号说明](https://developer.apple.com/help/account/basics/about-your-developer-account/) · [在 iPad 运行 App](https://support.apple.com/zh-cn/guide/playgrounds-ipad/itc650868b1f/ipados) · [TestFlight](https://developer.apple.com/testflight/)

import SwiftUI
import WebKit

struct Volume: Identifiable, Decodable {
    let id: String
    let title: String
    let author: String
    let format: String
    let opened, added, progress: Double
    let finished, favorite: Bool
}

struct ExportFile: Identifiable {
    let id = UUID()
    let url: URL
}

private final class ExportWriter {
    let destination: URL
    let handle: FileHandle
    var remaining: Int
    init(name: String, size: Int) throws {
        guard !name.isEmpty, name != ".", name != "..", name.utf8.count <= 255,
              !name.contains("/"), !name.contains("\\"), (0...536870912).contains(size) else {
            throw CocoaError(.fileWriteInvalidFileName)
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        destination = folder.appendingPathComponent(name)
        remaining = size
        try Data().write(to: destination)
        handle = try FileHandle(forWritingTo: destination)
    }
    func append(_ bytes: Data) throws {
        guard bytes.count <= remaining else { throw CocoaError(.fileWriteUnknown) }
        try handle.write(contentsOf: bytes)
        remaining -= bytes.count
    }
    deinit {
        try? handle.close()
        try? FileManager.default.removeItem(at: destination.deletingLastPathComponent())
    }
}

@MainActor
final class ReaderModel: NSObject, ObservableObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    @Published var books: [Volume] = []
    @Published var shelf = true
    @Published var ready = false
    @Published var importing = false
    @Published var issue: String?
    @Published var finishingInk = false
    @Published var ink: PencilRequest?
    @Published var export: ExportFile?
    private var writer: ExportWriter?
    private let server = ReaderServer()
    private var active = false
    private var reloadNeeded = true
    private var boot: Task<Void,Never>?
    private var penTask: Task<Void,Never>?
    private var penFailure = false
    private var penInterrupted = false
    private var lastLines: [[String:Any]]?

    lazy var web: WKWebView = {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "latice")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.allowsBackForwardNavigationGestures = false
        return view
    }()

    func start() {
        active = true
        server.start { [weak self] result in
            guard let self, self.active else { return }
            switch result {
            case .failure(let error):
                self.issue = "无法启动本机阅读服务。\n" + error.localizedDescription
            case .success(let url):
                if self.reloadNeeded {
                    self.reloadNeeded = false
                    self.ready = false
                    self.shelf = true
                    self.web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
                    self.boot?.cancel()
                    self.boot = Task { [weak self] in
                        try? await Task.sleep(nanoseconds: 20_000_000_000)
                        guard !Task.isCancelled, let self, !self.ready else { return }
                        self.issue = "打开书库超时。请检查设备剩余空间，再重试。"
                    }
                }
            }
        }
    }
    func background() {
        active = false
        if !ready { reloadNeeded = true }
        boot?.cancel()
        server.stop()
    }
    func retry() {
        if !ready { reloadNeeded = true }
        issue = nil
        start()
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        reloadNeeded = true
        ready = false
        if ink != nil { penInterrupted = true }
        if export == nil { writer = nil }
        if active { start() }
    }
    private func failed(_ error: Error) {
        if active && (error as NSError).code != NSURLErrorCancelled {
            boot?.cancel()
            reloadNeeded = true
            issue = "载入失败。\n" + error.localizedDescription
        }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }
    private func local(_ url: URL?) -> Bool {
        url?.scheme == "http" && url?.host == "127.0.0.1" && url?.port == 41739
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if local(url) && url?.path == "/" {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated, let url, url.scheme == "https" {
                UIApplication.shared.open(url)
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.webView === web, message.frameInfo.isMainFrame, local(message.frameInfo.request.url),
              let data = message.body as? [String:Any], let kind = data["kind"] as? String else {
            replyHandler(nil, "无效来源")
            return
        }
        do {
            switch kind {
            case "shelf":
                guard let records = data["books"] as? [[String:Any]] else { throw CocoaError(.coderInvalidValue) }
                books = try JSONDecoder().decode([Volume].self, from: JSONSerialization.data(withJSONObject: records))
                boot?.cancel()
                ready = true
            case "home":
                web.endEditing(true)
                shelf = true
            case "ink":
                guard let id = data["id"] as? String, let lines = data["lines"] as? [[String:Any]],
                      ink == nil, export == nil else { throw CocoaError(.coderInvalidValue) }
                penFailure = false
                penInterrupted = false
                lastLines = nil
                ink = PencilRequest(id: id, lines: lines, reference: data["reference"] as? String ?? "")
            case "export":
                guard writer == nil, let name = data["name"] as? String,
                      let size = data["size"] as? Int else { throw CocoaError(.fileWriteUnknown) }
                writer = try ExportWriter(name: name, size: size)
            case "write":
                guard let writer, export == nil, let base64 = data["data"] as? String, base64.count < 360000,
                      let bytes = Data(base64Encoded: base64) else { throw CocoaError(.fileWriteUnknown) }
                try writer.append(bytes)
            case "cancel":
                if export == nil { writer = nil }
            case "share":
                guard let writer, writer.remaining == 0, export == nil else { throw CocoaError(.fileWriteUnknown) }
                try writer.handle.close()
                export = ExportFile(url: writer.destination)
            default: throw CocoaError(.coderInvalidValue)
            }
            replyHandler(true, nil)
        } catch { replyHandler(nil, error.localizedDescription) }
    }

    func endExport() {
        writer = nil
    }

    private func send(_ message: [String:Any]) async throws {
        _ = try await web.callAsyncJavaScript("await window.laticeApple.receive(message); return true;",
                                              arguments: ["message": message], in: nil, in: .page)
    }
    func show(_ kind: String, id: String = "") {
        guard ready, shelf, !importing else { return }
        shelf = false
        Task {
            do { try await send(["kind": kind, "id": id]) }
            catch { issue = "无法打开，请返回书架重试。" }
        }
    }
    func importFile(_ url: URL) {
        guard ready, shelf, !importing else { return }
        importing = true
        Task {
            let access = url.startAccessingSecurityScopedResource()
            defer {
                if access { url.stopAccessingSecurityScopedResource() }
                importing = false
            }
            do {
                let file = try await Task.detached(priority: .userInitiated) {
                    try FileHandle(forReadingFrom: url)
                }.value
                defer { try? file.close() }
                try await send(["kind":"start", "name":url.lastPathComponent])
                while let bytes = try await Task.detached(priority: .userInitiated, operation: {
                    try file.read(upToCount: 262144)
                }).value, !bytes.isEmpty {
                    try await send(["kind":"chunk", "data":bytes.base64EncodedString()])
                }
                shelf = false
                try await send(["kind":"done"])
            } catch {
                try? await send(["kind":"abort"])
                issue = "文件读取失败。可以在「全部书库」中点加号，用系统文件面板直接导入。"
            }
        }
    }

    // Serialize edits so a save can never overtake the final PencilKit stroke.
    func changeInk(_ request: PencilRequest, lines: [[String:Any]]) {
        lastLines = lines
        guard !penInterrupted else { return }
        let previous = penTask
        penTask = Task { [weak self] in
            await previous?.value
            guard let self else { return }
            do {
                try await self.send(["kind":"strokes", "id":request.id, "lines":lines])
                self.penFailure = false
            } catch { self.penFailure = true }
        }
    }
    func finishInk(_ request: PencilRequest, save: Bool) {
        guard !finishingInk else { return }
        finishingInk = true
        Task {
            defer { finishingInk = false }
            await penTask?.value
            guard ink?.id == request.id else { return }
            do {
                guard ready else { throw CocoaError(.coderInvalidValue) }
                if penInterrupted {
                    // A WebKit restart discarded the editor. Preserve the canvas without replacing the old note.
                    let lines = lastLines ?? request.lines
                    if !lines.isEmpty {
                        try await send(["kind":"recover", "lines":lines, "reference":request.reference])
                        issue = "阅读页面已重启，笔迹已另存到随手记。"
                    }
                } else {
                    if penFailure, let lastLines {
                        try await send(["kind":"strokes", "id":request.id, "lines":lastLines])
                    }
                    try await send(["kind":"finish", "save":save])
                }
                ink = nil
                lastLines = nil
                penTask = nil
            } catch {
                issue = "无法回写笔记，请保留手写板并重试。"
            }
        }
    }
}

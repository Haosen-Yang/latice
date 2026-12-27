import SwiftUI
import UniformTypeIdentifiers
import WebKit

@main
struct LaticeApp: App {
    var body: some Scene {
        WindowGroup { RootView() }
    }
}

private struct ReaderSurface: UIViewRepresentable {
    let view: WKWebView
    func makeUIView(context: Context) -> WKWebView { view }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

private struct ExportPanel: UIViewControllerRepresentable {
    let file: ExportFile
    @Environment(\.dismiss) private var dismiss
    final class Coordinator: NSObject, UIDocumentPickerDelegate {
        let finish: () -> Void
        init(_ finish: @escaping () -> Void) { self.finish = finish }
        func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { finish() }
        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { finish() }
    }
    func makeCoordinator() -> Coordinator { Coordinator { dismiss() } }
    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        let picker = UIDocumentPickerViewController(forExporting: [file.url], asCopy: true)
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ uiViewController: UIDocumentPickerViewController, context: Context) {}
}

private struct RootView: View {
    @StateObject private var model = ReaderModel()
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var reveal = false
    var body: some View {
        ZStack {
            ReaderSurface(view: model.web)
                .ignoresSafeArea(.container)
                .allowsHitTesting(!model.shelf)
                .accessibilityHidden(model.shelf)
            if model.ready && model.shelf {
                Library(model: model)
                    .transition(.opacity)
            }
            if !model.ready {
                Color(uiColor: .systemBackground).ignoresSafeArea()
                VStack(spacing: 14) {
                    Image("Sign", bundle: ReaderServer.resources).resizable().scaledToFit().frame(width: 72)
                    Text("latice").font(.largeTitle.weight(.semibold))
                }
                .opacity(reveal || reduced ? 1 : 0.45)
                .scaleEffect(reveal || reduced ? 1 : 0.93)
                .onAppear { withAnimation(reduced ? nil : .easeOut(duration: 0.32)) { reveal = true } }
            }
        }
        .animation(reduced ? nil : .easeOut(duration: 0.2), value: model.ready)
        .animation(reduced ? nil : .easeOut(duration: 0.16), value: model.shelf)
        .onAppear { model.start() }
        .onChange(of: phase) { next in
            if next == .active { model.start() }
            if next == .background { model.background() }
        }
        .sheet(item: $model.export, onDismiss: model.endExport) { file in ExportPanel(file: file) }
        .fullScreenCover(item: $model.ink) { request in
            PencilSheet(request: request,
                        change: { model.changeInk(request, lines: $0) },
                        finish: { model.finishInk(request, save: $0) })
                .disabled(model.finishingInk)
                .alert("手写未保存", isPresented: Binding(get: { model.issue != nil }, set: { if !$0 { model.issue = nil } })) {
                    Button("好", role: .cancel) {}
                } message: { Text(model.issue ?? "") }
        }
        .alert("latice", isPresented: Binding(get: { model.issue != nil && model.ink == nil },
                                               set: { if !$0 { model.issue = nil } })) {
            Button("重试") { model.retry() }
            if model.ready { Button("好", role: .cancel) {} }
        } message: { Text(model.issue ?? "") }
    }
}

private struct Library: View {
    @ObservedObject var model: ReaderModel
    @State private var pickFile = false
    @State private var query = ""
    private var filtered: [Volume] {
        model.books.filter {
            query.isEmpty || ($0.title + " " + $0.author + " " + $0.format).localizedCaseInsensitiveContains(query)
        }.sorted { $0.added > $1.added }
    }
    private var recent: Volume? {
        guard query.isEmpty else { return nil }
        return model.books.filter { !$0.finished && $0.opened > 0 }.max { $0.opened < $1.opened }
    }
    private static let formats = "epub pdf docx doc xlsx csv tsv odt odp pptx ppt txt md markdown html htm fb2 cbz zip"
        .split(separator: " ").compactMap { UTType(filenameExtension: String($0)) }

    var body: some View {
        NavigationStack {
            List {
                if let book = recent {
                    Section("继续阅读") {
                        Button { model.show("open", id: book.id) } label: {
                            VStack(alignment: .leading, spacing: 12) {
                                VolumeRow(book: book)
                                ProgressView(value: min(1, max(0, book.progress)))
                                    .tint(.orange)
                            }
                            .padding(.vertical, 6)
                        }
                    }
                }
                if query.isEmpty {
                    Section {
                        Button { model.show("library") } label: { Label("全部书库", systemImage: "books.vertical") }
                        Button { model.show("notes") } label: { Label("笔记", systemImage: "note.text") }
                            .keyboardShortcut("b", modifiers: .command)
                        Button { model.show("ink") } label: { Label("手写", systemImage: "pencil.tip") }
                            .keyboardShortcut("p", modifiers: [.command, .shift])
                    }
                }
                Section(query.isEmpty ? "图书" : "搜索结果") {
                    ForEach(filtered) { book in
                        Button { model.show("open", id: book.id) } label: { VolumeRow(book: book) }
                    }
                    if filtered.isEmpty {
                        if query.isEmpty { Button("导入第一本书") { pickFile = true } }
                        else { Text("没有匹配的图书").foregroundStyle(.secondary) }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .tint(.primary)
            .navigationTitle("书架")
            .searchable(text: $query, prompt: "书名、作者或格式")
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Menu {
                        Button { model.show("ai") } label: { Label("AI 阅读助手", systemImage: "text.bubble") }
                        Button { model.show("devices") } label: { Label("迁移与备份", systemImage: "externaldrive") }
                        Button { model.show("settings") } label: { Label("阅读设置", systemImage: "textformat.size") }
                    } label: { Label("更多", systemImage: "ellipsis.circle") }
                }
                ToolbarItemGroup(placement: .navigationBarTrailing) {
                    Button { model.show("note") } label: { Label("随手记", systemImage: "square.and.pencil") }
                        .keyboardShortcut("n", modifiers: .command)
                    Button { pickFile = true } label: { Label("导入", systemImage: "plus") }
                        .keyboardShortcut("o", modifiers: .command)
                }
            }
        }
        .disabled(model.importing)
        .overlay {
            if model.importing {
                ProgressView("正在导入").padding(24)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            }
        }
        .fileImporter(isPresented: $pickFile, allowedContentTypes: Self.formats) { selection in
            switch selection {
            case .success(let url): model.importFile(url)
            case .failure(let error): model.issue = error.localizedDescription
            }
        }
    }
}

private struct VolumeRow: View {
    let book: Volume
    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: book.favorite ? "heart.fill" : "book.closed")
                .font(.title2).foregroundStyle(book.favorite ? Color.orange : Color.secondary)
            VStack(alignment: .leading, spacing: 4) {
                Text(book.title).font(.headline).lineLimit(2).multilineTextAlignment(.leading)
                Text([book.author, book.format.uppercased()].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            if book.finished { Image(systemName: "checkmark.circle").accessibilityLabel("已读完") }
            else if book.progress > 0 {
                Text(book.progress, format: .percent.precision(.fractionLength(0)))
                    .font(.footnote).monospacedDigit().foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 5)
        .contentShape(Rectangle())
    }
}

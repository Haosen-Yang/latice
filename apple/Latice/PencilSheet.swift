import SwiftUI
import PencilKit
import UIKit

struct PencilRequest: Identifiable {
    let id: String
    let lines: [[String: Any]]
    let reference: String
}

@MainActor
struct PencilSheet: View {
    private let reference: String
    private let finish: (Bool) -> Void
    @StateObject private var editor: PencilEditor
    @Environment(\.scenePhase) private var phase
    @State private var showReference = true
    @AppStorage("latice.pencil.only") private var pencilOnly = UIPencilInteraction.prefersPencilOnlyDrawing

    init(request: PencilRequest, change: @escaping ([[String: Any]]) -> Void, finish: @escaping (Bool) -> Void) {
        self.reference = request.reference
        self.finish = finish
        _editor = StateObject(wrappedValue: PencilEditor(lines: request.lines, change: change))
    }

    var body: some View {
        NavigationStack {
            Group {
                if editor.loaded {
                    GeometryReader { proxy in
                        VStack(spacing: 0) {
                            if showReference && !reference.isEmpty {
                                ScrollView {
                                    Text(reference)
                                        .font(.callout)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .padding(.horizontal)
                                }
                                .frame(height: min(96, proxy.size.height * 0.2))
                                .padding(.vertical, 8)
                            }
                            PaperView(page: editor.page, pencilOnly: pencilOnly)
                                .aspectRatio(5.0 / 3.0, contentMode: .fit)
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .padding(.horizontal, 8)
                            tools
                                .padding(.vertical, 6)
                        }
                    }
                } else {
                    Text("无法完整载入手写内容。请返回笔记，原笔迹已保留。")
                        .padding()
                }
            }
            .background(Color(uiColor: .systemGroupedBackground))
            .navigationTitle("手写")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button {
                        close(false)
                    } label: {
                        HStack(spacing: 3) {
                            Image(systemName: "chevron.left")
                            Text("笔记")
                        }
                    }
                    .keyboardShortcut(.escape, modifiers: [])
                    .disabled(editor.drawing)
                }
                ToolbarItemGroup(placement: .navigationBarTrailing) {
                    Button { editor.page.canvas.undoManager?.undo() } label: {
                        Label("撤销", systemImage: "arrow.uturn.backward")
                    }
                    .keyboardShortcut("z", modifiers: .command)
                    .disabled(editor.drawing || !editor.canUndo)
                    Button { editor.page.canvas.undoManager?.redo() } label: {
                        Label("重做", systemImage: "arrow.uturn.forward")
                    }
                    .keyboardShortcut("z", modifiers: [.shift, .command])
                    .disabled(editor.drawing || !editor.canRedo)
                    Button("保存") { close(true) }
                        .fontWeight(.semibold)
                        .keyboardShortcut("s", modifiers: .command)
                        .disabled(editor.drawing || !editor.loaded)
                }
            }
        }
        .interactiveDismissDisabled()
        .onChange(of: phase) { value in
            if value != .active && !editor.drawing { editor.flush() }
        }
    }

    private func close(_ save: Bool) {
        editor.flush()
        finish(save)
    }

    private var tools: some View {
        HStack(spacing: 4) {
            Picker("工具", selection: $editor.mode) {
                ForEach(Instrument.allCases, id: \.self) { tool in
                    Image(systemName: tool.symbol).accessibilityLabel(tool.title).tag(tool)
                }
            }
            .pickerStyle(.segmented)
            .frame(maxWidth: 210)

            Menu {
                Picker("颜色", selection: $editor.brush.color) {
                    ForEach(InkColor.allCases, id: \.self) { color in
                        Text(color.title).tag(color)
                    }
                }
            } label: {
                Circle().fill(Color(uiColor: editor.brush.color.value))
                    .frame(width: 24, height: 24)
                    .overlay(Circle().stroke(Color.secondary, lineWidth: 1))
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("颜色")
            .accessibilityValue(editor.brush.color.title)
            .disabled(editor.mode == .eraser)

            Menu {
                Picker("粗细", selection: $editor.brush.width) {
                    ForEach(1...12, id: \.self) { width in
                        Text("\(width)").tag(width)
                    }
                }
            } label: {
                Image(systemName: "line.3.horizontal.decrease").frame(width: 44, height: 44)
            }
            .accessibilityLabel("粗细")
            .accessibilityValue("\(editor.brush.width)")
            .disabled(editor.mode == .eraser)

            Menu {
                if UIDevice.current.userInterfaceIdiom == .pad {
                    Toggle("仅用 Apple Pencil 书写", isOn: $pencilOnly)
                }
                if !reference.isEmpty {
                    Toggle("显示原文", isOn: $showReference)
                }
                Button("复位缩放") { editor.page.fit() }
            } label: {
                Image(systemName: "ellipsis.circle").frame(width: 44, height: 44)
            }
            .accessibilityLabel("手写选项")
        }
        .disabled(editor.drawing)
        .padding(.horizontal, 8)
    }
}

private enum Instrument: CaseIterable {
    case pen, marker, eraser

    var symbol: String {
        switch self {
        case .pen: return "pencil.tip"
        case .marker: return "highlighter"
        case .eraser: return "eraser"
        }
    }

    var title: String {
        switch self {
        case .pen: return "钢笔"
        case .marker: return "荧光笔"
        case .eraser: return "整笔橡皮"
        }
    }
}

private enum InkColor: String, CaseIterable {
    case black = "#252831", blue = "#305dd1", red = "#be3d41", green = "#147965", amber = "#edac25"
    var title: String {
        switch self {
        case .black: return "墨黑"
        case .blue: return "蓝色"
        case .red: return "红色"
        case .green: return "松绿"
        case .amber: return "琥珀"
        }
    }

    var value: UIColor { Self.decode(rawValue) ?? .black }

    static func decode(_ hex: String) -> UIColor? {
        guard hex.count == 7, hex.first == "#", let rgb = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        return UIColor(red: CGFloat(rgb >> 16) / 255,
                       green: CGFloat((rgb >> 8) & 255) / 255,
                       blue: CGFloat(rgb & 255) / 255, alpha: 1)
    }
}

private struct Brush {
    var color: InkColor
    var width = 4
}

private struct PaperView: UIViewRepresentable {
    let page: PencilPage
    let pencilOnly: Bool

    func makeUIView(context: Context) -> PencilPage { page }

    func updateUIView(_ page: PencilPage, context: Context) {
        let restrict = UIDevice.current.userInterfaceIdiom == .pad && pencilOnly
        let policy: PKCanvasViewDrawingPolicy = restrict ? .pencilOnly : .anyInput
        if page.canvas.drawingPolicy != policy { page.canvas.drawingPolicy = policy }
    }
}

private final class PencilPage: UIView {
    private static let paper = CGSize(width: 1000, height: 600)
    let canvas = PKCanvasView(frame: CGRect(origin: .zero, size: PencilPage.paper))
    // Keep undo separate from the text editor that presented this sheet.
    private let history = UndoManager()
    override var undoManager: UndoManager? { history }

    override init(frame: CGRect) {
        super.init(frame: frame)
        history.levelsOfUndo = 80
        canvas.overrideUserInterfaceStyle = .light
        canvas.backgroundColor = .white
        canvas.contentSize = Self.paper
        canvas.contentInsetAdjustmentBehavior = .never
        canvas.bounces = false
        canvas.bouncesZoom = false
        canvas.showsHorizontalScrollIndicator = false
        canvas.showsVerticalScrollIndicator = false
        addSubview(canvas)
    }

    required init?(coder: NSCoder) { fatalError("Use init(frame:)") }

    override func layoutSubviews() {
        super.layoutSubviews()
        if canvas.frame != bounds {
            canvas.frame = bounds
            fit()
        }
    }

    func fit() {
        let scale = min(bounds.width / Self.paper.width, bounds.height / Self.paper.height)
        guard scale > 0 else { return }
        canvas.maximumZoomScale = max(4, scale * 4)
        canvas.minimumZoomScale = scale
        canvas.setZoomScale(scale, animated: false)
        canvas.setContentOffset(.zero, animated: false)
    }
}

@MainActor
private final class PencilEditor: NSObject, ObservableObject, PKCanvasViewDelegate, UIPencilInteractionDelegate {
    let page = PencilPage(frame: .zero)
    private let change: ([[String: Any]]) -> Void
    private(set) var loaded = true
    @Published private(set) var canUndo = false
    @Published private(set) var canRedo = false
    @Published private(set) var drawing = false
    private var previous = Instrument.eraser
    @Published var mode = Instrument.pen {
        didSet {
            if oldValue != mode { previous = oldValue }
            selectTool()
        }
    }
    @Published private var pen = Brush(color: .black)
    @Published private var marker = Brush(color: .amber)

    var brush: Brush {
        get { mode == .marker ? marker : pen }
        set {
            if mode == .marker { marker = newValue } else { pen = newValue }
            selectTool()
        }
    }

    // Vector erasure removes complete strokes. Creation dates survive erasure,
    // reordering and undo, so untouched JSON never goes through resampling.
    private var lines: [Date: [String: Any]] = [:]
    private var pending: Task<Void, Never>?
    private var strokeStyle = Brush(color: .black)

    init(lines input: [[String: Any]], change: @escaping ([[String: Any]]) -> Void) {
        self.change = change
        super.init()
        var strokes: [PKStroke] = []
        for (index, line) in input.enumerated() {
            let key = Date(timeIntervalSinceReferenceDate: Double(index + 1))
            guard let stroke = Self.decode(line, key: key) else {
                loaded = false
                return
            }
            strokes.append(stroke)
            lines[key] = line
        }
        let canvas = page.canvas
        canvas.drawing = PKDrawing(strokes: strokes)
        canvas.undoManager?.removeAllActions()
        selectTool()
        canvas.delegate = self
        let pencil = UIPencilInteraction()
        pencil.delegate = self
        canvas.addInteraction(pencil)
    }

    @available(iOS 17.5, macCatalyst 17.5, *)
    func pencilInteraction(_ interaction: UIPencilInteraction, didReceiveTap tap: UIPencilInteraction.Tap) {
        switchTool()
    }

    func pencilInteractionDidTap(_ interaction: UIPencilInteraction) {
        if #unavailable(iOS 17.5, macCatalyst 17.5) { switchTool() }
    }

    private func switchTool() {
        guard !drawing else { return }
        switch UIPencilInteraction.preferredTapAction {
        case .switchEraser: mode = mode == .eraser ? previous : .eraser
        case .switchPrevious: mode = previous
        default: break
        }
    }

    private func selectTool() {
        if mode == .eraser {
            page.canvas.tool = PKEraserTool(.vector)
        } else {
            let kind: PKInkingTool.InkType = mode == .marker ? .marker : .pen
            let range = kind.validWidthRange
            let width = CGFloat(brush.width * (mode == .marker ? 4 : 1))
            page.canvas.tool = PKInkingTool(kind, color: brush.color.value,
                                            width: min(range.upperBound, max(range.lowerBound, width)))
        }
    }

    func canvasViewDidBeginUsingTool(_ canvasView: PKCanvasView) {
        if mode != .eraser { strokeStyle = brush }
        drawing = true
        pending?.cancel()
    }

    func canvasViewDidEndUsingTool(_ canvasView: PKCanvasView) {
        drawing = false
        scheduleUpdate()
    }

    func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
        if !drawing { scheduleUpdate() }
    }

    private func scheduleUpdate() {
        // Wait for PencilKit to commit the stroke and close the undo group.
        pending?.cancel()
        pending = Task { @MainActor [weak self] in
            await Task.yield()
            guard !Task.isCancelled, let self else { return }
            self.collect()
            self.canUndo = self.page.canvas.undoManager?.canUndo == true
            self.canRedo = self.page.canvas.undoManager?.canRedo == true
            // Batch rapid strokes into a single message to the note editor.
            try? await Task.sleep(nanoseconds: 120_000_000)
            guard !Task.isCancelled else { return }
            self.flush()
        }
    }

    private func collect() {
        for stroke in page.canvas.drawing.strokes {
            let date = stroke.path.creationDate
            if lines[date] == nil {
                lines[date] = Self.encode(stroke, style: strokeStyle)
            }
        }
    }

    func flush() {
        pending?.cancel()
        guard loaded else { return }
        collect()
        let strokes = page.canvas.drawing.strokes
        let result = strokes.compactMap { lines[$0.path.creationDate] }
        if result.count == strokes.count { change(result) }
    }

    private static func decode(_ line: [String: Any], key: Date) -> PKStroke? {
        guard let hex = line["color"] as? String, let color = InkColor.decode(hex),
              let marker = line["marker"] as? Bool,
              let width = (line["width"] as? NSNumber)?.doubleValue, (1...12).contains(width),
              let points = line["points"] as? [[NSNumber]], !points.isEmpty else { return nil }
        var samples: [PKStrokePoint] = []
        for (index, point) in points.enumerated() {
            guard point.count == 3 else { return nil }
            let x = point[0].doubleValue, y = point[1].doubleValue, pressure = point[2].doubleValue
            guard x.isFinite, y.isFinite, pressure > 0, pressure <= 2 else { return nil }
            let size = width * (marker ? 4 : pressure)
            samples.append(PKStrokePoint(location: CGPoint(x: x, y: y), timeOffset: Double(index) / 120,
                                         size: CGSize(width: size, height: size),
                                         opacity: marker ? 0.32 : 1, force: CGFloat(pressure),
                                         azimuth: 0, altitude: .pi / 2))
        }
        let path = PKStrokePath(controlPoints: samples, creationDate: key)
        return PKStroke(ink: PKInk(marker ? .marker : .pen, color: color),
                        path: path, transform: .identity, mask: nil)
    }

    private static func encode(_ stroke: PKStroke, style: Brush) -> [String: Any]? {
        let points: [[Double]] = stroke.path.map { sample in
            let location = sample.location.applying(stroke.transform)
            let force = Double(sample.force)
            let pressure = force > 0 ? 0.4 + 1.2 * min(force, 1) : 1
            return [(Double(location.x) * 10).rounded() / 10,
                    (Double(location.y) * 10).rounded() / 10,
                    (pressure * 100).rounded() / 100]
        }
        guard !points.isEmpty else { return nil }
        return ["points": points, "color": style.color.rawValue, "width": style.width,
                "marker": stroke.ink.inkType == .marker]
    }
}

import ImageIO
import PaloAllyFilePreview
import PaloAllyKit
import PDFKit
import QuickLook
import SwiftUI
import UIKit

/// A file shown inside a page or a pane tab: QuickLook, except a PDF on the
/// Mac. There QuickLook embedded in a pane showed the first page only and
/// didn't scroll (10-27); PDFKit lays the pages one under another, as wide as
/// the pane, and scrolls with the wheel or trackpad.
struct EmbeddedPreview: View {
    let url: URL
    let revision: Int64

    var body: some View {
        #if targetEnvironment(macCatalyst)
        if url.pathExtension.lowercased() == "pdf" {
            PDFPreview(url: url, revision: revision)
        } else if ImagePreview.handles(url) {
            ImagePreview(url: url, revision: revision)
        } else {
            QuickLookView(url: url, revision: revision)
        }
        #else
        QuickLookView(url: url, revision: revision)
        #endif
    }
}

/// A picture at its full resolution, fitted to the pane, that zooms (a
/// trackpad's pinch, a double click between fitted and its own size). On the
/// Mac QuickLook embedded in a pane drew pictures small and blurred and
/// didn't zoom (11-05).
struct ImagePreview: UIViewRepresentable {
    let url: URL
    let revision: Int64

    static func handles(_ url: URL) -> Bool {
        ["png", "jpg", "jpeg", "gif", "heic", "heif", "webp", "tif", "tiff", "bmp"].contains(url.pathExtension.lowercased())
    }

    func makeUIView(context: Context) -> ZoomingImageView { ZoomingImageView() }

    func updateUIView(_ view: ZoomingImageView, context: Context) {
        view.show(url: url, revision: revision)
    }

    final class ZoomingImageView: UIScrollView, UIScrollViewDelegate {
        private let imageView = UIImageView()
        private var shown: (URL, Int64)?
        private var fittedFor: CGSize = .zero

        override init(frame: CGRect) {
            super.init(frame: frame)
            delegate = self
            backgroundColor = .secondarySystemBackground
            showsHorizontalScrollIndicator = true
            showsVerticalScrollIndicator = true
            decelerationRate = .fast
            imageView.contentMode = .scaleAspectFit
            addSubview(imageView)
            let twice = UITapGestureRecognizer(target: self, action: #selector(toggleZoom(_:)))
            twice.numberOfTapsRequired = 2
            addGestureRecognizer(twice)
        }

        required init?(coder: NSCoder) { fatalError() }

        /// Decoded off the main thread at most `maxPixels` on its longer side
        /// (ImageIO, from the file): a picture of 100 million pixels never
        /// becomes a bitmap of that size in memory.
        func show(url: URL, revision: Int64) {
            guard shown?.0 != url || shown?.1 != revision else { return }
            shown = (url, revision)
            let maxPixels = Self.maxPixels
            Task {
                let image = await Task.detached(priority: .userInitiated) { Self.downsampled(url, maxPixels: maxPixels) }.value
                guard shown?.0 == url, shown?.1 == revision else { return }
                imageView.image = image
                fittedFor = .zero
                setNeedsLayout()
            }
        }

        /// Room to zoom in on a large screen without a bitmap too big for a phone.
        static var maxPixels: Int {
            #if targetEnvironment(macCatalyst)
            4096
            #else
            3072
            #endif
        }

        nonisolated static func downsampled(_ url: URL, maxPixels: Int) -> UIImage? {
            guard let src = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
                  let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, [
                      kCGImageSourceCreateThumbnailFromImageAlways: true,
                      kCGImageSourceCreateThumbnailWithTransform: true,
                      kCGImageSourceShouldCacheImmediately: true,
                      kCGImageSourceThumbnailMaxPixelSize: maxPixels,
                  ] as CFDictionary)
            else { return nil }
            return UIImage(cgImage: cg)
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            guard let image = imageView.image, image.size.width > 0, image.size.height > 0, bounds.width > 0 else { return }
            if fittedFor != bounds.size {
                fittedFor = bounds.size
                // Fitted to the pane (never blown up past its own size), up to
                // 4 times its own size zoomed.
                zoomScale = 1
                imageView.frame = CGRect(origin: .zero, size: image.size)
                contentSize = image.size
                let fit = min(bounds.width / image.size.width, bounds.height / image.size.height, 1)
                minimumZoomScale = fit
                maximumZoomScale = max(4, fit)
                zoomScale = fit
            }
            center()
        }

        /// A picture smaller than the pane sits in its middle.
        private func center() {
            let dx = max(0, (bounds.width - contentSize.width) / 2)
            let dy = max(0, (bounds.height - contentSize.height) / 2)
            contentInset = UIEdgeInsets(top: dy, left: dx, bottom: dy, right: dx)
        }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? { imageView }
        func scrollViewDidZoom(_ scrollView: UIScrollView) { center() }

        @objc private func toggleZoom(_ tap: UITapGestureRecognizer) {
            let target = zoomScale > minimumZoomScale + 0.01 ? minimumZoomScale : min(max(1, minimumZoomScale * 2), maximumZoomScale)
            if target == minimumZoomScale {
                setZoomScale(target, animated: true)
            } else {
                let p = tap.location(in: imageView)
                let size = CGSize(width: bounds.width / target, height: bounds.height / target)
                zoom(to: CGRect(x: p.x - size.width / 2, y: p.y - size.height / 2, width: size.width, height: size.height), animated: true)
            }
        }
    }
}

/// A PDF, its pages in one column, fitted to the width.
struct PDFPreview: UIViewRepresentable {
    let url: URL
    let revision: Int64

    final class Coordinator {
        var url: URL?
        var revision: Int64 = 0
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.displayMode = .singlePageContinuous
        view.displayDirection = .vertical
        view.autoScales = true
        view.backgroundColor = .secondarySystemBackground
        load(view, context: context)
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {
        if context.coordinator.url != url || context.coordinator.revision != revision { load(view, context: context) }
    }

    /// A new revision of the same document keeps the page that was showing.
    private func load(_ view: PDFView, context: Context) {
        let page = view.currentPage.flatMap { view.document?.index(for: $0) }
        context.coordinator.url = url
        context.coordinator.revision = revision
        view.document = PDFDocument(url: url)
        if let page, let doc = view.document, page < doc.pageCount, let p = doc.page(at: page) { view.go(to: p) }
    }
}

/// The system previewer, embedded (the library's artifact detail uses it for
/// everything that isn't markdown or a web page).
struct QuickLookView: UIViewControllerRepresentable {
    let url: URL
    let revision: Int64

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIViewController(context: Context) -> QLPreviewController {
        let c = QLPreviewController()
        context.coordinator.url = url
        c.dataSource = context.coordinator
        return c
    }

    func updateUIViewController(_ controller: QLPreviewController, context: Context) {
        if context.coordinator.url != url || context.coordinator.revision != revision {
            context.coordinator.url = url
            context.coordinator.revision = revision
            controller.reloadData()
        }
    }

    final class Coordinator: NSObject, QLPreviewControllerDataSource {
        var url: URL?
        var revision: Int64 = 0

        func numberOfPreviewItems(in controller: QLPreviewController) -> Int { url == nil ? 0 : 1 }

        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
            (url ?? URL(fileURLWithPath: "/dev/null")) as NSURL
        }
    }
}

/// Full-screen system preview for things sent in the conversation: zoom, pan,
/// double-tap, swipe down to close, share / save / markup — all QuickLook's
/// own. Several attachments of one message page left and right.
@MainActor
enum QuickLookPresenter {
    struct Item {
        let url: URL
        let title: String?
        /// Set for library items: offers 「在产出物库中查看」.
        let artifactID: String?
    }

    static func present(_ items: [Item], startAt start: Int, in scene: UIWindowScene? = nil,
                        openInLibrary: @escaping (String) -> Void) {
        guard !items.isEmpty, let top = topController(in: scene) else { return }
        let first = min(max(start, 0), items.count - 1)
        #if targetEnvironment(macCatalyst)
        // The Mac: our own page over the conversation, as a picture's path in
        // a reply opens. Quick Look presented here doesn't stay in our sheet:
        // it goes to a window of its own and leaves the sheet behind it
        // empty (Office documents 11-14, pictures too 12-28). What only the
        // system draws opens in that window alone, by AppKit (the bundle's
        // QLPreviewPanel); without the bundle, presented bare (the window is
        // dimmed while it is open).
        let system = SentPreviewPage.bySystem(items[first].url)
        let same = items.indices.filter { SentPreviewPage.bySystem(items[$0].url) == system }
        let shown = same.map { items[$0] }
        let at = same.firstIndex(of: first) ?? 0
        guard system else {
            weak var presented: UIViewController?
            let pager = SentPreviewPager(count: shown.count, index: at)
            let page = NavigationStack {
                SentPreviewPage(items: shown, pager: pager) { then in presented?.dismiss(animated: true, completion: then) } openInLibrary: { openInLibrary($0) }
            }
            let controller = FileSheetController(rootView: AnyView(page))
            controller.modalPresentationStyle = .formSheet
            controller.preferredContentSize = CGSize(width: 960, height: 720)
            if shown.count > 1 { controller.step = { pager.step($0) } }
            presented = controller
            top.present(controller, animated: true)
            return
        }
        let spec: NSDictionary = ["paths": shown.map(\.url.path), "start": at]
        if let r = AppKitBundle.object?.perform(NSSelectorFromString("nativePreviewPanel:"), with: spec)?
            .takeUnretainedValue() as? String {
            debugLog("[ql] \(r)")
            return
        }
        let preview = AttachmentPreviewController(items: shown, start: at, openInLibrary: openInLibrary)
        preview.modalPresentationStyle = .automatic
        top.present(preview, animated: true)
        #else
        // A picture: our own viewer, at its full resolution and zooming
        // (QuickLook inside our page drew it small and blurred, 11-05).
        let tapped = items[first]
        if ImagePreview.handles(tapped.url) {
            let nav = UINavigationController(rootViewController: PhoneImagePage(url: tapped.url, title: tapped.title))
            nav.modalPresentationStyle = .fullScreen
            top.present(nav, animated: true)
            return
        }
        // A page of ours with QuickLook inside it, so the bar (and its ✕) is
        // ours: on its own, QuickLook went full screen on a long docx and
        // hid its Done for good, leaving no way out.
        let preview = AttachmentPreviewController(items: items, start: first, openInLibrary: openInLibrary)
        let nav = UINavigationController(rootViewController: PhonePreviewPage(preview: preview))
        nav.modalPresentationStyle = .fullScreen
        top.present(nav, animated: true)
        #endif
    }

    /// The controller to present from: in `scene` (the window the tap came
    /// from) when given; else the window in front. With several windows on
    /// the Mac, "a key window" alone found another window's.
    static func topController(in scene: UIWindowScene? = nil) -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let front = scenes.first { $0.activationState == .foregroundActive && ($0.keyWindow?.isKeyWindow ?? false) }
        let window = (scene ?? front).flatMap { $0.keyWindow ?? $0.windows.first }
            ?? scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? scenes.first?.windows.first
        var top = window?.rootViewController
        while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }

    /// A stable local file for a preview (QuickLook caches by URL): a new
    /// `revision` gets a new path so an updated artifact isn't shown stale.
    static func file(key: String, revision: Int64 = 0, name: String, data: () async throws -> Data) async throws -> URL {
        let safeKey = key.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: ":", with: "_")
        let dir = FileManager.default.temporaryDirectory
            .appendingPathComponent("previews", isDirectory: true)
            .appendingPathComponent("\(safeKey)-\(revision)", isDirectory: true)
        let safeName = (name as NSString).lastPathComponent.isEmpty ? "file" : (name as NSString).lastPathComponent
        let url = dir.appendingPathComponent(safeName)
        if FileManager.default.fileExists(atPath: url.path) { return url }
        let bytes = try await data()
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try bytes.write(to: url, options: .atomic)
        return url
    }
}

private final class PreviewItem: NSObject, QLPreviewItem {
    let previewItemURL: URL?
    let previewItemTitle: String?
    init(url: URL, title: String?) { previewItemURL = url; previewItemTitle = title }
}

private final class AttachmentPreviewController: QLPreviewController, QLPreviewControllerDataSource {
    private let items: [QuickLookPresenter.Item]
    private let previewItems: [PreviewItem]
    private let openInLibrary: (String) -> Void
    private var libraryButton: UIBarButtonItem?
    private var indexObservation: NSKeyValueObservation?

    init(items: [QuickLookPresenter.Item], start: Int, openInLibrary: @escaping (String) -> Void) {
        self.items = items
        self.previewItems = items.map { PreviewItem(url: $0.url, title: $0.title) }
        self.openInLibrary = openInLibrary
        super.init(nibName: nil, bundle: nil)
        dataSource = self
        currentPreviewItemIndex = start
        modalPresentationStyle = .fullScreen
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    /// Whose bar holds the buttons: the phone's page around it, or its own.
    private var barItem: UINavigationItem {
        #if targetEnvironment(macCatalyst)
        navigationItem
        #else
        (parent as? PhonePreviewPage)?.navigationItem ?? navigationItem
        #endif
    }

    var currentURL: URL? { items[safe: currentPreviewItemIndex]?.url }
    var currentTitle: String? { items[safe: currentPreviewItemIndex].map { $0.title ?? $0.url.lastPathComponent } }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        guard libraryButton == nil, items.contains(where: { $0.artifactID != nil }) else { return }
        let button = UIBarButtonItem(title: String(localized: "在成果中查看"), image: UIImage(systemName: "books.vertical"), primaryAction: UIAction { [weak self] _ in
            guard let self, let id = self.items[safe: self.currentPreviewItemIndex]?.artifactID else { return }
            self.dismiss(animated: true) { self.openInLibrary(id) }
        })
        button.accessibilityLabel = String(localized: "在成果中查看")
        libraryButton = button
        barItem.leftBarButtonItems = (barItem.leftBarButtonItems ?? []) + [button]
        updateLibraryButton()
        indexObservation = observe(\.currentPreviewItemIndex, options: [.new]) { controller, _ in
            MainActor.assumeIsolated { (controller as? AttachmentPreviewController)?.updateLibraryButton() }
        }
    }

    /// Only shown while the current page is a library item.
    private func updateLibraryButton() {
        libraryButton?.isHidden = items[safe: currentPreviewItemIndex]?.artifactID == nil
        #if !targetEnvironment(macCatalyst)
        (parent as? PhonePreviewPage)?.pageChanged()
        #endif
    }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { previewItems.count }

    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        updateLibraryButton()
        return previewItems[index]
    }
}

#if !targetEnvironment(macCatalyst)
/// The phone's preview page: our bar with ✕, the title, 共享 and
/// 在产出物库中查看; QuickLook inside it shows the file (zoom, paging) and
/// can't take the way out away when it goes full screen.
/// A picture full screen on a phone or iPad: ✕, its name, 共享, and the
/// picture fitted, pinching and double tapping to zoom.
private final class PhoneImagePage: UIViewController {
    private let url: URL
    private let name: String?

    init(url: URL, title: String?) {
        self.url = url
        self.name = title
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let image = ImagePreview.ZoomingImageView()
        image.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(image)
        NSLayoutConstraint.activate([
            image.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            image.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            image.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            image.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
        image.show(url: url, revision: 0)
        navigationItem.title = name ?? url.lastPathComponent
        navigationItem.largeTitleDisplayMode = .never
        navigationItem.leftBarButtonItems = [UIBarButtonItem(systemItem: .close, primaryAction: UIAction { [weak self] _ in
            self?.dismiss(animated: true)
        })]
        let share = UIBarButtonItem(systemItem: .action, primaryAction: UIAction { [weak self] _ in
            guard let self else { return }
            let sheet = UIActivityViewController(activityItems: [self.url], applicationActivities: nil)
            sheet.popoverPresentationController?.barButtonItem = self.navigationItem.rightBarButtonItems?.first
            self.present(sheet, animated: true)
        })
        share.accessibilityLabel = String(localized: "共享")
        navigationItem.rightBarButtonItems = [share]
    }
}

private final class PhonePreviewPage: UIViewController {
    private let preview: AttachmentPreviewController

    init(preview: AttachmentPreviewController) {
        self.preview = preview
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        addChild(preview)
        preview.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(preview.view)
        NSLayoutConstraint.activate([
            preview.view.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            preview.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            preview.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            preview.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
        preview.didMove(toParent: self)
        navigationItem.leftBarButtonItems = [UIBarButtonItem(systemItem: .close, primaryAction: UIAction { [weak self] _ in
            self?.dismiss(animated: true)
        })]
        let share = UIBarButtonItem(systemItem: .action, primaryAction: UIAction { [weak self] _ in self?.share() })
        share.accessibilityLabel = String(localized: "共享")
        navigationItem.rightBarButtonItems = [share]
        navigationItem.largeTitleDisplayMode = .never
        pageChanged()
    }

    func pageChanged() {
        navigationItem.title = preview.currentTitle
    }

    private func share() {
        guard let url = preview.currentURL else { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceItem = navigationItem.rightBarButtonItems?.first
        present(sheet, animated: true)
    }
}
#endif

private extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}

#if targetEnvironment(macCatalyst)
/// Which of a message's files is shown (moved by the page's ‹ › and by the
/// arrow keys, which its controller takes: a shortcut on the buttons got none
/// in a sheet).
@MainActor @Observable
private final class SentPreviewPager {
    let count: Int
    private(set) var index: Int
    init(count: Int, index: Int) { self.count = count; self.index = index }
    func canStep(_ by: Int) -> Bool { (0 ..< count).contains(index + by) }
    func step(_ by: Int) { if canStep(by) { index += by } }
}

/// What was sent in one message, over the conversation on the Mac: each file
/// by `LocalFilePreview` (a picture fits and zooms), the others of the
/// message a step away (‹ ›, or the arrow keys), closed with ✕, Esc or ⌘W.
private struct SentPreviewPage: View {
    let items: [QuickLookPresenter.Item]
    let pager: SentPreviewPager
    let close: ((() -> Void)?) -> Void
    let openInLibrary: (String) -> Void

    /// Drawn by the system's previewer only.
    static func bySystem(_ url: URL) -> Bool {
        switch PreviewKind.classify(name: url.lastPathComponent) {
        case .office, .quickLook: true
        default: false
        }
    }

    var body: some View {
        let item = items[pager.index]
        let name = item.url.lastPathComponent
        LocalFilePreview(url: item.url, kind: PreviewKind.classify(name: name), name: name,
                         sandbox: "file-" + FileCache.hashKey(item.url.path))
            .id(pager.index)
            .navigationTitle(item.title ?? name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button(role: .close) { close(nil) }
                        .tint(.primary)
                        .accessibilityLabel(Text("关闭", tableName: "Files"))
                }
                if items.count > 1 {
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        Button { pager.step(-1) } label: { Image(systemName: "chevron.left") }
                            .disabled(!pager.canStep(-1))
                            .accessibilityLabel(Text("上一个", tableName: "Files"))
                        Button { pager.step(1) } label: { Image(systemName: "chevron.right") }
                            .disabled(!pager.canStep(1))
                            .accessibilityLabel(Text("下一个", tableName: "Files"))
                    }
                }
                if let id = item.artifactID {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { close { openInLibrary(id) } } label: { Image(systemName: "books.vertical") }
                            .accessibilityLabel(Text("在成果中查看"))
                    }
                }
                ToolbarItem(placement: .topBarTrailing) { ShareLink(item: item.url) }
            }
            .tint(.primary)
            .accessibilityIdentifier("sent-preview")
    }
}
#endif

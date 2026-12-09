import ImageIO
import PaloAllyFilePreview
import PaloAllyKit
import QuickLook
import SwiftUI
import WebKit

/// An item of 成果, opened where it is on the computer: a file (or a
/// folder's page) in the file page, a folder of pictures one after another,
/// any other folder as its files. From a computer whose PaloAlly still copies
/// its items (no path), the copy's own view.
struct ArtifactDetailView: View {
    @Environment(AppStore.self) private var store
    let artifactID: String
    var inPane = false
    var close: (() -> Void)? = nil

    var body: some View {
        if let a = store.artifact(id: artifactID), !a.path.isEmpty {
            if a.missing {
                ContentUnavailableView {
                    Label { Text("已不在", tableName: "Library") } icon: { Image(systemName: "questionmark.folder") }
                } description: {
                    Text(verbatim: a.path)
                } actions: {
                    Button(role: .destructive) {
                        Task { try? await store.removeArtifact(a.id); close?() }
                    } label: { Text("删掉", tableName: "Library") }
                }
                .navigationTitle(a.title)
            } else if let file = a.openFilePath {
                FilePage(target: FileTarget(scope: .root, path: file, absolute: file), close: close, inPane: inPane, sandboxID: a.id)
                    .id(file)
            } else if a.view == "images" {
                // A pane's tab: its chip names it, no bar of its own.
                ArtifactGallery(artifact: a, titled: !inPane)
            } else {
                stacked { FileTreeScreen(scope: .artifact(a.id)) }
            }
        } else {
            ArtifactCopyView(artifactID: artifactID, inPane: inPane, close: close)
        }
    }

    /// A pane's tab has no navigation of its own: these push their pages in one.
    @ViewBuilder private func stacked(@ViewBuilder _ content: () -> some View) -> some View {
        if inPane {
            NavigationStack { content().modifier(InContentNavigationBar()) }
        } else {
            content()
        }
    }
}

/// A folder of pictures in 成果: one after another down the page, each
/// opening full screen, where a swipe goes to the next.
struct ArtifactGallery: View {
    @Environment(AppStore.self) private var store
    let artifact: Artifact
    var titled = true
    @State private var opened: Opened?

    struct Opened: Identifiable { let id: String }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 12) {
                ForEach(artifact.imageFiles, id: \.self) { path in
                    GalleryPicture(artifactID: artifact.id, path: path, version: artifact.updatedAt)
                        .contentShape(.rect)
                        .onTapGesture { opened = Opened(id: path) }
                        .accessibilityAddTraits(.isButton)
                        .accessibilityLabel(Text(verbatim: (path as NSString).lastPathComponent))
                }
            }
            .padding(16)
        }
        .navigationTitle(titled ? artifact.title : "")
        .navigationBarTitleDisplayMode(.inline)
        .fullScreenCover(item: $opened) { start in
            GalleryPager(artifact: artifact, start: start.id) { opened = nil }
                .environment(store)
        }
        .accessibilityIdentifier("artifact-gallery")
    }
}

/// The pictures full screen, swiped through.
private struct GalleryPager: View {
    let artifact: Artifact
    let start: String
    let close: () -> Void
    @State private var current: String = ""

    var body: some View {
        TabView(selection: $current) {
            ForEach(artifact.imageFiles, id: \.self) { path in
                GalleryPicture(artifactID: artifact.id, path: path, version: artifact.updatedAt, large: true)
                    .tag(path)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        .background(Color.black.ignoresSafeArea())
        .overlay(alignment: .topTrailing) {
            Button(action: close) {
                Image(systemName: "xmark").font(.body.weight(.semibold)).frame(width: 32, height: 32)
            }
            .buttonStyle(.glass)
            .buttonBorderShape(.circle)
            .tint(.primary)
            .keyboardShortcut(.cancelAction)
            .accessibilityLabel(Text("关闭"))
            .padding(16)
        }
        .onAppear { current = start }
    }
}

/// One picture of an item, read from the computer and kept for a while.
private struct GalleryPicture: View {
    @Environment(AppStore.self) private var store
    let artifactID: String
    let path: String
    let version: Int64
    var large = false
    @State private var image: UIImage?
    @State private var failed = false

    private static let cache = NSCache<NSString, UIImage>()
    private var key: String { "\(artifactID)/\(path)/\(version)/\(large)" }

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFit()
            } else if failed {
                Image(systemName: "photo").font(.largeTitle).foregroundStyle(.tertiary)
                    .frame(maxWidth: .infinity, minHeight: 160)
            } else {
                ProgressView().frame(maxWidth: .infinity, minHeight: 160)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: large ? .infinity : nil)
        .task(id: key) { await load() }
    }

    private func load() async {
        if let hit = Self.cache.object(forKey: key as NSString) { image = hit; return }
        guard let data = try? await store.readArtifact(id: artifactID, path: path).data,
              let picture = Self.downsampled(data, maxPixels: large ? 4096 : 1600) else { failed = true; return }
        Self.cache.setObject(picture, forKey: key as NSString)
        image = picture
    }

    private static func downsampled(_ data: Data, maxPixels: Int) -> UIImage? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil),
              let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, [
                  kCGImageSourceCreateThumbnailFromImageAlways: true,
                  kCGImageSourceCreateThumbnailWithTransform: true,
                  kCGImageSourceThumbnailMaxPixelSize: maxPixels,
              ] as CFDictionary)
        else { return UIImage(data: data) }
        return UIImage(cgImage: cg)
    }
}

/// An item a computer copied into its own folder (before 成果 kept paths):
/// read through `artifact.read`, its files one at a time.
struct ArtifactCopyView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let artifactID: String
    /// A tab of the right pane: its chip already names the item, so no bar
    /// or strip; its actions are a floating ⋯ at the top right.
    var inPane = false
    /// Closes that tab.
    var close: (() -> Void)? = nil
    @State private var selectedPath: String?
    /// The file on screen, on the device (in the downloaded files' cache).
    @State private var content: Loaded?
    /// Markdown shown as its source text instead of rendered.
    @State private var showSource = false
    /// The download-then-share sheet, for 分享/导出 before the file is here.
    @State private var shareTarget: FileShareTarget?

    struct Loaded: Equatable {
        let path: String
        let fileURL: URL
    }

    private var artifact: Artifact? { store.artifact(id: artifactID) }

    @ViewBuilder var body: some View {
        if inPane {
            main
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .documentCardContent()
                .overlay(alignment: .topTrailing) { if let artifact { paneMenu(artifact).documentMenuPlacement() } }
                .fileShareSheet(item: $shareTarget)
                .accessibilityIdentifier("artifact-tab")
        } else {
            page
        }
    }

    /// Any size opens here: downloaded to the device with progress (the
    /// same downloader as the file page and the conversation's files), kept
    /// by the item's version, so a second open, or a live item that didn't
    /// change, needs nothing from the computer; a new version comes while the
    /// old one stays on screen.
    private var main: some View {
        Group {
            if let artifact {
                let path = currentPath(artifact)
                let info = store.artifactFileInfo(id: artifact.id, path: path)
                RemoteFileView(source: .artifact(id: artifact.id, path: path), name: fileName(path),
                               size: info.flatMap { $0.size > 0 ? $0.size : nil }, version: info?.version) { url in
                    preview(artifact, path: path, url: url)
                        .onAppear { content = Loaded(path: path, fileURL: url) }
                        .onChange(of: url) { content = Loaded(path: path, fileURL: url) }
                }
                .id(path)
            } else {
                ContentUnavailableView("找不到了", systemImage: "questionmark.folder")
            }
        }
    }

    private func fileName(_ path: String) -> String {
        (path as NSString).lastPathComponent.isEmpty ? "file" : (path as NSString).lastPathComponent
    }

    /// The current file's size.
    private func currentSize(_ a: Artifact) -> Int64 {
        a.files.first { $0.path == currentPath(a) }?.size ?? 0
    }

    /// The download-then-share target for the current file.
    private func makeShareTarget(_ a: Artifact) -> FileShareTarget {
        let path = currentPath(a)
        return FileShareTarget(name: fileName(path), size: currentSize(a), source: .remote(.artifact(id: a.id, path: path)))
    }

    /// What is on screen is the current file (not the one before a switch).
    private func shownURL(_ a: Artifact) -> URL? {
        content.flatMap { $0.path == currentPath(a) ? $0.fileURL : nil }
    }

    private var page: some View {
        main
        .navigationTitle(artifact?.title ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let artifact {
                if artifact.files.count > 1 {
                    ToolbarItem(placement: .topBarTrailing) {
                        Menu {
                            Picker("文件", selection: Binding(get: { currentPath(artifact) }, set: { selectedPath = $0 })) {
                                ForEach(artifact.files, id: \.path) { f in
                                    Text("\(f.path)  \(Copy.byteSize(f.size))").tag(f.path)
                                }
                            }
                        } label: {
                            Image(systemName: "doc.on.doc")
                        }
                        .tint(.primary)
                        .accessibilityLabel("换一个文件看")
                    }
                }
                // The less frequent actions share one menu, so the title keeps
                // its room (an iPad panel was down to 「每日…」); share and close
                // stay on the bar.
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button {
                            Task { try? await store.setPinned(artifact, !artifact.pinned) }
                        } label: {
                            Label(artifact.pinned ? String(localized: "取消置顶") : String(localized: "置顶"), systemImage: artifact.pinned ? "pin.slash" : "pin")
                        }
                        if hasSource(artifact) {
                            Button {
                                showSource.toggle()
                            } label: {
                                Label(showSource ? String(localized: "查看排版") : String(localized: "查看源码"),
                                      systemImage: showSource ? "doc.richtext" : "chevron.left.forwardslash.chevron.right")
                            }
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                    .tint(.primary)
                    .accessibilityLabel("更多")
                }
                if let url = shownURL(artifact) {
                    ToolbarItem(placement: .topBarTrailing) {
                        ShareLink(item: url)
                            .tint(.primary)
                    }
                } else {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { shareTarget = makeShareTarget(artifact) } label: {
                            Image(systemName: "square.and.arrow.up")
                        }
                        .tint(.primary)
                        .accessibilityLabel(Text("分享 / 导出"))
                    }
                }
            }
        }
        // The Mac (in 成果 beside the conversation): to the column's top, back,
        // its title and one menu floating (MacPageStrip).
        .macPageTop(artifact?.title ?? "", back: { dismiss() }, trailing: artifact.map { AnyView(macMenu($0)) })
        .fileShareSheet(item: $shareTarget)
    }

    /// The tab's ⋯: the strip's menu, and closing the tab.
    private func paneMenu(_ artifact: Artifact) -> some View {
        MacStripMenu(label: String(localized: "更多")) {
            menuItems(artifact)
            DocumentMenuItems()
            if let close {
                Divider()
                Button(action: close) {
                    Label { Text("关闭标签", tableName: "Files") } icon: { Image(systemName: "xmark") }
                }
            }
        }
    }

    /// The Mac's strip: the bar's actions in one menu.
    private func macMenu(_ artifact: Artifact) -> some View {
        MacStripMenu(label: String(localized: "更多")) { menuItems(artifact) }
    }

    @ViewBuilder private func menuItems(_ artifact: Artifact) -> some View {
        if let url = shownURL(artifact) {
            ShareLink(item: url) { Label("共享", systemImage: "square.and.arrow.up") }
        } else {
            Button { shareTarget = makeShareTarget(artifact) } label: {
                Label("共享", systemImage: "square.and.arrow.up")
            }
        }
        Button {
            Task { try? await store.setPinned(artifact, !artifact.pinned) }
        } label: {
            Label(artifact.pinned ? String(localized: "取消置顶") : String(localized: "置顶"), systemImage: artifact.pinned ? "pin.slash" : "pin")
        }
        if hasSource(artifact) {
            Button {
                showSource.toggle()
            } label: {
                Label(showSource ? String(localized: "查看排版") : String(localized: "查看源码"),
                      systemImage: showSource ? "doc.richtext" : "chevron.left.forwardslash.chevron.right")
            }
        }
        if artifact.files.count > 1 {
            Picker("文件", selection: Binding(get: { currentPath(artifact) }, set: { selectedPath = $0 })) {
                ForEach(artifact.files, id: \.path) { f in
                    Text("\(f.path)  \(Copy.byteSize(f.size))").tag(f.path)
                }
            }
            .pickerStyle(.menu)
        }
    }

    private func currentPath(_ a: Artifact) -> String {
        selectedPath ?? (a.mainFile.isEmpty ? (a.files.first?.path ?? "") : a.mainFile)
    }

    /// How the file opens: the one classifier the file page uses too, the
    /// item's declared type a hint for its main file.
    private func kind(_ a: Artifact, _ path: String) -> PreviewKind {
        let hint: PreviewKind.Hint? = path == a.mainFile ? (a.previewStyle == .markdown ? .markdown : a.previewStyle == .html ? .html : nil) : nil
        return PreviewKind.classify(name: path, hint: hint)
    }

    /// Markdown and web pages can be read as their source.
    private func hasSource(_ a: Artifact) -> Bool {
        let k = kind(a, currentPath(a))
        return k == .markdown || k == .html
    }

    private func preview(_ a: Artifact, path: String, url: URL) -> some View {
        LocalFilePreview(url: url, kind: kind(a, path), name: path, revision: a.updatedAt, raw: showSource,
                         imageSource: store.markdownImages(artifactID: a.id, documentPath: path), sandbox: a.id)
    }
}

// MARK: - HTML (sandboxed, offline)

/// WKWebView with all network loads blocked by a content rule list. Links
/// don't navigate. Each library item is its own origin (a host under the
/// reserved .invalid domain, so nothing could ever be fetched from it) in a
/// persistent store of its own, so a page's localStorage (a checklist's
/// ticks) survives closing it, and pages can't read each other's.
struct SandboxedHTMLView: UIViewRepresentable {
    let html: String
    let artifactID: String
    /// The pictures published beside the page, read from the item itself
    /// (relative paths inside it only). Without one they show as stubs.
    var images: FilePreviewWebView.ImageSource?
    /// A page too big to hold as a string (over 5 MB): loaded from its file
    /// instead (its folder readable, still nothing from the network; its
    /// pictures inside it, its storage not kept per item).
    var fileURL: URL? = nil

    init(html: String, artifactID: String, images: FilePreviewWebView.ImageSource? = nil, fileURL: URL? = nil) {
        self.html = html
        self.artifactID = artifactID
        self.images = images
        self.fileURL = fileURL
    }

    /// Content rule lists don't support regex disjunctions: one rule per
    /// scheme, or the whole list fails to compile (and the page never loads).
    static let rules = """
    [{"trigger":{"url-filter":".*"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^about:"},"action":{"type":"ignore-previous-rules"}},
     {"trigger":{"url-filter":"^data:"},"action":{"type":"ignore-previous-rules"}},
     {"trigger":{"url-filter":"^blob:"},"action":{"type":"ignore-previous-rules"}},
     {"trigger":{"url-filter":"^https://[^/]*\\\\.artifact\\\\.paloally\\\\.invalid/"},"action":{"type":"ignore-previous-rules"}}]
    """

    /// The same, letting the page's own file (and its folder) load.
    static let fileRules = rules.replacingOccurrences(of: #"{"trigger":{"url-filter":"^about:"}"#,
                                                      with: #"{"trigger":{"url-filter":"^file:"},"action":{"type":"ignore-previous-rules"}},{"trigger":{"url-filter":"^about:"}"#)

    /// Library pages only; never shared with anything else that browses.
    @MainActor static let dataStore = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "6F1C2E1A-6A3B-4C55-9C7E-2D0B5B0A7A11")!)

    /// https://<id>.artifact.paloally.invalid/: the item's own origin.
    static func origin(for artifactID: String) -> URL? {
        let host = String(artifactID.lowercased().map { $0.isLetter || $0.isNumber ? $0 : "-" })
        return URL(string: "https://\(host.isEmpty ? "page" : host).artifact.paloally.invalid/")
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        context.coordinator.imageBridge.install(in: config)
        config.websiteDataStore = Self.dataStore
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.isOpaque = false
        view.backgroundColor = .clear
        context.coordinator.webView = view
        context.coordinator.imageBridge.attach(view)
        context.coordinator.load(html, baseURL: Self.origin(for: artifactID), images: images, fileURL: fileURL)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        context.coordinator.load(html, baseURL: Self.origin(for: artifactID), images: images, fileURL: fileURL)
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        weak var webView: WKWebView?
        private var loaded: String?
        private var ruleList: WKContentRuleList?
        /// Where the page was scrolled when a new version replaced it.
        private var restore: CGPoint?
        let imageBridge = HTMLImageBridge()

        func load(_ html: String, baseURL: URL?, images: FilePreviewWebView.ImageSource?, fileURL: URL? = nil) {
            let marker = fileURL.map { "file:" + $0.path } ?? html
            guard marker != loaded, let webView else { return }
            // A new version of the page on screen: back to where it was read.
            restore = loaded == nil ? nil : webView.scrollView.contentOffset
            loaded = marker
            imageBridge.reset(source: images)
            Task {
                // Never render without the network block in place.
                if let fileURL {
                    guard let list = try? await WKContentRuleListStore.default()
                        .compileContentRuleList(forIdentifier: "paloally.offline.file", encodedContentRuleList: SandboxedHTMLView.fileRules)
                    else { return }
                    webView.configuration.userContentController.removeAllContentRuleLists()
                    webView.configuration.userContentController.add(list)
                    webView.loadFileURL(fileURL, allowingReadAccessTo: fileURL.deletingLastPathComponent())
                    return
                }
                if ruleList == nil {
                    ruleList = try? await WKContentRuleListStore.default()
                        .compileContentRuleList(forIdentifier: "paloally.offline", encodedContentRuleList: SandboxedHTMLView.rules)
                }
                guard let ruleList else { return }
                webView.configuration.userContentController.removeAllContentRuleLists()
                webView.configuration.userContentController.add(ruleList)
                webView.loadHTMLString(html, baseURL: baseURL)
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard let target = restore, target.y > 0 || target.x > 0 else { return }
            restore = nil
            // A page that builds itself with script grows after it finishes:
            // try again as it does, for a second at most.
            Task { @MainActor [weak webView] in
                for _ in 0..<10 {
                    guard let webView else { return }
                    let sv = webView.scrollView
                    let maxY = max(0, sv.contentSize.height - sv.bounds.height + sv.adjustedContentInset.bottom)
                    let maxX = max(0, sv.contentSize.width - sv.bounds.width)
                    sv.setContentOffset(CGPoint(x: min(target.x, maxX), y: min(target.y, maxY)), animated: false)
                    if maxY >= target.y { debugLog("[html] new version, back to y \(Int(target.y))"); return }
                    try? await Task.sleep(for: .milliseconds(100))
                }
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            // Only the initial document load and in-page anchors.
            if action.navigationType == .other || action.request.url?.scheme == "about" { return .allow }
            // A page loaded from its file: that file only.
            if action.request.url?.isFileURL == true, action.navigationType != .linkActivated { return .allow }
            return .cancel
        }
    }
}

#Preview {
    let model = WindowModel.demo()
    NavigationStack { ArtifactDetailView(artifactID: "ar1") }
        .environment(model)
        .environment(model.store!)
}

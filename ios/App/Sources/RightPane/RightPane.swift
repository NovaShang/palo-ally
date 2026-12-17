import PaloAllyFilePreview
import PaloAllyKit
import SwiftUI

/// The pane at the right of a session, a workspace or Palo (workbench-prd §7):
/// a row of tabs on glass, and the tab's page under it. The first tabs are
/// pinned, 等你 (with its count), 成果, 待办 and 文件; files and web pages
/// open as tabs after them. Which tabs are open, which shows, and whether the pane is
/// open is kept on the computer per `key` (`PaneTabsKey`), so every device
/// shows the same one; whether it is open is each window's own once it has
/// opened or closed it (`WindowModel.editPane`).
///
/// Wide screens set it beside the content; on a phone `.rightPaneCover(...)`
/// shows `PhonePane` instead (no tabs, modal previews).
struct RightPane: View {
    /// `PaneTabsKey.palo`, `.session(id)` or `.workspace(id)`.
    let key: String
    /// A workspace's files are its active tile's session's.
    var activeSessionID: String? = nil
    /// Phone: the pane is a cover and closes by being dismissed.
    var onClose: (() -> Void)? = nil

    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store
    @State private var pages = WebTabPages()
    @State private var pageByTab: [Int: WebTabPage] = [:]
    /// A file's tab with unsaved changes asked to close: its path.
    @State private var askClose: String?

    private var hub: PaneTabsHub { PaneTabsHub.shared(for: store) }
    private var state: TabsState { hub.state(for: key) }

    /// Whose items 等你 lists: everything in the assistant's pane, an agent's own in its.
    private var pendingFilter: PendingFilter { .pane(key: key, activeSessionID: activeSessionID, store: store) }

    /// Where the files tab and previews read from.
    private var scope: FileScope { RightPaneScope.resolve(key: key, activeSessionID: activeSessionID, store: store) }

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("RightPane")
        #endif
        VStack(spacing: 0) {
            RightPaneTabBar(
                tabs: state.tabs, active: state.active, key: key, pages: pageByTab,
                pendingCount: pendingFilter.items(in: store).count,
                select: { hub.activate(key, at: $0) },
                close: { requestClose($0) },
                unsaved: { tab in tab.kind == PaneTab.preview && FileEditSessions.shared.isDirty(editKey(tab.path ?? "")) },
                addWeb: { model.editPane(key) { $0.openWeb(key, url: "") } },
                split: splitWorkspaceID == nil ? nil : { i in state.tabs.indices.contains(i) ? openInSplit(state.tabs[i]) : () },
                drag: splitWorkspaceID == nil ? nil : tabDrag)
            content
        }
        .background(Color(.systemGroupedBackground).ignoresSafeArea())
        // A hairline at its edge: a white page met a white conversation with
        // nothing between them (10-30).
        .overlay(alignment: .leading) {
            Rectangle().fill(Color(.separator)).frame(width: 1).ignoresSafeArea()
        }
        .environment(\.placesAsColumns, true)
        .task(id: store.connection.isOnline) { if store.connection.isOnline { await hub.load() } }
        .onChange(of: state.tabs, initial: true) { _, tabs in pageByTab = pages.reconcile(tabs) }
        .modifier(UnsavedChangesDialog(
            asking: Binding(get: { askClose != nil }, set: { if !$0 { askClose = nil } }),
            name: ((askClose ?? "") as NSString).lastPathComponent,
            save: { saveThenClose() },
            discard: { if let path = askClose { closeFile(path) } }))
        .accessibilityIdentifier("right-pane")
    }

    /// A file's tab being edited, on this pane.
    private func editKey(_ path: String) -> String { FileEditSessions.key(store: store, pane: key, path: path) }

    /// A tab closed: a file with unsaved changes asks first (保存 / 不保存 / 取消).
    private func requestClose(_ index: Int) {
        guard let tab = state.tabs.indices.contains(index) ? state.tabs[index] : nil else { return }
        if tab.kind == PaneTab.preview, let path = tab.path {
            if FileEditSessions.shared.isDirty(editKey(path)) {
                askClose = path
                return
            }
            FileEditSessions.shared.end(editKey(path))
        }
        hub.close(key, at: index)
    }

    private func closeFile(_ path: String) {
        askClose = nil
        FileEditSessions.shared.end(editKey(path))
        if let i = state.tabs.firstIndex(where: { $0.kind == PaneTab.preview && $0.path == path }) { hub.close(key, at: i) }
    }

    private func saveThenClose() {
        guard let path = askClose, let session = FileEditSessions.shared.session(editKey(path)) else { return }
        Task {
            // Refused (changed on the computer): the tab stays, its bar up.
            if await session.save(store: store) { closeFile(path) }
        }
    }

    /// A file with unsaved edits stays in the pane (a card doesn't edit):
    /// saved or discarded first.
    private func hasUnsavedEdits(_ tab: PaneTab) -> Bool {
        guard tab.kind == PaneTab.preview, let path = tab.path else { return false }
        return FileEditSessions.shared.isDirty(editKey(path))
    }

    // MARK: 文档分屏

    /// A workspace's pane (the Mac, iPads): its documents can go onto the
    /// canvas as cards of their own.
    private var splitWorkspaceID: String? {
        guard key.hasPrefix("ws:"), onClose == nil else { return nil }
        return String(key.dropFirst(3))
    }

    /// 在分屏中打开: the document as a card (its tab leaves the pane).
    private func openInSplit(_ tab: PaneTab) {
        guard let ws = splitWorkspaceID, let doc = DocumentLeaf(tab: tab), !hasUnsavedEdits(tab) else { return }
        Task { try? await model.openInSplit(doc, in: ws) }
    }

    /// The entry a document's ⋯ adds in a workspace's pane.
    private func splitMenu(_ tab: PaneTab) -> [DocumentMenuItem] {
        guard splitWorkspaceID != nil, DocumentLeaf(tab: tab) != nil, !hasUnsavedEdits(tab) else { return [] }
        return [DocumentMenuItem(title: String(localized: "在分屏中打开", table: "Files"), systemImage: "rectangle.split.2x1") {
            openInSplit(tab)
        }]
    }

    /// A document's tab dragged out of the strip onto the workspace's canvas
    /// (the Mac; on an iPad pressed first, then moved): the canvas shows
    /// where it would land; let go there, the tab leaves the pane.
    private var tabDrag: TabDrag {
        TabDrag(
            accepts: { DocumentLeaf(tab: $0) != nil && !hasUnsavedEdits($0) },
            begin: { tab, point in
                guard let doc = DocumentLeaf(tab: tab) else { return false }
                let info = TileInfo(name: DocumentCardContent.name(doc, store: store), symbol: DocumentCardContent.symbol(doc))
                return model.documentDrop?.begin(doc, info: info, at: point) ?? false
            },
            move: { model.documentDrop?.move(to: $0) },
            end: { tab, point, commit in
                let landed = model.documentDrop?.end(at: point, commit: commit) ?? false
                if landed, let ws = splitWorkspaceID, let doc = DocumentLeaf(tab: tab) {
                    model.closeDocumentTab(doc, in: ws)
                    model.activate(tile: doc.id, in: ws)
                }
                return landed
            })
    }

    // The web pages stay in the tree, hidden, so they keep their place;
    // anything else is made when its tab is shown.
    private var content: some View {
        let active = state.activeTab
        let activePage = pageByTab[state.active]
        return VStack(spacing: 0) {
            // A web tab's controls in a bar of their own at the top, as a
            // browser has them, the page under it (they floated over the
            // page's bottom before, 10-30). Its tab names the site.
            if let activePage, active?.kind == PaneTab.web {
                let index = state.active
                WebPageControls(page: activePage) { text in
                    guard let url = activePage.go(text) else { return }
                    activePage.startURL = url
                    hub.retargetWeb(key, at: index, url: url)
                }
                .id(ObjectIdentifier(activePage))
            }
            ZStack {
                ForEach(pages.pages, id: \.startURLIdentity) { page in
                    let shown = page === activePage && active?.kind == PaneTab.web
                    WebTabHost(page: page)
                        .opacity(shown ? 1 : 0)
                        .allowsHitTesting(shown)
                        .accessibilityHidden(!shown)
                }
                if let active, active.kind != PaneTab.web { other(active) }
            }
        }
    }

    @ViewBuilder private func other(_ tab: PaneTab) -> some View {
        switch tab.kind {
        case PaneTab.library:
            LibraryTab()
                .environment(\.libraryScope, .pane(key: key, activeSessionID: activeSessionID, store: store))
                // An item opens as its own tab, as a file from 文件 does.
                .environment(\.libraryOpensTab) { id in model.editPane(key) { $0.openArtifact(key, id: id) } }
        case PaneTab.pending:
            PendingPaneView(filter: pendingFilter)
        case PaneTab.backlog:
            BacklogView(palID: RightPaneScope.palID(of: scope))
                .id(RightPaneScope.palID(of: scope) ?? "palo")
        case PaneTab.artifact:
            let index = state.active
            ArtifactDetailView(artifactID: tab.path ?? "", inPane: true, close: { requestClose(index) })
                .environment(\.documentMenu, splitMenu(tab))
                .id(tab)
        case PaneTab.files:
            NavigationStack {
                // No ✕ either: the toolbar's 右侧栏 button puts the pane away.
                FileTreeScreen(scope: scope,
                               onOpenFile: { file in model.editPane(key) { $0.openPreview(key, path: file.absolute ?? file.path) } })
                    .modifier(InContentNavigationBar())
            }
            .id(scope)
        case PaneTab.preview:
            // An absolute path reads from anywhere on the computer, so a
            // workspace's preview stays on its file whichever pane is active;
            // a tab kept before (relative) reads from the pane's files.
            // The tab's chip names the file: no bar of its own, its actions in a ⋯.
            let index = state.active
            let path = tab.path ?? ""
            FilePage(target: FileTarget(scope: tab.isAbsolutePreview ? .root : scope, path: path),
                     close: { requestClose(index) }, inPane: true,
                     fallbackScope: tab.isAbsolutePreview ? scope : nil,
                     editKey: { editKey($0) },
                     retarget: { hub.retargetPreview(key, at: index, path: $0) })
                .environment(\.documentMenu, splitMenu(tab))
                .id(tab)
        default:
            ContentUnavailableView(String(localized: "这个标签打不开", table: "Files"), systemImage: "questionmark.square.dashed")
        }
    }
}

/// Where a pane's files are: Palo's computer files, a session's folder, or
/// (a workspace) the active tile's session's.
enum RightPaneScope {
    @MainActor
    static func resolve(key: String, activeSessionID: String?, store: AppStore) -> FileScope {
        if key == PaneTabsKey.palo { return .palo }
        if key.hasPrefix("pal:") { return .pal(String(key.dropFirst(4))) }
        if key.hasPrefix("ws:") {
            let wsID = String(key.dropFirst(3))
            let members = store.workspace(id: wsID)?.memberIds ?? []
            // Palo's pane in use: Palo's files.
            if activeSessionID == LayoutTree.paloPane { return .palo }
            if let id = activeSessionID ?? members.first { return .pal(id) }
        }
        return .palo
    }

    /// The session whose 成果 lead; nil for Palo.
    static func palID(of scope: FileScope) -> String? { scope.kind == .pal ? scope.id : nil }
}

/// What a pane's 成果 shows at first, following where the owner is:
/// everything in the assistant's, an agent's own in its, a workspace's
/// agents' in its (as its 等你 does); one tap shows 全部.
enum LibraryScope: Equatable {
    case all
    case agent(String)
    case workspace([String])

    @MainActor
    static func pane(key: String, activeSessionID: String?, store: AppStore) -> LibraryScope {
        if key.hasPrefix("ws:") { return .workspace(store.workspace(id: String(key.dropFirst(3)))?.memberIds ?? []) }
        let scope = RightPaneScope.resolve(key: key, activeSessionID: activeSessionID, store: store)
        return RightPaneScope.palID(of: scope).map { .agent($0) } ?? .all
    }

    /// Whose items it narrows to; nil: everything.
    var sources: Set<String>? {
        switch self {
        case .all: nil
        case .agent(let id): [id]
        case .workspace(let ids): Set(ids)
        }
    }

    /// 这个 agent / 这个工作区, the choice beside 全部.
    var narrowedTitle: String {
        switch self {
        case .workspace: String(localized: "这个工作区", table: "Library")
        default: String(localized: "这个 agent", table: "Library")
        }
    }

    /// When the narrowed list is empty.
    var emptyLine: String {
        switch self {
        case .workspace: String(localized: "这个工作区的 agent 还没发过成果。", table: "Library")
        default: String(localized: "这个 agent 还没发过成果。", table: "Library")
        }
    }
}

/// 成果: the list with its items pushed over it, or a folder's tree in its place.
struct LibraryTab: View {
    @Environment(WindowModel.self) private var model

    var body: some View {
        @Bindable var model = model
        if let scope = model.filesPanel {
            FilesPanel(scope: scope)
        } else {
            NavigationStack(path: $model.libraryPath) {
                LibraryView()
                    .modifier(InContentNavigationBar())
                    // The Mac: the pane's tabs already say 成果 (no second title).
                    .macBarHidden()
            }
        }
    }
}

private extension WebTabPage {
    var startURLIdentity: ObjectIdentifier { ObjectIdentifier(self) }
}

// MARK: - the tab row

/// What the tab strip scrolls to keep in sight.
private struct TabsShown: Equatable {
    let count: Int
    let active: Int
}

/// A tab dragged out of the strip (`RightPane.tabDrag`); points in the window.
/// `begin` is false when the canvas doesn't take it (too narrow), `end`
/// true when the tab landed as a card.
struct TabDrag {
    let accepts: (PaneTab) -> Bool
    let begin: (PaneTab, CGPoint) -> Bool
    let move: (CGPoint) -> Void
    let end: (PaneTab, CGPoint, Bool) -> Bool
}

private struct RightPaneTabBar: View {
    let tabs: [PaneTab]
    let active: Int
    let key: String
    let pages: [Int: WebTabPage]
    /// 等你's count, on its chip.
    var pendingCount = 0
    let select: (Int) -> Void
    let close: (Int) -> Void
    /// A file's tab with unsaved changes: a dot on its chip.
    let unsaved: (PaneTab) -> Bool
    let addWeb: () -> Void
    /// 在分屏中打开 for a document's tab (a workspace's pane).
    var split: ((Int) -> Void)? = nil
    /// A document's tab dragged onto the canvas (a workspace's pane: the
    /// Mac, an iPad).
    var drag: TabDrag? = nil
    /// The tab being dragged out, while it is.
    @State private var dragging: PaneTab?
    @GestureState private var pressing = false
    /// An iPad's chip held long enough to be lifted by moving: the strip
    /// stops scrolling under it until the finger is up.
    @GestureState private var held = false
    /// An iPad's drag that didn't start (the canvas too narrow): the rest
    /// of that touch does nothing.
    @State private var refused = false
    /// The moves of an iPad's drag, for its log line.
    @State private var moves = 0

    var body: some View {
        GlassEffectContainer(spacing: 8) {
            HStack(spacing: 8) {
                tabStrip
                Button(action: addWeb) {
                    Image(systemName: "plus").frame(width: 32, height: 32).contentShape(.circle)
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .circle)
                .accessibilityLabel(String(localized: "新网页", table: "Files"))
                // No ✕ for the pane: the toolbar's 右侧栏 button puts it away.
            }
            .font(.system(size: 13, weight: .semibold))
            .tint(.primary)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
        }
    }

    private var tabStrip: some View {
        // Read here, not in ForEach's rows: their reads aren't observed.
        let unsavedTabs = Set(tabs.indices.filter { unsaved(tabs[$0]) })
        return ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(Array(tabs.enumerated()), id: \.offset) { i, tab in
                        tabButton(i, tab, unsaved: unsavedTabs.contains(i)).id(i)
                    }
                }
                .padding(4)
            }
            // The shown tab stays in sight in a narrow pane, a new one too:
            // after the strip has laid it out, else a file opened from the
            // conversation showed with its tab off the strip's end.
            .onChange(of: TabsShown(count: tabs.count, active: active), initial: true) { _, shown in
                Task { @MainActor in withAnimation(.snappy) { proxy.scrollTo(shown.active) } }
            }
            // A chip held on an iPad: its finger moving lifts it rather
            // than scroll the strip (set before it moves, so the strip's
            // pan never starts).
            .scrollDisabled(held || (!Platform.isMac && dragging != nil))
        }
        .glassEffect(.regular, in: .capsule)
    }

    private func tabButton(_ i: Int, _ tab: PaneTab, unsaved: Bool) -> some View {
        let isActive = i == active
        let page = pages[i]
        let isWeb = tab.kind == PaneTab.web
        // Select and close are sibling buttons: a tap over a nested close button would swallow it.
        return HStack(spacing: 0) {
            Button { select(i) } label: {
                HStack(spacing: 5) {
                    Image(systemName: icon(tab)).font(.system(size: 11)).foregroundStyle(.secondary)
                    TabTitle(tab: tab, page: page)
                        .lineLimit(1)
                    if tab.kind == PaneTab.pending, pendingCount > 0 {
                        Text(pendingCount > 99 ? "99+" : "\(pendingCount)")
                            .font(.caption2.weight(.bold).monospacedDigit())
                            .foregroundStyle(.black.opacity(0.85))
                            .padding(.horizontal, 5)
                            .frame(minWidth: 16, minHeight: 16)
                            .background(StatusDot.color(.waiting), in: .capsule)
                            .accessibilityLabel(String(localized: "\(pendingCount) 件等你"))
                    }
                    if unsaved {
                        Circle()
                            .fill(.primary.opacity(0.55))
                            .frame(width: 6, height: 6)
                            .accessibilityLabel(String(localized: "未保存", table: "Files"))
                    }
                }
                .padding(.leading, 10)
                .padding(.trailing, i < PaneTabsKey.pinnedCount ? 10 : 4)
                .frame(height: 28)
                .contentShape(.capsule)
            }
            .buttonStyle(.plain)
            .help(isWeb ? (page?.address ?? tab.url ?? "") : (tab.path ?? ""))
            if i >= PaneTabsKey.pinnedCount {
                Button { close(i) } label: {
                    Image(systemName: "xmark").font(.system(size: 9, weight: .bold)).foregroundStyle(.secondary)
                        .frame(width: 22, height: 28).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(String(localized: "关闭标签", table: "Files"))
            }
        }
        .frame(maxWidth: 180)
        .background(isActive ? AnyShapeStyle(.primary.opacity(0.12)) : AnyShapeStyle(.clear), in: .capsule)
        .contentShape(.capsule)
        .scaleEffect(!Platform.isMac && dragging == tab ? 1.08 : 1)
        .animation(.snappy(duration: 0.2), value: !Platform.isMac && dragging == tab)
        .contextMenu { if i >= PaneTabsKey.pinnedCount { menu(i, tab, page: page) } }
        .simultaneousGesture(Platform.isMac ? dragOut(tab) : liftOut(tab),
                             including: drag?.accepts(tab) == true ? .all : .subviews)
        .onChange(of: pressing) { _, now in
            // A drag the system took away (a context menu, a call): nothing lands.
            if !now, let t = dragging {
                dragging = nil
                _ = drag?.end(t, .zero, false)
                if !Platform.isMac { debugLog("[tabdrag] cancel: taken away after \(moves) moves") }
            }
            if !now { refused = false }
        }
        .sensoryFeedback(.impact(weight: .light), trigger: dragging == tab) { _, lifted in lifted && !Platform.isMac }
        .accessibilityAddTraits(isActive ? .isSelected : [])
    }

    /// A document's chip pulled out of the strip; a click still selects it.
    private func dragOut(_ tab: PaneTab) -> AnyGesture<Void> {
        AnyGesture(DragGesture(minimumDistance: 6, coordinateSpace: .global)
            .updating($pressing) { _, state, _ in state = true }
            .onChanged { v in
                guard let drag else { return }
                if dragging == nil {
                    dragging = tab
                    _ = drag.begin(tab, v.location)
                }
                drag.move(v.location)
            }
            .onEnded { v in
                guard let t = dragging else { return }
                dragging = nil
                _ = drag?.end(t, v.location, true)
            }
            .map { _ in () })
    }

    /// An iPad's chip: pressed for a moment, then moved, it lifts (a light
    /// tap, a little larger) and goes where the finger goes, as iPadOS lifts
    /// an item; let go over the canvas it docks there, anywhere else it
    /// settles back. A swipe straight away still scrolls the strip (the
    /// press gives up past 10 pt), a tap still selects, and a press held
    /// still still brings up the chip's menu: nothing lifts until the
    /// finger moves 8 pt after the press. A pointer's click held, then
    /// moved, does the same.
    private func liftOut(_ tab: PaneTab) -> AnyGesture<Void> {
        AnyGesture(LongPressGesture(minimumDuration: 0.35, maximumDistance: 10)
            .sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .global))
            .updating($pressing) { _, state, _ in state = true }
            .updating($held) { value, state, _ in
                if case .second(true, _) = value { state = true }
            }
            .onChanged { value in
                guard case .second(true, let v?) = value, let drag, !refused else { return }
                if dragging == nil {
                    guard hypot(v.translation.width, v.translation.height) >= 8 else { return }
                    guard drag.begin(tab, v.location) else {
                        refused = true
                        debugLog("[tabdrag] lift refused: no canvas takes it (too narrow, or none shown)")
                        return
                    }
                    dragging = tab
                    moves = 0
                    debugLog("[tabdrag] lift \(tab.kind) at \(Int(v.location.x)),\(Int(v.location.y))")
                }
                moves += 1
                if moves == 1 || moves % 30 == 0 {
                    debugLog("[tabdrag] move \(moves) at \(Int(v.location.x)),\(Int(v.location.y))")
                }
                drag.move(v.location)
            }
            .onEnded { value in
                refused = false
                guard let t = dragging else { return }
                dragging = nil
                let at = if case .second(_, let v?) = value { v.location } else { CGPoint.zero }
                let landed = drag?.end(t, at, true) ?? false
                debugLog("[tabdrag] \(landed ? "drop: a card" : "cancel: let go off the canvas") at \(Int(at.x)),\(Int(at.y)) after \(moves) moves")
            }
            .map { _ in () })
    }

    /// A file's or a page's actions, on its chip.
    @ViewBuilder private func menu(_ i: Int, _ tab: PaneTab, page: WebTabPage?) -> some View {
        if tab.kind == PaneTab.web {
            let address = page.map { $0.address.isEmpty ? $0.startURL : $0.address } ?? tab.url ?? ""
            if let url = URL(string: address), !address.isEmpty {
                Button {
                    UIApplication.shared.open(url)
                } label: {
                    Label { Text("在浏览器中打开", tableName: "Files") } icon: { Image(systemName: "safari") }
                }
                Button {
                    UIPasteboard.general.string = address
                } label: {
                    Label { Text("拷贝网址", tableName: "Files") } icon: { Image(systemName: "link") }
                }
            }
            if let page {
                Button { page.reloadOrStop() } label: {
                    Label { Text("刷新", tableName: "Files") } icon: { Image(systemName: "arrow.clockwise") }
                }
            }
        } else if tab.kind == PaneTab.preview, let path = tab.path {
            Button {
                UIPasteboard.general.string = path
            } label: {
                Label { Text("拷贝路径", tableName: "Files") } icon: { Image(systemName: "doc.on.doc") }
            }
        }
        if let split, DocumentLeaf(tab: tab) != nil {
            Button { split(i) } label: {
                Label { Text("在分屏中打开", tableName: "Files") } icon: { Image(systemName: "rectangle.split.2x1") }
            }
        }
        Divider()
        Button { close(i) } label: {
            Label { Text("关闭标签", tableName: "Files") } icon: { Image(systemName: "xmark") }
        }
    }

    private func icon(_ tab: PaneTab) -> String {
        switch tab.kind {
        case PaneTab.library: "square.grid.2x2"
        case PaneTab.files: "folder"
        case PaneTab.preview: "doc.text"
        case PaneTab.artifact: "square.stack"
        case PaneTab.web: "globe"
        case PaneTab.pending: "tray"
        case PaneTab.backlog: "checklist"
        default: "questionmark.square"
        }
    }
}

/// A web tab's address being typed, in its controls: all of it selected;
/// Return loads it, Esc (or a click elsewhere) puts the site back.
private struct WebAddressField: View {
    @ObservedObject var page: WebTabPage
    let submit: (String) -> Void
    let cancel: () -> Void
    @State private var text = ""
    @State private var selection: TextSelection?
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: "globe").font(.system(size: 11)).foregroundStyle(.secondary)
            TextField(String(localized: "输入网址或搜索", table: "Files"), text: $text, selection: $selection)
                .textFieldStyle(.plain)
                .font(.system(size: 13))
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.webSearch)
                .submitLabel(.go)
                .focused($focused)
                .onSubmit { submit(text) }
                .onKeyPress(.escape) { cancel(); return .handled }
                .accessibilityIdentifier("web-address")
        }
        .padding(.leading, 10)
        .padding(.trailing, 4)
        .frame(maxWidth: .infinity, minHeight: 28, maxHeight: 28)
        .onAppear {
            text = page.address.isEmpty ? page.startURL : page.address
            Task { @MainActor in
                focused = true
                selection = TextSelection(range: text.startIndex..<text.endIndex)
            }
        }
        .onChange(of: focused) { was, now in if was, !now { cancel() } }
    }
}

/// A web tab's controls, a glass bar above the page as a browser's: back,
/// forward, reload, the address across the rest (a click types one in its
/// place: Return loads, Esc or a click elsewhere puts it back) and ⋯.
private struct WebPageControls: View {
    @ObservedObject var page: WebTabPage
    let go: (String) -> Void
    @State private var editing = false

    private var address: String { page.address.isEmpty ? page.startURL : page.address }

    var body: some View {
        HStack(spacing: 0) {
            button("chevron.backward", String(localized: "后退", table: "Files")) { page.webView.goBack() }
                .disabled(!page.canGoBack)
            button("chevron.forward", String(localized: "前进", table: "Files")) { page.webView.goForward() }
                .disabled(!page.canGoForward)
            button(page.isLoading ? "xmark" : "arrow.clockwise", String(localized: "刷新", table: "Files")) { page.reloadOrStop() }
            Group {
                if editing {
                    WebAddressField(page: page, submit: { go($0); editing = false }, cancel: { editing = false })
                } else {
                    Button { editing = true } label: {
                        Group {
                            if address.isEmpty {
                                Text("输入网址或搜索", tableName: "Files").foregroundStyle(.secondary)
                            } else {
                                Text(verbatim: WebAddress.label(for: address))
                            }
                        }
                        .font(.system(size: 13, weight: .medium))
                        .lineLimit(1)
                        .padding(.horizontal, 10)
                        .frame(maxWidth: .infinity, minHeight: 28, alignment: .leading)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .help(address)
                    .accessibilityIdentifier("web-site")
                }
            }
            .frame(maxWidth: .infinity)
            .background(.fill.tertiary, in: .capsule)
            .padding(.horizontal, 4)
            menu
        }
        .font(.system(size: 13, weight: .semibold))
        .tint(.primary)
        .padding(.horizontal, 4)
        .frame(height: 38)
        .glassEffect(.regular, in: .capsule)
        .padding(.horizontal, 10)
        .padding(.bottom, 6)
        .onAppear {
            // A new tab has no address yet: it opens typing.
            if page.startURL.isEmpty && page.address.isEmpty { editing = true }
            #if DEBUG
            // `-demoPaneTabs address`: the address being typed.
            if UserDefaults.standard.string(forKey: "demoPaneTabs") == "address" { editing = true }
            #endif
        }
    }

    private var menu: some View {
        Menu {
            if let url = URL(string: address), !address.isEmpty {
                Button { UIApplication.shared.open(url) } label: {
                    Label { Text("在浏览器中打开", tableName: "Files") } icon: { Image(systemName: "safari") }
                }
                Button { UIPasteboard.general.string = address } label: {
                    Label { Text("拷贝网址", tableName: "Files") } icon: { Image(systemName: "link") }
                }
                ShareLink(item: url) {
                    Label { Text("共享", tableName: "Files") } icon: { Image(systemName: "square.and.arrow.up") }
                }
            }
        } label: {
            Image(systemName: "ellipsis")
                .frame(width: 32, height: 32)
                .contentShape(.circle)
        }
        .macMenuHitArea()
        .menuIndicator(.hidden)
        .frame(width: 32, height: 32)
        .accessibilityLabel(String(localized: "更多", table: "Files"))
    }

    private func button(_ symbol: String, _ label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .frame(width: 32, height: 32)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

private struct TabTitle: View {
    let tab: PaneTab
    let page: WebTabPage?

    var body: some View {
        switch tab.kind {
        case PaneTab.library: Text(String(localized: "成果"))
        case PaneTab.files: Text(String(localized: "文件", table: "Files"))
        case PaneTab.preview: Text(verbatim: ((tab.path ?? "") as NSString).lastPathComponent)
        case PaneTab.artifact: ArtifactTabTitle(id: tab.path ?? "")
        case PaneTab.pending: Text(String(localized: "等你", table: "Files"))
        case PaneTab.backlog: Text(String(localized: "待办", table: "Files"))
        case PaneTab.web:
            if let page { LiveTitle(page: page, fallback: tab.url ?? "") } else { Text(verbatim: WebAddress.label(for: tab.url ?? "")) }
        default: Text(verbatim: tab.kind)
        }
    }

    private struct LiveTitle: View {
        @ObservedObject var page: WebTabPage
        let fallback: String
        var body: some View {
            if !page.title.isEmpty { Text(verbatim: page.title) }
            else if !fallback.isEmpty { Text(verbatim: WebAddress.label(for: fallback)) }
            else { Text(String(localized: "新网页", table: "Files")) }
        }
    }
}

/// An item of 成果's title, as it is now.
private struct ArtifactTabTitle: View {
    @Environment(AppStore.self) private var store
    let id: String

    var body: some View {
        let title = store.artifact(id: id)?.title ?? ""
        Text(verbatim: title.isEmpty ? String(localized: "成果") : title)
    }
}

// MARK: - the phone's cover

extension View {
    /// Phone: the pane full screen over this view, shown while `isPresented`.
    func rightPaneCover(isPresented: Binding<Bool>, key: String, activeSessionID: String? = nil) -> some View {
        modifier(RightPaneCover(isPresented: isPresented, key: key, activeSessionID: activeSessionID))
    }
}

private struct RightPaneCover: ViewModifier {
    @Binding var isPresented: Bool
    let key: String
    let activeSessionID: String?
    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store

    /// How far the page has been dragged back to the right by its left edge.
    @State private var drag: CGFloat = 0

    func body(content: Content) -> some View {
        // Slides in from the right like a pushed page (the owner's ask), not
        // up from the bottom; a swipe from its left edge takes it back.
        content.overlay {
            GeometryReader { proxy in
                if isPresented {
                    PhonePane(key: key, activeSessionID: activeSessionID, onClose: close)
                        .environment(model)
                        .environment(store)
                        .id([AnyHashable(ObjectIdentifier(store)), AnyHashable(key)])
                        .background(Color(.systemBackground).ignoresSafeArea())
                        .overlay(alignment: .leading) { edgeSwipe(width: proxy.size.width) }
                        .offset(x: drag)
                        .transition(.move(edge: .trailing))
                }
            }
        }
        .animation(.snappy(duration: 0.32), value: isPresented)
    }

    private func close() { isPresented = false }

    /// The page's left edge: dragged right, the page follows; let go past a
    /// third of the width (or flicked), it goes, else it springs back.
    private func edgeSwipe(width: CGFloat) -> some View {
        Color.clear
            .frame(width: 20)
            .contentShape(.rect)
            .ignoresSafeArea()
            .gesture(
                DragGesture(minimumDistance: 8, coordinateSpace: .global)
                    .onChanged { drag = max(0, $0.translation.width) }
                    .onEnded { v in
                        let gone = v.translation.width > width / 3 || v.predictedEndTranslation.width > width / 2
                        if gone {
                            withAnimation(.snappy(duration: 0.25)) { drag = width } completion: {
                                var t = Transaction(); t.disablesAnimations = true
                                withTransaction(t) { isPresented = false; drag = 0 }
                            }
                        } else {
                            withAnimation(.snappy) { drag = 0 }
                        }
                    })
    }
}

#if DEBUG
#Preview("Right pane, session") {
    let model = WindowModel.demo()
    RightPane(key: PaneTabsKey.session("pal-site"))
        .environment(model)
        .environment(model.store!)
        .task {
            let hub = PaneTabsHub.shared(for: model.store!)
            hub.openPreview(PaneTabsKey.session("pal-site"), path: "README.md")
            hub.openWeb(PaneTabsKey.session("pal-site"), url: "https://example.com")
        }
}

#Preview("Right pane, Palo") {
    let model = WindowModel.demo()
    RightPane(key: PaneTabsKey.palo)
        .environment(model)
        .environment(model.store!)
}
#endif

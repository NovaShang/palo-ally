import PaloAllyKit
import SwiftUI

/// A workspace's page (workbench-prd §5.3, docs/workbench-design/split-final.html):
/// its sessions tiled on one canvas, flat panes with hairlines between them.
/// Each pane is the session's own page (`AgentPage`, minus its chrome) under a
/// slim header, in a view graph of its own (`PaneRoot`). Every pane looks the
/// same: the current one (where the keyboard and the right pane go) is only
/// remembered. The layout is kept on the computer.
struct WorkspaceTilesPage: View {
    let workspaceID: String
    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store
    @Environment(VoiceInputController.self) private var voice
    @Environment(\.scenePhase) private var scenePhase
    /// The pane whose details are open.
    @State private var details = TileDetails()
    /// What the panes' ⋯ menus do (set here, read by every pane).
    @State private var actions = PaneActions()
    /// What the panes get from this graph that changes (they are hosted apart).
    @State private var bridge = PaneBridge()
    @State private var canvas = PaneCanvasHandle()
    /// The pane asked to end (its session, after a confirm).
    @State private var closing: String?
    @State private var ending = false
    @State private var failure: String?
    @State private var renaming: Pal?
    @State private var inTerminal: Pal?
    /// The layout just kept, shown until the stored one catches up.
    @State private var pending: LayoutTree.Node?
    /// Where a document's tab dragged out of the right pane lands.
    @State private var documentDrop = DocumentDropTarget()

    private var workspace: Workspace? { store.workspace(id: workspaceID) }

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("TilesPage")
        #endif
        Group {
            if let workspace, let tree = model.tree(of: workspace) {
                TiledWorkspaceView(
                    layout: pending ?? tree,
                    active: { model.shownTile(in: workspaceID) },
                    info: info,
                    accent: model.currentTheme.uiColor,
                    handle: canvas,
                    makePane: makePane,
                    onLayoutChange: save,
                    onActivate: { model.activate(tile: $0, in: workspaceID) },
                    onMoveFocus: moveFocus,
                    onCornerPane: { bridge.cornerPane = $0 },
                    onFolded: { ids in
                        if model.foldedTiles[workspaceID, default: []] != ids { model.foldedTiles[workspaceID] = ids }
                    })
            } else if workspace != nil {
                Text("这个工作区里没有 agent 了。")
                    .foregroundStyle(.secondary)
                    .padding(32)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                Text("这个工作区已经不在了。")
                    .foregroundStyle(.secondary)
                    .padding(32)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) { StatusBanner() }
        .overlay(alignment: .bottom) { closeConfirm }
        .palRename($renaming)
        .agentTerminal($inTerminal)
        .onAppear(perform: setUpActions)
        .onAppear {
            documentDrop.handle = canvas
            model.documentDrop = documentDrop
        }
        .onDisappear { if model.documentDrop === documentDrop { model.documentDrop = nil } }
        .onChange(of: scenePhase, initial: true) { _, phase in bridge.scenePhase = phase }
        .animation(.snappy, value: closing)
        // ⌘⌥→ / ⌘⌥←: the next and the previous tile.
        .background { focusKeys }
        // The title reads every session's name: in a modifier of its own, so
        // a session ticking doesn't re-render the page and all its tiles.
        .modifier(WorkspaceBar(workspaceID: workspaceID, actions: actions, info: info))
        .accessibilityIdentifier("workspace-page")
        #if DEBUG || PERF_HARNESS
        // `-demoTileDetail <agent id>`: its tile's details open, as clicking its status button does.
        .task {
            guard let id = UserDefaults.standard.string(forKey: "demoTileDetail") else { return }
            try? await Task.sleep(for: .seconds(3))
            debugLog("[nav] tile detail \(id)")
            details.tile = id
        }
        // `-demoType <keys per second>`: types into the active tile's draft,
        // as a keyboard would (perf measuring); clears every 60 characters.
        .task {
            let cps = UserDefaults.standard.double(forKey: "demoType")
            guard cps > 0 else { return }
            try? await Task.sleep(for: .seconds(3))
            var n = 0
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1 / cps))
                guard PerfSwitch.driving, let id = model.activeTile(in: workspaceID) else { continue }
                let draft = model.draftBinding(id == LayoutTree.paloPane ? .palo : .pal(id))
                n += 1
                draft.wrappedValue = n % 60 == 0 ? "" : draft.wrappedValue + (n % 7 == 0 ? " " : "字")
            }
        }
        #endif
        .onChange(of: workspace == nil && store.workspacesSupported == true) { _, gone in
            if gone { model.showList() }
        }
        .alert(failure ?? "", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("好", role: .cancel) { failure = nil }
        }
    }

    // MARK: panes

    private func info(_ id: String) -> TileInfo {
        if id == LayoutTree.paloPane { return TileInfo(name: store.assistantName, dot: store.isBusy ? .working : .idle) }
        if let doc = DocumentLeaf(id: id) {
            return TileInfo(name: DocumentCardContent.name(doc, store: store), symbol: DocumentCardContent.symbol(doc))
        }
        guard let pal = store.singlePal(id: id) else { return TileInfo(name: "") }
        return TileInfo(name: pal.displayName, dot: pal.dot, running: pal.tasksRunning)
    }

    /// A pane's own view graph: the page and everything it reads from
    /// around it, passed in (`PaneRoot`).
    private func makePane(_ id: String) -> UIViewController {
        let host = PaneHostingController(rootView: PaneRoot(id: id, workspaceID: workspaceID, model: model, store: store,
                                                          voice: voice, details: details, actions: actions, bridge: bridge))
        // The pane places its own header; only the keyboard pushes it (iPads).
        host.safeAreaRegions = .keyboard
        host.sizingOptions = []
        host.view.backgroundColor = .systemBackground
        return host
    }

    private func setUpActions() {
        let workspaceID = workspaceID
        actions.openPane = { id in
            model.activate(tile: id, in: workspaceID)
            model.setPane(open: true)
        }
        actions.openAlone = { model.openPal($0) }
        actions.rename = { id in renaming = store.singlePal(id: id) }
        actions.openTerminal = { id in inTerminal = store.singlePal(id: id) }
        actions.moveOut = { takeOut($0) }
        actions.closePane = { takeOut($0) }
        actions.end = { closing = $0 }
        actions.add = { id, placement in
            Task {
                do {
                    try await model.addPane(id, to: workspaceID, placement: placement)
                } catch {
                    failure = Copy.error(error)
                }
            }
        }
        actions.addNew = { model.newSessionAsPane(in: workspaceID, placement: $0) }
        actions.removePalo = {
            Task {
                do {
                    try await model.removePalo(from: workspaceID)
                } catch {
                    failure = Copy.error(error)
                }
            }
        }
        actions.documentToPane = { id in
            Task {
                do {
                    try await model.documentToPane(id, in: workspaceID)
                } catch {
                    failure = Copy.error(error)
                }
            }
        }
        actions.closeDocument = { id in
            Task {
                do {
                    try await model.closeDocumentCard(id, in: workspaceID)
                } catch {
                    failure = Copy.error(error)
                }
            }
        }
    }

    /// Off the canvas: the session goes on, on its own in the list.
    private func takeOut(_ id: String) {
        let next = workspace.flatMap { model.tree(of: $0) }.flatMap { LayoutTree.focusAfterClosing(id, in: $0) }
        Task {
            do {
                try await store.moveSession(id, to: nil)
                if model.activeTiles[workspaceID] == id || model.activeTiles[workspaceID] == nil, let next {
                    model.activate(tile: next, in: workspaceID)
                }
            } catch {
                failure = Copy.error(error)
            }
        }
    }

    // MARK: layout

    /// The tiling, as the owner left it, kept on the computer.
    private func save(_ tree: LayoutTree.Node) {
        guard let json = tree.json else { return }
        let id = workspaceID
        pending = tree
        Task {
            _ = try? await store.updateWorkspace(id: id, layout: json)
            pending = nil
        }
    }

    // MARK: focus

    @ViewBuilder private var focusKeys: some View {
        Group {
            Button("") { moveFocus(previous: false) }
                .keyboardShortcut(.rightArrow, modifiers: [.command, .option])
            Button("") { moveFocus(previous: true) }
                .keyboardShortcut(.leftArrow, modifiers: [.command, .option])
        }
        .frame(width: 0, height: 0)
        .opacity(0)
        .accessibilityHidden(true)
    }

    private func moveFocus(previous: Bool) {
        // Documents' cards are passed over: the caret goes to a conversation.
        guard let workspace, let full = model.tree(of: workspace), let active = model.activeTile(in: workspaceID) else { return }
        let conversations = LayoutTree.leafOrder(of: full).filter { !DocumentLeaf.isDocument($0) }
        guard let tree = LayoutTree.keeping(conversations, in: full),
              let next = LayoutTree.neighbor(of: active, previous: previous, in: tree) else { return }
        model.activate(tile: next, in: workspaceID)
        // No mark shows the current pane: the caret goes there.
        canvas.controller?.focusComposer(of: next)
    }

    // MARK: close

    @ViewBuilder private var closeConfirm: some View {
        if let id = closing, let pal = store.pal(id: id) {
            ConfirmPanel(title: Copy.spaced(String(localized: "归档「\(pal.displayName)」？")),
                         text: String(localized: "它会停下，之后还能在已归档里拿回来。"),
                         action: String(localized: "归档"), working: ending,
                         cancel: { closing = nil }, confirm: { end(id) })
                .padding(16)
                .frame(maxWidth: 440)
                .transition(.move(edge: .bottom).combined(with: .opacity))
        }
    }

    private func end(_ id: String) {
        guard !ending else { return }
        ending = true
        let next = workspace.flatMap { model.tree(of: $0) }.flatMap { LayoutTree.focusAfterClosing(id, in: $0) }
        Task {
            defer { ending = false }
            do {
                try await store.endSession(id: id)
                closing = nil
                if model.activeTiles[workspaceID] == id || model.activeTiles[workspaceID] == nil, let next {
                    model.activate(tile: next, in: workspaceID)
                }
            } catch {
                closing = nil
                failure = Copy.error(error)
            }
        }
    }
}

/// Which tile's details are open, with one binding per tile kept (like
/// `DraftBox`): the same value every time it is put in a tile's environment.
@MainActor
@Observable
final class TileDetails {
    var tile: String?
    @ObservationIgnored private var bindings: [String: Binding<Bool>] = [:]
    @ObservationIgnored lazy var open = Binding<String?>(get: { [unowned self] in self.tile },
                                                         set: { [unowned self] in self.tile = $0 })

    func binding(_ id: String) -> Binding<Bool> {
        if let b = bindings[id] { return b }
        let b = Binding<Bool>(get: { [unowned self] in self.tile == id },
                              set: { [unowned self] on in self.tile = on ? id : (self.tile == id ? nil : self.tile) })
        bindings[id] = b
        return b
    }
}

/// The workspace page's bar, the same as every page's: its name in the
/// middle, and at the right ＋ (a new pane, split off the active one as
/// Bento Term's New Pane) and the right pane's button. The Mac has them in
/// the window's title bar row (the window toolbar holds ＋ and the pane's
/// button, MacToolbar); the tiles start below the row. iPads have them in a
/// slim navigation bar.
private struct WorkspaceBar: ViewModifier {
    let workspaceID: String
    let actions: PaneActions
    let info: (String) -> TileInfo
    @Environment(AppStore.self) private var store
    @Environment(WindowModel.self) private var model

    func body(content: Content) -> some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("WorkspaceBar")
        #endif
        let workspace = store.workspace(id: workspaceID)
        let title = workspace?.title(pals: store.pals) ?? ""
        // The title names the window too (the Mac, an iPad's windows).
        bar(content.navigationTitle(title), title: title)
    }

    /// ＋: beside the active pane, to its right.
    private var placement: PanePlacement? {
        model.activeTile(in: workspaceID).map { PanePlacement(pane: $0, horizontal: true) }
    }

    @ViewBuilder private func bar(_ content: some View, title: String) -> some View {
        if Platform.barInWindowToolbar {
            let others = store.paneCandidates(for: workspaceID)
            let online = store.connection.isOnline
            let palo = model.showsPalo(in: workspaceID)
            let name = store.assistantName
            content
                .toolbar(.hidden, for: .navigationBar)
                // The title bar row and the gaps round the tiles are the
                // sidebar's colour; only the tiles are white cards (the
                // owner, 11-05).
                .background { Color(uiColor: PaneCanvasController.backdrop).ignoresSafeArea() }
                .macTitlebarCenter { WorkspaceTitle(workspaceID: workspaceID, title: title, info: info) }
                .macToolbarMenus(signature: "\(others.map { "\($0.id)=\($0.displayName)" })|\(placement?.pane ?? "")|\(online)|\(palo)|\(name)") {
                    MacToolbarMenus(add: addItems(others: others, online: online, palo: palo, name: name))
                }
        } else {
            content
                .toolbarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .principal) { WorkspaceTitle(workspaceID: workspaceID, title: title, info: info) }
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        AddPaneMenu(workspaceID: workspaceID, actions: actions, placement: placement)
                        PaneButton()
                    }
                }
        }
    }

    private func addItems(others: [Pal], online: Bool, palo: Bool, name: String) -> [MacMenuItem] {
        let placement = placement
        let actions = actions
        var items: [MacMenuItem] = []
        if !palo {
            items.append(MacMenuItem(title: Copy.addPalo(name), image: "square.and.arrow.down", disabled: !online) {
                actions.add(LayoutTree.paloPane, placement)
            })
        }
        if !others.isEmpty {
            items.append(MacMenuItem(title: String(localized: "已有的 agent"), children: others.map { pal in
                MacMenuItem(title: pal.displayName, disabled: !online) { actions.add(pal.id, placement) }
            }, inline: true))
        }
        items.append(MacMenuItem(title: String(localized: "新开一个 agent…"), image: "plus", disabled: !online) {
            actions.addNew(placement)
        })
        return items
    }
}

/// iPads: ＋ in the workspace's bar, the same choices as the Mac's.
private struct AddPaneMenu: View {
    let workspaceID: String
    let actions: PaneActions
    let placement: PanePlacement?
    @Environment(AppStore.self) private var store

    @Environment(WindowModel.self) private var model

    var body: some View {
        let others = store.paneCandidates(for: workspaceID)
        Menu {
            if !model.showsPalo(in: workspaceID) {
                Button(Copy.addPalo(store.assistantName), systemImage: "square.and.arrow.down") {
                    actions.add(LayoutTree.paloPane, placement)
                }
            }
            if !others.isEmpty {
                Section("已有的 agent") {
                    ForEach(others) { pal in
                        Button(pal.displayName) { actions.add(pal.id, placement) }
                    }
                }
            }
            Button("新开一个 agent…", systemImage: "plus") { actions.addNew(placement) }
        } label: {
            Image(systemName: "plus")
        }
        .disabled(!store.connection.isOnline)
        .tint(.primary)
        .accessibilityLabel("新窗格")
        .accessibilityIdentifier("workspace-add-pane")
    }
}

private struct PaneButton: View {
    @Environment(WindowModel.self) private var model

    var body: some View {
        Button { model.togglePane() } label: { Image(systemName: "sidebar.trailing") }
            .tint(.primary)
            .accessibilityLabel("右侧栏")
            .accessibilityIdentifier("pane-toggle")
    }
}

/// The workspace's title in its bar: its name, or, while some panes don't
/// fit, their tabs in its place (the name matters less than getting to
/// them, the owner, 11-06); picked, a tab's column comes into view.
private struct WorkspaceTitle: View {
    let workspaceID: String
    let title: String
    let info: (String) -> TileInfo
    @Environment(WindowModel.self) private var model

    var body: some View {
        let folded = model.foldedTiles[workspaceID] ?? []
        if folded.isEmpty {
            if Platform.isMac { MacTitlebarTitle(title: title) } else { Text(title).font(.headline).lineLimit(1) }
        } else {
            ScrollView(.horizontal, showsIndicators: false) {
                GlassEffectContainer(spacing: 6) {
                    HStack(spacing: 6) {
                        ForEach(folded, id: \.self) { id in
                            TileSwitchButton(id: id, info: info) { model.activate(tile: $0, in: workspaceID) }
                        }
                    }
                    .padding(.horizontal, 4)
                }
            }
            .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            // No soft edge: it blurred the tabs, all of them by the edge.
            .scrollEdgeEffectHidden(true)
            .frame(maxWidth: 520)
            .fixedSize(horizontal: true, vertical: false)
            .accessibilityLabel(Text("\(title)，\(folded.count) 个 agent 收在这里"))
        }
    }
}

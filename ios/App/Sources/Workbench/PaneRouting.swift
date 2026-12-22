import PaloAllyKit
import SwiftUI

// Where the right pane (workbench-prd §7) is opened from: its button, a path
// or a link tapped in a reply, a 成果 item, a session's 文件. Each goes to
// the pane's tabs of the page that is open (`PaneTabsHub`, kept on the
// computer), and shows the pane: beside the page on wide windows. On phones
// there are no tabs: the pane is one page (PhonePane), and what is opened
// is a full-screen modal (PaneModal).

extension WindowModel {
    /// Whose tabs the open page uses: `palo`, `pal:<id>`, `ws:<id>`; nil on
    /// pages without a pane (an Ally, 以前的, devices).
    var paneKey: String? { Self.paneKey(of: selection) }

    private static func paneKey(of page: Conversation?) -> String? {
        switch page ?? .palo {
        case .palo: PaneTabsKey.palo
        case .pal(let id): PaneTabsKey.session(id)
        // The workspace's own, whichever pane is in use (Palo's included):
        // only the 文件 tab's folder follows the pane (`paneSessionID`).
        case .workspace(let id): PaneTabsKey.workspace(id)
        default: nil
        }
    }

    var paneHub: PaneTabsHub? { store.map { PaneTabsHub.shared(for: $0) } }

    /// The workspace's tiling as it is shown: the stored tree fitted to its members.
    func tree(of workspace: Workspace) -> LayoutTree.Node? {
        LayoutTree.reconciled(LayoutTree.Node(json: workspace.layout), members: workspace.memberIds)
    }

    /// The active tile of a workspace: the one last chosen, else the first.
    /// Always a conversation (a session's or Palo's), never a document's card.
    func activeTile(in workspaceID: String) -> String? {
        guard let ws = store?.workspace(id: workspaceID) else { return nil }
        let order = (tree(of: ws).map(LayoutTree.leafOrder(of:)) ?? []).filter { !DocumentLeaf.isDocument($0) }
        if let id = activeTiles[workspaceID], order.contains(id) { return id }
        return order.first
    }

    /// Whether a workspace shows Palo as one of its panes.
    func showsPalo(in workspaceID: String) -> Bool {
        guard let ws = store?.workspace(id: workspaceID), let tree = tree(of: ws) else { return false }
        return LayoutTree.leafOrder(of: tree).contains(LayoutTree.paloPane)
    }

    /// The pane a workspace's 文件 tab follows: its session, or
    /// `LayoutTree.paloPane` for Palo's (nil elsewhere).
    var paneSessionID: String? {
        if case .workspace(let id)? = selection, let tile = activeTile(in: id) { return tile }
        return nil
    }

    /// Whether the open page's pane shows: as this window has it, else as
    /// the computer last had it.
    var paneIsOpen: Bool {
        guard libraryBeside else { return paneCover }
        guard let key = paneKey, let hub = paneHub else { return false }
        return paneOpenHere[key] ?? hub.state(for: key).open
    }

    /// Whether the pane shows beside that page.
    private func paneIsOpen(on page: Conversation?) -> Bool {
        guard let key = Self.paneKey(of: page), let hub = paneHub else { return false }
        return paneOpenHere[key] ?? hub.state(for: key).open
    }

    /// From one page to another: a pane that shows on one only is there, or
    /// gone, at once. (The system slides the column, about 0.6 s, whatever
    /// opens it; only its button should.)
    func snapPane(from old: Conversation?, to new: Conversation?) {
        guard libraryBeside, paneIsOpen(on: old) != paneIsOpen(on: new) else { return }
        UIView.setAnimationsEnabled(false)
        // Until the split view has it (`paneSnapped`), however long the new page takes to come up.
        let run = Self.snapRun + 1
        Self.snapRun = run
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if run == Self.snapRun { UIView.setAnimationsEnabled(true) } }
    }

    private static var snapRun = 0

    /// The pane of the page now open has come or gone: animations again.
    func paneSnapped() {
        guard !UIView.areAnimationsEnabled else { return }
        let run = Self.snapRun
        DispatchQueue.main.async { DispatchQueue.main.async { if run == Self.snapRun { UIView.setAnimationsEnabled(true) } } }
    }

    func setPane(open: Bool) {
        guard libraryBeside else { paneCover = open; return }
        guard let key = paneKey else { return }
        editPane(key) { $0.setOpen(key, open) }
    }

    /// Every edit of a page's pane from this window goes through here. The
    /// computer's flag changes (the default for windows and devices that open
    /// the page later), but the other windows showing the page keep their
    /// pane as it is: one window's pane opening must not narrow another's
    /// conversation. This window takes the result as its own.
    func editPane(_ key: String, _ edit: (PaneTabsHub) -> Void) {
        guard let hub = paneHub else { return }
        let before = hub.state(for: key).open
        let wasOpen = paneIsOpen
        for w in app.windows where w !== self && w.paneOpenHere[key] == nil && w.paneKey == key && w.paneHub === hub {
            w.paneOpenHere[key] = before
        }
        edit(hub)
        paneOpenHere[key] = hub.state(for: key).open
        // The pane slides in or out: the conversation beside it is laid out
        // once it has, not at every step (the owner, 12-21).
        if libraryBeside, paneIsOpen != wasOpen { columnsMove(for: 0.55, paneIsOpen ? "pane opens" : "pane closes") }
    }

    /// The pane's button (and ⌘2).
    func togglePane() {
        if paneKey == nil { openPalo() }
        setPane(open: !paneIsOpen)
    }

    /// Something to show in the pane of the open page (Palo's when the page has none).
    /// Phones: no tabs, so an artifact asked for through `libraryPath` is a modal
    /// and anything else is 成果 in the pane page.
    func openInPane(_ edit: (PaneTabsHub, String) -> Void) {
        if paneKey == nil { openPalo() }
        guard let key = paneKey, let hub = paneHub else {
            debugLog("[open] \(traceName): no pane to open in (page \((selection ?? .palo).storageKey), store \(store == nil ? "none" : "up"))")
            return
        }
        debugLog("[open] \(traceName): pane \(key) → \(libraryBeside ? "beside" : libraryPath.count == 1 ? "modal" : "page")")
        if libraryBeside {
            editPane(key) { edit($0, key) }
            return
        }
        if libraryPath.count == 1, let id = libraryPath.first, let store {
            libraryPath = []
            PaneModal.artifact(id, model: self, store: store)
            return
        }
        PhonePaneState.shared.segment = .library
        paneCover = true
    }

    /// The key a session's files and pages go to: its workspace's when that
    /// is the open page (it becomes the active tile), else its own page.
    private func paneKey(forSession id: String) -> String {
        if case .workspace(let w)? = selection, store?.workspace(id: w)?.memberIds.contains(id) == true {
            activeTiles[w] = id
            return PaneTabsKey.workspace(w)
        }
        if selection != .pal(id) { open(.pal(id)) }
        return PaneTabsKey.session(id)
    }

    /// A session's 文件.
    func openPalFiles(_ palID: String) {
        let key = paneKey(forSession: palID)
        if libraryBeside {
            editPane(key) { $0.openFiles(key) }
        } else {
            PhonePaneState.shared.segment = .files
            paneCover = true
        }
    }

    /// A file tapped in a reply: a preview tab (phones: a full-screen modal).
    /// false: not one the pane shows.
    func openFileInPane(_ target: FileTarget) -> Bool {
        guard let hub = paneHub else { return false }
        if !libraryBeside {
            guard let store, target.scope.kind == .pal || target.scope.kind == .palo else { return false }
            PaneModal.file(target, model: self, store: store)
            return true
        }
        let key: String
        switch target.scope.kind {
        case .pal:
            guard let id = target.scope.id else { return false }
            key = paneKey(forSession: id)
        case .palo:
            // Palo's pane of the open workspace: it stays, its pane becomes the one in use.
            if case .workspace(let w)? = selection, showsPalo(in: w) {
                activate(tile: LayoutTree.paloPane, in: w)
                key = PaneTabsKey.workspace(w)
            } else {
                if selection != .palo { openPalo() }
                key = PaneTabsKey.palo
            }
        default:
            return false
        }
        // The tab keeps the absolute path: the computer's, else the session's
        // folder joined with it; an older computer's Palo file stays relative.
        let path = target.absolute
            ?? (target.scope.kind == .pal ? store?.pal(id: target.scope.id ?? "")?.cwd : nil)
                .flatMap { $0.hasPrefix("/") ? FilePaths.join($0, target.path) : nil }
            ?? target.path
        editPane(key) { $0.openPreview(key, path: path) }
        return true
    }

    /// A web link tapped in a reply: a page tab (phones: the system's browser view).
    func openWebInPane(_ url: URL) {
        if !libraryBeside {
            if !PaneModal.web(url) { UIApplication.shared.open(url) }
            return
        }
        openInPane { $0.openWeb($1, url: url.absoluteString) }
    }

    /// Where taps in replies go (set once the main screen is up): the window
    /// clicked in, which is the one used last by then.
    func installPaneOpeners() {
        PaneOpeners.file = { [weak app] target in app?.frontWindow?.openFileInPane(target) ?? false }
        PaneOpeners.web = { [weak app] url in app?.frontWindow?.openWebInPane(url) }
    }

    /// A tile became the one the owner works in (a document's card isn't
    /// one: the keyboard, the voice and the right pane stay with the
    /// conversation they were with).
    func activate(tile id: String, in workspaceID: String) {
        if lastTiles[workspaceID] != id { lastTiles[workspaceID] = id }
        guard !DocumentLeaf.isDocument(id) else { return }
        if activeTiles[workspaceID] != id { activeTiles[workspaceID] = id }
    }

    /// The tile a narrow window keeps in sight: the one last used or opened
    /// (a document's card too), else the active one.
    func shownTile(in workspaceID: String) -> String? {
        if let id = lastTiles[workspaceID], let ws = store?.workspace(id: workspaceID),
           let tree = tree(of: ws), LayoutTree.leafOrder(of: tree).contains(id) { return id }
        return activeTile(in: workspaceID)
    }
}

/// Hooks for the UIKit text view, which has no environment.
@MainActor enum PaneOpeners {
    static var file: ((FileTarget) -> Bool)?
    static var web: ((URL) -> Void)?
}

extension EnvironmentValues {
    /// A tile's details are open (per tile; nil outside a tiling: `WindowModel.detailShown`).
    @Entry var tileDetail: Binding<Bool>? = nil
    /// Set on the page inside a workspace's tile.
    @Entry var tile: TileContext? = nil
}

/// What a page inside a tile knows of it: whose it is and whether it is the one in use.
struct TileContext: Equatable {
    let id: String
    var isActive: Bool
}

extension WindowModel {
    /// Open or close the details: the tile's own, else the page's.
    func setDetail(_ on: Bool, tile: Binding<Bool>?) {
        if let tile { tile.wrappedValue = on } else { detailShown = on }
    }
}

/// Where a pane added to a split workspace goes: beside `pane`, to its
/// right (`horizontal`) or below it.
struct PanePlacement: Equatable {
    var pane: String
    var horizontal: Bool
}

extension WindowModel {
    /// A session into a split workspace as a pane of its own, beside
    /// `placement`'s pane (else where the layout puts a newcomer), and the
    /// pane to talk to. A new session already in it is only placed.
    func addPane(_ id: String, to workspaceID: String, placement: PanePlacement?) async throws {
        guard let store else { return }
        if id == LayoutTree.paloPane {
            try await addPalo(to: workspaceID, placement: placement)
            return
        }
        if store.pal(id: id)?.workspaceId != workspaceID {
            try await store.moveSession(id, to: workspaceID)
        }
        if let placement, placement.pane != id, let ws = store.workspace(id: workspaceID), let shown = tree(of: ws) {
            // The tiling without it (it may already be in, where newcomers go).
            let without = LayoutTree.leafOrder(of: shown).contains(id) ? LayoutTree.removing(pane: id, from: shown) : shown
            if let without,
               let placed = LayoutTree.splitting(pane: placement.pane, adding: id, horizontal: placement.horizontal, in: without),
               let json = placed.json {
                _ = try await store.updateWorkspace(id: workspaceID, layout: json)
            }
        }
        activate(tile: id, in: workspaceID)
    }

    /// Palo into a split workspace as a pane (a view of it: it stays at the
    /// top of the sidebar and joins no workspace), beside `placement`'s pane
    /// or where a newcomer goes.
    private func addPalo(to workspaceID: String, placement: PanePlacement?) async throws {
        guard let store, let ws = store.workspace(id: workspaceID) else { return }
        let palo = LayoutTree.paloPane
        let shown = tree(of: ws)
        var placed: LayoutTree.Node?
        if let shown, LayoutTree.leafOrder(of: shown).contains(palo) {
            placed = nil
        } else if let shown {
            if let placement, placement.pane != palo {
                placed = LayoutTree.splitting(pane: placement.pane, adding: palo, horizontal: placement.horizontal, in: shown)
            }
            placed = placed ?? LayoutTree.inserting(pane: palo, into: shown)
        } else {
            placed = LayoutTree.single(pane: palo)
        }
        if let json = placed?.json { _ = try await store.updateWorkspace(id: workspaceID, layout: json) }
        activate(tile: palo, in: workspaceID)
    }

    /// Palo's pane off a workspace (Palo itself goes on, at the top of the sidebar).
    func removePalo(from workspaceID: String) async throws {
        guard let store, let ws = store.workspace(id: workspaceID), let shown = tree(of: ws),
              LayoutTree.leafOrder(of: shown).contains(LayoutTree.paloPane) else { return }
        let next = LayoutTree.focusAfterClosing(LayoutTree.paloPane, in: shown)
        let rest = LayoutTree.removing(pane: LayoutTree.paloPane, from: shown)
        _ = try await store.updateWorkspace(id: workspaceID, layout: rest?.json ?? .null)
        if activeTiles[workspaceID] == LayoutTree.paloPane || activeTiles[workspaceID] == nil, let next {
            activate(tile: next, in: workspaceID)
        }
    }

    /// 新开一个会话… for a split workspace, its pane going to `placement`.
    func newSessionAsPane(in workspaceID: String, placement: PanePlacement?) {
        newSessionIntoWorkspace = workspaceID
        newSessionPlacement = placement
        newSession = true
    }

    /// ⌘D / ⌘⇧D: a new session split off the active pane of the open
    /// workspace, to its right or below it.
    func splitActivePane(horizontal: Bool) {
        guard case .workspace(let id)? = selection, layout == .split, let active = activeTile(in: id) else { return }
        newSessionAsPane(in: id, placement: PanePlacement(pane: active, horizontal: horizontal))
    }
}

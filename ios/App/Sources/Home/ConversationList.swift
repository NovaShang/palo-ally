import PaloAllyKit
import SwiftUI

/// The list (workbench-prd §4): Palo on top, big, with what it did last or
/// how many sessions wait on the owner; 工作区, each opening to its sessions
/// ("N 等你" on the row), with a ＋; agent, one kind of row for the ordinary
/// ones by latest activity and the computer's other Claude Code sessions
/// (终端里开着 on one still open in a terminal), then 已归档 N; 好友, with
/// 添加; and, quietly, 主机与设备. Workspaces and
/// sessions are in the owner's own order, which a drag changes (kept on the
/// computer, the same on every device): reorder, drop one session on another
/// to make a workspace, drag in and out of a workspace (`SidebarDragDrop`).
/// At the foot: ＋ (新建 agent, 新建工作区, 添加好友) and 设置. Every row's
/// dot is the one StatusDot.
///
/// Several computers paired: one at a time, like a browser's profiles
/// (`HostPager`): their tabs across the top, a horizontal swipe to the
/// next. One computer: as before, no names.
/// Phones: one step back from a conversation, like Messages; iPads and the
/// Mac: the sidebar.
struct ConversationList: View {
    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store
    /// Renames, 结束 and 删除 asked from a row, and on which computer.
    @State private var actions = SidebarActions()

    var body: some View {
        Group {
            if model.hasSeveralHosts {
                HostPager(active: model.activeHostID, actions: actions)
            } else {
                HostList(hostID: model.activeHostID, actions: actions)
            }
        }
        // The Mac's sidebar has no title of its own; phones and iPads name the app.
        .navigationTitle(Platform.barInWindowToolbar ? "" : "Palo")
        // Several computers: a plain title. A large one can't follow a list
        // inside the pages, and its collapsing flickered on phones.
        .navigationBarTitleDisplayMode(model.hasSeveralHosts ? .inline : .automatic)
        .toolbar(Platform.barInWindowToolbar ? .hidden : .automatic, for: .navigationBar)
        .modifier(MacSidebarToggle())
        .modifier(MacSidebarLook())
        // The foot: the Mac app is behind the computer's (a quiet capsule), then ＋ and 设置.
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 0) {
                MacUpdateHint()
                SidebarFooter(newSession: { model.newSession = true }, newWorkspace: { model.newWorkspace = [] })
            }
        }
        // The dialogs a row asks for, on the computer of that row.
        .background {
            SidebarDialogs(actions: actions)
                .environment(actions.store ?? store)
        }
        // The workspace holding the session picked is opened.
        .onChange(of: model.selection, initial: true) { _, c in
            guard case .pal(let id)? = c, let ws = store.pal(id: id)?.workspaceId else { return }
            model.sidebarExpanded.insert(WindowModel.SidebarPick.expandKey(host: model.activeHostID, workspace: ws))
        }
        .animation(.snappy, value: model.sidebarExpanded)
    }
}

/// Several computers: like a browser's profiles, one at a time. Their tabs
/// across the sidebar's top (the computer's color, its name, what waits
/// there); under them each computer's list a page of its own, a horizontal
/// swipe (two fingers on the trackpad) turning to the next. The window
/// takes the computer turned to, back on the conversation it was last on
/// there. The Mac lists its own computer first; otherwise the owner's order
/// (左移 / 右移 on a tab).
private struct HostPager: View {
    @Environment(WindowModel.self) private var model
    let actions: SidebarActions
    /// The page in view (the window's computer once a swipe settles).
    @State private var page: String?
    /// iPads (12-21, the iPad mini): the side margin a page's grouped
    /// sections are given, once one was laid out with none, its rounded
    /// groups against the column's edges. nil: the list's own.
    @State private var sideMargin: CGFloat?

    /// Where the pages start: the window's computer's (page i of n is the
    /// content's i/(n-1) point).
    private var startAnchor: UnitPoint {
        let ids = model.app.sidebarHostIDs.filter { model.stores[$0] != nil }
        guard ids.count > 1, let i = ids.firstIndex(of: page ?? model.activeHostID ?? "") else { return .leading }
        return UnitPoint(x: CGFloat(i) / CGFloat(ids.count - 1), y: 0)
    }

    init(active: String?, actions: SidebarActions) {
        self.actions = actions
        _page = State(initialValue: active)
    }

    var body: some View {
        // Each page is the column's whole height, under its bars (the tabs,
        // the navigation bar, the foot), with those as its own margins: it
        // scrolls under the tabs and up to its last row. Sized by the scroll
        // view itself (containerRelativeFrame) a page reached below the
        // column's end by the bars' height with none of it as a margin: a
        // list only a little longer than the column (an iPad mini's) didn't
        // scroll at all, its last rows under the foot.
        GeometryReader { proxy in
            let insets = proxy.safeAreaInsets
            ScrollView(.horizontal) {
                HStack(spacing: 0) {
                    ForEach(model.app.sidebarHostIDs, id: \.self) { id in
                        if let s = model.stores[id] {
                            HostList(hostID: id, actions: actions)
                                .environment(s)
                                .environment(\.sidebarHost, id)
                                .contentMargins(.top, insets.top, for: .scrollContent)
                                .contentMargins(.bottom, insets.bottom, for: .scrollContent)
                                .contentMargins(.top, insets.top, for: .scrollIndicators)
                                .contentMargins(.bottom, insets.bottom, for: .scrollIndicators)
                                // iPads: sides a page was found without (see PageListProbe).
                                .environment(\.sidebarSideMargin, Platform.isMac ? nil : sideMargin)
                                .frame(width: proxy.size.width, height: proxy.size.height + insets.top + insets.bottom)
                                .background {
                                    if PageListProbe.on {
                                        PageListProbe(name: id, bare: { margin in
                                            guard !Platform.isMac, model.layout == .split, sideMargin == nil else { return }
                                            sideMargin = margin
                                            debugLog("[sidebar] page \(id): its groups had no sides; now \(Int(margin)) pt each")
                                        })
                                    }
                                }
                                .id(id)
                        }
                    }
                }
                .scrollTargetLayout()
            }
            .ignoresSafeArea(.container, edges: .vertical)
            .scrollTargetBehavior(.paging)
            // The window's first frame already on its computer's page, nothing
            // sliding in. The pager stays while the window takes another computer.
            .defaultScrollAnchor(startAnchor, for: .initialOffset)
            .scrollPosition(id: $page)
            .scrollIndicators(.hidden)
            .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            // A swipe that settled on another computer: the window takes it.
            .onScrollPhaseChange { _, phase in
                guard phase == .idle, let page, page != model.activeHostID else { return }
                model.turnTo(page)
            }
        }
        .onChange(of: model.activeHostID) { _, id in
            if page != id { withAnimation(.snappy) { page = id } }
        }
        // A bar the lists scroll under (their edge softened), not an inset over them.
        .safeAreaBar(edge: .top, spacing: 0) {
            HostTabs(current: page ?? model.activeHostID) { id in
                withAnimation(.snappy) { page = id }
                model.turnTo(id)
            }
        }
        .animation(.snappy, value: model.app.sidebarHostIDs)
    }
}

/// The computers' tabs: a capsule each with its color and name, what waits
/// there beside it, the one in view filled; an offline one faded. Its menu:
/// 在新窗口中打开 (iPads and the Mac), 左移 / 右移.
private struct HostTabs: View {
    let current: String?
    let pick: (String) -> Void
    @Environment(WindowModel.self) private var model
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal) {
                HStack(spacing: 6) {
                    ForEach(model.app.sidebarHostIDs, id: \.self) { id in tab(id).id(id) }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
            }
            .scrollIndicators(.hidden)
            .onChange(of: current) { _, id in withAnimation(.snappy) { proxy.scrollTo(id, anchor: .center) } }
        }
    }

    private func tab(_ id: String) -> some View {
        let on = id == current
        let online = model.isOnline(id)
        let name = model.displayName(id)
        let waiting = model.app.waitingTotal(id)
        return Button { pick(id) } label: {
            HStack(spacing: 6) {
                Circle()
                    .fill(model.theme(for: id).color)
                    .frame(width: 8, height: 8)
                Text(name)
                    .font(.subheadline.weight(on ? .semibold : .regular))
                    .lineLimit(1)
                if !on { WaitingBadge(count: waiting) }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(on ? Color.primary.opacity(0.1) : .clear, in: .capsule)
            .contentShape(.capsule)
            .opacity(online ? 1 : 0.5)
        }
        .buttonStyle(.plain)
        .foregroundStyle(on ? Color.primary : .secondary)
        .accessibilityIdentifier("host-tab-\(id)")
        .accessibilityLabel(Text(verbatim: "\(name), \(online ? String(localized: "在线") : String(localized: "离线"))"))
        .accessibilityAddTraits(on ? .isSelected : [])
        .contextMenu {
            if UIApplication.shared.supportsMultipleScenes {
                Button("在新窗口中打开", systemImage: "macwindow.badge.plus") {
                    openWindow(value: WindowTarget(.palo, host: id))
                }
            }
            if model.app.canMoveHost(id, by: -1) || model.app.canMoveHost(id, by: 1) {
                Button("左移", systemImage: "arrow.left") { withAnimation(.snappy) { model.app.moveHost(id, by: -1) } }
                    .disabled(!model.app.canMoveHost(id, by: -1))
                Button("右移", systemImage: "arrow.right") { withAnimation(.snappy) { model.app.moveHost(id, by: 1) } }
                    .disabled(!model.app.canMoveHost(id, by: 1))
            }
        }
    }
}

/// One computer's list (the window's own with one computer; a page of the
/// pager with several): Palo on top, 工作区, agent, 好友, then usage and 主机与设备.
private struct HostList: View {
    let hostID: String?
    let actions: SidebarActions
    @Environment(WindowModel.self) private var model
    /// This list's computer (a page's own, not the window's).
    @Environment(AppStore.self) private var store

    /// The side margin its sections are given (nil: the list's own).
    @Environment(\.sidebarSideMargin) private var sideMargin

    var body: some View {
        List(selection: selection) {
            Group {
                HostSidebarContent(hostID: hostID, actions: actions)

                // How much of the plan is used; the computers and the devices paired with them: quiet, last.
                Section {
                    if UsageSummary.of(model, now: .now) != nil {
                        UsageListRow()
                            .tag(WindowModel.SidebarPick(host: hostID, conversation: .usage))
                            .accessibilityIdentifier("row-usage")
                    }
                    DevicesListRow()
                        .tag(WindowModel.SidebarPick(host: hostID, conversation: .devices))
                        .accessibilityIdentifier("row-devices")
                }
            }
            // On each section (and what it reads from around it).
            .modifier(SideMargins(length: sideMargin))
        }
        // Rows coming, going and moving. (Not `store.pals`: each tick of a
        // working agent's line then animated the whole list, 12-26.)
        .animation(.snappy, value: store.sidebarShape)
    }

    /// The list's selection is the window's conversation on the window's
    /// computer; a row of another computer's opens it there (`open(_:on:)`).
    private var selection: Binding<WindowModel.SidebarPick?> {
        Binding(
            get: { model.selection.map { WindowModel.SidebarPick(host: model.activeHostID, conversation: $0) } },
            set: { pick in
                guard let pick else {
                    model.selection = nil
                    return
                }
                model.open(pick.conversation, on: pick.host)
            })
    }
}

/// Sections given this side margin; none (nil): left as the list has them.
private struct SideMargins: ViewModifier {
    let length: CGFloat?
    func body(content: Content) -> some View {
        if let length { content.listSectionMargins(.horizontal, length) } else { content }
    }
}

/// What a row of the sidebar asked for, and on which computer's store.
@MainActor @Observable
final class SidebarActions {
    var store: AppStore?
    var host: String?
    /// 重命名 asked from a session's row (pals-prd §13).
    var renaming: Pal?
    /// 在终端打开 (or copying the line for it) asked from a session's row.
    var inTerminal: Pal?
    /// 重命名 asked from a workspace's row.
    var renamingWorkspace: Workspace?
    var workspaceName = ""
    /// 归档 asked, and 删除工作区.
    var ending: Pal?
    var deleting: Workspace?
    /// What a drop failed with.
    var dropFailure: String?

    func on(_ store: AppStore, host: String?) {
        self.store = store
        self.host = host
    }
}

/// The alerts and confirmations for SidebarActions, on its computer's store.
private struct SidebarDialogs: View {
    @Bindable var actions: SidebarActions
    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store

    var body: some View {
        Color.clear
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
            .palRename($actions.renaming)
            .agentTerminal($actions.inTerminal)
            #if DEBUG || PERF_HARNESS
            .onReceive(NotificationCenter.default.publisher(for: AgentTerminal.demoAsk)) { n in
                if let id = n.object as? String, let pal = store.pal(id: id) { actions.inTerminal = pal }
            }
            #endif
            .alert("重命名工作区", isPresented: Binding(get: { actions.renamingWorkspace != nil },
                                                   set: { if !$0 { actions.renamingWorkspace = nil } })) {
                TextField("名字", text: $actions.workspaceName)
                Button("取消", role: .cancel) {}
                Button("好") {
                    if let w = actions.renamingWorkspace {
                        let name = actions.workspaceName
                        Task { _ = try? await store.updateWorkspace(id: w.id, name: name) }
                    }
                }
            }
            .confirmationDialog(Copy.spaced(String(localized: "归档「\(actions.ending?.displayName ?? "")」？")),
                                isPresented: Binding(get: { actions.ending != nil }, set: { if !$0 { actions.ending = nil } }),
                                titleVisibility: .visible) {
                Button("归档", role: .destructive) {
                    if let p = actions.ending { Task { await end(p) } }
                }
            } message: {
                Text("它会停下，之后还能在已归档里拿回来。")
            }
            .confirmationDialog(Copy.spaced(String(localized: "删除工作区「\(actions.deleting?.title(pals: store.pals) ?? "")」？")),
                                isPresented: Binding(get: { actions.deleting != nil }, set: { if !$0 { actions.deleting = nil } }),
                                titleVisibility: .visible) {
                Button("删除工作区", role: .destructive) {
                    if let w = actions.deleting { Task { try? await store.deleteWorkspace(id: w.id) } }
                }
            } message: {
                Text("里面的 agent 不会归档，变回普通 agent。")
            }
            .alert(actions.dropFailure ?? "", isPresented: Binding(get: { actions.dropFailure != nil },
                                                                   set: { if !$0 { actions.dropFailure = nil } })) {
                Button("好", role: .cancel) { actions.dropFailure = nil }
            }
    }

    private func end(_ p: Pal) async {
        let host = actions.host ?? model.activeHostID
        _ = try? await store.endSession(id: p.id)
        // Its page has nothing to show now.
        if model.selection == .pal(p.id) && host == model.activeHostID { model.showList() }
    }
}

/// One computer's rows. Every row is tagged with its computer.
private struct HostSidebarContent: View {
    let hostID: String?
    let actions: SidebarActions
    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store
    init(hostID: String?, actions: SidebarActions) {
        self.hostID = hostID
        self.actions = actions
    }

    private func pick(_ c: WindowModel.Conversation) -> WindowModel.SidebarPick {
        WindowModel.SidebarPick(host: hostID, conversation: c)
    }

    /// The row's identifier: as before with one computer, with its computer's id with several.
    private func rowID(_ base: String) -> String { model.hasSeveralHosts ? "\(base)@\(hostID ?? "")" : base }

    /// Several computers: an offline one's rows faded (they still open, on what was kept).
    private var dimmed: Bool { model.hasSeveralHosts && hostID.map(model.isOnline) != true }

    var body: some View {
        // Which rows there are: each follows its own agent.
        let shape = store.sidebarShape
        let drop = { (move: SidebarDrop.Move) in run(move) }
        // Only with a host that has workspaces (and a list to drag in).
        let dnd = store.workspacesSupported == true
        paloRow(waiting: shape.waitingCount)

        Group {
            if store.palsSupported == true {
                if !shape.workspaces.isEmpty {
                    Section {
                        ForEach(shape.workspaces) { node in
                            WorkspaceRow(node: node, expanded: isExpanded(node)) { toggle(node) }
                                .modifier(HostRowDim(dimmed: dimmed))
                                .sidebarPick(pick(.workspace(node.id)))
                                .accessibilityIdentifier(rowID("row-workspace-\(node.id)"))
                                .contextMenu { WorkspaceRowMenu(id: node.id, hostID: hostID, actions: actions) }
                                .sidebarRowDrag(dnd, drags: .workspace(node.id), conversation: .workspace(node.id),
                                                target: .workspace(node.id), perform: drop)
                            if isExpanded(node) {
                                ForEach(node.memberIDs, id: \.self) { id in
                                    PalListRow(id: id, inset: true)
                                        .modifier(HostRowDim(dimmed: dimmed))
                                        .sidebarPick(pick(.pal(id)))
                                        .accessibilityIdentifier(rowID("row-pal-\(id)"))
                                        .contextMenu { SessionRowMenu(id: id, hostID: hostID, actions: actions) }
                                        .sidebarRowDrag(dnd, drags: .session(id), conversation: .pal(id),
                                                        target: .member(id, workspace: node.id), perform: drop)
                                }
                            }
                        }
                    } header: {
                        Text("工作区").textCase(nil)
                    }
                }

                Section {
                    ForEach(shape.sessionIDs, id: \.self) { id in
                        PalListRow(id: id)
                            .modifier(HostRowDim(dimmed: dimmed))
                            .sidebarPick(pick(.pal(id)))
                            .accessibilityIdentifier(rowID("row-pal-\(id)"))
                            .contextMenu { SessionRowMenu(id: id, hostID: hostID, actions: actions) }
                            .sidebarRowDrag(dnd, drags: .session(id), conversation: .pal(id), target: .session(id), perform: drop)
                    }
                    // The computer's other Claude Code sessions: agents like the rest
                    // (typing to one takes it over). Not draggable until then.
                    ForEach(store.otherSessions) { session in
                        OtherAgentRow(session: session)
                            .modifier(HostRowDim(dimmed: dimmed))
                            .sidebarPick(pick(.session(session.id)))
                            .accessibilityIdentifier(rowID("row-session-\(session.id)"))
                            .contextMenu { OpenInNewWindowButton(conversation: .session(session.id)) }
                    }
                    // Put away (archived, or a while unused) and every conversation on the computer: one quiet row.
                    ArchiveRow(count: store.archivedTotal)
                        .modifier(HostRowDim(dimmed: dimmed))
                        .sidebarPick(pick(.earlier))
                        .accessibilityIdentifier(rowID("row-archive"))
                } header: {
                    // Also where a session dragged out of a workspace can land: the top.
                    Text("Agent").textCase(nil)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .sidebarRowDrag(dnd, drags: nil, conversation: nil, target: .sessionsTop, perform: drop)
                } footer: {
                    if shape.sessionIDs.isEmpty && shape.workspaces.isEmpty && store.otherSessions.isEmpty && store.pals.isEmpty {
                        Text("点左下角的 ＋ 新建一个 agent，或者让助理帮你开。")
                    }
                }
            }

            // Several computers: a computer's Allies only when it has some (添加 is in ＋).
            if store.alliesSupported != false && !(model.hasSeveralHosts && store.allies.isEmpty) {
                Section {
                    ForEach(store.allies) { ally in
                        AllyListRow(ally: ally)
                            .modifier(HostRowDim(dimmed: dimmed))
                            .sidebarPick(pick(.ally(ally.id)))
                            .accessibilityIdentifier(rowID("row-ally-\(ally.id)"))
                    }
                } header: {
                    Text("好友").textCase(nil)
                } footer: {
                    if store.allies.isEmpty {
                        Text("当面扫个码，你的助理就能和对方的助理互相传话、约时间。")
                    }
                }
            }
        }
    }

    private func paloRow(waiting: Int) -> some View {
        PaloItem(hostID: hostID, waitingSessions: waiting)
            .modifier(HostRowDim(dimmed: dimmed))
            .sidebarPick(pick(.palo))
            .accessibilityIdentifier(rowID("row-palo"))
            .modifier(OpenInNewWindow(conversation: .palo))
            .contextMenu { OpenInNewWindowButton(conversation: .palo) }
            #if DEBUG
            .task { if !model.hasSeveralHosts { await demoDrops(tree: { store.sidebarTree }) } }
            #endif
    }

    /// Something that opens on the window's own computer (a sheet): the window takes this row's first.
    private func onThisHost() {
        if let hostID, hostID != model.activeHostID { model.switchTo(hostID, showAssistant: false) }
    }

    // MARK: dropping

    /// A drag let go: shown at once by the store, kept on the computer. One
    /// session onto another: 新建工作区 with both, for the owner to name.
    private func run(_ move: SidebarDrop.Move) {
        debugLog("[sidebar-drop] \(move)")
        if case .group(let target, let dragged) = move {
            onThisHost()
            model.newWorkspace = [target, dragged]
            return
        }
        Task {
            do {
                switch move {
                case .reorderSessions(let ids): try await store.reorderSessions(ids)
                case .reorderWorkspaces(let ids): try await store.reorderWorkspaces(ids)
                case .reorderMembers(let ws, let ids): try await store.reorderMembers(workspaceId: ws, ids)
                case .moveSession(let id, let ws, let index):
                    if let ws { model.sidebarExpanded.insert(expandKey(ws)) }
                    try await store.moveSession(id, to: ws, index: index)
                case .group: break
                }
            } catch {
                actions.on(store, host: hostID)
                actions.dropFailure = Copy.error(error)
            }
        }
    }

    #if DEBUG
    /// `-demoDrops "session:pal-notes>session:pal-photos:after,..."`: drops
    /// through the same plan and `run` a real drop takes (targets:
    /// `session:<id>`, `member:<id>@<workspace>`, `workspace:<id>`, `top`;
    /// zones: before, onto, after), two seconds apart, logging the list after
    /// each. The first window runs them.
    private func demoDrops(tree: () -> SidebarTree) async {
        guard let steps = UserDefaults.standard.string(forKey: "demoDrops") else { return }
        try? await Task.sleep(for: .seconds(5))
        guard model.app.windows.first === model else { return }
        for step in steps.split(separator: ",").map(String.init) {
            let parts = step.split(separator: ">", maxSplits: 1).map(String.init)
            let rest = parts.count == 2 ? parts[1].split(separator: ":").map(String.init) : []
            guard parts.count == 2, let item = SidebarDrop.Item(token: parts[0]), !rest.isEmpty else {
                debugLog("[sidebar-drop] bad step \(step)"); continue
            }
            let zone: SidebarDrop.Zone = switch rest.last { case "before": .before; case "after": .after; default: .onto }
            let target: SidebarDrop.Target? = switch rest[0] {
            case "top": .sessionsTop
            case "session" where rest.count >= 2: .session(rest[1])
            case "workspace" where rest.count >= 2: .workspace(rest[1])
            case "member" where rest.count >= 2:
                rest[1].split(separator: "@").count == 2
                    ? .member(String(rest[1].split(separator: "@")[0]), workspace: String(rest[1].split(separator: "@")[1])) : nil
            default: nil
            }
            guard let target else { debugLog("[sidebar-drop] bad target in \(step)"); continue }
            if let move = SidebarDrop.plan(item, on: target, zone: zone, tree: tree(), sessionOrder: store.sessionOrder) {
                run(move)
            } else {
                debugLog("[sidebar-drop] \(step): nothing to do")
            }
            try? await Task.sleep(for: .seconds(2))
            let t = tree()
            debugLog("[sidebar-drop] after \(step): workspaces \(t.workspaces.map { "\($0.id)[\($0.members.map(\.id).joined(separator: " "))]" }.joined(separator: " ")) sessions \(t.sessions.map(\.id).joined(separator: " ")) newWorkspace \(model.newWorkspace.map { $0.joined(separator: " ") } ?? "-")")
        }
    }
    #endif

    // MARK: workspaces

    private func expandKey(_ workspace: String) -> String { WindowModel.SidebarPick.expandKey(host: hostID, workspace: workspace) }

    private func isExpanded(_ node: SidebarShape.Node) -> Bool { model.sidebarExpanded.contains(expandKey(node.id)) }

    private func toggle(_ node: SidebarShape.Node) {
        let key = expandKey(node.id)
        withAnimation(.snappy) {
            if model.sidebarExpanded.contains(key) { model.sidebarExpanded.remove(key) } else { model.sidebarExpanded.insert(key) }
        }
    }
}

/// A session row's menu: a view, so it reads its session when it opens and
/// the list doesn't follow it.
private struct SessionRowMenu: View {
    let id: String
    let hostID: String?
    let actions: SidebarActions
    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store

    var body: some View {
        let workspaceId = store.pal(id: id)?.workspaceId
        OpenInNewWindowButton(conversation: .pal(id))
        Button("重命名", systemImage: "pencil") {
            actions.on(store, host: hostID)
            actions.renaming = store.pal(id: id)
        }
        .disabled(!store.connection.isOnline)
        AgentTerminalButton(id: id) {
            actions.on(store, host: hostID)
            actions.inTerminal = store.pal(id: id)
        }
        if store.workspacesSupported == true {
            Menu("移到工作区", systemImage: "square.grid.2x2") {
                ForEach(store.workspaces.filter { $0.id != workspaceId }) { w in
                    Button(w.title(pals: store.pals)) { Task { try? await store.moveSession(id, to: w.id) } }
                }
                Button("新建工作区…") {
                    if let hostID, hostID != model.activeHostID { model.switchTo(hostID, showAssistant: false) }
                    model.newWorkspace = [id]
                }
            }
            .disabled(!store.connection.isOnline)
            if workspaceId != nil {
                Button("移出工作区", systemImage: "rectangle.portrait.and.arrow.right") {
                    Task { try? await store.moveSession(id, to: nil) }
                }
                .disabled(!store.connection.isOnline)
            }
        }
        Divider()
        Button("归档", systemImage: "archivebox", role: .destructive) {
            actions.on(store, host: hostID)
            actions.ending = store.pal(id: id)
        }
        .disabled(!store.connection.isOnline)
    }
}

/// A workspace row's menu, read when it opens.
private struct WorkspaceRowMenu: View {
    let id: String
    let hostID: String?
    let actions: SidebarActions
    @Environment(AppStore.self) private var store

    var body: some View {
        OpenInNewWindowButton(conversation: .workspace(id))
        Button("重命名", systemImage: "pencil") {
            guard let w = store.workspace(id: id) else { return }
            actions.on(store, host: hostID)
            actions.workspaceName = w.name
            actions.renamingWorkspace = w
        }
        .disabled(!store.connection.isOnline)
        Button("删除工作区", systemImage: "trash", role: .destructive) {
            actions.on(store, host: hostID)
            actions.deleting = store.workspace(id: id)
        }
        .disabled(!store.connection.isOnline)
    }
}

/// An offline computer's rows, faded (they still open, on what was kept).
private struct HostRowDim: ViewModifier {
    let dimmed: Bool
    func body(content: Content) -> some View { content.opacity(dimmed ? 0.5 : 1) }
}

extension View {
    /// A sidebar row's tag, and its id for bringing it back into view.
    func sidebarPick(_ pick: WindowModel.SidebarPick) -> some View {
        tag(pick).id(pick)
    }
}

extension EnvironmentValues {
    /// The computer of the sidebar section a row is in (nil: the window's own).
    @Entry var sidebarHost: String? = nil
    /// The side margin a sidebar page's sections are given (nil: the list's own).
    @Entry var sidebarSideMargin: CGFloat? = nil
}

/// The Mac: the window toolbar has the system sidebar toggle (MacToolbar);
/// the column doesn't add a second one.
private struct MacSidebarToggle: ViewModifier {
    func body(content: Content) -> some View {
        if Platform.barInWindowToolbar {
            content.toolbar(removing: .sidebarToggle)
        } else {
            content
        }
    }
}

/// The Mac: a Mac sidebar's own rows, 28 pt like Finder's, not a touch
/// screen's 44; and a neutral gray selection, as Finder's when the sidebar
/// isn't focused, so the Palo orb and the status dots are what stand out.
/// The rows keep their own text colors on it (sidebarRowText).
private struct MacSidebarLook: ViewModifier {
    func body(content: Content) -> some View {
        if Platform.isMac {
            content
                .listStyle(.sidebar)
                .environment(\.defaultMinListRowHeight, 28)
                .tint(Color(uiColor: .systemGray4))
        } else {
            content
        }
    }
}

extension View {
    /// The Mac: a sidebar row's text stays the label color when selected
    /// (the selection would draw it in its tint, gray on gray).
    @ViewBuilder func sidebarRowText() -> some View {
        if Platform.isMac { foregroundStyle(Color.primary) } else { self }
    }
}

// MARK: - rows

/// How many things wait on the owner in a conversation: an orange count on
/// the row's right (orange is what 「等你」 looks like everywhere in the app).
struct WaitingBadge: View {
    let count: Int

    var body: some View {
        if count > 0 {
            Text(count > 99 ? "99+" : "\(count)")
                .font(.caption.weight(.semibold).monospacedDigit())
                .foregroundStyle(.white)
                .padding(.horizontal, 7)
                .frame(minWidth: 22, minHeight: 22)
                .background(StatusDot.color(.waiting), in: .capsule)
                .accessibilityLabel("\(count) 件等你")
        }
    }
}

/// The big orb is the orb's resting place while the sidebar is shown.
private struct OrbHomeIfDocked: ViewModifier {
    @Environment(WindowModel.self) private var model
    var enabled = true

    func body(content: Content) -> some View {
        // Phones: never. The list stays alive under Palo's page, so it would
        // keep claiming the place off screen, and the orb would fly in from
        // there, or from nowhere; Palo's page drops it from its own bar.
        if model.layout == .phone || !enabled { content } else { content.paloOrbHome() }
    }
}

/// Palo: the orb and the name, big; under it what it did last, or how many
/// sessions wait on the owner; what waits on the owner in its own
/// conversation as the count. With several computers, each section's own
/// (its computer's orb, in its color).
private struct PaloItem: View {
    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store
    let hostID: String?
    /// Sessions (anywhere) waiting on the owner.
    let waitingSessions: Int

    var body: some View {
        let line = store.agentStatusLine
        let own = hostID == nil || hostID == model.activeHostID
        SidebarRowLayout {
            AssistantAvatar(theme: hostID.map(model.theme(for:)) ?? model.currentTheme, hostID: hostID ?? model.activeHostID, bleed: 1.3)
                .frame(width: 30, height: 30)
                // Only the window's own computer's is where its orb rests.
                .modifier(OrbHomeIfDocked(enabled: own))
        } title: {
            Text(name)
        } subtitle: {
            Text(secondLine(line))
                .foregroundStyle(line.kind == .offline ? AnyShapeStyle(.tertiary) : AnyShapeStyle(.secondary))
        } trailing: {
            // The count opens the list it counts (the row still opens the conversation).
            WaitingBadge(count: waiting)
                .simultaneousGesture(TapGesture().onEnded {
                    if !own { model.open(.palo, on: hostID) } else { model.openPalo() }
                    model.openPendingList()
                })
        }
        .accessibilityElement(children: .combine)
        // Activated (VoiceOver, UI tests), the row opens the conversation, not its count.
        .accessibilityActivationPoint(.center)
    }

    private var name: String { store.assistantName.isEmpty ? "Palo" : store.assistantName }

    private var lastMessage: ChatMessage? {
        store.messages.last { $0.seq > 0 && $0.kind != .approval }
    }

    /// Working or offline: the state, as the orb's caption says it.
    /// Sessions waiting on the owner: how many. Otherwise what it did last.
    private func secondLine(_ line: AgentStatusLine) -> String {
        if line.kind == .working || line.kind == .offline { return line.text }
        if let stopped = UsageText.assistantStopped(store) { return stopped }
        if waitingSessions > 0 { return String(localized: "\(waitingSessions) 个 agent 在等你") }
        guard let m = lastMessage else {
            return line.kind == .needsYou ? String(localized: "等你") : line.text
        }
        let text = m.text.replacingOccurrences(of: "\n", with: " ").trimmingCharacters(in: .whitespaces)
        if text.isEmpty { return line.text }
        return m.role == .user ? String(localized: "你：\(text)") : text
    }

    /// What waits on the owner on this computer: the open items of 等你的事,
    /// the list the capsule and the orb count (cards, proposals, drafts and
    /// tasks are all items there).
    private var waiting: Int { store.openPending.count }
}

/// A workspace: a chevron that opens it, its icon and name; on the right how
/// many of its sessions wait on the owner, else how many it holds.
private struct WorkspaceRow: View {
    @Environment(WindowModel.self) private var model
    @Environment(\.sidebarHost) private var host
    let node: SidebarShape.Node
    let expanded: Bool
    let toggle: () -> Void

    var body: some View {
        HStack(spacing: 2) {
            Button(action: toggle) {
                SidebarChevron(expanded: expanded)
                    .contentShape(.rect)
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(toggleLabel)
            SidebarRowLayout {
                Image(systemName: "square.grid.2x2")
                    .font(.system(size: 15))
                    .foregroundStyle(.secondary)
                    .accessibilityHidden(true)
            } title: {
                Text(node.title.isEmpty ? String(localized: "工作区") : node.title)
            } subtitle: {
                Text("\(node.memberIDs.count) 个 agent")
            } trailing: {
                // The count opens what it counts: the 等你 tab of the workspace's pane.
                if node.waiting > 0 {
                    WaitingBadge(count: node.waiting)
                        .simultaneousGesture(TapGesture().onEnded {
                            model.open(.workspace(node.id), on: host)
                            model.openPendingList()
                        })
                }
            }
        }
        .accessibilityElement(children: .combine)
        // Activated, the row opens the workspace (its arrow is the 展开 action), not the arrow or the count.
        .accessibilityActivationPoint(.center)
        .accessibilityAction(named: toggleLabel, toggle)
    }

    private var toggleLabel: String { expanded ? String(localized: "收起") : String(localized: "展开") }
}

/// The open/close arrow of a sidebar group. The Mac draws the app at 77 %,
/// where an 11 pt gray chevron all but vanished (11-05): there it is larger,
/// bolder and darker.
private struct SidebarChevron: View {
    let expanded: Bool
    /// A computer's name over its section: a size down, as the header's text.
    var small = false

    var body: some View {
        Image(systemName: "chevron.right")
            .font(.system(size: Platform.isMac ? (small ? 11 : 14) : (small ? 10 : 11), weight: Platform.isMac ? .bold : .semibold))
            .foregroundStyle(Platform.isMac ? AnyShapeStyle(Color.primary.opacity(0.6)) : AnyShapeStyle(.secondary))
            .rotationEffect(.degrees(expanded ? 90 : 0))
            .frame(width: small ? 14 : (Platform.isMac ? 22 : 20), height: small ? 20 : 28)
    }
}

/// 已归档 N: the agents put away (archived, or a while unused), with every
/// Claude Code conversation on the computer to find; opens 已归档.
private struct ArchiveRow: View {
    let count: Int

    var body: some View {
        SidebarRowLayout {
            Image(systemName: "archivebox")
                .font(.system(size: 15))
                .foregroundStyle(.secondary)
        } title: {
            Text("已归档").foregroundStyle(.secondary)
        } subtitle: {
            EmptyView()
        } trailing: {
            if count > 0 {
                Text("\(count)").monospacedDigit().foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(count > 0 ? String(localized: "已归档，\(count) 个") : String(localized: "已归档"))
    }
}

/// One of the computer's other Claude Code sessions, as an agent's row: its
/// state, its name, and under it 终端里开着 (still open in a terminal: what's
/// typed to it waits until it's quit there) or what it said last; on the
/// right what waits on the owner.
private struct OtherAgentRow: View {
    @Environment(AppStore.self) private var store
    let session: CCSession

    var body: some View {
        SidebarRowLayout {
            // The same state glyph a Pal's row has.
            SessionIndicator(session, size: 28, glyphOnly: true)
        } title: {
            Text(session.displayName)
        } subtitle: {
            Text(line)
        } trailing: {
            WaitingBadge(count: store.palPendingCount(session.id))
        }
        .accessibilityElement(children: .combine)
        .accessibilityValue(Copy.sessionStatus(session.status))
    }

    private var line: String {
        let last = Copy.sessionLine(session)
        if session.isOpenInTerminal {
            let open = String(localized: "终端里开着")
            return last.isEmpty ? open : "\(open) · \(last)"
        }
        return last.isEmpty ? Copy.sessionStatus(session.status) : last
    }
}

/// A session: its state glyph, its name and its last words under it; on the
/// right what waits on the owner. No time: the room goes to the two lines.
private struct PalListRow: View {
    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store
    @Environment(\.sidebarHost) private var host
    let id: String
    /// Listed under its workspace.
    var inset = false

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("PalListRow")
        #endif
        // One view to the List, whatever the agent does: with the `if` bare,
        // the List took each new line under a name for rows that may have
        // come or gone, and went through all of them.
        HStack(spacing: 0) {
            if let pal = store.singlePal(id: id) { row(pal) }
        }
    }

    @ViewBuilder private func row(_ pal: Pal) -> some View {
        // For a used-up limit, or an expired login: that in place of its last words.
        let stopped = UsageText.stopped(pal, store)
        let line = stopped ?? Copy.palLine(pal)
        let waiting = store.palPendingCount(pal.id)
        SidebarRowLayout {
            // The state glyph of the session's indicator, alone (no arc, no label); stopped, the idle one.
            SessionIndicator(pal, size: 28, glyphOnly: true, state: stopped == nil ? nil : .idle)
        } title: {
            Text(pal.displayName)
        } subtitle: {
            Text(line)
        } trailing: {
            // The count opens what it counts: the 等你 tab of its pane.
            WaitingBadge(count: waiting)
                .simultaneousGesture(TapGesture().onEnded {
                    model.open(.pal(pal.id), on: host)
                    model.openPendingList(pal: pal.id)
                })
        }
        .animation(.snappy, value: line)
        .animation(.snappy, value: waiting)
        .padding(.leading, inset ? 24 : 0)
        .accessibilityElement(children: .combine)
        // Activated, the row opens the agent, not its count.
        .accessibilityActivationPoint(.center)
        .accessibilityValue(StatusDot.label(pal.dot))
    }
}

/// Every row of the list (docs/workbench-design/mac-sidebar.html): a 28 pt
/// column for its picture, its name, a gray line under it, on the right
/// only what waits on the owner; one row height for all of them.
struct SidebarRowLayout<Icon: View, Title: View, Subtitle: View, Trailing: View>: View {
    @ViewBuilder var icon: Icon
    @ViewBuilder var title: Title
    @ViewBuilder var subtitle: Subtitle
    @ViewBuilder var trailing: Trailing
    @Environment(WindowModel.self) private var model

    var body: some View {
        HStack(spacing: 10) {
            icon.frame(width: 28, height: 28)
            VStack(alignment: .leading, spacing: 2) {
                title
                    .font(.body)
                    .lineLimit(1)
                subtitle
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 4)
            trailing
        }
        .padding(.vertical, Self.verticalPadding(model))
        .sidebarRowText()
    }

    static func verticalPadding(_ model: WindowModel) -> CGFloat {
        model.layout == .phone ? 3 : (Platform.isMac ? 8 : 1)
    }
}

/// The sidebar's foot: ＋ with its menu on the left, 设置 on the right.
/// Neutral glass; the theme color isn't used.
private struct SidebarFooter: View {
    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store
    let newSession: () -> Void
    let newWorkspace: () -> Void

    var body: some View {
        HStack {
            Menu {
                Button("新建 agent", systemImage: "square.and.pencil", action: newSession)
                Button("新建工作区", systemImage: "square.grid.2x2", action: newWorkspace)
                if store.alliesSupported != false {
                    Button("添加好友…", systemImage: "person.badge.plus") { model.showAllyInvite = true }
                }
            } label: {
                Image(systemName: "plus")
                    .font(.system(size: 15, weight: .semibold))
                    .frame(width: 32, height: 32)
                    .contentShape(.circle)
            }
            .menuIndicator(.hidden)
            .modifier(FooterMenuStyle())
            .tint(.primary)
            .disabled(!store.connection.isOnline)
            .accessibilityLabel("新建")
            .accessibilityIdentifier("sidebar-add")
            Spacer()
            Button {
                model.openSettings()
            } label: {
                Image(systemName: "gearshape")
                    .font(.system(size: 15, weight: .semibold))
                    .frame(width: 32, height: 32)
                    .contentShape(.circle)
            }
            .glassCircleButton()
            .tint(.primary)
            .accessibilityLabel("设置")
            .accessibilityIdentifier("sidebar-settings")
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
    }
}

/// The footer's ＋ as a menu button. On the Mac a Menu with the glass button
/// style draws as a flat chip; the borderless menu with glass outside it is
/// round glass like 设置 (as the page strips' ⋯, MacStripMenu).
private struct FooterMenuStyle: ViewModifier {
    func body(content: Content) -> some View {
        if Platform.isMac {
            content
                .buttonStyle(.plain)
                .frame(width: 32, height: 32)
                .glassEffect(.regular.interactive(), in: .circle)
        } else {
            content
                .menuStyle(.button)
                .buttonStyle(.glass)
                .buttonBorderShape(.circle)
        }
    }
}

/// 电脑与设备: the last row, quiet (secondary), like 最近的对话.
private struct DevicesListRow: View {
    @Environment(WindowModel.self) private var model

    var body: some View {
        SidebarRowLayout {
            Image(systemName: "desktopcomputer")
                .font(.system(size: 16))
                .foregroundStyle(.secondary)
        } title: {
            Text("主机与设备")
        } subtitle: {
            Text(model.pairedHost?.hostLabel ?? "")
        } trailing: {
            EmptyView()
        }
        .accessibilityElement(children: .combine)
    }
}

/// An Ally, with their drafts waiting for 发送.
private struct AllyListRow: View {
    @Environment(AppStore.self) private var store
    let ally: AllyInfo

    var body: some View {
        SidebarRowLayout {
            AllyAvatar(ally: ally, size: 28)
        } title: {
            HStack(spacing: 6) {
                Text(ally.displayName)
                AllyKindTag(kind: ally.kind)
            }
        } subtitle: {
            Text(Copy.allyLastLine(ally, assistant: store.assistantName))
        } trailing: {
            WaitingBadge(count: store.allyPendingCount(ally.id))
        }
        .accessibilityElement(children: .combine)
        .accessibilityValue(Copy.allyPresence(ally))
    }
}

/// A page's list as UIKit has it, in the debug log (its frame, margins,
/// insets, and how far its rows are from its sides), once it is laid out and
/// when that changes. iPads (12-21): on the iPad mini a page's grouped
/// sections were laid out against the column's edges, no side margin at
/// all, where a list straight in the column has its margins; a page's list
/// sits in the pager's horizontal scroll view instead, and its sides came
/// out bare there. A list whose rows reach both of its sides is said to
/// `bare`, with the margin the column's own view controller has (at least
/// 16 pt), for the page to give its sections.
private struct PageListProbe: UIViewRepresentable {
    /// iPads and phones; the Mac's sidebar list (its own style) in DEBUG only, for the log.
    static let on: Bool = {
        #if DEBUG
        true
        #else
        !Platform.isMac
        #endif
    }()
    let name: String
    let bare: (CGFloat) -> Void
    func makeUIView(context: Context) -> Probe { Probe(name: name) }
    func updateUIView(_ v: Probe, context: Context) { v.bare = bare }
    final class Probe: UIView {
        let name: String
        var bare: ((CGFloat) -> Void)?
        private var last = ""
        private var watched: UICollectionView?
        private var sizeWatch: NSKeyValueObservation?
        init(name: String) { self.name = name; super.init(frame: .zero); isUserInteractionEnabled = false }
        required init?(coder: NSCoder) { fatalError() }
        override func layoutSubviews() {
            super.layoutSubviews()
            DispatchQueue.main.async { [weak self] in self?.report() }
        }
        private func report() {
            guard let list = findList() else { return }
            if watched !== list {
                watched = list
                // Its rows come after the page is laid out: looked at again when they do.
                sizeWatch = list.observe(\.contentSize) { [weak self] _, _ in
                    DispatchQueue.main.async { self?.report() }
                }
            }
            let width = list.bounds.width
            let cells = list.visibleCells.filter { !$0.isHidden && $0.frame.width > 0 }
            let leading = cells.map(\.frame.minX).min()
            let trailing = cells.map(\.frame.maxX).max().map { width - $0 }
            let vc = viewController
            let column = vc?.systemMinimumLayoutMargins
            let sides = leading.map { l in "rows \(Int(l)) from the leading side, \(Int(trailing ?? 0)) from the trailing" } ?? "no rows yet"
            let line = "\(name): frame \(list.frame.size) margins \(list.directionalLayoutMargins) safe \(list.safeAreaInsets) content \(list.adjustedContentInset) size \(list.contentSize); \(sides); column margins \(column.map { "\(Int($0.leading)), \(Int($0.trailing))" } ?? "-") (\(vc.map { "\(type(of: $0))" } ?? "no controller")), width \(Int(width))"
            if line != last {
                last = line
                debugLog("[sidebar] page \(line)")
            }
            guard let leading, let trailing, width > 0, leading < 1, trailing < 1 else { return }
            bare?(max(16, column?.leading ?? 0))
        }
        /// The page's own list: of the lists around the probe (the pager's
        /// pages are side by side), the one where the probe is.
        private func findList() -> UICollectionView? {
            guard let window else { return nil }
            let mine = convert(bounds, to: window)
            var v: UIView? = superview
            while let x = v {
                let lists = Self.lists(in: x)
                if !lists.isEmpty {
                    return lists.min { a, b in
                        abs(a.convert(a.bounds, to: window).midX - mine.midX) < abs(b.convert(b.bounds, to: window).midX - mine.midX)
                    }
                }
                v = x.superview
            }
            return nil
        }
        private static func lists(in v: UIView) -> [UICollectionView] {
            if let c = v as? UICollectionView { return [c] }
            return v.subviews.flatMap { lists(in: $0) }
        }
        private var viewController: UIViewController? {
            var r: UIResponder? = self
            while let x = r {
                if let vc = x as? UIViewController { return vc }
                r = x.next
            }
            return nil
        }
    }
}

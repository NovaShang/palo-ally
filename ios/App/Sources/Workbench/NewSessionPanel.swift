import PaloAllyKit
import SwiftUI

/// 新建会话 (workbench-prd §9): the folders used lately, the open session's
/// folder first. Type to search; Return starts a session in the highlighted
/// folder, ⌘↩ adds it to the workspace you're in; 选择其他文件夹… walks the
/// computer's folders. The new session opens, named by its first words.
struct NewSessionPanel: View {
    /// An item of a 待办 for the new agent: its folder leads, its words are
    /// the first message, and it's being done by the agent from then on.
    struct FirstWords: Identifiable {
        let item: BacklogItem
        /// Whose list it's on (nil: the assistant's).
        let owner: String?
        let folder: String?
        var id: String { item.id }
    }
    var first: FirstWords? = nil
    /// The new agent's page is opening.
    var opened: () -> Void = {}

    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var folders: [SessionFolder]?
    @State private var query = ""
    @State private var highlighted: String?
    @State private var starting: String?
    @State private var failure: String?
    @State private var browsing = false
    /// The harness it starts on, on that harness' default model; nil: the assistant's.
    @State private var chosenHarness: String?
    @FocusState private var searching: Bool

    /// The workspace of the page that's open: ⌘↩ puts the new session in it.
    private var workspace: Workspace? {
        store.workspaceID(of: model.selection).flatMap { store.workspace(id: $0) }
    }

    /// The open session's folder first, then the others as the host listed them.
    private var shown: [SessionFolder] {
        var list = folders ?? []
        let lead = first?.folder ?? store.openSessionFolder(model.selection)
        if let cwd = lead, let i = list.firstIndex(where: { $0.path == cwd }), i > 0 {
            list.insert(list.remove(at: i), at: 0)
        } else if let cwd = lead, !list.contains(where: { $0.path == cwd }) {
            list.insert(SessionFolder(path: cwd, name: (cwd as NSString).lastPathComponent, lastUsedAt: 0), at: 0)
        }
        let q = query.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else { return list }
        return list.filter { $0.name.localizedCaseInsensitiveContains(q) || $0.path.localizedCaseInsensitiveContains(q) }
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                TextField("搜索文件夹", text: $query)
                    .textFieldStyle(.plain)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .glassEffect(.regular, in: .capsule)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .focused($searching)
                    .submitLabel(.go)
                    .onSubmit { startHighlighted(into: nil) }
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .accessibilityIdentifier("new-session-search")
                if store.agentHarnesses.count > 1 { modelPicker }
                list
            }
            .navigationTitle("新建 agent")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() }.tint(.primary) }
            }
            .navigationDestination(isPresented: $browsing) {
                FolderPicker(chosen: { start($0, into: nil) })
                    .modifier(InContentNavigationBar())
            }
            .task(id: store.connection.isOnline) {
                guard store.connection.isOnline else { return }
                folders = (try? await store.sessionFolders()) ?? folders ?? []
                highlighted = highlighted ?? shown.first?.path
            }
            .onAppear { searching = true }
            .onChange(of: query) { _, _ in highlighted = shown.first?.path }
            // ↑ ↓ move the highlight; ⌘↩ adds to the workspace you're in.
            .onKeyPress(.downArrow) { move(1); return .handled }
            .onKeyPress(.upArrow) { move(-1); return .handled }
            .background {
                if let workspace {
                    Button("加到工作区") { startHighlighted(into: workspace.id) }
                        .keyboardShortcut(.return, modifiers: .command)
                        .opacity(0)
                        .accessibilityHidden(true)
                }
            }
        }
        #if targetEnvironment(macCatalyst)
        .frame(minWidth: 460, minHeight: 440)
        #endif
        .presentationDetents([.medium, .large])
        .accessibilityIdentifier("new-session")
    }

    /// More than one harness here: which one it starts on, side by side (the assistant's first, chosen by default).
    private var modelPicker: some View {
        let harnesses = store.agentHarnesses
        return HStack(spacing: 10) {
            ForEach(Array(harnesses.enumerated()), id: \.element.id) { i, h in
                let on = (chosenHarness ?? harnesses.first?.id) == h.id
                Button { chosenHarness = i == 0 ? nil : h.id } label: { HarnessTile(harness: h, on: on) }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("new-session-harness-\(h.id)")
                    .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 12)
    }

    private var list: some View {
        List {
            if let failure {
                Text(Copy.spaced(failure)).foregroundStyle(.red)
            }
            ForEach(shown) { folder in
                Button { start(folder.path, into: nil) } label: { row(folder) }
                    .tint(.primary)
                    .listRowBackground(highlighted == folder.path ? Color.primary.opacity(0.08) : nil)
                    .disabled(starting != nil || !store.connection.isOnline)
                    .accessibilityIdentifier("new-session-\(folder.name)")
            }
            Section {
                Button { browsing = true } label: {
                    Label("选择其他文件夹…", systemImage: "folder.badge.plus")
                }
                .tint(.primary)
                .disabled(starting != nil || !store.connection.isOnline)
                .accessibilityIdentifier("new-session-other")
            } footer: {
                if let workspace {
                    Text("⌘↩ 加到工作区「\(workspace.title(pals: store.pals))」")
                }
            }
        }
        .overlay {
            if folders == nil {
                ProgressView()
            } else if shown.isEmpty, !query.isEmpty {
                Text("没有匹配的文件夹。").foregroundStyle(.secondary).padding(32)
            }
        }
    }

    private func row(_ folder: SessionFolder) -> some View {
        HStack(spacing: 12) {
            Image(systemName: "folder")
                .foregroundStyle(.secondary)
                .frame(width: 24)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(folder.name).foregroundStyle(.primary).lineLimit(1)
                Text(CCSession.shortPath(folder.path))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.head)
            }
            Spacer(minLength: 4)
            if starting == folder.path { ProgressView() }
        }
        .contentShape(.rect)
    }

    private func move(_ step: Int) {
        let list = shown
        guard !list.isEmpty else { return }
        let i = list.firstIndex { $0.path == highlighted } ?? (step > 0 ? -1 : list.count)
        highlighted = list[min(max(i + step, 0), list.count - 1)].path
    }

    private func startHighlighted(into workspaceID: String?) {
        guard let path = highlighted ?? shown.first?.path else { return }
        start(path, into: workspaceID)
    }

    private func start(_ path: String, into requested: String?) {
        guard starting == nil else { return }
        // 并排 → 新开 asks for a tile in its workspace.
        let workspaceID = requested ?? model.newSessionIntoWorkspace
        // 向右分出 / 向下分出: beside that pane (read now: closing clears it).
        let placement = requested == nil ? model.newSessionPlacement : nil
        starting = path
        failure = nil
        Task {
            defer { starting = nil }
            do {
                let pal = try await store.createSession(cwd: path, text: first.map { AppStore.backlogQuote($0.item) }, workspaceId: workspaceID,
                                                        harness: chosenHarness)
                if let first { store.markBacklogStarted(first.item, by: pal.id, forPal: first.owner) }
                dismiss()
                opened()
                if let workspaceID, model.selection == .workspace(workspaceID) {
                    // A tile in the workspace that's open: it is the one to talk to.
                    if placement != nil { try? await model.addPane(pal.id, to: workspaceID, placement: placement) }
                    model.activate(tile: pal.id, in: workspaceID)
                } else {
                    model.openPal(pal.id)
                }
            } catch {
                failure = Copy.error(error)
                browsing = false
            }
        }
    }
}

/// One harness to start an agent on: its mark, the family's name, its default model.
private struct HarnessTile: View {
    let harness: HarnessCapabilities
    let on: Bool
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        VStack(spacing: 6) {
            HarnessMark(id: harness.id).frame(width: 30, height: 30)
            Text(HarnessMark.family(harness)).font(.subheadline.weight(.semibold)).lineLimit(1)
            Text(HarnessMark.defaultModel(harness)).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 12)
        .background(on ? AnyShapeStyle(Color.primary.opacity(scheme == .dark ? 0.16 : 0.03)) : AnyShapeStyle(Color.primary.opacity(0.06)),
                    in: .rect(cornerRadius: 16, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(on ? Color.accentColor : .clear, lineWidth: 1.5)
        }
        .contentShape(.rect(cornerRadius: 16))
    }
}

/// Each harness' mark: its model family's logo.
struct HarnessMark: View {
    let id: String

    static func family(_ h: HarnessCapabilities) -> String {
        switch h.id {
        case "claude-code": "Claude"
        case "antigravity": "Gemini"
        case "dsh": "DeepSeek"
        case "codex": "Codex"
        default: h.name
        }
    }

    /// Its default model, short: Claude's says which model "default" is.
    static func defaultModel(_ h: HarnessCapabilities) -> String {
        guard let m = h.models.first else { return "" }
        let name = m.value == "default" && !m.description.isEmpty ? m.description.components(separatedBy: " · ").first ?? m.description : m.displayName
        return name.replacingOccurrences(of: "Gemini ", with: "").replacingOccurrences(of: "DeepSeek ", with: "")
    }

    var body: some View {
        Image(asset)
            .resizable()
            .scaledToFit()
            .accessibilityHidden(true)
    }

    // The makers' marks (lobehub/icons, MIT), as each tile names its family.
    private var asset: String {
        switch id {
        case "antigravity": "HarnessGemini"
        case "dsh": "HarnessDeepSeek"
        case "codex": "HarnessCodex"
        default: "HarnessClaude"
        }
    }
}

extension AppStore {
    /// The workspace a page belongs to: its own, or the session's.
    func workspaceID(of page: WindowModel.Conversation?) -> String? {
        switch page {
        case .workspace(let id): id
        case .pal(let id): pal(id: id)?.workspaceId
        default: nil
        }
    }

    /// The folder of the session that's open (a workspace: nothing).
    func openSessionFolder(_ page: WindowModel.Conversation?) -> String? {
        if case .pal(let id) = page { return pal(id: id)?.cwd }
        return nil
    }
}

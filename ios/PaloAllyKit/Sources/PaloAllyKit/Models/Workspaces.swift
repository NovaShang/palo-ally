import Foundation

// The workbench (docs/workbench-rpc.md): workspaces that group sessions,
// what 以前的 holds, folders to start a session in, one session's details,
// and the browser pane's tabs. A session is a `Pal` on the wire.

// MARK: - the dot

/// The one status dot every list, row and title shows (workbench-prd §3).
public enum StatusDotKind: Sendable, Hashable {
    /// Cyan, with a soft halo.
    case working
    /// Orange: it asked something and waits on the owner.
    case waiting
    /// Green: it finished something the owner hasn't looked at yet.
    case done
    /// Gray: nothing to see. Asleep, starting and stopped look like this too.
    case idle

    public init(_ a: PalAttention) {
        switch a {
        case .working: self = .working
        case .waiting: self = .waiting
        case .done: self = .done
        case .idle, .unknown: self = .idle
        }
    }

    /// The state in a word: 在忙 / 等你 / 做完了 / 空闲 (the dot's label, a line's
    /// fallback); the one vocabulary every list, title and details page uses.
    public var word: String {
        switch self {
        case .working: loc("在忙")
        case .waiting: loc("等你")
        case .done: loc("做完了")
        case .idle: loc("空闲")
        }
    }

    /// One of the computer's other sessions.
    public init(_ s: CCSessionStatus) {
        switch s {
        case .busy: self = .working
        case .waiting: self = .waiting
        case .idle, .stopped, .unknown: self = .idle
        }
    }
}

extension Pal {
    /// Its state for the dot and the indicator: idle with background tasks or
    /// subagents still running counts as working.
    public var dot: StatusDotKind {
        let d = StatusDotKind(attention)
        return d == .idle && tasksRunning > 0 ? .working : d
    }
}

// MARK: - workspaces

/// A set of sessions the owner tiles together (workbench-prd §2).
public struct Workspace: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    /// Empty: not named yet; the members' names stand in.
    public var name: String
    /// Session ids, in the sidebar's order.
    public var memberIds: [String]
    /// The tiling, kept as the host sends it (`LayoutNode`); nil = not laid out yet.
    public var layout: JSONValue?
    public var createdAt: Int64
    public var updatedAt: Int64

    public init(id: String, name: String = "", memberIds: [String] = [], layout: JSONValue? = nil,
                createdAt: Int64 = 0, updatedAt: Int64 = 0) {
        self.id = id; self.name = name; self.memberIds = memberIds; self.layout = layout
        self.createdAt = createdAt; self.updatedAt = updatedAt
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        id = l.string("id", or: UUID().uuidString)
        name = l.string("name", or: "")
        memberIds = l.decode([String].self, "memberIds", or: [])
        if let v = l.decode(JSONValue.self, "layout"), v != .null { layout = v } else { layout = nil }
        createdAt = l.millis("createdAt", or: 0)
        updatedAt = l.millis("updatedAt", or: 0)
    }

    /// What it's called: its name, else its members' names put together.
    public func title(pals: [Pal]) -> String {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if !n.isEmpty { return n }
        let names = memberIds.compactMap { id in pals.first { $0.id == id }?.displayName }
        return names.prefix(3).joined(separator: " · ")
    }
}

/// `workspaces.list → {workspaces, sessionOrder}`, and the `workspaces.updated`
/// event. The array order is the owner's manual order; `sessionOrder` is that of
/// the sessions in no workspace (nil from a host that doesn't keep one).
public struct WorkspacesResult: Decodable, Sendable {
    public var workspaces: [Workspace]
    public var sessionOrder: [String]?
    public init(workspaces: [Workspace], sessionOrder: [String]? = nil) {
        self.workspaces = workspaces; self.sessionOrder = sessionOrder
    }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        workspaces = try l.array(Workspace.self, "workspaces", or: [])
        sessionOrder = l.decode([String].self, "sessionOrder")
    }
}

/// `workbench.order.set`: the owner's drag in the sidebar. `kind` is
/// "sessions" (those in no workspace) or "workspaces".
public struct OrderSetParams: Codable, Sendable {
    public var kind: String
    public var ids: [String]
    public init(kind: String, ids: [String]) { self.kind = kind; self.ids = ids }
}

/// `workbench.order.set → {sessionOrder, workspaceOrder}`.
public struct OrderSetResult: Decodable, Sendable {
    public var sessionOrder: [String]
    public var workspaceOrder: [String]
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        sessionOrder = l.decode([String].self, "sessionOrder", or: [])
        workspaceOrder = l.decode([String].self, "workspaceOrder", or: [])
    }
}

/// `workspaces.create → {workspace}`, `workspaces.update → {workspace}`.
public struct WorkspaceResult: Decodable, Sendable {
    public var workspace: Workspace?
    public init(workspace: Workspace?) { self.workspace = workspace }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        workspace = l.expect("workspace", l.decode(Workspace.self, "workspace"))
    }
}

public struct WorkspaceCreateParams: Codable, Sendable {
    public var name: String?
    public var memberIds: [String]
    public init(name: String? = nil, memberIds: [String]) { self.name = name; self.memberIds = memberIds }
}

/// Only what is given changes. `layout: .null` clears the tiling.
public struct WorkspaceUpdateParams: Codable, Sendable {
    public var id: String
    public var name: String?
    public var layout: JSONValue?
    /// Reorders the members (the set is unchanged).
    public var memberIds: [String]?
    public init(id: String, name: String? = nil, layout: JSONValue? = nil, memberIds: [String]? = nil) {
        self.id = id; self.name = name; self.layout = layout; self.memberIds = memberIds
    }
}

/// No `workspaceId`: out of its workspace, an ordinary session again.
public struct WorkspaceMoveParams: Codable, Sendable {
    public var palId: String
    public var workspaceId: String?
    /// Where it lands: in the workspace's members, or in the ordinary sessions when it leaves one.
    public var index: Int?
    public init(palId: String, workspaceId: String? = nil, index: Int? = nil) {
        self.palId = palId; self.workspaceId = workspaceId; self.index = index
    }
}

// MARK: - what the sidebar lists

/// The sidebar's sections, worked out from the sessions and workspaces
/// (workbench-prd §4). Pure: the same input, the same tree.
public struct SidebarTree: Sendable, Equatable {
    public struct WorkspaceNode: Sendable, Equatable, Identifiable {
        public var workspace: Workspace
        /// Its name, else the members'.
        public var title: String
        /// The sessions in it, in its order.
        public var members: [Pal]
        /// How many of them wait on the owner.
        public var waiting: Int
        public var id: String { workspace.id }
    }

    /// In the owner's order (the host's array order); from a host that keeps
    /// none, oldest first so rows keep their places as layouts change.
    public var workspaces: [WorkspaceNode]
    /// Ordinary sessions (in no workspace, not folded): the owner's order, one
    /// the order doesn't know yet on top; without an order, the latest activity first.
    public var sessions: [Pal]
    /// Sessions put away for lack of use: 以前的 holds them.
    public var foldedCount: Int
    /// Those sessions, the latest activity first (the sidebar's 更早的会话).
    public var folded: [Pal] = []
    /// Sessions waiting on the owner, anywhere.
    public var waitingCount: Int

    public init(workspaces: [WorkspaceNode] = [], sessions: [Pal] = [], foldedCount: Int = 0, waitingCount: Int = 0) {
        self.workspaces = workspaces; self.sessions = sessions; self.foldedCount = foldedCount; self.waitingCount = waitingCount
    }

    public static func build(pals: [Pal], workspaces: [Workspace], sessionOrder: [String]? = nil) -> SidebarTree {
        let byID = Dictionary(pals.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var inWorkspace = Set<String>()
        var nodes: [WorkspaceNode] = []
        let listed = sessionOrder == nil
            ? workspaces.sorted(by: { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) })
            : workspaces
        for w in listed {
            var ids = w.memberIds
            // A session that says it is in this workspace, listed or not.
            for p in pals where p.workspaceId == w.id && !ids.contains(p.id) { ids.append(p.id) }
            var seen = Set<String>()
            let members = ids.compactMap { id -> Pal? in
                guard !inWorkspace.contains(id), seen.insert(id).inserted, let p = byID[id] else { return nil }
                return p
            }
            members.forEach { inWorkspace.insert($0.id) }
            nodes.append(WorkspaceNode(workspace: w, title: w.title(pals: pals), members: members,
                                       waiting: members.filter { $0.attention == .waiting }.count))
        }
        let loose = pals.enumerated().filter { !inWorkspace.contains($0.element.id) }
        var ordinary = loose.filter { !$0.element.folded }
            .sorted { a, b in
                let (x, y) = (a.element.updatedAt ?? 0, b.element.updatedAt ?? 0)
                return x != y ? x > y : a.offset < b.offset
            }
            .map(\.element)
        if let sessionOrder {
            // The owner's order; a session it doesn't list yet is new, so on top.
            let rank = Dictionary(sessionOrder.enumerated().map { ($1, $0) }, uniquingKeysWith: { a, _ in a })
            let fresh = ordinary.filter { rank[$0.id] == nil }
            let known = ordinary.filter { rank[$0.id] != nil }.sorted { rank[$0.id]! < rank[$1.id]! }
            ordinary = fresh + known
        }
        let folded = loose.map(\.element).filter(\.folded).sorted { ($0.updatedAt ?? 0) > ($1.updatedAt ?? 0) }
        var tree = SidebarTree(workspaces: nodes, sessions: ordinary, foldedCount: folded.count,
                               waitingCount: pals.filter { $0.attention == .waiting }.count)
        tree.folded = folded
        return tree
    }

    /// The counts from 等你的事 (`open`: a Pal's open items): a workspace's is
    /// its members' items, the tree's how many sessions have any. Every
    /// waiting count reads the list, nothing else.
    public func counting(_ open: (String) -> Int) -> SidebarTree {
        var tree = self
        var each: [String: Int] = [:]
        for p in workspaces.flatMap(\.members) + sessions + folded { each[p.id] = open(p.id) }
        for i in tree.workspaces.indices {
            tree.workspaces[i].waiting = tree.workspaces[i].members.reduce(0) { $0 + (each[$1.id] ?? 0) }
        }
        tree.waitingCount = each.values.filter { $0 > 0 }.count
        return tree
    }

    /// The sidebar's order of ordinary sessions, ready to send back after a drag.
    public var sessionIDs: [String] { sessions.map(\.id) }

    /// 以前的 N: what the earlier list holds when it has been read, else the
    /// sessions already folded.
    public func earlierCount(loaded: [EarlierItem]?) -> Int { loaded?.count ?? foldedCount }
}

/// The sidebar's rows and their order, and what waits: `SidebarTree`
/// without the agents themselves, so it only changes when the list does.
public struct SidebarShape: Sendable, Equatable {
    public struct Node: Sendable, Equatable, Identifiable {
        public var id: String
        public var title: String
        public var memberIDs: [String]
        /// How many things in it wait on the owner.
        public var waiting: Int
    }

    public var workspaces: [Node] = []
    public var sessionIDs: [String] = []
    /// How many agents have something waiting on the owner.
    public var waitingCount = 0

    public init() {}

    public init(_ tree: SidebarTree, othersWaiting: Int) {
        workspaces = tree.workspaces.map { Node(id: $0.id, title: $0.title, memberIDs: $0.members.map(\.id), waiting: $0.waiting) }
        sessionIDs = tree.sessionIDs
        waitingCount = tree.waitingCount + othersWaiting
    }
}

/// An agent as a menu lists it: its name and where it is, nothing of what it's doing.
public struct AgentRef: Sendable, Equatable, Identifiable {
    public var id: String
    public var displayName: String
    public var workspaceId: String?
}

// MARK: - 以前的

/// One line of 以前的 (`pals.earlier`): a session that ended, one put away
/// for lack of use, or a conversation from the computer's terminal.
public struct EarlierItem: Codable, Sendable, Hashable, Identifiable {
    public enum Kind: String, TolerantStringEnum {
        case ended, folded, recent, unknown
        public static let fallback = Kind.unknown
    }
    public var kind: Kind
    /// Stable: `ended:<sessionId>`, `folded:<palId>`, `recent:<sessionId>`
    /// (another harness': `recent:<harness>:<sessionId>`).
    public var key: String
    /// Folded only: the session's id.
    public var palId: String?
    public var sessionId: String
    public var name: String
    public var cwd: String
    /// Ended: when it ended. Folded: when last used. Recent: last changed.
    public var at: Int64
    /// Ended only: the workspace it was in.
    public var workspaceId: String?
    /// The harness it is on when not Claude Code's (an id of the host's `harnesses`): one
    /// opened in Antigravity's or DeepSeek Harness' own app, or an agent that ran on one.
    public var harness: String?

    public var id: String { key }

    enum CodingKeys: String, CodingKey { case kind, key, palId = "id", sessionId, name, cwd, at, workspaceId, harness }

    public init(kind: Kind, key: String, palId: String? = nil, sessionId: String, name: String, cwd: String, at: Int64,
                workspaceId: String? = nil, harness: String? = nil) {
        self.kind = kind; self.key = key; self.palId = palId; self.sessionId = sessionId; self.name = name
        self.cwd = cwd; self.at = at; self.workspaceId = workspaceId; self.harness = harness
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        kind = l.decode(Kind.self, "kind", or: .unknown)
        sessionId = l.string("sessionId", or: "")
        key = l.string("key", or: "\(kind.rawValue):\(sessionId)")
        palId = l.string("id")
        name = l.string("name", or: "")
        cwd = l.string("cwd", or: "")
        at = l.millis("at", or: 0)
        workspaceId = l.string("workspaceId")
        harness = l.string("harness")
    }

    /// What it's called: its name on one line, else its folder's.
    public var displayTitle: String {
        let t = name.replacingOccurrences(of: "\n", with: " ").trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? EarlierGroup.name(of: cwd) : t
    }
}

/// One folder's earlier sessions, newest first.
public struct EarlierGroup: Sendable, Hashable, Identifiable {
    public var cwd: String
    public var items: [EarlierItem]
    public var id: String { cwd }
    public var name: String { Self.name(of: cwd) }
    public var path: String { CCSession.shortPath(cwd) }

    static func name(of cwd: String) -> String {
        let short = CCSession.shortPath(cwd)
        let last = (short as NSString).lastPathComponent
        return last.isEmpty ? short : last
    }

    /// By folder: the folder used most lately first. With a query, only
    /// those whose title or folder has it (any case).
    public static func group(_ items: [EarlierItem], matching query: String = "") -> [EarlierGroup] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let shown = q.isEmpty ? items : items.filter {
            $0.displayTitle.lowercased().contains(q) || CCSession.shortPath($0.cwd).lowercased().contains(q)
        }
        var byFolder: [String: [EarlierItem]] = [:]
        for i in shown { byFolder[i.cwd, default: []].append(i) }
        return byFolder.map { cwd, list in
            EarlierGroup(cwd: cwd, items: list.sorted { ($0.at, $0.key) > ($1.at, $1.key) })
        }
        .sorted { a, b in
            let (x, y) = (a.items.first?.at ?? 0, b.items.first?.at ?? 0)
            return x != y ? x > y : a.cwd < b.cwd
        }
    }
}

public struct EarlierParams: Codable, Sendable {
    public var limit: Int?
    public var folder: String?
    /// 已归档's search: every Claude Code conversation on the computer whose title, folder or id has it.
    public var query: String?
    public init(limit: Int? = nil, folder: String? = nil, query: String? = nil) { self.limit = limit; self.folder = folder; self.query = query }
}

/// `pals.earlier → {items}`.
public struct EarlierResult: Decodable, Sendable {
    public var items: [EarlierItem]
    public init(items: [EarlierItem]) { self.items = items }
    public init(from decoder: Decoder) throws {
        items = try Lenient(decoder).array(EarlierItem.self, "items", or: [])
    }
}

/// `pals.end → {earlier}`.
public struct PalEndResult: Decodable, Sendable {
    public var earlier: EarlierItem?
    public init(earlier: EarlierItem?) { self.earlier = earlier }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        earlier = l.expect("earlier", l.decode(EarlierItem.self, "earlier"))
    }
}

/// `pals.resume {key}` (→ `{pal}`, as `pals.wake` answers).
public struct PalResumeParams: Codable, Sendable {
    public var key: String
    public init(key: String) { self.key = key }
}

// MARK: - starting a session

/// `pals.create {cwd, name?, text?, workspaceId?}` (→ `{pal}`).
public struct PalCreateParams: Codable, Sendable {
    public var cwd: String
    public var name: String?
    public var text: String?
    public var workspaceId: String?
    /// Another harness than the assistant's, chosen with its model (nil: the assistant's, its default model).
    public var harness: String?
    public var model: String?
    public init(cwd: String, name: String? = nil, text: String? = nil, workspaceId: String? = nil, harness: String? = nil, model: String? = nil) {
        self.cwd = cwd; self.name = name; self.text = text; self.workspaceId = workspaceId; self.harness = harness; self.model = model
    }
}

/// A folder to start a session in.
public struct SessionFolder: Codable, Sendable, Hashable, Identifiable {
    public var path: String
    public var name: String
    public var lastUsedAt: Int64
    public var id: String { path }
    enum CodingKeys: String, CodingKey { case path, name, lastUsedAt }

    public init(path: String, name: String, lastUsedAt: Int64) { self.path = path; self.name = name; self.lastUsedAt = lastUsedAt }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        path = l.string("path", or: "")
        name = l.string("name", or: (path as NSString).lastPathComponent)
        lastUsedAt = l.millis("lastUsedAt", or: 0)
    }
}

public struct FoldersParams: Codable, Sendable {
    public var limit: Int?
    public init(limit: Int? = nil) { self.limit = limit }
}

/// `pals.folders → {folders}`.
public struct FoldersResult: Decodable, Sendable {
    public var folders: [SessionFolder]
    public init(folders: [SessionFolder]) { self.folders = folders }
    public init(from decoder: Decoder) throws {
        folders = try Lenient(decoder).array(SessionFolder.self, "folders", or: [])
    }
}

// MARK: - one session's details

/// A model the session can use, and the thinking depths it allows (none: no choice).
public struct PalModelOption: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var efforts: [String]
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        id = l.string("id", or: "")
        name = l.string("name", or: id)
        efforts = l.decode([String].self, "efforts", or: [])
    }
}

/// A background task or sub-agent running in a session.
public struct PalTask: Codable, Sendable, Hashable, Identifiable {
    public enum Kind: String, TolerantStringEnum {
        case subagent, bg, unknown
        public static let fallback = Kind.unknown
    }
    public var id: String
    public var title: String
    public var kind: Kind
    public var startedAt: Int64
    public var summary: String?
    /// An ended one (`pastTasks`): when, and how it ended.
    public var endedAt: Int64?
    public var status: Ending?

    public enum Ending: String, TolerantStringEnum {
        case done, failed, stopped, unknown
        public static let fallback = Ending.unknown
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        id = l.string("id", or: "")
        title = l.string("title", or: "")
        kind = l.decode(Kind.self, "kind", or: .unknown)
        startedAt = l.millis("startedAt", or: 0)
        summary = l.string("summary")
        endedAt = l.millis("endedAt")
        status = l.decode(Ending.self, "status")
    }
}

/// `pals.detail → …`: everything the title capsule's details show.
public struct PalDetail: Decodable, Sendable {
    public var pal: Pal?
    public var contextTokens: Int?
    public var contextWindow: Int?
    public var costTotalUsd: Double
    public var spentToday: Double
    public var model: String?
    public var effort: String?
    public var models: [PalModelOption]
    /// Which of `models` it runs on (its `model` is often the full id an alias stands for); nil: none of them.
    public var modelOption: String?
    /// The depths its model takes.
    public var efforts: [String]
    /// The permission mode chosen for it (it starts and wakes in it); nil: a
    /// host that can't switch it (the picker hides).
    public var permissionMode: String?
    /// The one Claude Code says it runs in now, while it runs (auto needs a
    /// model that has it: it may be another).
    public var runningMode: String?
    /// What `pals.setMode` takes, plus the one it is in when that's none of them.
    public var permissionModes: [String]
    public var tasks: [PalTask]
    /// Its tasks that ended, newest first.
    public var pastTasks: [PalTask]
    public var lastCompactAt: Int64?

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        pal = l.expect("pal", l.decode(Pal.self, "pal"))
        contextTokens = l.int("contextTokens")
        contextWindow = l.int("contextWindow")
        costTotalUsd = l.expect("costTotalUsd", l.double("costTotalUsd")) ?? 0
        spentToday = l.expect("spentToday", l.double("spentToday")) ?? 0
        model = l.string("model")
        effort = l.string("effort")
        models = l.array(PalModelOption.self, "models", or: [])
        modelOption = l.string("modelOption")
        // older hosts: the option whose id is its model
        let options = models, current = model
        efforts = l.array(String.self, "efforts") ?? options.first { $0.id == current }?.efforts ?? []
        // older hosts send none of these: no picker
        permissionMode = l.string("permissionMode")
        runningMode = l.string("runningMode")
        permissionModes = l.array(String.self, "permissionModes") ?? []
        tasks = l.array(PalTask.self, "tasks", or: [])
        pastTasks = l.array(PalTask.self, "pastTasks") ?? [] // older hosts don't keep them
        lastCompactAt = l.millis("lastCompactAt")
    }
}

public struct PalSetModelParams: Codable, Sendable {
    public var id: String
    public var model: String?
    public var effort: String?
    public init(id: String, model: String? = nil, effort: String? = nil) { self.id = id; self.model = model; self.effort = effort }
}

public struct PalSetModeParams: Codable, Sendable {
    public var id: String
    public var mode: String
    public init(id: String, mode: String) { self.id = id; self.mode = mode }
}

public struct PalStopTaskParams: Codable, Sendable {
    public var id: String
    public var taskId: String
    public init(id: String, taskId: String) { self.id = id; self.taskId = taskId }
}

public struct PalRevealParams: Codable, Sendable {
    public var id: String
    /// `finder` or `terminal`.
    public var kind: String
    public init(id: String, kind: String) { self.id = id; self.kind = kind }
}

/// An answer that is `{}`.
public struct EmptyResult: Decodable, Sendable {
    public init() {}
    public init(from decoder: Decoder) throws {}
}

// MARK: - the browser pane's tabs

/// A tab in the right pane. Unknown kinds (a newer app wrote them) are kept.
public struct PaneTab: Codable, Sendable, Hashable {
    public var kind: String
    public var path: String?
    public var url: String?
    public init(kind: String, path: String? = nil, url: String? = nil) { self.kind = kind; self.path = path; self.url = url }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        kind = l.string("kind", or: "")
        path = l.string("path")
        url = l.string("url")
    }
}

public struct TabsState: Codable, Sendable, Hashable {
    public var tabs: [PaneTab]
    public var active: Int
    public var open: Bool
    public var updatedAt: Int64
    public init(tabs: [PaneTab] = [], active: Int = 0, open: Bool = false, updatedAt: Int64 = 0) {
        self.tabs = tabs; self.active = active; self.open = open; self.updatedAt = updatedAt
    }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        tabs = l.array(PaneTab.self, "tabs", or: [])
        active = l.int("active", or: 0)
        open = l.bool("open", or: false)
        updatedAt = l.millis("updatedAt", or: 0)
    }
}

public struct TabsGetParams: Codable, Sendable {
    public var key: String?
    public init(key: String? = nil) { self.key = key }
}

public struct TabsGetResult: Decodable, Sendable {
    public var states: [String: TabsState]
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        states = l.decode([String: TabsState].self, "states", or: [:])
    }
}

public struct TabsSetParams: Codable, Sendable {
    public var key: String
    public var tabs: [PaneTab]
    public var active: Int?
    public var open: Bool
    public init(key: String, tabs: [PaneTab], active: Int? = nil, open: Bool) {
        self.key = key; self.tabs = tabs; self.active = active; self.open = open
    }
}

public struct TabsSetResult: Decodable, Sendable {
    public var state: TabsState?
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        state = l.expect("state", l.decode(TabsState.self, "state"))
    }
}

/// `workbench.updated {key, state}`; `state` nil = the key was dropped.
public struct WorkbenchTabsUpdate: Sendable {
    public var key: String
    public var state: TabsState?
    public init?(json: JSONValue) {
        guard let key = json["key"]?.stringValue else { return nil }
        self.key = key
        state = json["state"].flatMap { try? $0.decode(TabsState.self) }
    }
}

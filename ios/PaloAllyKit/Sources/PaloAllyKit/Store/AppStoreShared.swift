import Foundation
import Observation

/// The state of one computer that every conversation on it shares: the
/// link, the lists, the cards, the settings. The assistant's store and each
/// Pal's scoped store read and write it through their own properties
/// (`AppStore.connection`, `.approvals`, …); a view observes whichever store
/// it holds and sees the same values.
@MainActor
@Observable
final class AppStoreShared {
    var connection: AppStore.Connection = .idle
    var displayedConnection: AppStore.Connection = .idle
    var connectionTrouble = false
    var hostName = ""
    var hostVersion = ""
    var hostMachineID: String?
    var connectionRoute: TransportRoute?
    var tasks: [AllyTask] = []
    var approvals: [Approval] = []
    var questions: [Question] = []
    var pendingItems: [PendingItem] = []
    /// The open ones in the list's order, and how many each agent has (a
    /// Pal's id, or the session id of another): kept with `pendingItems`
    /// (`syncPending`), read by every row's badge.
    private(set) var openPending: [PendingItem] = []
    private(set) var openPendingCounts: [String: Int] = [:]
    /// 待办, by folder (AppStore+Backlog.swift).
    var backlogs: [String: Backlog] = [:]
    /// Whose list is which folder's: "palo" or a Pal's id.
    var backlogFolders: [String: String] = [:]
    /// The host answers backlog.*; nil until asked.
    var backlogSupported: Bool?
    /// Words of items changed here that the host hasn't taken yet, by item id.
    var backlogEdits: [String: BacklogEdit] = [:]
    /// 下一件: how many times 换一件 was pressed, per agent.
    var backlogSkips: [String: Int] = [:]
    /// 下一件 put away: the day it was, per agent (also kept on the device).
    var backlogDismissed: [String: String] = [:]
    var watches: [Watch] = []
    var artifacts: [Artifact] = []
    var settings: HostSettings?
    var commands: [SlashCommand] = []
    var modelInfo: ModelInfo?
    /// What each harness on this computer can do, by id (hello, harness.updated); empty from an older host.
    var harnesses: [String: HarnessCapabilities] = [:]
    /// The assistant's harness id (hello); nil from an older host.
    var assistantHarness: String?
    /// Claude 用量 (AppStore+Usage.swift); the host answers usage.get (nil until asked).
    var usage: UsageStatus?
    var usageSupported: Bool?
    /// Still not read after a while (no process to ask).
    var usageOverdue = false
    var usageWait: Task<Void, Never>?
    var copiedClipboardIDs: Set<String> = []

    var allies: [AllyInfo] = []
    var alliesSupported: Bool?
    var allyLogs: [String: [AllyEntry]] = [:]
    var allyLogHasMore: [String: Bool] = [:]
    var looseAllyEntries: [String: AllyEntry] = [:]

    var sessions: [CCSession] = []
    var sessionsSupported: Bool?
    var sessionHooksEnabled: Bool?
    var helperDecisions: [String: HelperProposalStatus] = [:]
    var helperSessions: [String: String] = [:]
    var proposalHarnesses: [String: String] = [:]

    var pals: [Pal] = []
    var otherSessions: [CCSession] = []
    var palsSupported: Bool?
    var adoptions: [String: PalAdoption] = [:]
    var cancelledWaits: Set<String> = []
    var recentSessions: [RecentSession]?
    var recentSupported: Bool?
    var adoptDecisions: [String: PalAdoptProposalStatus] = [:]
    var adoptProposalPals: [String: String] = [:]

    var workspaces: [Workspace] = []
    /// The manual order of the sessions in no workspace; nil from a host that has none.
    var sessionOrder: [String]?
    var workspacesSupported: Bool?
    var earlierItems: [EarlierItem]?
    var earlierSupported: Bool?
    /// 已归档 N as the host counts it (`pals.list`'s `archived`).
    var archivedCount: Int?
    /// The host opens Pals in a terminal (`pals.list`'s `terminal`).
    var terminalSupported = false

    /// The sidebar's rows, without what each one says (`SidebarShape`): kept
    /// with the lists it comes from (`syncSidebar`).
    private(set) var sidebarShape = SidebarShape()

    /// `Pal.listed` as the menus list them: written only when their order,
    /// a name or a workspace changed.
    private(set) var listedAgents: [AgentRef] = []

    /// After `pendingItems` changed.
    func syncPending() {
        let open = pendingItems.filter(\.isOpen).sorted { ($0.blocking ? 1 : 0, $0.createdAt) > ($1.blocking ? 1 : 0, $1.createdAt) }
        if open != openPending { openPending = open }
        var counts: [String: Int] = [:]
        for item in open where item.source.kind == .pal || item.source.kind == .session {
            if let id = item.source.id { counts[id, default: 0] += 1 }
        }
        if counts != openPendingCounts {
            openPendingCounts = counts
            syncSidebar()
        }
    }

    /// After the agents, the workspaces, their order or the counts changed:
    /// written only when a row came, went, moved or was renamed, or a count
    /// changed, so a session's status line ticking leaves the list alone.
    func syncSidebar() {
        let counts = openPendingCounts
        let shape = SidebarShape(SidebarTree.build(pals: pals, workspaces: workspaces, sessionOrder: sessionOrder).counting { counts[$0] ?? 0 },
                                 othersWaiting: otherSessions.count { (counts[$0.id] ?? 0) > 0 })
        if shape != sidebarShape { sidebarShape = shape }
        let listed = Pal.listed(pals).map { AgentRef(id: $0.id, displayName: $0.displayName, workspaceId: $0.workspaceId) }
        if listed != listedAgents { listedAgents = listed }
    }

    /// Each Pal asked for alone (`AppStore.singlePal`), kept in step with `pals`.
    @ObservationIgnored private var palSlots: [String: PalSlot] = [:]

    func palSlot(_ id: String) -> PalSlot {
        if let s = palSlots[id] { return s }
        // Not through `pals`: a view's first read made it follow the whole list once.
        let s = PalSlot(_pals.first { $0.id == id })
        palSlots[id] = s
        return s
    }

    /// After `pals` changed: only the slots whose Pal changed are written.
    func syncPalSlots() {
        let byID = Dictionary(pals.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        for (id, slot) in palSlots {
            let p = byID[id]
            if slot.pal != p { slot.update(p) }
        }
    }
}

/// One Pal, observed on its own: a view reading it is re-rendered when this
/// Pal changes, not when any other on the list does (a split workspace's
/// tiles each follow their own session while the others tick).
@MainActor
@Observable
final class PalSlot {
    private(set) var pal: Pal?
    // A few of its facts observed apart: a view showing only its name (a
    // composer's prompt, a pane's title) or its state isn't re-rendered by
    // the status line and context ticking while the session works.
    private(set) var name: String?
    private(set) var status: PalStatus?
    private(set) var tasksRunning = 0
    private(set) var attention: PalAttention?
    private(set) var openInTerminal = false
    private(set) var harness: String?
    /// All of it but what ticks while it works (`Pal.still`).
    private(set) var still: Pal?

    init(_ pal: Pal?) {
        self.pal = pal
        still = pal?.still
        name = pal?.displayName
        status = pal?.status
        tasksRunning = pal?.tasksRunning ?? 0
        attention = pal?.attention
        openInTerminal = pal?.openInTerminal ?? false
        harness = pal?.harness
    }

    func update(_ p: Pal?) {
        pal = p
        if name != p?.displayName { name = p?.displayName }
        if status != p?.status { status = p?.status }
        if tasksRunning != p?.tasksRunning ?? 0 { tasksRunning = p?.tasksRunning ?? 0 }
        if attention != p?.attention { attention = p?.attention }
        if openInTerminal != p?.openInTerminal ?? false { openInTerminal = p?.openInTerminal ?? false }
        if harness != p?.harness { harness = p?.harness }
        let s = p?.still
        if still != s { still = s }
    }
}

/// A session on its way to becoming a Pal (`pals.adopt`).
public enum PalAdoption: Sendable, Hashable {
    /// Asked; the host is stopping the original and resuming its record.
    case working
    /// A terminal session: the owner quits it there (/exit), and the host
    /// carries on as soon as it has gone.
    case waitingForExit
    /// Didn't happen: why, in the host's words.
    case failed(String)
}

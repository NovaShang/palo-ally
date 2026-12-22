import Foundation

// Wire models — design.md §5.3. Every decoder is tolerant: unknown fields are
// ignored, unknown enum strings map to `.unknown`, malformed optional fields
// become nil, and missing required fields fall back to neutral defaults.

// MARK: - Enums

public enum ChatRole: String, TolerantStringEnum {
    case user, assistant, system, unknown
    public static let fallback = ChatRole.unknown
}

public enum ChatKind: String, TolerantStringEnum {
    case text, task, approval, notice, unknown
    /// Text the assistant put on the owner's clipboard (copy_to_clipboard).
    case clipboard
    /// The assistant asks the owner to choose (AskUserQuestion): a choice card.
    case question
    /// An exchange with an Ally (allies-prd §7.5): their assistant's words
    /// (`dir` in), or a message to them (`dir` out, its draft card).
    case ally
    /// The assistant proposes a helper (sessions-prd §6.6): a card with
    /// 开吧 / 不用 (`proposal`).
    case helper
    /// The assistant proposes adopting a recent conversation as a Pal
    /// (pals-prd §10): a card with 接管 / 不用 (`proposal`, read as `adoption`).
    case palAdopt = "pal_adopt"
    /// One of the owner's pending items (等你的事) surfaced at the bottom of
    /// the conversation (`pendingId`); its card follows the item.
    case pending
    public static let fallback = ChatKind.unknown
}

public enum ChatChannel: String, TolerantStringEnum {
    case app, cli, wechat, probe, schedule, system, unknown
    public static let fallback = ChatChannel.unknown
}

public enum TaskStatus: String, TolerantStringEnum {
    case running, done, failed, stopped, unknown
    case needsInput = "needs_input"
    public static let fallback = TaskStatus.unknown
}

public enum TaskSource: String, TolerantStringEnum {
    case auto, report, unknown
    public static let fallback = TaskSource.unknown
}

public enum ActivityKind: String, TolerantStringEnum {
    case text, unknown
    case toolUse = "tool_use"
    case toolResult = "tool_result"
    public static let fallback = ActivityKind.unknown
}

public enum ApprovalStatus: String, TolerantStringEnum {
    case pending, allowed, denied, expired, unknown
    public static let fallback = ApprovalStatus.unknown
}

public enum QuestionStatus: String, TolerantStringEnum {
    case pending, answered, expired, unknown
    public static let fallback = QuestionStatus.unknown
}

public enum WatchKind: String, TolerantStringEnum {
    case check, schedule, unknown
    public static let fallback = WatchKind.unknown
}

public enum WatchCreator: String, TolerantStringEnum {
    case agent, user, unknown
    public static let fallback = WatchCreator.unknown
}

/// Where a 目标 stands, as the owner sees it. `waiting` = needs the owner.
public enum GoalState: String, TolerantStringEnum {
    case tracking, waiting, done, paused, unknown
    public static let fallback = GoalState.unknown
}

/// One progress line on a goal, newest last.
public struct GoalProgress: Codable, Sendable, Hashable {
    public var at: Int64
    public var text: String

    public init(at: Int64, text: String) { self.at = at; self.text = text }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        at = l.millis("at", or: 0)
        text = l.string("text", or: "")
    }
}

public enum MemoryScope: String, TolerantStringEnum {
    case core, auto, unknown
    public static let fallback = MemoryScope.unknown
}

public enum WechatState: String, TolerantStringEnum {
    case off, connected, expired, unknown
    public static let fallback = WechatState.unknown
}

/// How much the assistant may reach out on WeChat on its own.
public enum WechatProactive: String, TolerantStringEnum {
    case off, hint, full, unknown
    public static let fallback = WechatProactive.unknown
}

// MARK: - ChatMessage

public struct ChatMessage: Codable, Sendable, Hashable, Identifiable {
    /// Local delivery state for optimistic echoes. Not on the wire.
    public enum Delivery: Sendable, Hashable {
        case sending, sent, failed
        /// Couldn't go out because we're offline; resent automatically on reconnect.
        case queued
        /// With the host, waiting for a terminal to quit the session (one kind
        /// of agent): it goes in once it's taken over.
        case held
    }

    /// 0 means "no seq yet" (an optimistic echo).
    public var seq: Int64
    public var id: String
    public var role: ChatRole
    public var kind: ChatKind
    public var text: String
    public var channel: ChatChannel
    public var ts: Int64
    public var proactive: Bool?
    public var taskId: String?
    public var approvalId: String?
    /// kind == .question: the question the card shows.
    public var questionId: String?
    /// kind == .pending: the item its card shows; on the owner's message, the item it answers.
    public var pendingId: String?
    /// Not in §5.3 but accepted if the host echoes it on the broadcast
    /// `chat.message` for a user turn (lets us merge the optimistic echo
    /// before the `chat.send` response lands).
    public var clientMsgId: String?
    /// Images the owner sent with the message.
    public var attachments: [Attachment]?
    /// kind == .clipboard: what the copied text is ("收货地址", "验证码").
    public var label: String?
    /// The owner quoted part of an earlier message.
    public var replyTo: ReplyTo?
    /// A schedule goal's output (晨报 and the like): shown as a card titled by the goal.
    public var card: MessageCard?
    /// kind == .ally: which Ally, what they're called, which way, and the
    /// exchange it shows (`ally.log` / `ally.entry`).
    public var allyId: String?
    public var allyName: String?
    public var dir: AllyDirection?
    public var entryId: String?
    /// kind == .ally: who wrote it (allies-prd §11.4): their side's person or
    /// assistant coming in; the owner (`ally.say`) or their assistant going out.
    public var author: AllyAuthor?
    /// kind == .helper: the helper the assistant proposes.
    public var proposal: HelperProposal?
    /// kind == .palAdopt: the conversation the assistant proposes adopting
    /// (`proposal` on the wire, as a helper's is).
    public var adoption: PalAdoptProposal?
    /// The Pal whose conversation this is (docs/pals-prd.md §8); nil for the
    /// assistant's own.
    public var pal: String?
    /// In a Pal's conversation: who said a `user` turn when it wasn't the
    /// owner (the assistant's words reach a Pal as a turn of their own).
    public var from: String?
    /// The owner's message in the assistant's conversation: what Claude Code
    /// keeps it under. Only these can be gone back to (回到这里重来,
    /// docs/rewind-prd.md); a Pal's own messages are their uuid already.
    public var uuid: String?
    /// Sent again with a change (a proposal card's status): the seq that
    /// change took. `sync{sinceSeq}` gives such a message again to a client
    /// that missed the change; its place stays `seq`.
    public var updatedSeq: Int64?

    // Local-only state.
    public var delivery: Delivery = .sent

    enum CodingKeys: String, CodingKey {
        case seq, id, role, kind, text, channel, ts, proactive, taskId, approvalId, questionId, pendingId, clientMsgId, attachments, label, replyTo, card
        case allyId, allyName, dir, entryId, author, proposal, pal, from, uuid, updatedSeq
    }

    public init(
        seq: Int64, id: String, role: ChatRole, kind: ChatKind = .text, text: String,
        channel: ChatChannel = .app, ts: Int64, proactive: Bool? = nil, taskId: String? = nil,
        approvalId: String? = nil, clientMsgId: String? = nil
    ) {
        self.seq = seq; self.id = id; self.role = role; self.kind = kind; self.text = text
        self.channel = channel; self.ts = ts; self.proactive = proactive; self.taskId = taskId
        self.approvalId = approvalId; self.clientMsgId = clientMsgId
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        seq = l.int64("seq", or: 0)
        id = l.string("id", or: UUID().uuidString)
        role = l.decode(ChatRole.self, "role", or: .unknown)
        kind = l.decode(ChatKind.self, "kind", or: .text)
        text = l.string("text", or: "")
        channel = l.decode(ChatChannel.self, "channel", or: .unknown)
        ts = l.millis("ts", or: 0)
        proactive = l.bool("proactive")
        taskId = l.string("taskId")
        approvalId = l.string("approvalId")
        questionId = l.string("questionId")
        pendingId = l.string("pendingId")
        clientMsgId = l.string("clientMsgId")
        attachments = l.decode([Attachment].self, "attachments")
        label = l.string("label")
        replyTo = l.decode(ReplyTo.self, "replyTo")
        card = l.decode(MessageCard.self, "card")
        allyId = l.string("allyId")
        allyName = l.string("allyName")
        dir = l.decode(AllyDirection.self, "dir")
        entryId = l.string("entryId")
        author = l.decode(AllyAuthor.self, "author")
        if kind == .palAdopt {
            adoption = l.expect("proposal", l.decode(PalAdoptProposal.self, "proposal"))
        } else {
            proposal = l.decode(HelperProposal.self, "proposal") ?? l.decode(HelperProposal.self, "helper")
        }
        pal = l.string("pal")
        from = l.string("from")
        uuid = l.string("uuid")
        updatedSeq = l.int64("updatedSeq")
    }

    /// As the host sends it: a `pal_adopt` card's proposal goes out as
    /// `proposal`, like a helper's (the demo host speaks the same wire).
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(seq, forKey: .seq)
        try c.encode(id, forKey: .id)
        try c.encode(role, forKey: .role)
        try c.encode(kind, forKey: .kind)
        try c.encode(text, forKey: .text)
        try c.encode(channel, forKey: .channel)
        try c.encode(ts, forKey: .ts)
        try c.encodeIfPresent(proactive, forKey: .proactive)
        try c.encodeIfPresent(taskId, forKey: .taskId)
        try c.encodeIfPresent(approvalId, forKey: .approvalId)
        try c.encodeIfPresent(questionId, forKey: .questionId)
        try c.encodeIfPresent(pendingId, forKey: .pendingId)
        try c.encodeIfPresent(clientMsgId, forKey: .clientMsgId)
        try c.encodeIfPresent(attachments, forKey: .attachments)
        try c.encodeIfPresent(label, forKey: .label)
        try c.encodeIfPresent(replyTo, forKey: .replyTo)
        try c.encodeIfPresent(card, forKey: .card)
        try c.encodeIfPresent(allyId, forKey: .allyId)
        try c.encodeIfPresent(allyName, forKey: .allyName)
        try c.encodeIfPresent(dir, forKey: .dir)
        try c.encodeIfPresent(entryId, forKey: .entryId)
        try c.encodeIfPresent(author, forKey: .author)
        if kind == .palAdopt {
            try c.encodeIfPresent(adoption, forKey: .proposal)
        } else {
            try c.encodeIfPresent(proposal, forKey: .proposal)
        }
        try c.encodeIfPresent(pal, forKey: .pal)
        try c.encodeIfPresent(from, forKey: .from)
        try c.encodeIfPresent(uuid, forKey: .uuid)
        try c.encodeIfPresent(updatedSeq, forKey: .updatedSeq)
    }

    public var date: Date { ts.msDate }
}

/// A quoted part of an earlier message (≤ 300 characters).
public struct ReplyTo: Codable, Sendable, Hashable {
    public var messageId: String
    public var excerpt: String

    public init(messageId: String, excerpt: String) {
        self.messageId = messageId
        self.excerpt = String(excerpt.trimmingCharacters(in: .whitespacesAndNewlines).prefix(300))
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        messageId = l.string("messageId", or: "")
        excerpt = l.string("excerpt", or: "")
    }
}

/// How a schedule goal's output is shown: a card with the goal's title.
public struct MessageCard: Codable, Sendable, Hashable {
    public var title: String
    public var goalId: String?

    public init(title: String, goalId: String? = nil) { self.title = title; self.goalId = goalId }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        title = l.string("title", or: "")
        goalId = l.string("goalId")
    }
}

/// Something sent with a message. `image` / `file`: bytes by id
/// (`media.get` / `media.read`); `artifact`: an id in the library.
public struct Attachment: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var kind: String
    public var mediaType: String
    public var name: String?
    public var size: Int64?
    /// SendUserFile's hint: "render" shows the content, "attach" just a card.
    public var display: String?
    /// A file sent from the computer: where it is there (for 「留着」 into 成果).
    public var path: String?

    public init(id: String, kind: String = "image", mediaType: String, name: String? = nil, size: Int64? = nil, display: String? = nil, path: String? = nil) {
        self.id = id; self.kind = kind; self.mediaType = mediaType
        self.name = name; self.size = size; self.display = display; self.path = path
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        id = l.string("id", or: "")
        kind = l.string("kind", or: "image")
        mediaType = l.string("mediaType", or: "image/jpeg")
        name = l.string("name")
        size = l.int64("size")
        display = l.string("display")
        path = l.string("path")
    }

    public var isImage: Bool { mediaType.hasPrefix("image/") }
    /// Shown inline as a picture (not just a file card).
    public var showsInline: Bool { isImage && display != "attach" }
}

// MARK: - Task

/// `Task` on the wire. Named `AllyTask` to avoid clashing with Swift's `Task`.
public struct AllyTask: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var title: String
    public var summary: String
    public var status: TaskStatus
    public var source: TaskSource
    public var createdAt: Int64
    public var updatedAt: Int64
    public var activityCount: Int

    enum CodingKeys: String, CodingKey { case id, title, summary, status, source, createdAt, updatedAt, activityCount }

    public init(id: String, title: String, summary: String, status: TaskStatus, source: TaskSource = .report,
                createdAt: Int64, updatedAt: Int64, activityCount: Int = 0) {
        self.id = id; self.title = title; self.summary = summary; self.status = status; self.source = source
        self.createdAt = createdAt; self.updatedAt = updatedAt; self.activityCount = activityCount
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        id = l.string("id", or: UUID().uuidString)
        title = l.string("title", or: "")
        summary = l.string("summary", or: "")
        status = l.decode(TaskStatus.self, "status", or: .unknown)
        source = l.decode(TaskSource.self, "source", or: .unknown)
        createdAt = l.millis("createdAt", or: 0)
        updatedAt = l.millis("updatedAt", or: createdAt)
        activityCount = l.int("activityCount", or: 0)
    }

    public var isActive: Bool { status == .running || status == .needsInput }
}

public struct TaskActivity: Codable, Sendable, Hashable {
    public var ts: Int64
    public var kind: ActivityKind
    public var tool: String?
    /// Plain words for the step ("跑命令"), worded by the host.
    public var label: String?
    public var text: String

    enum CodingKeys: String, CodingKey { case ts, kind, tool, label, text }

    public init(ts: Int64, kind: ActivityKind, tool: String? = nil, label: String? = nil, text: String) {
        self.ts = ts; self.kind = kind; self.tool = tool; self.label = label; self.text = text
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        ts = l.millis("ts", or: 0)
        kind = l.decode(ActivityKind.self, "kind", or: .unknown)
        tool = l.string("tool")
        label = l.string("label")
        text = l.string("text", or: "")
    }
}

// MARK: - Question

/// One choice in a question.
public struct QuestionOption: Codable, Sendable, Hashable {
    public var label: String
    public var description: String?

    public init(label: String, description: String? = nil) { self.label = label; self.description = description }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        label = l.string("label", or: "")
        description = l.string("description")
    }
}

/// One question: its text, a short header, the options, single or multi select.
public struct QuestionItem: Codable, Sendable, Hashable {
    public var question: String
    public var header: String?
    public var options: [QuestionOption]
    public var multiSelect: Bool

    public init(question: String, header: String? = nil, options: [QuestionOption], multiSelect: Bool = false) {
        self.question = question; self.header = header; self.options = options; self.multiSelect = multiSelect
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        question = l.string("question", or: "")
        header = l.string("header")
        options = l.array(QuestionOption.self, "options", or: [])
        multiSelect = l.bool("multiSelect", or: false)
    }
}

/// The assistant asking the owner to choose (Claude Code's AskUserQuestion).
/// Answers map each question's text to the chosen label(s) — several joined
/// by ", " — or to the owner's own words; a question left out was skipped.
public struct Question: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var items: [QuestionItem]
    public var taskId: String?
    public var status: QuestionStatus
    public var createdAt: Int64
    public var answers: [String: String]?
    /// Question texts the owner skipped (no entry in `answers`).
    public var skipped: [String]?
    public var answeredAt: Int64?
    public var answeredBy: String?
    /// Asked by one of the computer's sessions, not the assistant itself.
    public var source: CardSource?
    /// A short line from the host about its state (expired: 「在电脑上等你」).
    public var note: String?

    public init(id: String, items: [QuestionItem], taskId: String? = nil, status: QuestionStatus = .pending,
                createdAt: Int64, answers: [String: String]? = nil, skipped: [String]? = nil, answeredAt: Int64? = nil,
                answeredBy: String? = nil, source: CardSource? = nil, note: String? = nil) {
        self.id = id; self.items = items; self.taskId = taskId; self.status = status; self.createdAt = createdAt
        self.answers = answers; self.skipped = skipped; self.answeredAt = answeredAt; self.answeredBy = answeredBy
        self.source = source; self.note = note
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        id = l.string("id", or: UUID().uuidString)
        items = l.array(QuestionItem.self, "items", or: [])
        taskId = l.string("taskId")
        status = l.decode(QuestionStatus.self, "status", or: .unknown)
        createdAt = l.millis("createdAt", or: 0)
        answers = l.decode([String: String].self, "answers")
        skipped = l.decode([String].self, "skipped")
        answeredAt = l.millis("answeredAt")
        answeredBy = l.string("answeredBy")
        source = l.decode(CardSource.self, "source")
        note = l.string("note")
    }

    public var isPending: Bool { status == .pending }
}

// MARK: - Approval

public struct Approval: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var tool: String
    public var title: String
    public var detail: String
    public var taskId: String?
    /// The harness marked this prompt as needing care (it defaults to "no").
    /// Such prompts never offer "always allow".
    public var careful: Bool
    public var status: ApprovalStatus
    public var createdAt: Int64
    public var decidedAt: Int64?
    public var decidedBy: String?
    public var suggestedScope: String?
    /// Why the harness asked, in its own words, when it says.
    public var reason: String?
    /// Asked by one of the computer's sessions, not the assistant itself.
    public var source: CardSource?
    /// A short line from the host about its state (expired: 「在电脑上等你」).
    public var note: String?

    enum CodingKeys: String, CodingKey {
        case id, tool, title, detail, taskId, careful, status, createdAt, decidedAt, decidedBy, suggestedScope, reason
        case source, note
    }

    public init(id: String, tool: String, title: String, detail: String, taskId: String? = nil,
                careful: Bool, status: ApprovalStatus = .pending, createdAt: Int64,
                decidedAt: Int64? = nil, decidedBy: String? = nil, suggestedScope: String? = nil, reason: String? = nil,
                source: CardSource? = nil, note: String? = nil) {
        self.id = id; self.tool = tool; self.title = title; self.detail = detail; self.taskId = taskId
        self.careful = careful; self.status = status; self.createdAt = createdAt
        self.decidedAt = decidedAt; self.decidedBy = decidedBy; self.suggestedScope = suggestedScope
        self.reason = reason; self.source = source; self.note = note
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        id = l.string("id", or: UUID().uuidString)
        tool = l.string("tool", or: "")
        title = l.string("title", or: "")
        detail = l.string("detail", or: "")
        taskId = l.string("taskId")
        // Fail safe: if the host omits the flag, treat it as careful so the
        // "always allow" shortcut is never offered by mistake.
        careful = l.bool("careful", or: true)
        status = l.decode(ApprovalStatus.self, "status", or: .unknown)
        createdAt = l.millis("createdAt", or: 0)
        decidedAt = l.millis("decidedAt")
        decidedBy = l.string("decidedBy")
        suggestedScope = l.string("suggestedScope")
        reason = l.string("reason")
        source = l.decode(CardSource.self, "source")
        note = l.string("note")
    }

    public var isPending: Bool { status == .pending }
    /// "以后这类都允许" is only offered when the harness didn't mark the prompt
    /// as needing care and the host can describe it as a rule (a suggested
    /// scope); never for a session's prompt (sessions-prd §3: only passed on).
    public var canRemember: Bool {
        guard source == nil, !careful, let s = suggestedScope?.trimmingCharacters(in: .whitespaces) else { return false }
        return !s.isEmpty
    }

    /// The suggested scope in plain words: `cmd:git` → 「git」这类命令,
    /// `domain:x.com` → x.com 这个网站, `path:/a/b` → 「b」这个文件夹,
    /// `tool:Name` → 这个工具. Never shows the raw prefix.
    public var friendlyScope: String? { suggestedScope.flatMap(Self.friendlyScope) }

    public static func friendlyScope(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        guard let colon = trimmed.firstIndex(of: ":") else { return nil }
        let kind = trimmed[..<colon].lowercased()
        let value = String(trimmed[trimmed.index(after: colon)...]).trimmingCharacters(in: .whitespaces)
        switch kind {
        case "cmd":
            return value.isEmpty ? loc("这类命令") : loc("「\(value)」这类命令")
        case "domain":
            return value.isEmpty ? loc("这个网站") : loc("\(value) 这个网站")
        case "path":
            let name = (value as NSString).lastPathComponent
            return name.isEmpty || name == "/" ? loc("这个文件夹") : loc("「\(name)」这个文件夹")
        case "tool":
            return loc("这个工具")
        default:
            return nil
        }
    }
}

// MARK: - Watch

public struct Watch: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var title: String
    public var kind: WatchKind
    public var instruction: String
    public var intervalMinutes: Int?
    /// "HH:MM" in the host's local timezone.
    public var at: [String]?
    /// With `at`: only on this day of the month (1–31, -1 = the last day;
    /// 29–31 fall on a shorter month's last day). Nil = every day.
    public var dayOfMonth: Int?
    /// The schedule as cron ("0 9 * * 5"; several joined by "; "), in the
    /// host's timezone. A daily or monthly one also comes as `at` / `dayOfMonth`.
    public var cron: String?
    /// The timing in the host's words (「每周五 09:00」). Older hosts don't send it.
    public var when: String?
    public var enabled: Bool
    public var createdBy: WatchCreator
    public var lastCheckedAt: Int64?
    public var lastTriggeredAt: Int64?
    public var skipIfActiveMinutes: Int?
    /// What the owner sees: the watch is shown as a 目标 with a progress line.
    public var state: GoalState
    public var progress: String?
    public var progressAt: Int64?
    /// 0…1, only when the assistant can actually measure it.
    public var ratio: Double?
    public var outcome: String?
    public var history: [GoalProgress]

    enum CodingKeys: String, CodingKey {
        case id, title, kind, instruction, intervalMinutes, at, dayOfMonth, cron, when, enabled, createdBy, lastCheckedAt,
             lastTriggeredAt, skipIfActiveMinutes, state, progress, progressAt, ratio, outcome, history
    }

    public init(id: String, title: String, kind: WatchKind, instruction: String, intervalMinutes: Int? = nil,
                at: [String]? = nil, dayOfMonth: Int? = nil, cron: String? = nil, when: String? = nil,
                enabled: Bool = true, createdBy: WatchCreator = .user, lastCheckedAt: Int64? = nil, lastTriggeredAt: Int64? = nil, skipIfActiveMinutes: Int? = nil,
                state: GoalState? = nil, progress: String? = nil, progressAt: Int64? = nil, ratio: Double? = nil,
                outcome: String? = nil, history: [GoalProgress] = []) {
        self.id = id; self.title = title; self.kind = kind; self.instruction = instruction
        self.intervalMinutes = intervalMinutes; self.at = at; self.dayOfMonth = dayOfMonth
        self.cron = cron; self.when = when
        self.enabled = enabled; self.createdBy = createdBy
        self.lastCheckedAt = lastCheckedAt; self.lastTriggeredAt = lastTriggeredAt
        self.skipIfActiveMinutes = skipIfActiveMinutes
        self.state = state ?? (enabled ? .tracking : .paused)
        self.progress = progress; self.progressAt = progressAt; self.ratio = ratio
        self.outcome = outcome; self.history = history
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        id = l.string("id", or: UUID().uuidString)
        title = l.string("title", or: "")
        kind = l.decode(WatchKind.self, "kind", or: .unknown)
        instruction = l.string("instruction", or: "")
        intervalMinutes = l.int("intervalMinutes")
        at = l.array(String.self, "at")
        dayOfMonth = l.int("dayOfMonth")
        cron = l.string("cron")
        when = l.string("when")
        enabled = l.bool("enabled", or: true)
        createdBy = l.decode(WatchCreator.self, "createdBy", or: .unknown)
        lastCheckedAt = l.millis("lastCheckedAt")
        lastTriggeredAt = l.millis("lastTriggeredAt")
        skipIfActiveMinutes = l.int("skipIfActiveMinutes")
        // Older hosts don't send a state: derive it from `enabled`.
        state = l.decode(GoalState.self, "state") ?? (enabled ? .tracking : .paused)
        progress = l.string("progress")
        progressAt = l.millis("progressAt")
        ratio = l.double("ratio").map { min(1, max(0, $0)) }
        outcome = l.string("outcome")
        history = l.array(GoalProgress.self, "history") ?? []
    }

    /// Needs the owner to do something.
    public var needsOwner: Bool { state == .waiting }
}

/// `watch.add` params: a Watch without id / createdBy.
public struct WatchDraft: Codable, Sendable, Hashable {
    public var title: String
    public var kind: WatchKind
    public var instruction: String
    public var intervalMinutes: Int?
    public var at: [String]?
    public var dayOfMonth: Int?
    /// A schedule `at` / `dayOfMonth` can't say (weekly); nil with them.
    public var cron: String?
    public var enabled: Bool
    public var skipIfActiveMinutes: Int?

    public init(title: String, kind: WatchKind, instruction: String, intervalMinutes: Int? = nil,
                at: [String]? = nil, dayOfMonth: Int? = nil, cron: String? = nil, enabled: Bool = true,
                skipIfActiveMinutes: Int? = nil) {
        self.title = title; self.kind = kind; self.instruction = instruction
        self.intervalMinutes = intervalMinutes; self.at = at; self.dayOfMonth = dayOfMonth; self.cron = cron
        self.enabled = enabled
        self.skipIfActiveMinutes = skipIfActiveMinutes
    }

    public init(_ w: Watch) {
        // A cron the at times already say isn't repeated.
        self.init(title: w.title, kind: w.kind, instruction: w.instruction, intervalMinutes: w.intervalMinutes,
                  at: w.at, dayOfMonth: w.dayOfMonth, cron: (w.at ?? []).isEmpty ? w.cron : nil, enabled: w.enabled,
                  skipIfActiveMinutes: w.skipIfActiveMinutes)
    }

    /// Whether the timing differs from `other`'s (the kind included).
    public func scheduleDiffers(from other: WatchDraft) -> Bool {
        kind != other.kind || intervalMinutes != other.intervalMinutes || at != other.at
            || dayOfMonth != other.dayOfMonth || cron != other.cron
    }
}

/// A weekly schedule: some weekdays (0 = Sunday … 6) at some "HH:MM" times.
public struct WeeklySchedule: Sendable, Hashable {
    public var weekdays: Set<Int>
    public var times: [String]

    public init(weekdays: Set<Int>, times: [String]) {
        self.weekdays = weekdays; self.times = times
    }

    /// One cron expression per time: "30 8 * * 1,3,5; 0 20 * * 1,3,5".
    public var cron: String {
        let days = weekdays.sorted().map(String.init).joined(separator: ",")
        return times.sorted().compactMap { t -> String? in
            let p = t.split(separator: ":").compactMap { Int($0) }
            guard p.count == 2 else { return nil }
            return "\(p[1]) \(p[0]) * * \(days)"
        }.joined(separator: "; ")
    }

    /// The weekly schedule a cron is, when it is one: every expression a
    /// fixed minute and hours on every day of the month, every month, on the
    /// same weekdays (numbers, lists or ranges). Nil for anything else.
    public init?(cron: String) {
        var weekdays: Set<Int>?
        var times: Set<String> = []
        for expr in cron.split(separator: ";") {
            let f = expr.split(whereSeparator: \.isWhitespace).map(String.init)
            guard f.count == 5, f[2] == "*", f[3] == "*", f[4] != "*",
                  let minutes = Self.numbers(f[0], 0...59), let hours = Self.numbers(f[1], 0...23),
                  let days = Self.numbers(f[4], 0...7).map({ Set($0.map { $0 % 7 }) }) else { return nil }
            if let w = weekdays, w != days { return nil }
            weekdays = days
            for h in hours { for m in minutes { times.insert(String(format: "%02d:%02d", h, m)) } }
        }
        guard let weekdays, !weekdays.isEmpty, !times.isEmpty else { return nil }
        self.weekdays = weekdays
        self.times = times.sorted()
    }

    /// "1,3-5" → [1,3,4,5]; nil for *, steps, names or out of range.
    private static func numbers(_ s: String, _ range: ClosedRange<Int>) -> [Int]? {
        var out: [Int] = []
        for part in s.split(separator: ",", omittingEmptySubsequences: false) {
            let ends = part.split(separator: "-", omittingEmptySubsequences: false).map { Int($0) }
            guard (1...2).contains(ends.count), let lo = ends.first ?? nil, let hi = ends.last ?? nil,
                  range.contains(lo), range.contains(hi), lo <= hi else { return nil }
            out += Array(lo...hi)
        }
        return out.isEmpty ? nil : out
    }
}

/// Interval stepping for "every N minutes": 5-minute steps up to an hour,
/// 30-minute steps above. Stepping down from 60 goes to 55 (not 30).
public enum IntervalStep {
    public static let range = 5...1440

    public static func up(_ v: Int) -> Int {
        let next = v < 60 ? v + 5 : v + 30
        return min(range.upperBound, next)
    }

    public static func down(_ v: Int) -> Int {
        let next = v <= 60 ? v - 5 : v - 30
        return max(range.lowerBound, next)
    }
}

extension Watch {
    /// A schedule watch that runs every N minutes instead of at fixed times.
    public var isIntervalSchedule: Bool {
        kind == .schedule && (at ?? []).isEmpty && (intervalMinutes ?? 0) > 0
    }
}

// MARK: - Artifact

public struct ArtifactFile: Codable, Sendable, Hashable {
    public var path: String
    public var size: Int64

    enum CodingKeys: String, CodingKey { case path, size }

    public init(path: String, size: Int64) { self.path = path; self.size = size }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        path = l.string("path", or: "")
        size = l.int64("size", or: 0)
    }
}

public struct Artifact: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var title: String
    /// Free-form ("markdown", "html", "pdf", "image", …). Not an enum on purpose.
    public var type: String
    public var mainFile: String
    public var pinned: Bool
    /// The group the assistant kept it under ("理财", "旅行"); "" for none (older hosts too).
    public var folder: String
    /// Who published it: "palo", or the id of the session; "" for older ones.
    public var source: String
    public var updatedAt: Int64
    public var files: [ArtifactFile]
    /// Where it is on the computer (absolute), a file or a folder; "" from
    /// hosts that copied it into their own folder (read by `artifact.read`).
    public var path: String
    /// How it opens (`file`, a folder's `page`, `images`, `folder`); "" from older hosts.
    public var view: String
    /// Its file or folder is no longer on the computer.
    public var missing: Bool

    enum CodingKeys: String, CodingKey { case id, title, type, mainFile, pinned, folder, source, updatedAt, files, path, view, missing }

    public init(id: String, title: String, type: String, mainFile: String, pinned: Bool = false,
                folder: String = "", source: String = "", updatedAt: Int64, files: [ArtifactFile] = [],
                path: String = "", view: String = "", missing: Bool = false) {
        self.id = id; self.title = title; self.type = type; self.mainFile = mainFile; self.pinned = pinned
        self.folder = folder; self.source = source; self.updatedAt = updatedAt; self.files = files
        self.path = path; self.view = view; self.missing = missing
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        id = l.string("id", or: UUID().uuidString)
        title = l.string("title", or: "")
        type = l.string("type", or: "")
        mainFile = l.string("mainFile", or: "")
        pinned = l.bool("pinned", or: false)
        folder = l.string("folder", or: "").trimmingCharacters(in: .whitespaces)
        source = l.string("source", or: "")
        updatedAt = l.millis("updatedAt", or: 0)
        files = l.array(ArtifactFile.self, "files", or: [])
        path = l.string("path", or: "")
        view = l.string("view", or: "")
        missing = l.bool("missing") ?? false
    }

    /// The absolute path of the file it opens to (a file item's own, a
    /// folder's page), from hosts that say where it is; nil for a folder of
    /// pictures or files, and from older hosts.
    public var openFilePath: String? {
        guard !path.isEmpty else { return nil }
        switch view {
        case "file": return path
        case "page": return mainFile.isEmpty ? nil : (path as NSString).appendingPathComponent(mainFile)
        default: return nil
        }
    }

    /// Its pictures, relative to its folder, in name order (a folder shown as `images`).
    public var imageFiles: [String] {
        files.map(\.path).filter { ["png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "bmp", "tif", "tiff"].contains(($0 as NSString).pathExtension.lowercased()) }
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    /// File extension of the main file, lowercased ("md", "html", "pdf", …).
    public var mainExtension: String {
        (mainFile as NSString).pathExtension.lowercased()
    }

    public enum PreviewStyle: Sendable { case markdown, html, quickLook }

    public var previewStyle: PreviewStyle {
        let t = type.lowercased()
        let ext = mainExtension
        if t == "markdown" || t == "md" || ext == "md" || ext == "markdown" { return .markdown }
        if t == "html" || ext == "html" || ext == "htm" { return .html }
        return .quickLook
    }
}

// MARK: - Settings

public struct QuietHours: Codable, Sendable, Hashable {
    public var start: String
    public var end: String

    enum CodingKeys: String, CodingKey { case start, end }

    public init(start: String, end: String) { self.start = start; self.end = end }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        start = l.string("start", or: "22:00")
        end = l.string("end", or: "08:00")
    }
}

public struct HostSettings: Codable, Sendable, Hashable {
    public var timezone: String
    public var quietHours: QuietHours?
    public var probeIntervalMinutes: Int
    public var approvalTimeoutMinutes: Int
    public var wechatProactive: WechatProactive
    /// The assistant's name, chosen by the owner after the first pairing.
    /// Empty = not chosen yet (the app asks once).
    public var assistantName: String
    /// The assistant's color, which is also the app's theme color (an
    /// AppTheme preset key, e.g. "magenta"). Empty = not chosen yet.
    public var color: String
    /// The language the host writes in: "zh", "en", or "" (follows what the
    /// device said in hello). Hosts that predate it don't send it.
    public var language: String

    enum CodingKeys: String, CodingKey {
        case timezone, quietHours, probeIntervalMinutes, approvalTimeoutMinutes, wechatProactive, assistantName, color, language
    }

    public init(timezone: String = TimeZone.current.identifier, quietHours: QuietHours? = nil,
                probeIntervalMinutes: Int = 15, approvalTimeoutMinutes: Int = 30,
                wechatProactive: WechatProactive = .hint, assistantName: String = "", color: String = "",
                language: String = "") {
        self.timezone = timezone; self.quietHours = quietHours
        self.probeIntervalMinutes = probeIntervalMinutes; self.approvalTimeoutMinutes = approvalTimeoutMinutes
        self.wechatProactive = wechatProactive
        self.assistantName = assistantName; self.color = color; self.language = language
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        let d = HostSettings()
        timezone = l.string("timezone", or: d.timezone)
        quietHours = l.decode(QuietHours.self, "quietHours")
        probeIntervalMinutes = l.int("probeIntervalMinutes", or: d.probeIntervalMinutes)
        approvalTimeoutMinutes = l.int("approvalTimeoutMinutes", or: d.approvalTimeoutMinutes)
        wechatProactive = l.decode(WechatProactive.self, "wechatProactive", or: d.wechatProactive)
        assistantName = l.string("assistantName", or: "")
        color = l.string("color", or: "")
        language = l.string("language", or: "")
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(timezone, forKey: .timezone)
        // quietHours: null means "off" — encode it explicitly.
        if let q = quietHours { try c.encode(q, forKey: .quietHours) } else { try c.encodeNil(forKey: .quietHours) }
        try c.encode(probeIntervalMinutes, forKey: .probeIntervalMinutes)
        try c.encode(approvalTimeoutMinutes, forKey: .approvalTimeoutMinutes)
        // Never send a value we didn't understand back to the host.
        if wechatProactive != .unknown { try c.encode(wechatProactive, forKey: .wechatProactive) }
        try c.encode(assistantName, forKey: .assistantName)
        try c.encode(color, forKey: .color)
        // Only once the host has said one: older hosts would not know the key.
        if !language.isEmpty { try c.encode(language, forKey: .language) }
    }
}

// MARK: - Status

/// The owner's words an agent hasn't read yet, put in while a step of its turn runs.
public struct WaitingWords: Codable, Sendable, Hashable {
    public var count: Int
    /// 立刻处理 would have them read: what holds its turn can go on in the background.
    public var canHandleNow: Bool

    public init(count: Int, canHandleNow: Bool) { self.count = count; self.canHandleNow = canHandleNow }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        count = l.int("count", or: 0)
        canHandleNow = l.bool("canHandleNow", or: false)
    }

    enum CodingKeys: String, CodingKey { case count, canHandleNow }
}

public struct HostStatus: Codable, Sendable, Hashable {
    public var online: Bool
    public var busy: Bool
    /// What it is doing right now in plain words ("正在写文件"), only while busy.
    public var activity: String?
    /// Busy: the owner's words it hasn't read yet.
    public var waiting: WaitingWords?
    public var model: String
    public var sessionId: String?
    public var wechat: WechatState
    public var version: String

    enum CodingKeys: String, CodingKey { case online, busy, activity, waiting, model, effort, sessionId, wechat, version, metAt, auth, contextTokens, contextWindow, contextPct }

    public var effort: String?
    /// When the owner first talked to it (ms), for 「认识你 N 天」.
    public var metAt: Int64?
    /// Claude Code's login, only while it's out or being signed in again.
    public var auth: AuthStatus?
    /// Palo's own context after its last turn: tokens, the model's window and the percent used.
    public var contextTokens: Int?
    public var contextWindow: Int?
    public var contextPct: Int?

    public init(online: Bool = true, busy: Bool = false, model: String = "",
                sessionId: String? = nil, wechat: WechatState = .off, version: String = "") {
        self.online = online; self.busy = busy; self.model = model
        self.sessionId = sessionId; self.wechat = wechat; self.version = version
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        online = l.bool("online", or: true)
        busy = l.bool("busy", or: false)
        activity = l.string("activity")
        waiting = l.decode(WaitingWords.self, "waiting")
        model = l.string("model", or: "")
        effort = l.string("effort")
        sessionId = l.string("sessionId")
        wechat = l.decode(WechatState.self, "wechat", or: .off)
        version = l.string("version", or: "")
        metAt = l.millis("metAt")
        auth = l.decode(AuthStatus.self, "auth")
        contextTokens = l.int("contextTokens")
        contextWindow = l.int("contextWindow")
        contextPct = l.int("contextPct")
    }
}

// MARK: - Claude Code's login

public enum AuthState: String, TolerantStringEnum {
    case expired, ok, unknown
    public static let fallback = AuthState.unknown
}

/// Claude Code's login on the computer, while it's out (everything waits)
/// or being signed in again from here (`login`).
public struct AuthStatus: Codable, Sendable, Hashable {
    public var state: AuthState
    /// When it was found expired (ms).
    public var since: Int64?
    public var login: LoginStatus?
    /// What stopped for it (nil from an older host).
    public var stopped: StoppedWork?
    /// The owner signed out (`state` is expired then too).
    public var signedOut: Bool

    public var isExpired: Bool { state == .expired }

    public init(state: AuthState, since: Int64? = nil, login: LoginStatus? = nil, stopped: StoppedWork? = nil, signedOut: Bool = false) {
        self.state = state; self.since = since; self.login = login; self.stopped = stopped; self.signedOut = signedOut
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        state = l.decode(AuthState.self, "state", or: .unknown)
        since = l.millis("since")
        login = l.decode(LoginStatus.self, "login")
        stopped = l.decode(StoppedWork.self, "stopped")
        signedOut = l.bool("signedOut") ?? false
    }
}

public enum LoginState: String, TolerantStringEnum {
    /// starting → waiting (the link is out) → checking (a code went in) → gone; invalid: the code wasn't taken.
    case starting, waiting, invalid, checking, failed, unknown
    public static let fallback = LoginState.unknown
}

/// A sign-in from the phone: Claude Code's own login on the computer, its
/// authorization page opened here and the code it shows typed back.
public struct LoginStatus: Codable, Sendable, Hashable {
    public var state: LoginState
    public var startedAt: Int64
    /// The authorization page.
    public var url: String?
    public var error: String?

    public init(state: LoginState, startedAt: Int64, url: String? = nil, error: String? = nil) {
        self.state = state; self.startedAt = startedAt; self.url = url; self.error = error
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        state = l.decode(LoginState.self, "state", or: .unknown)
        startedAt = l.millis("startedAt", or: 0)
        url = l.string("url")
        error = l.string("error")
    }
}

// MARK: - Memory

public struct MemoryFile: Codable, Sendable, Hashable, Identifiable {
    public var path: String
    public var scope: MemoryScope
    public var size: Int64
    public var updatedAt: Int64
    /// Listed for the owner to start (an agent's CLAUDE.md), not there yet.
    public var missing: Bool
    public var id: String { path }

    enum CodingKeys: String, CodingKey { case path, scope, size, updatedAt, missing }

    public init(path: String, scope: MemoryScope, size: Int64, updatedAt: Int64, missing: Bool = false) {
        self.path = path; self.scope = scope; self.size = size; self.updatedAt = updatedAt; self.missing = missing
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        path = l.string("path", or: "")
        scope = l.decode(MemoryScope.self, "scope", or: .unknown)
        size = l.int64("size", or: 0)
        updatedAt = l.millis("updatedAt", or: 0)
        missing = l.bool("missing") ?? false // only on a file not there yet (and older hosts never send it)
    }
}

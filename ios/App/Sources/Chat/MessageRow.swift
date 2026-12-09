import PaloAllyFilePreview
import PaloAllyKit
import SwiftUI

struct MessageRow: View {
    @Environment(AppStore.self) private var store
    let message: ChatMessage

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("MessageRow")
        #endif
        if message.kind == .ally {
            // An Ally's words, or a message to one (its draft card).
            AllyMessageRow(message: message)
        } else {
            switch message.role {
            case .user:
                UserBubble(message: message)
            case .system:
                NoticeRow(text: message.text)
            case .assistant where message.kind == .clipboard:
                ClipboardCard(message: message)
            default:
                // Anything the assistant says (including pushes it sends) gets full markdown.
                AssistantMessage(message: message)
            }
        }
    }
}

private struct UserBubble: View {
    @Environment(AppStore.self) private var store
    /// Drawn as the flying copy of itself (hold-to-talk): looks the same,
    /// takes no touches, so it skips the menu and selection.
    @Environment(\.isVoiceCopy) private var isCopy
    let message: ChatMessage

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("UserBubble")
        #endif
        HStack(alignment: .bottom, spacing: 6) {
            Spacer(minLength: 48)
            if message.delivery == .failed {
                Button {
                    store.retry(message)
                } label: {
                    Image(systemName: "exclamationmark.arrow.circlepath")
                        .foregroundStyle(.red)
                }
                .accessibilityLabel("没发出去，点一下重发")
            } else if message.delivery == .held {
                // Waits for a terminal to quit its session (the line over the composer says so).
                Image(systemName: "clock")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .accessibilityLabel(String(localized: "终端那边退出后发出"))
            } else if message.delivery == .sending || (message.delivery == .queued && !store.connectionTrouble) {
                // Queued during a short drop looks like sending: the reconnect
                // (usually a moment away) sends it.
                Image(systemName: "clock")
                    .font(.caption2)
                    .foregroundStyle(.tertiary)
            } else if message.delivery == .queued {
                Image(systemName: "icloud.slash")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .accessibilityLabel("还没发出去，连上后会自动发")
                    .help("连上后会自动发")
            }
            VStack(alignment: .trailing, spacing: 4) {
                // In a Pal's conversation: the assistant's words to it (pals-prd §4).
                // The host's own words (a stalled turn nudged on) came as from
                // "PaloAlly", the app's old name: they read as the assistant's.
                if let from = message.from?.trimmingCharacters(in: .whitespaces), !from.isEmpty, store.scope != .palo {
                    Label(Copy.assistantSays(from == "palo" || from == "PaloAlly" ? store.assistantName : from), systemImage: "sparkles")
                        .labelStyle(QuietLabelStyle())
                }
                if let reply = message.replyTo {
                    QuoteLine(reply: reply, messageId: message.id)
                }
                if let atts = message.attachments, !atts.isEmpty {
                    AttachmentStrip(attachments: atts, source: message.pal)
                }
                if !message.text.isEmpty {
                // A quiet "this is mine" marker, not an accent: the owner's
                // words matter no more than the assistant's.
                // Another agent's words to this session (Palo, another session)
                // read as traffic between agents, not as the owner's own: a
                // size smaller and grey (11-04: she couldn't tell them apart).
                BubbleText(message: message)
                    .font(fromAgent ? .callout : nil)
                    .foregroundStyle(fromAgent ? .secondary : .primary)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 9)
                    .background { bubble }
                    .modifier(BubbleInteractions(text: message.text, enabled: !isCopy, rewind: rewind))
                    // Spoken: where its words land.
                    .modifier(VoiceEchoSlot(cid: message.clientMsgId, bubble: true))
                }
                if message.channel == .wechat || message.channel == .cli {
                    Label(message.channel == .wechat ? String(localized: "来自微信") : String(localized: "来自主机"), systemImage: message.channel == .wechat ? "message" : "laptopcomputer")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
        }
        .opacity(message.delivery == .sending || message.delivery == .queued || message.delivery == .held ? 0.75 : 1)
        // Spoken: unseen while its words fly into it.
        .modifier(VoiceEchoSlot(cid: message.clientMsgId))
    }

    /// 回到这里重来 (docs/rewind-prd.md): the confirmation comes up in place
    /// of the composer, the messages that would go dimmed.
    private var rewind: (() -> Void)? {
        guard store.canRewind(to: message) else { return nil }
        return { [store, message] in withAnimation(.snappy) { store.rewindTarget = message } }
    }

    /// Said to this session by another agent, not typed by the owner.
    private var fromAgent: Bool { store.scope != .palo && !(message.from ?? "").isEmpty }

    /// The owner's words: a light fill. The assistant's words to a Pal: an
    /// outline (said for the owner, not by them).
    @ViewBuilder private var bubble: some View {
        let shape = RoundedRectangle(cornerRadius: 20, style: .continuous)
        if fromAgent {
            shape.strokeBorder(Color.primary.opacity(0.18), lineWidth: 1)
        } else {
            shape.fill(Color(.secondarySystemFill))
        }
    }
}

/// A bubble's words. Long ones another agent sent a Pal (`MessageFold`)
/// fold to their first lines, faded, with 展开全部; unfolded, 收起. Whether
/// it folds is decided as it's laid out, in one pass: no row lays out whole
/// and then folds.
private struct BubbleText: View {
    @Environment(AppStore.self) private var store
    @Environment(\.chatRowResizing) private var resizing
    let message: ChatMessage

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("BubbleText")
        #endif
        let text = Text(MarkdownBlock.attributed(message.text))
        if !store.folds(message) {
            text
        } else if store.unfolded.contains(message.id) {
            VStack(alignment: .leading, spacing: 6) {
                text
                toggle(String(localized: "收起"), folding: true)
            }
        } else {
            // As tall as the text at `wholeLines`: whole when it's no
            // taller, else folded.
            LinesCap {
                text
                    .lineLimit(MessageFold.wholeLines(message.text))
                    .hidden()
                    .accessibilityHidden(true)
                ViewThatFits(in: .vertical) {
                    text
                    VStack(alignment: .leading, spacing: 6) {
                        text
                            .lineLimit(MessageFold.foldedLines)
                            .mask {
                                LinearGradient(stops: [.init(color: .black, location: 0.5), .init(color: .black.opacity(0.08), location: 1)],
                                               startPoint: .top, endPoint: .bottom)
                            }
                        toggle(String(localized: "展开全部"), folding: false)
                    }
                    // Its own height, even where nothing fits.
                    .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    /// Quiet, not the theme color.
    private func toggle(_ title: String, folding: Bool) -> some View {
        Button(title) {
            let animates = resizing?.resizing(message.id, folding: folding) ?? true
            if animates {
                withAnimation(.snappy) { store.setUnfolded(message.id, !folding) }
            } else {
                store.setUnfolded(message.id, !folding)
            }
        }
        .font(.footnote)
        .buttonStyle(.borderless)
        .tint(.secondary)
    }
}

/// Lays out its second view in the height its first takes (unseen): there
/// `ViewThatFits` picks the whole text if it fits, else the folded one.
private struct LinesCap: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard subviews.count == 2 else { return .zero }
        return subviews[1].sizeThatFits(capped(proposal.width, subviews))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard subviews.count == 2 else { return }
        let width = proposal.width ?? bounds.width
        subviews[0].place(at: bounds.origin, proposal: ProposedViewSize(width: width, height: nil))
        subviews[1].place(at: bounds.origin, proposal: capped(width, subviews))
    }

    private func capped(_ width: CGFloat?, _ subviews: Subviews) -> ProposedViewSize {
        let cap = subviews[0].sizeThatFits(ProposedViewSize(width: width, height: nil)).height
        return ProposedViewSize(width: width, height: cap + 0.5)
    }
}

/// The bubble's menu (long press; right click on a Mac) and text selection
/// (not on the flying copy): 复制, and 回到这里重来 on the owner's own words.
private struct BubbleInteractions: ViewModifier {
    let text: String
    let enabled: Bool
    var rewind: (() -> Void)?

    func body(content: Content) -> some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("BubbleInteractions")
        #endif
        if enabled {
            content
                .contextMenu {
                    Button("复制", systemImage: "doc.on.doc") { Clipboard.copy(text) }
                    if let rewind {
                        Button("回到这里重来", systemImage: "arrow.uturn.backward", action: rewind)
                    }
                }
                .textSelection(.enabled)
        } else {
            content
        }
    }
}

private struct AssistantMessage: View {
    @Environment(WindowModel.self) private var model
    @Environment(AppStore.self) private var store
    let message: ChatMessage

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("AssistantMessage")
        #endif
        // No avatar: it cost width on every reply and said nothing new.
        HStack(alignment: .top, spacing: 0) {
            VStack(alignment: .leading, spacing: 8) {
                if let card = message.card {
                    // A schedule goal's output (晨报 and the like).
                    GoalCard(message: message, card: card)
                } else {
                if message.proactive == true && !questionCardOnly {
                    Label(proactiveLabel, systemImage: "bell.badge")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                if let atts = message.attachments, !atts.isEmpty {
                    AttachmentStrip(attachments: atts, source: message.pal)
                }
                if !message.text.isEmpty && !questionCardOnly && !adoptCardOnly && message.kind != .pending {
                    // One system text view per answer: free selection across
                    // paragraphs, like Notes / Safari. Its menu (long press,
                    // right click on a Mac) has 「引用回复」 for a selection and,
                    // once it's finished, 拷贝 / 回复 for the whole answer: no
                    // buttons under every reply. The same view while it's
                    // written and once it's finished (it finishes in place).
                    ReplyText(message: message)
                        .environment(\.wholeReply, wholeReply)
                }
                }
                if message.kind == .task, let taskId = message.taskId {
                    TaskChip(taskId: taskId)
                }
                // A session's card settled at the computer leaves (sessions-prd §5).
                if message.kind == .approval, let id = message.approvalId, let approval = store.approval(id: id),
                   !store.settledAtComputer(approval) {
                    ApprovalCard(approval: approval)
                }
                if message.kind == .question, let id = message.questionId, let question = store.question(id: id),
                   !store.settledAtComputer(question) {
                    QuestionCard(question: question)
                }
                // 等你的事 surfaced here (聊这件): its card follows the item.
                if message.kind == .pending, let id = message.pendingId {
                    PendingChatCard(id: id)
                }
                if message.kind == .helper, let proposal = store.helperProposal(in: message) {
                    HelperProposalCard(proposal: proposal, text: message.text)
                }
                if let proposal = store.adoptProposal(in: message) {
                    PalAdoptCard(proposal: proposal)
                }
            }
            Spacer(minLength: Self.trailingRoom)
        }
    }

    static let trailingRoom = AssistantMessageLayout.trailingRoom

    /// 拷贝 / 回复 for the whole answer, in its text's menu.
    private var wholeReply: WholeReplyActions? {
        guard !message.text.isEmpty, message.kind == .text else { return nil }
        let text = message.text
        let id = message.id
        return WholeReplyActions(copy: { Clipboard.copy(text) }, reply: { [store] in store.quote(message) },
                                 readAloud: { ReadAloud.shared.toggle(id: id, markdown: text) },
                                 isReading: { ReadAloud.shared.isReading(id) })
    }

    /// A question card says it all: no label, no repeated text above it.
    private var questionCardOnly: Bool {
        message.kind == .question
            && message.questionId.flatMap { store.question(id: $0) }.map { !store.settledAtComputer($0) } == true
    }

    /// A proposal card says it all (its question, 接管「标题」, the folder):
    /// the host's line above it would only repeat it.
    private var adoptCardOnly: Bool {
        (message.kind == .palAdopt && message.adoption != nil) || (message.kind == .helper && message.proposal != nil)
    }

    private var proactiveLabel: String {
        switch message.channel {
        case .schedule: String(localized: "到点提醒")
        case .probe: String(localized: "我留意到")
        default: String(localized: "主动找你")
        }
    }
}

private struct TaskChip: View {
    @Environment(AppStore.self) private var store
    @Environment(WindowModel.self) private var model
    let taskId: String

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("TaskChip")
        #endif
        if let task = store.task(id: taskId) {
            // Opens just this task over the conversation; closing returns here.
            Button {
                model.openTask(taskId)
            } label: {
                let (symbol, color) = Copy.taskSymbol(task.status)
                HStack(spacing: 6) {
                    Image(systemName: symbol).foregroundStyle(color)
                    Text(task.title).lineLimit(1)
                    Text("· \(Copy.taskStatus(task.status))").foregroundStyle(.secondary)
                    Image(systemName: "chevron.right").font(.caption2).foregroundStyle(.tertiary)
                }
                .font(.footnote)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(Color(.tertiarySystemFill), in: .capsule)
                .contentShape(.capsule)
            }
            .buttonStyle(.plain)
        }
    }
}

private struct NoticeRow: View {
    let text: String

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("NoticeRow")
        #endif
        Text(MarkdownBlock.attributed(text))
            .font(.footnote)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(.fill.quaternary, in: .capsule)
            .frame(maxWidth: .infinity)
    }
}

/// What came with a message: pictures inline, other files and library items
/// as cards. Markdown renders in its own sheet (Bento Term's renderer, with
/// the source a tap away); everything else previews in the system's QuickLook
/// (zoom, pan, share, several attachments page side by side). A library item
/// offers 「在产出物库中查看」. Web-page artifacts open in the library's web view.
private struct AttachmentStrip: View {
    @Environment(AppStore.self) private var store
    @Environment(WindowModel.self) private var model
    let attachments: [Attachment]
    /// Whose conversation it's in (an agent's id; nil: the assistant's), for 「留着」.
    var source: String? = nil
    @State private var loading: String?
    /// The stream-then-share sheet, for a big file or the card's 分享/导出.
    @State private var shareTarget: FileShareTarget?

    private var pictures: [Attachment] { attachments.filter(\.showsInline) }
    private var cards: [Attachment] { attachments.filter { !$0.showsInline } }

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("AttachmentStrip")
        #endif
        VStack(alignment: .leading, spacing: 6) {
            if !pictures.isEmpty {
                HStack(spacing: 6) {
                    ForEach(pictures) { a in picture(a) }
                }
            }
            ForEach(cards) { a in
                FileCard(attachment: a, loading: loading == a.id, open: { open(a) }, share: { share(a) },
                         keep: keepable(a) ? { keep(a) } : nil, kept: kept(a))
            }
        }
        .fileShareSheet(item: $shareTarget)
    }

    private func key(_ a: Attachment) -> String { a.kind == "artifact" ? "artifact:\(a.id)" : a.id }

    /// A file sent from the computer, not in 成果 yet.
    private func keepable(_ a: Attachment) -> Bool { a.kind != "artifact" && a.path != nil && !kept(a) }
    private func kept(_ a: Attachment) -> Bool { a.path.map { store.artifact(atPath: $0) != nil } ?? false }

    /// 「留着」: into 成果, by where it is on the computer.
    private func keep(_ a: Attachment) {
        guard let path = a.path else { return }
        Task { try? await store.keepFile(path: path, source: source) }
    }

    @ViewBuilder private func picture(_ a: Attachment) -> some View {
        let side: CGFloat = pictures.count == 1 ? 180 : 96
        Group {
            if let data = store.images[key(a)], let ui = UIImage(data: data) {
                Button { open(a) } label: {
                    Image(uiImage: ui).resizable().scaledToFill()
                }
                .buttonStyle(.plain)
                .overlay {
                    if loading == a.id {
                        ProgressView().controlSize(.small)
                            .padding(8)
                            .background(Color(.systemBackground).opacity(0.85), in: .circle)
                    }
                }
            } else {
                Rectangle().fill(.quaternary)
                    .overlay { ProgressView().controlSize(.small) }
                    .task {
                        if a.kind == "artifact" { await store.loadArtifactImage(a.id) } else { await store.loadImage(a.id) }
                    }
            }
        }
        .frame(width: side, height: side)
        .clipShape(.rect(cornerRadius: 16, style: .continuous))
        .contextMenu {
            if keepable(a) {
                Button { keep(a) } label: { Label("留着", systemImage: "tray.and.arrow.down") }
            }
        }
        .accessibilityLabel(a.name ?? String(localized: "图片"))
        .accessibilityAddTraits(.isButton)
    }

    private func isWebPage(_ a: Attachment) -> Bool { a.kind == "artifact" && a.mediaType.contains("html") }

    /// The file name a library item opens under: its main file's.
    private func fileName(_ a: Attachment) -> String {
        if a.kind == "artifact", let main = store.artifact(id: a.id)?.mainFile, !main.isEmpty {
            return (main as NSString).lastPathComponent
        }
        return a.name ?? "file"
    }

    private func isMarkdown(_ a: Attachment) -> Bool {
        guard !a.isImage else { return false }
        if a.kind == "artifact", store.artifact(id: a.id)?.previewStyle == .markdown { return true }
        return FilePreviewRoute.forFile(name: fileName(a), mediaType: a.mediaType) == .markdown
    }

    /// QuickLook's 「在产出物库中查看」: the library, scrolled into that item.
    private func openInLibrary(_ id: String) {
        model.showInLibrary(id)
    }

    /// The attachment's bytes on the computer, as its size when known (a
    /// library item's main file, a sent file's own).
    private func attachmentSize(_ a: Attachment) -> Int64? {
        if a.kind == "artifact" {
            let artifact = store.artifact(id: a.id)
            let main = artifact?.mainFile ?? ""
            return artifact?.files.first { $0.path == main }?.size ?? a.size
        }
        return a.size
    }

    /// Over 5 MB: opened on its own page, downloading with progress first.
    private func isBig(_ a: Attachment) -> Bool {
        (attachmentSize(a) ?? 0) > FileChunk.maxFile
    }

    /// Where the attachment's file is on the computer.
    private func remoteSource(_ a: Attachment) -> RemoteFileSource {
        a.kind == "artifact" ? .artifact(id: a.id, path: store.artifact(id: a.id)?.mainFile ?? "") : .media(id: a.id)
    }

    /// 分享 / 导出: downloaded to the device (or found there), then the
    /// system share sheet.
    private func share(_ a: Attachment) {
        if a.kind == "file", let local = store.localFileData(a.id) {
            // Picked on this device: shared from a local copy.
            Task {
                if let url = try? await QuickLookPresenter.file(key: a.id, name: fileName(a), data: { local }) {
                    shareTarget = FileShareTarget(name: fileName(a), size: Int64(local.count), source: .url(url))
                }
            }
            return
        }
        shareTarget = FileShareTarget(name: fileName(a), size: attachmentSize(a), source: .remote(remoteSource(a)))
    }

    private func open(_ a: Attachment) {
        // Web pages render in the artifact view (in the right pane, or on
        // their own over the chat on phones). The Mac and large iPad windows:
        // every artifact opens beside the conversation, in this window's
        // right pane's 成果 (which shows Markdown, PDFs and images itself),
        // never in a sheet over it. Phones keep the sheet.
        // An item kept by its path: opened as 成果 opens it (where it is on the computer).
        if a.kind == "artifact", let item = store.artifact(id: a.id), !item.path.isEmpty {
            if model.libraryBeside { return model.openArtifact(a.id) }
            return PaneModal.artifact(a.id, model: model, store: store)
        }
        let inPane = isWebPage(a) || a.kind == "artifact" && model.libraryBeside
        debugLog("[open] \(a.kind) card (\(a.mediaType)) tapped in \(model.traceName) on \((model.selection ?? .palo).storageKey): layout \(model.layout), beside \(model.libraryBeside), short \(model.shortWindow) → \(inPane ? "right pane" : isMarkdown(a) ? "Markdown sheet" : "QuickLook")")
        if inPane { return model.openArtifact(a.id) }
        // A big file: its own page, downloading with progress, then shown
        // from the device's disk (never read whole into memory).
        if isBig(a), store.localFileData(a.id) == nil {
            RemoteFilePresenter.present(source: remoteSource(a), name: fileName(a), size: attachmentSize(a),
                                        title: a.name, store: store, in: model.scene)
            return
        }
        guard loading == nil else { return }
        loading = a.id
        Task {
            defer { loading = nil }
            if isMarkdown(a) {
                guard let url = try? await localFile(for: a) else { return }
                let artifact = a.kind == "artifact" ? store.artifact(id: a.id) : nil
                MarkdownFilePresenter.present(
                    url: url, title: a.name ?? url.lastPathComponent, artifactID: artifact == nil ? nil : a.id,
                    imageSource: artifact.map { store.markdownImages(artifactID: $0.id, documentPath: $0.mainFile) },
                    in: model.scene, openInLibrary: openInLibrary)
                return
            }
            // Everything else previewable in this message, so QuickLook can
            // page. Markdown stays out: QuickLook would show it as raw text.
            let previewable = attachments.filter { !isWebPage($0) && !isMarkdown($0) && ($0.id == a.id || !isBig($0)) }
            var items: [QuickLookPresenter.Item] = []
            var start = 0
            for item in previewable {
                // The tapped one must load; the others are best effort.
                guard let url = try? await localFile(for: item) else {
                    if item.id == a.id { return }
                    continue
                }
                if item.id == a.id { start = items.count }
                items.append(.init(url: url, title: item.name, artifactID: item.kind == "artifact" ? item.id : nil))
            }
            QuickLookPresenter.present(items, startAt: start, in: model.scene, openInLibrary: openInLibrary)
        }
    }

    /// The attachment as a local file QuickLook can open: downloaded to the
    /// device's disk (the cache, so a second open needs nothing), a picture
    /// already here written out as it is.
    private func localFile(for a: Attachment) async throws -> URL {
        switch a.kind {
        case "artifact":
            if a.isImage, !isBig(a), let d = store.images[key(a)] {
                let artifact = store.artifact(id: a.id)
                return try await QuickLookPresenter.file(key: "artifact-\(a.id)", revision: artifact?.updatedAt ?? 0, name: fileName(a)) { d }
            }
            return try await store.downloadFile(remoteSource(a), name: fileName(a))
        case "file":
            if let local = store.localFileData(a.id) {
                return try await QuickLookPresenter.file(key: a.id, name: a.name ?? "file") { local }
            }
            return try await store.downloadFile(.media(id: a.id), name: fileName(a), size: a.size)
        default: // image
            let ext = a.mediaType.split(separator: "/").last.map(String.init) ?? "jpg"
            return try await QuickLookPresenter.file(key: a.id, name: a.name ?? String(localized: "图片.\(ext == "jpeg" ? "jpg" : ext)")) {
                if let d = store.images[a.id] { return d }
                await store.loadImage(a.id)
                guard let d = store.images[a.id] else { throw CocoaError(.fileReadUnknown) }
                return d
            }
        }
    }
}

/// A file or library item in the conversation: icon, name, size. Tap it to
/// open (or, when it's too big, to share); 分享 / 导出 streams it out.
private struct FileCard: View {
    let attachment: Attachment
    let loading: Bool
    let open: () -> Void
    let share: () -> Void
    /// 「留着」 (nil: it can't be kept, or already is).
    var keep: (() -> Void)? = nil
    /// Kept in 成果 since it was sent.
    var kept = false

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("FileCard")
        #endif
        HStack(spacing: 8) {
            Button(action: open) {
                HStack(spacing: 12) {
                    Image(systemName: symbol)
                        .font(.title3)
                        .foregroundStyle(.secondary)
                        .frame(width: 40, height: 40)
                        .background(Color(.tertiarySystemFill), in: .rect(cornerRadius: 10, style: .continuous))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(attachment.name ?? String(localized: "文件")).font(.callout.weight(.medium)).lineLimit(1)
                        Text(detail).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 0)
                    if loading { ProgressView().controlSize(.small) }
                    else { Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary) }
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            if let keep, !loading {
                Button(action: keep) {
                    Text("留着").font(.footnote.weight(.medium))
                }
                .buttonStyle(.bordered)
                .buttonBorderShape(.capsule)
                .controlSize(.small)
                .tint(.primary)
                .accessibilityIdentifier("file-keep")
            }
            if !loading {
                Button(action: share) {
                    Image(systemName: "square.and.arrow.up").font(.footnote).foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text("分享 / 导出"))
            }
        }
        .padding(10)
        .frame(maxWidth: 320, alignment: .leading)
        // In-content: a quiet card, not glass (glass is for chrome above content).
        .background(.background.secondary, in: .rect(cornerRadius: 16, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 1)
        }
        .contentShape(.rect)
    }

    private var symbol: String {
        let t = attachment.mediaType
        if t.hasPrefix("image/") { return "photo" }
        if t == "inode/directory" { return "folder" }
        if t == "application/pdf" { return "doc.richtext" }
        if t.contains("html") { return "globe" }
        if t.contains("sheet") || t.contains("csv") || t.contains("excel") { return "tablecells" }
        if t.hasPrefix("text/") || t.contains("markdown") { return "doc.text" }
        return "doc"
    }

    private var detail: String {
        var parts: [String] = []
        if attachment.kind == "artifact" || kept { parts.append(String(localized: "在成果里")) }
        if let s = attachment.size { parts.append(ByteCountFormatter.string(fromByteCount: s, countStyle: .file)) }
        return parts.isEmpty ? String(localized: "点开查看") : parts.joined(separator: " · ")
    }
}

/// 拷贝 / 回复 for a whole answer: in its text's menu (long press, right
/// click), where the selection's own items are.
struct WholeReplyActions {
    let copy: () -> Void
    let reply: () -> Void
    /// 朗读 / 停止朗读 (nil: not offered), and which of the two the menu shows now.
    var readAloud: (() -> Void)? = nil
    var isReading: () -> Bool = { false }
}

/// What a conversation's rows ask of its scrolling (ChatView sets it). A
/// value, equal for as long as the conversation is the same: a closure here
/// is new on every pass of the list and counts as changed, so every bubble
/// in every tile re-rendered whenever the list did (a split workspace
/// re-rendered all its bubbles on each status tick and divider move).
struct ChatRowActions: Equatable {
    let scroll: ChatScrollCoordinator

    /// Brings a message into view.
    @MainActor func scrollTo(_ id: String) { scroll.reveal(id) }
    /// A message is about to fold or unfold: true when the change may animate.
    @MainActor func resizing(_ id: String, folding: Bool) -> Bool { scroll.resizing(id, folding: folding) }

    static func == (a: ChatRowActions, b: ChatRowActions) -> Bool { a.scroll === b.scroll }
}

/// What the owner quoted, above their bubble: one or two quiet lines. Tap →
/// scroll to the quoted message if it's loaded.
private struct QuoteLine: View {
    @Environment(AppStore.self) private var store
    @Environment(\.chatScrollTo) private var scrollTo
    @Environment(\.chatRowResizing) private var resizing
    let reply: ReplyTo
    let messageId: String

    private var key: String { MessageFold.quoteKey(messageId) }
    private var foldable: Bool { MessageFold.quoteFolds(reply.excerpt) }
    private var open: Bool { store.unfolded.contains(key) }

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("QuoteLine")
        #endif
        HStack(alignment: .top, spacing: 6) {
            Capsule().fill(.tertiary).frame(width: 2.5)
            VStack(alignment: .leading, spacing: 2) {
                Button {
                    scrollTo?.scrollTo(reply.messageId)
                } label: {
                    Text(reply.excerpt)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(foldable && !open ? MessageFold.quoteFoldedLines : (foldable ? nil : 2))
                        .multilineTextAlignment(.leading)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("回复：\(reply.excerpt)")
                if foldable {
                    Button(open ? String(localized: "收起") : String(localized: "展开")) {
                        let folding = open
                        if resizing?.resizing(messageId, folding: folding) ?? true {
                            withAnimation(.snappy) { store.setUnfolded(key, !folding) }
                        } else {
                            store.setUnfolded(key, !folding)
                        }
                    }
                    .font(.caption)
                    .buttonStyle(.borderless)
                    .tint(.secondary)
                    .accessibilityIdentifier("quote-fold-toggle")
                }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// A schedule goal's output as a card (晨报 and the like): the goal's title and
/// time, then every item expanded, each with 「聊聊」 to start a reply about it.
/// Content, not chrome: a quiet fill and hairline, no glass.
private struct GoalCard: View {
    @Environment(AppStore.self) private var store
    let message: ChatMessage
    let card: MessageCard

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("GoalCard")
        #endif
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(card.title.isEmpty ? String(localized: "到点提醒") : card.title).font(.headline)
                Spacer()
                Text(Copy.clock(message.ts)).font(.caption).foregroundStyle(.secondary).monospacedDigit()
            }
            ForEach(Array(GoalCardPart.split(message.text).enumerated()), id: \.offset) { _, part in
                switch part {
                case .item(let text, let under):
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text("·").foregroundStyle(.secondary)
                            Text(MarkdownBlock.attributed(text))
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .textSelection(.enabled)
                            Button("聊聊") { store.quote(message, excerpt: text) }
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                                .buttonStyle(.plain)
                                .accessibilityLabel("聊聊：\(text)")
                        }
                        if !under.isEmpty { ReplyMarkdown(source: under, onQuote: { store.quote(message, excerpt: $0) }).padding(.leading, 12) }
                    }
                case .markdown(let text):
                    ReplyMarkdown(source: text, onQuote: { store.quote(message, excerpt: $0) })
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        // A wide table scrolls from one edge of the card to the other.
        .environment(\.messageGutter, 14)
        .padding(14)
        .background(.background.secondary, in: .rect(cornerRadius: 18, style: .continuous))
        .clipShape(.rect(cornerRadius: 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(.quaternary, lineWidth: 0.5))
    }
}

extension EnvironmentValues {
    /// Scrolls the conversation to a message id (set by ChatView).
    @Entry var chatScrollTo: ChatRowActions? = nil
    /// A message is about to fold or unfold (set by ChatView): true when
    /// the change may animate.
    @Entry var chatRowResizing: ChatRowActions? = nil
    /// The conversation's side margin, so tables can scroll edge to edge.
    @Entry var messageGutter: CGFloat = 16
    /// The answer a reply's text belongs to: 拷贝 / 回复 in its menu.
    @Entry var wholeReply: WholeReplyActions? = nil
}

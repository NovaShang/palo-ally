import SwiftUI
import UIKit
import PaloAllyKit

/// An assistant answer rendered as ONE attributed string in a non-editable
/// UITextView, so selection is the system's own: long-press a word, drag the
/// handles across paragraphs, Copy / Share / Look Up — like Notes or Safari.
/// MarkdownUI lays each block out as its own Text, and SwiftUI selection can't
/// cross blocks, which is why chat answers don't use it.
///
/// The look follows the `paloAlly` MarkdownUI theme (MarkdownText.swift):
/// body text with 0.2em line spacing, modest headings, monospaced code blocks
/// on a soft rounded background, a gray bar for quotes. Code blocks wrap
/// instead of scrolling sideways. Tables are split out before they get here
/// (ReplyMarkdown → MarkdownTableView); the tab-stop table below is a fallback.
struct SelectableMarkdown: UIViewRepresentable {
    let source: String
    /// 「引用回复」 in the selection menu: called with the selected text.
    var onQuote: ((String) -> Void)? = nil
    @Environment(\.appTheme) private var theme
    @Environment(\.wholeReply) private var wholeReply
    /// Paths in the reply that are files on the computer become links (FileLinks).
    @Environment(\.fileLinks) private var fileLinks

    func makeUIView(context: Context) -> MarkdownTextView {
        let view = MarkdownTextView.make()
        view.onQuote = onQuote
        view.wholeReply = wholeReply
        view.fileLinks = fileLinks
        view.render(source: source, linkColor: theme.uiColor)
        return view
    }

    func updateUIView(_ view: MarkdownTextView, context: Context) {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("upd SelectableMarkdown")
        #endif
        view.onQuote = onQuote
        view.wholeReply = wholeReply
        view.fileLinks = fileLinks
        view.render(source: source, linkColor: theme.uiColor)
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: MarkdownTextView, context: Context) -> CGSize? {
        let width = proposal.width ?? 10_000
        guard width > 0, width.isFinite else { return nil }
        // SwiftUI may size the view before updateUIView hands it the new text
        // (a message changed): measure what it is about to show, or the row
        // keeps the old height and the end is cut off.
        uiView.render(source: source, linkColor: uiView.currentLinkColor ?? theme.uiColor)
        let fit = uiView.fittingSize(width: width)
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "textTrace") { debugLog("[text] size \(source.count)ch w=\(width) → h=\(fit.height)") }
        #endif
        return CGSize(width: proposal.width ?? ceil(fit.width), height: ceil(fit.height))
    }
}

final class MarkdownTextView: UITextView, UITextViewDelegate {
    var onQuote: ((String) -> Void)?
    /// The whole answer's 拷贝 / 回复, in the same menu.
    var wholeReply: WholeReplyActions?
    /// The conversation's files, for the paths in the text (FileLinks).
    var fileLinks: FileLinkContext? { didSet { if fileLinks != oldValue { applyFileLinks() } } }
    private var lastSource: String?
    /// Selectable from the start, set before it is ever in a window, and
    /// never changed: turning selection on in a window installs its
    /// gestures there, and UIKit's pointer update then asked a SwiftUI
    /// gesture view half taken down, a crash (10-18, again 11-10 even a
    /// couple of main-queue turns later).
    private func settleSelectable() {}

    /// Kept for callers; selection is always on (see `settleSelectable`).
    func applySelectable() {}
    private var lastLinkColor: UIColor?
    var currentLinkColor: UIColor? { lastLinkColor }
    /// The text version a too-short frame was already reported for (see
    /// layoutSubviews), so one change asks SwiftUI to re-measure only once.
    private var renderVersion = 0
    private var reportedShortVersion = -1
    /// Measured sizes for the current text, by the width the text is laid
    /// out at. SwiftUI asks again on every layout pass, and each ask re-ran
    /// TextKit layout over the whole answer; a long chat full of long answers
    /// then pinned the main thread. Cleared whenever the text changes.
    private var measured: [CGFloat: CGSize] = [:]

    func fittingSize(width: CGFloat) -> CGSize {
        // A width changing on every frame (a resize) is held back by the
        // conversation's column: ColumnWidthHold.
        let exact = (width * 2).rounded(.down) / 2
        if let hit = measured[exact] { return hit }
        #if DEBUG || PERF_HARNESS
        PerfProbe.count("text measure")
        #endif
        let fit = layOut(width: exact)
        if measured.count > 8 { measured.removeAll() }
        measured[exact] = fit
        return fit
    }

    /// TextKit layout at `width`, once: the container keeps that width (it
    /// doesn't track the view), so a later frame change at the same width
    /// doesn't lay the whole answer out again, and measuring doesn't run a
    /// second throwaway layout the way UITextView.sizeThatFits does.
    private func layOut(width: CGFloat) -> CGSize {
        // UITextView shrinks the container's height to its frame on layout.
        // Measuring must lift that again, or a text measured while it was
        // shorter stays that tall after it changes.
        if textContainer.size.width != width || textContainer.size.height < Self.unbounded {
            textContainer.size = CGSize(width: width, height: .greatestFiniteMagnitude)
        }
        if cell == nil { Self.columnWidth = width }
        layoutManager.ensureLayout(for: textContainer)
        let used = layoutManager.usedRect(for: textContainer)
        return CGSize(width: ceil(used.width),
                      height: ceil(used.height + textContainerInset.top + textContainerInset.bottom))
    }

    override func layoutSubviews() {
        // Lay the text out at the width it was measured at.
        let exact = (bounds.width * 2).rounded(.down) / 2
        if exact > 0, textContainer.size.width != exact || textContainer.size.height < Self.unbounded {
            #if DEBUG || PERF_HARNESS
            if textContainer.size.width != exact { PerfProbe.count("text rewrap") }
            #endif
            textContainer.size = CGSize(width: exact, height: .greatestFiniteMagnitude)
        }
        super.layoutSubviews()
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "textTrace") {
            layoutManager.ensureLayout(for: textContainer)
            debugLog("[text] layout \(attributedText.length)ch frame=\(bounds.size) used=\(layoutManager.usedRect(for: textContainer).size)")
        }
        #endif
        // Safety net: if the laid-out text is taller than the frame SwiftUI
        // gave us, the measurement was stale. Drop it and ask again.
        if exact > 0, bounds.height > 0, reportedShortVersion != renderVersion {
            let needed = layOut(width: textContainer.size.width).height
            if needed > bounds.height + 1 {
                #if DEBUG
                debugLog("[text] stale height: needs \(needed) > frame \(bounds.height); re-measuring")
                #endif
                reportedShortVersion = renderVersion
                measured.removeAll()
                invalidateIntrinsicContentSize()
            }
        }
    }

    private static let unbounded: CGFloat = 1e7
    /// The width the last reply was laid out at.
    private static var columnWidth: CGFloat = 0

    /// TextKit 1, so the layout manager can draw block backgrounds.
    static func make() -> MarkdownTextView {
        let storage = NSTextStorage()
        let layout = MarkdownLayoutManager()
        storage.addLayoutManager(layout)
        // At the width the last reply was laid out at, most likely this one's
        // too: text set in a container lays its first lines out at once, at
        // width 0 one character a line, all of it thrown away.
        let container = UnboundedHeightContainer(size: CGSize(width: columnWidth, height: CGFloat.greatestFiniteMagnitude))
        // Set by measuring (fittingSize), not by the frame: see layOut(width:).
        container.widthTracksTextView = false
        container.heightTracksTextView = false
        container.lineFragmentPadding = 0
        layout.addTextContainer(container)
        let view = MarkdownTextView(frame: .zero, textContainer: container)
        view.delegate = view
        view.isEditable = false
        view.isSelectable = true // before any window: see settleSelectable
        view.isScrollEnabled = false
        view.backgroundColor = .clear
        view.textContainerInset = .zero
        view.adjustsFontForContentSizeCategory = false // re-rendered on size changes instead
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.registerForTraitChanges([UITraitPreferredContentSizeCategory.self]) { (v: MarkdownTextView, _) in
            v.lastSource = nil
            v.measured.removeAll()
            if let cell = v.cell {
                v.renderCell(v.pendingSource, header: cell.header, alignment: cell.alignment, linkColor: v.lastLinkColor ?? .link)
            } else {
                v.render(source: v.pendingSource, linkColor: v.lastLinkColor ?? .link)
            }
            v.invalidateIntrinsicContentSize()
        }
        return view
    }

    private var pendingSource = ""

    func render(source: String, linkColor: UIColor) {
        pendingSource = source
        // Called on every update of the conversation: anything but a real
        // change must return here, or the whole reply is parsed and laid out
        // again.
        guard source != lastSource || !Self.sameColor(linkColor, lastLinkColor) else { return }
        lastSource = source
        lastLinkColor = linkColor
        measured.removeAll()
        let began = CACurrentMediaTime()
        defer { Self.noteRender(chars: source.count, since: began) }
        attributedText = MarkdownRenderer.render(source, traits: traitCollection)
        linkTextAttributes = [.foregroundColor: linkColor]
        // A code block / table background reaches 6 pt past its text; make
        // room when one is first or last so it isn't clipped.
        let storage = textStorage
        let pad = { (i: Int) -> CGFloat in
            guard storage.length > 0, let kind = storage.attribute(.paloBlock, at: i, effectiveRange: nil) as? String else { return 0 }
            return kind == "code" || kind == "table" ? 5 : 0
        }
        let inset = UIEdgeInsets(top: pad(0), left: 0, bottom: storage.length > 0 ? pad(storage.length - 1) : 0, right: 0)
        if inset != textContainerInset { textContainerInset = inset }
        settleSelectable()
        applyFileLinks()
        renderVersion += 1
        // New text, new height: have SwiftUI ask sizeThatFits again.
        invalidateIntrinsicContentSize()
        setNeedsLayout()
    }

    /// Dynamic colors compare by identity; compare what they look like.
    private static func sameColor(_ a: UIColor, _ b: UIColor?) -> Bool {
        guard let b else { return false }
        if a === b || a == b { return true }
        for style in [UIUserInterfaceStyle.light, .dark] {
            let t = UITraitCollection(userInterfaceStyle: style)
            if a.resolvedColor(with: t) != b.resolvedColor(with: t) { return false }
        }
        return true
    }

    /// A long answer or a slow render leaves a breadcrumb (size and time,
    /// never text) for the stall watchdog. `-renderTrace YES` (DEBUG) logs a
    /// count of renders each second, so a re-render storm shows in the log.
    private static func noteRender(chars: Int, since began: CFTimeInterval) {
        let ms = (CACurrentMediaTime() - began) * 1000
        if chars > 2000 || ms > 30 { breadcrumb("text render \(chars)ch \(Int(ms)) ms") }
        #if DEBUG
        guard UserDefaults.standard.bool(forKey: "renderTrace") else { return }
        traceCount += 1
        traceChars += chars
        traceMs += ms
        guard !traceFlushing else { return }
        traceFlushing = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            MainActor.assumeIsolated {
                debugLog("[render] \(traceCount) renders, \(traceChars) chars, \(Int(traceMs)) ms in the last second")
                (traceCount, traceChars, traceMs, traceFlushing) = (0, 0, 0, false)
            }
        }
        #endif
    }

    #if DEBUG
    private static var traceCount = 0
    private static var traceChars = 0
    private static var traceMs = 0.0
    private static var traceFlushing = false
    #endif

    /// Code blocks and quotes use line separators (U+2028) to stay one
    /// paragraph; copied text gets ordinary newlines back.
    override func copy(_ sender: Any?) {
        guard let range = selectedTextRange, let text = text(in: range) else { return super.copy(sender) }
        #if DEBUG
        // `-copyDryRun YES` (tests): said in the log, the clipboard left as it is.
        if UserDefaults.standard.bool(forKey: "copyDryRun") {
            debugLog("[copy] ⌘C (dry run): \(text.count) characters from \(cell == nil ? "a reply" : "a table cell"): \(text.prefix(60))")
            return
        }
        #endif
        UIPasteboard.general.string = text.replacingOccurrences(of: "\u{2028}", with: "\n")
    }

    // MARK: a table's cell

    /// Set when this is a table cell's text (MarkdownTableView): how it's drawn.
    private(set) var cell: (header: Bool, alignment: NSTextAlignment)?
    /// More for the selection menu (a table cell's 「复制表格」).
    var moreMenu: [UIMenuElement] = []

    /// A table cell's text: one paragraph of inline Markdown in the table's
    /// type, selectable and with its paths linked like the prose around it.
    func renderCell(_ text: String, header: Bool, alignment: NSTextAlignment, linkColor: UIColor) {
        let key = "\(header ? "h" : "c")\(alignment.rawValue)|\(text)"
        pendingSource = text
        guard key != lastSource || !Self.sameColor(linkColor, lastLinkColor) else { return }
        cell = (header, alignment)
        lastSource = key
        lastLinkColor = linkColor
        measured.removeAll()
        attributedText = MarkdownRenderer.cell(text, header: header, alignment: alignment, traits: traitCollection)
        linkTextAttributes = [.foregroundColor: linkColor]
        if textContainerInset != .zero { textContainerInset = .zero }
        settleSelectable()
        applyFileLinks()
        renderVersion += 1
        invalidateIntrinsicContentSize()
        setNeedsLayout()
    }

    /// A `paloally:` link (a pairing link, an Ally's invite) opens here, as
    /// a click on one elsewhere does, never through the system: on a Mac
    /// with two builds it could open the other one.
    func textView(_ textView: UITextView, primaryActionFor textItem: UITextItem, defaultAction: UIAction) -> UIAction? {
        // A path in the reply that is a file on the computer: its preview.
        if case .link(let url) = textItem.content, let open = FileLinks.action(for: url) { return open }
        // A web page: a tab in the right pane.
        if case .link(let url) = textItem.content, ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
           let web = PaneOpeners.web {
            return UIAction { _ in web(url) }
        }
        guard case .link(let url) = textItem.content, url.scheme?.lowercased() == AppLink.scheme,
              let open = InAppLinks.open else { return defaultAction }
        return UIAction { _ in open(url) }
    }

    /// The system selection menu (long press; right click on a Mac), with
    /// 「引用回复」 for just the selection and, for a finished answer, 拷贝 /
    /// 回复 for the whole of it.
    func textView(_ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
        var items: [UIMenuElement] = []
        if let whole = wholeReply {
            // First: the menu's compact row shows the first few.
            items.append(UIAction(title: String(localized: "拷贝整条"), image: UIImage(systemName: "doc.on.doc")) { _ in
                whole.copy()
                textView.selectedTextRange = nil
            })
            items.append(UIAction(title: String(localized: "回复"), image: UIImage(systemName: "arrowshape.turn.up.left")) { _ in
                whole.reply()
                textView.selectedTextRange = nil
            })
            if let readAloud = whole.readAloud {
                let reading = whole.isReading()
                items.append(UIAction(title: reading ? String(localized: "停止朗读") : String(localized: "朗读"),
                                      image: UIImage(systemName: reading ? "stop.circle" : "speaker.wave.2")) { _ in
                    readAloud()
                    textView.selectedTextRange = nil
                })
            }
        }
        if onQuote != nil, range.length > 0 {
            let selected = (textView.text as NSString).substring(with: range)
                .replacingOccurrences(of: "\u{2028}", with: "\n")
            items.append(UIAction(title: String(localized: "引用回复"), image: UIImage(systemName: "text.quote")) { [weak self] _ in
                self?.onQuote?(selected)
                textView.selectedTextRange = nil
            })
        }
        items += moreMenu
        guard !items.isEmpty else { return nil }
        items += suggestedActions
        return items.isEmpty ? nil : UIMenu(children: items)
    }
}

/// A text container that stays unbounded in height. A non-scrolling
/// UITextView sets its container's height to its frame each time the frame
/// changes, and measuring set it back: each change made TextKit invalidate
/// the whole text's layout.
final class UnboundedHeightContainer: NSTextContainer {
    override var size: CGSize {
        get { super.size }
        set {
            let s = CGSize(width: newValue.width, height: .greatestFiniteMagnitude)
            if s != super.size { super.size = s }
        }
    }
}

// MARK: - Block backgrounds

extension NSAttributedString.Key {
    /// "code" | "quote" | "table" | "rule": drawn by MarkdownLayoutManager.
    static let paloBlock = NSAttributedString.Key("paloBlock")
    /// An inline `code` span: a path in one is whole, spaces and all (FileLinks).
    static let paloCode = NSAttributedString.Key("paloCode")
}

final class MarkdownLayoutManager: NSLayoutManager {
    override func drawBackground(forGlyphRange glyphsToShow: NSRange, at origin: CGPoint) {
        super.drawBackground(forGlyphRange: glyphsToShow, at: origin)
        guard let storage = textStorage, let container = textContainers.first,
              let ctx = UIGraphicsGetCurrentContext() else { return }
        let visible = characterRange(forGlyphRange: glyphsToShow, actualGlyphRange: nil)
        let all = NSRange(location: 0, length: storage.length)
        var seen = Set<Int>()
        storage.enumerateAttribute(.paloBlock, in: visible) { value, range, _ in
            guard let kind = value as? String else { return }
            // The whole block, not just the part being redrawn.
            var full = NSRange()
            _ = storage.attribute(.paloBlock, at: range.location, longestEffectiveRange: &full, in: all)
            guard seen.insert(full.location).inserted else { return }
            var rect = CGRect.null
            // The lines' used rects: the fragments also hold the paragraph
            // spacing before and after the block, and a box drawn from them
            // ran into the paragraph below.
            enumerateLineFragments(forGlyphRange: glyphRange(forCharacterRange: full, actualCharacterRange: nil)) { frag, used, _, _, _ in
                rect = rect.union(CGRect(x: frag.minX, y: frag.minY + used.minY - frag.minY, width: frag.width, height: used.height))
            }
            guard !rect.isNull else { return }
            rect = rect.offsetBy(dx: origin.x, dy: origin.y)
            ctx.saveGState()
            defer { ctx.restoreGState() }
            switch kind {
            case "code", "table":
                // A little padding inside; the room outside is the paragraph spacing.
                let box = CGRect(x: origin.x, y: rect.minY - 5, width: container.size.width, height: rect.height + 10)
                UIColor.secondaryLabel.withAlphaComponent(0.1).setFill()
                UIBezierPath(roundedRect: box, cornerRadius: 10).fill()
            case "quote":
                UIColor.secondaryLabel.withAlphaComponent(0.4).setFill()
                UIBezierPath(roundedRect: CGRect(x: origin.x, y: rect.minY, width: 3, height: rect.height), cornerRadius: 1.5).fill()
            case "rule":
                UIColor.separator.setFill()
                UIRectFill(CGRect(x: origin.x, y: rect.midY, width: container.size.width, height: 1 / max(UITraitCollection.current.displayScale, 1)))
            default:
                break
            }
        }
    }
}

// MARK: - Markdown → NSAttributedString

enum MarkdownRenderer {
    fileprivate enum Block {
        case heading(Int, String)
        case paragraph(String)
        case item(level: Int, marker: String, String)
        case quote([String])
        case code([String])
        case table([[String]])
        case rule
    }

    /// In the size of the view's own window (设置 › 字号 sets it there, not app-wide).
    static func render(_ source: String, traits: UITraitCollection) -> NSAttributedString {
        let body = UIFont.preferredFont(forTextStyle: .body, compatibleWith: traits)
        let out = NSMutableAttributedString()
        let blocks = parse(source)
        for (i, b) in blocks.enumerated() {
            out.append(piece(b, body: body))
            if i < blocks.count - 1 { out.append(separator(body)) }
        }
        return out
    }

    /// Between two blocks.
    fileprivate static func separator(_ body: UIFont) -> NSAttributedString {
        NSAttributedString(string: "\n", attributes: [.font: body])
    }

    /// One block, styled.
    fileprivate static func piece(_ block: Block, body: UIFont) -> NSAttributedString {
        let size = body.pointSize
        let piece: NSAttributedString
            switch block {
            case let .heading(level, text):
                let scale: CGFloat = [1.3, 1.15, 1.05][min(level, 3) - 1]
                let weight: UIFont.Weight = level <= 2 ? .bold : .semibold
                let style = paragraph(size: size, before: level <= 2 ? 8 : 6, after: level <= 2 ? 4 : 2)
                piece = inline(text, font: .systemFont(ofSize: size * scale, weight: weight), style: style)
            case let .paragraph(text):
                piece = inline(text, font: body, style: paragraph(size: size, after: 8))
            case let .item(level, marker, text):
                let indent = CGFloat(level) * 18 + (marker.count > 2 ? 26 : 18)
                let style = paragraph(size: size, after: 4)
                style.headIndent = indent
                style.firstLineHeadIndent = CGFloat(level) * 18
                style.tabStops = [NSTextTab(textAlignment: .left, location: indent)]
                let line = NSMutableAttributedString(string: marker + "\t", attributes: [.font: body, .foregroundColor: UIColor.secondaryLabel, .paragraphStyle: style])
                line.append(inline(text, font: body, style: style))
                piece = line
            case let .quote(lines):
                let style = paragraph(size: size, after: 8)
                style.headIndent = 13
                style.firstLineHeadIndent = 13
                let q = NSMutableAttributedString(attributedString: inline(lines.joined(separator: "\u{2028}"), font: body, style: style, color: .secondaryLabel))
                q.addAttribute(.paloBlock, value: "quote", range: NSRange(location: 0, length: q.length))
                piece = q
            case let .code(lines):
                let mono = UIFont.monospacedSystemFont(ofSize: size * 0.85, weight: .regular)
                let style = paragraph(size: size * 0.85, before: 14, after: 20)
                style.headIndent = 10
                style.firstLineHeadIndent = 10
                style.tailIndent = -10
                style.lineBreakMode = .byCharWrapping
                let c = NSMutableAttributedString(string: lines.joined(separator: "\u{2028}"), attributes: [.font: mono, .foregroundColor: UIColor.label, .paragraphStyle: style])
                c.addAttribute(.paloBlock, value: "code", range: NSRange(location: 0, length: c.length))
                piece = c
            case let .table(rows):
                piece = table(rows, body: body)
            case .rule:
                let style = paragraph(size: size, before: 4, after: 8)
                piece = NSAttributedString(string: "\u{00A0}", attributes: [.font: body, .paragraphStyle: style, .paloBlock: "rule"])
            }
        return piece
    }

    private static func paragraph(size: CGFloat, before: CGFloat = 0, after: CGFloat = 0) -> NSMutableParagraphStyle {
        let s = NSMutableParagraphStyle()
        s.lineSpacing = size * 0.2
        s.paragraphSpacingBefore = before
        s.paragraphSpacing = after
        return s
    }

    /// A table cell's text (MarkdownTableView): inline Markdown in the table's type.
    static func cell(_ text: String, header: Bool, alignment: NSTextAlignment, traits: UITraitCollection) -> NSAttributedString {
        let base = UIFont.preferredFont(forTextStyle: .subheadline, compatibleWith: traits)
        let font = header ? UIFont.systemFont(ofSize: base.pointSize, weight: .semibold) : base
        let style = NSMutableParagraphStyle()
        style.alignment = alignment
        return inline(text, font: font, style: style)
    }

    /// Inline markdown (bold, italic, `code`, ~~strike~~, links) via Foundation.
    /// Bare addresses end where address characters end, and a bare
    /// `paloally://` link (the assistant's pair_link) is a link too.
    static func inline(_ text: String, font: UIFont, style: NSParagraphStyle, color: UIColor = .label) -> NSAttributedString {
        let parsed = (try? AttributedString(markdown: BareLinks.marking(in: text), options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
            ?? AttributedString(text)
        let out = NSMutableAttributedString()
        // Each code span its own value, so two side by side stay two.
        var spans = 0
        for run in parsed.runs {
            let piece = String(parsed[run.range].characters)
            var attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color, .paragraphStyle: style]
            let intent = run.inlinePresentationIntent ?? []
            var traits: UIFontDescriptor.SymbolicTraits = []
            if intent.contains(.stronglyEmphasized) { traits.insert(.traitBold) }
            if intent.contains(.emphasized) { traits.insert(.traitItalic) }
            if !traits.isEmpty, let d = font.fontDescriptor.withSymbolicTraits(font.fontDescriptor.symbolicTraits.union(traits)) {
                attrs[.font] = UIFont(descriptor: d, size: font.pointSize)
            }
            if intent.contains(.code) {
                attrs[.font] = UIFont.monospacedSystemFont(ofSize: font.pointSize * 0.9, weight: .regular)
                attrs[.backgroundColor] = UIColor.secondaryLabel.withAlphaComponent(0.12)
                spans += 1
                attrs[.paloCode] = spans
            }
            if intent.contains(.strikethrough) { attrs[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
            if let link = run.link { attrs[.link] = link }
            out.append(NSAttributedString(string: piece, attributes: attrs))
        }
        return out
    }

    /// Tables: cells separated by tabs, column stops sized to the widest cell
    /// (capped, so a long cell wraps instead of pushing the rest away).
    private static func table(_ rows: [[String]], body: UIFont) -> NSAttributedString {
        let font = UIFont.systemFont(ofSize: body.pointSize * 0.9)
        let bold = UIFont.systemFont(ofSize: body.pointSize * 0.9, weight: .semibold)
        let columns = rows.map(\.count).max() ?? 0
        var widths = Array(repeating: CGFloat(0), count: columns)
        for (r, row) in rows.enumerated() {
            for (c, cell) in row.enumerated() {
                let w = NSAttributedString(string: plain(cell), attributes: [.font: r == 0 ? bold : font]).size().width
                widths[c] = min(max(widths[c], w + 16), 180)
            }
        }
        var stops: [NSTextTab] = []
        var x: CGFloat = 10
        for w in widths.dropLast() { x += w; stops.append(NSTextTab(textAlignment: .left, location: x)) }
        let out = NSMutableAttributedString()
        for (r, row) in rows.enumerated() {
            let style = paragraph(size: font.pointSize, before: r == 0 ? 10 : 0, after: r == rows.count - 1 ? 16 : 4)
            style.firstLineHeadIndent = 10
            style.headIndent = 10
            style.tabStops = stops
            for (c, cell) in row.enumerated() {
                if c > 0 { out.append(NSAttributedString(string: "\t", attributes: [.font: font, .paragraphStyle: style])) }
                out.append(inline(cell, font: r == 0 ? bold : font, style: style))
            }
            if r < rows.count - 1 { out.append(NSAttributedString(string: "\u{2028}", attributes: [.font: font, .paragraphStyle: style])) }
        }
        out.addAttribute(.paloBlock, value: "table", range: NSRange(location: 0, length: out.length))
        return out
    }

    private static func plain(_ s: String) -> String {
        (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))).map { String($0.characters) } ?? s
    }

    // MARK: parsing (line-based, GitHub-flavored enough for chat)

    /// The blocks, line by line.
    fileprivate static func parse(_ source: String) -> [Block] {
        var blocks: [Block] = []
        var para: [String] = []
        var quote: [String] = []
        var table: [[String]] = []
        var code: [String]? = nil

        func flush() {
            if !para.isEmpty { blocks.append(.paragraph(para.joined(separator: "\u{2028}"))); para = [] }
            if !quote.isEmpty { blocks.append(.quote(quote)); quote = [] }
            if !table.isEmpty { blocks.append(.table(table)); table = [] }
        }

        for raw in source.components(separatedBy: "\n") {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if var c = code {
                if line.hasPrefix("```") { blocks.append(.code(c)); code = nil } else { c.append(raw); code = c }
                continue
            }
            if line.hasPrefix("```") { flush(); code = []; continue }
            if line.isEmpty { flush(); continue }
            if line.hasPrefix("|") {
                if table.isEmpty { flush() }
                let cells = line.trimmingCharacters(in: CharacterSet(charactersIn: "|"))
                    .components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
                // The |---|:--:| separator row carries no text.
                if !cells.allSatisfy({ !$0.isEmpty && $0.allSatisfy { "-:".contains($0) } }) { table.append(cells) }
                continue
            }
            if !table.isEmpty { flush() }
            if line == "---" || line == "***" || line == "___" { flush(); blocks.append(.rule); continue }
            if let h = heading(line) { flush(); blocks.append(.heading(h.0, h.1)); continue }
            let level = min(leadingSpaces(raw) / 2, 4)
            if let b = bullet(line) { flush(); blocks.append(.item(level: level, marker: b.0, b.1)); continue }
            if let n = numbered(line) { flush(); blocks.append(.item(level: level, marker: "\(n.0).", n.1)); continue }
            if line.hasPrefix(">") {
                if quote.isEmpty { flush() }
                quote.append(String(line.dropFirst()).trimmingCharacters(in: .whitespaces)); continue
            }
            if !quote.isEmpty { flush() }
            para.append(line)
        }
        if let c = code { blocks.append(.code(c)) } // a code block left open
        flush()
        return blocks
    }

    private static func leadingSpaces(_ s: String) -> Int {
        s.prefix { $0 == " " || $0 == "\t" }.reduce(0) { $0 + ($1 == "\t" ? 4 : 1) }
    }

    private static func heading(_ line: String) -> (Int, String)? {
        let hashes = line.prefix { $0 == "#" }.count
        guard (1...6).contains(hashes), line.dropFirst(hashes).first == " " else { return nil }
        return (hashes, String(line.dropFirst(hashes + 1)))
    }

    private static func bullet(_ line: String) -> (String, String)? {
        for p in ["- ", "* ", "+ ", "• "] where line.hasPrefix(p) {
            let rest = String(line.dropFirst(p.count))
            if rest.hasPrefix("[ ] ") { return ("☐", String(rest.dropFirst(4))) }
            if rest.hasPrefix("[x] ") || rest.hasPrefix("[X] ") { return ("☑︎", String(rest.dropFirst(4))) }
            return ("•", rest)
        }
        return nil
    }

    private static func numbered(_ line: String) -> (Int, String)? {
        let digits = line.prefix { $0.isASCII && $0.isNumber }
        guard !digits.isEmpty, digits.count <= 3, let n = Int(digits) else { return nil }
        let rest = line.dropFirst(digits.count)
        guard rest.hasPrefix(". ") || rest.hasPrefix(") ") else { return nil }
        return (n, String(rest.dropFirst(2)))
    }
}

/// Where a `paloally:` link tapped in a conversation goes: the app's own
/// handler (set at launch).
@MainActor
enum InAppLinks {
    static var open: ((URL) -> Void)?
}

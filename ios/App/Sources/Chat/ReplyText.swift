import PaloAllyKit
import SwiftUI

/// An answer's text: prose in selectable text views, tables as grids
/// (`ReplyMarkdown`). A reply comes whole, so it's drawn once as it is.
struct ReplyText: View {
    @Environment(AppStore.self) private var store
    let message: ChatMessage

    var body: some View {
        #if DEBUG || PERF_HARNESS
        let _ = PerfProbe.count("ReplyText")
        #endif
        ReplyMarkdown(source: message.text,
                      onQuote: { store.quote(message, excerpt: $0) },
                      trailingRoom: AssistantMessageLayout.trailingRoom)
    }
}

enum AssistantMessageLayout {
    /// Kept free beside replies; tables scroll through it.
    static let trailingRoom: CGFloat = 24
}

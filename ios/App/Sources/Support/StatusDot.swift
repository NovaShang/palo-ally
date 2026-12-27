import PaloAllyKit
import SwiftUI

/// The one status dot every list, row and title uses (workbench-prd §3), in
/// Bento Term's palette: blue with a soft halo while it works, amber when it
/// waits on the owner (the only loud one), green when it finished something
/// not yet looked at, gray otherwise. Not the theme color.
struct StatusDot: View {
    let kind: StatusDotKind
    var size: CGFloat = 8
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(_ kind: StatusDotKind, size: CGFloat = 8) { self.kind = kind; self.size = size }
    init(_ pal: Pal, size: CGFloat = 8) { self.init(pal.dot, size: size) }

    var body: some View {
        Circle()
            .fill(Self.color(kind))
            .frame(width: size, height: size)
            // The halo is drawn outside the layout: rows don't grow for it.
            .background {
                if kind == .working {
                    // Breathing in a view graph of its own (IsolatedHost): a
                    // forever animation in the window's graph re-rendered the
                    // whole window every frame.
                    IsolatedHost(breath: reduceMotion ? nil : Breath(opacity: StatusHalo.low / StatusHalo.high)) { StatusHalo(size: size) }
                        .frame(width: size * 2.1, height: size * 2.1)
                        .transition(.opacity)
                }
            }
            .animation(.snappy, value: kind)
            .accessibilityElement()
            .accessibilityLabel(Self.label(kind))
    }


    static func color(_ kind: StatusDotKind) -> Color {
        switch kind {
        case .working: Color(rgb: 0x0A85FF)
        case .waiting: Color(rgb: 0xFF9F0A)
        case .done: Color(rgb: 0x30D158)
        case .idle: Color(rgb: 0x8E8E93)
        }
    }

    /// 在忙 / 等你 / 做完了 / 空闲: the Kit's one vocabulary (`StatusDotKind.word`).
    static func label(_ kind: StatusDotKind) -> String { kind.word }
}

extension Color {
    /// 0xRRGGBB in sRGB.
    init(rgb: UInt32) {
        self.init(.sRGB, red: Double((rgb >> 16) & 0xFF) / 255, green: Double((rgb >> 8) & 0xFF) / 255,
                  blue: Double(rgb & 0xFF) / 255, opacity: 1)
    }
}

/// The working dot's soft halo at its strongest; it breathes down to `low` and back (`Breath`).
private struct StatusHalo: View {
    static let high = 0.38
    static let low = 0.22
    let size: CGFloat

    var body: some View {
        Circle()
            .fill(StatusDot.color(.working).opacity(Self.high))
            .frame(width: size * 2.1, height: size * 2.1)
            .blur(radius: size * 0.3)
    }
}

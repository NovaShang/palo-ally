import SwiftUI
import UIKit

/// The app's own text size (设置 › 字号), kept on this device: the system's,
/// or one or three steps larger than it. Set on every window as its content
/// size category, so SwiftUI's text styles and UIKit's preferred fonts (the
/// replies' text) follow. Not on the Mac: its idiom keeps macOS's sizes.
enum TextSize: Int, CaseIterable, Identifiable {
    case standard = 0
    case large = 1
    case larger = 2

    static let key = "textSize"

    var id: Int { rawValue }

    var label: LocalizedStringKey {
        switch self {
        case .standard: "标准" // i18n-ok: a LocalizedStringKey, in the catalog
        case .large: "大" // i18n-ok: a LocalizedStringKey, in the catalog
        case .larger: "特大" // i18n-ok: a LocalizedStringKey, in the catalog
        }
    }

    /// Steps past the system's size (large → extra large → … → XXXL).
    private var steps: Int {
        switch self {
        case .standard: 0
        case .large: 1
        case .larger: 3
        }
    }

    static var current: TextSize {
        TextSize(rawValue: UserDefaults.standard.integer(forKey: key)) ?? .standard
    }

    private static let order: [UIContentSizeCategory] = [
        .extraSmall, .small, .medium, .large, .extraLarge, .extraExtraLarge, .extraExtraExtraLarge,
        .accessibilityMedium, .accessibilityLarge, .accessibilityExtraLarge,
        .accessibilityExtraExtraLarge, .accessibilityExtraExtraExtraLarge,
    ]

    /// The category a window takes: nil is the system's own.
    func category(system: UIContentSizeCategory) -> UIContentSizeCategory? {
        guard steps > 0 else { return nil }
        let i = Self.order.firstIndex(of: system) ?? Self.order.firstIndex(of: .large)!
        return Self.order[min(i + steps, Self.order.count - 1)]
    }

    /// Windows as they come (a new Mac window, a sheet's or an alert's own)
    /// and the system's size as it changes.
    @MainActor static func start() {
        guard !Platform.isMac else { return }
        let center = NotificationCenter.default
        for name in [UIWindow.didBecomeVisibleNotification, UIContentSizeCategory.didChangeNotification, UIScene.didActivateNotification] {
            center.addObserver(forName: name, object: nil, queue: .main) { _ in
                MainActor.assumeIsolated { apply() }
            }
        }
    }

    /// Every window of every scene takes the current size: at launch, as a
    /// window comes, when the setting or the system's size changes.
    @MainActor static func apply() {
        let category = current.category(system: UIApplication.shared.preferredContentSizeCategory)
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows {
                let overridden = window.traitOverrides.contains(UITraitPreferredContentSizeCategory.self)
                if let category {
                    // (an override not set can't be read: UIKit asserts)
                    if !overridden || window.traitOverrides.preferredContentSizeCategory != category {
                        window.traitOverrides.preferredContentSizeCategory = category
                    }
                } else if overridden {
                    window.traitOverrides.remove(UITraitPreferredContentSizeCategory.self)
                }
            }
        }
    }
}

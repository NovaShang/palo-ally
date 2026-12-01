import UIKit

/// A display link's target that doesn't keep its owner alive.
@MainActor
final class LinkTarget: NSObject {
    private let action: @MainActor () -> Void
    init(_ action: @escaping @MainActor () -> Void) { self.action = action }
    @objc func fire() { action() }
}

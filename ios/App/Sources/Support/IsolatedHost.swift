import SwiftUI
import UIKit

/// Something that keeps moving (an orb, a drop, a breathing dot), drawn in a
/// view graph of its own. In one graph, every frame of a continuous
/// animation is a render pass over the whole window's display list (on the
/// Mac with a split workspace and long chats, a third of a core at rest);
/// hosted apart, a frame redraws only this.
///
/// The content gets no SwiftUI environment from around it (UIKit traits
/// such as the color scheme and the display scale do come through), and
/// takes no touches: whatever it sits in (a button) gets them.
struct IsolatedHost<Content: View>: View {
    let content: Content
    let breath: Breath?

    /// `breath`: the content, itself still, breathes (see `Breath`).
    init(breath: Breath? = nil, @ViewBuilder _ content: () -> Content) {
        self.breath = breath
        self.content = content()
    }

    var body: some View {
        // Out of SwiftUI's hit testing too: the representable's own host
        // view took a click over its whole area and dropped it (its box
        // passes through, the host round it didn't), so the button it sits
        // in got none there (11-05: the Mac title bar's orb, 26 pt, took a
        // click only a few points outside its drawing).
        IsolatedHostView(content: content, breath: breath).allowsHitTesting(false)
    }
}

/// A slow breath in and out, forever: down to this scale and opacity and
/// back, easing both ways. Run by CoreAnimation on the hosted view's layer:
/// the system's render server draws it and the app does nothing per frame.
/// As a SwiftUI `repeatForever`, each breathing dot woke the app at the
/// display's rate for as long as an agent worked (12-26).
struct Breath: Equatable {
    var scale: CGFloat = 1
    var opacity: CGFloat = 1
    var duration: Double = 1.4

    @MainActor func run(on layer: CALayer) {
        guard layer.animation(forKey: Self.key) == nil else { return }
        let size = CABasicAnimation(keyPath: "transform.scale")
        size.fromValue = 1
        size.toValue = scale
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 1
        fade.toValue = opacity
        let both = CAAnimationGroup()
        both.animations = [size, fade]
        both.duration = duration
        both.autoreverses = true
        both.repeatCount = .infinity
        both.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        // Kept while the app is away or the window hidden.
        both.isRemovedOnCompletion = false
        // A move of a point or two over more than a second: 30 a second is smooth.
        both.preferredFrameRateRange = CAFrameRateRange(minimum: 15, maximum: 30, preferred: 30)
        layer.add(both, forKey: Self.key)
    }

    private static let key = "palo.breath"
}

private struct IsolatedHostView<Content: View>: UIViewRepresentable {
    let content: Content
    let breath: Breath?

    func makeUIView(context: Context) -> UIView {
        let controller = UIHostingController(rootView: content)
        controller.view.backgroundColor = .clear
        controller.view.isUserInteractionEnabled = false
        controller.safeAreaRegions = []
        context.coordinator.controller = controller
        // Hit testing never reaches the inner hosting view: on the Mac a
        // hover's hit test into it trapped in SwiftUI (the app crashed on
        // moving the mouse).
        let box = Passthrough()
        box.backgroundColor = .clear
        controller.view.frame = box.bounds
        controller.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        box.addSubview(controller.view)
        box.breath = breath
        return box
    }

    func updateUIView(_ view: UIView, context: Context) {
        context.coordinator.controller?.rootView = content
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UIView, context: Context) -> CGSize? {
        // It fills what it's given (callers frame it).
        CGSize(width: proposal.width ?? 0, height: proposal.height ?? 0)
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    /// Takes no touches, hovers or clicks, nor lets them in.
    final class Passthrough: UIView {
        var breath: Breath?
        override func didMoveToWindow() {
            super.didMoveToWindow()
            if window != nil, let breath, let hosted = subviews.first { breath.run(on: hosted.layer) }
        }
        override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? { nil }
        override func point(inside point: CGPoint, with event: UIEvent?) -> Bool { false }
    }

    final class Coordinator {
        var controller: UIHostingController<Content>?
    }
}

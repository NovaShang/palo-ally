import SwiftUI

/// The frames of the drops (the assistants' pairs, the sessions' drops), all
/// on one beat: times that are whole multiples of the interval, the same for
/// every one of them. With `.animation(minimumInterval:)` each counts from
/// when it appeared, so eight of them at rest at 10 frames a second had the
/// app commit to the screen up to 60 times a second, each time a whole pass
/// over its windows; on one beat they are drawn together, ten times.
struct SharedBeat: TimelineSchedule {
    var interval: Double
    var paused: Bool

    func entries(from start: Date, mode: Mode) -> UnfoldFirstSequence<Date> {
        let paused = paused
        // At the display's own rate or near it: every frame it has (a beat of
        // the same length as the display's would miss some).
        let step = interval < 1.0 / 45 ? 1.0 / 120 : interval
        return sequence(first: start) { last in
            paused ? nil : Self.next(after: last, every: step)
        }
    }

    static func next(after date: Date, every step: Double) -> Date {
        let beat = (date.timeIntervalSinceReferenceDate / step + 0.001).rounded(.down)
        return Date(timeIntervalSinceReferenceDate: (beat + 1) * step)
    }
}

/// `TimelineView` on the shared beat.
struct BeatView<Content: View>: View {
    let interval: Double
    let paused: Bool
    @ViewBuilder let content: (Date) -> Content

    #if PERF_HARNESS
    /// `-beatApart YES`: each on its own clock, as before (to compare).
    private static var apart: Bool { UserDefaults.standard.bool(forKey: "beatApart") }
    #endif

    var body: some View {
        #if PERF_HARNESS
        if Self.apart {
            TimelineView(.animation(minimumInterval: interval, paused: paused)) { ctx in
                let _ = PerfProbe.count("drop frame")
                content(ctx.date)
            }
        } else {
            TimelineView(SharedBeat(interval: interval, paused: paused)) { ctx in
                let _ = PerfProbe.count("drop frame")
                content(ctx.date)
            }
        }
        #else
        TimelineView(SharedBeat(interval: interval, paused: paused)) { content($0.date) }
        #endif
    }
}

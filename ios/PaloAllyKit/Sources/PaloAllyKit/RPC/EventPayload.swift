import Foundation

/// The payload of the events that come often or carry a lot (the whole list
/// of agents on every step one takes, a conversation's messages), decoded
/// before the event reaches the store: decoding is most of what such an event
/// costs, and on the main thread it competed with typing and scrolling. Any
/// other event is decoded where it's applied.
enum EventPayload: Sendable {
    case message(ChatMessage)
    case pals(PalsUpdate)
    case sessions(SessionsUpdate)
    case task(AllyTask)
    case status(HostStatus)
    /// Its shape isn't what the event should carry: it's ignored.
    case unreadable
    /// Not one of these.
    case other

    init(event name: String, data: JSONValue) {
        switch name {
        case RPCEventName.chatMessage:
            self = (try? data.decode(ChatMessage.self)).map(Self.message) ?? .unreadable
        case RPCEventName.palsUpdated:
            self = .pals(PalsUpdate(json: data))
        case RPCEventName.sessionsUpdated:
            self = .sessions(SessionsUpdate(json: data))
        case RPCEventName.taskUpdated:
            self = (try? data.decode(AllyTask.self)).map(Self.task) ?? .unreadable
        case RPCEventName.status:
            self = (try? (data["status"] ?? data).decode(HostStatus.self)).map(Self.status) ?? .unreadable
        default:
            self = .other
        }
    }
}

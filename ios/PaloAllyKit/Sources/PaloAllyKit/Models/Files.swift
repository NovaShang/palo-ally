import Foundation

// Files on the computer, read-only (docs/files-prd.md): a Pal's project
// folder, the assistant's home (its working folder and artifacts), and
// folders the owner opened from the preview pane.

/// Whose files: `{kind:"pal", id}`, `{kind:"palo"}`, `{kind:"home"}`,
/// `{kind:"folder", id}`, or `{kind:"root"}` (any absolute path).
public struct FileScope: Codable, Sendable, Hashable {
    public enum Kind: String, Codable, Sendable { case pal, palo, home, folder, artifact, root }
    public var kind: Kind
    public var id: String?

    public init(kind: Kind, id: String? = nil) { self.kind = kind; self.id = kind == .pal || kind == .folder || kind == .artifact ? id : nil }
    public static let palo = FileScope(kind: .palo)
    /// The owner's home folder on the computer (its dot files hidden unless asked for).
    public static let home = FileScope(kind: .home)
    public static func pal(_ id: String) -> FileScope { FileScope(kind: .pal, id: id) }
    public static func folder(_ id: String) -> FileScope { FileScope(kind: .folder, id: id) }
    /// An item of 成果 that is a folder on the computer, by its id.
    public static func artifact(_ id: String) -> FileScope { FileScope(kind: .artifact, id: id) }
    /// The whole disk, by absolute path: a right-pane preview tab's file.
    public static let root = FileScope(kind: .root)
}

/// One child of a folder.
public struct FileEntry: Codable, Sendable, Hashable, Identifiable {
    public enum Kind: String, Codable, Sendable { case file, dir }
    public var name: String
    public var kind: Kind
    public var size: Int64
    public var mtime: Int64
    public var id: String { name }
    public var isDir: Bool { kind == .dir }

    public init(name: String, kind: Kind, size: Int64 = 0, mtime: Int64 = 0) {
        self.name = name; self.kind = kind; self.size = size; self.mtime = mtime
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        name = l.string("name", or: "")
        kind = Kind(rawValue: l.string("kind", or: "file")) ?? .file
        size = l.int64("size", or: 0)
        mtime = l.millis("mtime", or: 0)
    }
}

/// `files.list {scope, path?, showHidden?}`.
public struct FilesListParams: Codable, Sendable {
    public var scope: FileScope
    public var path: String
    public var showHidden: Bool?
    public init(scope: FileScope, path: String = "", showHidden: Bool? = nil) {
        self.scope = scope; self.path = path; self.showHidden = showHidden
    }
}

/// `files.list → {root, path, entries, truncated}`: `root` is the scope's
/// folder on the computer, `path` the listed folder relative to it.
public struct FilesListResult: Codable, Sendable {
    public var root: String
    public var path: String
    public var entries: [FileEntry]
    public var truncated: Bool

    public init(root: String, path: String, entries: [FileEntry], truncated: Bool = false) {
        self.root = root; self.path = path; self.entries = entries; self.truncated = truncated
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        root = l.string("root", or: "")
        path = l.string("path", or: "")
        entries = l.array(FileEntry.self, "entries", or: [])
        truncated = l.bool("truncated", or: false)
    }
}

/// `files.read {scope, path, offset?, length?, stream?}`.
public struct FilesReadParams: Codable, Sendable {
    public var scope: FileScope
    public var path: String
    public var offset: Int64
    public var length: Int64
    /// Download it to the device: serve it in chunks (up to 1 MiB) at any
    /// size instead of giving its size only past 5 MB. Omitted unless true.
    public var stream: Bool?
    public init(scope: FileScope, path: String, offset: Int64 = 0, length: Int64 = ArtifactChunk.maxChunk, stream: Bool? = nil) {
        self.scope = scope; self.path = path; self.offset = offset; self.length = length; self.stream = stream
    }
}

/// `files.read → {data, size, mime, eof, tooLarge?, version?}`: a chunk like
/// `artifact.read`'s; over 5 MB only the size (`tooLarge`). `version` (the
/// file's mtime and size; nil from hosts before `files.write`): what an
/// edit is saved over.
public struct FileChunk: Decodable, Sendable {
    public var data: Data
    public var size: Int64
    public var mime: String
    public var eof: Bool
    public var tooLarge: Bool
    public var version: String?
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        data = Data(base64Encoded: l.string("data", or: ""), options: .ignoreUnknownCharacters) ?? Data()
        size = l.int64("size", or: 0)
        mime = l.string("mime", or: "application/octet-stream")
        eof = l.bool("eof", or: true)
        tooLarge = l.bool("tooLarge") ?? false
        version = l.string("version")
    }
    /// What the host sends whole (docs/files-prd.md: 5 MB).
    public static let maxFile: Int64 = 5 * 1024 * 1024
}

/// `files.write {scope, path, content, baseVersion}`: a text file edited in
/// the app, saved whole, only over the version it was read at.
public struct FilesWriteParams: Codable, Sendable {
    public var scope: FileScope
    public var path: String
    public var content: String
    public var baseVersion: String
    public init(scope: FileScope, path: String, content: String, baseVersion: String) {
        self.scope = scope; self.path = path; self.content = content; self.baseVersion = baseVersion
    }
    /// What the editor opens and saves (the host refuses more).
    public static let maxBytes = 1024 * 1024
}

/// `files.write → {version, size, mtime, conflict?}`: saved, its new version;
/// `conflict`: it changed on the computer since it was read, nothing was
/// written, `version` is the one on disk now.
public struct FilesWriteResult: Decodable, Sendable {
    public var version: String
    public var size: Int64
    public var mtime: Int64
    public var conflict: Bool

    public init(version: String, size: Int64, mtime: Int64, conflict: Bool = false) {
        self.version = version; self.size = size; self.mtime = mtime; self.conflict = conflict
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        version = l.string("version", or: "")
        size = l.int64("size", or: 0)
        mtime = l.millis("mtime", or: 0)
        conflict = l.bool("conflict") ?? false
    }
}

/// A save refused: the file changed on the computer since it was read.
/// `version`: the one on disk now (saved over it, the owner's copy wins).
public struct FileWriteConflict: Error, Sendable, Equatable {
    public var version: String
    public init(version: String) { self.version = version }
}

/// The computer wouldn't send the file (`files.read` with `stream` still
/// said `tooLarge`: a PaloAlly there from before downloads of any size).
/// `size` is the file's.
public struct FileStreamTooLarge: Error, Sendable, Equatable {
    public var size: Int64
    public init(size: Int64) { self.size = size }
}

/// `files.search {scope, query, limit?}`.
public struct FilesSearchParams: Codable, Sendable {
    public var scope: FileScope
    public var query: String
    public var limit: Int?
    public init(scope: FileScope, query: String, limit: Int? = nil) { self.scope = scope; self.query = query; self.limit = limit }
}

/// One search hit, relative to the scope's folder.
public struct FileMatch: Codable, Sendable, Hashable, Identifiable {
    public var path: String
    public var kind: FileEntry.Kind
    public var id: String { path }
    public var name: String { (path as NSString).lastPathComponent }
    public init(path: String, kind: FileEntry.Kind) { self.path = path; self.kind = kind }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        path = l.string("path", or: "")
        kind = FileEntry.Kind(rawValue: l.string("kind", or: "file")) ?? .file
    }
}

/// `files.search → {matches, partial}`.
public struct FilesSearchResult: Codable, Sendable {
    public var matches: [FileMatch]
    public var partial: Bool
    public init(matches: [FileMatch], partial: Bool = false) { self.matches = matches; self.partial = partial }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        matches = l.array(FileMatch.self, "matches", or: [])
        partial = l.bool("partial", or: false)
    }
}

/// `files.resolve {scope, paths}`: the paths found in a reply.
public struct FilesResolveParams: Codable, Sendable {
    public var scope: FileScope
    public var paths: [String]
    public init(scope: FileScope, paths: [String]) { self.scope = scope; self.paths = paths }
}

/// A path from a reply that is a file the owner can open.
public struct ResolvedFile: Codable, Sendable, Hashable {
    /// As written in the reply.
    public var text: String
    /// Relative to the scope's folder.
    public var path: String
    /// Its absolute path on the computer (nil from hosts before it was sent).
    public var abs: String?
    public var size: Int64
    public init(text: String, path: String, abs: String? = nil, size: Int64) { self.text = text; self.path = path; self.abs = abs; self.size = size }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        text = l.string("text", or: "")
        path = l.string("path", or: "")
        abs = l.string("abs")
        size = l.int64("size", or: 0)
    }
}

/// `files.resolve → {files, unchecked?}`: only the ones that resolved, and
/// the ones the computer didn't get to (its time for looking deeper ran
/// out): those may be files, and are asked about again.
public struct FilesResolveResult: Codable, Sendable {
    public var files: [ResolvedFile]
    public var unchecked: [String]
    public init(files: [ResolvedFile], unchecked: [String] = []) { self.files = files; self.unchecked = unchecked }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        files = l.array(ResolvedFile.self, "files", or: [])
        unchecked = l.array(String.self, "unchecked") ?? []
    }
}

/// What the computer has said about the paths in replies, per scope, for
/// the links (`files.resolve`): a file, not one, or not known yet. Only an
/// answer says "not a file": an ask that failed (offline, timed out) or a
/// path the computer didn't get to stays unknown, to be asked again, a few
/// times (then it is taken as not a file, so a reply can't ask forever).
public struct FileResolveCache: Sendable {
    public enum Lookup: Equatable, Sendable {
        case file(ResolvedFile)
        case missing
        case unknown
    }

    /// Asks a path may go unanswered (failed, or not got to) before it counts as not a file.
    public static let maxTries = 4

    private var known: [FileScope: [String: ResolvedFile?]] = [:]
    private var tries: [FileScope: [String: Int]] = [:]

    public init() {}

    public func lookup(_ scope: FileScope, _ path: String) -> Lookup {
        guard let entry = known[scope]?[path] else { return .unknown }
        return entry.map(Lookup.file) ?? .missing
    }

    /// Of `paths`, the ones to ask about: not known yet, each once.
    public func unknown(_ scope: FileScope, _ paths: [String]) -> [String] {
        var seen = Set<String>()
        return paths.filter { known[scope]?[$0] == nil && seen.insert($0).inserted }
    }

    /// The computer's answer about `asked`.
    public mutating func answered(_ scope: FileScope, asked: [String], _ result: FilesResolveResult) {
        let unchecked = Set(result.unchecked)
        var table = known[scope] ?? [:]
        for p in asked where !unchecked.contains(p) { table[p] = .some(nil) }
        for f in result.files { table[f.text] = f }
        known[scope] = table
        unanswered(scope, result.unchecked.filter { table[$0] == nil })
        for p in asked where !unchecked.contains(p) { tries[scope]?[p] = nil }
    }

    /// The ask about `asked` failed: nothing learned.
    public mutating func failed(_ scope: FileScope, asked: [String]) {
        unanswered(scope, asked.filter { known[scope]?[$0] == nil })
    }

    private mutating func unanswered(_ scope: FileScope, _ paths: [String]) {
        for p in paths {
            let n = (tries[scope]?[p] ?? 0) + 1
            if n >= Self.maxTries {
                known[scope, default: [:]][p] = .some(nil)
                tries[scope]?[p] = nil
            } else {
                tries[scope, default: [:]][p] = n
            }
        }
    }
}

/// A folder the owner opened from the preview pane (「打开文件夹…」).
public struct OwnerFolder: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var path: String
    public var name: String
    public var addedAt: Int64
    public init(id: String, path: String, name: String, addedAt: Int64) {
        self.id = id; self.path = path; self.name = name; self.addedAt = addedAt
    }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        id = l.string("id", or: "")
        path = l.string("path", or: "")
        name = l.string("name", or: "")
        addedAt = l.millis("addedAt", or: 0)
    }
}

/// `files.folders.list → {folders}`.
public struct OwnerFoldersResult: Codable, Sendable {
    public var folders: [OwnerFolder]
    public init(folders: [OwnerFolder]) { self.folders = folders }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        folders = l.array(OwnerFolder.self, "folders", or: [])
    }
}

/// `files.folders.add → {folder}`.
public struct OwnerFolderResult: Codable, Sendable {
    public var folder: OwnerFolder
    public init(folder: OwnerFolder) { self.folder = folder }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        folder = l.decode(OwnerFolder.self, "folder", or: OwnerFolder(id: "", path: "", name: "", addedAt: 0))
    }
}

/// `files.folders.browse {path?, showHidden?}`: one level of the computer's
/// folders, to pick one (starts at the home folder).
public struct FolderBrowseParams: Codable, Sendable {
    public var path: String?
    public var showHidden: Bool?
    public init(path: String? = nil, showHidden: Bool? = nil) { self.path = path; self.showHidden = showHidden }
}

/// `files.folders.browse → {path, parent, entries, truncated}` (folders only;
/// `parent` nil at `/`).
public struct FolderBrowseResult: Codable, Sendable {
    public var path: String
    public var parent: String?
    public var entries: [FileEntry]
    public var truncated: Bool
    public init(path: String, parent: String?, entries: [FileEntry], truncated: Bool = false) {
        self.path = path; self.parent = parent; self.entries = entries; self.truncated = truncated
    }
    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        path = l.string("path", or: "")
        parent = l.string("parent")
        entries = l.array(FileEntry.self, "entries", or: [])
        truncated = l.bool("truncated", or: false)
    }
}

/// `files.folders.add {path}`.
public struct FolderAddParams: Codable, Sendable {
    public var path: String
    public init(path: String) { self.path = path }
}

/// `files.folders.remove {id}`.
public struct FolderRemoveParams: Codable, Sendable {
    public var id: String
    public init(id: String) { self.id = id }
}

/// `files.watch {scope, path}` / `files.unwatch {scope, path}`: a preview on
/// screen follows its file (renewed while shown; it lapses otherwise).
public struct FilesWatchParams: Codable, Sendable, Hashable {
    public var scope: FileScope
    public var path: String
    public init(scope: FileScope, path: String) { self.scope = scope; self.path = path }
}

/// `files.watch → {size, mtime, lease}`: the file now, and how long (ms) the
/// watch lives without a renewal.
public struct FilesWatchResult: Decodable, Sendable {
    public var size: Int64
    public var mtime: Int64
    public var lease: Int64

    public init(size: Int64, mtime: Int64, lease: Int64) { self.size = size; self.mtime = mtime; self.lease = lease }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        size = l.int64("size", or: 0)
        mtime = l.millis("mtime", or: 0)
        lease = l.int64("lease", or: 90_000)
    }
}

/// `files.changed {scope, path, size, mtime, gone?}`: a watched file changed
/// on disk (scope and path as the app gave them); `gone`: deleted or moved away.
public struct FileChanged: Decodable, Sendable, Hashable {
    public var scope: FileScope
    public var path: String
    public var size: Int64
    public var mtime: Int64
    public var gone: Bool

    public init(scope: FileScope, path: String, size: Int64, mtime: Int64, gone: Bool = false) {
        self.scope = scope; self.path = path; self.size = size; self.mtime = mtime; self.gone = gone
    }

    public init(from decoder: Decoder) throws {
        let l = try Lenient(decoder)
        scope = l.decode(FileScope.self, "scope", or: .root)
        path = l.string("path", or: "")
        size = l.int64("size", or: 0)
        mtime = l.millis("mtime", or: 0)
        gone = l.bool("gone") ?? false
    }
}

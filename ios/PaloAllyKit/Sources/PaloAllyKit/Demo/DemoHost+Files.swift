import Foundation

/// Files on the computer in the demo (docs/files-prd.md): every Pal's folder
/// is a small made-up website project, the assistant's home has its core
/// files and an artifact, and the computer's folders (to open from the
/// preview pane) are a home folder with a few projects. As the host: `.git`
/// and `node_modules` hidden until asked, nothing outside a scope, files over
/// 5 MB give their size only.
extension DemoHost {
    /// A made-up file: its text, or just a size (too big to read).
    struct DemoFile {
        var data: Data
        var size: Int64
        init(_ text: String) { data = Data(text.utf8); size = Int64(data.count) }
        init(data: Data) { self.data = data; size = Int64(data.count) }
        init(size: Int64) { data = Data(); self.size = size }
    }

    static let demoHome = "/Users/demo"
    static let hiddenNames: Set<String> = [".git", "node_modules", ".build", "DerivedData", ".DS_Store"]

    /// A 1×1 PNG (the README's picture).
    static let demoPNG = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==")!

    /// A small made-up picture, an SVG (so it is crisp and visible in a shot).
    static func demoSVG(_ label: String, _ color: String) -> Data {
        Data("""
        <svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160">\
        <rect width="320" height="160" rx="16" fill="\(color)"/>\
        <text x="160" y="88" font-family="sans-serif" font-size="28" fill="white" text-anchor="middle">\(label)</text></svg>
        """.utf8)
    }

    /// A real PDF over 5 MB (pages of incompressible pictures), to demo a big
    /// file downloading with progress and opening.
    static let bigDemoPDF: Data = DemoHost.demoHeavyPDF(megabytes: 6, title: "大文件示例")

    /// `-demoAddFiles "<path>|<path>"`: files from this Mac, under docs/ in
    /// the demo project (a real .docx, a video, to try their previews).
    static let addedFiles: [String: DemoFile] = {
        guard let list = UserDefaults.standard.string(forKey: "demoAddFiles") else { return [:] }
        var out: [String: DemoFile] = [:]
        for path in list.split(separator: "|").map(String.init) {
            guard let data = try? Data(contentsOf: URL(fileURLWithPath: path), options: .mappedIfSafe) else { continue }
            out["docs/" + (path as NSString).lastPathComponent] = DemoFile(data: data)
        }
        return out
    }()

    /// A Pal's project (any Pal's: the demo has one kind).
    static let projectFiles: [String: DemoFile] = baseProjectFiles.merging(addedFiles) { _, added in added }
    private static let baseProjectFiles: [String: DemoFile] = [
        "README.md": DemoFile("""
        # 网站

        个人网站，列表页和详情页都在 `src/pages/` 里。

        - 列表页：`src/pages/ListPage.tsx`
        - 数据：`src/hooks/useItems.ts`
        - 设计稿：`notes/设计/列表页.md`

        ![首页示意](docs/preview.svg)

        ## 本地运行

        ```sh
        npm install
        npm run dev
        ```

        ![首页](docs/home.png)
        """),
        "package.json": DemoFile("{\n  \"name\": \"site\",\n  \"private\": true,\n  \"scripts\": { \"dev\": \"vite\", \"build\": \"vite build\" }\n}\n"),
        ".gitignore": DemoFile("node_modules\ndist\n"),
        "docs/验收报告.pdf": DemoFile(data: DemoHost.demoPDF(pages: 6)),
        "src/app.ts": DemoFile("import { createRoot } from \"react-dom/client\";\nimport { App } from \"./App\";\n\ncreateRoot(document.getElementById(\"root\")!).render(<App />);\n"),
        "src/pages/ListPage.tsx": DemoFile("""
        import { useItems } from "../hooks/useItems";

        // 列表页：默认最新的在前，表头可以按日期排序。
        export function ListPage() {
          const { items, sortByDate } = useItems();
          return (
            <table>
              <thead>
                <tr><th onClick={sortByDate}>日期</th><th>标题</th></tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}><td>{it.updatedAt}</td><td>{it.title}</td></tr>
                ))}
              </tbody>
            </table>
          );
        }
        """),
        "src/pages/DetailPage.tsx": DemoFile("export function DetailPage() {\n  return <article />;\n}\n"),
        "src/hooks/useItems.ts": DemoFile("""
        export function useItems() {
          const items = load().sort((a, b) => b.updatedAt - a.updatedAt);
          return { items, sortByDate: () => items.reverse() };
        }
        """),
        "notes/设计/列表页.md": DemoFile("# 列表页\n\n- 间距用 8 的倍数\n- 标题 17pt，日期 13pt 灰色\n\n![草图](sketch.svg)\n\n![缺图](gone.png)\n"),
        "notes/设计/sketch.svg": DemoFile(data: DemoHost.demoSVG("列表页草图", "#5B7FE0")),
        "docs/preview.svg": DemoFile(data: DemoHost.demoSVG("首页示意", "#3FA37A")),
        "docs/home.png": DemoFile(data: DemoHost.demoPNG),
        "docs/intro.mov": DemoFile(size: 48 * 1024 * 1024),
        "docs/大文件示例.pdf": DemoFile(data: DemoHost.bigDemoPDF),
        ".git/HEAD": DemoFile("ref: refs/heads/main\n"),
        "node_modules/react/index.js": DemoFile("module.exports = {};\n"),
    ]

    /// The assistant's home.
    static let homeFiles: [String: DemoFile] = [
        "CLAUDE.md": DemoFile("# 助理\n\n你是主人的个人助理。\n"),
        "user.md": DemoFile("# 关于主人\n\n- 称呼：主人\n"),
        "soul.md": DemoFile("# 性格\n\n简洁、可靠。\n"),
        "artifacts/brief/brief.md": DemoFile("# 晨报\n\n- 今天没什么要你处理的\n"),
    ]

    /// The owner's home folder (Palo's 文件 → 用户目录).
    static let ownerHomeFiles: [String: DemoFile] = [
        "Documents/notes/读书笔记.md": DemoFile("# 读书笔记\n\n- 《设计心理学》\n"),
        "Documents/报销/十月发票.pdf": DemoFile("%PDF-1.4 demo"),
        "code/site/README.md": DemoFile("# Site\n"),
        "code/blog/README.md": DemoFile("# Blog\n"),
        "Desktop/待办.txt": DemoFile("买菜\n交水电费\n"),
        "Documents/My Notes/周报 v2.md": DemoFile("# 周报\n\n- 文件名里有空格\n"),
        "Pictures/README.txt": DemoFile("照片在这里\n"),
    ]

    /// The computer's folders, for 打开文件夹… (folders only).
    static let computerFolders: [String] = [
        "code/site/src", "code/site/docs", "code/blog", "code/app", "Documents/notes", "Documents/报销", "Pictures", "Desktop",
    ]

    /// A scope's folder and files.
    func filesScope(_ p: JSONValue?) throws -> (root: String, files: [String: DemoFile]) {
        let kind = p?["kind"]?.stringValue ?? ""
        let id = p?["id"]?.stringValue ?? ""
        switch kind {
        case "palo": return ("\(Self.demoHome)/.paloally/home", Self.homeFiles)
        case "home": return (Self.demoHome, Self.ownerHomeFiles)
        case "pal":
            guard let pal = pals.first(where: { $0.id == id }) else { throw DemoError(message: "没有这个文件夹") }
            return (pal.cwd, Self.projectFiles)
        case "folder":
            guard let f = ownerFolders.first(where: { $0.id == id }) else { throw DemoError(message: "没有这个文件夹") }
            return (f.path, Self.projectFiles)
        case "artifact":
            guard artifacts.contains(where: { $0.id == id }) else { throw DemoError(message: "没有这个文件夹") }
            let prefix = id + "/"
            return ("\(Self.artifactsRoot)/\(id)", Dictionary(uniqueKeysWithValues: files.filter { $0.key.hasPrefix(prefix) }
                .map { (String($0.key.dropFirst(prefix.count)), DemoFile(data: $0.value)) }))
        default: throw DemoError(message: "没有这个文件夹")
        }
    }

    /// The whole disk (`{kind:"root"}`, a preview tab's absolute path): the
    /// made-up folder deepest above it.
    func diskScope(_ path: String) -> (root: String, files: [String: DemoFile]) {
        let roots: [(String, [String: DemoFile])] = [("\(Self.demoHome)/.paloally/home", Self.homeFiles), (Self.demoHome, Self.ownerHomeFiles),
                                                     (Self.artifactsRoot, files.mapValues { DemoFile(data: $0) })]
            + pals.map { ($0.cwd, Self.projectFiles) } + ownerFolders.map { ($0.path, Self.projectFiles) }
        let inside = roots.filter { !$0.0.isEmpty && path.hasPrefix($0.0 + "/") }
        return inside.max { $0.0.count < $1.0.count } ?? ("/", [:])
    }

    /// The file a `files.read`/`files.watch` names: its path in its scope,
    /// its content now (the demo's edit, if any), and its absolute path.
    func demoFile(_ p: JSONValue) throws -> (path: String, file: DemoFile, abs: String) {
        let (root, files) = p["scope"]?["kind"]?.stringValue == "root"
            ? diskScope(p["path"]?.stringValue ?? "") : try filesScope(p["scope"])
        guard let path = Self.normalize(p["path"]?.stringValue ?? "", root: root), let file = files[path] else {
            throw DemoError(message: "找不到这个文件，或者它不在能看的范围里")
        }
        let abs = Self.absPath(root, path)
        return (path, editedFiles[abs]?.file ?? file, abs)
    }

    /// A file's version as the host gives it (mtime in ms and size).
    func demoVersion(_ file: DemoFile, abs: String) -> String {
        "\(editedFiles[abs]?.mtime ?? Self.demoFilesTime):\(file.size)"
    }

    /// When the made-up files were last changed (two hours before the demo began; steady, like a real disk's).
    static let demoFilesTime = Date().epochMillis - 7_200_000

    static func absPath(_ root: String, _ path: String) -> String {
        root.hasSuffix("/") ? root + path : root + "/" + path
    }

    static var noFileWatch: Bool { UserDefaults.standard.bool(forKey: "demoNoFileWatch") }

    static func watchKey(_ p: JSONValue) -> String {
        "\(p["scope"]?["kind"]?.stringValue ?? "")|\(p["scope"]?["id"]?.stringValue ?? "")|\(p["path"]?.stringValue ?? "")"
    }

    /// `-demoFileEditAfter <seconds>`: that long after the first files.watch,
    /// every watched file gets a line added at its end (and a newer mtime),
    /// and `files.changed` says so, as the host's watch would.
    func scheduleDemoFileEdit() {
        let after = UserDefaults.standard.double(forKey: "demoFileEditAfter")
        guard after > 0, !fileEditScheduled else { return }
        fileEditScheduled = true
        Task {
            try? await Task.sleep(for: .seconds(after))
            editWatchedDemoFiles()
        }
    }

    private func editWatchedDemoFiles() {
        for w in watchedFiles.values {
            guard let abs = w["abs"]?.stringValue, let current = try? demoFile(w) else { continue }
            var text = String(decoding: current.file.data, as: UTF8.self)
            text += "\n## 刚改的\n\n这一段是演示里文件在主机上被改了以后自己出现的。\n"
            let mtime = Date().epochMillis
            editedFiles[abs] = (DemoFile(text), mtime)
            guard !Self.noFileWatch else { continue }
            let size = Int64(Data(text.utf8).count)
            emit(RPCEventName.filesChanged, JSONValue.object(["scope": w["scope"] ?? .null, "path": w["path"] ?? .null,
                                                              "size": .number(Double(size)), "mtime": .number(Double(mtime))]))
        }
    }

    /// The `files.*` methods; nil for any other.
    func dispatchFiles(_ method: String, _ p: JSONValue) throws -> JSONValue? {
        switch method {
        case RPCMethod.filesList:
            let (root, files) = p["scope"]?["kind"]?.stringValue == "root"
                ? diskScope((p["path"]?.stringValue ?? "") + "/") : try filesScope(p["scope"])
            let dir = Self.normalize(p["path"]?.stringValue ?? "", root: root)
            guard let dir, dir.isEmpty || Self.isDir(dir, in: files) else { throw DemoError(message: "找不到这个文件，或者它不在能看的范围里") }
            let hidden = p["showHidden"]?.boolValue == true
            var entries: [String: FileEntry] = [:]
            for (path, file) in files {
                guard dir.isEmpty || path.hasPrefix(dir + "/") else { continue }
                let rest = dir.isEmpty ? path : String(path.dropFirst(dir.count + 1))
                let parts = rest.split(separator: "/", maxSplits: 1).map(String.init)
                guard let name = parts.first, hidden || !Self.hiddenNames.contains(name) else { continue }
                entries[name] = parts.count > 1
                    ? FileEntry(name: name, kind: .dir, size: 0, mtime: Date().epochMillis - 3_600_000)
                    : FileEntry(name: name, kind: .file, size: editedFiles[Self.absPath(root, path)]?.file.size ?? file.size,
                                mtime: editedFiles[Self.absPath(root, path)]?.mtime ?? Self.demoFilesTime)
            }
            return try .from(FilesListResult(root: root, path: dir, entries: Self.sorted(Array(entries.values))))
        case RPCMethod.filesRead:
            let (path, file, abs) = try demoFile(p)
            // `-demoNoFileWatch`: a host from before files.watch; the edit still comes.
            if Self.noFileWatch, (p["offset"]?.doubleValue ?? 0) == 0, path.hasSuffix(".md") {
                watchedFiles[Self.watchKey(p)] = ["scope": p["scope"] ?? .null, "path": p["path"] ?? .null, "abs": .string(abs)]
                scheduleDemoFileEdit()
            }
            let mime = DemoHost.mime(for: path)
            let version = JSONValue.string(demoVersion(file, abs: abs))
            // Downloaded to the device (`stream`): any size, up to 1 MiB a chunk.
            let stream = p["stream"]?.boolValue == true
            if !stream, file.size > FileChunk.maxFile {
                return ["data": "", "size": .number(Double(file.size)), "mime": .string(mime), "eof": true, "tooLarge": true, "version": version]
            }
            let cap = Int(stream ? ArtifactChunk.maxStreamChunk : ArtifactChunk.maxChunk)
            let length = min(max(1, Int(p["length"]?.doubleValue ?? Double(cap))), cap)
            let offset = min(Int(p["offset"]?.doubleValue ?? 0), Int(file.size))
            let end = min(Int(file.size), offset + length)
            // A file known by its size only (a video): zeros of that size.
            let bytes = file.data.isEmpty ? Data(count: end - offset) : file.data.subdata(in: offset..<end)
            return ["data": .string(bytes.base64EncodedString()), "size": .number(Double(file.size)),
                    "mime": .string(mime), "eof": .bool(end >= Int(file.size)), "version": version]
        // The editor saving: kept for the demo's run, over the version read
        // only (an edit from -demoFileEditAfter meanwhile is a conflict).
        case RPCMethod.filesWrite:
            let (_, file, abs) = try demoFile(p)
            let text = p["content"]?.stringValue ?? ""
            guard Data(text.utf8).count <= FilesWriteParams.maxBytes else { throw DemoError(message: "超过 1 MB 的文件不能在这里改") }
            let now = demoVersion(file, abs: abs)
            guard p["baseVersion"]?.stringValue == now else {
                return ["version": .string(now), "size": .number(Double(file.size)),
                        "mtime": .number(Double(editedFiles[abs]?.mtime ?? Self.demoFilesTime)), "conflict": true]
            }
            // Never the same millisecond as the version it replaces.
            let mtime = max(Date().epochMillis, (editedFiles[abs]?.mtime ?? Self.demoFilesTime) + 1)
            let saved = DemoFile(text)
            editedFiles[abs] = (saved, mtime)
            for w in watchedFiles.values where w["abs"]?.stringValue == abs && !Self.noFileWatch {
                emit(RPCEventName.filesChanged, JSONValue.object(["scope": w["scope"] ?? .null, "path": w["path"] ?? .null,
                                                                  "size": .number(Double(saved.size)), "mtime": .number(Double(mtime))]))
            }
            return ["version": .string(demoVersion(saved, abs: abs)), "size": .number(Double(saved.size)), "mtime": .number(Double(mtime))]
        case RPCMethod.filesWatch where !Self.noFileWatch:
            let (_, file, abs) = try demoFile(p)
            watchedFiles[Self.watchKey(p)] = ["scope": p["scope"] ?? .null, "path": p["path"] ?? .null, "abs": .string(abs)]
            scheduleDemoFileEdit()
            return ["size": .number(Double(file.size)), "mtime": .number(Double(editedFiles[abs]?.mtime ?? Self.demoFilesTime)),
                    "lease": 90_000]
        case RPCMethod.filesUnwatch where !Self.noFileWatch:
            watchedFiles[Self.watchKey(p)] = nil
            return ["ok": true]
        case RPCMethod.filesSearch:
            let (_, files) = try filesScope(p["scope"])
            let q = (p["query"]?.stringValue ?? "").trimmingCharacters(in: .whitespaces).lowercased()
            guard !q.isEmpty else { return try .from(FilesSearchResult(matches: [])) }
            var all: [FileMatch] = []
            var dirs = Set<String>()
            for path in files.keys {
                let parts = path.split(separator: "/").map(String.init)
                guard !parts.contains(where: { Self.hiddenNames.contains($0) }) else { continue }
                for i in 1..<max(1, parts.count) { dirs.insert(parts[0..<i].joined(separator: "/")) }
                all.append(FileMatch(path: path, kind: .file))
            }
            all += dirs.map { FileMatch(path: $0, kind: .dir) }
            let hits = all.filter { (q.contains("/") ? $0.path : $0.name).lowercased().contains(q) }
                .sorted { a, b in
                    let ra = a.name.lowercased() == q ? 0 : a.name.lowercased().hasPrefix(q) ? 1 : 2
                    let rb = b.name.lowercased() == q ? 0 : b.name.lowercased().hasPrefix(q) ? 1 : 2
                    return (ra, a.kind == .file ? 0 : 1, a.path.count, a.path) < (rb, b.kind == .file ? 0 : 1, b.path.count, b.path)
                }
            return try .from(FilesSearchResult(matches: Array(hits.prefix(Int(p["limit"]?.doubleValue ?? 50)))))
        case RPCMethod.filesResolve:
            let (root, files) = try filesScope(p["scope"])
            var asked: [String] = []
            if case .array(let list)? = p["paths"] { asked = list.compactMap(\.stringValue) }
            if let one = p["text"]?.stringValue { asked.append(one) }
            // `-demoResolveFails 2`: the first two asks fail, as a dropped link would.
            if resolveFailures < UserDefaults.standard.integer(forKey: "demoResolveFails") {
                resolveFailures += 1
                debugLog("demo: files.resolve fails (\(resolveFailures))")
                throw DemoError(message: "连接断了")
            }
            var out: [ResolvedFile] = []
            for text in asked {
                var c = text.replacingOccurrences(of: #":\d+(:\d+)?$"#, with: "", options: .regularExpression)
                while c.hasPrefix("./") { c.removeFirst(2) }
                if c.hasPrefix("~/") { c = Self.demoHome + c.dropFirst(1) }
                // As the host: an absolute path outside the scope is any file on the disk.
                if c.hasPrefix("/"), Self.normalize(c, root: root) == nil {
                    let disk = diskScope(c)
                    if let rel = Self.normalize(c, root: disk.root), let f = disk.files[rel] {
                        out.append(ResolvedFile(text: text, path: c, abs: c, size: f.size))
                    }
                    continue
                }
                guard let rel = Self.normalize(c, root: root) else { continue }
                let hit = files[rel] != nil ? rel
                    : c.hasPrefix("/") ? nil
                    : files.keys.sorted().first { $0.hasSuffix("/" + rel) && !$0.split(separator: "/").contains { Self.hiddenNames.contains(String($0)) } }
                guard let hit, let f = files[hit] else { continue }
                out.append(ResolvedFile(text: text, path: hit, abs: root + "/" + hit, size: f.size))
            }
            return try .from(FilesResolveResult(files: out))
        case RPCMethod.filesFoldersList:
            return try .from(OwnerFoldersResult(folders: ownerFolders))
        case RPCMethod.filesFoldersBrowse:
            let raw = p["path"]?.stringValue ?? Self.demoHome
            let path = raw.hasPrefix("~") ? Self.demoHome + raw.dropFirst(1) : (raw.isEmpty ? Self.demoHome : raw)
            let clean = path.count > 1 && path.hasSuffix("/") ? String(path.dropLast()) : path
            var names = Set<String>()
            let all = ["/Users", Self.demoHome] + Self.computerFolders.flatMap { f -> [String] in
                let parts = f.split(separator: "/")
                return (1...parts.count).map { Self.demoHome + "/" + parts[0..<$0].joined(separator: "/") }
            }
            for f in all {
                let prefix = clean == "/" ? "/" : clean + "/"
                guard f.hasPrefix(prefix) else { continue }
                if let name = f.dropFirst(prefix.count).split(separator: "/").first { names.insert(String(name)) }
            }
            guard clean == "/" || all.contains(clean) else { throw DemoError(message: "找不到这个文件，或者它不在能看的范围里") }
            let parent = clean == "/" ? nil : ((clean as NSString).deletingLastPathComponent as String)
            let entries = names.sorted().map { FileEntry(name: $0, kind: .dir, size: 0, mtime: Date().epochMillis) }
            return try .from(FolderBrowseResult(path: clean, parent: parent, entries: entries))
        case RPCMethod.filesFoldersAdd:
            var path = p["path"]?.stringValue ?? ""
            if path.hasPrefix("~") { path = Self.demoHome + path.dropFirst(1) }
            guard path != "/", path != Self.demoHome, path != "/Users", path.hasPrefix(Self.demoHome + "/") else {
                throw DemoError(message: "选一个具体的文件夹，不能是整个磁盘、整个个人文件夹或 Palo 自己的文件夹")
            }
            if let had = ownerFolders.first(where: { $0.path == path }) { return ["folder": try .from(had)] }
            let folder = OwnerFolder(id: nextID("fld"), path: path, name: (path as NSString).lastPathComponent, addedAt: Date().epochMillis)
            ownerFolders.append(folder)
            return ["folder": try .from(folder)]
        case RPCMethod.filesFoldersRemove:
            let id = p["id"]?.stringValue ?? ""
            guard ownerFolders.contains(where: { $0.id == id }) else { throw DemoError(message: "没有这个文件夹") }
            ownerFolders.removeAll { $0.id == id }
            return ["ok": true]
        default:
            return nil
        }
    }

    /// `path` relative to the scope's root, or nil when it isn't inside it.
    static func normalize(_ path: String, root: String) -> String? {
        var p = path.trimmingCharacters(in: .whitespaces)
        if p.hasPrefix("/") {
            guard p == root || p.hasPrefix(root + "/") else { return nil }
            p = String(p.dropFirst(root.count))
        }
        var parts: [Substring] = []
        for piece in p.split(separator: "/") {
            switch piece {
            case "", ".": continue
            case "..": return nil
            default: parts.append(piece)
            }
        }
        return parts.joined(separator: "/")
    }

    static func isDir(_ path: String, in files: [String: DemoFile]) -> Bool {
        files.keys.contains { $0.hasPrefix(path + "/") }
    }

    /// Folders first, then by name (numbers in order).
    static func sorted(_ entries: [FileEntry]) -> [FileEntry] {
        entries.sorted { a, b in
            if a.kind != b.kind { return a.kind == .dir }
            return a.name.localizedStandardCompare(b.name) == .orderedAscending
        }
    }
}

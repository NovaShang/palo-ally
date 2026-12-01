import Foundation

// The demo host imitates a Claude Code host: what its harness can do (the
// capability descriptor hello carries) and the lists its model and agent
// pages offer, in this one place.
extension DemoHost {
    /// The demo's Claude Code models, as model.get lists them (the first is the default).
    static let claudeCodeModels: JSONValue = [
        ["value": "default", "displayName": "默认（推荐）", "description": "Opus 5.5", "efforts": ["low", "medium", "high", "xhigh", "max"]],
        ["value": "sonnet", "displayName": "Sonnet", "description": "Sonnet 5 · 日常够用", "efforts": ["low", "medium", "high", "xhigh", "max"]],
        ["value": "haiku", "displayName": "Haiku", "description": "Haiku 4.5 · 最快", "efforts": []],
    ]
    static let claudeCodeEfforts: JSONValue = ["low", "medium", "high", "xhigh", "max"]
    static let claudeCodeModes: [String] = ["default", "auto", "acceptEdits", "plan"]

    /// The descriptor, as the real host sends it (host/src/harness/claude/index.ts).
    static let claudeCode: JSONValue = [
        "id": "claude-code",
        "name": "Claude Code",
        "commandPrefix": "/",
        "login": ["kind": "oauth-code", "account": "Claude", "fromPhone": true],
        "models": claudeCodeModels,
        "efforts": claudeCodeEfforts,
        "permissionModes": .array(claudeCodeModes.map { .string($0) }),
        "labels": [:],
        "features": [
            "rewind": true, "restoreFiles": true, "compact": true, "autoCompact": true, "takeOverTerminal": true,
            "handBackToTerminal": true, "rename": true, "subagents": true, "backgroundTasks": true, "images": true, "files": true,
            "questions": ["multiSelect": true, "maxOptions": 4], "liveModelSwitch": true, "liveModeSwitch": true,
            "projectMemory": true, "globalHooks": true,
        ],
        "terminal": ["exitCommand": "/exit", "resumeCommand": "claude --resume {sessionId}", "newCommand": "claude"],
        "memory": ["projectFile": "CLAUDE.md"],
    ]

    /// Two more harnesses (`-demoHarnesses YES`): a host with Antigravity and DeepSeek Harness installed.
    static func other(id: String, name: String, models: [(String, String)], efforts: [String], modes: [String]) -> JSONValue {
        [
            "id": .string(id), "name": .string(name), "commandPrefix": "/",
            "login": ["kind": "none", "account": .string(name), "fromPhone": false],
            "models": .array(models.map { ["value": .string($0.0), "displayName": .string($0.1), "description": "", "efforts": .array(efforts.map { .string($0) })] }),
            "efforts": .array(efforts.map { .string($0) }),
            "permissionModes": .array(modes.map { .string($0) }),
            "labels": [:],
            "features": [
                "rewind": false, "restoreFiles": false, "compact": true, "autoCompact": true, "takeOverTerminal": false,
                "handBackToTerminal": false, "rename": false, "subagents": false, "backgroundTasks": false, "images": true, "files": true,
                "questions": ["multiSelect": true, "maxOptions": 6], "liveModelSwitch": true, "liveModeSwitch": true,
                "projectMemory": false, "globalHooks": false,
            ],
            "terminal": ["exitCommand": "", "resumeCommand": "", "newCommand": ""],
            "memory": ["projectFile": "AGENTS.md"],
        ]
    }
    static let antigravity = other(id: "antigravity", name: "Antigravity",
                                   models: [("gemini-4-neon", "Gemini 4 Neon"), ("gemini-4-carbon", "Gemini 4 Carbon"), ("gemini-4-hydrogen", "Gemini 4 Hydrogen")],
                                   efforts: ["low", "medium", "high", "xhigh"], modes: ["default", "accept-edits", "auto", "plan"])
    static let dsh = other(id: "dsh", name: "DeepSeek Harness",
                           models: [("deepseek-v4-pro", "DeepSeek V4 Pro"), ("deepseek-v4-flash", "DeepSeek V4 Flash")],
                           efforts: ["low", "medium", "high", "max"], modes: ["read-only", "workspace-write", "danger-full-access"])
    static let codex = other(id: "codex", name: "Codex",
                             models: [("gpt-5.6-sol", "GPT-5.6 Sol"), ("gpt-6.1-terra", "GPT-6.1 Terra"), ("gpt-6.1-sol", "GPT-6.1 Sol")],
                             efforts: ["low", "medium", "high", "xhigh"], modes: ["read-only", "workspace-write", "danger-full-access"])
}

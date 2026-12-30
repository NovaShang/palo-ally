# PaloAlly Web 桌面版 · 本地开发交接文档（HANDOFF）

> 本文档用于将云端会话无缝迁移到本地 Antigravity 继续开发。包含项目目标、硬性约束、已完成进度、剩余任务清单、本地运行命令与关键代码索引。

---

## 1. 项目目标与硬性约束

- **目标**：在 `web/` 目录构建与原生 PaloAlly 产品设计一致的**纯桌面端 Web 客户端**（不保留 Liquid Glass）。
- **视觉规范（Soft Minimal）**：
  - 严格禁用 `backdrop-filter: blur` / Liquid Glass；使用 5 档实色到透明的边缘渐隐替代模糊。
  - 全站统一使用官方 **shadcn/ui**（Radix UI + `cmdk` + `tw-animate-css`）原语，按钮与导航项统一为胶囊形态（`rounded-full`）。
  - 三层同心圆角：主视图 `28 / 20 / 15`，分屏面板 `28 / 18 / 14`。
  - 顶栏为全局单行三栏：左 `[Palo Logo][主机下拉][设置][侧栏切换]`、中当前工作区/agent/Palo 信息、右 4 个无底色高对比主题色激活图标（等你 / 成果 / 待办 / 文件）+ 新网页标签图标。
  - 右侧检查器在没有打开动态预览标签（文件/成果/网页）时，不显示内部标题头。
- **产品边界（明确不做）**：
  - 不修改 `host/` 和 `ios/`；不做 Apple/iOS/Swift 开发。
  - 不考虑移动端适配（桌面端专属）。
  - 忽略「好友 / Allies」（`ally.*`）。
  - 侧栏底部无 `+ 新建` 按钮。
  - 单标签页单主机：不同主机使用不同浏览器 Tab（支持 `?host=<daemonId>` / `?demo=1` / `?pair=<link>`），不做单页内多主机切换。
- **工程约定**：
  - 技术栈：React 19 + TypeScript + Vite 6 + `pnpm` + Tailwind CSS v4 + shadcn/ui + Zustand + `@noble/*` + Vitest (`jsdom`) + `react-markdown`/`remark-gfm`/`remark-math`/`rehype-katex`/`katex`/`shiki` + CodeMirror 6 + `@dnd-kit/*` + `qrcode`。
  - 每完成一个阶段仅提交 `web/`（不提交 `dist/`、`node_modules/`）。
  - 宽版 shadcn `DialogContent` 需显式传 `w-[calc(100%-2rem)] sm:max-w-[...]` 覆盖默认 `sm:max-w-lg`。

---

## 2. 当前进度总览

| 阶段 | 目标 | 状态 | 进度 |
| --- | --- | --- | --- |
| 阶段 1 | 基础架构与 Soft Minimal 桌面壳层（含边栏调宽与分屏交互） | ✅ 已完成并验收 | 8 / 8 |
| 阶段 2 | 对话核心体验、详情与记忆 | ✅ 已完成并验收 | 8 / 8 |
| 阶段 3 | 工作区收尾与右侧检查器深度能力 | ✅ 已完成并验收 | 7 / 7 |
| 阶段 4 | 真实 Host 联调、安全配对与认证 | ✅ 已完成并验收 | 5 / 5 |
| 阶段 5 | 体验打磨、国际化与上线交付 | ✅ 已完成并验收 | 5 / 5 |

### 已完成提交历史
- `af2917d` — Phase 1（1.1–1.8）：Soft Minimal 桌面壳层、shadcn/ui、左右边栏拖拽调宽、Mac 风格分屏拖拽布局与 100% 主题色渐隐边缘。
- `43c0aeb` — Phase 2A（2.1–2.3）：Markdown/GFM/Shiki/KaTeX + 文件链接、可折叠 `ToolStepsBlock`/Diff/转发徽章、统一 `PendingCard` 卡片体系。
- `e549bd9` — Phase 2B（2.4–2.6）：Composer 附件上传/粘贴/拖拽、引用回复、停止生成、排队/插队/撤回、`/` 斜杠命令补全、`NextUpBar`、回溯（Rewind）、历史分页、`⌘F` 对话搜索。
- `26bc9d4` — Phase 2C（2.7–2.8）：`AssistantDetailPopover`（身份/模型/压缩/定时巡检 CRUD/记录）、`PalDetailPopover`（重命名/费用/文件树/记忆/恢复命令/终端接管/访达/历史任务）、共享 `MemoryEditorDialog`。
- `6d1a7de` — Phase 3A（3.1–3.4）：窄屏分屏列折叠与切换胶囊、输入草稿 `localStorage` 持久化、布局写入节流、侧栏右键 `ContextMenu` 与拖拽排序/并排建工作区、收起态左边缘悬停浮出预览与顶栏「N 等你 · N 做完」状态汇总、新建/归档弹窗增强。
- `d923805` — 按旧 Mac 版 1:1 重构新建 agent / `FolderPicker` / `NewWorkspaceSheet`（无多余表单项、固定底部操作区、原地文件夹选择器、`⌘N` / `⌘⇧N`）。
- `de40e6d` — Phase 3B（3.5–3.7）：按上下文隔离并同步 `workbench.tabs.get/set` 的多动态标签与未保存关闭保护、保活 `WebTab` iframe、CodeMirror 6 在线编辑与 `files.write` 冲突检测及 `files.watch/unwatch`、Markdown/HTML/SVG 富预览、成果上下文筛选/分组/留存/移除确认、文件常用目录与 `+ 目录` 弹窗、`@dnd-kit` 待办排序/行内编辑/指派/5s 撤回 toast、等你上下文自动筛选。
- `dab2050` — Phase 4A（4.1–4.4）：真实 Host 直连/中转 E2E 传输层、配对流、设备邀请二维码、OAuth 登录与额度/主机更新 UI。
- `6dc2c09` — Phase 4.5：真实 `host/` + 本地 Mini-Relay 联调回归与视觉验收；新增 `src/protocol/wire.ts` 对齐真实 `host/` 分片 base64 `files.read`/`artifact.read`、`files.search` `matches`、`files.write` 冲突检测与强制覆盖、`workbench.tabs.set`/`workbench.updated` 过滤与元数据合并、以及 `backlog.updated`/`pending.updated`/`usage.updated`/`harness.updated` 事件格式；修复 `DialogContent`/`Tabs` 长链接水平溢出与冲突条「覆盖保存」按钮对比度。
- `d90e5fd` — Skip-Relay 直连模式（`host/` 新增 `GET /v1/direct/info`、`POST /v1/pair` + CORS、`startDaemon({ relay: false, direct: true })`、`paloally pair --direct [--host <ip>]`；`web/` 新增 `skipRelay` 直连重连、`PairingDialog` 双 Tab、`localRpcBridge.ts` 仅限 loopback 的 `~/.paloally/run/host.sock` 桥接 `?local=1`）。
- `f112541` — Phase 5A（5.1–5.2）：中英文国际化（`src/i18n/index.ts` 对接 `settings.language`，覆盖 TopBar/Sidebar/Settings/CommandPalette/ConnectionBanner/ShortcutsDialog/RightInspector）、完整设置项（对话字号 `compact`/`default`/`large`、`foldDays`、`maxAwake`、桌面通知开关）、浏览器 Notification 后台去重提醒与点击直达、标签页标题未读计数、以及全局快捷键（`⌘K`/`⌘B`/`⌘I`/`⌘N`/`⌘⇧N`/`⌘F`/`⌘,`/`⌘/`/`?`/`⌘1`–`⌘4`）与快捷键速查表。
- `2af04fe` — 对话滚动与分屏一致性修复：新增 `useStickToBottom`（双 `ResizeObserver`、切换/水合即刻贴底、上滚即刻脱离、加载更早消息保持偏移）与统一 `ConversationSurface`，单视图与分屏面板共享附件按钮与发送体验。
- `b41c0e5` — Phase 5.3：性能优化与按需分包；重构 `shikiHighlighter.ts` 为 `shiki/core` + `shiki/engine/javascript` + 16 种语言显式动态加载，懒加载 `CodeMirrorEditor`（及语言扩展）、KaTeX（`mathPlugins.ts`）、`DemoHost` 与 `qrcode`，配置 `vite.config.ts` `manualChunks`（主包 `2.16 MB → 496 kB`，`dist/assets` `15 MB → 4.8 MB`，零 >500kB 与循环分包警告）；`MessageList` 行级 `React.memo` 与渐进式窗口渲染（60 条/批）；`FilePreviewPane` / `DocumentPaneCard` 二进制、超限截断与大文件只读保护。
- `3b4ab40` — Phase 5.4：桌面端语音输入；新增 `useVoiceInput.ts`（Web Speech API 连续识别、临时转写、语言跟随、错误映射与卸载释放）与单测；`Composer.tsx` 主视图与分屏面板均接入同心圆角麦克风按钮与浮动 `voice-status-bar`。
- **本提交（Phase 5.5）**：新增 `web/e2e/desktop.spec.mjs`（`pnpm test:e2e`，覆盖 7 项桌面端核心流程，零 console/pageerror），补充 `web/README.md` 启动/连接/快捷键/语音/测试/部署文档并完成 `web/HANDOFF.md` 收尾。

---

## 3. 剩余任务清单

### 阶段 4（已完成 4.1–4.5）
- [x] **4.1 Direct WebSocket 传输层**：`RelayTransport` 支持 `local` / `lan` / `tailscale` 直连竞速、心跳、`online`/`offline` 监听、指数退避重连与断线状态条。
- [x] **4.2 Relay E2E 通道与设备配对流**：`storage.ts`、`pairing.ts`、`relayTransport.ts`（byte-exact 对齐 `host/src/proto/e2e.ts` 与 `Pairing.swift`）；`PairingDialog.tsx`、`DevicesDialog.tsx`（含 `pair.invite` SVG 二维码与轮询、`device.remove`/`device.unpair`）。
- [x] **4.3 真实连接 ↔ Demo 模式切换与主机下拉**：`?host=<daemonId>` / `?demo=1` / `?pair=<link>` URL 启动参数（每主机一 Tab）；`TopBar.tsx` 主机状态点、链路徽章、已保存主机新标签页打开、配对/重连/切回演示。
- [x] **4.4 认证、额度守卫与主机更新**：`AuthLoginDialog.tsx`、`ConnectionBanner.tsx`、`DevicesDialog.tsx` 额度与账号 Tab、`Sidebar.tsx` 底部额度/过期卡片、`SettingsDialog.tsx` 主机版本与检查更新。
- [x] **4.5 真实 `host/` 联调回归**：已通过本地 Mini-Relay + 真实 `startDaemon`（`direct.enabled: true`）+ Playwright `1440×900` 2x 全 7 项端到端回归（零 console/pageerror）：配对并升级「本机直连」、真实对话与 `Approval` 允许/拒绝、真实磁盘文件 CodeMirror 读写/外部变更提示/冲突与强制覆盖、真实待办 CRUD 落盘核对、断线自动重连与 `sinceSeq` 补齐（无重复）、`DevicesDialog`「这台」与真实 `pair.invite` SVG 二维码倒计时、Demo 深色模式 `检查主机更新` 与 `退出登录` → `auth-expired-banner` → `AuthLoginDialog` 授权码登录。

### 阶段 5：体验打磨、国际化与上线交付（5 / 5）
- [x] **5.1 中英文国际化（i18n）与完整设置项**：对接 `settings.language` 实现跟随系统 / 中文 / English 实时切换；补齐 `foldDays`、`maxAwake`、对话字号（`compact`/`default`/`large`）与桌面通知开关。
- [x] **5.2 桌面通知、未读提示与快捷键体系**：浏览器 Notification API（后台新阻塞审批/提问/agent 完成去重提醒并点击直达）、标签页标题未读数；完善全局快捷键（`⌘K`、`⌘B`、`⌘I`、`⌘N`、`⌘⇧N`、`⌘F`、`⌘,`、`⌘/`、`?`、`⌘1`–`⌘4`）与 `ShortcutsDialog` 快捷键速查表。
- [x] **5.3 性能优化与按需分包**：Shiki（`shiki/core`）、CodeMirror 6、KaTeX、`DemoHost`、`qrcode` 全部按需懒加载并配合 `manualChunks` 拆分，消除 Vite >500kB 与循环分包警告；`MessageList` 渐进式窗口渲染与 `FilePreviewPane` 二进制/截断/大文件只读保护。
- [x] **5.4 桌面端语音输入**：已接入浏览器 Web Speech API（`useVoiceInput.ts`），主视图与分屏面板均提供麦克风按钮、语言跟随、实时临时转写与错误提示。
- [x] **5.5 端到端测试套件与交付文档**：已新增 `web/e2e/desktop.spec.mjs`（`pnpm test:e2e` 7 项核心流程回归）、`web/README.md` 完整使用与部署文档，并通过只读 `?local=1` 本机守护进程冒烟验证。

---

## 4. 本地启动与验证命令

```bash
git pull origin main
cd web
pnpm install
pnpm dev            # 本地启动 http://localhost:5173

# 静态检查、单测、构建
pnpm typecheck
pnpm test           # 当前 11 files / 60 tests passed
pnpm build          # 零 >500kB warning，主包 ~496 kB (gzip ~138 kB)
pnpm test:e2e       # Playwright 桌面端 7 项核心流程 E2E 回归
rg -n "backdrop-blur|backdrop-filter" src/ || echo "NO_BACKDROP_FILTER"
```

---

## 5. 关键代码索引

- **协议与传输**：`web/src/protocol/`
  - `e2e.ts` / `e2e.test.ts` — 纯浏览器 `@noble/*` Ed25519 + X25519 + ChaCha20-Poly1305 E2E 层。
  - `storage.ts` — `localStorage` 持久化设备身份私钥、已配对主机列表、直连端点缓存、当前模式。
  - `pairing.ts` / `pairing.test.ts` — `paloally://pair?...` 解析、隧道签名 URL、直连地址排序、HTTP 配对客户端。
  - `relayTransport.ts` / `relayTransport.test.ts` — 直连竞速、中转回退、指数退避重连、安静期 relay→direct 升级探测、`online`/`offline` 监听。
  - `wire.ts` / `wire.test.ts` — 真实 `host/` 与 `DemoHost` 协议归一化（分片 base64 `files.read`/`artifact.read`、`files.search` `matches`/`hits`、`workbench.tabs` 过滤与合并、`backlog`/`pending`/`usage`/`harness` 事件兼容）。
  - `rpcClient.ts`、`transport.ts`、`types.ts` — JSON-RPC 客户端与协议类型（对齐 `host/src/rpc.ts`）。
- **状态与演示后端**：
  - `web/src/store/appStore.ts` — Zustand 主状态管理（含多模式启动、`performConnectSync`、60s `presence` 心跳、配对/认证/更新/文件/待办/工作区动作）。
  - `web/src/demo/demoHost.ts` — 内存演示主机（支持全部阶段 1–4 RPC 与事件）。
- **界面组件**：
  - `web/src/App.tsx`、`TopBar.tsx`、`Sidebar.tsx`、`MainSheet.tsx`、`WorkspaceSplitView.tsx`、`RightInspector.tsx`、`ShellResizeHandle.tsx`。
  - `web/src/components/ConnectionBanner.tsx`、`PairingDialog.tsx`、`AuthLoginDialog.tsx`、`DevicesDialog.tsx`、`SettingsDialog.tsx`、`CreateAgentDialog.tsx`、`ArchivedDialog.tsx`、`CommandPalette.tsx`、`MemoryEditorDialog.tsx`。
  - `web/src/components/inspector/` — `BacklogTab.tsx`、`CodeMirrorEditor.tsx`、`FilePreviewPane.tsx`、`FilesTab.tsx`、`LibraryTab.tsx`、`PendingTab.tsx`、`WebTabPane.tsx`。
  - `web/src/components/chat/`、`web/src/components/detail/`、`web/src/components/ui/`（官方 shadcn/ui）。
  - `web/src/styles/tokens.css`、`web/src/styles/index.css` — Soft Minimal 主题与 9 套配色。

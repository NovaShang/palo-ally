# PaloAlly Web（桌面端）

PaloAlly 的纯桌面端 Web 客户端，采用 **Soft Minimal** 视觉语言（严格零 `backdrop-filter` / Liquid Glass，使用 5 段实色到透明的边缘渐隐替代模糊）与官方 **shadcn/ui** 原语（Radix UI + `cmdk` + `tw-animate-css`）。

- 同心圆角：主视图 `28 / 20 / 15`，分屏面板 `28 / 18 / 14`。
- 单标签页单主机：支持同时在不同浏览器标签页连接多个主机（`?host=<daemonId>`）。
- 覆盖完整桌面体验：多窗格拖拽分屏、Markdown / GFM / 按需 Shiki 代码高亮 / 按需 KaTeX 公式、CodeMirror 6 在线编辑与冲突检测、待办 / 成果 / 等你 / 文件检查器、中英文国际化、桌面通知与语音输入。

---

## 环境要求

- Node.js >= 20
- `pnpm` >= 9
- （可选）本机运行中的 `paloally` daemon（用于直连 / 配对模式）

---

## 本地开发

```bash
cd web
pnpm install
pnpm dev
```

默认监听 `http://localhost:5173`（附带仅限 loopback `127.0.0.1` / `::1` 的 Vite 本地 RPC 桥接插件 `localRpcBridge.ts`）。

---

## 连接模式

| 模式 | 访问方式 | 说明 |
| --- | --- | --- |
| **本机直连（无中转）** | `http://localhost:5173/?local=1` | 通过 Vite loopback 桥接直连本机 `~/.paloally/run/host.sock`，零 Relay、零配对码（仅用于本机开发/预览） |
| **跳过 Relay 直连配对** | 顶栏主机下拉 → **连接真实主机 / 配对…** → **跳过 Relay 直连** | 与开启了 `direct` 模式的 Host 直连（`paloally pair --direct [--host <ip>]`），仍保留完整 E2E 加密 |
| **Relay 中转配对** | `paloally pair` 或 `/?pair=<link>` | 经云端 Relay 建立 Ed25519 + X25519 + ChaCha20-Poly1305 端到端加密通道，并在安静期自动探测升级直连 |
| **已配对主机多标签页** | `/?host=<daemonId>` | 每个标签页独立连接指定已配对主机 |
| **演示模式** | `/?demo=1` | 内置内存版 `DemoHost`（按需懒加载），无需后端即可体验全部界面与交互 |

---

## 桌面端语音输入

输入框右下角（主视图与分屏面板完全一致）提供麦克风按钮，基于浏览器 **Web Speech API**（`SpeechRecognition` / `webkitSpeechRecognition`）：

- 自动跟随界面语言（`zh-CN` / `en-US`）
- 连续识别并在输入栏上方以胶囊条实时显示临时转写
- 提交消息或切换会话时自动停止录音并释放麦克风
- 在不支持 Web Speech API 的浏览器中自动降级为禁用态并提示原因

---

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `⌘K` / `Ctrl+K` | 打开命令面板 |
| `⌘B` / `Ctrl+B` | 折叠 / 展开左侧栏 |
| `⌘I` / `Ctrl+I` | 折叠 / 展开右侧检查器 |
| `⌥N` / `Alt+N` | 新建 agent（避免与浏览器新建窗口冲突） |
| `⌥⇧N` / `Alt+Shift+N` | 新建工作区（避免与浏览器无痕窗口冲突） |
| `⌘F` / `Ctrl+F` | 搜索当前对话（单视图与分屏均支持） |
| `⌘,` / `Ctrl+,` | 打开设置 |
| `⌘/` / `Ctrl+/` 或 `?` | 打开快捷键速查表 |
| `⌥1` – `⌥4` / `Alt+1` – `Alt+4` | 切换右侧检查器标签（等你 / 成果 / 待办 / 文件） |
| `Esc` | 关闭搜索栏或浮层 |

---

## 测试与质量门禁

```bash
cd web
pnpm typecheck   # TypeScript 严格类型检查
pnpm test        # Vitest + jsdom 单元测试（11 files / 60 tests）
pnpm build       # 生产构建（零 >500kB chunk 警告）
pnpm test:e2e    # Playwright 桌面端 7 项核心流程 E2E 回归（默认启动 vite preview）
```

> 运行 `pnpm test:e2e` 时可通过环境变量指定：
> - `PLAYWRIGHT_MODULE`：自定义 Playwright 模块路径
> - `PLAYWRIGHT_CHROMIUM_PATH`：自定义 Chromium 可执行文件路径
> - `BASE_URL`：指向已启动的服务（跳过自动启动 `vite preview`）
> - `SAVE_SCREENSHOTS_DIR`：保存 1440×900 2x 回归截图目录

---

## 生产构建与预览

```bash
cd web
pnpm build
pnpm preview --host 0.0.0.0 --port 4173
```

构建产物位于 `web/dist/`：

- **按需分包**：`shiki/core`（16 种常用语言按需加载）、`CodeMirrorEditor` 与语言扩展动态导入、`remark-math` / `rehype-katex` / `katex` CSS 按需加载、`DemoHost` 与 `qrcode` 懒加载。
- **供应商分包**：`vite.config.ts` 中 `manualChunks` 将 `react`、`radix`、`markdown`、`codemirror`、`lezer`、`katex`、`dnd-kit`、`@noble/*`、`lucide-react` 独立拆分，主包约 `496 kB`（gzip `~138 kB`）。
- **大文件与长对话保护**：`MessageList` 采用行级 `React.memo` 与渐进式窗口渲染（默认最新 60 条，可一键展开）；`FilePreviewPane` 对二进制、超限截断文件和大文本文件提供安全只读保护。

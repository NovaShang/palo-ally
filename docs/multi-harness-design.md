# 三个后端一起接：Claude Code、Antigravity、DeepSeek Harness

2026-11-30。主人定：三个一起接，借此看清什么是 agent 共有的。依据：Antigravity 新条款（11-30）允许用 ACP 包一层、从别的 harness 调用；dsh 开源，SDK 实测能对上。实测见 .paloally/reports 下 antigravity-backend、dsh-backend 两份。

## 什么是 agent 共有的

三家都有、Palo 按同一套做的，放在 Palo 这边（palSession / agent/session）：

| 共有 | Claude Code | Antigravity（`agy acp`） | dsh（`dsh --profile sdk`） |
|---|---|---|---|
| 一个文件夹一个进程，会话 id 接着上次 | SDK resume | `session/resume`（不重放） | `session/resume` |
| 发话，排队 | send | `session/prompt`（一次一条，后到的排队） | `session/prompt` |
| 一步步的过程：文字、工具调用和结果、回合结束 | 有，逐字 | 有，逐字 | 有，按步整段 |
| 动手前问主人 | canUseTool | `request_permission`（允许一次／拒绝） | `approval/request`（同） |
| 问主人选择题 | AskUserQuestion | 表单（elicitation） | `user-question/ask` |
| 停 | interrupt | `session/cancel` | 结束进程再接着上次 |
| 换模型、深度 | 随时 | 随时（config option） | 启动时定，换了就重启进程 |
| 压缩 | 自动 + `/compact` | 发 `/compact`（无反馈） | 自动 + `/compact` |
| 上下文用量、token | 有 | 有 | 有 |
| Palo 给它的工具（发文件、等你、待办、给助理发话） | 进程内 MCP | 本地 MCP 程序 | 本地 MCP 程序 |
| 系统提示词（Palo 的规矩） | 追加 | 追加 | 环境变量 / patch |
| 睡眠、唤醒、卡死重启 | Palo 自己的 | 同 | 同 |

各家自己的，放在 harness/<名字>/ 里，App 按能力清单显示或藏起来：

| 各家不同 | Claude Code | Antigravity | dsh |
|---|---|---|---|
| 登录 | 手机上能重新登录 | 在电脑上登 Google；Palo 只检查 | DeepSeek key，在电脑上设 |
| 额度页 | 有 | 无（`/usage` 以后再说） | 无 |
| 花费 | 有钱数 | 只有 token | 只有 token，按价算 |
| 回到这里重来、恢复文件 | 有 | 无 | 无 |
| 终端里接着开 | 有 | 无 | 有（`dsh tui --resume`），先不做 |
| 权限模式 | 6 种 | 默认、接受编辑、自动、计划 | 预设（workspace-write 等） |
| 聊天记录 | 读它的记录文件 | Palo 自己存 | Palo 自己存 |
| 子 agent 过程 | 看得到 | 只看到一条调用 | 有事件，先不显示 |

## Palo 这边要改的

1. **后端表**：主机同时有三个 Harness（claude、antigravity、dsh），按 id 取。装了、能用的才出现（Antigravity 看 `agy` 在不在、登没登；dsh 看 `dsh` 在不在、有没有 key）。
2. **agent 记住自己的后端**：Pal 记录加 `harness`，没有就是 claude。它的进程、记录、设置、能力都从这个后端取。生下来就定，不能中途换。
3. **新建时选模型**：新建 agent 的模型菜单按后端分组（Claude 一组、Gemini 一组、DeepSeek 一组），默认 Claude 的默认模型。选了哪个，后端就定了。
4. **详情页**：模型菜单只列同一家的；能力清单里没有的功能不出现（重来、恢复文件、终端、额度）。
5. **App 按 agent 取能力**：现在 App 一台电脑只认一个后端，改成每个 agent 按它的 `harness` 取。
6. **聊天记录**：Antigravity 和 dsh 的，由它们的适配器边收事件边写一份 Palo 自己的记录（state/transcripts/<后端>/<会话>.jsonl），翻页、接着看都读它。
7. **Palo 的工具**：给这两家的是一个小的本地 MCP 程序，通过本机 socket 找主机，只有这个 agent 能用的那几样。这是内部接线，主人看不到；不是之前说的命令行加 skill。
8. **拒绝之后**：Antigravity 拒绝一次整轮就停，Palo 在对话里留一句「已拒绝，停下了」，不像死了。

助理本人还是 Claude。助理派活给这两家的 agent，这一步先不做。

## 顺序和时间

| 步 | 内容 | 小时 |
|---|---|---|
| 1 | 后端表、agent 记后端、新建时选模型（主机）；共用的测试替身 | 4 到 5 |
| 2 | Antigravity 适配器：进程、事件、批准、表单、停、接着上次、记录、工具 | 8 到 10 |
| 3 | dsh 适配器：同上，停用结束进程 | 5 到 6 |
| 4 | App：按 agent 取能力、新建时的模型菜单、详情页 | 3 到 4 |
| 5 | 在单独的测试主机上三家各跑一遍，Mac 和手机上点一遍 | 3 |

合计 23 到 28 小时。每一步在分支上提交，全做完、测完再请主人合并。

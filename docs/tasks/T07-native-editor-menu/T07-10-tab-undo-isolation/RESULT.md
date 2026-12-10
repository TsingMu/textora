# RESULT · T07-10 隔离源码编辑器的跨标签撤销历史

- **状态** `complete` · TASK r1 · 2026-12-10。Codex 完整 Review 通过。基线 `f1d9ef741478cf5d29ee025f6b33c66460206412` 加已确认的 T07-09 工作区改动。
- **实施** App 持有打开标签的内存快照，CodeMirror 在同一 EditorView 内按标签加载对应的正文、选区、滚动和历史。关闭标签后删除缓存。首次保存和 Save As 保持同一连续编辑会话。外部版本替换后，失去对应正文的历史不再采用。源码与分栏 Preview 共用此逻辑。

## 验收

| 条款 | 证据 |
| --- | --- |
| U01 | **PASS**。自动化覆盖不同正文和相同正文的标签、空白草稿与已保存文件，以及来源标签存在撤销或重做记录时的隔离。实机 A 编辑后切到干净 B，`⌘Z`、`⇧⌘Z` 与点击 `Edit > Undo` 后，B 仍显示原正文和 Saved。 |
| U02 | **PASS**。App 用例覆盖双向切换和独立撤销、重做，按后端文档 ID 检查保存请求与字节，关闭后重开无旧历史。首次保存和 Save As 的原历史仍有效。Editor 用例覆盖活动和后台正文替换，旧撤销与重做均不可用，替换不触发用户编辑回调。实机分别验证 A、B 的撤销与重做、保存、关闭 A 后从同路径重开并按撤销。重开后保持保存版本和 Saved。 |
| U03 | **PASS**。最终 release 从原生 Edit 执行序列填充及代码块格式化，序列快捷键也正常，三次操作均可用一次 `⌘Z` 还原。A、B 各用 `⌘S` 写入各自的临时绝对路径，实测每个文件 13 字节、各含自己的唯一标记。确认退出时未保存保护可取消，再次退出只丢弃 Sequence.txt 和 Format.md 的临时编辑，磁盘字节均保持原样。 |

## 验证

- **PASS**，在仓库根目录运行 `npm run check`，31 个文件、813 项通过。`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` 及 `cargo test --manifest-path src-tauri/Cargo.toml --locked` 退出 0，195 项通过。`git diff --check` 与 `git diff --cached --check` 退出 0。
- **PASS**，`npm run tauri -- build --bundles app` 退出 0，最终 release 主程序 SHA-256 `866df4659dfa409004236aa5d6abf08071442e39df2d8cc7e561ffc7d43d309f`。构建有既有 Vite 分块大小提示。
- 实机 macOS 26.5（25F71）/ arm64。严格签名校验通过的最终隔离副本 `/private/tmp/textora-t0710-qa.CoXXc9/T0710 Final QA.app` 使用临时 HOME。副本主程序 SHA-256 `1d41d584a966d365f34f09ca4f942697a3edd263725525d1b38786c7e85a1adf`，临时文件位于同目录的 `final-samples`。最终实例已退出。日志 `/tmp/textora-t0710-check-final.log`、`/tmp/textora-t0710-rust.log` 和 `/tmp/textora-t0710-build-final.log`。
- 原生 `Edit > Undo` 的实机证据用于干净 B 的跨标签保护。首轮另尝试用该菜单撤回同标签粘贴时，点选后正文未变化。成功撤销与重做的实机证据来自键盘入口。原生 Undo/Redo 绑定沿用现有配置。

## Review

核对了不同标签即使正文相等也会交换历史、缓存只在正文相容时恢复、清理在源码组件的卸载快照之后进行、普通编辑和异步格式化仍由当前标签持有、文档关联改变或外部版本采用时的边界，以及恢复历史不会触发内容回写。Rust 菜单和保存 IPC 均沿用已验收路径。跨标签撤销 P1 已关闭，本次改动无待修问题，无需另附修复说明。

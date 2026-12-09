# RESULT · T07-07 将代码块格式化迁入 macOS Edit 菜单

- **状态** `complete` · TASK r1 / SPEC r1 · 2026-12-09。Codex 在本次实现后完成高风险复核。基线 `4becb5b21339a72e12945ea7b241f06fbc2d5875`。
- **交付** `Edit > Format Code Block` 在 `Fill Column Sequence` 下方。Markdown 源码与 Preview 源码区复用原有格式化器和提示。WYSIWYG、只读、锁定或在途请求期间禁用。移除 `Format` 按钮及其样式。

## 验收

| 验收项 | 结果与证据 |
| --- | --- |
| A01 | **PASS**。macOS 原生菜单分别格式化普通源码的首块和 Preview 源码区的第二块，未选块保持原文。实机观察输入撤销后格式仍保留，随后撤销格式化恢复原文。自动化对两种视图均断言恰好两次撤销。AX 中仅保留 `Export` 工具栏入口。 |
| A02 | **PASS**。macOS 实机检查 WYSIWYG、只读 Markdown 和纯文本禁用，以及块外调用的非阻塞提示。自动化覆盖格式化中和锁定状态、失败提示以及原文和历史保留。 |
| A03 | **PASS**。自动化覆盖同一标签换块后的排队事件、内容相同的不同块、改动文档后返回的旧结果、切换标签或 Preview 再切回、锁定时完成和重复事件。旧请求不能写入其他块或标签。Rust 核对固定命令、过期投影拒绝与排队版本。 |

## 验证

- 仓库根目录 `npm run check` exit 0，31 个文件、795 项通过。`cargo fmt --manifest-path src-tauri/Cargo.toml --check` exit 0。`cargo test --manifest-path src-tauri/Cargo.toml` exit 0，193 项通过。`git diff --check` 和 `git diff --cached --check` exit 0。
- `npm run tauri -- build --bundles app` exit 0，构建产物主程序 SHA-256 `7b216f4e9da954f04a55abf1222e98b49bc51e6da0ba410a3f4bbe5ed015f5ab`。沿用既有的 Vite 分块大小提示。
- 实机 macOS 26.5（25F71）/ arm64。隔离目录 `/tmp/textora-t0707-cua.EumSYi`，副本使用独立 bundle ID、临时 HOME 和 ad-hoc 签名，严格签名校验 exit 0，重签后主程序 SHA-256 `5805e8172ce88a51995c434c3569d767a10d08b8017f1a08d84588d9fce9faee`。用三份临时样例检查原生菜单和编辑器状态。初次启动脚本未能切换前台，改用 Computer Use 完成验收。输入法组合干扰了最初的快捷键尝试，复验时核对了两个撤销状态。已退出隔离实例。
- 证据日志为 `/tmp/textora-t0707-check.log`、`/tmp/textora-t0707-rust-final.log` 和 `/tmp/textora-t0707-build.log`，均为临时路径。实机操作证据见本次会话的辅助功能结果。

## Review

核对了菜单事件进入格式化前的版本、标签、文档及编辑器目标，以及异步提交前的源码快照、目标范围、视图和锁定检查。菜单因格式化在途而禁用时，只改变入口的可用性，仍有效的结果可以提交。格式化事务隔离历史，保留现有失败提示。无待修问题，无需另附修复说明。全菜单组合回归由 T07-09 承接。

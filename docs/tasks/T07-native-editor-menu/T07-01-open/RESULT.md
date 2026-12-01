# RESULT: T07-01 — 从 macOS File 菜单打开文件

- **状态**：`complete` · TASK r1 / SPEC r1 · 2026-12-01。验收候选基于 `9f0402a3a7791e28fda1dfbe4ebc8a664a94d4f1` 和当前工作区实现。
- **交付**：`File > Open…` 与 `⌘O` 共用现有单文件选择和加载流程，窗口工具栏的打开按钮已移除。Rust 只同步菜单可用性和上下文版本，并向主 WebView 发送固定命令。选择、读取与标签更新仍走原有路径。

| 验收 | 实际结果 |
| --- | --- |
| AC-1 · 打开入口 | **通过**。独立 macOS release 中只有原生 File 菜单显示 Open…，其快捷键为 ⌘O，Close Window 仍可用。关闭主窗口后从 File 菜单打开，能唤起窗口与选择面板。 |
| AC-2 · 打开和取消 | **通过**。点击菜单与按 ⌘O 分别打开两个临时 Markdown 样例，内容出现在相应标签。⌘O 面板出现后连按两次仍只有一个面板，取消后没有补开面板。取消保留当前标签的编辑和 Modified 标记，打开第二个文件也保留第一标签的修改。两份源文件与基线逐字节一致。 |
| AC-2 · 可用性和迟到事件 | **通过**。系统文件面板和应用内 Save As 面板期间，原生 Open… 禁用且按 ⌘O 不会再打开面板。前端自动化覆盖启动恢复、过期版本、标签切换、重复事件和取消后恢复可用。 |

- `npm run check` 通过，31 个测试文件共 755 项。Rust 格式检查和 `cargo test --manifest-path src-tauri/Cargo.toml` 通过，共 176 项。
- `npm run tauri -- build --bundles app` 通过。在 macOS 26.5 / Apple Silicon 上运行独立签名候选，`codesign --verify --deep --strict` 通过。候选主二进制 SHA-256 为 `8ff80734a60765a675d2ab4bba278c247d9a28c65104e977f819169320f12051`。临时样例和辅助功能记录在 `/private/tmp/textora-t0701-qa.2iKgCi/`。
- 已逐项复核打开入口、菜单上下文保护和文件 IPC 复用，未发现需另附修复说明的问题。其余菜单迁移与组合验收见[父 TASK](../TASK.md)。

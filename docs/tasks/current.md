# 当前任务

个人项目同时最多一个任务处于进行中；最近完成最多保留三项。

## 进行中

（无）

## 已承诺待办

（无）

## 最近完成

### T07-04：将 Markdown 模式切换迁入 macOS View 菜单

- **状态**：已完成 · 2026-12-02 开始并完成
- **TASK / RESULT**：[实施与验收计划](T07-native-editor-menu/T07-04-markdown-view/TASK.md) / [验收与完成确认](T07-native-editor-menu/T07-04-markdown-view/RESULT.md)
- **结果与验证**：Preview 和 WYSIWYG 从 View 菜单切换，勾选随活动标签。Codex 复查 A01～A03，独立复跑 766 项前端与 182 项 Rust 测试，并核对 release 实机证据。

### T07-03：从 macOS File 菜单另存为

- **状态**：已完成 · 2026-12-02 开始并完成
- **TASK / RESULT**：[实现任务](T07-native-editor-menu/T07-03-save-as/TASK.md) / [验收与复审](T07-native-editor-menu/T07-03-save-as/RESULT.md)
- **结果与验证**：另存为菜单和 ⇧⌘S 已接入现有面板，跨标签排队命令的 P2 已修复。762 项前端、179 项 Rust 测试、release 构建和 macOS 实机复验通过。

### T07-02：从 macOS File 菜单保存当前文档

- **状态**：已完成
- **开始日期 / 完成日期**：2026-12-01 / 2026-12-02
- **TASK / RESULT**：[实现任务](T07-native-editor-menu/T07-02-save/TASK.md) / [验收记录](T07-native-editor-menu/T07-02-save/RESULT.md)
- **结果与验证**：`File > Save` 和 `⌘S` 共用普通及首次保存，已移除原窗口按钮。758 项前端测试、176 项 Rust 测试、release 构建与 macOS 原路径保存、首次保存取消和 CRLF 字节对照通过。

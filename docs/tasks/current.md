# 当前任务

个人项目同时最多一个任务处于进行中；最近完成最多保留三项。

## 进行中

（无）

## 已承诺待办

（无）

## 最近完成

### T07-03：从 macOS File 菜单另存为

- **状态**：已完成 · 2026-12-02 开始并完成
- **TASK / RESULT**：[实现任务](T07-native-editor-menu/T07-03-save-as/TASK.md) / [验收与复审](T07-native-editor-menu/T07-03-save-as/RESULT.md)
- **结果与验证**：另存为菜单和 ⇧⌘S 已接入现有面板，跨标签排队命令的 P2 已修复。762 项前端、179 项 Rust 测试、release 构建和 macOS 实机复验通过。

### T07-02：从 macOS File 菜单保存当前文档

- **状态**：已完成
- **开始日期 / 完成日期**：2026-12-01 / 2026-12-02
- **TASK / RESULT**：[实现任务](T07-native-editor-menu/T07-02-save/TASK.md) / [验收记录](T07-native-editor-menu/T07-02-save/RESULT.md)
- **结果与验证**：`File > Save` 和 `⌘S` 共用普通及首次保存，已移除原窗口按钮。758 项前端测试、176 项 Rust 测试、release 构建与 macOS 原路径保存、首次保存取消和 CRLF 字节对照通过。

### T07-01：从 macOS File 菜单打开文件

- **状态**：已完成
- **开始日期 / 完成日期**：2026-12-01 / 2026-12-01
- **TASK / RESULT**：[实现任务](T07-native-editor-menu/T07-01-open/TASK.md) / [验收记录](T07-native-editor-menu/T07-01-open/RESULT.md)
- **结果与验证**：`File > Open…` 和 `⌘O` 调用现有打开流程，已移除原窗口按钮。755 项前端测试、176 项 Rust 测试、release 构建与 macOS 打开、取消、重复按键和锁定验收通过。

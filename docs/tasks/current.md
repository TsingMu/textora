# 当前任务

个人项目同时最多一个任务处于进行中；最近完成最多保留三项。

## 进行中

（无）

## 已承诺待办

（无）

## 最近完成

### T07-01：从 macOS File 菜单打开文件

- **状态**：已完成
- **开始日期 / 完成日期**：2026-12-01 / 2026-12-01
- **TASK / RESULT**：[实现任务](T07-native-editor-menu/T07-01-open/TASK.md) / [验收记录](T07-native-editor-menu/T07-01-open/RESULT.md)
- **结果与验证**：`File > Open…` 和 `⌘O` 调用现有打开流程，已移除原窗口按钮。755 项前端测试、176 项 Rust 测试、release 构建与 macOS 打开、取消、重复按键和锁定验收通过。

### T06：独立显示或隐藏源码列标尺

- **状态**：已完成
- **开始日期 / 完成日期**：2026-12-01 / 2026-12-01
- **TASK / RESULT**：[实现任务](T06-column-ruler-visibility/TASK.md) / [验收记录](T06-column-ruler-visibility/RESULT.md)
- **结果与验证**：新增 `View > Show Column Ruler`。753 项前端检查、176 项 Rust 测试、release 构建及 macOS 菜单、重启和选区保留验收通过。

### T05：在所见即所得模式中新建 Markdown 表格

- **状态**：已完成
- **开始日期 / 完成日期**：2026-12-01 / 2026-12-01
- **TASK / RESULT**：[实现任务](T05-wysiwyg-insert-table/TASK.md) / [验收记录](T05-wysiwyg-insert-table/RESULT.md)
- **结果与验证**：支持在顶层块边界新建指定尺寸表格，默认三列两行。749 项自动化、release 构建和 macOS 保存重开及 CRLF 字节对照通过。

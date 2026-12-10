# 当前任务

个人项目同时最多一个任务处于进行中；最近完成最多保留三项。

## 进行中

（无）

## 已承诺待办

（无）

## 最近完成

### T12：按已保存正文判定文档修改状态

- **状态**：已完成 · 2026-12-10 开始并完成
- **TASK / RESULT**：[实施与验收计划](T12-saved-content-dirty-state/TASK.md) / [验收与复核](T12-saved-content-dirty-state/RESULT.md)
- **结果与验证**：撤销回已保存正文后恢复 Saved，关闭前仍保护实际未保存的编辑。821 项前端测试及 macOS release 实机验收通过。

### T11：无损打开与保存 GB18030 四字节文件

- **状态**：已完成 · 2026-12-10 开始并完成
- **TASK / RESULT**：[实施与验收计划](T11-gb18030-four-byte-files/TASK.md) / [验收与复核](T11-gb18030-four-byte-files/RESULT.md)
- **结果与验证**：支持含四字节字符的 GB18030 文件，编辑后写入前校验能否无损重开。814 项前端、200 项 Rust 测试及 macOS release 实机验收通过。

### T07-10：隔离源码编辑器的跨标签撤销历史

- **状态**：已完成 · 2026-12-10 开始并完成
- **TASK / RESULT**：[实施与验收计划](T07-native-editor-menu/T07-10-tab-undo-isolation/TASK.md) / [验收与复核](T07-native-editor-menu/T07-10-tab-undo-isolation/RESULT.md)
- **结果与验证**：隔离打开标签的源码撤销和重做历史。813 项前端、195 项 Rust 测试与 macOS release 实机复验通过，T07 已结项。

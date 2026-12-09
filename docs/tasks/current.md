# 当前任务

个人项目同时最多一个任务处于进行中；最近完成最多保留三项。

## 进行中

（无）

## 已承诺待办

（无）

## 最近完成

### T07-07：将代码块格式化迁入 macOS Edit 菜单

- **状态**：已完成 · 2026-12-09 开始并完成
- **TASK / RESULT**：[实施与验收计划](T07-native-editor-menu/T07-07-format-code-block/TASK.md) / [验收与复核](T07-native-editor-menu/T07-07-format-code-block/RESULT.md)
- **结果与验证**：从原生 Edit 菜单格式化当前 Markdown 代码块，目标失效时丢弃旧命令和结果。795 项前端、193 项 Rust 测试及 macOS release 实机验收通过。

### T08：按所选语法模式补全首次保存扩展名

- **状态**：已完成 · 2026-12-09 开始并完成
- **TASK / RESULT**：[实施与验收计划](T08-first-save-extension/TASK.md) / [验收与复审](T08-first-save-extension/RESULT.md)
- **结果与验证**：首次保存按所选语法模式补扩展名，目标变化时保留草稿并停止写入。Codex 复跑 790 项前端、193 项 Rust 测试并核对最终 macOS 候选实机证据。

### T07-06：将列块序列填充迁入 macOS Edit 菜单

- **状态**：已完成 · 2026-12-02 开始并完成
- **TASK / RESULT**：[实施与验收计划](T07-native-editor-menu/T07-06-column-sequence/TASK.md) / [验收与复审](T07-native-editor-menu/T07-06-column-sequence/RESULT.md)
- **结果与验证**：Edit 菜单与 ⌥⌘N 共用序列填充，填充与随后输入可分别撤销。771 项前端、183 项 Rust 测试及 macOS release 验收通过。

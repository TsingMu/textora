# 当前任务

个人项目同时最多一个任务处于进行中；最近完成最多保留三项。

## 进行中

（无）

## 已承诺待办

（无）

## 最近完成

### T04：通过右键菜单操作 Markdown 所见即所得表格

- **状态**：已完成
- **开始日期 / 完成日期**：2026-11-30 / 2026-12-01
- **TASK / RESULT**：[实现任务](T04-wysiwyg-table-context-menu/TASK.md) / [验收记录](T04-wysiwyg-table-context-menu/RESULT.md)
- **结果与验证**：行列和对齐已移入单元格菜单。742 项前端测试、release 构建、macOS 交互及磁盘对照通过。用户确认触控板双指点按。

### T02-07：表格能力组合验收与文档收尾

- **状态**：已完成
- **开始日期 / 完成日期**：2026-11-02 / 2026-11-02
- **TASK / RESULT**：`docs/tasks/T02-wysiwyg-tables/T02-07-integration/`；父模块 `docs/tasks/T02-wysiwyg-tables/RESULT.md`。
- **结果与验证**：735 项全套、build/release bundle、原生完整清单及磁盘全文核对获 Codex 确认；独立定向组合复跑通过。真实 Caps 拼音、原生 undo/redo、明暗窄窗/八列局部滚动、行列确认/焦点、双标签、保存锁、冲突/缺失/只读和 Preview 同步均通过，证据及边界见 RESULT。T02 父模块验收完成，未提交或更新安装版。

### T02-06：修改表格列对齐

- **状态**：已完成
- **开始日期 / 完成日期**：2026-11-02 / 2026-11-02
- **TASK / RESULT**：`docs/tasks/T02-wysiwyg-tables/T02-06-alignment/`。
- **结果与验证**：对齐局部 token 更新及同值无操作获 Codex 确认；P2 平方复杂度已关闭。独立复跑 54 项纯函数测试，4k/8k/16k 行计时 7.4/15.8/26.5 ms 且精确 diff 通过；复用修复后 310 项定向、734 项全套、build 与原生交互证据，限制见 RESULT。未更新安装版。

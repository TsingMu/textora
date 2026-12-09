@AGENTS.md

# Claude Code 专用规则

## 当前任务

「实现当前任务」「继续当前任务」「开始下一任务」「验收当前任务」「继续下一步」和 `/current-task` 由项目级 `current-task` Skill 从 `docs/tasks/current.md` 定位任务、检查状态门禁或恢复进度。已指定 TASK 路径时，直接调用 `/csf-implement <TASK 路径>`，并遵守 `AGENTS.md` 的状态门禁。

计划内任务的编码、审查修复、补验和 RESULT 一律由 `csf-implement` 处理。通过 `current-task` 选中任务并核对状态后，在同一会话调用 `csf-implement`，传入选定的 TASK 路径。恢复时从 `current.md` 的下一动作和已有 RESULT 继续。必要验收通过后，将 RESULT 链接和「待 Codex 确认」记入进行中任务，再交给 Codex 确认。

## Compact Instructions

保留任务和范围、已完成与剩余、差异归属、关键决策、验证命令与结果、仍需使用的临时证据、阻塞与唯一下一动作。压缩后依据 current 中的任务检查点及 Git 差异恢复。摘要使用关键结论、文件引用和日志路径。

## 工具输出预算

- 用带路径限制的 `rg` 找入口和符号，按行读相关代码。用 Git 状态与差异统计定位已有改动，再按文件读相关 diff。
- 单次输出默认最多 120 行或约 12 KiB。完整测试和构建输出写入 `/private/tmp` 的任务临时日志并保留真实退出码。成功取关键计数，失败先取错误与相关上下文，默认最多约 160 行或 20 KiB。
- 现有上下文可复用时直接使用。提交结果保留可复现命令及实际结果。认证信息、密钥和敏感配置保持在工具输出之外。

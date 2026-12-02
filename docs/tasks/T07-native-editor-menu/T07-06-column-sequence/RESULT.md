# RESULT · T07-06 将列块序列填充迁入 macOS Edit 菜单

- **状态**：`complete`（Codex 已确认）· TASK r1 / SPEC r1 · 2026-12-02。基于 `9a681ed956290f382aafbb2c081b87c84d7177dd` 加本任务差异。
- **交付**：`Edit > Fill Column Sequence` 和原生 `⌥⌘N` 走同一个菜单事件，复用原有 CodeMirror 事务。移除窗口按钮、独占样式及重复的 CodeMirror 快捷键绑定。原生端只接收可用性，前端把菜单版本与活动文档和当前多选区绑定，执行时再次核对选区身份与编辑权限。

| 验收 | 实际结果 |
| --- | --- |
| A01 | **通过**。macOS release 用 Option 拖出四行两字符列块。分别通过 Edit 菜单和带 Command、Option 修饰键的原生键盘事件填出 `1-item` 至 `4-item`，每个入口只执行一次。窗口旧按钮已移除。 |
| A02 | **通过**。插入、替换、补零及保留前序输入通过。修复后，两个实机入口都在填充后立即键入，并用两次 `⌘Z` 分别撤销键入与填充。 |
| A03 | **通过**。实机核对单选、只读、另存为面板和 WYSIWYG 下菜单禁用。自动化使用同一文档的两组多选区、切换标签和视图、重复事件及锁定状态验证旧命令不修改内容。Rust 保留并扩展原生投影与排队点击的确定性用例。 |

- `npm run check` 通过，31 个文件共 770 项前端测试。Rust 格式检查与 `cargo test --manifest-path src-tauri/Cargo.toml` 通过，共 183 项。
- `npm run tauri -- build --bundles app` 通过，隔离候选重签及 `codesign --verify --deep --strict` 通过。候选主程序 SHA-256 为 `369183836229fe23b004ca4c9641a0fdf471ae7bca69ee39056ab8c59f09d909`。
- macOS 26.5 / arm64。隔离 profile、脚本和 AX 转储位于 `/tmp/textora-t0706-qa.jzCuuH/`，最终脚本日志为 `/tmp/t0706-macos-final.log`。试跑的撤销断言重复计入文本区整段值和逐行节点，改为只统计逐行节点，并在重跑前切换标签清除上次选区。最终脚本退出码为 0。
- 自检核对了菜单映射、选区变化时的同步失效、执行前的上下文校验以及序列事务的撤销。未发现待修问题。全菜单组合及窗口级回归仍由 T07-09 承接。

## Codex 完整 Review · 2026-12-02

- **P2 · 填充与随后输入合并为一个撤销步骤**。在 `src/Editor.tsx` 的 `columnBlockSequenceCommand`，`input.sequence` 标签会把填充和前序编辑分开。CodeMirror 仍可将短时间内紧接在新光标处的 `input.type` 追加到填充历史。定向测试通过真实命令把两行 `xx-item` 填为 `1-item` 与 `2-item`，随后输入 `!`，此时撤销深度为 1。撤销后两行直接恢复为 `xx-item`，而预期只删除刚键入的 `!`。问题来自沿用的填充事务，影响菜单和快捷键两个入口。
- 复核了菜单版本、选区变化后的同步失效、文档与视图切换、锁定和重复事件。独立重跑 `npm run check`、Rust 格式检查和 `cargo test --manifest-path src-tauri/Cargo.toml`，现有 770 项前端及 183 项 Rust 测试通过。候选签名及哈希匹配。复跑已验证菜单、快捷键、直接撤销及 WYSIWYG 禁用。复用候选保留了上一轮标签，末尾只读样例没有切回目标标签，沿用实施阶段的只读验收记录。

### 修复交接

修改 `src/Editor.tsx` 的共享序列事务，给该事务加 CodeMirror `isolateHistory.of("full")`，隔离填充前后的历史记录并保留现有选区及更新逻辑。在 `src/Editor.test.ts` 补上填充后立即在生成的多光标处输入的回归，断言第一次撤销只撤销输入，第二次才撤销填充。保留 `App.test.tsx` 中填充前已有输入的覆盖。修复后运行 `npm run check`、Rust 格式和测试、`npm run tauri -- build --bundles app`，用新 macOS 候选从原生菜单和快捷键填充后立即键入，复验两次撤销分别恢复输入前和填充前的文本。

## P2 修复与验证 · 2026-12-02

- 在共享的序列填充事务添加 `isolateHistory.of("full")`，让菜单和快捷键产生的填充各自占用一个撤销记录。`Editor.test.ts` 的回归先复现旧行为，修复后确认第一次撤销只移除紧接着的输入，第二次才撤销填充。
- `npm run check` 通过，31 个测试文件共 771 项。Rust 格式检查和 `cargo test --manifest-path src-tauri/Cargo.toml` 通过，共 183 项。release 构建及隔离候选签名校验通过，候选主程序 SHA-256 为 `11dbcb31b49e48b29fca23697d4789ce91e862669d75d822802f3f064ce35764`。
- macOS 26.5 / arm64。通过菜单和 `⌥⌘N` 分别填充四行，随后在多光标处键入数字。AX 逐行比对确认第一次 `⌘Z` 恢复 `1-item` 至 `4-item`，第二次恢复四行 `xx-item`。首次启动时 AX 尚无编辑区，候选加载完成后重跑通过。脚本和 AX 证据位于 `/tmp/textora-t0706-fix.RcaREi/`，最终日志为 `/tmp/t0706-fix-macos-retry.log`。

## Codex 复审确认 · 2026-12-02

P2 已关闭，A01～A03 确认通过。复查共享 CodeMirror 事务的历史隔离仅作用于序列填充，菜单和快捷键调用同一事务。独立复跑撤销定向用例及 `npm run check`，771 项前端测试通过。复核修复候选签名与 SHA-256，并逐行比对菜单与快捷键各自的输入、撤销输入、撤销填充三个 AX 转储，确认样例文件的字节未变化。Rust、release 构建和 macOS 交互沿用修复阶段对应候选证据。复审无待修问题，无需另附修复说明。

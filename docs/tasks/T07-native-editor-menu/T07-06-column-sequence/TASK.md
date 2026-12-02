# TASK · T07-06 将列块序列填充迁入 macOS Edit 菜单

- **状态**：`ready` · r1 · 2026-12-02。依据 [菜单迁移 SPEC r1](../../../features/macos-native-editor-menu.md) AC-1、AC-4，沿用[列块编辑规格](../../../features/column-block-editing.md)的多选区、序列和撤销规则。
- **依赖**：[T07-05 已确认的共享菜单桥接](../T07-05-mermaid-preview/RESULT.md)。代码基线 `9a681ed956290f382aafbb2c081b87c84d7177dd`，规划前工作区干净。
- **规模与风险**：Medium / high。菜单会直接改写文本，跨标签、选区变化或快捷键重复时操作错误目标会覆盖内容。只迁移一个现有编辑动作，完成后由 Codex 做完整 Review。

## 实施范围

- 在 `src-tauri/src/lib.rs` 的 `build_app_menu` 中新增 `Edit > Fill Column Sequence`，启动禁用。给 Edit 子菜单稳定 ID，扩展 `EDITOR_MENU_COMMANDS`、`editor_menu_item`、`sync_editor_menu` 和 `src/platform.ts`，复用既有队列、窗口世代与版本契约。IPC 只投影命令可用性，事件保留固定命令 ID 和版本。
- 在 macOS 由该菜单项注册 `CmdOrCtrl+Alt+N`，与菜单点击走同一事件入口。移除 CodeMirror 中 `Mod-Alt-n` 的重复绑定，保留 `columnBlockSequenceCommand` 和 `EditorHandle.fillColumnBlockSequence`。旧规格记录过物理快捷键验收不稳定，因此把真实 macOS 键盘事件列为本项验收。
- 在 `src/Editor.tsx` 复用 CodeMirror 更新监听上报多选区资格与编辑器上下文变化。选区、文档或视图实例变化时更新上下文，即使仍符合多选资格。挂载、替换和卸载时更新或清空状态。在 `src/App.tsx` 将编辑器上下文绑定到菜单版本，结合现有锁定条件、文档只读、源码视图及两个以上选择范围确定可用性。接收命令时复核活动标签、文档及菜单版本，在派发事务前再校验当前视图、编辑权限与选择范围仍对应同一上下文。无需把选区或源码发送到 Rust。一次已接受的填充使原选区上下文失效，避免重复事件落在填充后生成的新光标上。
- 保留现有序列算法、补零、对短行的行为和一次撤销。移除窗口 `Sequence` 按钮及其独占 CSS，保留其他按钮使用的共享规则。T07-07 与 T07-08 处理 Format 和导出。

## 独立验收

| 编号 | 通过标准 |
| --- | --- |
| A01 | 可编辑源码中的列块多选启用 `Edit > Fill Column Sequence`，菜单和 `⌥⌘N` 各触发一次填充。窗口旧入口已移除。 |
| A02 | 保留按范围的插入或替换、十行时的补零及未选文本。一次 `⌘Z` 可撤销整次填充，其他编辑历史及脏状态继续按既有规则处理。 |
| A03 | 无多选、只读、锁定或未显示源码编辑器时禁用。选区从一组多选变成另一组多选、切换标签或切换视图后，之前的事件不能修改任一文档。连续送达同一旧版本的命令不会再次填充。 |

采用 **L3**。在 `src/App.test.tsx` 迁移工具栏断言并通过原生命令触发 CodeMirror，新增跨标签、同标签两组不同多选范围、重复事件、只读及锁定覆盖。保留既有序列算法用例。通过 `src/platform.test.ts` 和 Rust 投影测试核对命令、可用性及队列门禁。实施后运行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml` 和 `npm run tauri -- build --bundles app`。

macOS release 上用 Option 拖出矩形选区，分别通过菜单和真实 `⌥⌘N` 填充，核对每行内容并单次撤销。核对单选、只读、锁定或 WYSIWYG 时菜单禁用。实际结果写入 `RESULT.md`，交 Codex 完整 Review。全菜单组合和窗口级回归由 T07-09 承接。

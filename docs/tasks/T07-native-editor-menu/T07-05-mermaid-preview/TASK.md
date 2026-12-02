# TASK · T07-05 将独立 Mermaid 预览迁入 macOS View 菜单

- **状态**：`ready` · r1 · 2026-12-02。依据 [T07](../TASK.md) 锁定的 [SPEC r1](../../../features/macos-native-editor-menu.md) AC-1、AC-3 的独立 Mermaid 部分。沿用 [Mermaid 本地预览规格](../../../features/mermaid-local-preview.md)的分栏、按标签状态与错误退化规则。
- **依赖**：[T07-04 已通过 Codex 确认](../T07-04-markdown-view/RESULT.md)。代码基线 `32098934591b869f62c8062ec0b1d7e1ea625a99`，规划前工作区干净。
- **规模与风险**：Medium / medium。单一用户行为，复用现有预览及原生菜单。重点防止跨语言切换时旧命令触发了另一种预览，以及 Mermaid 标签误启用 WYSIWYG。

## 实施范围

- 将 `src/platform.ts` 与 `src-tauri/src/lib.rs` 中 `EditorViewMode.available` 拆为 `previewAvailable` 和 `wysiwygAvailable` 对应字段。复用现有 `Preview` 菜单项和 `preview` 命令，保持菜单更新队列、版本、窗口世代及点击恢复可信勾选的规则。两个勾选项分别使用各自可用性，不可用时不勾选。
- 在 `src/App.tsx` 中，`Preview` 对未锁定的 Markdown 与 Mermaid 标签可用，勾选跟随当前标签实际显示的预览。`WYSIWYG` 仍按 Markdown 条件计算。投影依赖包含有效语言，确保 Markdown 与 Mermaid 即使当前 Preview 勾选和可用性相同也不能复用旧语言的上下文。收到事件后按当前投影的有效语言路由，并在更新器内复核原活动标签、文档身份和有效语言。继续复用 `handleMermaidPreviewToggle` 与 `setMermaidPreviewOpen`，同步套用现有锁定门禁。
- 从窗口工具栏移除独立 Mermaid 的 Preview 按钮，保留导出仍使用的共享样式。预览渲染、保存、Markdown fenced Mermaid、Format、Sequence 和导出沿用现有入口或各自计划。

## 独立验收

| 编号 | 通过标准 |
| --- | --- |
| A01 | `.mmd`、`.mermaid` 及经 Syntax 设为 Mermaid 的 Untitled 可用 `View > Preview` 开关分栏。打开时勾选，关闭时回到源码单栏。WYSIWYG 灰显且未勾选，窗口内的 Mermaid 预览按钮已移除。 |
| A02 | Mermaid 标签各自保留预览状态。切换至 Markdown 时，同一个 Preview 菜单只控制 Markdown 分栏，WYSIWYG 互斥规则仍成立。切到普通文本或进入锁定状态时，两项均禁用且未勾选。 |
| A03 | 跨标签或从一类预览语言切到另一类后，旧事件既不切换当前标签，也不回写原标签。合法 Mermaid 源码正常渲染，语法错误仍显示在预览区。切换模式保留源码和未保存编辑。 |

采用 **L3**，需要核对 AppKit 同一个菜单项在不同类型标签上的启用和勾选。迁移 `src/App.test.tsx` 中 Mermaid 工具栏入口测试，覆盖 Markdown ↔ Mermaid 与同一 Untitled 经 Syntax 切换时的旧版本，以及只读与锁定边界。更新 `src/platform.test.ts` 和 Rust 投影测试，验证按项启用和禁用时的勾选。实施后运行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml` 和 `npm run tauri -- build --bundles app`。

用 macOS release 的临时 `.mmd`、`.md` 和纯文本标签复验同一菜单的路由、勾选、禁用、语法错误和未保存编辑。全菜单组合与窗口级回归由 T07-09 承接。实际结果写入 `RESULT.md`，随后交由 Codex 确认。

# TASK · T07-04 将 Markdown 模式切换迁入 macOS View 菜单

- **状态**：`ready` · r1 · 2026-12-02。依据 [T07](../TASK.md) 锁定的 [SPEC r1](../../../features/macos-native-editor-menu.md) AC-1、AC-3 的 Markdown 部分。
- **依赖**：[T07-03 已完成](../T07-03-save-as/RESULT.md)。基线 `238e0636da5800ad82f8169bb4522b55d20121cd`，规划前工作区干净。
- **规模与风险**：Medium / medium。两个勾选项共同控制同一标签的三种视图状态，适合一起交付并验证互斥。主要风险是原生勾选先于编辑器状态变化，以及旧事件作用于新标签。

## 实施范围

- 在 `src-tauri/src/lib.rs` 的 `build_app_menu` 中为 `View` 新增 `Preview` 和 `WYSIWYG` 两个原生勾选项，启动时禁用且未勾选。现有 Word Wrap、Show Column Ruler、Syntax 使用各自的偏好事件。两个新项走 T07-03 的队列、窗口世代和版本门禁，与 File 命令同步发布同一活动上下文。
- 在 `src/platform.ts` 扩展 `EditorMenuCommand` 和 `syncEditorMenu`，同步两项的可用与勾选状态。原生发出固定 ID 与版本的切换意图。AppKit 点击会先改变勾选，桥接应按最后成功应用的投影恢复临时勾选，由 React 接受操作后的投影更新最终状态。无窗口、过期、禁用或发送失败的点击也要避免留下错误勾选。关闭窗口时清空两项并禁用。
- 在 `src/App.tsx` 用现有 `effectiveDocumentLanguage`、`busy` 和标签模式字段生成投影。有效语言、可用性和任一勾选变化时刷新版本，包括 Untitled 经 Syntax 切入或离开 Markdown。事件及实际更新前复核活动标签、文档身份、有效语言和锁定状态。复用 `handleMarkdownPreviewToggle`、`handleMarkdownWysiwygToggle` 与 `src/tabSession.ts` 的互斥更新，保留 WYSIWYG 切换时清理 Format 提示的行为。
- 移除 Markdown 的两个工具栏按钮及专属样式，保留共享样式中仍有调用方的部分。独立 Mermaid 工具栏入口留待 T07-05，由该任务把同一个 `View > Preview` 接到 Mermaid 标签。Sequence、Format、导出及整条工具栏布局由其既定后续任务处理。

## 独立验收

| 编号 | 通过标准 |
| --- | --- |
| A01 | Markdown 标签从 `View > Preview` 进入源码与预览分栏，从 `View > WYSIWYG` 进入所见即所得。两项互斥，重复点击已选模式回到源码单栏，菜单勾选始终反映实际视图。窗口内的 Markdown 重复按钮已移除。 |
| A02 | 两个 Markdown 标签分别保留各自的模式。切到普通文本或 Mermaid 时两项禁用且未勾选，Mermaid 原按钮仍可用。Untitled 经 Syntax 改为 Markdown 后可使用两项。只读 Markdown 能切换视图且编辑仍受限。 |
| A03 | 启动、锁定、快速切换标签或语言时，旧版本命令不改变任何标签的模式或留下错误勾选。模式切换保留源码、未保存编辑和脏状态。 |

采用 **L3**，勾选、禁用与事件顺序涉及 AppKit 和 WebKit。通过 `src/App.test.tsx` 的原生事件入口迁移现有模式测试，并补上投影与过期事件覆盖。通过 `src/platform.test.ts` 核对 IPC 契约，在 Rust 覆盖两项勾选与现有投影队列门禁。实施后运行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml` 和 `npm run tauri -- build --bundles app`。

macOS release 以两份 Markdown 和一个普通文本标签检查菜单勾选随标签切换，复验只读、锁定、退出模式及原生 View 偏好。全菜单组合、窗口拖动和关闭保护由 T07-09 验收。实际验证与完成确认记入 `RESULT.md`。

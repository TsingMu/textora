# TASK · T07-07 将代码块格式化迁入 macOS Edit 菜单

- **状态**：`ready` · r1 · 2026-12-02。依据 [菜单迁移 SPEC r1](../../../features/macos-native-editor-menu.md) AC-1、AC-4，沿用 [Markdown 代码块格式化规格](../../../features/markdown-fenced-code-formatting.md) 的语言支持、失败提示和一次撤销规则。
- **依赖**：[T07-04 的 Markdown 视图](../T07-04-markdown-view/RESULT.md) 与 [T07-06 的 Edit 菜单及选区门禁](../T07-06-column-sequence/RESULT.md) 均已确认。代码基线 `9faa562421f3ec66a3c09dbd1de04520b47feffa`，规划前工作区干净。
- **规模与风险**：Medium / high。一个入口迁移，涉及异步修改源码。重点验证原菜单事件和迟到结果始终指向同一个代码块，完成后由 Codex 做完整 Review。

## 实施范围

- 在 `src-tauri/src/lib.rs` 的 Edit 菜单中接在 `Fill Column Sequence` 下添加 `Format Code Block`，初始禁用。扩展 `EDITOR_MENU_COMMANDS`、`editor_menu_item`、菜单投影和 `src/platform.ts`。复用 T07-06 的固定命令、版本、队列和窗口世代门禁。此项无新增快捷键，Rust 只接收可用性。
- 在 `src/App.tsx` 接到现有 `handleFormatClick` 的格式化流程，由事件给出已核对的活动标签与文档身份，避免长期注册的监听器读取旧渲染闭包。可编辑 Markdown 源码与分栏 Preview 的源码区均可用。非 Markdown、WYSIWYG、只读、锁定或正在格式化时禁用。源码区光标不在可格式化块内时仍可调用，沿用原有非阻塞提示；保留未闭合、语言不支持、无效内容和超限的区别。
- 复用 `src/Editor.tsx` 的 CodeMirror 上下文检查方式。菜单投影绑定源码视图、文档快照和现有命令使用的主选区起点，派发前复核，拒绝同标签移动到另一代码块后的旧命令。使用当前 Editor 状态识别目标，避免仅在计算菜单可用性时对整篇正文执行额外解析。异步调用继续通过 `formatInFlightRef` 拦截重复请求，并在提交前由 `formatFenceInEditorView`／`executeFenceFormat` 检查目标块、内容和编辑权限。切换标签或视图、进入锁定状态以及无法确认原块时拒绝写回；不能因为另一代码块内容相同就将结果写到那里。区分防重复用的菜单版本和提交用的已捕获目标，避免禁用在途命令时使合法结果自失效。
- 移除旧 `Format` 按钮和专属 CSS，保留导出仍使用的共享样式。继续复用格式化器、语言注册表和 CodeMirror 事务。验证格式化紧接输入时也能分别撤销，必要时沿用 T07-06 的历史隔离。导出及整条工具栏布局由 T07-08、T07-09 承接。

## 独立验收

| 编号 | 通过标准 |
| --- | --- |
| A01 | 从 `Edit > Format Code Block` 格式化 Markdown 源码或 Preview 左侧源码中光标所在的闭合代码块。仅目标块内容变化，一次撤销恢复原文。紧接着键入可先撤销输入，再撤销格式化。窗口旧按钮已移除。 |
| A02 | 非 Markdown、WYSIWYG、只读、锁定或正在格式化时菜单不可用。有效源码视图中的块外、未闭合或不支持语言等调用保留原提示，失败保持原文和撤销历史。 |
| A03 | 排队命令在切换标签、视图、光标目标或锁定后不得开始修改。异步处理中重复命令只启动一次，原目标失效后的结果不会写入任何其他代码块或标签，旧提示不出现在新标签。 |

采用 **L3**。将 `src/App.test.tsx` 的原按钮用例迁到原生事件入口，补覆盖同标签换块、相同内容的不同块、重复事件、锁定及迟到结果。沿用 Editor 与格式化器测试，核对 IPC 和原生菜单投影。实施后运行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml` 和 `npm run tauri -- build --bundles app`。

macOS release 用含两个 fenced code block 的临时 Markdown 文档复验菜单、格式化后立即输入与两次撤销、Preview 源码可用、WYSIWYG 和只读禁用、块外提示。以可控异步测试覆盖旧事件及迟到结果。结果写入 `RESULT.md` 后交 Codex 完整 Review。全菜单组合及窗口级回归由 T07-09 承接。

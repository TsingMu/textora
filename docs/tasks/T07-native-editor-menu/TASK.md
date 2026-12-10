# TASK: T07 — 窗口命令迁入 macOS 原生菜单

- **层级 / 状态**：父 TASK · `complete` · r1 · 2026-12-10。用户已确认迁移方案，包括 PDF 和 Word 导出。验收见 [RESULT](RESULT.md)。
- **已确认规格**：[SPEC r1](../../features/macos-native-editor-menu.md)，SHA-256 `baec3d24df81026202a91a15cd9c25d037f854699148dba408cfb4f8d7be81bc`。
- **规模 / 风险**：Large / high。多个用户流程共用原生菜单桥接，涉及保存和切换活动标签。按独立入口验收，改变文件或编辑内容的子任务重点复核目标和旧事件拒绝。
- **基线**：`9f0402a3a7791e28fda1dfbe4ebc8a664a94d4f1`，规划前工作区干净。已有 T03 导出、T06 原生菜单偏好和各文件处理能力；无其他进行中任务。

## 共享契约

- `src-tauri/src/lib.rs` 的 `build_app_menu` / `on_menu_event` 负责固定原生菜单项和事件桥接。`src/platform.ts` 定义受限同步载荷和固定命令 ID。前端只同步可用性、勾选状态和菜单上下文版本；事件携带固定命令和其版本。Rust 不读取或处理文档、路径与导出载荷，不新增宽泛能力。
- `src/App.tsx` 继续持有活动标签、锁定、模式和编辑动作。每个菜单项复用该动作及其原有入口可用条件，执行前再比较活动标签和菜单上下文。即使 Rust 菜单尚未来得及变灰，启动未就绪、快捷键重复、旧事件及锁定状态都不能绕过 React 门禁。
- 每个子项在原生入口通过验证后移除自己的旧按钮，并将相关测试迁到原生事件入口。最终验收清理剩余工具栏布局，组合验证全部迁移命令。`⌥⌘N` 保留一条有效的快捷键处理路径，T07-06 迁入原生菜单时复用 CodeMirror 编辑事务。

## 拆分与依赖

| 子项 | 单一交付目标 | 依赖与状态 |
| --- | --- | --- |
| [T07-01](T07-01-open/TASK.md) | `File > Open…` 与 `⌘O` 可打开单个本地文件，并建立最小共享桥接 | 现有打开流程 · complete · [RESULT](T07-01-open/RESULT.md) |
| [T07-02](T07-02-save/TASK.md) | `File > Save` 与 `⌘S` 提供普通保存和首次保存 | 01 · complete · [RESULT](T07-02-save/RESULT.md) |
| [T07-03](T07-03-save-as/TASK.md) | `File > Save As…` 与 `⇧⌘S` 提供另存为 | 02 · complete · [RESULT](T07-03-save-as/RESULT.md) |
| [T07-04](T07-04-markdown-view/TASK.md) | `View` 提供 Markdown 的 Preview 和 WYSIWYG 模式切换 | 03 · complete · [RESULT](T07-04-markdown-view/RESULT.md) |
| [T07-05](T07-05-mermaid-preview/TASK.md) | Mermaid 标签的 `View > Preview` 连接其独立预览 | 04 · complete · [RESULT](T07-05-mermaid-preview/RESULT.md) |
| [T07-06](T07-06-column-sequence/TASK.md) | `Edit > Fill Column Sequence` 从当前选择填充序列 | 05 · complete · [RESULT](T07-06-column-sequence/RESULT.md) |
| [T07-07](T07-07-format-code-block/TASK.md) | `Edit > Format Code Block` 格式化当前 fenced code block | 04、06 · complete · [RESULT](T07-07-format-code-block/RESULT.md) |
| [T07-08](T07-08-markdown-export/TASK.md) | `File > Export` 提供当前 Markdown 的 PDF 和 Word 导出入口 | 04 · complete · [RESULT](T07-08-markdown-export/RESULT.md) |
| [T07-09](T07-09-integration/TASK.md) | 移除残余工具栏布局并做组合验收 | 01～08 已确认 · complete · [RESULT](T07-09-integration/RESULT.md) |
| [T07-10](T07-10-tab-undo-isolation/TASK.md) | 隔离源码编辑器的跨标签撤销与重做历史 | 09 已确认 · complete · [RESULT](T07-10-tab-undo-isolation/RESULT.md) |

01～10 已确认。T07-10 修复跨标签撤销并通过受影响场景的实机复验，父模块结项。见[组合验收记录](RESULT.md)。

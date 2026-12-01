# 将窗口工具栏命令移入 macOS 菜单栏

> 状态：已确认 · r1 · 2026-12-01。确认的迁移范围包括 PDF 和 Word 导出。

## 目标

把 `Open…`、`Save`、`Save As…`、`Sequence`、`Preview`、`WYSIWYG`、`Export…` 和 `Format` 移入现有 macOS 菜单栏。已迁移的命令从窗口工具栏移除。标签栏、窗口拖动区域和保存状态照常可用。

| 原入口 | 迁移后的菜单 |
| --- | --- |
| `Open…` | `File > Open…`，`⌘O` |
| `Save` | `File > Save`，`⌘S` |
| `Save As…` | `File > Save As…`，`⇧⌘S` |
| `Export…` | `File > Export > PDF (.pdf)…` / `Word (.docx)…` |
| `Sequence` | `Edit > Fill Column Sequence`，保留原 `⌥⌘N` |
| `Format` | `Edit > Format Code Block` |
| `Preview` | `View > Preview`，随活动标签打开 Markdown 或 Mermaid 对应的预览 |
| `WYSIWYG` | `View > WYSIWYG` |

## 行为规则与验收

| 编号 | 可观察结果 |
| --- | --- |
| AC-1 | 所有命令可从上表的菜单位置找到，迁移完成后窗口里没有对应的重复按钮。标签切换、关闭、状态栏和窗口拖动正常。现有 `Word Wrap`、`Show Column Ruler` 与 `Syntax` 照常工作。 |
| AC-2 | `Open…` 沿用单文件选择及取消保护。`Save` 对新文档进入首次保存，对已打开文档按原路径保存。`Save As…` 沿用现有目标面板，格式、只读、冲突和未保存关闭保护保持。用菜单和快捷键都只能触发一次对应操作。 |
| AC-3 | `Preview` 和 `WYSIWYG` 的勾选对应活动标签当前模式，Markdown 两种模式继续互斥。Mermaid 标签使用其现有 Preview。无对应预览的文件类型、只读或锁定状态继续遵守各命令原有可用条件。 |
| AC-4 | `Fill Column Sequence` 操作原选择，仍可一次撤销；`Format Code Block` 继续作用于光标所在的 Markdown 代码块。切换标签、进入锁定状态或目标已失效时，旧菜单操作不能修改新文档。 |
| AC-5 | Markdown 的 PDF 与 Word 导出沿用现有快照、取消、错误提示和系统保存面板。导出包含未保存编辑，发起和取消都不改变 Markdown 源文件。 |

原生菜单使用当前标签的状态。启动或切换还未同步时，旧菜单项不能对新标签执行。格式、文件和编辑行为沿用既有规格；本次只迁移入口，不新增编辑器设置或工具栏自定义。实现顺序见 [T07 规划](../tasks/T07-native-editor-menu/TASK.md)。

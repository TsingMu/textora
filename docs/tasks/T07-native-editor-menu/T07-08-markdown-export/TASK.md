# TASK T07-08 · 将 Markdown 导出迁入 macOS File 菜单

- **状态** `ready` · r1 · 2026-12-09。父任务为 [T07 原生菜单迁移](../TASK.md)。
- **依据** [菜单迁移 SPEC r1](../../../features/macos-native-editor-menu.md) 的 AC-1 导出部分与 AC-5，沿用 [Markdown 导出规格](../../../features/markdown-export.md) 的 FR-1～FR-4、BR-1～BR-3。现有导出规格 FR-1 仍记录工具栏入口，迁移通过后同步该处入口描述。
- **依赖与基线** [T07-04](../T07-04-markdown-view/RESULT.md) 和 [T03 PDF/DOCX](../../T03-markdown-export/RESULT.md) 已通过；复用现有菜单桥接与 [T10 File 菜单](../../T10-file-menu-containing-folder/RESULT.md) 的版本校验。基线 `a068465090b4a1c8a3a90a6f5b7ee195ee06dd5d`，规划前工作区干净。
- **规模与风险** Medium / medium。单一 Export 入口及两个已有的格式动作，共用同一活动文档、快照和锁定规则。主要风险是旧菜单事件导出错误标签，或准备期间重复发起保存面板。

## 实施边界

1. `src-tauri/src/lib.rs` 的 `build_app_menu` 在 File 的 **Open Containing Folder** 后添加 **Export** 子菜单，包含 **PDF (.pdf)…** 和 **Word (.docx)…**。给两个子项独立固定 ID，纳入 `EDITOR_MENU_COMMANDS`。`editor_menu_item` 从 File 的嵌套 Export 子菜单定位，复用 `EditorMenuProjection`、投影队列和窗口重建禁用逻辑。两个格式共用同一个可用性投影，初始禁用。事件只携带命令和菜单版本。
2. `src/platform.ts` 扩展命令和菜单可用性。在 `src/App.tsx` 以活动标签的有效语言为 Markdown 且未忙碌作为启用条件，延续源码、Preview、WYSIWYG、只读文档以及通过 Syntax 设为 Markdown 的 Untitled。接收事件时校验当前菜单版本、活动标签、文档 ID、有效语言和锁定状态，进入 `handleMarkdownExport` 后再次复核目标并在首次异步操作前使用 `exportInFlightRef` 防重入。用发起当下同一文档的内容和名称生成快照，沿用导出等待、成功、取消、失败及清理逻辑。
3. 原生入口通过后移除 `.markdown-export-select`，清理该控件独占的导出样式。保留工作区导出通知、标题栏拖动与应用标识。PDF/DOCX 生成、Mermaid 本地渲染、`src-tauri/src/export.rs` 的系统保存面板、同路径保护和原子写入沿用现有实现。剩余工具栏结构及菜单整体回归由 T07-09 承接。

## 独立验收

| 编号 | 通过标准 |
| --- | --- |
| E01 | release 应用的 `File > Export` 可找到两个格式，窗口工具栏无重复入口。Markdown 源码、Preview、WYSIWYG、只读及临时 Syntax Markdown 可导出。纯文本、独立 Mermaid、启动恢复、另存为和导出忙碌期间均禁用。 |
| E02 | 两个格式从原生入口打开各自的系统保存面板并生成有效文件。输出包含发起导出时尚未保存的唯一标记。取消、失败或导出成功均保留原 Markdown 路径、磁盘字节和脏状态；结束后恢复可用性，PDF 临时打印快照被清理。 |
| E03 | 旧版本、跨标签、语言改变或锁定后的命令不会调用导出 IPC。一次导出尚未结束时连续点选或交替发出两种格式，只产生一次导出请求。 |

**验证等级 L3**，因为新增原生嵌套菜单和系统保存面板交互。仓库根目录待执行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`cargo test --manifest-path src-tauri/Cargo.toml --locked`、`npm run tauri -- build --bundles app` 和 `git diff --check`。将 `src/App.test.tsx` 现有 PDF/DOCX 快照和失败用例改用原生命令触发，覆盖上表的状态与竞态；用已有平台与 Rust 菜单测试覆盖投影字段、固定命令和过期版本。

macOS release 用临时 Markdown 样例，在不同编辑视图从 File 菜单实际生成 PDF 和 DOCX，打开输出核对未保存标记，并比较导出前后的源文件哈希及页签 Modified 状态。另做一次真实的保存面板取消和锁定态检查。失败及迟到事件可用定向自动化佐证。按 E01～E03 记录同目录 `RESULT.md`，交 Codex 聚焦确认。T07-09 承接其余菜单组合回归，当前子项所列验证在本项完成。

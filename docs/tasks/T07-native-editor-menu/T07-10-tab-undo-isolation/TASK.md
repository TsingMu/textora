# TASK T07-10 · 隔离源码编辑器的跨标签撤销历史

- **状态** `ready` · r1 · 2026-12-10。父任务 [T07](../TASK.md) 的结项阻塞项。
- **需求依据** [T07-09 的 P1 复现与复核](../T07-09-integration/RESULT.md#偏差与观察)，关联 [原生菜单迁移](../../../features/macos-native-editor-menu.md) AC-1、AC-2、AC-4。沿用 [多标签](../../../features/multi-tab-session.md)、[未保存文档语法模式](../../../features/unsaved-document-language-mode.md) 和 [外部文件同步](../../../features/external-file-change-sync.md) 的隔离与编辑器生命周期约束。
- **基线与依赖** `f1d9ef741478cf5d29ee025f6b33c66460206412` 加工作区中已确认、未提交的 T07-09 布局、测试和父子验收文档。T07-09 已确认可作为前置产物。规划前这批工作区改动需保留。
- **规模与风险** Medium / high。一个源码撤销隔离问题。当前一次撤销就可能把上一标签的正文带入当前标签，随后正常保存或退出时保存可将错误正文写盘，须做 Codex 完整 Review。

## 实施边界

1. `src/Editor.tsx` 的正文同步 `useLayoutEffect` 当前将整段替换派发到同一个 CodeMirror 历史。普通内容同步应以 `Transaction.addToHistory.of(false)` 排除本次事务，切换时还要替换历史归属，避免旧编辑或重做被映射到新文档。复用现有 `EditorView` 和 CodeMirror 公开状态 API，按文档切换编辑器状态或历史，将当前会话的内存历史与对应正文、选区绑定。避免用 React `key` 重挂载源码编辑器，保持语言重配、光标、选择与滚动的现有契约。
2. `src/App.tsx` / `src/tabSession.ts` 用标签和对应的文档身份管理历史，保留仍打开标签各自的撤销和重做，关闭后清理。区分首次保存或 Save As 的路径改绑与真正采用新正文，后端 ID 或显示路径变化本身不能把同一份连续编辑当成其他文档。外部刷新、冲突重载等同步不产生用户编辑历史，后台正文变化后仅恢复与当前正文兼容的历史，无法对齐时丢弃该失效记录。继续走既有内容通知、脏状态和保存路径。
3. 范围是源码编辑器及分栏 Preview 中同一源码编辑器，兼顾现有序列填充和代码块格式化撤销。延用 WYSIWYG 自身的控件级撤销、原生 Edit 菜单和文档 IPC。历史只保留在本次打开的标签会话中。

## 独立验收

| 编号 | 通过标准 |
| --- | --- |
| U01 | 编辑 A 或为 A 留下可重做操作，切到已保存且未编辑的 B 或新建 Untitled，执行撤销和重做均不引入其他文档的正文，也不改变目标路径、脏状态或磁盘字节。用不同正文和相同正文的两个标签覆盖身份判断。 |
| U02 | A、B 分别编辑并反复切换，各自的撤销和重做仍有效。关闭标签后同路径重开无旧历史。首次保存和另存为的连续编辑保留本标签的有效历史；外部更新后不会撤销回同步前的磁盘版本或变脏。 |
| U03 | 在最终 macOS release 隔离候选用临时文件通过 `⌘Z` 和 `Edit > Undo` 复验 U01，确认同标签撤销、重做、序列填充与代码块格式化仍正确。对两个临时文件主动保存并核对绝对路径和实际字节，另复验关闭或退出时的未保存保护，确认 AC-1、AC-2、AC-4 的受影响组合行为。 |

**验证等级 L2 + L3**。在 `src/Editor.test.tsx` 验证历史及非编辑同步，在 `src/App.test.tsx` 复现并覆盖标签切换与写盘归属。仓库根目录待执行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`cargo test --manifest-path src-tauri/Cargo.toml --locked`、`npm run tauri -- build --bundles app`、`git diff --check` 和 `git diff --cached --check`。记录用例、最终候选哈希及 U01～U03 证据于同目录 `RESULT.md`。

Codex 完整 Review 通过且受影响的实机组合复验齐备后，更新 T07 父 RESULT；T07-09 的未受影响证据按原候选范围引用。

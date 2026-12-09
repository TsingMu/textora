# TASK T08 · 按所选语法模式补全首次保存扩展名

- **状态** `ready` · r1 · 2026-12-09
- **需求依据** 用户确认的新建文档首次保存补扩展名需求，见[未保存文档语法模式 FS-01、FS-02](../../features/unsaved-document-language-mode.md#验收条件)，规格 SHA-256 `b2a29eacea61513e3c36040bb08b0f53bbe333b9fd17ac42b47a54ab3b28f1e2`。首次保存和 Save As 共用[内嵌目标面板](../../features/save-as-inline-target-panel.md#行为规则与边界情况)。
- **依赖与基线** `9faa562421f3ec66a3c09dbd1de04520b47feffa`。已有临时 Syntax、首选扩展名映射、目标面板和[原生 Save 入口](../T07-native-editor-menu/T07-02-save/RESULT.md)。规划前 Backlog 和 T07 的父 TASK、当前索引及未跟踪的 T07-07 目录已有文档改动。T07-07 保持原有队列顺序，T08 的实现不依赖该项。
- **规模与风险** Medium / high。单一命名行为连同同一保存链路的冲突保护可独立验收。实际写入目标会变化，若预览和写入使用不同名称可能覆盖用户文件，完成时做完整 Review。

## 实施边界

1. `src/languageRecognition.ts` 复用 `PREFERRED_SUFFIXES` 和现有扩展名判断，保持 `suggestedSaveFileName` 的预填行为。新增或提取仅给首次保存确认使用的文件名补全逻辑。已有扩展名保留原样。以 Markdown 为例，`notes` → `notes.md`、`.env` → `.env.md`、`notes.` → `notes.md`、`notes.CUSTOM` → `notes.CUSTOM`。`Plain Text` 原样保存。
2. `src/App.tsx` 的 `openSaveAsPanel` 用发起保存的无路径标签取得其临时 Syntax。在 `handleSaveAsConfirm` 先对输入执行现有文件名校验，再计算并显示最终名称。用同一目录授权和最终名称调用 `previewSaveTarget`，无冲突时把该目标传给 `performSaveAs`，有覆盖提示时保留已经检查的最终名称供再次确认使用。用户改名或换目录后清除覆盖确认，重新预览。保持面板版本、标签身份和关闭意图的既有门禁。
3. `handleSaveCommand` 和 `handleCloseSave` 共用这段首次保存逻辑。成功后按可信 `DocumentDescriptor` 关联实际路径、清除临时 Syntax 并重识别语言；取消或失败保留编辑和临时 Syntax。已保存文档的普通 Save 和 Save As 走现有规则。沿用 `src/platform.ts` 的二进制 IPC 和 `src-tauri/src/ipc.rs` 的目录授权、文件名校验、冲突与落盘保护。

## 验收与验证

- **FS-01** 在 `src/languageRecognition.test.ts` 覆盖映射及命名边界，包括已有未知扩展名、前导点和末尾点。在 `src/App.test.tsx` 更新原先允许 `notes` 无扩展名落盘的用例，检查预览参数、写入文件名 header、保存后的实际文件名和语言。覆盖已有其他扩展名、`Plain Text`、已保存文档 Save As 和关闭时首次保存。
- **FS-02** 在 `src/App.test.tsx` 验证补全目标已存在时需用户确认、已在其他标签打开时不发起写入。覆盖确认使用预览过的名称，编辑文件名或更换目录后重新预览，取消和写入失败时保留未保存编辑与临时语法模式。无效文件名继续在补全前被拦截。
- **L3**，因为用户从内嵌面板确认后会写入真实磁盘路径。仓库根目录待执行 `npm run check`、`npm run tauri -- build --bundles app`、`git diff --check`。用构建的 macOS `Textora.app` 在临时目录通过 `⌘S` 保存一个改名的 Untitled Markdown 文档，核对 `.md` 文件的实际路径和内容；再用已有的同名 `.md` 文件验证覆盖提示显示完整目标，确认前原文件字节保持一致，取消后草稿仍在。用带不同显式扩展名的文件验证路径和语言按实际名称识别。若改动扩大到 Rust，再运行相关 Rust 格式检查与测试。
- 在同目录交付 `RESULT.md`，逐项记录 FS-01、FS-02 的实际验证证据、偏差及 Review 结论。规格的新验收项在验证通过后勾选。

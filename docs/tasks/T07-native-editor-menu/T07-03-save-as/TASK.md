# TASK: T07-03 — 从 macOS File 菜单另存为

- **状态**：`complete` · r1 · 2026-12-02，已通过[验收与复审](RESULT.md)。见[当前任务](../../current.md)。所属 [T07](../TASK.md)，依据父 TASK 锁定的 [SPEC r1](../../../features/macos-native-editor-menu.md) AC-1、AC-2 的另存为部分。
- **依赖**：[T07-02](../T07-02-save/RESULT.md) 已完成。基线为 `607d0f5e2b92ce878050a7227b5faf5de6aa76ff`，规划前工作区干净。沿用[另存为内嵌目标面板](../../../features/save-as-inline-target-panel.md)与[多标签会话](../../../features/multi-tab-session.md)规则。
- **规模与风险**：Medium / high。单一另存为命令及其系统快捷键，复用现有面板和写入流程。目录授权、覆盖与标签关联必须始终归属同一文档，完成时做完整 Review。

## 实施边界

- 在 `src-tauri/src/lib.rs` 的 `build_app_menu` 中将 `Save As…` 放在 `Save` 下方，使用原生 `CmdOrCtrl+Shift+S`，初始禁用。扩展 `FILE_MENU_COMMANDS`、`sync_editor_menu` 和 `src/platform.ts` 的 `EditorMenuCommand`。沿用同一个菜单版本发布 Open、Save、Save As 的可用性，快捷键和菜单共用一个事件入口。
- 在 `src/App.tsx` 沿用 `canSaveAs` 的条件。未锁定且关联现有文件的标签可另存，涵盖干净和只读的源文档。Untitled 继续从 Save 进入首次保存。接入现有 `editorMenuContextRef` 的版本、活动标签、文档身份及锁定检查。复用 T07-02 的 `openSaveAsPanel`、面板目标校验与取消版本门禁，让两个原生命令都先锁定并复核发起标签，再准备目标。目录选择、目标预览与确认写入均复核对应的面板版本和目标。沿用按原标签与文档 ID 提交结果的方式。
- 验证新入口后移除 `.save-as-button` 和该选择器的样式。迁移相关按钮测试到原生事件入口。保留既有目录授权、二进制写入、右下角格式选择、同路径冲突保护和关闭时的保存流程。范围止于另存为入口和必要的事件保护。

## 独立验收

| 编号 | 通过标准 |
| --- | --- |
| A01 | `File > Save As…` 与 `⇧⌘S` 都只打开一个内嵌目标面板，且使用当前文件名和目录。窗口工具栏的旧按钮已移除。`⌘S` 继续区分普通保存与首次保存。 |
| A02 | 另存到新目标后，文件包含当前编辑并使用所选编码与换行，源文件字节不变，当前标签关联新路径，后续 Save 写入新路径。只读源可另存到可写目标，同路径仍遵循普通保存的冲突及只读保护。 |
| A03 | Untitled、启动恢复和锁定期间的另存为入口禁用。重复或切标签后迟到的事件不另开面板、不提交其他标签。取消面板、目录选择或尚未返回的目标预览后，没有写盘，原关联及编辑均保留。已有目标仍须确认覆盖，已在其他标签打开的目标仍被拒绝。 |

建议 **L3**。运行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml` 和 `npm run tauri -- build --bundles app`。在 `App.test.tsx` 与 `platform.test.ts` 验证入口、可用性、旧事件、重复触发与已有目标保护。在 macOS release 的临时目录用 `File > Save As…` 保存副本，用编辑器焦点下的 `⇧⌘S` 打开并取消，比较源文件、副本及后续 `⌘S` 写入的字节。复测锁定、Untitled 禁用及 `⌘O`。组合回归由 T07-09 承接，实际验收和 Review 结论记入 `RESULT.md`。

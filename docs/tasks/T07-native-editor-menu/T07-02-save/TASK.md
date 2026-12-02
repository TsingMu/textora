# TASK: T07-02 — 从 macOS File 菜单保存当前文档

- **状态**：`complete` · r1 · 2026-12-02，见[验收记录](RESULT.md)。所属 [T07](../TASK.md)，依据父 TASK 锁定的 [SPEC r1](../../../features/macos-native-editor-menu.md) AC-1、AC-2 的 Save 部分。
- **依赖**：[T07-01](../T07-01-open/RESULT.md) 已完成。代码基线为 `c961bb9fb82ed86956241963b7265b47f911130a`，规划前工作区干净。保存语义沿用[普通保存](../../../features/save-opened-file.md)及现行[内嵌目标面板](../../../features/save-as-inline-target-panel.md)。
- **规模与风险**：Medium / high。两个入口调用同一个 Save 命令，由活动文档是否关联路径决定现有保存分支，可在一项独立验收。菜单事件迟到或重复会影响真实文件与未保存状态，完成时做完整 Review。独立的 `Save As…` 菜单与快捷键由 T07-03 交付。

## 实施边界

- 在 `src-tauri/src/lib.rs` 的 `build_app_menu` 中将 `Save` 放在 `Open…` 下方，使用原生 `CmdOrCtrl+S`，初始禁用。扩展 `sync_editor_menu`、`on_menu_event` 及 `src/platform.ts` 的 `EditorMenuCommand`，复用同一个版本和监听，按固定命令路由，原子同步同一版本的 Open、Save 可用性。菜单载荷只含可用性、固定命令和版本，继续复用现有文档 IPC 与原生关闭项。
- 在 `src/App.tsx` 沿用 `canSave` 条件。非只读且未锁定时，未关联路径的标签可首次保存，已关联路径的标签须有修改。前端处理事件时复核同步版本、活动标签、文档身份及实时可用性，拒绝启动、锁定、切标签后迟到及重复事件。监听从当前会话取保存目标和内容，复用 `handleSaveClick` 的分派、`requestSave` / `runSavePipeline` 和 `openSaveAsPanel`。发起流程前同步占用该命令，普通保存的响应仍按原标签和文档 ID 归属。保留既有冲突与失败处理、内嵌首次保存面板、右下角格式设置和关闭流程。
- 验证原生入口后移除窗口 `.save-button` 和专属样式。将现有按钮测试接到模拟原生事件。保留窗口的 `Save As…` 入口，继续用其覆盖已有路径另存。

## 独立验收

| 编号 | 通过标准 |
| --- | --- |
| S01 | `File > Save` 与 `⌘S` 均可把活动脏标签保存到原路径，成功后清除该标签的未保存标记。每次操作只写一次，其他标签与文件不受影响。窗口工具栏不再显示原 Save 按钮。 |
| S02 | Untitled 通过同一命令进入现有首次保存面板。取消后文档与未保存编辑仍在。确认后文件内容、所选格式和标签路径正确，后续 Save 写回该路径。 |
| S03 | 干净的已保存文件、只读文件与锁定状态下 Save 禁用。后台保存期间切换标签后，旧事件或旧保存响应都不能写入新活动标签。重复命令只产生一次写入或首次保存面板；模拟保存冲突时保留编辑和提示，禁止静默覆盖。 |
| S04 | `File > Open…` 和 `⌘O` 仍使用同一打开流程。打开与 Save 的可用性分别反映当前文档状态，关闭窗口及现有另存为入口可继续使用。 |

建议 **L3**。运行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml` 及 `npm run tauri -- build --bundles app`。在 `App.test.tsx` 和 `platform.test.ts` 覆盖菜单投影、目标校验、重复、普通保存、首次保存与失败路径。macOS release 用临时双标签样例，以菜单保存已打开文件，再用 `⌘S` 验证首次保存的取消、确认和后续原路径保存。比较写盘内容、格式和其他文件原文，验证编辑焦点下快捷键、禁用状态及 `⌘O` 回归。全菜单组合和关闭保护回归由 T07-09 承接。交付 `RESULT.md`，记录 S01～S04 实际证据及 Review 结论。

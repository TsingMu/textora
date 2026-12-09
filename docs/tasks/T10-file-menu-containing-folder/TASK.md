# TASK T10 · 从 File 菜单打开当前文件所在文件夹

- **状态** `ready` · r1 · 2026-12-09。[T09 已通过验收](../T09-open-containing-folder/RESULT.md)。
- **需求依据** 本次用户补充的原生 File 菜单入口。见[功能规格](../../features/open-containing-folder-in-finder.md) AC-4。沿用 [T09](../T09-open-containing-folder/TASK.md) 的可信文档路径和 Finder 行为。
- **基线与依赖** T09 已提交并推送，基线 `99274171a88d8a877cde185658994f5eeb941e2b`。开始前工作区仅有 T10 规划及关联文档。已有原生 File 菜单、版本化菜单投影和受限 Finder IPC。Medium / medium，单一原生菜单入口，风险集中在过期点击误用新活动标签或另存为后的关联。

## 实施

1. 在 `src-tauri/src/lib.rs` 的 `build_app_menu` 将 **Open Containing Folder** 放在 **Save As…** 下方，随现有 File 命令注册和同步。复用 `EditorMenuProjection`、`sync_editor_menu` 和事件版本校验。菜单初始禁用，本期沿用现有快捷键分配。
2. 在 `src/platform.ts` 扩展 `EditorMenuCommand` 与可用性参数。在 `src/App.tsx` 由未锁定、已有可信路径的活动标签产生菜单目标。投影依赖同时包括标签 ID、文档 ID 和路径，另存为沿用同一 ID 时也更新版本。事件仅作用于仍有效的投影目标，复用现有 `openContainingFolder` 调用和失败提示。文件标签右键仍以命中的标签为目标。
3. 由 `App.test.tsx` 和 Rust 现有原生菜单测试覆盖新增命令、启用与禁用、活动标签切换及同 ID 改绑时过期事件拒绝。重点验证 File 菜单和右键菜单分别指向当前活动标签与被点击标签。

## 验收与验证

- **AC-4 / L3**。仓库根目录待执行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`cargo test --manifest-path src-tauri/Cargo.toml`、`npm run tauri -- build --bundles app` 和 `git diff --check`。macOS release 实机用不同目录中的同名文件，分别验证 File 菜单随活动标签切换打开父目录，另存为后打开新目录，Untitled 和另存为面板打开期间菜单项禁用。复测右键后台标签仍定位被点击的文件夹。
- 同目录交付 `RESULT.md`，记录自动化与实机证据，交 Codex 聚焦确认。

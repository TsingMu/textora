# TASK: T07-01 — 从 macOS File 菜单打开文件

- **状态**：`complete` · r1 · 2026-12-01，见[验收记录](RESULT.md)。所属 [T07](../TASK.md)，对应 [SPEC](../../../features/macos-native-editor-menu.md) AC-1、AC-2 的打开文件部分。代码基线沿用父 TASK。
- **规模 / 风险**：Medium / medium。一条可独立验收的打开入口，连同原生菜单启动同步。主要风险是从系统菜单重复打开面板或在其他文件操作期间误触发。

在 `src-tauri/src/lib.rs` 的 `File` 菜单添加 `Open…` 与 `⌘O`，保留系统关闭窗口项。`src/platform.ts` 接入父 TASK 的固定命令与同步协议，`src/App.tsx` 用当前打开条件调用原 `handleOpenClick`，移除窗口内 `Open…`。现有 `runOpenPipeline`、系统文件面板、Finder 文件关联和拖放不换入口内核。按版本和打开中的同步门禁拒绝重复、残留或不可用事件。

建议 L3。在 `platform.test.ts` 与 `App.test.tsx` 通过模拟原生事件验证打开、取消、启动/锁定、迟到与重复事件；检查活动标签和其他未保存内容。运行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml` 及 `npm run tauri -- build --bundles app`。macOS release 实测 `File > Open…` 和 `⌘O` 各只进入一次系统文件面板，普通打开和取消正常。后续全菜单组合回归由 T07-09 承接。完成门禁及验收实际结果写入 `RESULT.md`。

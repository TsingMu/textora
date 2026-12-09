# RESULT · T10 从 File 菜单打开当前文件所在文件夹

- **状态** `complete` · TASK r1 · 2026-12-09。基线 `99274171a88d8a877cde185658994f5eeb941e2b`。
- **交付** macOS 原生 **File > Open Containing Folder** 位于 **Save As…** 下方。命令按活动标签的当前路径启用，复用文件标签右键的受限 Finder IPC 和失败提示。

## AC-4 验收

- **自动化 PASS**。覆盖 Untitled 禁用、切换同名文件时只提交活动文档 ID、拒绝上一个标签的旧事件、另存为期间禁用、同一文档改绑后的旧事件拒绝及右键仍可用。Rust 测试覆盖固定命令映射和队列中的旧菜单版本。
- **macOS 实机 PASS**。打开两份同名 `same.txt`。原生 File 菜单分别在 Finder 打开 `Active folder` 和 `后台 目录`。活动标签保持在 `后台 目录` 文件时，右键另一标签仍打开 `Active folder`。另存为面板打开和新建 Untitled 两种状态下，系统菜单均显示禁用。另存为到 `Save As folder` 后，File 菜单打开这个新目录，Finder 中可见实际的 `same.txt`。

## 验证

- **PASS**。仓库根目录 `npm run check` 退出 0，31 个文件、799 项通过。`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` 与 `cargo test --manifest-path src-tauri/Cargo.toml --locked` 退出 0，195 项 Rust 测试通过。`git diff --check` 和 `git diff --cached --check` 退出 0。
- **PASS**。`npm run tauri -- build --bundles app` 退出 0，release 主程序 SHA-256 为 `726609d2e313a612357d83bfb7fc713dc3a667cad10ea33e644e342b0b729412`。构建仍有 Vite 大分块提示。
- macOS 26.5（25F71）/ arm64。实机用独立 bundle ID、临时 HOME 和严格签名校验通过的隔离副本，目录为 `/private/tmp/textora-t10-qa.PXU4pS`，副本主程序 SHA-256 为 `999ea4e2c7e01cb76c9829ea0c211ea6e48b7ca6ec23151dcafc47c4fcde6dac`。临时日志为 `/tmp/textora-t10-frontend.log`、`/tmp/textora-t10-rust.log` 和 `/tmp/textora-t10-build.log`。

## 聚焦复核

已核对 Rust 固定菜单项、可用性投影与命令版本，以及前端执行前对活动标签、文档 ID 和路径的复核。另存为保留文档 ID 时，路径变化仍参与菜单投影。两个入口复用已验收的可信路径解析与失败提示。无待修问题，无需修复说明。

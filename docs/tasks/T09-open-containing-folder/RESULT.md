# RESULT · T09 在 Finder 中打开文件所在文件夹

- **状态** `complete` · TASK r3 · 2026-12-09。基线 `024af4096272c0645f618b65b931e0cd389d855a`。
- **交付** 有磁盘路径的文件标签新增 **Open Containing Folder**。IPC 仅从主窗口接收文档 ID，Rust 解析可信路径并调用 AppKit 打开其直接父目录。

## 验收

| 条款 | 证据 |
| --- | --- |
| AC-1 | 自动化与实机 **PASS**。右键后台 `same.txt` 打开含中文和空格的 `后台 目录`。回到 Textora，原活动标签仍显示原内容、追加的测试编辑与 Modified 状态。Control 点按活动 `same.txt` 打开 `Active folder`。Escape 和点击菜单外均关闭菜单，Return 执行。r3 复验确认菜单项使用底色表示焦点，Return 仍打开正确的后台目录。 |
| AC-2 | 自动化与实机 **PASS**。Untitled 的菜单没有本命令。首次保存 `first-t09.txt` 后 Finder 显示 `Active folder/first-t09.txt`。另存为后同一标签打开 `Save As folder/first-t09.txt`。磁盘检查确认首次保存和另存为的文件均存在，两个同名样例的原始字节保持一致。进入 Save As 时旧菜单失效由自动化覆盖。 |
| AC-3 | 自动化 **PASS**。未知、未采用及已关闭 ID 被拒绝。父目录不存在或并非目录时拒绝；文件缺失而父目录存在时可定位父目录。前端覆盖失败提示、关闭提示和标签关闭后的迟到失败。 |

## 验证与交接

- **PASS**。仓库根目录 `npm run check` 退出 0，31 个文件、798 项前端测试通过。`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` 及 `cargo test --manifest-path src-tauri/Cargo.toml --locked` 退出 0，195 项 Rust 测试通过。
- **PASS**。`npm run tauri -- build --bundles app` 退出 0。r3 release 主程序 SHA-256 为 `a321a5771b188ab84e2216125812f10168f1e7c6039554859020d1f07159b510`。构建仍有 Vite 大分块提示。Git 工作区和暂存区差异检查通过。
- **PASS**。macOS 26.5（25F71）/ arm64，在 `/private/tmp/textora-t09-qa.VXCRtv` 使用独立签名和临时 HOME 启动隔离候选。r2 完成完整 Finder 交互，r3 仅调整菜单焦点外观并复测定位。两轮隔离副本的主程序 SHA-256 分别为 `2736105cb1018593a5856098cf46344e9192aee034660c9abe0b353cedc6dc8f` 和 `07f520f59a83808a9b51935b2b8bb01a671fcc2e00d3205be70ecacea0dcebad`，签名校验均通过。失败提示使用自动化证据。
- 临时日志位于 `/tmp/textora-t09-frontend-r3.log`、`/tmp/textora-t09-rust-final.log` 和 `/tmp/textora-t09-build-r3.log`。r3 复用 Rust 验证结果，Rust 源码和配置与 r2 相同。

## 聚焦复核

已核对菜单命中目标、文档改绑和关闭后的失效路径、可信目录解析、主窗口限制、Tauri capability 和失败回包归属。T09 的 AC-1 至 AC-3 均已确认。未发现待修问题，无需修复说明。原生 File 菜单入口的 AC-4 由 [T10](../T10-file-menu-containing-folder/TASK.md) 承接。

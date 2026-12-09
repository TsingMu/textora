# RESULT · T07-08 将 Markdown 导出迁入 macOS File 菜单

- **状态** `complete` · TASK r1 / SPEC r1 · 2026-12-09。Codex 聚焦确认通过。基线 `a068465090b4a1c8a3a90a6f5b7ee195ee06dd5d`。
- **交付** macOS 原生 **File > Export** 位于 **Open Containing Folder** 后，含 **PDF (.pdf)…** 与 **Word (.docx)…**。两项共用同一可用性投影，按活动标签有效语言为 Markdown 且未忙碌启用；事件只带固定命令与菜单版本，执行前复核菜单版本、活动标签、文档 ID、有效语言和锁定状态，并在首次异步操作前用 `exportInFlightRef` 防重入。移除工具栏 `.markdown-export-select` 及其独占的 `.preview-toggle` 样式和窄屏媒体块。
- **差异归属** 基线上 `docs/tasks/T07-native-editor-menu/TASK.md` 与 `docs/tasks/current.md` 的规划改动来自 Codex，原样保留。`docs/features/markdown-export.md` 的 FR-1 入口描述已同步为 `File > Export`。

## 验收

| 验收项 | 结果与证据 |
| --- | --- |
| E01 | **PASS**。实机 File 菜单为 Open…、Save、Save As…、Open Containing Folder、Export ▸ PDF (.pdf)… / Word (.docx)…；窗口 AX 树无导出下拉，截图确认工具栏无重复入口。Markdown 源码、Preview、WYSIWYG、只读 `Locked.md`、Untitled + Syntax Markdown 均启用；Untitled（Plain Text）、`Plain.txt`、`Diagram.mmd`、另存为面板打开期间和导出保存面板期间均禁用。启动恢复未完成时禁用由自动化覆盖：恢复期活动标签仍是占位 Untitled，实机无法单独观察该规则。 |
| E02 | **PASS**。实机在源码视图导出 PDF（面板标题 Export PDF，默认名 `Notes.pdf`）、Preview 视图导出 DOCX（Export DOCX，默认名 `Notes.docx`）。PDF 1.3、A4、1 页，PDFKit 提取文本含未保存标记；DOCX 为 Microsoft Word 2007+，`word/document.xml` 与系统 `textutil` 提取均含标记。两次真实取消（Untitled 的 PDF、WYSIWYG 视图的 PDF）均无文件生成。导出前后源文件 SHA-256 均为 `9e1c980902565e7ccb27c7de7d8d8163123151860043d67c2457c1cbd9bc3c96`，状态栏与页签保持 Modified，结束后提示 PDF exported. / Word document exported.，入口恢复可用，输出目录无临时文件残留。自动化覆盖两格式输出含唯一标记、成功/取消/失败后路径与脏状态保留、无保存 IPC、可用性恢复及打印快照清理。 |
| E03 | **PASS**。实机在另存为面板打开时按下禁用的 Word 项，不出现保存面板；导出面板期间两项均为禁用。自动化覆盖旧版本、跨标签、语言改变和锁定态命令不调用导出 IPC；同一拍连续点选并交替格式、在途期间再次点选均只产生一次请求，结束后可发起另一格式。Rust 核对固定命令映射、投影字段和排队点击的旧版本。 |

## 验证

- 仓库根目录 `npm run check` exit 0，31 个文件、806 项通过（较基线新增 7 项）。`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` exit 0。`cargo test --manifest-path src-tauri/Cargo.toml --locked` exit 0，195 项通过。`git diff --check` 和 `git diff --cached --check` exit 0。
- `npm run tauri -- build --bundles app` exit 0，构建产物主程序 SHA-256 `04972554469980422d951c0285463c14637ac4b36a32389549e2da79374e9c2d`。沿用既有的 Vite 分块大小提示。
- 实机 macOS 26.5（25F71）/ arm64。隔离目录 `/private/tmp/textora-t0708-qa.kbjOk5`，副本使用独立 bundle ID、临时 HOME 和 ad-hoc 签名，严格签名校验 exit 0，重签后主程序 SHA-256 `d0a2bdabd9268a3d4b4966d4d0b538f9350b471d6fbe6b739d6279eb1ab9fc72`。用四份临时样例检查菜单与导出，结束时不保存退出，输入法已恢复。
- 日志为 `/tmp/textora-t0708-check-1.log`、`/tmp/textora-t0708-rust-1.log`、`/tmp/textora-t0708-build.log` 和 `/tmp/textora-t0708/qa-evidence.log`，均为临时路径。

## 偏差与观察

- 新增自动化首轮有 4 项失败，均为测试夹具问题：PDF IPC 载荷是 `{ fileName }` 而非字符串；恢复期活动标签为占位 Untitled；派发早于投影就绪；前一失败用例残留打印快照。仅修正测试，实现未变。
- Export 子菜单本身保持启用，仅两个格式项随投影启用或禁用。
- 随导出菜单引入的窄屏媒体块（≤980px 隐藏品牌与后端状态）一并移除，默认宽度下外观不变；剩余工具栏布局由 T07-09 承接。
- 既有观察，非本次引入：DOCX 输出权限为 0600（`src-tauri/src/export.rs` 临时文件 `mode(0o600)` 后 rename），PDF 为 0644。

## Review

Codex 聚焦复核通过。核对了固定命令与窗口销毁后的禁用路径、旧菜单版本与活动文档校验、同步防重入和两种导出的快照复用。独立复跑 `npm run check`（806 项）、Rust 格式检查和 `cargo test --manifest-path src-tauri/Cargo.toml --locked`（195 项），均退出 0。核对 release 与隔离候选的主程序哈希、隔离候选严格签名、样例源文件哈希、PDF 提取文本及 DOCX 文件完整性和 XML，证据与 E01～E03 一致。原生菜单和保存面板实际操作复用上述同候选实机记录。无可执行问题，无需修复说明。全菜单组合回归由 T07-09 承接。

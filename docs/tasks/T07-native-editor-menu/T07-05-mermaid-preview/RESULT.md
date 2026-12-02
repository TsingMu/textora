# RESULT · T07-05 将独立 Mermaid 预览迁入 macOS View 菜单

- **状态**：`complete`（Codex 已确认）· TASK r1 / SPEC r1 · 2026-12-02。基于 `32098934591b869f62c8062ec0b1d7e1ea625a99` 加本任务差异。
- **交付**：`View > Preview` 根据活动标签切换独立 Mermaid 或 Markdown 分栏，勾选随各标签的视图状态。移除独立 Mermaid 工具栏按钮。原生菜单分别同步两项可用性，不可用时清空各自勾选。前端切换语言时刷新版本，并在更新前复核标签、文档、语言和文档锁定状态。

| 验收 | 实际结果 |
| --- | --- |
| A01 | **通过**。macOS release 用 `.mmd` 的 View 菜单打开并关闭分栏，确认图表渲染、Preview 勾选、WYSIWYG 灰显和旧按钮已移除。`.mermaid` 也从同一菜单进入预览。Untitled 经 Syntax 切换的路径由自动化覆盖。 |
| A02 | **通过**。实机从 Mermaid 切到 Markdown 后可进入 WYSIWYG，再通过同一 Preview 进入 Markdown 分栏。切到纯文本后两项灰显。回到 Mermaid 时恢复该标签的预览和勾选。打开另存为面板期间两项禁用，Escape 后恢复。自动化另覆盖只读 Mermaid 的预览限制。 |
| A03 | **通过**。自动化覆盖跨标签和同一 Untitled 的 Markdown、Mermaid 相互切换后的旧事件。实机用有效源码渲染流程图，用无效源码确认预览区给出解析错误。未保存编辑在开关分栏后仍为 Modified，源文件与磁盘基线逐字节一致。 |

- `npm run check` 通过，31 个文件共 767 项前端测试。Rust 格式检查和 `cargo test --manifest-path src-tauri/Cargo.toml` 通过，共 183 项。
- `npm run tauri -- build --bundles app` 通过。隔离候选重签后 `codesign --verify --deep --strict` 通过。主程序 SHA-256 为 `f5f6e6e004e4706ab3d2d2703efd00a9c7993e8c42c9545b61ff0cb273906f5d`。
- macOS 26.5 / arm64，隔离 profile。脚本、AX 转储、截图与样例在 `/tmp/textora-t0705-qa.ZeGWJy/`。首轮启动的进程已运行，但窗口未激活，通过系统激活同一候选后，`resume.zsh` 全程通过。实机烟测验证正常交互，旧事件顺序由自动化覆盖。
- 自检复核按项可用性、禁用时清空勾选、语言变化使版本失效、模式切换的目标校验和原入口移除。未发现待修问题。全菜单组合与窗口级回归仍由 T07-09 承接。

## Codex 完成确认 · 2026-12-02

A01～A03 确认通过。复查了按项同步可用性、禁用时清空勾选、Preview 跨语言路由、旧版本拒绝和目标文档复核。独立复跑 `npm run check`、Rust 格式检查与 `cargo test --manifest-path src-tauri/Cargo.toml`，767 项前端和 183 项 Rust 测试通过。沿用同一 release 候选的实机验收，核对候选签名、哈希、原生菜单记录、错误预览及临时源文件的字节基线。未发现可执行问题，无需修复说明。

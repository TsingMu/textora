# RESULT: T06 — 独立显示或隐藏源码列标尺

- **状态**：`complete` · TASK r1 / SPEC r1 · 2026-12-01。候选基于 `0d30956451bd720966c6abb14d180e1a6d53ecfc` 加当前工作区实现。
- **实际变更**：原生 `View > Show Column Ruler` 独立设置标尺显示，初次默认勾选。与 `Word Wrap` 共用启动同步协议，分别保存偏好。源码编辑器以同一个显示条件控制标尺、顶部留白及测量监听，重现时按现有水平滚动位置测量。未扩展 Tauri capability。

| 验收 | 结果与证据 |
| --- | --- |
| AC-1 | **PASS**。macOS release 在关闭自动换行的长行样例滚到 `C26`～`C34`，隐藏后仍为单行，横向位置不变且恢复原顶部留白。重新显示后刻度约 400～530 对齐原位置。自动化核对同一 EditorView、横向偏移和样式。 |
| AC-2 | **PASS**。实机在 WYSIWYG 中改为显示偏好，切到 Preview 后仅左侧源码显示标尺。开启自动换行后即隐藏，关闭后按独立偏好显示。自动化覆盖二者互不覆盖。 |
| AC-3 | **PASS**。隐藏偏好跨新建普通文本标签生效。正常退出 release 后重启同一候选，自动恢复长行 Markdown 样例，自动换行仍关闭，标尺仍隐藏；从菜单重新开启即显示。自动化覆盖保存值、默认与无效值、持久化失败及限制为布尔初始化。源码复核确认监听注册完成后菜单才启用，发送失败回退勾选。实测结束后恢复验收前的自动换行设置及默认标尺偏好。 |
| AC-4 | **PASS**。实机切换前后选区 `1234567890`、`Ln 3, Col 523` 与已保存状态一致。另在临时文件把选区替换为 `RULERQA`，切换标尺后仍有未保存标记，按一次 `⌘Z` 恢复原文。保存后的样例用 `cmp` 与原件逐字节一致。 |

- 仓库根 `npm run check` 退出 0，31 个测试文件、753 项通过；`cargo fmt --manifest-path src-tauri/Cargo.toml --check` 和 `cargo test --manifest-path src-tauri/Cargo.toml` 均退出 0，Rust 176 项通过。`git diff --check` 与 `git diff --cached --check` 通过。
- `npm run tauri -- build --bundles app` 退出 0，包含 `npm run build`。在 macOS 26.5 / Apple Silicon 运行仓库的 `src-tauri/target/release/bundle/macos/Textora.app`，经本地 ad hoc 签名及 `codesign --verify --deep --strict` 验证，主二进制 SHA-256 为 `48eec368ca131305cb680f700ceb68740ae3dad11575fc8307e1f8fa705bf81e`。
- 本机临时日志在 `/tmp/textora-t06-check.log`、`/tmp/textora-t06-cargo.log`、`/tmp/textora-t06-build.log`，字节基线与样例在 `/private/tmp/textora-t06-qa.ezCYH7/`。

已复核显示条件、菜单同步和失败保护。未发现需执行的修复项，无需另附修复说明。实机验收使用仓库中的独立 release 候选。

# RESULT: T07-04 — 将 Markdown 模式切换迁入 macOS View 菜单

- **状态**：`complete`（Codex 已确认）· TASK r1 / SPEC r1 · 2026-12-02。候选基于 `238e0636da5800ad82f8169bb4522b55d20121cd` 加工作区实现。A01～A03 均通过。
- **交付**：`View` 菜单在 Show Column Ruler 之后新增 `Preview`、`WYSIWYG` 两个勾选项，启动禁用且不勾选。勾选只跟随最后成功应用的前端投影：`on_menu_event` 在任何早退前把 AppKit 已切换的勾选恢复为投影值，被接受的命令再由 React 的新投影更新最终状态。两项与 File 命令共用同一版本、队列与窗口世代门禁；`sync_editor_menu` 新增 `viewMode`（`available` / `previewChecked` / `wysiwygChecked`），窗口销毁时两项禁用并清空。前端用 `effectiveDocumentLanguage`、`busy` 与标签模式字段生成投影，事件在监听入口与实际更新前复核活动标签、文档身份、有效语言与锁定；复用 `tabSession` 互斥更新并保留 WYSIWYG 切换时清理 Format 提示。窗口内两个 Markdown 按钮已移除；二者没有专属 CSS，共享的 `.preview-toggle` 仍由 Mermaid 按钮与导出下拉使用。

| 验收 | 实际结果 |
| --- | --- |
| A01 | **通过**。实机 `View` 菜单顺序为 Word Wrap、Show Column Ruler、Preview、WYSIWYG、Syntax、Toggle Full Screen。Markdown 标签点击 Preview 进入分栏且勾选 Preview；再次点击回到源码单栏且两项不勾选；点击 WYSIWYG 勾选 WYSIWYG、Preview 不勾选，Preview 与 WYSIWYG 之间互斥切换。工具栏仅剩 Sequence、Export…、Format，无重复按钮。 |
| A02 | **通过**。实机 a.md 进入 Preview、b.md 进入 WYSIWYG，来回切换标签后各自勾选与视图保持；新打开的 Markdown 标签两项启用且不勾选。plain.txt 与 .mmd 标签两项灰显不勾选；Mermaid 原 Preview 按钮仍可用并渲染图形。只读 Markdown 两项可用、可切换视图，`Read-only` 标记保留且 `Save` 禁用。Untitled 经 Syntax 切到 Markdown 后两项可用的路径由自动化覆盖。 |
| A03 | **通过**。实机启动（Untitled 纯文本）两项禁用；另存为面板打开期间两项禁用且不勾选，Escape 后恢复原勾选；切换 Word Wrap 不影响 Preview 勾选。未保存编辑经源码 → WYSIWYG → Preview → 源码后内容保留、页签与状态栏保持 Modified。旧版本事件、跨标签、锁定与语言进出 Markdown 的版本刷新由前端及 Rust 自动化确定性覆盖。 |

## 验证

- `npm run check`：PASS，31 个文件共 766 项前端测试（原 762 + 新增 4）。迁移 `App.test.tsx` 中 68 处工具栏按钮引用到原生命令入口；新增重复点击退出、按标签保留与非 Markdown/Mermaid 禁用、旧版本/跨标签/锁定忽略、Untitled 经 Syntax 进出 Markdown 的版本刷新四项测试，并扩展只读 Markdown 测试。
- `cargo fmt --manifest-path src-tauri/Cargo.toml --check`：PASS。
- `cargo test --manifest-path src-tauri/Cargo.toml`：PASS，共 182 项（原 179 + 新增 3）。新增覆盖：排队点击看到的是前一投影的可信勾选并携带其版本；可信勾选只随成功应用的投影变化并在窗口销毁后清空；命令表 id/命令唯一且两个模式项不落入 Syntax 前缀或查看偏好分支。
- `npm run tauri -- build --bundles app`：PASS。隔离副本按既有做法重签后 `codesign --verify --deep --strict` 通过，副本主程序 SHA-256 `9e53c51ce88fec31d8bb248799ecfd12c7635eaf96f22fecf0971a61cc0c312f`。
- macOS release 实机：以隔离 profile 启动，两份 Markdown、一份普通文本、一份 Mermaid 与一份只读 Markdown 完成上表检查。AX 转储断言两项的启用状态，勾选以菜单打开时的截图核对。脚本、转储与截图在 `/tmp/textora-t0704-qa.Vo63Oa/`；构建与测试日志在 `/private/tmp/textora-t0704/`。
- 以上检查均基于同一最终候选；源码在 `npm run check` 与构建之后未再改动。

## 偏差与说明

- 实机无法稳定复现“排队中的旧版本点击”竞态，由自动化在确定性队列中覆盖；实机验证正常交互。
- AX 转储不输出勾选标记，勾选证据为 `*-view.png` 及其裁剪 `*-crop.png`。
- 实施期间用户提交 `a95d326`（统一项目开发流程为 CSF 2.0，仅流程文档，不含代码），本任务改动未包含在内。
- 父 TASK 表的 T07-04 状态按新流程留待 Codex 确认后更新。

## 对后续任务的影响

- T07-05 把同一 `View > Preview` 接到 Mermaid 标签时，需将 `viewMode.available` 拆为按项可用；Rust 侧 `set_editor_menu_enabled` 已按项设置勾选与启用，只需扩展 `EditorViewMode` 与前端投影字段。
- 导出下拉、Format 按钮与残余工具栏布局由 T07-07、T07-08、T07-09 处理。

## 自检

范围：`src-tauri/src/lib.rs`、`src/platform.ts`、`src/App.tsx` 及对应测试。复核点：模式项点击在所有早退分支前恢复可信勾选；`apply_editor_menu_projection` 只在菜单项全部更新成功后记录勾选并发布版本；`reset()` 与窗口 `Destroyed` 分支同时禁用并清空两项；前端监听仅在上下文版本、标签、文档、可用性与锁定均匹配时调用既有切换，更新器内再次复核活动标签、文档身份与有效语言。未发现需要修复的问题，无需另附修复说明。

## Codex 完成确认 · 2026-12-02

确认 A01～A03。复核了原生投影与点击恢复、窗口世代、活动标签和文档版本门禁、模式互斥及 Mermaid 入口。独立重跑 `npm run check`、Rust 格式检查和 `cargo test --manifest-path src-tauri/Cargo.toml`，766 项前端和 182 项 Rust 测试通过。核对既有 release 构建日志、隔离候选签名及二进制哈希，并检查双标签勾选、只读、锁定、普通文本禁用和未保存编辑的 AX 与截图证据。实机结论沿用同一候选的验收记录，原生排队竞态由确定性测试覆盖。未发现待修问题，无需修复说明。

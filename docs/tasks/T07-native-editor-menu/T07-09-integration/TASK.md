# TASK T07-09 · 清理旧工具栏并验收原生菜单迁移

- **状态** `ready` · r1 · 2026-12-09。父任务 [T07](../TASK.md) 的 01～08 已完成并获 Codex 确认。前置成果见 [T07-08](../T07-08-markdown-export/RESULT.md)，其余子项证据由父任务索引。
- **规格与基线** [原生菜单迁移 SPEC r1](../../../features/macos-native-editor-menu.md) AC-1～AC-5，SHA-256 `baec3d24df81026202a91a15cd9c25d037f854699148dba408cfb4f8d7be81bc`。Git 基线 `f1d9ef741478cf5d29ee025f6b33c66460206412`，规划前工作区干净。
- **规模与风险** Medium / medium。一个布局收尾和现有能力的组合验收，主要风险是缩窗、失去有效拖动区，以及窗口生命周期内的菜单状态回归。新增主要行为或涉及文件安全的修复应单独处理并复审。

## 实施边界

- 在 `src/App.tsx`、`src/App.css` 移除由 `.titlebar`、`.toolbar` 和品牌构成的 48 px WebView 行及专属样式，让工作区使用释放的高度。T07-08 截图与 `src-tauri/tauri.conf.json` 均显示其上已有带标题和交通灯的系统标题栏。保留现有系统标题栏与窗口配置，以系统标题栏作为拖动区。验证正常和最小窗口尺寸、明暗外观下标签栏、滚动区及底部状态栏的可用性。
- 保留 `checkBackendHealth` 的启动检查，将真正的 `Document core unavailable` 提示放入现有工作区通知；正常的服务版本和连接状态随旧行移除。使用已有通知样式，不改变文档内核健康状态对其他流程的影响。仅补必要的健康失败回归测试及受布局变更影响的断言。
- 复用现有 File、Edit、View 命令、菜单投影、窗口关闭保护和文档 IPC。清理限于旧工具栏及其依赖样式。T09 右键、T10 File 菜单的 Finder 入口进入组合冒烟范围。

## 组合验收

| 编号 | 最终 release 候选的实机检查 |
| --- | --- |
| I01 / AC-1 | 旧行和重复控件已移除。在正常和最小窗口尺寸核对标签与状态栏可读、可交互，实际拖动系统标题栏并验证全屏进出。检查 File、Edit、View 的迁移命令及既有 Word Wrap、Show Column Ruler、Syntax；从后台标签右键及活动标签 File 菜单各走一次 Finder 入口。 |
| I02 / AC-2 | 从 File 菜单及快捷键覆盖打开、普通保存、首次保存、另存为，结合一次取消和一次确认写入核对路径、标签及源字节。窗口关闭和应用退出时核对未保存提示、取消和确认后关闭；复开窗口后验证菜单重新可用。已交付的编码、只读、外部冲突及重复派发的细分分支以现有自动化及子项证据覆盖。 |
| I03 / AC-3～5 | 在 Markdown、Mermaid、普通文本和 Untitled 间切换，确认 Preview/WYSIWYG 勾选与可用性、锁定后恢复。用原生 Edit 各执行一次序列填充和代码块格式化，核对目标及撤销，并复验 `⌥⌘N` 单次生效。对含未保存标记的 Markdown 从 File 菜单生成 PDF 和 DOCX，核对实际输出、源字节和脏状态，并取消一次系统保存面板。迟到与重复事件以确定性自动化验证。 |

**验证等级 L3**。在仓库根目录执行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`cargo test --manifest-path src-tauri/Cargo.toml --locked`、`npm run tauri -- build --bundles app` 及 `git diff --check`、`git diff --cached --check`。用同一最终 macOS release 候选的隔离实例和临时样例跑 I01～I03，记录候选哈希与可观察结果。复用子项证据中的细分场景并说明适用范围。实际拖动、全屏和系统面板应有桌面证据。

实施者在同目录写 `RESULT.md` 交接。Codex 确认子项和组合验收后，在 T07 父目录记录最终 `RESULT.md`，汇总 AC-1～AC-5 并关闭父任务。

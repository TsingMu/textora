# RESULT: T04 — Markdown 所见即所得表格右键菜单

- **状态**：`complete` · TASK r1 / SPEC r1。2026-11-30 完成实现和自动化，2026-12-01 补齐 macOS 验收并完成 Codex 复核。
- **代码基线**：`a4860ead12202b5b6788939d7801833d306e6a63` 加当前工作区实现。release 候选为 `src-tauri/target/release/bundle/macos/Textora.app`，本地 ad hoc 签名后二进制 SHA-256 为 `f3408e42446ad3afba34bd70be8918344caab7cb046412af1a81cfa2f672e4c8`。验收环境为 macOS 26.5 (25F71) / arm64 / 系统 WebKit。

## 实际变更

- `MarkdownWysiwygTableEditor.tsx` 和 `MarkdownWysiwygTableMenu.tsx` 把常驻行、列和对齐控件移入浮层。右键捕获点中单元格，键盘用 `Control+Shift+M` 作用于当前单元格。命令及确认保存明确目标并检查快照。沿用既有行列与对齐补丁和保存链路。
- `MarkdownWysiwygEditor.tsx` 协调跨表菜单、删除确认和组字门禁。`MarkdownWysiwygTableCellEditor.tsx` 提供快捷键无障碍提示。`App.css` 增加菜单主题和视口边界布局，保留临时确认区样式。
- `MarkdownWysiwygTableEditor.test.tsx` 和 `App.test.tsx` 改用菜单触发行列及对齐，通过键盘、双表、源更新、锁定和迟到事件等检验目标与状态保护。

## 验收证据

| 验收 | 结果与证据 |
| --- | --- |
| AC-1 | **PASS**。release 打开包含两张表的临时样例，文档没有常驻行列操作区。对表头和粗体片段右键、在空单元格 Control 点按，均显示指定目标。Preview 没有表格菜单。自动化另验证非表格及源码岛不弹出表格菜单。 |
| AC-2 | **PASS**。release 验证焦点在第一列时右键粗体第二列，菜单目标为第二列。表头插首行、插列、对齐设为居中并显示当前值。全量自动化覆盖左右插列、行前后插入、禁删最后一列和四种对齐，以及 Preview 样式与磁盘分隔符一致。 |
| AC-3 | **PASS**。release 删除空行和空列无需确认，取消非空列或行删除后内容保留。确认删除第二数据行并保存。临时文件按字节核对只改变第三列 separator 和指定数据行，第二张表、表格外正文及另一文件不变。焦点与取消时脏状态由自动化对照。 |
| AC-4 | **PASS**。release 实测鼠标右键、Control 点按、`Control+Shift+M`、方向键、Enter 执行、Esc 和点外关闭。键盘可在第二张表增删空行，焦点随后返回对应单元格。约 721 点宽，通过键盘把第八列滚到视口，右缘菜单在深色和浅色中均完整可操作，已恢复原“自动”外观。用户在同一候选的 `T04-Short.md` 第二张表上双指点按，确认通过。随后读取 macOS 无障碍树，观察到 `Data row 1, column 2` 菜单及正确的行操作项。 |
| AC-5 | **PASS**。release 换表切换目标，换标签和进入 Preview 后旧菜单关闭，只读样例无法打开表格操作菜单。实际从粗体单元复制到空格，开关菜单后 `⌘Z` 可撤销文字。实际简体拼音逐键输入 `zhong`，候选未提交时文档仍为已保存，按 `1` 后单元格显示「中」。另在组字时右键另一张表，未打开表格命令。WebKit 可在原生右键或系统组合键时先结束组字。快照更新、锁定、过期命令和确认另由自动化验证。 |

- **PASS** `npm run check`，仓库根，退出 0，30 个测试文件、742 项通过。首次定向运行中旧测试默认从焦点查找菜单，适配显式目标后由最终全套覆盖通过。
- **PASS** `npm run tauri -- build --bundles app`，仓库根，退出 0，包含 `npm run build` 并产生 release bundle。构建产物经本地签名后 `codesign --verify --deep --strict` 退出 0。
- **PASS** `git diff --check` 与 `git diff --cached --check`，仓库根，退出 0。
- 实机打开方式为 Launch Services 向候选实例逐一发送临时样例，文件面板未完成选取。临时证据位于 `/private/tmp/textora-t04-qa.Z7tj1k/`（样例、基线）及 `/tmp/textora-t04-check.log`、`/tmp/textora-t04-build.log`，不作永久归档。

## 完成复核

已复核菜单所有权、目标坐标、同步消费、删除确认和焦点恢复，以及现有 App 快照及保存保护未被绕过。AC-1～AC-5 均有对应证据，未发现需修复的代码问题，无需另附修复说明。实机验收使用仓库中的 release 候选，未覆盖安装版。

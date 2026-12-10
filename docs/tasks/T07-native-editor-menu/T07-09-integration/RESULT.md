# RESULT · T07-09 清理旧工具栏并验收原生菜单迁移

- **状态** `complete` · TASK r1 / SPEC r1 · 2026-12-10。Codex 聚焦确认通过。基线 `f1d9ef741478cf5d29ee025f6b33c66460206412`。
- **交付** 移除由 `.titlebar`、`.toolbar` 和品牌构成的 48 px WebView 行及其专属样式（`.titlebar`、`.toolbar`、`.brand*`、`.backend-state`、`.status-dot*` 与深色模式下的对应规则），`.app-shell` 变为单行网格，工作区四边统一留 12 px，窗口配置与系统标题栏不变。保留 `checkBackendHealth` 启动检查：失败时在现有工作区通知位置显示 `Document core unavailable`（`.notice-error`、`role="alert"`，可 Dismiss）；正常的服务版本与连接状态随旧行移除，`health` 状态及 `HealthStatus`、`icon.png` 的引用一并删除。自动化新增 `App workspace shell` 两项（旧行移除且健康检查成功无提示；健康检查失败显示可关闭的工作区通知），两处 `.titlebar select` 断言改为确认窗口内没有任何导出 `select`。
- **差异归属** 基线上 `docs/tasks/T07-native-editor-menu/TASK.md`、`docs/tasks/current.md` 与本目录 TASK 的规划改动来自 Codex，原样保留。仓库根 `icon.png` 已无代码引用，属共享的 Tauri 源图标，未删除。

## 验收（最终 release 候选的实机检查）

| 编号 | 结果与证据 |
| --- | --- |
| I01 / AC-1 | **PASS**。网页区域自系统标题栏下沿（y=106）开始，`Document workspace` 是壳层唯一子项并内缩 12 px；AX 树无品牌、后端状态节点，也无 `Connecting document core` / `document-core` 文本（截图 01）。启动菜单清单：File 的 Open…、Untitled 的 Save 可用，Save As…、Open Containing Folder、Export 两项、Edit 的 Fill Column Sequence / Format Code Block、View 的 Preview / WYSIWYG 禁用；Word Wrap、Show Column Ruler、Syntax ▸ Plain Text 勾选。最小窗口 720×480（页脚 188,514,694,27）：新建页签、页签切换（状态栏 Markdown ↔ Plain Text）、键入后光标 Ln 3:1 均可用（截图 03、04、08、09）。实际拖动系统标题栏（+150,+90）窗口由 175,74 移到 325,164 再拖回（截图 05）。View > Toggle Full Screen 进入后 `AXFullScreen=true`、窗口 0,33,1470,923，退出后恢复（截图 06）。Word Wrap、Show Column Ruler 各取消再恢复勾选；Syntax Markdown 勾选后状态栏 Markdown，再回 Plain Text。浅色与深色外观、正常与最小窗口下标签栏、编辑区、状态栏均可读可交互（截图 41～45）；滚动以 PageDown×2 核对首个可见行由正文首行变为 `Line 019`（最小窗口 `Line 005`），页脚位置不变。活动标签 Guide.md 经 File 菜单在 Finder 打开 `docs`，后台标签 First.txt 右键菜单在 Finder 打开 `out`（路径 …/textora-t0709-qa.UODwM7/out），活动标签未变（截图 37～39）。 |
| I02 / AC-2 | **PASS**。File > Open… 打开 Guide.md（系统面板 Where=docs，截图 11、12），⌘O 打开 Plain.txt 与 Long.md，⌘O 后 Escape 取消且页签不变（截图 13）。普通保存：键入后 Modified，File > Save 与 ⌘S 均回到 Saved，原路径文件字节含键入内容。首次保存：面板取消后内容与 Modified 保留；再次 File > Save → Choose location… → 系统目录面板选 `out` → 命名 First.txt → 保存得到 17 字节文件，页签改名、状态 Saved；面板期间 Open…、Save As…、Preview、Fill Column Sequence 禁用，关闭后恢复。另存为：⇧⌘S 面板取消不改任何状态；File > Save As… 存为 `out/Long-copy.md`，与原文件逐字节一致、页签改名，原文件 SHA 不变，此后 ⌘S 只写新路径。窗口关闭：脏文档下 ⌘W 弹出确认（截图 19），Cancel 后窗口与内容保留，Don't Save 后窗口隐藏、进程仍在、磁盘未变；`open -a` 复开后窗口回到屏幕，菜单按状态可用，File > Open… 成功打开 Flow.mmd（截图 20、21）。应用退出：脏文档下 ⌘Q 弹出确认（截图 46），Cancel 后仍在运行；再次 ⌘Q 选 Save 后 1 秒内退出，Guide.md 已写入未保存内容（SHA `20defeca…` → `51e2eca4…`）。编码、只读、外部冲突与重复派发的细分分支沿用各子项自动化及 RESULT。 |
| I03 / AC-3～5 | **PASS**。Plain.txt 与 Untitled(Plain Text) 的 Preview / WYSIWYG 均禁用；Flow.mmd 仅 Preview 可用；Guide.md 两项及 Export、Format 可用；Untitled 选 Syntax Markdown 后两项与 Export 变为可用。Markdown：Preview 勾选并出现预览栏（截图 22），WYSIWYG 勾选时 Preview 取消勾选（截图 23），WYSIWYG 开启时选 Preview 则两者互换，关闭后回到源码；Mermaid 的 Preview 连接其独立预览（截图 24）。Save As 面板打开期间 Preview、WYSIWYG、Fill、Format 禁用而 Word Wrap 仍可用，取消后恢复。Edit > Fill Column Sequence 对四个覆盖 `xx` 的选区填出 `1-item` 至 `4-item`，一次 ⌘Z 还原；`⌥⌘N` 单次填充同样一次 ⌘Z 还原（截图 25、26、28）。Edit > Format Code Block 把 `const  x=1;console.log( x )` 格式化为两行，一次 ⌘Z 精确还原（截图 27）。含未保存标记的 Guide.md：File > Export > PDF 的系统面板（Export PDF、默认名 Guide.pdf，截图 32）保存后得到 1 页 PDF，PDFKit 提取文本含 `UNSAVED-EXPORT-MARK`，提示 `PDF exported.`（截图 33）；Word 导出得到 DOCX，`textutil` 与 `word/document.xml` 均含标记（截图 34）；再取消一次 PDF 面板未产生文件（截图 35）。导出前后源文件 SHA 均为 `20defeca…`，页签与状态栏保持 Modified，输出目录无临时文件，面板期间导出项禁用、结束后恢复。迟到与重复事件以既有确定性自动化覆盖。 |

## 验证

- 仓库根目录 `npm run check` exit 0，31 个文件、808 项通过（较基线新增 2 项，收尾时对最终工作区重跑结果相同）。`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` exit 0。`cargo test --manifest-path src-tauri/Cargo.toml --locked` exit 0，195 项通过。`git diff --check` 和 `git diff --cached --check` exit 0。
- `npm run tauri -- build --bundles app` exit 0，构建产物主程序 SHA-256 `8647ba05a17b363604c66a314cf0ecfc3fdad4c8eae1d6db9fd30a6e47a68863`。沿用既有的 Vite 分块大小提示。
- 实机 macOS 26.5（25F71）/ arm64，1470×956 pt。隔离目录 `/private/tmp/textora-t0709-qa.UODwM7`，副本使用独立 bundle ID `com.textora.qa.t0709`、临时 HOME 和 ad-hoc 签名，严格签名校验 exit 0，重签后主程序 SHA-256 `3d5fa8e168935f6d1e7cc2550712f1468b01d82697818b28011baa841c9074c6`。I01～I03 全部在同一隔离实例上完成，临时样例位于其 `docs`、输出位于其 `out`。
- 日志与截图均为临时路径：`/private/tmp/t07-09/`（`npm-check.log`、`cargo-fmt.log`、`cargo-test.log`、`build.log`、各 `stage*.log`、`qa-evidence.log`、`defectUndo.log`、`scratch-undo.log`）和 `/private/tmp/textora-t0709-qa.UODwM7/shots/`。结束时实例已退出，系统外观与输入法已恢复，验收打开的 Finder 窗口已关闭。

## 偏差与观察

- **实机未覆盖**：触控板与鼠标滚轮手势。七种写法的合成滚轮事件在本机均未被 WKWebView 接收，滚动区改用键盘翻页取证，建议确认时手动滚动一次。真实后端不可用无法在健康构建上触发，`Document core unavailable` 通知只有自动化证据。
- 实机脚本的前几次试跑有误操作，均非产品问题且未写盘：误用 `⇧⌥↓`（CodeMirror 复制行）改动了临时样例页签，已用 Don't Save 丢弃并以磁盘哈希确认未变；`⌘W` 关闭的是窗口而非单个页签；长文档的 `AXTextArea` 框架覆盖整篇正文导致点击落到屏幕外。`qa-evidence.log` 按时间保留了这些记录。
- 既有行为，非本次引入：撤销回到已保存正文后状态栏仍为 Modified；干净的未保存 Untitled 上 Save 可用（进入首次保存）。
- **组合验收中发现既有缺陷，需单独决策**：切换标签后按 `⌘Z` 或 Edit > Undo 会撤销「切换标签时的正文同步」。实机最小复现（`defectUndo.log` X1～X5，截图 29、31）：新开 Plain.txt（Saved）→ 编辑区内单击、不做任何修改 → 一次 `⌘Z` 后页签仍是 Plain.txt、状态变为 Modified、正文变成 Guide.md 的内容，继续撤销会依次回到更早标签的正文。单元级同样复现（`scratch-undo.log`，临时用例已删除）：打开 notes.txt 后间隔 650 ms 切回 Untitled 再 `undo`，正文由空变为 `Hello`、状态由 Saved 变为 Modified。原因在 `src/Editor.tsx` 同步正文的 `useLayoutEffect`：该事务进入 CodeMirror 撤销历史。该代码自 `263f37c`（2026-07-20）起存在，本任务未改动 `Editor.tsx`，不属于 SPEC r1 的迁移入口范围，但后续保存会把别的标签正文写进当前文件，涉及文件安全，按 TASK 约定不在本任务内修复。

  修复交接说明：问题位置为 `src/Editor.tsx` 中活动文档变化时同步正文的事务（`view.dispatch({ changes: { from: 0, to: …, insert: content }, … })`）。触发场景是打开两个不同文件的标签，从 A 切到 B（间隔超过 CodeMirror 的 500 ms 历史分组窗口），在 B 内按 `⌘Z` 或原生 Edit > Undo。风险是 B 的正文被替换为 A 或更早的正文并变为 Modified，随后保存造成跨文件内容写入。建议修法：同步事务不得进入撤销历史，并且撤销不得越过文档边界，例如给同步事务加 `Transaction.addToHistory.of(false)`，同时按活动文档隔离或重置编辑器历史（按文档身份重建编辑器，或保存并恢复每个文档的历史状态）；只做前者仍会撤销 A 的旧编辑并映射到 B，需一并处理。需要补的测试：App 级回归（打开 A、间隔 ≥650 ms 或用假时间切回 Untitled，调用 `undo` 后正文不变、状态仍 Saved）和 Editor 级回归（切换 `content` 后撤销不改变文档）。需要跑的验证：`npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`cargo test --manifest-path src-tauri/Cargo.toml --locked`，实机在两个标签间切换后按 `⌘Z` 确认正文不变。

## Review / 完成确认

Codex 已确认旧工具栏清理 diff、健康失败提示和 I01～I03 所列场景。独立复跑 `npm run check`（808 项）、Rust 格式及 `cargo test --manifest-path src-tauri/Cargo.toml --locked`（195 项），均退出 0。核对 release 与隔离候选哈希、严格签名、实机操作日志和导出文件。实机结果沿用上述候选，滚动采用键盘翻页证据。

跨标签撤销评为 **P1**。实机和 App 临时用例均已复现，Codex 另用 CodeMirror 验证了同步替换进入撤销历史；`Editor.tsx` 与基线一致。T07-09 自身变更通过，缺陷应单独修复。由于撤销后保存可能把 A 的正文写入 B，T07 父模块安全验收仍未通过，参见[父任务验收记录](../RESULT.md)。

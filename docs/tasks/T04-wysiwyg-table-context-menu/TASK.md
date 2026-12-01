# TASK: T04 — 通过右键菜单操作 Markdown 所见即所得表格

- **状态 / 修订**：`ready` / r1 · 2026-11-30。单级 TASK，实施状态见 [当前任务](../current.md)。
- **规模 / 风险**：Medium / high。实现集中在一个操作入口，但该入口决定行列删除的目标，旧事件误指向其他单元格或文档会造成内容损失。实施者自检，Codex 完整 Review 命令目标、确认及快照保护。
- **项目根**：`/Users/mouqing/codexProjects/textora`，下文代码路径相对此根。
- **关联 SPEC**：[表格右键菜单](../../features/markdown-wysiwyg-table-context-menu.md) r1，用户于 2026-11-30 确认，覆盖 AC-1～AC-5。SHA-256 `fd3282a808ff10967ca49d185e12269321ba099e3ba19f865a1c68fc67eda496`。
- **代码基线**：Git HEAD `a4860ead12202b5b6788939d7801833d306e6a63`。规划开始时无 staged 改动，工作区已有右键菜单 SPEC（未跟踪）及原表格 SPEC 中的导航链接（未暂存），相关源码无差异。实施前重新核对基线及改动。
- **前置依赖**：[T02 已验收](../T02-wysiwyg-tables/RESULT.md)，现有表格行、列、对齐、单元格输入、预览和会话保护可复用。原表格 SPEC 的 [BR-3～BR-8](../../features/markdown-wysiwyg-tables.md#行为与边界约定) 继续约束数据操作。

## 交付边界与拆分

把现有行列及对齐命令统一迁至单元格上下文菜单，并移除常驻操作区。鼠标与键盘进入同一菜单，所有菜单项共享目标捕获、失效、焦点和执行规则。行删除与列删除沿用各自已有的变更和确认，本次只迁移调用入口。按命令拆分会留下两个入口或重复维护目标和焦点状态，故作为一个可独立演示、构建和验收的任务交付。真实 WebKit 只验证入口变化及受影响回归，T02 的其他能力已由原验收覆盖。

范围限于受支持的 WYSIWYG 表格。沿用 `markdownTable.ts` 的语法、局部补丁和错误语义，以及现有确认、提交和保存链路；无需新增依赖、Rust/IPC、权限、新建表格或结构撤销。

## 实施要点

1. **入口与唯一菜单**。在 `src/MarkdownWysiwygTableEditor.tsx` 的 `th`/`td` 使用 `onContextMenu` 处理右键、触控板辅助点按和 Control 点按。由命中的单元格直接取行列，覆盖空白及后代编辑控件。仅打开自定义表格菜单时消耗默认右键事件。键盘入口采用聚焦单元格内的 `Control+Shift+M`，提供可访问的快捷键提示，在真实 macOS 验证按键可达且不冲突；仅在单元格内处理该组合键。`src/MarkdownWysiwygEditor.tsx` 协调唯一菜单归属，避免不同表格同时打开。点击外部关闭菜单时，外部点击照常完成其操作。
2. **目标和动作**。打开时记录所属表格、`row`/`column`（`-1` 为表头）、锚点和当前 `epoch`，每次打开用新令牌区分旧菜单事件。行、列和对齐命令都接收显式目标，脱离现有 `selected`/PointerDown 与 React 状态更新顺序。通过表组件现有 `submit`、`requestDeleteRow`、`requestDeleteColumn`、`applyAlignment` 和编辑器回调复用动作。激活前校验菜单仍有效、目标仍在范围且动作可用，再同步消费令牌，防止同一次菜单重复激活。非空删除将同一目标和 `epoch` 传给现有 `pendingRef`/确认 UI。保留表头保护、非空判定（列含表头）、最后一列禁删、当前对齐的标记与无操作，以及现有拒绝提示。
3. **会话和输入保护**。沿用组件 `valid()`、`focusRequest`、`pendingRef`、`compositionActive` 和 `context`，并保留 `src/App.tsx` 中活动标签、文档 ID、源码快照、修订和锁定检查。菜单在源码变化（含其他块编辑或同一表格被替换）、编辑锁定、换标签/模式或卸载时立即失效。锁定解除或切回原标签后也不能激活旧事件。IME 组字时禁止借菜单动作提交，包括从正在组字的单元格对另一张表发起菜单；在编辑器层协调组字门禁，避免为了开菜单移动焦点而中断候选。菜单状态变化不触发 `onChange`，也不重挂载单元格输入宿主。
4. **浮层、键盘与焦点**。在 WebView 前端渲染一个与表格局部滚动层分离的浮层，可用现有 React portal；基于指针坐标或键盘目标单元格边界定位，在当前视口内翻转或收边，必要时菜单内部可滚动。`src/App.css` 复用主题色和焦点样式，移除常驻分组专用样式前先区分确认面板的共享样式。菜单公开菜单项、当前对齐及禁用状态，支持箭头导航、Enter 确认、Esc 关闭。键盘关闭或列对齐后恢复有效的原单元格编辑宿主，避免丢失文本选择或撤销历史；点外关闭和会话失效不抢回焦点。结构操作沿用现有成功后的焦点策略；非空删除仍把焦点移向现有确认控件。只有菜单交互消费的按键才拦截，保留文本编辑键、系统快捷键和其他区域的右键行为。

## 验收与验证

建议 **L3**，因为真实的右键、触控板、Control 点按、键盘、IME、文字撤销和滚动边界由 macOS WebKit 决定。Vitest/jsdom 负责确定性的命令目标、焦点和状态回归。以下均为实施后的必测项，当前 `NOT_RUN`。

| 验证 | SPEC | 内容和通过标准 |
| --- | --- | --- |
| V-01 前端交互 | AC-1～AC-3、AC-5 | 在 `src/MarkdownWysiwygTableEditor.test.tsx` 将既有按钮操作改为通过菜单触发，保留行列、对齐、确认、焦点和失败不写入断言。补直接 `contextmenu` 事件、命中不同于焦点、键盘关闭/执行、切换表格时唯一菜单，以及过期/重复执行回归。`src/MarkdownWysiwygEditor.test.tsx` / `src/App.test.tsx` 验证两表与源码岛隔离、标签/模式切换、保存/只读锁、源更新、对齐同步和脏状态。禁用及迟到事件不能提交，取消或仅开关菜单前后 Markdown 逐字符相同。 |
| V-02 构建与回归 | AC-1～AC-5 | 在仓库根执行 `npm run check` 和 `npm run tauri -- build --bundles app`，退出 0，后者按项目配置同时运行 `npm run build`。定向诊断可先运行 `npm run test -- src/MarkdownWysiwygTableEditor.test.tsx src/MarkdownWysiwygTableCellEditor.test.tsx src/MarkdownWysiwygEditor.test.tsx src/App.test.tsx src/markdownTable.test.ts src/markdownPreview.test.ts`，全套包含这些用例，无修复需要时不重复跑。完成前检查 `git diff --check`、`git diff --cached --check` 及未跟踪文件。 |
| V-03 macOS release | AC-1～AC-5 | 运行仓库生成的 `src-tauri/target/release/bundle/macos/Textora.app`，用 `samples/markdown-wysiwyg-table-smoke.md` 的临时副本验证右键、触控板、Control 点按、键盘路径及 Esc/点外关闭。在明暗外观、约 720px 窗口、宽表横滚且靠近边缘时验证完整操作。用第二张表和第二个标签验证菜单改目标及失效，验证非空删除取消/确认、行列修改与 Preview 对齐。用真实中文候选、复制粘贴及原生文字撤销验证输入回归。对照编辑前后源文或保存后磁盘内容确认改动限于目标。 |

## 状态与 RESULT

开工前依照 [项目工作约定](../../../AGENTS.md) 将 `current.md` 中 T04 更新为唯一“进行中”，填写开始日期和真实进度后再改实现。实施状态以 `current.md` 为准。

实施后在同目录写 `RESULT.md`，按 AC-1～AC-5 关联实际命令、退出码与实机步骤，记录 macOS 版本、release 候选和可识别指纹，以及任何未执行项和偏差。必要验收缺失时记录 `partial` 或 `blocked`。验证及 Review 通过后更新 Feature Spec 和原表格 SPEC 中已被替代的入口规则，完成当前任务并保持“最近完成”最多三项。

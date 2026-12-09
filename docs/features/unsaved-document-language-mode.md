# 未保存文档语法模式

> 状态：原有语法模式与格式专属能力已完成。首次保存自动补扩展名于 2026-12-09 完成验收。

## 背景与目标

Textora 已能根据已保存文件的文件名或扩展名启用语法高亮，但新建的 Untitled 标签在首次保存前只能按普通文本显示。用户临时编写 Java、SQL、JSON、Markdown 等内容时，需要先保存并命名文件才能获得相应高亮，打断了快速记录和草拟流程。

本功能目标是在 macOS 原生菜单中为当前未保存标签选择临时语法模式，使高亮、状态栏和该格式已有的专属能力立即反映选择；不同 Untitled 标签彼此独立。首次保存时，应用按所选模式预填带首选扩展名的建议文件名，确认时为无扩展名的文件名补全。保存成功后，文档格式重新由实际文件名或扩展名识别。

## 范围

- 在 macOS 原生 `View` 菜单增加 `Syntax` 子菜单，提供当前已支持语言及 `Plain Text` 选项。
- 语法选择只对当前 `path === null` 的未保存标签可用；已关联路径的标签禁用该菜单并继续按实际文件名或扩展名识别。
- 每个未保存标签独立保存当前会话内的临时语法模式；新建标签默认 `Plain Text`，不会继承其他标签的选择。
- 选择后立即重配置当前 CodeMirror 源码高亮，并在状态栏显示对应语言名。
- 未保存标签选择 Markdown 后，开放与已保存 Markdown 文件相同的 Preview、WYSIWYG、fenced code Format 和 Markdown 编辑辅助；选择 Mermaid 后开放与已保存 Mermaid 文件相同的 Preview。其他模式同样复用该语言当前已有的专属能力，不建立第二套能力清单。
- 临时选择不修改文本内容、不产生脏状态、不进入撤销历史，也不改变编码、换行或只读语义。
- Untitled 首次保存打开目标面板时，若选择了非 `Plain Text` 模式，则以该标签显示名加首选后缀作为初始建议文件名。
- 首次保存确认时，非 `Plain Text` 模式为无扩展名的有效文件名补上首选扩展名。用户输入已有扩展名时保留完整文件名。
- 首次保存成功后清除临时选择，语言、高亮及格式专属能力改由实际保存路径重新识别；取消或保存失败时保留该标签的临时选择。

### 首期模式与建议后缀

首期复用现有 `LanguageMode` 与 CodeMirror 语言扩展，不引入新语言包。

| 模式 | 菜单文案 | 首选后缀 |
| --- | --- | --- |
| Plain Text | `Plain Text` | 无 |
| JavaScript | `JavaScript` | `.js` |
| TypeScript | `TypeScript` | `.ts` |
| JSON | `JSON` | `.json` |
| HTML | `HTML` | `.html` |
| CSS | `CSS` | `.css` |
| Rust | `Rust` | `.rs` |
| Python | `Python` | `.py` |
| Java | `Java` | `.java` |
| Shell | `Shell` | `.sh` |
| SQL | `SQL` | `.sql` |
| TOML | `TOML` | `.toml` |
| YAML | `YAML` | `.yaml` |
| Markdown | `Markdown` | `.md` |
| Mermaid | `Mermaid` | `.mmd` |

## 非范围

- 不允许覆盖已保存文件根据实际文件名或扩展名得出的语言。
- 不把临时模式保存为应用级默认值、用户偏好、启动恢复清单或用户文件元数据。
- 不根据内容自动猜测语言，不提供自定义后缀映射或新增语言包。
- 不新增现有对应格式文件尚不具备的格式化、补全、诊断、LSP、项目级语言设置或全局默认语法模式。
- 不改变 Rust 文件读写、编码检测、换行转换、冲突检测、原子保存或 capability 权限。

## 用户流程

1. 用户新建或切换到一个 Untitled 标签。
2. 用户在 macOS 菜单栏选择 `View > Syntax > Java`（或其他模式）。
3. 当前编辑器立即使用 Java 语法高亮，状态栏显示 `Java`；若所选模式已有格式专属能力，其入口也立即可用；内容、脏状态和撤销历史不变。
4. 用户切换到另一个 Untitled 标签，该标签仍显示自己的选择或默认 `Plain Text`；切回后恢复原选择。
5. 用户首次保存 Java 草稿，目标面板初始文件名建议为 `Untitled.java`（带编号的标签相应为 `Untitled 2.java`）。
6. 用户把建议名改为 `notes` 并确认保存，目标为 `notes.java`。如果输入 `notes.md`，目标为 `notes.md`。保存成功后，Textora 按实际文件名重新识别语言；取消或失败则继续保留临时 Java 模式。

## 行为规则与边界情况

- 当前有效语言为：未保存标签采用其临时选择，已保存标签采用既有 `detectLanguage(path, displayName)` 结果。源码高亮、状态栏与格式专属能力统一使用这一结果，避免同一标签出现“显示为 Markdown 但没有 Markdown 功能”的割裂状态。
- 临时模式切换后，不属于新模式的专属界面立即卸载；各 Preview/WYSIWYG 的开关状态仍归当前标签所有，切回相应模式时按该标签原状态恢复。切换不得把派生预览写入源码或绕过脏状态、保存与撤销链路。
- `Plain Text` 是显式可选模式，也是每个新 Untitled 标签的默认值；选择它会移除该标签的临时语言扩展。
- 原生 `Syntax` 子菜单在没有可操作的未保存活动标签时整体禁用。切换标签、新建、打开、首次保存成功及关闭标签后，菜单可用状态与唯一勾选项必须跟随当前活动标签同步。
- 菜单事件必须携带明确的 `LanguageMode`，前端只在当前活动标签仍未保存且模式受支持时采用；不得依赖前后端分别循环切换或按菜单顺序推断状态。
- 原生菜单同一时刻只显示一个勾选项。初始化或活动标签同步期间菜单不可产生不可信选择；同步失败时编辑器继续按前端标签状态工作，菜单保持或恢复到最后可信状态，失败不阻止编辑。
- 临时模式属于 `DocumentTab` 的会话 UI 状态，不属于 `DocumentSession` 的文本/保存状态。它不使干净标签变脏；关闭干净 Untitled 时不因此触发未保存确认。
- 标签切换和语言重配不得销毁 CodeMirror 实例、清除选择、改变滚动、触发内容更新或破坏撤销历史与列块编辑。
- 打开首次保存目标面板时计算建议名，面板锁定其他操作。用户编辑期间保留输入，首次确认保存时显示补全后的目标名。
- 只有非 `Plain Text` 模式提供建议后缀。建议基于当前 Untitled 显示名直接追加首选后缀，不替换显示名中的数字或其他字符。
- 扩展名依据文件名最后一个点判断。点后有字符且点不在首位时视为已有扩展名，大小写或是否能识别为语言均不影响保留。单个前导点不算扩展名，末尾的点可用作补全时的分隔符。`Plain Text` 按输入保存。
- 目标预览、已打开文件判断、覆盖确认和实际写入使用同一个最终文件名。保存成功后仍按实际路径识别语言。
- 覆盖确认以目标预览时的状态为准：预览之后才出现或发生变化的目标不会被写入，应用保留草稿并重新预览，再次取得确认后才替换。
- 保存目标是命名管道等非普通文件时，检查目标立即失败并提示，不提供覆盖；草稿与临时模式保留，用户可改名或另选位置后再保存。
- 首次保存取消、目录选择取消、目标冲突等待、编码失败或其他保存失败均不清除临时模式；只有成功取得带路径的可信 `DocumentDescriptor` 后才清除。
- 已保存文档执行 Save As 时不使用临时模式建议，也不允许临时覆盖；继续沿用当前显示名及实际目标识别规则。
- 只读、加载、保存、冲突、缺失文件与关闭确认期间沿用既有交互锁定；不得因为菜单事件绕过已有状态保护。

## 验收条件

- [x] 新建 Untitled 默认以 `Plain Text` 高亮和状态栏文案显示，`View > Syntax` 可用且只勾选 `Plain Text`。
- [x] 在未保存标签选择任一首期模式后，源码高亮与状态栏立即更新，内容、脏状态、选择和撤销历史不变。
- [x] 多个 Untitled 标签的临时模式相互独立；切换、关闭和新建标签后菜单勾选与当前标签一致，新标签不继承选择。
- [x] 已保存标签禁用 `Syntax` 子菜单并始终按实际文件名或扩展名识别；无法通过菜单覆盖。
- [x] 临时选择 Markdown 后立即开放 Preview、WYSIWYG、fenced code Format 与 Markdown 编辑辅助，行为、失败保护和源码权威边界与已保存 Markdown 文件一致。
- [x] 临时选择 Mermaid 后立即开放 Mermaid Preview，渲染、错误退化、源码编辑与标签隔离行为和已保存 Mermaid 文件一致。
- [x] 从 Markdown/Mermaid 切换为其他 Syntax 时旧专属界面立即隐藏且不修改源码；不同 Untitled 标签仍只使用各自所选模式与能力状态。
- [x] 非 `Plain Text` 的 Untitled 首次保存时按映射预填带后缀的建议文件名；带编号的 Untitled 显示名保持完整。
- [x] **FS-01**：非 `Plain Text` 首次保存时，输入无扩展名的有效文件名会保存到补全后的路径，输入已有扩展名时按原名保存。`Plain Text` 和已保存文档的 Save As 按输入保存。保存后语言按实际路径重新识别。
- [x] **FS-02**：补全后的目标已被其他标签打开时阻止写入，目标已存在时显示补全后的文件名并等待覆盖确认。更改文件名或位置须重新检查目标。取消或失败保留临时语法模式和未保存内容。
- [x] 首次保存取消或失败后临时模式保留；成功后清除临时模式，后续 Save As 不再使用临时建议。
- [x] 菜单同步或事件发送失败不会修改内容或阻止编辑，并且不会让可操作菜单展示与当前标签不一致的可信假象。
- [x] 自动化覆盖模式/后缀映射、标签隔离、CodeMirror 动态重配、菜单同步、保存成功/取消/失败，以及 Untitled Markdown/Mermaid 专属能力一致性与切换边界。
- [x] `npm run check`、`npm run build`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml`、`npm run tauri -- build` 与 `git diff --check` 通过；macOS release 真实应用验收覆盖原生菜单、标签切换及首次保存建议。

## 依赖与约束

- 依赖已完成的代码文本识别与最小语法高亮、多标签会话、首次保存/另存为内嵌目标面板、未保存关闭保护及现有原生 `View` 菜单桥接。
- 复用 `src/languageRecognition.ts` 的 `LanguageMode`、展示名和既有 `src/languageExtensions.ts` 映射；首选后缀映射应与语言识别清单保持显式一致，但不能反向改变已保存文件的识别优先级。
- 遵守 `docs/ARCHITECTURE.md` 的文本权威源、格式能力可退化、用户状态最小化、前端无宽泛文件系统权限及 Rust 保存核心不变量。
- 遵守 D-004 至 D-007：继续使用 Tauri/React/CodeMirror/Rust 边界，编码与换行安全仍由 Rust 核心负责，只要求 macOS 真实应用验收。
- 原生菜单当前由 `src-tauri/src/lib.rs` 集中构建；实现应使用固定、受限的模式 ID 与载荷，不建立任意字符串到代码或文件能力的通道。

## 开放问题

暂无阻止实施的问题。

## 任务拆分

1. **确认未保存文档语法模式规格**（已完成）：确认模式清单、菜单边界、标签状态所有权、格式专属能力边界、首选后缀和保存成功/失败规则；只修改规划文档。
2. **接入未保存标签临时语法模式与原生菜单**（已完成）：交付 `View > Syntax` 选择、单标签临时状态、CodeMirror 高亮/状态栏更新、标签切换同步及失败保护；不修改首次保存文件名。
3. **首次保存采用语法模式建议文件名**（已完成）：按模式映射预填 Untitled 首次保存文件名，保证用户输入优先，并覆盖成功清除、取消/失败保留及实际路径重新识别；不改变已保存文档 Save As。
4. **语法模式集成验收与文档收尾**（已完成）：执行完整自动化、release 构建和 macOS 真实应用验收，核对菜单/标签/首次保存组合行为并同步规格、README 与 backlog；只做必要小修。
5. **Untitled 复用所选 Syntax 的格式专属能力**（已完成）：统一有效语言判定，接入 Markdown/Mermaid 已有入口和派生视图，覆盖模式切换、标签隔离与异步保护；不新增任何格式能力。
6. **Syntax 专属能力组合回归与发布收尾**（已完成）：完整回归、release 构建、macOS 真实应用验收与文档状态更新；不新增主要行为。
7. **首次保存自动补扩展名**（已完成）：FS-01、FS-02 均通过 Codex 确认，见[验收与 Review](../tasks/T08-first-save-extension/RESULT.md)。

## 验证记录

- 2026-08-21 完成规格确认：复核现有 `LanguageMode`/语言扩展、`DocumentTab` 标签 UI 状态、CodeMirror 动态重配、原生 `View` 菜单桥接，以及 Untitled 首次保存目标面板。确认临时模式只属于无路径标签、每个标签独立且不持久化；Markdown/Mermaid 临时选择不开放格式专属模式；首选后缀只作为首次保存面板初始建议，用户最终输入优先。功能拆为菜单与临时高亮、首次保存建议、最终集成验收三个实现切片。本轮只修改规划文档，未修改生产代码、实现性测试、依赖或构建配置，未运行测试或构建。
- 2026-08-21 完成「接入未保存标签临时语法模式与原生菜单」：新增原生 `View > Syntax` 固定 15 模式单选子菜单（`src-tauri/src/lib.rs` 的 `SYNTAX_MODES`/`update_syntax_menu` 命令与点击单选修复、事件失败回滚），`DocumentTab` 增加 `syntaxMode` 会话状态（新建/打开/恢复默认 `plain-text`，`setTabSyntaxMode` 仅作用于未保存标签），前端经 `activeHighlightLanguage` 驱动 CodeMirror 高亮与状态栏，文件身份语言继续独立门控 Preview/WYSIWYG；监听注册武装后才同步菜单，`busyRef` 与会话恢复 pending 期间忽略菜单事件。自动化覆盖模式清单校验、标签隔离、脏状态/内容不变、已保存标签禁用、不支持载荷忽略、同步失败保护及 Markdown/Mermaid 边界。验证：`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml`（165 passed / 0 failed）、`npm run check`（500 passed / 0 failed，24 个测试文件）、`npm run build`、`git diff --check` 全部通过；`npm run tauri -- build` 与 macOS 真实应用验收留待最终集成验收任务。
- 2026-08-21 完成「首次保存采用语法模式建议文件名」：`suggestedSaveFileName` 固定 15 模式首选后缀并在完整 Untitled 显示名后直接追加（`Plain Text` 不追加、编号保留），首次保存面板准备完成时对无路径标签一次设置建议名，已保存 Save As 仍用 Rust 草稿名；`clearTabSyntaxMode` 仅在保存成功取得带路径可信描述符后清除临时模式，取消、目录取消、目标冲突等待与失败保留；保存后语言、状态栏与原生菜单按实际路径重识别，用户编辑过的文件名不被覆盖。验证：定向单测 49 passed、新增 App 集成用例 7 passed；`npm run check`（510 passed / 0 failed）、`npm run build`、`git diff --check` 通过；release 构建与真实应用验收留待最终集成验收任务。
- 2026-08-21 完成集成验收与文档收尾：完整回归首次暴露 `Editor.test.ts` 把 CodeMirror 增量解析是否在同一调度片内追上 EOF 当作产品契约，造成偶发 `null`；保留相邻强制解析用例对语法树路径的覆盖，将该用例收窄为“树已追上则使用树、未追上则回退文本扫描，用户按 Enter 均能立即自动闭合”，未修改生产逻辑。最终 `npm run check`（513 passed / 0 failed）、`npm run build`、Rust fmt/test（167 passed / 0 failed）、`npm run tauri -- build` 与 `git diff --check` 通过；release bundle 经本地 ad-hoc 签名后 `codesign --verify --deep --strict` 通过。Computer Use 在该 release `Textora.app` 中确认：已保存标签禁用 `Syntax`；两个 Untitled 分别保持 Java/SQL 且新标签默认 Plain Text；临时 Markdown/Mermaid 不开放专属入口；保存面板建议 `Untitled.java` 与 `Untitled 2.sql` 并在面板期间禁用菜单；取消后保留临时模式；用户将 SQL 建议改为 `.md` 后按最终名称保存，状态与 Markdown 专属入口按实际路径切换，后续 Save As 使用实际文件名；仅选择临时模式的干净标签关闭时不触发未保存确认。验收临时文件已清理。
- 2026-09-10 用户新增需求：通过 `+` 创建 Untitled 后，选择 Syntax 应与直接打开对应格式文件一样获得已有功能。规格据此把“格式专属能力只认实际文件身份”改为“高亮、状态栏和格式专属能力统一使用有效语言”；保存建议、会话隔离、源码权威、保存成功后按实际路径重识别等既有规则不变。
- 2026-09-10 完成格式专属能力一致性扩展与发布验收：新增 `effectiveDocumentLanguage`，Untitled 采用标签 Syntax，已保存标签仍按实际路径；App 的高亮、状态栏和 Markdown/Mermaid 专属能力统一使用该结果。自动化覆盖 Untitled Markdown Preview/WYSIWYG/Format、Untitled Mermaid Preview、模式切换、标签隔离和异步格式化失效；`npm run check`（538 passed / 0 failed）、`npm run build`、Rust fmt/test（167 passed / 0 failed）、`npm run tauri -- build`、release 与安装版本严格签名校验、`git diff --check` 通过。release 已部署到 `/Applications/Textora.app`；真实应用使用两个临时 Untitled 标签确认 Markdown Preview 渲染、WYSIWYG 块编辑视图、JavaScript fence Format 输出，以及 Mermaid Preview 本地 SVG 渲染和标签能力隔离。
- 2026-12-09 完成「首次保存自动补扩展名」：`completedSaveFileName` 复用首选后缀映射，按最后一个点判断已有扩展名（`notes` → `notes.md`、`.env` → `.env.md`、`notes.` → `notes.md`，`notes.CUSTOM` 原样保留）。确认时先校验原始输入，再补全并以同一最终名称做目标预览与写盘，覆盖提示显示补全后的文件名与位置，改名或换目录后重新预览；取消与失败保留草稿和临时模式，已保存文档的 Save As 与 `Plain Text` 按输入保存。自动化新增补全边界和 App 用例（预览参数、写入文件名、已打开目标拦截、覆盖确认沿用预览名称、重新预览、关闭时首次保存）。验证：`npm run check`（786 passed / 0 failed，31 个测试文件）、`npm run tauri -- build --bundles app`、`git diff --check` 通过；macOS release 实机（隔离 profile）确认 `⌘S` 改名保存为 `.md`、覆盖提示显示完整目标且确认前原文件字节不变、Replace 按预览名称写入、已打开目标拦截、取消后草稿保留、显式 `.py` 按实际名称识别为 Python、`Plain Text` 不带扩展名。证据见 [RESULT](../tasks/T08-first-save-extension/RESULT.md)，待 Codex 确认。
- 2026-12-09 修复「预览后出现的目标可被静默覆盖」：目标预览的结论记录在 Rust 目录授权上并绑定最终文件名，写入携带 `create` / `replace` 决定，只按预览结论落盘——预览不存在走原子不覆盖创建，已存在目标须确认替换且仍匹配预览时指纹，否则拒绝并重新预览提示。新增 Rust 回归 4 项与 App 用例 3 例；`npm run check`（789 passed / 0 failed）、Rust fmt/test（187 passed / 0 failed）、release 构建与 `git diff --check` 通过；macOS release 实机用目录监视器在预览后制造同名文件，确认只点 Save 时原字节不变并显示补全名称的 Replace 提示，确认前被更换的目标需再次确认。证据见同一 RESULT，待 Codex 复审。

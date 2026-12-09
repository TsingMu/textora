# RESULT · T08 按所选语法模式补全首次保存扩展名

- **状态**：`complete`（Codex 已确认）· TASK r1 / SPEC FS-01、FS-02 · 2026-12-09。基于 `9faa562421f3ec66a3c09dbd1de04520b47feffa` 加工作区实现；规划文档的既有改动保持原样。
- **交付**：`completedSaveFileName` 复用首选后缀映射和“最后一个点”的扩展名判断，只用于首次保存确认。`handleSaveAsConfirm` 先按原始输入做既有文件名校验，再补全并把最终名称写回面板，用同一目录授权和最终名称做目标预览与写盘；改名或换目录即清除覆盖确认并重新预览。覆盖提示显示最终文件名与位置。已保存文档的 Save As 和 `Plain Text` 按输入保存。
- **FS-02 修复（预览结论绑定写入）**：
  - Rust：`preview_save_target` 把预览结论记入目录授权（`PendingSaveDirectory.previewed`），绑定授权目录与最终文件名，分为不存在 / 即当前原路径 / 已存在（含预览时指纹）。`save_document_as_at` 新增必需 header `textora-target-decision`（`create` / `replace`），`choose_previewed_save_target` 只按记录的预览与覆盖决定选择 `SaveTarget`：预览不存在走原子不覆盖的 `NewTarget`；已存在目标须用户确认替换且仍匹配预览时指纹才走 `ExistingTarget`；当前原路径继续走 `InPlace`，保留打开指纹与只读保护，原路径缺失仍报目标缺失。没有与本次授权目录、文件名一致的预览，或未确认替换，一律拒绝且不写字节。写入时按磁盘现状重新观测的 `choose_save_target` 已移除。
  - 前端：`saveAsAt` 携带 `targetDecision`。写入返回 `save-conflict` 时保留草稿，按同一最终名称重新预览：需覆盖则显示补全名称的 Replace 提示并等待确认；用户刚确认过替换时附说明 “The file changed on disk after it was checked. Nothing was written.”；目标再次消失则提示 “The file changed on disk while saving. Nothing was written. Save again to retry.”，不自动重试。
- **P2 修复（预览不被命名管道阻塞）**：
  - 指纹读取只接受普通文件：`read_target_fingerprint` 改用 `open_regular_file`。Unix 下先以 `O_NONBLOCK` 打开（打开 FIFO 立即返回），再校验**已打开句柄**的类型为普通文件，最后用 `fcntl(F_SETFL)` 清除该标志恢复阻塞读。路径在检查前后被换成 FIFO 时，被检查的正是那个 FIFO，同样被拒绝。指向普通文件的符号链接照常跟随；FIFO、指向 FIFO 的链接和目录立即以 `save-failed` 失败，不等待对端。强制覆盖的基线读取（`force_overwrite_inner`）共用该函数。
  - 预览改为异步：`preview_save_target` 先在锁内把授权、归属、可信文档与预览序号解析为 `TargetPreviewTicket`（`open_target_preview`），存在性检查与指纹读取、哈希全部移入 `spawn_blocking`（`observe_target_preview`），主线程不再执行预览的磁盘 I/O。
  - 预览与授权的绑定不变：结论凭序号记回同一授权（`DocumentStore::begin_target_preview` / `settle_target_preview`、`PendingSaveDirectory.preview_sequence`）。观测失败清除该授权的当前预览，不留下可供写入的旧结论；较早开始、较晚结束的预览不能覆盖或清除较新的结论；授权在观测期间被消费或替换时返回 `missing-grant`。
  - 新增 `cfg(unix)` 直接依赖 `libc`（`src-tauri/Cargo.toml`，锁定版本仍为 0.2.186）：std 不暴露 `O_NONBLOCK` 常量与 `fcntl`。前端未改动。
- **写入阶段修复（预览后改成 FIFO 的空目标卡住写入）**：
  - Rust：非阻塞打开与句柄类型校验从 `src-tauri/src/ipc.rs` 下沉为保存核心的共用函数（`src-tauri/src/document/save.rs` 的 `open_regular_file` / `restore_blocking_reads`），预览的指纹读取与写入复核共用同一实现；crate 内部枚举 `TargetOpenError` 让「非普通文件」与系统错误可辨。`verify_no_conflict` 按同一个已打开句柄依次检查类型、长度和指纹：目标缺失，或变成 FIFO、目录等非普通文件（含经符号链接指向者），一律按 `SaveConflict` 拒绝，其他 I/O 错误保持原样。只读与指纹判定不变；首次校验和替换前的最终复核走同一函数。
  - 行为：首次保存 / Save As 确认替换后目标已变成非普通文件时，写入按 `save-conflict` 被拒并保留草稿，前端按同一最终名称重新预览，预览同样立即失败，面板显示 “The file could not be saved.” 并回到可操作状态，用户可改名、取消并继续编辑。已保存文档的原路径被换成非普通文件时走普通保存冲突（`save-conflict-content-changed`，沿用既有冲突提示）。预览侧的返回值与错误码未变，前端产品代码未改动。
  - 回归：Rust `empty_target_swapped_to_a_fifo_before_the_write_is_a_prompt_conflict` 与 `empty_target_swapped_to_a_fifo_before_the_final_recheck_is_a_prompt_conflict`（各覆盖 `InPlace` 与 `ExistingTarget`，断言及时返回、FIFO 保留、无临时文件残留），`replacing_an_empty_previewed_target_swapped_to_a_fifo_fails_promptly`（预览 → 换成 FIFO → 确认替换 → 及时被拒，目录授权保留，重新预览立即失败并清除结论）；App `leaves Saving when the confirmed target became a named pipe and stays editable`。

| 验收 | 实际结果 |
| --- | --- |
| FS-01 | **通过，Codex r1 已确认**。补全逻辑三轮修复均未改动；本轮回归见下方 `npm run check` 与实机第 1 项的改名保存。 |
| FS-02 | **通过，Codex 已确认**。覆盖保护、其他标签占用拦截、改名或换位置重新预览、取消与失败保留临时模式和未保存内容均未改动，自动化全部覆盖。预览阻塞已修复并经 Codex 复核（Rust `target_fingerprint_reads_regular_files_and_symlinks_but_never_waits_for_a_fifo`、`preview_of_a_fifo_target_fails_promptly_without_a_writable_conclusion`、`stale_preview_result_never_replaces_the_latest_preview`）。写入阻塞本轮修复：预览后的空目标被换成无写端 FIFO 时，确认替换后的写入与最终冲突复核都及时按冲突拒绝（Rust 两项 `empty_target_swapped_to_a_fifo_…` 与 `replacing_an_empty_previewed_target_swapped_to_a_fifo_fails_promptly`；实机第 1～2 项）；退出 Saving 后可改名、取消并继续编辑（App `leaves Saving when the confirmed target became a named pipe and stays editable`；实机第 1～2 项）。 |

## 验证 · 写入阶段修复（最终候选）

- `npm run check` **PASS**（仓库根目录，exit 0）：typecheck 通过，31 个测试文件 790 passed / 0 failed（新增 App 用例 1 例）。日志 `/private/tmp/t08/w1-check.log`。
- `cargo fmt --manifest-path src-tauri/Cargo.toml --check` **PASS**（exit 0）。`cargo test --manifest-path src-tauri/Cargo.toml` **PASS**（exit 0）：193 passed / 0 failed，较上轮新增 3 项，无警告。日志 `/private/tmp/t08/w1-fmt-check.log`、`/private/tmp/t08/w1-cargo-test.log`。
- 反向验证：临时把 `verify_no_conflict` 换回「按路径取元数据后阻塞 `File::open`」的旧实现，3 项新 Rust 用例都在 5 秒超时处失败（`/private/tmp/t08/w1-test-mutation.log`），随后恢复修复代码（与修复版本逐字节一致）。
- `npm run tauri -- build --bundles app` **PASS**（exit 0，`/private/tmp/t08/w1-build1.log`）。候选主程序 SHA-256 为 `1a3810c0e25829268592240d41301d42d61be95778c3b207f1c5840ea1e5df54`；隔离副本经 `codesign --force --deep --sign -` 重签后为 `c2e4a62a4c895cae1367b0bb196fd2f6c19135d191436c07b04b6053d6bfba1d`，`codesign --verify --deep --strict` exit 0。
- `git diff --check`、`git diff --cached --check` **PASS**（exit 0）。
- macOS 26.5（25F71）/ arm64 **实机 PASS**：release 候选以隔离 profile 启动（`HOME`、`CFFIXED_USER_HOME` 指向临时目录），原生菜单、键盘与鼠标均为真实事件。脚本、AX 转储、截图和样例在 `/tmp/textora-t08-w1.oKyDIQ/`，脚本与完整输出在 `/private/tmp/t08/`（`w1_common.zsh`、`w1a.zsh`～`w1c.zsh`、`w1_final.log`；临时路径，不是永久证据）。
  1. **Replace 提示出现后目标被换成 FIFO**：预建空文件 `W1-doc.md`，Markdown 草稿 `⌘S` 改名 `W1-doc`，提示 “A file named "W1-doc.md" already exists in "docs". Replace it?”；外部把该文件换成无写端 FIFO 后点击 Replace。自点击起约 0.34 秒面板回到可操作状态，提示 “The file could not be saved.”，文件名输入框可编辑，按钮 Cancel / Save 可用；FIFO 仍为 `prw-r--r--`，目录无临时文件残留。改名 `w1-renamed` 后提示消失，保存为 `w1-renamed.md`（15 字节 `T08 write draft`），FIFO 保留。
  2. **最终冲突复核前被换成 FIFO**：`W2-doc.md` 同样预览为空文件并停在 Replace 提示；目录监视器在保存临时文件出现时把目标换成 FIFO（`fifowatcher`，日志 “swapped … to a fifo”）。点击 Replace 后约 0.36 秒面板回到可操作状态并提示 “The file could not be saved.”，FIFO 保留、无临时文件残留。Cancel 后页签 `Untitled 2 Modified`、编辑器内容 `T08 final recheck draft`，继续键入 “ and more” 后仍为 Modified；再次保存为 `W2-kept.md`（32 字节）。
  3. **回归**：补全目标 `W1-replace.md` 已存在且非空，确认前 SHA-256 不变，点击 Replace 后写入 `T08 replace draft`（17 字节）；随后修改并 `⌘S` 普通保存，原路径更新为 27 字节，状态 Saved。
- **对照（上一候选，隔离重签主程序 `56135a0d…`，`/tmp/textora-t08-w1old.Yc6F76/`）**：同一场景下点击 Replace 后 t+2s、+4s、+6s 及数分钟后面板都停在 “Saving…”，Cancel 禁用。线程采样（`w1old_sample.txt`）显示阻塞线程位于 `atomic_write_with_recheck` 内的 `verify_no_conflict` → `File::open`。以写端打开 FIFO 3 秒后，首次复核读到空内容而通过并写出临时文件，最终复核再次阻塞；第二个写端出现后保存才完成，FIFO 被覆盖为 19 字节的普通文件（旧行为）。该实例的脚本与输出为 `w1old.zsh`、`w1old2.zsh`、`w1_old.log`、`w1_old2.log`。
- 新旧两个实例均经 `⌘Q` 正常退出，输入法恢复为原输入源，`/Applications/Textora.app` 的运行实例未被触碰。
- 本轮未在最终候选重跑、沿用自动化与此前候选实机证据的项目：不同显式扩展名保存后的语言识别、`Plain Text` 不带扩展名保存、无效文件名在补全前被拦截、其他标签占用目标被拦截。前端与补全逻辑本轮未改动。

## 验证 · P2 修复轮次（候选 `f1b228ee…`，Codex 已复核）

- `npm run check` **PASS**（仓库根目录，exit 0）：typecheck 通过，31 个测试文件 789 passed / 0 failed。前端本轮未改动。日志 `/private/tmp/t08/p2-check.log`。
- `cargo fmt --manifest-path src-tauri/Cargo.toml --check` **PASS**（exit 0）。`cargo test --manifest-path src-tauri/Cargo.toml` **PASS**（exit 0）：190 passed / 0 failed，较上轮新增 3 项；此后未再改动 Rust。日志 `/private/tmp/t08/p2-fmt-check.log`、`/private/tmp/t08/p2-cargo-test.log`。
- 反向验证：临时把 `open_regular_file` 换回阻塞的 `File::open`，两个 FIFO 用例在 5 秒超时处失败（`/private/tmp/t08/p2-test-mutation.log`），随后恢复修复代码。
- `npm run tauri -- build --bundles app` **PASS**（exit 0，`/private/tmp/t08/p2-build1.log`）。候选主程序 SHA-256 为 `f1b228ee918bc9c71ac8f2d400248191de736b121bc7354e81ef779a1a9fcff4`；隔离副本经 `codesign --force --deep --sign -` 重签后为 `56135a0dd214e8cf440dda11c2c87be58becea21e305eb9dbac4d92e98d7ec6b`，`codesign --verify --deep --strict` exit 0。
- `git diff --check`、`git diff --cached --check` **PASS**（exit 0）；未跟踪的 TASK/RESULT 已单独检查行尾空白。
- macOS 26.5（25F71）/ arm64 **实机 PASS**（该轮候选）：release 候选以隔离 profile 启动（`HOME`、`CFFIXED_USER_HOME` 指向临时目录），原生菜单、键盘与鼠标均为真实事件。脚本、AX 转储、截图和样例在 `/tmp/textora-t08-p2final.XUiq4J/`，脚本与完整输出在 `/private/tmp/t08/`（`p2a.zsh`～`p2g.zsh`、`p2_common.zsh`、`p2_final.log`；临时路径，不是永久证据）。
  1. **FIFO 目标及时报错后改名保存**：目录内预建无写端的 `fifo-doc.md`。Markdown 草稿 `⌘S` 改名 `fifo-doc`，补全为 `Fifo-doc.md`，点击 Save。约 0.2 秒面板回到可操作状态，提示 “The file could not be saved.”，文件名输入框可编辑，按钮 Cancel / Save 可用；FIFO 仍为 `prw-r--r--`，目录无其他文件。同一面板改名 `fifo-renamed` 后提示消失，保存为 `fifo-renamed.md`（14 字节 `T08 fifo draft`），页签显示 `fifo-renamed.md`。
  2. **报错后取消，草稿保留且可继续编辑**：`Fifo-keep.md` 为 FIFO，同样约 0.2 秒报错。Cancel 后面板关闭，页签 `Untitled 2 Modified`、状态 Modified / Markdown、编辑器内容 `T08 keep draft`；继续键入 “ and more” 后仍为 Modified。再次保存改名 `kept-draft`，生成 `Kept-draft.md`（23 字节）。
  3. **指向 FIFO 的符号链接**：`link-doc.md -> pipe`（`pipe` 为 FIFO）作为目标，约 0.2 秒报错，链接保持为符号链接。Cancel 后草稿保留，改名保存为 `Link-saved.md`（14 字节）。
  4. **复验 P1 覆盖确认**：补全目标 `Race-doc.md` 已存在，显示 `A file named "Race-doc.md" already exists in "docs". Replace it?`，确认前原文件 SHA-256 不变（`9265f3ee…`）；点击 Replace 后写入 `T08 replace draft`（17 字节，`8dc8b2cc…`）。
  5. **复验 P1 竞态**：目标 `Race2-doc.md` 预览时不存在，kqueue 监视器在保存临时文件出现时创建同名文件。仅显示 Replace 提示，文件保持监视器写入的 22 字节（`dba857ec…`），目录无残留临时文件；点击 Replace 后写入 14 字节草稿（`0b540e52…`）。
  6. **复验 P1 重新确认**：提示出现后目标被外部换成第二版（`abf1de48…`），点击 Replace 被拒，面板重新显示覆盖提示并附 “The file changed on disk after it was checked. Nothing was written.”，文件保持第二版；再次 Replace 才写入 `T08 changed draft`（17 字节）。
  7. **已保存文档回归**：`File > Save As…` 改名 `save-as-again` 保存到默认位置，不补扩展名，生成 `docs/save-as-again`（14 字节），语言按实际名称识别为 Plain Text。
  8. 实例经 `⌘Q` 正常退出，输入法恢复，`/Applications/Textora.app` 的运行实例未被触碰。
- **对照（上一候选，主程序 `771c486c…`）**：同一场景下点击 Save 后面板停在 “Checking…”，AX 请求约 7.5 秒才被应答且无结果，持续超过 21 秒；shell 以写端打开该 FIFO 后预览才继续，并弹出对 FIFO 的 Replace 提示（旧行为）。该实例随后改名保存并经 `⌘Q` 退出。据此确认旧候选卡在 FIFO 的打开上，新候选不再阻塞。

## 验证 · P1 修复轮次（候选 `771c486c…`，Codex 已复核）

- `npm run check` PASS：31 个测试文件 789 passed / 0 failed；`cargo fmt --check` 与 `cargo test` PASS：187 passed / 0 failed（`/private/tmp/t08/check.log`、`cargo-test1.log`）。`npm run tauri -- build --bundles app` PASS：主程序 `410886b96c298cb6a8d7b8d0d464379fc8d075d5e158b79211cd9acb45afe02b`，隔离重签副本 `771c486c7ee7670ca2be9b843ad2a6f4b64bdbc655fd6e14a24f24a8eab12048`，严格签名校验 exit 0。
- 实机证据在 `/tmp/textora-t08-qa2.8cBE5B/`：改名 `fix-first` 保存为 `Fix-first.md`、页签与语言按实际路径显示；预览后出现的目标只提示不覆盖、取消保留草稿、确认前被更换需重新确认、再次 Replace 才写入；已保存文档 Save As 不补扩展名。其中覆盖确认相关各项已在上方 P2 修复轮次的第 4～6 项重跑；无异常的改名首次保存由该轮第 1～3 项的改名保存覆盖。
- 上轮候选 `b81684fe9204feaa…` 的其余实机证据（其他标签占用的目标被拦截、显式 `explicit-notes.py` 按原名保存、`Plain Text` 不带扩展名保存、无效文件名在补全前被拦截）未在本轮重跑，由自动化回归覆盖。

## 自检

P2：核对了打开顺序——先以 `O_NONBLOCK` 打开再按句柄检查类型，不存在“先检查路径再打开”的窗口；该竞态无法在测试中确定性复现，结论依据代码顺序。预览结论只记回同一 `grant_id`，授权 id 单调不复用且路径、归属创建后不变；观测在线程池进行，不持有 store 锁。前端在预览期间禁用文件名、位置与确认按钮，并按面板 revision 丢弃过期结果，正常交互不会产生并发预览；后端序号只作为独立保证。观测失败后 `create` / `replace` 写入均被拒绝。

P1（前轮，仍成立）：核对了写入目标的全部来源：`InPlace` 仅由当前原路径产生；`NewTarget` 仅由“预览不存在”产生；`ExistingTarget` 仅由“预览已存在 + 用户确认替换”产生且基线为预览时指纹；其余组合均拒绝且不进入保存核心。前端的 `create` / `replace` 与预览结论一一对应，冲突后的重新预览不沿用旧确认、最多自动推进一次。

写入阶段（本轮）：核对了保存链路上对保存目标的全部读取。首次校验与替换前的最终复核都经 `verify_no_conflict`，预览与强制覆盖的基线读取经 `read_target_fingerprint`，二者共用同一个 `open_regular_file`；`resolve_save_target`、`capture_writable_permissions` 与 `classify_conflict` 只调用 `canonicalize` / `metadata`，不打开目标；临时文件以唯一名称 `create_new` 创建，命中任何既有目录项（含 FIFO）都只会换下一个名称。反向验证与旧候选对照分别确认新用例能识别回归、旧实现确实卡在 `File::open`。

实施中发现、未在本次处理的问题：上轮记录的保存核心阻塞已在本轮修复。另一处同类读取在打开文档的核心 `open_document`（`src-tauri/src/document/mod.rs`），仍以阻塞的 `File::open` 打开：已打开文档的原文件若被换成无写端的 FIFO，外部变化复核（`src-tauri/src/ipc.rs` 的 `classify_external_change` 等）可能在读取时等待对端。该路径不在 T08 的保存链路内，早于本任务存在；来自代码阅读，未复现，交 Codex 判断是否另行处理。

## 偏差与说明

- 非普通文件目标沿用既有 `save-failed`，面板显示 “The file could not be saved.”；未新增错误代码（新增代码属公共契约变更）。
- 为 `O_NONBLOCK` 与 `fcntl` 新增直接依赖 `libc`，`Cargo.lock` 仅增加 `textora` 对 `libc` 的依赖边，版本不变。
- 规格 `unsaved-document-language-mode.md` 的 FS-02 已勾选，状态标注为“待 Codex 复审”，并补一条规则：非普通文件目标使检查立即失败、不提供覆盖。
- 覆盖提示文案显示最终文件名与位置（为满足“覆盖提示显示完整目标”），对已保存文档的 Save As 同样生效；自动化只按选择器断言，没有文案依赖。
- 首次确认时文件名输入框会更新为补全后的名称，用户可直接再编辑；覆盖确认使用的就是该值。
- 预览读取已存在目标的指纹作为覆盖基线：目标存在但无法读取（目录、无权限、超过大小上限）时，预览直接报错，不再先显示覆盖提示、等到写入时才失败；最终结果同为拒绝保存。
- `textora-target-decision` 为必需 header，缺失或未知值按保存失败拒绝；缺省不视为已确认替换。
- 实机环境的系统自动大写会把输入框首个字母改成大写（`Fifo-doc.md`、`Race-doc.md` 等），属系统文本更正，不是产品逻辑，应用按输入框最终值保存。
- 未执行：关闭流程中的首次保存补全仍只有自动化证据，实机未走完该流程；已保存文档经 Save As 命中 FIFO 目标未单独实机验证，与 Untitled 流程共用同一预览命令，由 P2 修复轮次实机的第 1～3 项和 Rust 用例覆盖。已保存文档原路径被换成 FIFO 后的普通保存同样未单独实机验证，由 Rust 用例覆盖。
- 写入阶段修复把预览使用的非阻塞打开下沉为保存核心的 `pub(crate)` 函数，`ipc.rs` 改为引用；预览的返回值与错误码未变。为区分「非普通文件」与系统错误新增 crate 内部枚举 `TargetOpenError`，不涉及公共接口或 IPC 契约。
- 目标变成非普通文件在写入前按 `SaveConflict` 处理，没有新增错误代码。
- 旧候选对照里，3 秒的写端只够让首次复核通过，最终复核会再次阻塞；修复后的两处复核都不再依赖写端。
- 实机用例的文件名首字母用大写（`W1-doc` 等），避免系统自动大写与大小写不敏感卷造成的名称歧义。
- 实机首轮为脚本调试轮次（一次脚本误把文本键入已保存文档并触发普通保存），该目录不作为证据；以上读数与样例均来自全新目录的完整一轮 `p2_final.log`。

## Review

Codex 完整 Review · 2026-12-09。FS-01 确认通过，FS-02 需修复后复审。

- **P1 · 在预览之后出现的文件可被静默覆盖**（已关闭）。`src/App.tsx` 的 `handleSaveAsConfirm` 在补全后的目标预览为不存在时直接调用 `performSaveAs`。写入请求未携带已检查的目标状态或覆盖决定。若同名文件在预览后、`src-tauri/src/ipc.rs` 的 `save_document_as_at_inner` 调用 `choose_save_target` 前出现，后端按当时状态选择 `ExistingTarget`，用新出现文件的指纹作为覆盖基线。内容稳定时，现有指纹复核允许替换，用户只点过 Save。共享保存链路在 T08 前已有这个窗口，T08 的 FS-02 同样要求保护补全后的目标。
- 独立复跑 `npm run check`，31 个文件共 786 项通过。`git diff --check` 和 `git diff --cached --check` 通过。复核原 release 与隔离重签候选主程序 SHA-256，均与实施记录一致，隔离候选签名校验通过。抽查覆盖提示、取消、显式扩展名的 AX 记录及覆盖前后的文件指纹。

### P1 修复轮次

对应上轮修复交接：

1. 预览结论与覆盖确认绑定同一授权目录及最终文件名：`src-tauri/src/ipc.rs` 的 `PendingSaveDirectory.previewed`、`record_target_preview`、`resolve_save_target`（`record_target_preview` 已在 P2 修复轮次由 `begin_target_preview` / `settle_target_preview` 取代）。
2. 预览不存在时使用原子不覆盖的 `NewTarget`；提交时目标已出现则保留目标字节和草稿，由前端重新预览并提示：`choose_previewed_save_target`、`src/App.tsx` 的 `performSaveAs` 的 `save-conflict` 分支与 `previewThenSave`。
3. 只有用户确认过的已存在目标才可替换，且基线为预览时指纹，目标变化即重新提示：`previewed_target_state` 与 `save_document_as_at` 的 `textora-target-decision`（`src/platform.ts` 的 `saveAsAt`）。
4. 原路径保存的指纹与只读保护保留：`choose_previewed_save_target` 首段，实机第 5 项末尾与 Rust `previewed_current_path_keeps_in_place_fingerprint_protection`。
5. 复审入口：`git diff -- src-tauri/src/ipc.rs src/App.tsx src/platform.ts src/platform.test.ts src/App.test.tsx`（`src/App.test.tsx`、`src/languageRecognition*` 含上轮已确认的改动）。

### Codex 复审 · 2026-12-09

- **P1 已关闭**。复核 `NewTarget` 的原子不覆盖路径、`ExistingTarget` 使用预览指纹与用户确认、冲突后的重新提示，以及 `InPlace` 沿用原文档指纹。独立复跑 `npm run check`（789 项）、Rust 格式检查与测试（187 项）均通过。复核 release 候选和隔离副本的 SHA-256、隔离副本签名、命名冲突的 AX 记录和落盘样例。
- **P2 · 保存预览遇到命名管道会阻塞**。`src-tauri/src/ipc.rs` 的同步命令 `preview_save_target` 现在对已有目标直接调用 `read_target_fingerprint`。预览的存在性检查接受 FIFO 或指向 FIFO 的符号链接，`File::open` 在缺少写端时阻塞在检查文件类型之前。以前预览只查询元数据，用户可以看到覆盖提示并取消。现在同步预览无法返回，保存面板停在检查阶段，未保存草稿无法通过正常交互继续处理。独立用临时 FIFO 和 Rust `File::open` 探针确认阻塞，未在 Textora 窗口内重跑该场景。

### P2 修复轮次

对应上节修复交接，供 Codex 复审：

1. 非阻塞打开与句柄类型检查、恢复阻塞读：`src-tauri/src/ipc.rs` 的 `open_regular_file`、`restore_blocking_reads`、`read_target_fingerprint`；`force_overwrite_inner` 的基线读取共用。
2. 异步预览与授权绑定：`preview_save_target` → `preview_save_target_inner`、`open_target_preview`、`observe_target_preview`、`settle_target_preview`、`TargetPreviewTicket`；`PendingSaveDirectory.preview_sequence` 与 `DocumentStore::begin_target_preview` / `settle_target_preview` / `find_save_grant`（取代 `record_target_preview`）。
3. Rust 回归三项（名称见 FS-02 一栏），既有五处预览调用改为经 `block_on`。依赖变更：`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`。
4. 复审入口：`git diff -- src-tauri/src/ipc.rs src-tauri/Cargo.toml src-tauri/Cargo.lock`（`ipc.rs` 同时含前两轮已复核的改动）。
5. 待 Codex 判断的范围外观察见「自检」末段（保存核心对预览后被换成 FIFO 的空目标的阻塞读取）。

### Codex 再复审 · 2026-12-09

- **原 P2 已通过**。核对了异步预览、非阻塞打开与句柄类型校验，以及过期预览结果不会改写授权记录。独立复跑 `npm run check`（789 项）及 Rust 格式检查和测试（190 项）均通过。复核最终 release 与隔离副本主程序指纹、隔离副本签名，并抽查实机日志中的 FIFO / 链接报错、改名保存和覆盖重确认。沿用候选的实机证据。
- **P2 · 预览后改成 FIFO 的空目标仍会卡住写入**。预览已完成并持有空普通文件的指纹，外部进程随后将路径换成无写端的 FIFO。用户确认 Replace 后，`src-tauri/src/document/save.rs` 的 `verify_no_conflict` 仅先比较长度。FIFO 的长度也是 0，随后的阻塞 `File::open` 一直等待。保存面板停在 Saving，Cancel 禁用，无法重新提示或继续编辑。这是既有保存核心路径，但在 T08 的预览后目标变化场景中直接触发，FS-02 仍未通过。独立探针调用现有 `verify_no_conflict` 函数体，对空普通文件立即通过，换成无写端 FIFO 后在两秒未返回并由父进程终止。未在应用窗口复现写入阻塞。

#### 写入阶段修复交接

让 `verify_no_conflict` 复用预览采用的非阻塞打开与句柄类型校验，按同一个已打开句柄检查类型、长度和指纹。把目标变为非普通文件作为冲突处理，保留草稿、原路径的只读与指纹判定，以及普通文件符号链接行为。补 Rust 回归覆盖空目标在预览后、首次写入或最终冲突复核前被换成无写端 FIFO，断言及时返回、FIFO 保留且无临时文件残留。补 App 用例确认退出 Saving 后可以改名、取消并继续编辑。运行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml`、`npm run tauri -- build --bundles app` 和 `git diff --check`，在最终 macOS 候选复验目标变化时的恢复流程。

### 写入阶段修复轮次

对应上节修复交接，供 Codex 复审：

1. 共用的非阻塞打开与句柄类型校验：`src-tauri/src/document/save.rs` 的 `open_regular_file`、`restore_blocking_reads`、`TargetOpenError`（由 `ipc.rs` 下沉，预览与写入共用）。
2. 冲突复核按同一已打开句柄检查类型、长度和指纹：`verify_no_conflict`。只读、指纹与符号链接行为未变，`InPlace` 与 `ExistingTarget` 共用；普通文件符号链接仍由既有用例 `save_via_symlink_updates_resolved_target_and_keeps_link` 覆盖。
3. 回归：Rust `empty_target_swapped_to_a_fifo_before_the_write_is_a_prompt_conflict`、`empty_target_swapped_to_a_fifo_before_the_final_recheck_is_a_prompt_conflict`、`replacing_an_empty_previewed_target_swapped_to_a_fifo_fails_promptly`；App `leaves Saving when the confirmed target became a named pipe and stays editable`。前端产品代码未改动。
4. 实机：最终候选的第 1～3 项与上一候选的对照（含线程采样），见「验证 · 写入阶段修复」。
5. 复审入口：`git diff -- src-tauri/src/document/save.rs src-tauri/src/ipc.rs src/App.test.tsx`。`ipc.rs` 本轮的增量是删除本地的打开实现、改为引用保存核心并新增一条用例，其余为前几轮已复核的改动。
6. 待 Codex 判断的范围外观察见「自检」末段（打开文档核心的阻塞读取）。

### Codex 最终复审 · 2026-12-09

- FS-01、FS-02 通过，写入阶段 P2 关闭。首次和最终冲突复核使用同一非阻塞打开和普通文件句柄校验，非普通文件返回 `SaveConflict`。普通文件符号链接、同路径保存及不同目标的覆盖确认仍有回归覆盖。
- 独立复跑 `npm run check`（31 个文件、790 项）、Rust 格式检查和 `cargo test --manifest-path src-tauri/Cargo.toml`（193 项），均通过。核对最终 release 与隔离副本的 SHA-256、隔离副本签名和 macOS 实机日志。实机证据显示首次写入和最终复核遇到 FIFO 都及时退出 Saving，FIFO 保留、无临时文件残留，改名或取消后可继续保存草稿。复审沿用已有 release 构建和实机证据。
- 已有文档外部变更检测仍可能经 `open_document` 阻塞在非普通文件上。该路径属于打开和重新读取文档，保留于自检的范围外观察。T08 范围内无待修问题，无需另附修复说明。

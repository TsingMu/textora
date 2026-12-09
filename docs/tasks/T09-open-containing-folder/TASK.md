# TASK T09 · 在 Finder 中打开文件所在文件夹

- **状态** `ready` · r3 · 2026-12-09
- **需求依据** [在 Finder 中打开文件所在文件夹](../../features/open-containing-folder-in-finder.md) AC-1–AC-3。需求为右键文件标签并打开文件夹，规划补充了无路径时的菜单表现、标签改绑及失败行为。
- **基线与依赖** `024af4096272c0645f618b65b931e0cd389d855a`。已有文件标签、首次保存与 Save As、可信文档路径及 macOS Cocoa 绑定，无前置任务。规划前唯一工作区改动为 Backlog 新增本条需求，已转入本任务。
- **规模与风险** Medium / medium。单一菜单动作需要前端、受限 IPC 和 Finder 联动。风险集中在后台或已改绑标签指向错误目录；操作本身只打开目录。

## 实施

1. 在 `src/App.tsx` 的 `.document-tab-select` 接入标签右键菜单，包含 **Open Containing Folder**。沿用 `src/MarkdownWysiwygTableMenu.tsx` 已有的菜单定位、焦点与关闭模式，限于标签入口。菜单打开时记录命中的 `tabId`、文档 ID 和关联路径；点击动作时从 `tabSessionRef` 复核对应项，遵守 `tabsAreLocked()`。支持从聚焦的标签开启上下文菜单并用键盘选取。r3 根据用户反馈，用菜单项底色高亮表示聚焦和悬停。转交 Finder 前关闭菜单。无路径、取消、失效或锁定时不发起请求。
2. `src/platform.ts` 新增仅传文档 ID 的调用，在 `src-tauri/src/lib.rs` 注册命令。Rust 在 `src-tauri/src/ipc.rs` 限制主窗口调用，复用 `DocumentStore::active_path_for` 在执行时解析可信的活动文档关联（含后台标签），取 `Path::parent()`，确认父目录可用。未知、关闭或仅待采用的文档 ID 一律拒绝；文件是否仍存在不作为打开仍可用父目录的条件。不要规范化文件路径或基于显示名称重建路径。
3. macOS 端复用 `objc2-app-kit` 的 `NSWorkspace` feature。r2 采用 `selectFile:inFileViewerRootedAtPath:`，以父目录为 Finder 根目录并传空选中文件，明确将操作交给 Finder。目录校验放到阻塞工作线程，调用系统前在主线程复核文档关联并处理路径转换及系统返回失败。沿用最小 Tauri capability；IPC 不接收路径或通用 URL。请求目标仍有效时，在工作区显示可关闭的失败通知，过期回包直接丢弃。

## 验收与验证

- **AC-1–AC-3 前端** 在 `src/App.test.tsx` 覆盖后台标签传入正确 ID 且不切换活动标签，无路径、取消与过期菜单不发起 IPC，首次保存和另存为后使用当前关联，以及失败提示。Rust 覆盖可信路径的父目录解析、未知/未采用/已关闭 ID 拒绝、父目录不存在以及仅文件缺失时父目录仍可用。
- **L3**。Finder 系统集成需要在一个 macOS 环境对 release 应用实测。仓库根目录待执行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`cargo test --manifest-path src-tauri/Cargo.toml`、`npm run tauri -- build --bundles app` 和 `git diff --check`。使用两个不同目录下的同名文档，至少一个目录名含中文和空格。右键后台标签后核对 Finder 实际目录、原活动标签和未保存修改，再验证 Untitled 首次保存前后、另存为后的目录变化及菜单取消。系统失败若无法稳定手动制造，引用受控 Rust 或前端测试中的失败证据。
- 同目录交付 `RESULT.md` 并逐项记录证据，交 Codex 聚焦确认。该单级任务承接所列平台验证。

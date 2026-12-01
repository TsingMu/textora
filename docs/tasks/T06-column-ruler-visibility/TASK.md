# TASK: T06 — 独立显示或隐藏源码列标尺

- **状态 / 修订**：`ready` / r1 · 2026-12-01。用户已确认，实施状态见[当前任务](../current.md)。
- **依据**：[列标尺开关 SPEC](../../features/editor-column-ruler-visibility.md)。HEAD `0d30956451bd720966c6abb14d180e1a6d53ecfc`，规划开始时工作区干净。现有标尺和原生 `Word Wrap` 已完成，实施前复核相关差异即可。
- **规模 / 风险**：Medium / medium。交付一个完整的查看偏好，主要风险在原生菜单与前端启动同步、布局和编辑状态回归。

## 实施边界

1. `src/Editor.tsx` 增加默认开启的标尺展示偏好。以「标尺偏好开启且软换行关闭」作为统一条件，控制 `ColumnRuler` 渲染、`has-column-ruler` 样式及测量监听生命周期。重新显示时用当前 CodeMirror 实例重新测量。沿用 `src/App.css` 的顶部留白规则，核对隐藏/重现时的横向滚动。保留编辑器实例和 Word Wrap 配置，坐标算法沿用现有实现。
2. `src/App.tsx` 持有应用级状态，通过与 `src/wordWrapPreference.ts` 相同的方式同步读写独立键 `textora.columnRulerVisible`，值只接受 `true` 或 `false` 字符串，默认 `true`。通过现有源码编辑器分支传入 `Editor`。状态不进标签、文件会话或保存数据。
3. `src-tauri/src/lib.rs` 的原生 `View` 菜单路径与 `src/platform.ts` 沿用 `Word Wrap` 协议。新增固定 `Show Column Ruler` 勾选项、受限布尔初始化和携带明确布尔值的单向事件。先注册监听，再同步并启用；初始化失败保持禁用，发送失败恢复原勾选。两项偏好可独立变化，不扩大 Tauri 权限或建立通用设置框架。

## 验证与交付

建议 L3。`Editor.test.tsx` 验证显示条件、同一 EditorView 的选区/滚动及重新显示时测量；`App.test.tsx` 与 `platform.test.ts` 验证默认值、恢复、事件、跨模式和标签，以及不触发文档更新。`npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo test --manifest-path src-tauri/Cargo.toml` 与 `npm run tauri -- build --bundles app` 通过后，用 macOS release 对照 AC-1～AC-4 检查菜单、两种换行状态和真实重启。命令均待执行，结果记录于同目录 `RESULT.md`。需求确认并进入当前待办后，开始编码前执行项目状态门禁。

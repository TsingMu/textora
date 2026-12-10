# TASK T11 · 无损打开与保存 GB18030 四字节文件

- **状态** `ready` · r1 · 2026-12-10。依据 [GB18030 四字节文件规格](../../features/gb18030-four-byte-files.md) GB-01～GB-04。
- **基线与依赖** `0524662a6fd28848ac3d00bb4d23ab04ae7f9fa2`，规划前工作区干净。已有 [本地打开](../../features/open-local-file.md)、[普通保存](../../features/save-opened-file.md)、[内嵌另存为](../../features/save-as-inline-target-panel.md) 与原子写入。沿用 [D-005 / D-006](../../DECISIONS.md) 的安全原则，新增窄范围 GB18030 回退。
- **规模与风险** Medium / high。打开与保存是一个可独立验收的无损往返切片；错误解码或静默改变编码会污染用户文件，完成时须做 Codex 完整 Review。

## 实施

1. 在 `src-tauri/src/document/encoding.rs` 扩展 `TextEncoding`、`detect_and_decode` 和 `encode`。UTF-8 BOM 与 UTF-8 分支保持优先，包括非法 BOM 的立即失败。严格 CP936 仍执行 Microsoft 成员校验；整份通过后直接返回原编码。CP936 未接受时，复用 Cargo.lock 中的 `encoding_rs::GB18030` 做严格、无替换的完整解码，并以线性帧扫描确认至少一个四字节序列在实际字符边界被正确消费。字节外形不能替代完整解码。锁定映射依据见 [WHATWG GB18030](https://encoding.spec.whatwg.org/#gb18030) 与 [encoding_rs 0.8.35 源码说明](https://docs.rs/crate/encoding_rs/0.8.35/source/doc/GB18030.txt)。
2. 保持 `document/save.rs` 的换行规范化、大小、指纹与原子提交。严格 GB18030 编码失败返回 `UnencodableContent`，保留已有的字符定位语义；编码成功后，在写盘前用同一个 `detect_and_decode` 复核仍识别为 GB18030 且与待写 Unicode 完全相同，否则返回 `EncodingAmbiguous`。保留现有可信文档 ID 和二进制 IPC，普通 Save 以 Rust 持有的编码和路径为准。核对 `src-tauri/src/ipc.rs` 的描述符、错误映射、另存为 header、冲突和外部刷新共用链路。
3. 在 `src/platform.ts`、`src/App.tsx` 接通 GB18030 的描述符和状态栏。修正 `encodingToChoice` 当前将任意字符串编码映射为 GBK 的行为。已有 GB18030 标签的另存为预填可保留该格式或显式选 UTF-8；GB18030 写入选项仅服务于已有可信 GB18030 关联的文档，在后端另存为入口按文档关联校验。保存失败的提示说明不能以目标编码无损重开并可改用 UTF-8。沿用只读、Mixed 换行和冲突保护。验收后同步已变更的长期编码范围，保留 D-005 作为首版历史决策。

## 验收与验证

- **GB-01、GB-02**。Rust 使用固定黄金字节，至少包含 `D6 D0 CE C4 95 34 B2 35 81 30 8B 38`（`中文𠮷Ā`），分别构造 LF 和 CRLF。明确断言 CP936 拒绝、GB18030 精确解码、编辑后保存、连续保存以及从磁盘正常重开的编码和全文。黄金预期不由被测编码器生成。前端断言状态栏、普通 Save 关联和另存为预填。
- **GB-03、GB-04**。覆盖四字节截断、越界或未映射、双字节尾部误作四字节起点、合法四字节之后非法尾部、仅双字节扩展、非法 UTF-8 BOM。保存覆盖已锁定映射中不可表示的字符、删除唯一四字节证据导致重新分类、只读与外部指纹变化。核对拒绝前后的磁盘字节值，失败时编辑与脏状态保留。回归 UTF-8/CP936 优先级、合法 CP936 的 0x80 欧元以及原有编码歧义。
- **验证等级 L2 + L3**。仓库根目录待执行 `npm run check`、`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`cargo test --manifest-path src-tauri/Cargo.toml --locked`、`npm run tauri -- build --bundles app`、`git diff --check` 和 `git diff --cached --check`。macOS release 的隔离实例用固定字节样例验证状态栏、未修改哈希、连续保存与重开、另存为、删除唯一四字节字符后的拒写，以及 UTF-8 副本。使用独立的 GB18030 解码器核对共同映射范围内的实际磁盘样例和 LF/CRLF。用自动化覆盖确定性的拒写与恢复入口。

在同目录交付 `RESULT.md`，逐项映射 GB-01～GB-04 与证据，附实机候选哈希、样例字节和验证结果，提交 Codex 完整 Review。

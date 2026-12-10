# RESULT T11 · 无损打开与保存 GB18030 四字节文件

2026-12-10 · 实施完成，Codex 完整 Review 与验收通过。

## 验收

| 规格 | 结果与证据 |
| --- | --- |
| GB-01 | 固定字节 `D6 D0 CE C4 95 34 B2 35 81 30 8B 38` 被严格 CP936 拒绝，按 GB18030 精确解码为 `中文𠮷Ā`。原生 Open、系统打开事件及启动恢复显示 GB18030。未修改的样例普通保存并关闭后字节一致，包括以 `80` 表示欧元的兼容样例 `80 95 34 B2 35 0A`。 |
| GB-02 | LF、CRLF 样例分别连续两次写回原路径，关闭并经原生 Open 重开后仍显示 GB18030，正文含新增的 `😀`（`94 39 FC 36`）。内嵌另存为预填 GB18030，写出的 LF 副本与源文件当时的字节相同。Python 独立解码器逐字核对正文和换行。 |
| GB-03 | 单测覆盖截断、越界四字节指针、错位字节、非法尾部、仅双字节扩展、非法 BOM、U+E5E5 不可表示及编码重新分类。实机移除唯一四字节字符后，原文件仍为 `D6 D0 CE C4 95 34 B2 35 0A`，草稿 `ASCII draft` 及 Modified 状态保留。显式另存 UTF-8 成功，副本正文为 `ASCII draft\n`。带非法尾字节的样例在原生 Open 被拒绝。 |
| GB-04 | 自动化回归 UTF-8/BOM、CP936 优先、0x80 欧元和 GBK 歧义，以及只读、Mixed、大小限制、冲突和原子保存。拖放请求、启动恢复、外部刷新重试测试包含固定 GB18030 字节。实机外部原子替换已打开的副本后自动刷新，编码仍为 GB18030。后端测试确认只有可信 GB18030 文档可以请求以该编码另存。 |

## 验证记录

- `npm run check` 通过，31 个测试文件共 814 项。
- `cargo test --manifest-path src-tauri/Cargo.toml --locked` 通过，200 项。
- `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`git diff --check`、`git diff --cached --check` 通过。
- `npm run tauri -- build --bundles app` 通过。macOS 26.5 arm64 release 可执行文件 SHA-256 为 `b89d94c6fe8510d18a2cf54776edcf958dd2e1c77a2feb8b7a2abdf1eb5b81ad`。实机验证使用临时 bundle ID 重新签名的隔离副本，SHA-256 为 `c7ca450f536bd1f9ef4c5fe82f2c4a5f7c88d68c555253f14d5e0b443f047981`。
- 保存完成时 LF 样例与 GB18030 另存副本的 SHA-256 均为 `ab7cbe61a352778c498a8ca4321f641fb26652ef9e33a3ae8d2ea2b4f01f6fa3`。CRLF 样例为 `4c486349b8a1767a4b835c5f9ec31ac5aa2b0f36eee936c52e8a66d2ecb86869`。拒写样例前后均为 `bad3d5856b1d5cda83fe9009c7807d85de0896577807b7fe37f7f78ae2533561`。

## Codex Review

核对了编码优先级、帧边界、无替换解码、严格编码的字符偏移、写前按正常流程重开、授权目录及可信编码检查、普通保存的可信指纹和现有原子提交。复核中发现前端默认 UTF-8 解码器会吞掉 GB18030 正文开头的 U+FEFF，已改用共享的正文解码设置，并用前端测试覆盖。无待修复问题，无需另行交接修复说明。

import { invoke } from "@tauri-apps/api/core";

export type HealthStatus = {
  service: string;
  version: string;
};

export type TextEncoding =
  | { utf8: { bom: boolean } }
  | "gbk"
  | "gb18030";

export type LineEnding = "lf" | "crlf" | "mixed";

export type FileFingerprint = {
  sizeBytes: number;
  sha256: string;
};

export type DocumentDescriptor = {
  id: string;
  path: string;
  displayName: string;
  byteCount: number;
  encoding: TextEncoding;
  lineEnding: LineEnding;
  fingerprint: FileFingerprint;
  readOnly: boolean;
};

export type KnownDocumentPath = {
  tabId: string;
  path: string;
};

export type OpenDocumentSelection =
  | { kind: "opened"; descriptor: DocumentDescriptor }
  | { kind: "existing"; tabId: string };

export const SYSTEM_OPEN_REQUESTED_EVENT = "textora-system-open-requested";

export const EDITOR_MENU_COMMAND_EVENT = "textora-editor-menu-command";

/** 原生菜单发出的固定命令及其菜单上下文版本；Rust 不附带文档、路径或模式载荷。 */
export type EditorMenuCommand = {
  command: "open" | "save" | "save-as" | "open-containing-folder" | "export-pdf" | "export-docx" | "preview" | "wysiwyg" | "fill-column-sequence" | "format-code-block";
  revision: number;
};

/** `View > Preview` / `View > WYSIWYG` 的投影：每项不可用时禁用且不勾选。 */
export type EditorViewMode = {
  previewAvailable: boolean;
  wysiwygAvailable: boolean;
  previewChecked: boolean;
  wysiwygChecked: boolean;
};

export function syncEditorMenu(
  revision: number,
  openAvailable: boolean,
  saveAvailable: boolean,
  saveAsAvailable: boolean,
  openContainingFolderAvailable: boolean,
  exportAvailable: boolean,
  fillColumnSequenceAvailable: boolean,
  formatCodeBlockAvailable: boolean,
  viewMode: EditorViewMode,
): Promise<void> {
  return invoke<void>("sync_editor_menu", {
    revision,
    openAvailable,
    saveAvailable,
    saveAsAvailable,
    openContainingFolderAvailable,
    exportAvailable,
    fillColumnSequenceAvailable,
    formatCodeBlockAvailable,
    viewMode,
  });
}

export type SystemOpenSource = "drag-drop" | "finder";
export type SystemOpenRejection =
  | "not-single-file"
  | "not-local-file"
  | "not-a-file";
export type SystemOpenResult =
  | {
      kind: "opened";
      source: SystemOpenSource;
      descriptor: DocumentDescriptor;
    }
  | { kind: "existing"; source: SystemOpenSource; documentId: string }
  | {
      kind: "rejected";
      source: SystemOpenSource;
      reason: SystemOpenRejection;
    }
  | {
      kind: "failed";
      source: SystemOpenSource;
      error: DocumentCommandError;
    };

export const EXTERNAL_DOCUMENT_CHANGED_EVENT = "textora-external-document-changed";

export const WORD_WRAP_CHANGED_EVENT = "textora-word-wrap-changed";

/** 原生 `View > Word Wrap` 切换事件载荷：Rust 读取点击后切换的勾选值。 */
export type WordWrapChanged = {
  enabled: boolean;
};

/** 前端注册菜单事件监听并同步偏好后调用：设置菜单勾选并启用菜单（受限布尔命令）。 */
export async function initializeWordWrapMenu(enabled: boolean): Promise<void> {
  return invoke<void>("initialize_word_wrap_menu", { enabled });
}

export const COLUMN_RULER_CHANGED_EVENT = "textora-column-ruler-changed";

export async function initializeColumnRulerMenu(enabled: boolean): Promise<void> {
  return invoke<void>("initialize_column_ruler_menu", { enabled });
}

export const SYNTAX_MODE_CHANGED_EVENT = "textora-syntax-mode-changed";

/** 原生 `View > Syntax` 选择事件载荷：Rust 从固定模式 ID 表发出的明确模式。 */
export type SyntaxModeChanged = {
  mode: string;
};

/**
 * 同步原生 `View > Syntax` 子菜单（受限命令）：活动标签可操作时启用并唯一勾选
 * `checkedMode`，否则禁用全部模式项并清除勾选；`checkedMode` 仅接受固定模式清单。
 */
export async function updateSyntaxMenu(
  available: boolean,
  checkedMode: string | null,
): Promise<void> {
  return invoke<void>("update_syntax_menu", { available, checkedMode });
}

export type ExternalDocumentChanged = {
  documentId: string;
  kind: "content" | "metadata" | "missing" | "reloadFailed";
  error?: DocumentCommandError;
};

export type ExternalReloadReady =
  | { kind: "content"; descriptor: DocumentDescriptor }
  | { kind: "metadata"; descriptor: DocumentDescriptor };

export type ExternalReloadRetry =
  | { kind: "ready"; reload: ExternalReloadReady }
  | { kind: "missing" }
  | { kind: "failed"; error: DocumentCommandError }
  | { kind: "unchanged" };

export type DocumentErrorCode =
  | "file-too-large"
  | "unsupported-encoding"
  | "changed-during-read"
  | "read-failed"
  | "read-only"
  | "mixed-line-ending"
  | "unencodable-content"
  | "encoding-ambiguous"
  | "save-conflict"
  | "save-conflict-content-changed"
  | "save-conflict-target-missing"
  | "save-failed"
  | "unknown-document"
  | "invalid-file-name"
  | "missing-grant"
  | "grant-mismatch"
  | "session-manifest-write-failed";

export type DocumentCommandError = {
  code: DocumentErrorCode;
  message: string;
  character?: string;
  byteOffset?: number;
};

/** 兼容旧调用方的别名；打开与保存共用同一错误信封。 */
export type DocumentOpenError = DocumentCommandError;

export async function checkBackendHealth(): Promise<HealthStatus> {
  return invoke<HealthStatus>("health_check");
}

/**
 * 请求 Rust 显示系统文件对话框，并打开用户实际选择的单个文件。取消返回 `null`。
 * 前端不接收或提交任意路径。
 */
export async function selectAndOpenDocument(
  knownDocuments: readonly KnownDocumentPath[] = [],
): Promise<OpenDocumentSelection | null> {
  const selection = await invoke<OpenDocumentSelection | DocumentDescriptor | null>("select_and_open_document", {
    knownDocuments,
  });
  if (selection === null || "kind" in selection) {
    return selection;
  }
  return { kind: "opened", descriptor: selection };
}

/**
 * 逐项消费 Rust 原生事件保存的系统文件请求。调用方不能提交路径；队列为空返回 null。
 */
export async function takeSystemOpenRequest(): Promise<SystemOpenResult | null> {
  return invoke<SystemOpenResult | null>("take_system_open_request");
}

/**
 * 以原始二进制取回最近一次打开的文档内容（解码后的 UTF-8 字节）。文档 ID 必须与
 * `openDocument` 返回的一致；取回后后端缓冲即清空。
 */
export async function readDocumentContent(id: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("read_document_content", { id });
}

/** 启动恢复的一次推进结果；后端任意时刻至多一个已打开文件滞留候选缓冲。 */
export type SessionRestoreStep =
  | { kind: "started"; total: number; activeIndex: number | null }
  | { kind: "item"; descriptor: DocumentDescriptor; manifestIndex: number }
  | { kind: "already-open"; documentId: string; manifestIndex: number }
  | { kind: "failed"; displayName: string; error: DocumentCommandError }
  | { kind: "done" };

/**
 * 启动恢复的逐项推进。后端只读取 Rust 自有清单中的路径；首次返回清单概要，此后每次
 * 至多打开一个文件（内容经 `readDocumentContent` 取回后再推进），清单缺失/损坏或全部
 * 处理完返回 `done`。
 */
export async function restoreNextSessionDocument(): Promise<SessionRestoreStep> {
  return invoke<SessionRestoreStep>("restore_next_session_document");
}

/** 清单投影更新的结果：写入成功、generation 过期被忽略，或投影含过期文档 id 被拒绝。 */
export type SessionManifestUpdateStatus = "written" | "stale" | "rejected";

/**
 * 提交打开文件清单投影。只传后端可信文档 ID（路径由 Rust 投影）；generation 为当前
 * 进程单调递增编号，迟到提交在 Rust 侧被拒绝。真实写入失败时 reject。
 */
export async function updateOpenFilesManifest(options: {
  generation: number;
  documentIds: readonly string[];
  activeDocumentId: string | null;
}): Promise<SessionManifestUpdateStatus> {
  return invoke<SessionManifestUpdateStatus>("update_open_files_manifest", {
    projection: {
      generation: options.generation,
      documentIds: options.documentIds,
      activeDocumentId: options.activeDocumentId,
    },
  });
}

/** 采用 Rust 已复核的外部变化候选；内容正文随后经二进制读取通道取得。 */
export async function prepareExternalReload(
  id: string,
): Promise<ExternalReloadReady | null> {
  return invoke<ExternalReloadReady | null>("prepare_external_reload", { id });
}

/** 重新复核一次实时重载失败的目标；成功时返回可采用的既有外部 reload 描述。 */
export async function retryExternalReload(
  id: string,
): Promise<ExternalReloadRetry | null> {
  return invoke<ExternalReloadRetry | null>("retry_external_reload", { id });
}

/** 聚焦/恢复时复核一个已关联文档，返回与实时监听相同的安全变化信号。 */
export async function refreshExternalDocument(
  id: string,
): Promise<ExternalDocumentChanged | null> {
  return invoke<ExternalDocumentChanged | null>("refresh_external_document", {
    id,
  });
}

/** 将脏标签的完整编辑快照绑定到 Rust 已复核的外部内容变化候选。 */
export async function prepareExternalConflict(
  id: string,
  content: string,
): Promise<boolean> {
  const body = new TextEncoder().encode(content);
  return invoke<boolean>("prepare_external_conflict", body, {
    headers: { "textora-document-id": id },
  });
}

/**
 * 把当前内容以原始二进制保存回已打开文档的原路径。内容经 Raw body 传输，文档 id 经
 * `textora-document-id` header 传输——既不编码为 JSON 数字数组，也不作为大字符串。
 * 成功返回更新后的描述符（含新的指纹与字节数）。
 */
export async function saveDocument(
  id: string,
  content: string,
): Promise<DocumentDescriptor> {
  const body = new TextEncoder().encode(content);
  return invoke<DocumentDescriptor>("save_document", body, {
    headers: { "textora-document-id": id },
  });
}

/** 保存格式选择（首次保存/另存为时取自主界面右下角设置）。 */
export type EncodingChoice = "utf8" | "utf8-bom" | "gbk" | "gb18030";
export type LineEndingChoice = "lf" | "crlf";

export type SaveDirectoryGrant = {
  id: string;
  displayName: string;
};

export type SaveAsDraft = {
  fileName: string;
  directory: SaveDirectoryGrant | null;
};

export type TargetPreview = {
  exists: boolean;
  isCurrentPath: boolean;
  occupiedTabId: string | null;
};

/** 取得内嵌另存为面板的可信默认文件名与可选默认目录授权。 */
export async function prepareSaveAs(
  documentId: string | null,
): Promise<SaveAsDraft> {
  return invoke<SaveAsDraft>("prepare_save_as", { documentId });
}

/** 由 Rust 显示系统目录选择器；取消返回 null，前端从不接收真实路径。 */
export async function pickSaveDirectory(
  documentId: string | null,
): Promise<SaveDirectoryGrant | null> {
  return invoke<SaveDirectoryGrant | null>("pick_save_directory", {
    documentId,
  });
}

/** 只读预览授权目录与文件名组成的目标。 */
export async function previewSaveTarget(options: {
  id: string | null;
  directoryId: string;
  fileName: string;
  currentTabId: string;
  knownDocuments: readonly KnownDocumentPath[];
}): Promise<TargetPreview> {
  return invoke<TargetPreview>("preview_save_target", {
    documentId: options.id,
    directoryId: options.directoryId,
    fileName: options.fileName,
    currentTabId: options.currentTabId,
    knownDocuments: options.knownDocuments,
  });
}

/**
 * 写入决定，必须与目标预览的结论一致。后端只按同一授权目录与文件名记录的预览落盘：
 * `create` 表示预览时目标不存在（或即当前原路径），以原子不覆盖方式创建；`replace` 表示
 * 用户已确认替换预览时存在的目标。预览之后出现或变化的目标使写入失败而不被覆盖。
 */
export type SaveTargetDecision = "create" | "replace";

/**
 * 使用 Rust 发放的目录授权完成另存为。内容继续走 Raw body；Unicode 文件名按 UTF-8
 * percent-encoding 放入 header，前端不能提交路径。
 */
export async function saveAsAt(options: {
  id: string | null;
  directoryId: string;
  fileName: string;
  targetDecision: SaveTargetDecision;
  encoding: EncodingChoice;
  lineEnding: LineEndingChoice;
  content: string;
}): Promise<DocumentDescriptor> {
  const body = new TextEncoder().encode(options.content);
  const headers: Record<string, string> = {
    "textora-directory-id": options.directoryId,
    "textora-file-name": encodeURIComponent(options.fileName),
    "textora-target-decision": options.targetDecision,
    "textora-encoding": options.encoding,
    "textora-line-ending": options.lineEnding,
  };
  if (options.id !== null) {
    headers["textora-document-id"] = options.id;
  }
  return invoke<DocumentDescriptor>("save_document_as_at", body, { headers });
}

/** 将会话当前编码映射为格式选择的默认值。 */
export function encodingToChoice(encoding: TextEncoding): EncodingChoice {
  if (typeof encoding === "string") {
    return encoding;
  }
  return encoding.utf8.bom ? "utf8-bom" : "utf8";
}

/** 将会话当前换行映射为格式选择的默认值（Mixed 归 LF，需用户在界面确认）。 */
export function lineEndingToChoice(lineEnding: LineEnding): LineEndingChoice {
  return lineEnding === "crlf" ? "crlf" : "lf";
}

/**
 * 取消当前内容变化冲突。后端清除待解决冲突状态，不执行文件 I/O。
 */
export async function cancelConflict(id: string): Promise<void> {
  return invoke<void>("cancel_conflict", { id });
}

/**
 * 从后端可信路径重新加载磁盘内容以解决冲突。返回更新后的描述符；内容随后经
 * `readDocumentContent` 以原始二进制取回。读取失败时后端保留冲突状态。
 */
export async function reloadFromConflict(
  id: string,
): Promise<DocumentDescriptor> {
  return invoke<DocumentDescriptor>("reload_from_conflict", { id });
}

/**
 * 用户明确确认后，以冲突时保留的完整编辑快照覆盖确认后的最新磁盘基线。
 * 后端重新观测目标取得基线并复用全部文件安全保护。确认后目标再次变化时覆盖被拒绝，
 * 冲突保持待解决。
 */
export async function forceOverwrite(
  id: string,
): Promise<DocumentDescriptor> {
  return invoke<DocumentDescriptor>("force_overwrite", { id });
}

/**
 * 检查当前文档的可信路径文件是否仍存在。只做 metadata 调用，不读取内容。
 * 未知或过期 id 返回 true（不触发缺失提示）。
 */
export async function checkTargetExists(id: string): Promise<boolean> {
  return invoke<boolean>("check_target_exists", { id });
}

export async function openContainingFolder(id: string): Promise<void> {
  return invoke<void>("open_containing_folder", { id });
}

/**
 * 关闭文档：清除后端活动文档关联与冲突状态。用于「保留」（解除路径关联）和
 * 「不保留」（关闭文档）两个分支。未知 id 为安全 no-op。
 */
export async function closeDocument(id: string): Promise<void> {
  return invoke<void>("close_document", { id });
}

/**
 * 在未保存关闭确认完成后请求正常退出。后端经 `AppHandle::exit` 触发程序化退出，
 * 该路径不被用户退出保护再次拦截。失败时应用保持运行。
 */
export async function requestAppExit(): Promise<void> {
  try {
    await invoke<void>("request_app_exit");
  } catch {
    // 退出失败时保持运行，让用户重试。
  }
}

const COMMAND_ERROR_CODES: readonly DocumentErrorCode[] = [
  "file-too-large",
  "unsupported-encoding",
  "changed-during-read",
  "read-failed",
  "read-only",
  "mixed-line-ending",
  "unencodable-content",
  "encoding-ambiguous",
  "save-conflict",
  "save-conflict-content-changed",
  "save-conflict-target-missing",
  "save-failed",
  "unknown-document",
  "invalid-file-name",
  "missing-grant",
  "grant-mismatch",
  "session-manifest-write-failed",
];

/** 判定值是否为后端稳定错误信封；打开与保存共用。 */
export function isDocumentCommandError(
  value: unknown,
): value is DocumentCommandError {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as {
    code?: unknown;
    message?: unknown;
    character?: unknown;
    byteOffset?: unknown;
  };
  return (
    typeof candidate.code === "string" &&
    (COMMAND_ERROR_CODES as readonly string[]).includes(candidate.code) &&
    typeof candidate.message === "string" &&
    (candidate.character === undefined ||
      typeof candidate.character === "string") &&
    (candidate.byteOffset === undefined ||
      typeof candidate.byteOffset === "number")
  );
}

export function encodingDisplayName(encoding: TextEncoding): string {
  return encodingChoiceDisplayName(encodingToChoice(encoding));
}

/** 把保存格式选择映射为面向用户的编码名称。 */
export function encodingChoiceDisplayName(choice: EncodingChoice): string {
  switch (choice) {
    case "utf8":
      return "UTF-8";
    case "utf8-bom":
      return "UTF-8 (BOM)";
    case "gbk":
      return "GBK";
    case "gb18030":
      return "GB18030";
  }
}

export function lineEndingDisplayName(lineEnding: LineEnding): string {
  switch (lineEnding) {
    case "lf":
      return "LF";
    case "crlf":
      return "CRLF";
    case "mixed":
      return "Mixed";
  }
}

/**
 * 把后端稳定错误代码映射为面向用户的简短说明，不暴露 Rust 内部文本。
 * 打开与保存共用同一映射。
 */
export function describeOpenError(code: DocumentErrorCode): string {
  switch (code) {
    case "file-too-large":
      return "This file is larger than 50 MB and cannot be opened yet.";
    case "unsupported-encoding":
      return "This file is not valid UTF-8, strict GBK/CP936, or GB18030 containing a four-byte character.";
    case "changed-during-read":
      return "The file changed while being read. Please try again.";
    case "read-failed":
      return "The file could not be read.";
    default:
      return "The file could not be opened.";
  }
}

/** 重新加载冲突磁盘版本时使用读取侧文案，同时保留过期请求的明确提示。 */
export function describeConflictReloadError(
  error: DocumentCommandError,
): string {
  switch (error.code) {
    case "file-too-large":
    case "unsupported-encoding":
    case "changed-during-read":
    case "read-failed":
      return describeOpenError(error.code);
    case "unknown-document":
      return "This conflict is no longer active. Cancel it or save again to refresh the document state.";
    default:
      return "The disk version could not be reloaded. Your edits are still preserved.";
  }
}

/** 保存错误使用独立文案，并保留后端提供的安全定位信息。 */
export function describeSaveError(error: DocumentCommandError): string {
  switch (error.code) {
    case "file-too-large":
      return "The edited content is larger than 50 MB and cannot be saved.";
    case "read-only":
      return "This document is read-only and cannot be saved.";
    case "mixed-line-ending":
      return "Line endings are mixed. Choose LF or CRLF before saving.";
    case "unencodable-content": {
      const codePoint = error.character?.codePointAt(0);
      if (codePoint !== undefined && error.byteOffset !== undefined) {
        const unicode = `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
        return `${unicode} at UTF-8 byte offset ${error.byteOffset} cannot be represented in the file's encoding.`;
      }
      return "Some characters cannot be represented in the file's encoding.";
    }
    case "encoding-ambiguous":
      return "The file would not reopen with the same encoding and content. Save as UTF-8 instead.";
    case "save-conflict":
      return "The file changed on disk since it was opened. Saving was refused.";
    case "save-conflict-content-changed":
      return "The file changed on disk since it was opened. Saving was refused to protect both versions.";
    case "save-conflict-target-missing":
      return "The file no longer exists on disk. Saving was refused to protect the current content.";
    case "unknown-document":
      return "This document is no longer associated with an open file.";
    case "invalid-file-name":
      return "Enter a valid file name without path separators.";
    case "missing-grant":
    case "grant-mismatch":
      return "The save location authorization expired. Choose the location again.";
    case "session-manifest-write-failed":
      return "The list of open files could not be saved for the next launch.";
    case "unsupported-encoding":
      return "The edited content could not be encoded for saving.";
    case "changed-during-read":
      return "The file changed while the save request was being prepared.";
    case "read-failed":
    case "save-failed":
      return "The file could not be saved.";
  }
}

/** Only a native save panel can grant an export destination. */
export async function exportMarkdownPdf(fileName: string): Promise<boolean> {
  return invoke<boolean>("export_markdown_pdf", { fileName });
}

export async function exportMarkdownDocx(fileName: string, data: Uint8Array): Promise<boolean> {
  return invoke<boolean>("export_markdown_docx", data, {
    headers: { "textora-export-filename": encodeURIComponent(fileName) },
  });
}

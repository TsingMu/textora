import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import "./App.css";
import { prepareMarkdownExport, markdownExportFileName, mountMarkdownPrintSnapshot } from "./markdownExport";
import { exportMarkdownPdf, exportMarkdownDocx } from "./platform";
import type { CloseRequestedEvent } from "@tauri-apps/api/window";
import {
  cancelOpen,
  cancelSave,
  commitExternalMetadata,
  commitOpenedDocument,
  commitSavedAs,
  commitSavedDocument,
  failOpen,
  failSave,
  isBusy,
  requestSave,
  requestExternalConflict,
  startLoading,
  updateDocumentContent,
  type DocumentSession,
} from "./documentSession";
import { Editor, type ColumnSequenceTarget, type EditorHandle, type FenceFormatMenuTarget, type SourceEditorSnapshot } from "./Editor";
import type { FenceFormatFailure } from "./fenceFormatting";
import { MarkdownWysiwygEditor } from "./MarkdownWysiwygEditor";
import { ContextMenu, type ContextMenuAnchor } from "./ContextMenu";
import {
  completedSaveFileName,
  effectiveDocumentLanguage,
  isLanguageMode,
  languageDisplayName,
  suggestedSaveFileName,
  type LanguageMode,
} from "./languageRecognition";
import {
  activeDocument,
  addOpenedDocumentTab,
  addUntitledTab,
  appendRestoredTab,
  clearTabSyntaxMode,
  closeTabCleanly,
  createInitialTabSession,
  finalizeRestoredTabs,
  setMarkdownPreviewOpen,
  setMarkdownWysiwygOpen,
  setMermaidPreviewOpen,
  setTabSyntaxMode,
  switchActiveTab,
  updateActiveDocument,
  updateDocumentByTabId,
  type DocumentTab,
  type TabSessionState,
} from "./tabSession";
import {
  cancelConflict,
  checkBackendHealth,
  checkTargetExists,
  closeDocument,
  describeConflictReloadError,
  describeOpenError,
  describeSaveError,
  encodingChoiceDisplayName,
  encodingToChoice,
  forceOverwrite,
  isDocumentCommandError,
  lineEndingDisplayName,
  lineEndingToChoice,
  openContainingFolder,
  pickSaveDirectory,
  prepareExternalConflict,
  prepareExternalReload,
  prepareSaveAs,
  previewSaveTarget,
  readDocumentContent,
  refreshExternalDocument,
  reloadFromConflict,
  requestAppExit,
  restoreNextSessionDocument,
  retryExternalReload,
  saveAsAt,
  saveDocument,
  selectAndOpenDocument,
  takeSystemOpenRequest,
  updateOpenFilesManifest,
  initializeColumnRulerMenu,
  initializeWordWrapMenu,
  syncEditorMenu,
  updateSyntaxMenu,
  EDITOR_MENU_COMMAND_EVENT,
  type EditorMenuCommand,
  type DocumentCommandError,
  EXTERNAL_DOCUMENT_CHANGED_EVENT,
  type ExternalDocumentChanged,
  SYNTAX_MODE_CHANGED_EVENT,
  type SyntaxModeChanged,
  WORD_WRAP_CHANGED_EVENT,
  COLUMN_RULER_CHANGED_EVENT,
  type EncodingChoice,
  type KnownDocumentPath,
  type LineEndingChoice,
  type SaveDirectoryGrant,
  type SaveTargetDecision,
  SYSTEM_OPEN_REQUESTED_EVENT,
  type SystemOpenRejection,
} from "./platform";
import {
  persistWordWrapPreference,
  readStoredWordWrapPreference,
} from "./wordWrapPreference";
import {
  persistColumnRulerPreference,
  readStoredColumnRulerPreference,
} from "./columnRulerPreference";
import type { CursorPosition } from "./cursorPosition";
import {
  collectMarkdownBlockMap,
  collectMarkdownMermaidBlocks,
  renderMarkdownPreview,
  type MarkdownBlock,
  type MarkdownMermaidBlockPreview,
} from "./markdownPreview";
import {
  previewBlockIndexForSourceLine,
  previewBlockRelativeTops,
  scrollPreviewToBlock,
  topPreviewBlockIndex,
} from "./markdownPreviewSync";
import {
  renderMermaidPreview,
  type MermaidPreviewResult,
} from "./mermaidPreview";

const initialTabs = createInitialTabSession();
// Rust 已处理文件 BOM。IPC 正文开头的 U+FEFF 是内容，不能再次剥除。
const documentContentDecoder = new TextDecoder("utf-8", { ignoreBOM: true });
// 启动恢复收尾只允许移除这个初始占位标签，且仅在仍未被用户触碰时。
const initialPlaceholderTabId = initialTabs.tabs[0].tabId;

// `@tauri-apps/api/event` 的动态导入必须全应用共用同一个进行中的 Promise：mount 阶段
// 多个效应并发 `import()` 同一模块时，第二次并发导入在测试环境的模块 mock 下会绕过
// mock 拿到原生模块。收敛到单一导入点可保证两个菜单监听拿到同一（被 mock 的）模块。
let tauriEventModulePromise: Promise<typeof import("@tauri-apps/api/event")> | null =
  null;
let editorMenuRevision = 0;

type ContainingFolderTarget = {
  tabId: string;
  documentId: string;
  path: string;
};

type TabContextMenu = ContainingFolderTarget & {
  anchor: ContextMenuAnchor;
  trigger: HTMLButtonElement;
};

function containingFolderTab(state: TabSessionState, target: ContainingFolderTarget) {
  return state.tabs.find(({ tabId, document }) =>
    tabId === target.tabId && document.id === target.documentId && document.path === target.path,
  );
}

function canSaveDocument(document: DocumentSession): boolean {
  return (
    !isBusy(document) &&
    !document.readOnly &&
    (document.path === null || document.isDirty)
  );
}

/// 原生 View 模式命令实际更新前复核目标：仍是活动标签、同一文档，且有效语言未变。
function previewModeTarget(
  state: TabSessionState,
  tabId: string,
  documentId: string,
  language: "markdown" | "mermaid",
): DocumentTab | undefined {
  if (state.activeTabId !== tabId) return undefined;
  const tab = state.tabs.find((item) => item.tabId === tabId);
  if (tab === undefined || tab.document.id !== documentId || isBusy(tab.document)) {
    return undefined;
  }
  return effectiveDocumentLanguage(
    tab.document.path,
    tab.document.displayName,
    tab.syntaxMode,
  ) === language
    ? tab
    : undefined;
}

function importTauriEventApi(): Promise<typeof import("@tauri-apps/api/event")> {
  tauriEventModulePromise ??= import("@tauri-apps/api/event");
  return tauriEventModulePromise;
}

function useViewMenuPreference(
  event: string,
  initialize: (enabled: boolean) => Promise<void>,
  read: () => boolean,
  persist: (enabled: boolean) => void,
): boolean {
  const [enabled, setEnabled] = useState(read);
  const latestEnabled = useRef(enabled);
  latestEnabled.current = enabled;
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { listen } = await importTauriEventApi();
        if (cancelled) return;
        const stopListening = await listen<{ enabled: boolean }>(event, ({ payload }) => {
          if (cancelled || typeof payload?.enabled !== "boolean") return;
          setEnabled(payload.enabled);
          persist(payload.enabled);
        });
        if (cancelled) {
          stopListening();
          return;
        }
        unlisten = stopListening;
        await initialize(latestEnabled.current);
      } catch {
        // The editor keeps the loaded preference. Native initialization enables the item on success.
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [event, initialize, persist]);
  return enabled;
}

type ConflictOperationStatus = "idle" | "canceling" | "reloading" | "overwriting";
type FileMissingOperationStatus = "idle" | "keeping" | "discarding";
type FileMissingTarget = {
  tabId: string;
  documentId: string;
  path: string;
  displayName: string;
};
type ExternalReloadErrorTarget = {
  tabId: string;
  documentId: string;
  path: string;
  displayName: string;
  error: DocumentCommandError;
  status: "idle" | "retrying";
};
type SaveAsPanelStatus =
  | "preparing"
  | "idle"
  | "choosing-directory"
  | "previewing"
  | "saving";
type SaveAsPanelState = {
  open: boolean;
  status: SaveAsPanelStatus;
  fileName: string;
  directory: SaveDirectoryGrant | null;
  replacePending: boolean;
  errorMessage: string | null;
};
type CloseKind = "window" | "app-exit" | "tab";
type CloseIntentItem = {
  tabId: string;
  documentId: string;
  backendDocumentId: string | null;
  content: string;
};
type CloseIntent = {
  kind: CloseKind;
  active: CloseIntentItem;
  pending: CloseIntentItem[];
  completedDocumentIds: string[];
};
type MermaidPreviewState =
  | { source: string; status: "loading"; html: string }
  | ({ source: string } & MermaidPreviewResult);
type MarkdownMermaidPreviewState = {
  source: string;
  blocks: Record<number, MarkdownMermaidBlockPreview>;
};

function invalidSaveFileName(fileName: string): boolean {
  return (
    fileName.length === 0 ||
    fileName === "." ||
    fileName === ".." ||
    fileName.includes("/") ||
    fileName.includes("\\") ||
    fileName.includes("\0")
  );
}

function describeSystemOpenRejection(reason: SystemOpenRejection): string {
  switch (reason) {
    case "not-single-file":
      return "Open one file at a time.";
    case "not-local-file":
      return "Only local files can be opened.";
    case "not-a-file":
      return "Folders cannot be opened here.";
  }
}

function App() {
  const [tabSession, setTabSession] = useState<TabSessionState>(initialTabs);
  const [tabMenu, setTabMenu] = useState<TabContextMenu | null>(null);
  const [folderError, setFolderError] = useState<ContainingFolderTarget | null>(null);
  const folderRequest = useRef(0);
  const session = activeDocument(tabSession);
  const activeTab = tabSession.tabs.find(
    (tab) => tab.tabId === tabSession.activeTabId,
  );
  // 未保存活动标签的临时语法模式；已保存标签为 null（源码高亮仍按实际路径识别）。
  const activeSyntaxMode =
    activeTab !== undefined && activeTab.document.path === null
      ? activeTab.syntaxMode
      : null;
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [conflictOperation, setConflictOperation] = useState<{
    status: ConflictOperationStatus;
    errorMessage: string | null;
  }>({ status: "idle", errorMessage: null });
  const [saveAsPanel, setSaveAsPanel] = useState<SaveAsPanelState>({
    open: false,
    status: "idle",
    fileName: "",
    directory: null,
    replacePending: false,
    errorMessage: null,
  });
  const [fileMissingPending, setFileMissingPending] =
    useState<FileMissingTarget | null>(null);
  const [fileMissingOperation, setFileMissingOperation] = useState<{
    status: FileMissingOperationStatus;
    errorMessage: string | null;
  }>({ status: "idle", errorMessage: null });
  const [externalReloadErrors, setExternalReloadErrors] = useState<
    Record<string, ExternalReloadErrorTarget>
  >({});
  const [closeConfirmPending, setCloseConfirmPending] = useState(false);
  const [closeConfirmError, setCloseConfirmError] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const exportInFlightRef = useRef(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [formatNotice, setFormatNotice] = useState<string | null>(null);
  const [saveFormat, setSaveFormat] = useState<{
    encoding: EncodingChoice;
    lineEnding: LineEndingChoice;
  }>({
    encoding: encodingToChoice(session.encoding),
    lineEnding: lineEndingToChoice(session.lineEnding),
  });
  const [formatSettingsOpen, setFormatSettingsOpen] = useState(false);
  const [mixedLineEndingConfirmed, setMixedLineEndingConfirmed] = useState(true);
  const [mermaidPreviews, setMermaidPreviews] = useState<
    Record<string, MermaidPreviewState>
  >({});
  const [markdownMermaidPreviews, setMarkdownMermaidPreviews] = useState<
    Record<string, MarkdownMermaidPreviewState>
  >({});
  const [formatDraft, setFormatDraft] = useState<{
    encoding: EncodingChoice;
    lineEnding: LineEndingChoice;
  }>(saveFormat);
  const [sessionRestore, setSessionRestore] = useState<
    "pending" | "done" | "interrupted"
  >("pending");
  // 恢复结果提示与清单写入失败提示独立展示、独立关闭，避免互相覆盖。
  const [sessionRestoreNotice, setSessionRestoreNotice] = useState<
    string | null
  >(null);
  const [manifestNotice, setManifestNotice] = useState<string | null>(null);
  const [systemOpenNotice, setSystemOpenNotice] = useState<string | null>(null);
  const [systemOpenRequestRevision, setSystemOpenRequestRevision] = useState(0);
  const [systemOpenInFlight, setSystemOpenInFlight] = useState(false);
  // 主选择 head 的行列快照；只在 CodeMirror 源码视图存在时非空（Editor 卸载时清空）。
  const [cursorPosition, setCursorPosition] = useState<CursorPosition | null>(
    null,
  );
  const wordWrapEnabled = useViewMenuPreference(
    WORD_WRAP_CHANGED_EVENT, initializeWordWrapMenu,
    readStoredWordWrapPreference, persistWordWrapPreference,
  );
  const columnRulerVisible = useViewMenuPreference(
    COLUMN_RULER_CHANGED_EVENT, initializeColumnRulerMenu,
    readStoredColumnRulerPreference, persistColumnRulerPreference,
  );
  // 原生 View > Syntax 监听注册完成后置位；此前不同步菜单，菜单保持初始禁用。
  const [syntaxMenuArmed, setSyntaxMenuArmed] = useState(false);
  const [editorMenuArmed, setEditorMenuArmed] = useState(false);
  const editorMenuContextRef = useRef<{
    revision: number;
    tabId: string;
    documentId: string;
    saveAvailable: boolean;
    saveAsAvailable: boolean;
    folderPath: string | null;
    exportAvailable: boolean;
    viewLanguage: "markdown" | "mermaid" | null;
    columnSequenceTarget: ColumnSequenceTarget | null;
    fenceFormatTarget: FenceFormatMenuTarget | null;
  } | null>(null);
  const sessionRef = useRef(session);
  const tabSessionRef = useRef(tabSession);
  const fileMissingPendingRef = useRef<FileMissingTarget | null>(
    fileMissingPending,
  );
  const fileMissingResolvingRef = useRef(false);
  const busyRef = useRef(false);
  const systemOpenDrainRef = useRef(false);
  const systemOpenAttemptedRevisionRef = useRef(-1);
  const closeConfirmPendingRef = useRef(false);
  const closeIntentRef = useRef<CloseIntent | null>(null);
  const editorRef = useRef<EditorHandle>(null);
  const sourceEditorSnapshots = useRef(new Map<string, SourceEditorSnapshot>());
  const [columnSequenceTarget, setColumnSequenceTarget] = useState<ColumnSequenceTarget | null>(null);
  // 格式化异步等待期间保持 true：防止重复触发；派发前校验闭包读取其快照判断锁定状态。
  const formatInFlightRef = useRef(false);
  const [formatInFlight, setFormatInFlight] = useState(false);
  const [fenceFormatTarget, setFenceFormatTarget] = useState<FenceFormatMenuTarget | null>(null);
  const formatViewEpochRef = useRef(Symbol());
  const editorLockedRef = useRef(false);
  const wysiwygContextRef = useRef({
    tabId: tabSession.activeTabId, documentId: session.id,
    content: session.content, locked: false, visible: false, revision: 0,
  });
  const closeAuthorizationRef = useRef<{
    validDocumentIds: readonly string[];
  } | null>(null);
  const saveAsPanelRevisionRef = useRef(0);
  const firstSaveMenuTargetRef = useRef<{ tabId: string; documentId: string } | null>(null);
  // 首次保存面板发起时无路径标签的临时 Syntax；确认时的扩展名补全沿用该值。
  const firstSaveSyntaxModeRef = useRef<LanguageMode>("plain-text");
  const externalReloadsRef = useRef(new Set<string>());
  const focusRefreshesRef = useRef(new Set<string>());
  const previewContentRef = useRef<HTMLDivElement>(null);
  const previewPaneRef = useRef<HTMLElement>(null);
  const previewProgrammaticScrollRef = useRef(false);
  const editorProgrammaticScrollRef = useRef(false);
  const previewScrollRafRef = useRef<number | null>(null);
  const editorScrollRafRef = useRef<number | null>(null);
  const pendingPreviewScrollLineRef = useRef<number | null>(null);
  const markdownBlockMapRef = useRef<readonly MarkdownBlock[]>([]);
  const markdownPreviewVisibleRef = useRef(false);
  const saveFileNameInputRef = useRef<HTMLInputElement>(null);
  const sessionRestoreStartedRef = useRef(false);
  const manifestGenerationRef = useRef(0);
  // 恢复中断后重试沿用同一后端游标；清单声明的活动索引、已采用标签映射与单项失败
  // 摘要都跨运行保留——最终完成后的提示覆盖本次启动期间的全部失败。
  const restoreActiveManifestIndexRef = useRef<number | null>(null);
  const restoreTabIdByManifestIndexRef = useRef<Map<number, string>>(new Map());
  const restoreFailureSummariesRef = useRef<string[]>([]);
  sessionRef.current = session;
  tabSessionRef.current = tabSession;
  fileMissingPendingRef.current = fileMissingPending;

  function setSession(
    update:
      | DocumentSession
      | ((document: DocumentSession) => DocumentSession),
  ) {
    setTabSession((current) =>
      updateActiveDocument(
        current,
        typeof update === "function" ? update : () => update,
      ),
    );
  }

  function updateTabDocument(
    tabId: string,
    update: (document: DocumentSession) => DocumentSession,
  ) {
    setTabSession((current) => updateDocumentByTabId(current, tabId, update));
  }

  function showFileMissing(target: FileMissingTarget) {
    fileMissingPendingRef.current = target;
    setFileMissingOperation({ status: "idle", errorMessage: null });
    setFileMissingPending(target);
  }

  function showFileMissingForTab(
    tabId: string,
    documentId: string,
    expectedPath?: string,
    options: { allowBusy?: boolean; allowSaveError?: boolean } = {},
  ): boolean {
    if (fileMissingPendingRef.current !== null) {
      return false;
    }
    const tab = tabSessionRef.current.tabs.find(
      (item) => item.tabId === tabId && item.document.id === documentId,
    );
    if (
      tab === undefined ||
      tab.document.path === null ||
      (expectedPath !== undefined && tab.document.path !== expectedPath) ||
      (!options.allowBusy && isBusy(tab.document)) ||
      (!options.allowSaveError && tab.document.saveStatus === "error")
    ) {
      return false;
    }
    showFileMissing({
      tabId,
      documentId,
      path: tab.document.path,
      displayName: tab.document.displayName,
    });
    return true;
  }

  function clearExternalReloadError(documentId: string) {
    setExternalReloadErrors((current) => {
      if (!(documentId in current)) return current;
      const next = { ...current };
      delete next[documentId];
      return next;
    });
  }

  function showExternalReloadError(
    tabId: string,
    documentId: string,
    error: DocumentCommandError,
    expectedPath?: string,
  ): boolean {
    const tab = tabSessionRef.current.tabs.find(
      (item) => item.tabId === tabId && item.document.id === documentId,
    );
    if (
      tab === undefined ||
      tab.document.path === null ||
      (expectedPath !== undefined && tab.document.path !== expectedPath) ||
      tab.document.isDirty ||
      isBusy(tab.document)
    ) {
      clearExternalReloadError(documentId);
      return false;
    }
    const path = tab.document.path;
    setExternalReloadErrors((current) => ({
      ...current,
      [documentId]: {
        tabId,
        documentId,
        path,
        displayName: tab.document.displayName,
        error,
        status: "idle",
      },
    }));
    return true;
  }

  async function applyExternalReloadReady(
    tabId: string,
    documentId: string,
    ready: Awaited<ReturnType<typeof prepareExternalReload>>,
  ) {
    if (ready === null) {
      updateTabDocument(tabId, (document) =>
        document.id === documentId ? cancelOpen(document) : document,
      );
      return;
    }
    if (ready.kind === "metadata") {
      updateTabDocument(tabId, (document) =>
        document.id === documentId &&
        document.openStatus === "loading" &&
        !document.isDirty
          ? commitExternalMetadata(document, ready.descriptor)
          : document,
      );
      return;
    }
    const buffer = await readDocumentContent(documentId);
    const content = documentContentDecoder.decode(buffer);
    updateTabDocument(tabId, (document) =>
      document.id === documentId &&
      document.openStatus === "loading" &&
      !document.isDirty
        ? commitOpenedDocument(document, ready.descriptor, content)
        : document,
    );
  }

  function updateTabSession(
    update: (state: TabSessionState) => TabSessionState,
  ) {
    setTabSession((current) => {
      const next = update(current);
      tabSessionRef.current = next;
      return next;
    });
  }

  function knownDocumentPathsForTabs(
    state: TabSessionState,
  ): KnownDocumentPath[] {
    return state.tabs.flatMap((tab) =>
      tab.document.path === null
        ? []
        : [{ tabId: tab.tabId, path: tab.document.path }],
    );
  }

  function dirtyCloseItems(state: TabSessionState): CloseIntentItem[] {
    return state.tabs
      .filter((tab) => tab.document.isDirty)
      .map((tab) => ({
        tabId: tab.tabId,
        documentId: tab.document.id,
        backendDocumentId:
          tab.document.path === null ? null : tab.document.id,
        content: tab.document.content,
      }));
  }

  function handleExternalDocumentChange(payload: ExternalDocumentChanged) {
    const tab = tabSessionRef.current.tabs.find(
      (item) => item.document.id === payload.documentId,
    );
    if (
      tab === undefined ||
      tab.document.path === null ||
      isBusy(tab.document) ||
      externalReloadsRef.current.has(payload.documentId)
    ) {
      return;
    }

    const tabId = tab.tabId;
    if (payload.kind === "missing") {
      if (
        tab.document.saveStatus === "error" ||
        fileMissingPendingRef.current !== null
      ) {
        return;
      }
      const path = tab.document.path;
      externalReloadsRef.current.add(payload.documentId);
      void checkTargetExists(payload.documentId)
        .then((exists) => {
          if (exists) {
            return;
          }
          showFileMissingForTab(tabId, payload.documentId, path);
        })
        .catch(() => {
          // 保留当前内容；下次实时事件或聚焦复核可重试缺失确认。
        })
        .finally(() => {
          externalReloadsRef.current.delete(payload.documentId);
        });
      return;
    }
    if (payload.kind === "reloadFailed") {
      if (payload.error === undefined) {
        return;
      }
      showExternalReloadError(
        tabId,
        payload.documentId,
        payload.error,
        tab.document.path,
      );
      return;
    }
    if (payload.kind === "metadata") {
      const path = tab.document.path;
      externalReloadsRef.current.add(payload.documentId);
      clearExternalReloadError(payload.documentId);
      void prepareExternalReload(payload.documentId)
        .then((ready) => {
          if (ready?.kind !== "metadata") {
            return;
          }
          updateTabDocument(tabId, (document) =>
            document.id === payload.documentId &&
            document.path === path &&
            !isBusy(document)
              ? commitExternalMetadata(document, ready.descriptor)
              : document,
          );
        })
        .finally(() => {
          externalReloadsRef.current.delete(payload.documentId);
        });
      return;
    }
    if (tab.document.isDirty) {
      if (payload.kind !== "content") {
        return;
      }
      const snapshot = tab.document.content;
      externalReloadsRef.current.add(payload.documentId);
      let accepted = false;
      flushSync(() => {
        updateTabSession((current) =>
          updateDocumentByTabId(current, tabId, (document) => {
            if (
              document.id !== payload.documentId ||
              document.content !== snapshot ||
              !document.isDirty ||
              isBusy(document)
            ) {
              return document;
            }
            accepted = true;
            return requestExternalConflict(document);
          }),
        );
      });
      if (!accepted) {
        externalReloadsRef.current.delete(payload.documentId);
        return;
      }

      void prepareExternalConflict(payload.documentId, snapshot)
        .then((established) => {
          updateTabDocument(tabId, (document) => {
            if (
              document.id !== payload.documentId ||
              document.content !== snapshot ||
              document.saveStatus !== "saving"
            ) {
              return document;
            }
            return established
              ? failSave(
                  document,
                  { code: "save-conflict-content-changed", message: "file changed on disk" },
                  snapshot,
                )
              : cancelSave(document);
          });
        })
        .catch(() => {
          updateTabDocument(tabId, (document) =>
            document.id === payload.documentId &&
            document.content === snapshot &&
            document.saveStatus === "saving"
              ? cancelSave(document)
              : document,
          );
        })
        .finally(() => {
          externalReloadsRef.current.delete(payload.documentId);
        });
      return;
    }

    externalReloadsRef.current.add(payload.documentId);
    clearExternalReloadError(payload.documentId);
    let accepted = false;
    flushSync(() => {
      updateTabSession((current) =>
        updateDocumentByTabId(current, tabId, (document) => {
          if (
            document.id !== payload.documentId ||
            document.isDirty ||
            isBusy(document)
          ) {
            return document;
          }
          accepted = true;
          return startLoading(document);
        }),
      );
    });
    if (!accepted) {
      externalReloadsRef.current.delete(payload.documentId);
      return;
    }

    void prepareExternalReload(payload.documentId)
      .then((ready) =>
        applyExternalReloadReady(tabId, payload.documentId, ready),
      )
      .catch(() => {
        updateTabDocument(tabId, (document) =>
          document.id === payload.documentId &&
          document.openStatus === "loading"
            ? cancelOpen(document)
            : document,
        );
      })
      .finally(() => {
        externalReloadsRef.current.delete(payload.documentId);
      });
  }

  function refreshAllExternalDocuments(cancelled: () => boolean) {
    for (const tab of tabSessionRef.current.tabs) {
      const { document } = tab;
      if (
        document.path === null ||
        isBusy(document) ||
        focusRefreshesRef.current.has(document.id)
      ) {
        continue;
      }
      const request = {
        tabId: tab.tabId,
        documentId: document.id,
        path: document.path,
      };
      focusRefreshesRef.current.add(request.documentId);
      void refreshExternalDocument(request.documentId)
        .then((change) => {
          if (cancelled() || change === null) {
            return;
          }
          const latest = tabSessionRef.current.tabs.find(
            (item) => item.tabId === request.tabId,
          );
          if (
            latest?.document.id !== request.documentId ||
            latest.document.path !== request.path
          ) {
            return;
          }
          handleExternalDocumentChange(change);
        })
        .finally(() => {
          focusRefreshesRef.current.delete(request.documentId);
        });
    }
  }

  useEffect(() => {
    let active = true;

    checkBackendHealth().catch(() => {
      if (active) setBackendUnavailable(true);
    });

    return () => {
      active = false;
    };
  }, []);

  // 启动恢复：新进程只执行一次，逐项推进。Rust 每次至多打开一个清单文件（缓冲有界），
  // 前端取回正文后立即采用为标签，使后续外部变化事件能找到归属标签。只有明确收到
  // `done` 才进入完成态并允许最终清单投影；命令异常中断时保留原清单（未处理文件留在
  // 下次启动恢复列表），显示非模态错误并提供继续同一游标的安全重试。
  async function runSessionRestore() {
    setSessionRestore("pending");
    const failureSummaries = restoreFailureSummariesRef.current;
    let lastAdoptedTabId: string | null = null;
    let nextRestoredTabNumber = tabSessionRef.current.nextTabNumber;
    let completed = false;
    try {
      for (;;) {
        const step = await restoreNextSessionDocument();
        if (step.kind === "done") {
          completed = true;
          break;
        }
        if (step.kind === "started") {
          restoreActiveManifestIndexRef.current = step.activeIndex;
          continue;
        }
        if (step.kind === "already-open") {
          // 中断期间经普通 Open/Save As 打开：清单索引映射到现有标签，不重复建标签。
          const existingTab = tabSessionRef.current.tabs.find(
            (tab) => tab.document.id === step.documentId,
          );
          if (existingTab !== undefined) {
            restoreTabIdByManifestIndexRef.current.set(
              step.manifestIndex,
              existingTab.tabId,
            );
            lastAdoptedTabId = existingTab.tabId;
          }
          continue;
        }
        if (step.kind === "failed") {
          failureSummaries.push(
            `${step.displayName} (${describeOpenError(step.error.code)})`,
          );
          continue;
        }
        try {
          const buffer = await readDocumentContent(step.descriptor.id);
          const content = documentContentDecoder.decode(buffer);
          const tabId = `tab-${nextRestoredTabNumber}`;
          nextRestoredTabNumber += 1;
          updateTabSession((current) =>
            appendRestoredTab(current, step.descriptor, content),
          );
          restoreTabIdByManifestIndexRef.current.set(step.manifestIndex, tabId);
          lastAdoptedTabId = tabId;
        } catch {
          failureSummaries.push(
            `${step.descriptor.displayName} (the content could not be read)`,
          );
          try {
            await closeDocument(step.descriptor.id);
          } catch {
            // 清理失败不阻塞启动；残留候选不影响其他文档。
          }
        }
      }
    } catch {
      // 恢复命令异常：中断本次运行，已采用的标签保留，不写任何清单投影。
    }
    const activeManifestIndex = restoreActiveManifestIndexRef.current;
    const activeTabId =
      (activeManifestIndex !== null
        ? restoreTabIdByManifestIndexRef.current.get(activeManifestIndex)
        : undefined) ?? lastAdoptedTabId;
    updateTabSession((current) =>
      finalizeRestoredTabs(current, activeTabId, initialPlaceholderTabId),
    );
    if (completed) {
      setSessionRestore("done");
      if (failureSummaries.length > 0) {
        setSessionRestoreNotice(
          `${failureSummaries.length} file(s) from the last session could not be restored: ${failureSummaries.join("; ")}.`,
        );
      } else {
        setSessionRestoreNotice(null);
      }
    } else {
      setSessionRestore("interrupted");
      setSessionRestoreNotice(
        `The previous session could not be fully restored. Files that were not processed stay on the restore list for the next launch.${
          failureSummaries.length > 0
            ? ` Failed items: ${failureSummaries.join("; ")}.`
            : ""
        }`,
      );
    }
  }

  function handleSessionRestoreRetry() {
    if (sessionRestore !== "interrupted") {
      return;
    }
    void runSessionRestore();
  }

  useEffect(() => {
    if (sessionRestoreStartedRef.current) {
      return;
    }
    sessionRestoreStartedRef.current = true;
    void runSessionRestore();
  }, []);

  // 系统文件事件只携带“有新请求”信号；真实路径保留在 Rust 队列中。监听注册后主动
  // 推进一次，覆盖 Finder 冷启动时早于 WebView 监听到达的请求。
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { listen } = await importTauriEventApi();
        if (cancelled) return;
        unlisten = await listen(SYSTEM_OPEN_REQUESTED_EVENT, () => {
          setSystemOpenRequestRevision((revision) => revision + 1);
        });
        if (cancelled) {
          unlisten();
          return;
        }
        setSystemOpenRequestRevision((revision) => revision + 1);
      } catch {
        // 非 Tauri 环境没有原生系统文件请求。
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // 恢复不再推进（完成或中断）且已有采用标签时，对每个已恢复文件执行一次可信复核：
  // 恢复期间（尤其标签尚未存在时）到达的外部变化事件可能被丢弃，此复核与聚焦兜底共用
  // 同一处理路径补上。
  useEffect(() => {
    if (sessionRestore === "pending") {
      return;
    }
    refreshAllExternalDocuments(() => false);
  }, [sessionRestore]);

  // 原生 View > Syntax 选择监听：先注册监听并武装同步，再由活动标签同步效应启用菜单，
  // 避免初始化窗口内丢失用户点击或产生不可信勾选。事件只携带固定模式清单内的明确
  // `LanguageMode`，且仅在活动标签未保存、应用未处于交互锁定时采用；已保存标签由
  // reducer 拒绝，不允许覆盖实际路径识别。注册失败时菜单保持禁用，编辑不受影响。
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    (async () => {
      try {
        const eventModule = await importTauriEventApi();
        const { listen } = eventModule;
        if (cancelled) {
          return;
        }
        const stopListening = await listen<SyntaxModeChanged>(
          SYNTAX_MODE_CHANGED_EVENT,
          ({ payload }) => {
            const mode = payload?.mode;
            if (!isLanguageMode(mode) || busyRef.current) {
              return;
            }
            setTabSession((current) =>
              setTabSyntaxMode(current, current.activeTabId, mode),
            );
          },
        );
        if (cancelled) {
          stopListening();
          return;
        }
        unlisten = stopListening;
        setSyntaxMenuArmed(true);
      } catch {
        // 注册失败：菜单保持禁用，标签临时模式与高亮不受影响。
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // 恢复完成后，标签集合（顺序/身份/路径）或活动标签变化即提交新的清单投影。generation
  // 进程内单调递增，迟到的异步提交在 Rust 侧被拒绝；写入失败只显示非模态提示。
  const manifestProjectionKey =
    tabSession.tabs
      .map((tab) => `${tab.tabId}:${tab.document.id}:${tab.document.path ?? ""}`)
      .join("|") + `#${tabSession.activeTabId}`;
  useEffect(() => {
    if (sessionRestore !== "done") {
      return;
    }
    const state = tabSessionRef.current;
    const documentIds = state.tabs
      .filter((tab) => tab.document.path !== null)
      .map((tab) => tab.document.id);
    const activeTab = state.tabs.find((tab) => tab.tabId === state.activeTabId);
    const activeDocumentId =
      activeTab !== undefined && activeTab.document.path !== null
        ? activeTab.document.id
        : null;
    const generation = manifestGenerationRef.current + 1;
    manifestGenerationRef.current = generation;
    void updateOpenFilesManifest({ generation, documentIds, activeDocumentId })
      .then((status) => {
        // 只有最新请求明确写入成功时才清除旧失败提示；stale/rejected 均未写入
        // 当前投影，不能据此宣称持久化已经恢复。迟到旧请求不覆盖较新状态。
        if (
          manifestGenerationRef.current === generation &&
          status === "written"
        ) {
          setManifestNotice(null);
        }
      })
      .catch(() => {
        if (manifestGenerationRef.current === generation) {
          setManifestNotice(
            "The list of open files could not be saved for the next launch.",
          );
        }
      });
  }, [sessionRestore, manifestProjectionKey]);

  // 文档载入/另存/重载/覆盖导致会话格式变化时，把右下角格式设置重置为当前文档格式；
  // 用户在此期间的覆盖会保留到下一次文档格式变化。若弹层正打开，同时丢弃草稿并关闭弹层，
  // 避免旧文档的草稿在切换后被提交、覆盖新文档格式。
  useEffect(() => {
    const documentFormat = {
      encoding: encodingToChoice(session.encoding),
      lineEnding: lineEndingToChoice(session.lineEnding),
    };
    setSaveFormat(documentFormat);
    setFormatDraft(documentFormat);
    setFormatSettingsOpen(false);
    setMixedLineEndingConfirmed(session.lineEnding !== "mixed");
  }, [session.id, session.encoding, session.lineEnding]);

  // 窗口关闭拦截 + 聚焦缺失检查（合并到同一 effect 以共享一次 dynamic import）。
  useEffect(() => {
    let cancelled = false;
    let unlistenClose: (() => void) | undefined;
    let unlistenExit: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;
    let unlistenExternalChange: (() => void) | undefined;

    (async () => {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        if (cancelled) return;

        const stopListeningClose = await getCurrentWindow().onCloseRequested(
          (event: CloseRequestedEvent) => {
            const authorization = closeAuthorizationRef.current;
            if (authorization !== null) {
              closeAuthorizationRef.current = null;
              const active = activeDocument(tabSessionRef.current);
              if (authorization.validDocumentIds.includes(active.id)) {
                return;
              }
              event.preventDefault();
              return;
            }
            if (
              busyRef.current ||
              closeConfirmPendingRef.current ||
              closeIntentRef.current !== null
            ) {
              event.preventDefault();
              return;
            }
            const pending = dirtyCloseItems(tabSessionRef.current);
            if (pending.length === 0) {
              event.preventDefault();
              void hideCurrentWindow();
              return;
            }
            event.preventDefault();
            startCloseIntent("window", pending);
          },
        );
        if (cancelled) {
          stopListeningClose();
          return;
        }
        unlistenClose = stopListeningClose;

        const { listen } = await import("@tauri-apps/api/event");
        if (cancelled) return;
        const stopListeningExit = await listen(
          "textora-app-exit-requested",
          () => {
            const existing = closeIntentRef.current;
            if (existing !== null) {
              // 归并：已有窗口关闭或退出意图时统一升级为应用退出，不重复提示，
              // 也不能因取消其中一个事件而由另一个绕过保护。
              if (existing.kind !== "app-exit") {
                closeIntentRef.current = { ...existing, kind: "app-exit" };
              }
              return;
            }
            if (closeConfirmPendingRef.current || busyRef.current) {
              // 忙碌或已有提示时安全阻止（Rust 已 prevent_exit），不叠加第二个提示。
              return;
            }
            const pending = dirtyCloseItems(tabSessionRef.current);
            if (pending.length === 0) {
              // 未修改：完成正常退出。
              void requestAppExit();
              return;
            }
            startCloseIntent("app-exit", pending);
          },
        );
        if (cancelled) {
          stopListeningExit();
          return;
        }
        unlistenExit = stopListeningExit;

        const stopListeningExternalChange = await listen<ExternalDocumentChanged>(
          EXTERNAL_DOCUMENT_CHANGED_EVENT,
          ({ payload }) => handleExternalDocumentChange(payload),
        );
        if (cancelled) {
          stopListeningExternalChange();
          return;
        }
        unlistenExternalChange = stopListeningExternalChange;

        const stopListeningFocus = await getCurrentWindow().onFocusChanged(
          ({ payload: focused }) => {
            if (focused && !cancelled) {
              refreshAllExternalDocuments(() => cancelled);
            }
          },
        );
        if (cancelled) {
          stopListeningFocus();
          return;
        }
        unlistenFocus = stopListeningFocus;
      } catch {
        // 非 Tauri 环境不设置监听。
      }
    })();

    return () => {
      cancelled = true;
      unlistenClose?.();
      unlistenExit?.();
      unlistenFocus?.();
      unlistenExternalChange?.();
    };
  }, []);

  function clearCloseIntent() {
    closeIntentRef.current = null;
    closeAuthorizationRef.current = null;
  }

  function startCloseIntent(kind: CloseKind, items: CloseIntentItem[]) {
    const [active, ...pending] = items;
    if (active === undefined) return;
    closeIntentRef.current = {
      kind,
      active,
      pending,
      completedDocumentIds: [],
    };
    updateTabSession((current) => switchActiveTab(current, active.tabId));
    closeConfirmPendingRef.current = true;
    setCloseConfirmError(null);
    setCloseConfirmPending(true);
  }

  async function finishCloseIntent(
    intent: CloseIntent,
    completedDocumentIds: readonly string[],
  ) {
    const allCompleted = [
      ...intent.completedDocumentIds,
      ...completedDocumentIds,
    ];
    const [next, ...remaining] = intent.pending;
    if (next !== undefined) {
      closeIntentRef.current = {
        ...intent,
        active: next,
        pending: remaining,
        completedDocumentIds: allCompleted,
      };
      updateTabSession((current) => switchActiveTab(current, next.tabId));
      closeConfirmPendingRef.current = true;
      setCloseConfirmError(null);
      setCloseConfirmPending(true);
      return;
    }

    const active = activeDocument(tabSessionRef.current);
    await executeAuthorizedClose(intent.kind, [...allCompleted, active.id], intent.active.tabId);
  }

  async function finishSavedCloseIntent(intent: CloseIntent, documentId: string) {
    if (closeIntentRef.current !== intent) return;
    const state = tabSessionRef.current;
    const tab = state.tabs.find(
      (item) => item.tabId === intent.active.tabId && item.document.id === documentId,
    );
    if (tab === undefined || tab.document.saveStatus !== "idle") return;
    const dirtyItems = dirtyCloseItems(state);
    const currentDraft = dirtyItems.find((item) => item.tabId === tab.tabId);
    const pending = intent.kind === "tab"
      ? []
      : dirtyItems.filter((item) => item.tabId !== tab.tabId);
    if (currentDraft !== undefined) {
      closeIntentRef.current = {
        ...intent,
        active: currentDraft,
        pending,
      };
      updateTabSession((current) => switchActiveTab(current, tab.tabId));
      closeConfirmPendingRef.current = true;
      setCloseConfirmPending(true);
      return;
    }
    await finishCloseIntent({ ...intent, pending }, [intent.active.documentId, documentId]);
  }

  async function executeAuthorizedClose(
    kind: CloseKind,
    validDocumentIds: readonly string[],
    tabId?: string,
  ) {
    closeIntentRef.current = null;
    if (kind === "tab") {
      for (const id of new Set(validDocumentIds)) {
        if (!id.startsWith("untitled-")) {
          await closeDocument(id);
        }
      }
      if (tabId !== undefined) {
        setTabSession((current) => closeTabCleanly(current, tabId));
      }
      return;
    }
    if (kind === "app-exit") {
      // 应用退出不经窗口关闭授权，直接请求程序化退出；失败时 requestAppExit 自身保留运行。
      await requestAppExit();
      return;
    }
    closeAuthorizationRef.current = null;
    await hideCurrentWindow();
  }

  async function hideCurrentWindow() {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().hide();
    } catch {
      // 非 Tauri 环境或窗口隐藏失败时保持应用状态不变；未保存保护仍由前置状态机负责。
    }
  }

  async function handleCloseSave() {
    const intent = closeIntentRef.current;
    const activeIntent = intent?.active;
    if (
      intent === null ||
      activeIntent === undefined ||
      activeIntent.documentId !== sessionRef.current.id ||
      activeIntent.tabId !== tabSessionRef.current.activeTabId
    ) {
      clearCloseIntent();
      setCloseConfirmPending(false);
      closeConfirmPendingRef.current = false;
      return;
    }
    setCloseConfirmPending(false);
    closeConfirmPendingRef.current = false;
    const current = sessionRef.current;

    if (current.path !== null && !current.readOnly) {
      const updateTarget = (update: (document: DocumentSession) => DocumentSession) => {
        updateTabDocument(activeIntent.tabId, (document) =>
          document.id === activeIntent.documentId &&
          document.path === current.path
            ? update(document)
            : document,
        );
      };
      setSession((s) => ({ ...s, saveStatus: "saving", saveError: null }));
      try {
        const descriptor = await saveDocument(activeIntent.documentId, activeIntent.content);
        flushSync(() => {
          updateTarget((document) =>
            document.saveStatus === "saving"
              ? commitSavedDocument(document, descriptor, activeIntent.content)
              : document,
          );
        });
        await finishSavedCloseIntent(intent, activeIntent.documentId);
      } catch (err) {
        clearCloseIntent();
        const error: DocumentCommandError = isDocumentCommandError(err)
          ? err
          : { code: "save-failed", message: "save request failed" };
        if (error.code === "save-conflict-content-changed") {
          setConflictOperation({ status: "idle", errorMessage: null });
          updateTarget((document) => failSave(document, error, activeIntent.content));
          return;
        }
        if (error.code === "save-conflict-target-missing") {
          showFileMissingForTab(
            activeIntent.tabId,
            activeIntent.documentId,
            current.path,
            { allowBusy: true },
          );
          return;
        }
        updateTarget((document) => failSave(document, error));
      }
    } else {
      void openSaveAsPanel();
    }
  }

  async function handleCloseDiscard() {
    const intent = closeIntentRef.current;
    const activeIntent = intent?.active;
    if (
      intent === null ||
      activeIntent === undefined ||
      activeIntent.documentId !== sessionRef.current.id ||
      activeIntent.tabId !== tabSessionRef.current.activeTabId
    ) {
      clearCloseIntent();
      setCloseConfirmPending(false);
      closeConfirmPendingRef.current = false;
      return;
    }
    setCloseConfirmPending(false);
    closeConfirmPendingRef.current = false;
    if (activeIntent.backendDocumentId !== null) {
      try {
        await closeDocument(activeIntent.backendDocumentId);
      } catch {
        setCloseConfirmError(
          "The document could not be closed safely. Please try again.",
        );
        closeConfirmPendingRef.current = true;
        setCloseConfirmPending(true);
        return;
      }
    }
    if (intent.kind === "tab") {
      updateTabSession((current) => closeTabCleanly(current, activeIntent.tabId));
      clearCloseIntent();
      return;
    }
    updateTabSession((current) => closeTabCleanly(current, activeIntent.tabId));
    await finishCloseIntent(intent, [activeIntent.documentId]);
  }

  function handleCloseCancel() {
    clearCloseIntent();
    setCloseConfirmError(null);
    setCloseConfirmPending(false);
    closeConfirmPendingRef.current = false;
  }

  async function handleFileMissingKeep() {
    if (!fileMissingPending || fileMissingResolvingRef.current) {
      return;
    }
    const target = fileMissingPending;
    fileMissingResolvingRef.current = true;
    setFileMissingOperation({ status: "keeping", errorMessage: null });
    try {
      await closeDocument(target.documentId);
    } catch {
      fileMissingResolvingRef.current = false;
      setFileMissingOperation({
        status: "idle",
        errorMessage:
          "The file could not be detached from this session. Please try again.",
      });
      return;
    }
    updateTabDocument(target.tabId, (current) =>
      current.id === target.documentId && current.path === target.path
        ? {
            ...current,
            path: null,
            savedContent: null,
            isDirty: true,
            saveStatus: "idle",
            saveError: null,
            conflictSnapshot: null,
          }
        : current,
    );
    fileMissingResolvingRef.current = false;
    fileMissingPendingRef.current = null;
    setFileMissingPending(null);
    setFileMissingOperation({ status: "idle", errorMessage: null });
  }

  async function handleFileMissingDiscard() {
    if (!fileMissingPending || fileMissingResolvingRef.current) {
      return;
    }
    const target = fileMissingPending;
    fileMissingResolvingRef.current = true;
    setFileMissingOperation({ status: "discarding", errorMessage: null });
    try {
      await closeDocument(target.documentId);
    } catch {
      fileMissingResolvingRef.current = false;
      setFileMissingOperation({
        status: "idle",
        errorMessage:
          "The file could not be closed. Your content is still preserved.",
      });
      return;
    }
    updateTabSession((current) => {
      const tab = current.tabs.find((item) => item.tabId === target.tabId);
      if (
        tab === undefined ||
        tab.document.id !== target.documentId ||
        tab.document.path !== target.path
      ) {
        return current;
      }
      return closeTabCleanly(current, target.tabId);
    });
    fileMissingResolvingRef.current = false;
    fileMissingPendingRef.current = null;
    setFileMissingPending(null);
    setFileMissingOperation({ status: "idle", errorMessage: null });
  }

  useEffect(() => {
    if (!fileMissingPending || fileMissingOperation.status !== "idle") {
      return;
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        void handleFileMissingKeep();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [fileMissingPending, fileMissingOperation.status]);

  async function handleExternalReloadRetry() {
    const target = externalReloadErrors[session.id];
    if (target === undefined || target.status !== "idle") {
      return;
    }
    let accepted = false;
    setExternalReloadErrors((current) => ({
      ...current,
      [target.documentId]: { ...target, status: "retrying" },
    }));
    flushSync(() => {
      updateTabSession((current) =>
        updateDocumentByTabId(current, target.tabId, (document) => {
          if (
            document.id !== target.documentId ||
            document.path !== target.path ||
            document.isDirty ||
            isBusy(document)
          ) {
            return document;
          }
          accepted = true;
          return startLoading(document);
        }),
      );
    });
    if (!accepted) {
      clearExternalReloadError(target.documentId);
      return;
    }
    externalReloadsRef.current.add(target.documentId);
    try {
      const result = await retryExternalReload(target.documentId);
      if (result === null || result.kind === "unchanged") {
        updateTabDocument(target.tabId, (document) =>
          document.id === target.documentId ? cancelOpen(document) : document,
        );
        clearExternalReloadError(target.documentId);
        return;
      }
      if (result.kind === "missing") {
        updateTabDocument(target.tabId, (document) =>
          document.id === target.documentId ? cancelOpen(document) : document,
        );
        clearExternalReloadError(target.documentId);
        showFileMissingForTab(target.tabId, target.documentId, target.path);
        return;
      }
      if (result.kind === "failed") {
        updateTabDocument(target.tabId, (document) =>
          document.id === target.documentId ? cancelOpen(document) : document,
        );
        showExternalReloadError(
          target.tabId,
          target.documentId,
          result.error,
          target.path,
        );
        return;
      }
      await applyExternalReloadReady(
        target.tabId,
        target.documentId,
        result.reload,
      );
      clearExternalReloadError(target.documentId);
    } catch {
      updateTabDocument(target.tabId, (document) =>
        document.id === target.documentId ? cancelOpen(document) : document,
      );
      showExternalReloadError(
        target.tabId,
        target.documentId,
        { code: "read-failed", message: "external reload retry failed" },
        target.path,
      );
    } finally {
      externalReloadsRef.current.delete(target.documentId);
    }
  }

  async function runOpenPipeline(tabId: string) {
    const knownDocuments = knownDocumentPathsForTabs(tabSessionRef.current);

    try {
      const selection = await selectAndOpenDocument(knownDocuments);
      if (selection === null) {
        updateTabDocument(tabId, (current) => cancelOpen(current));
        return;
      }
      if (selection.kind === "existing") {
        setTabSession((current) =>
          switchActiveTab(
            updateDocumentByTabId(current, tabId, (document) =>
              cancelOpen(document),
            ),
            selection.tabId,
          ),
        );
        return;
      }
      const descriptor = selection.descriptor;
      const buffer = await readDocumentContent(descriptor.id);
      const content = documentContentDecoder.decode(buffer);
      setTabSession((current) =>
        addOpenedDocumentTab(
          updateDocumentByTabId(current, tabId, (document) =>
            cancelOpen(document),
          ),
          descriptor,
          content,
        ),
      );
    } catch (err) {
      const code = isDocumentCommandError(err) ? err.code : "read-failed";
      updateTabDocument(tabId, (current) => failOpen(current, code));
    }
  }

  async function drainSystemOpenRequests() {
    if (systemOpenDrainRef.current) return;
    systemOpenDrainRef.current = true;
    setSystemOpenInFlight(true);
    try {
      for (;;) {
        const result = await takeSystemOpenRequest();
        if (result === null) return;
        if (result.kind === "rejected") {
          setSystemOpenNotice(describeSystemOpenRejection(result.reason));
          continue;
        }
        if (result.kind === "failed") {
          setSystemOpenNotice(describeOpenError(result.error.code));
          continue;
        }
        if (result.kind === "existing") {
          const existing = tabSessionRef.current.tabs.find(
            (tab) => tab.document.id === result.documentId,
          );
          if (existing === undefined) {
            setSystemOpenNotice(
              "The requested file could not be matched to an open tab.",
            );
            continue;
          }
          updateTabSession((current) =>
            switchActiveTab(current, existing.tabId),
          );
          setSystemOpenNotice(null);
          continue;
        }
        try {
          const buffer = await readDocumentContent(result.descriptor.id);
          const content = documentContentDecoder.decode(buffer);
          updateTabSession((current) =>
            addOpenedDocumentTab(current, result.descriptor, content),
          );
          setSystemOpenNotice(null);
        } catch {
          try {
            await closeDocument(result.descriptor.id);
          } catch {
            // 候选清理失败不改变前端会话；后端仍不会把未取回内容提升为活动文档。
          }
          setSystemOpenNotice("The file content could not be read.");
        }
      }
    } catch {
      setSystemOpenNotice("The system file request could not be processed.");
    } finally {
      systemOpenDrainRef.current = false;
      setSystemOpenInFlight(false);
    }
  }

  async function runSavePipeline(tabId: string, id: string, content: string) {
    try {
      const descriptor = await saveDocument(id, content);
      setConflictOperation({ status: "idle", errorMessage: null });
      updateTabDocument(tabId, (current) => {
        if (current.id !== id || current.saveStatus !== "saving") return current;
        return commitSavedDocument(current, descriptor, content);
      });
    } catch (err) {
      const error: DocumentCommandError = isDocumentCommandError(err)
        ? err
        : { code: "save-failed", message: "save request failed" };
      if (error.code === "save-conflict-content-changed") {
        setConflictOperation({ status: "idle", errorMessage: null });
      }
      if (error.code === "save-conflict-target-missing") {
        // 文件已删除：进入保留/关闭流程，不走通用保存失败。
        showFileMissingForTab(tabId, id, undefined, { allowBusy: true });
        return;
      }
      updateTabDocument(tabId, (current) => {
        if (current.id !== id || current.saveStatus !== "saving") return current;
        return failSave(current, error, content);
      });
    }
  }

  async function openSaveAsPanel(menuTabId?: string) {
    const current = sessionRef.current;
    const documentId = current.path === null ? null : current.id;
    // 首次保存（无路径标签）的建议文件名：以打开面板时的完整显示名与临时语法模式为
    // 准，打开时一次算好；面板锁定标签切换，准备期间活动标签不会变化，prepare 失败后
    // 重新选择目录仍保留该建议后缀。
    const firstSaveTab =
      current.path === null
        ? tabSessionRef.current.tabs.find(
            (tab) => tab.tabId === tabSessionRef.current.activeTabId,
          )
        : undefined;
    const suggestedName =
      firstSaveTab !== undefined
        ? suggestedSaveFileName(current.displayName, firstSaveTab.syntaxMode)
        : null;
    firstSaveSyntaxModeRef.current = firstSaveTab?.syntaxMode ?? "plain-text";
    const revision = saveAsPanelRevisionRef.current + 1;
    saveAsPanelRevisionRef.current = revision;
    const showPanel = () => {
      setSaveAsPanel({
        open: true,
        status: "preparing",
        fileName: suggestedName ?? current.displayName,
        directory: null,
        replacePending: false,
        errorMessage: null,
      });
    };
    if (menuTabId === undefined) {
      firstSaveMenuTargetRef.current = null;
      showPanel();
    } else {
      firstSaveMenuTargetRef.current = { tabId: menuTabId, documentId: current.id };
      // 提交模态前可能已有标签切换排队。绑定原标签，再以提交后的活动标签复核。
      flushSync(showPanel);
      if (!validateFirstSaveMenuTarget()) return;
    }
    try {
      const draft = await prepareSaveAs(documentId);
      if (saveAsPanelRevisionRef.current !== revision) return;
      setSaveAsPanel({
        open: true,
        status: "idle",
        fileName: suggestedName ?? draft.fileName,
        directory: draft.directory,
        replacePending: false,
        errorMessage: null,
      });
    } catch (err) {
      if (saveAsPanelRevisionRef.current !== revision) return;
      const error: DocumentCommandError = isDocumentCommandError(err)
        ? err
        : { code: "save-failed", message: "prepare save-as failed" };
      setSaveAsPanel((panel) => ({
        ...panel,
        status: "idle",
        errorMessage: describeSaveError(error),
      }));
    }
  }

  function cancelSaveAsPanel() {
    if (saveAsPanel.status === "saving") return;
    saveAsPanelRevisionRef.current += 1;
    firstSaveMenuTargetRef.current = null;
    clearCloseIntent();
    setSaveAsPanel((panel) => ({ ...panel, open: false }));
  }

  function validateFirstSaveMenuTarget(): boolean {
    const target = firstSaveMenuTargetRef.current;
    if (
      target === null ||
      (tabSessionRef.current.activeTabId === target.tabId &&
        sessionRef.current.id === target.documentId)
    ) {
      return true;
    }
    cancelSaveAsPanel();
    return false;
  }

  async function handleChooseSaveDirectory() {
    if (saveAsPanel.status !== "idle" || !validateFirstSaveMenuTarget()) return;
    const current = sessionRef.current;
    const documentId = current.path === null ? null : current.id;
    const revision = saveAsPanelRevisionRef.current;
    setSaveAsPanel((panel) => ({
      ...panel,
      status: "choosing-directory",
      replacePending: false,
      errorMessage: null,
    }));
    try {
      const directory = await pickSaveDirectory(documentId);
      if (saveAsPanelRevisionRef.current !== revision) return;
      if (directory === null) {
        cancelSaveAsPanel();
        return;
      }
      setSaveAsPanel((panel) => ({
        ...panel,
        status: "idle",
        directory,
      }));
    } catch (err) {
      if (saveAsPanelRevisionRef.current !== revision) return;
      const error: DocumentCommandError = isDocumentCommandError(err)
        ? err
        : { code: "save-failed", message: "directory selection failed" };
      setSaveAsPanel((panel) => ({
        ...panel,
        status: "idle",
        errorMessage: describeSaveError(error),
      }));
    }
  }

  // fileName 必须是目标预览使用的最终名称，decision 必须与那次预览的结论一致：后端只按
  // 同一授权目录与文件名记录的预览落盘，预览之后出现或变化的目标不会被静默覆盖。
  async function performSaveAs(
    directory: SaveDirectoryGrant,
    fileName: string,
    decision: SaveTargetDecision,
  ) {
    if (!validateFirstSaveMenuTarget()) return;
    const current = sessionRef.current;
    const revision = saveAsPanelRevisionRef.current;
    const tabId = tabSessionRef.current.activeTabId;
    const documentId = current.path === null ? null : current.id;
    const closeIntent = closeIntentRef.current;
    const updateTarget = (update: (document: DocumentSession) => DocumentSession) => {
      updateTabDocument(tabId, (document) =>
        document.id === current.id ? update(document) : document,
      );
    };
    setSaveAsPanel((value) => ({
      ...value,
      status: "saving",
      errorMessage: null,
    }));
    updateTarget((value) => ({
      ...value,
      saveStatus: "saving",
      saveError: null,
    }));
    try {
      const descriptor = await saveAsAt({
        id: documentId,
        directoryId: directory.id,
        fileName,
        targetDecision: decision,
        encoding: saveFormat.encoding,
        lineEnding: saveFormat.lineEnding,
        content: current.content,
      });
      firstSaveMenuTargetRef.current = null;
      setSaveAsPanel((value) => ({ ...value, open: false, status: "idle" }));
      const commit = () => updateTarget((value) =>
        value.saveStatus === "saving"
          ? commitSavedAs(value, descriptor, current.content)
          : value,
      );
      if (closeIntent === null) {
        commit();
      } else {
        flushSync(commit);
      }
      // 首次保存成功：清除该标签的临时语法模式，此后语言、高亮与原生菜单按实际路径
      // 识别；取消、冲突等待或失败路径不会走到这里，临时选择保持不变。
      setTabSession((state) => clearTabSyntaxMode(state, tabId));
      if (closeIntent !== null) {
        await finishSavedCloseIntent(closeIntent, descriptor.id);
      }
    } catch (err) {
      clearCloseIntent();
      const error: DocumentCommandError = isDocumentCommandError(err)
        ? err
        : { code: "save-failed", message: "save request failed" };
      if (error.code === "save-conflict") {
        // 目标在预览之后出现或变化，后端没有写入任何字节。保留草稿并按同一最终名称
        // 重新预览：需覆盖时等待 Replace，不沿用旧的确认，也不自动重试。用户刚确认过
        // 替换时附上说明，避免原样重现的提示被误读为已经保存。
        updateTarget(cancelSave);
        setSaveAsPanel((value) => ({
          ...value,
          status: "previewing",
          replacePending: false,
          errorMessage: null,
        }));
        await previewThenSave(
          directory,
          fileName,
          revision,
          false,
          decision === "replace"
            ? "The file changed on disk after it was checked. Nothing was written."
            : null,
        );
        return;
      }
      if (error.code === "save-conflict-content-changed") {
        setSaveAsPanel((value) => ({ ...value, open: false, status: "idle" }));
        setConflictOperation({ status: "idle", errorMessage: null });
        updateTarget((value) => failSave(value, error, current.content));
        return;
      }
      if (error.code === "save-conflict-target-missing") {
        setSaveAsPanel((value) => ({ ...value, open: false, status: "idle" }));
        showFileMissingForTab(
          tabId,
          current.id,
          current.path ?? undefined,
          { allowBusy: true },
        );
        return;
      }
      updateTarget(cancelSave);
      setSaveAsPanel((value) => ({
        ...value,
        status: "idle",
        replacePending: false,
        directory:
          error.code === "missing-grant" || error.code === "grant-mismatch"
            ? null
            : value.directory,
        errorMessage: describeSaveError(error),
      }));
    }
  }

  async function handleSaveAsConfirm() {
    if (
      saveAsPanel.status !== "idle" ||
      saveAsPanel.directory === null ||
      invalidSaveFileName(saveAsPanel.fileName) ||
      (session.lineEnding === "mixed" && !mixedLineEndingConfirmed) ||
      !validateFirstSaveMenuTarget()
    ) {
      return;
    }
    if (saveAsPanel.replacePending) {
      // 输入或目录一旦变化都会清除覆盖确认，面板中的名称即上次预览的最终名称。
      await performSaveAs(saveAsPanel.directory, saveAsPanel.fileName, "replace");
      return;
    }

    const revision = saveAsPanelRevisionRef.current;
    // 文件名校验针对原始输入；首次保存为无扩展名的输入补全所选 Syntax 的扩展名，
    // 补全后的名称同时用于目标预览与写盘。
    const fileName =
      session.path === null
        ? completedSaveFileName(
            saveAsPanel.fileName,
            firstSaveSyntaxModeRef.current,
          )
        : saveAsPanel.fileName;
    setSaveAsPanel((panel) => ({
      ...panel,
      fileName,
      status: "previewing",
      errorMessage: null,
    }));
    await previewThenSave(saveAsPanel.directory, fileName, revision, true);
  }

  // 以最终名称预览目标并决定下一步：需覆盖确认时停在面板等待 Replace，否则以 create 写入。
  // 写入被拒后以 allowCreate=false 复用：目标若已再次消失，只提示用户重新确认，不自动重试；
  // promptNote 是此时重新提示覆盖所附的说明。
  async function previewThenSave(
    directory: SaveDirectoryGrant,
    fileName: string,
    revision: number,
    allowCreate: boolean,
    promptNote: string | null = null,
  ): Promise<void> {
    const current = sessionRef.current;
    try {
      const preview = await previewSaveTarget({
        id: current.path === null ? null : current.id,
        directoryId: directory.id,
        fileName,
        currentTabId: tabSessionRef.current.activeTabId,
        knownDocuments: knownDocumentPathsForTabs(tabSessionRef.current),
      });
      if (saveAsPanelRevisionRef.current !== revision) return;
      if (!validateFirstSaveMenuTarget()) return;
      if (preview.occupiedTabId != null) {
        setSaveAsPanel((panel) => ({
          ...panel,
          status: "idle",
          replacePending: false,
          errorMessage:
            "That save target is already open in another tab. Switch to that tab or choose a different name.",
        }));
        return;
      }
      if (preview.exists && !preview.isCurrentPath) {
        setSaveAsPanel((panel) => ({
          ...panel,
          status: "idle",
          replacePending: true,
          errorMessage: promptNote,
        }));
        return;
      }
      if (!allowCreate) {
        setSaveAsPanel((panel) => ({
          ...panel,
          status: "idle",
          replacePending: false,
          errorMessage:
            "The file changed on disk while saving. Nothing was written. Save again to retry.",
        }));
        return;
      }
      await performSaveAs(directory, fileName, "create");
    } catch (err) {
      if (saveAsPanelRevisionRef.current !== revision) return;
      const error: DocumentCommandError = isDocumentCommandError(err)
        ? err
        : { code: "save-failed", message: "target preview failed" };
      setSaveAsPanel((panel) => ({
        ...panel,
        status: "idle",
        directory:
          error.code === "missing-grant" || error.code === "grant-mismatch"
            ? null
            : panel.directory,
        errorMessage: describeSaveError(error),
      }));
    }
  }

  function tabsAreLocked(): boolean {
    return (
      systemOpenInFlight ||
      saveAsPanel.open ||
      conflictPending ||
      activeExternalReloadError?.status === "retrying" ||
      fileMissingPending !== null ||
      closeConfirmPending ||
      sessionRestore === "pending" ||
      session.openStatus === "loading" ||
      session.openStatus === "awaiting-discard-confirm"
    );
  }

  function handleNewTabClick() {
    if (tabsAreLocked()) return;
    setTabSession((current) => addUntitledTab(current));
  }

  function handleSwitchTab(tabId: string) {
    if (tabsAreLocked()) return;
    setTabSession((current) => switchActiveTab(current, tabId));
  }

  function openTabMenu(
    tabId: string,
    trigger: HTMLButtonElement,
    anchor: ContextMenuAnchor,
  ): boolean {
    const tab = tabSessionRef.current.tabs.find((item) => item.tabId === tabId);
    if (tabsAreLocked() || !tab || tab.document.path === null || isBusy(tab.document)) {
      return false;
    }
    setTabMenu({ tabId, documentId: tab.document.id, path: tab.document.path, trigger, anchor });
    return true;
  }

  function dismissTabMenu(menu: TabContextMenu, restoreFocus: boolean) {
    setTabMenu(null);
    if (restoreFocus && menu.trigger.isConnected) {
      menu.trigger.focus({ preventScroll: true });
    }
  }

  function handleOpenContainingFolder(menu: TabContextMenu) {
    dismissTabMenu(menu, true);
    if (tabsAreLocked()) return;
    void openFolderForTarget({ tabId: menu.tabId, documentId: menu.documentId, path: menu.path });
  }

  async function openFolderForTarget(target: ContainingFolderTarget) {
    const tab = containingFolderTab(tabSessionRef.current, target);
    if (!tab || isBusy(tab.document)) return;
    const request = ++folderRequest.current;
    setFolderError(null);
    try {
      await openContainingFolder(target.documentId);
    } catch {
      if (request === folderRequest.current && containingFolderTab(tabSessionRef.current, target)) {
        setFolderError(target);
      }
    }
  }

  async function handleCloseTab(tabId: string) {
    if (tabsAreLocked()) return;
    const tab = tabSessionRef.current.tabs.find((item) => item.tabId === tabId);
    if (tab === undefined) return;
    setTabSession((current) => switchActiveTab(current, tabId));
    if (!tab.document.isDirty) {
      try {
        if (tab.document.path !== null) {
          await closeDocument(tab.document.id);
        }
      } catch {
        setCloseConfirmError(
          "The document could not be closed safely. Please try again.",
        );
        closeIntentRef.current = {
          kind: "tab",
          active: {
            tabId,
            documentId: tab.document.id,
            backendDocumentId:
              tab.document.path === null ? null : tab.document.id,
            content: tab.document.content,
          },
          pending: [],
          completedDocumentIds: [],
        };
        closeConfirmPendingRef.current = true;
        setCloseConfirmPending(true);
        return;
      }
      setTabSession((current) => closeTabCleanly(current, tabId));
      return;
    }
    closeIntentRef.current = {
      kind: "tab",
      active: {
        tabId,
        documentId: tab.document.id,
        backendDocumentId:
          tab.document.path === null ? null : tab.document.id,
        content: tab.document.content,
      },
      pending: [],
      completedDocumentIds: [],
    };
    closeConfirmPendingRef.current = true;
    setCloseConfirmError(null);
    setCloseConfirmPending(true);
  }

  function handleSaveCommand(tabId: string, document: DocumentSession) {
    if (document.path === null) {
      void openSaveAsPanel(tabId);
      return;
    }
    // 按标签提交保存态，并采用同一次提交中的内容快照。
    let saving: DocumentSession | undefined;
    flushSync(() => {
      updateTabSession((state) => {
        if (state.activeTabId !== tabId) return state;
        return updateDocumentByTabId(state, tabId, (current) => {
          if (current.id !== document.id) return current;
          const next = requestSave(current);
          if (next !== current) saving = next;
          return next;
        });
      });
    });
    if (
      saving !== undefined &&
      tabSessionRef.current.tabs.some(
        (tab) => tab.tabId === tabId && tab.document === saving,
      )
    ) {
      void runSavePipeline(tabId, saving.id, saving.content);
    }
  }

  // 源码→预览同步滚动：仅在 Markdown Preview 分栏可见时，按块映射把预览容器对应块滚到顶部。
  // 通过 rAF 合并连续滚动事件；程序滚动预览时打标记，供后续预览→源码方向抑制反向循环。
  function handleEditorScroll(topLine: number | null) {
    // 预览→源码程序滚动触发的源码滚动：忽略并复位，避免循环。
    if (editorProgrammaticScrollRef.current) {
      editorProgrammaticScrollRef.current = false;
      return;
    }
    if (!markdownPreviewVisibleRef.current || topLine === null) {
      return;
    }
    pendingPreviewScrollLineRef.current = topLine;
    if (previewScrollRafRef.current !== null) {
      return;
    }
    previewScrollRafRef.current = requestAnimationFrame(() => {
      previewScrollRafRef.current = null;
      const pane = previewPaneRef.current;
      const content = previewContentRef.current;
      const line = pendingPreviewScrollLineRef.current;
      if (pane === null || content === null || line === null) {
        return;
      }
      const blockIndex = previewBlockIndexForSourceLine(
        markdownBlockMapRef.current,
        line,
      );
      if (blockIndex === null) {
        return;
      }
      scrollPreviewToBlock(pane, content, blockIndex, previewProgrammaticScrollRef);
    });
  }

  // 预览→源码同步滚动：仅在 Markdown Preview 可见时，把视口顶部预览块映射回源码行并程序滚动源码。
  // 通过 rAF 合并连续滚动事件；源码→预览程序滚动触发的预览滚动被 previewProgrammaticScrollRef 跳过。
  function handlePreviewScroll() {
    if (!markdownPreviewVisibleRef.current) {
      return;
    }
    if (previewProgrammaticScrollRef.current) {
      previewProgrammaticScrollRef.current = false;
      return;
    }
    if (editorScrollRafRef.current !== null) {
      return;
    }
    editorScrollRafRef.current = requestAnimationFrame(() => {
      editorScrollRafRef.current = null;
      const pane = previewPaneRef.current;
      const content = previewContentRef.current;
      if (pane === null || content === null) {
        return;
      }
      const blockIndex = topPreviewBlockIndex(
        previewBlockRelativeTops(pane, content),
      );
      const blockMap = markdownBlockMapRef.current;
      if (blockIndex === null || blockIndex >= blockMap.length) {
        return;
      }
      editorProgrammaticScrollRef.current = true;
      editorRef.current?.scrollToSourceLine(blockMap[blockIndex].startLine);
      requestAnimationFrame(() => {
        editorProgrammaticScrollRef.current = false;
      });
    });
  }

  function formatNoticeMessage(result: FenceFormatFailure): string {
    switch (result.kind) {
      case "no-context":
        return "Place the cursor inside a closed fenced code block.";
      case "unsupported-language":
        return result.language === ""
          ? "Formatting this fenced code block language is not supported."
          : `Formatting ${result.language} fenced code blocks is not supported.`;
      case "invalid-content":
        return `Invalid ${result.displayName}. The document was not changed.`;
      case "too-large":
        return "The code block is too large to format.";
      case "changed-during-format":
        return "The document changed while formatting. Nothing was changed.";
    }
  }

  async function handleFormatClick(target: FenceFormatMenuTarget) {
    if (formatInFlightRef.current || editorLockedRef.current || busyRef.current) return;
    const epoch = formatViewEpochRef.current;
    const isCurrentView = () => formatViewEpochRef.current === epoch;
    formatInFlightRef.current = true;
    try {
      const pending = editorRef.current?.formatFence(target, () =>
        isCurrentView() && !editorLockedRef.current && !busyRef.current,
      );
      if (pending === undefined) return;
      setFormatInFlight(true);
      const result = await pending;
      if (isCurrentView()) {
        setFormatNotice(result === null ? null : formatNoticeMessage(result));
      }
    } finally {
      formatInFlightRef.current = false;
      setFormatInFlight(false);
    }
  }

  async function handleMarkdownExport(
    format: "pdf" | "docx",
    target: { tabId: string; documentId: string },
  ) {
    if (busyRef.current || exportInFlightRef.current) return;
    const state = tabSessionRef.current;
    const tab = state.tabs.find((item) => item.tabId === target.tabId);
    const doc = tab?.document;
    // 发起前复核目标仍是活动标签的同一 Markdown 文档；内容与名称取自这一份快照。
    if (
      !tab ||
      state.activeTabId !== target.tabId ||
      !doc ||
      doc.id !== target.documentId ||
      effectiveDocumentLanguage(doc.path, doc.displayName, tab.syntaxMode) !== "markdown"
    ) return;
    exportInFlightRef.current = true;
    setExportBusy(true);
    setExportNotice(format === "pdf" ? "Preparing PDF…" : "Preparing Word document…");
    let cleanup: (() => void) | undefined;
    try {
      const html = await prepareMarkdownExport(doc.content);
      const fileName = markdownExportFileName(doc.displayName, format);
      let saved: boolean;
      if (format === "pdf") {
        cleanup = await mountMarkdownPrintSnapshot(html, fileName);
        saved = await exportMarkdownPdf(fileName);
      } else {
        const { buildMarkdownDocx } = await import("./markdownWordExport");
        const data = await buildMarkdownDocx(html, doc.displayName);
        saved = await exportMarkdownDocx(fileName, data);
      }
      setExportNotice(saved ? (format === "pdf" ? "PDF exported." : "Word document exported.") : null);
    } catch (error) {
      setExportNotice(error instanceof Error ? error.message : typeof error === "string" ? error : "Export failed. Your document was not changed.");
    } finally {
      cleanup?.();
      exportInFlightRef.current = false;
      setExportBusy(false);
    }
  }

  function handleMarkdownPreviewToggle(tabId: string, documentId: string) {
    updateTabSession((current) => {
      const tab = previewModeTarget(current, tabId, documentId, "markdown");
      if (tab === undefined) return current;
      return setMarkdownPreviewOpen(current, tab.tabId, !tab.markdownPreviewOpen);
    });
  }

  function handleMarkdownWysiwygToggle(tabId: string, documentId: string) {
    // 进入/退出 WYSIWYG 时光标上下文变化，清除可能残留的 Format 提示。
    setFormatNotice(null);
    updateTabSession((current) => {
      const tab = previewModeTarget(current, tabId, documentId, "markdown");
      if (tab === undefined) return current;
      return setMarkdownWysiwygOpen(current, tab.tabId, !tab.markdownWysiwygOpen);
    });
  }

  function handleMermaidPreviewToggle(tabId: string, documentId: string) {
    updateTabSession((current) => {
      const tab = previewModeTarget(current, tabId, documentId, "mermaid");
      if (tab === undefined) return current;
      return setMermaidPreviewOpen(current, tab.tabId, !tab.mermaidPreviewOpen);
    });
  }

  function openFormatSettings() {
    setFormatDraft(saveFormat);
    setFormatSettingsOpen(true);
  }

  function cancelFormatSettings() {
    // 取消丢弃草稿，不改动 saveFormat；下次打开会重新以 saveFormat 起草。
    setFormatSettingsOpen(false);
  }

  function confirmFormatSettings() {
    setSaveFormat(formatDraft);
    if (session.lineEnding === "mixed") {
      setMixedLineEndingConfirmed(true);
    }
    setFormatSettingsOpen(false);
  }

  function handleConfirmDiscard() {
    const tabId = tabSessionRef.current.activeTabId;
    updateTabDocument(tabId, (current) => startLoading(current));
    void runOpenPipeline(tabId);
  }

  function handleConfirmCancel() {
    setSession((current) => cancelOpen(current));
  }

  function handleDismissOpenError() {
    setSession((current) => cancelOpen(current));
  }

  function handleDismissSaveError() {
    setSession((current) => cancelSave(current));
  }

  const conflictPending =
    session.saveStatus === "error" &&
    session.saveError?.code === "save-conflict-content-changed";
  const activeExternalReloadError = (() => {
    const target = externalReloadErrors[session.id];
    if (
      target === undefined ||
      target.path !== session.path ||
      target.tabId !== tabSession.activeTabId
    ) {
      return undefined;
    }
    return target;
  })();

  async function handleConflictReload() {
    if (!conflictPending || conflictOperation.status !== "idle") {
      return;
    }
    const documentId = session.id;
    setConflictOperation({ status: "reloading", errorMessage: null });
    try {
      const descriptor = await reloadFromConflict(documentId);
      const buffer = await readDocumentContent(descriptor.id);
      const content = documentContentDecoder.decode(buffer);
      setSession((current) => {
        if (
          current.id !== documentId ||
          current.saveError?.code !== "save-conflict-content-changed"
        ) {
          return current;
        }
        return commitOpenedDocument(current, descriptor, content);
      });
      setConflictOperation({ status: "idle", errorMessage: null });
    } catch (err) {
      const error: DocumentCommandError = isDocumentCommandError(err)
        ? err
        : { code: "save-failed", message: "reload failed" };
      setConflictOperation({
        status: "idle",
        errorMessage: describeConflictReloadError(error),
      });
    }
  }

  async function handleConflictCancel() {
    if (!conflictPending || conflictOperation.status !== "idle") {
      return;
    }
    const documentId = session.id;
    setConflictOperation({ status: "canceling", errorMessage: null });
    try {
      await cancelConflict(documentId);
    } catch {
      setConflictOperation({
        status: "idle",
        errorMessage: "The conflict could not be cancelled. Please try again.",
      });
      return;
    }
    setSession((current) => {
      if (
        current.id !== documentId ||
        current.saveError?.code !== "save-conflict-content-changed"
      ) {
        return current;
      }
      return cancelSave(current);
    });
    setConflictOperation({ status: "idle", errorMessage: null });
  }

  async function handleConflictOverwrite() {
    const snapshot = session.conflictSnapshot;
    if (!conflictPending || conflictOperation.status !== "idle" || snapshot === null) {
      return;
    }
    const documentId = session.id;
    const tabId = tabSession.activeTabId;
    setConflictOperation({ status: "overwriting", errorMessage: null });
    try {
      const descriptor = await forceOverwrite(documentId);
      updateTabDocument(tabId, (current) => {
        if (
          current.id !== documentId ||
          current.saveError?.code !== "save-conflict-content-changed" ||
          current.conflictSnapshot !== snapshot
        ) {
          return current;
        }
        return commitSavedDocument(current, descriptor, snapshot);
      });
      setConflictOperation({ status: "idle", errorMessage: null });
    } catch (err) {
      const error: DocumentCommandError = isDocumentCommandError(err)
        ? err
        : { code: "save-failed", message: "force-overwrite failed" };
      setConflictOperation({
        status: "idle",
        errorMessage: describeSaveError(error),
      });
    }
  }

  useEffect(() => {
    if (!conflictPending || conflictOperation.status !== "idle") {
      return;
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        void handleConflictCancel();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [conflictPending, conflictOperation.status, session.id]);

  // 关闭确认期间 Escape 等价于取消关闭。
  useEffect(() => {
    if (!closeConfirmPending) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        handleCloseCancel();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [closeConfirmPending]);

  useEffect(() => {
    if (!saveAsPanel.open || saveAsPanel.status === "saving") return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelSaveAsPanel();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [saveAsPanel.open, saveAsPanel.status]);

  useEffect(() => {
    if (saveAsPanel.open && saveAsPanel.status === "idle") {
      saveFileNameInputRef.current?.focus();
      saveFileNameInputRef.current?.select();
    }
  }, [saveAsPanel.open, saveAsPanel.status]);

  const busy =
    exportBusy ||
    isBusy(session) ||
    systemOpenInFlight ||
    sessionRestore === "pending" ||
    saveAsPanel.open ||
    conflictPending ||
    activeExternalReloadError?.status === "retrying" ||
    fileMissingPending !== null ||
    closeConfirmPending;
  busyRef.current = busy;
  const canSave = !busy && canSaveDocument(session);
  const canSaveAs = !busy && session.path !== null;

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { listen } = await importTauriEventApi();
        if (cancelled) return;
        const stopListening = await listen<EditorMenuCommand>(
          EDITOR_MENU_COMMAND_EVENT,
          ({ payload }) => {
            const context = editorMenuContextRef.current;
            const state = tabSessionRef.current;
            const document = activeDocument(state);
            if (
              cancelled ||
              context === null ||
              payload?.revision !== context.revision ||
              state.activeTabId !== context.tabId ||
              document.id !== context.documentId ||
              busyRef.current ||
              isBusy(document) ||
              systemOpenDrainRef.current ||
              closeConfirmPendingRef.current ||
              fileMissingPendingRef.current !== null
            ) {
              return;
            }

            if (payload.command === "open") {
              // 在选择文件前提交打开中状态，使重复或迟到的菜单事件立即失效。
              flushSync(() => {
                updateTabDocument(context.tabId, (current) => startLoading(current));
              });
              void runOpenPipeline(context.tabId);
            } else if (
              payload.command === "save" &&
              context.saveAvailable &&
              canSaveDocument(document)
            ) {
              handleSaveCommand(context.tabId, document);
            } else if (
              payload.command === "save-as" &&
              context.saveAsAvailable &&
              document.path !== null &&
              !isBusy(document)
            ) {
              void openSaveAsPanel(context.tabId);
            } else if (
              payload.command === "open-containing-folder" &&
              context.folderPath !== null &&
              context.folderPath === document.path
            ) {
              setTabMenu(null);
              void openFolderForTarget({
                tabId: context.tabId,
                documentId: context.documentId,
                path: context.folderPath,
              });
            } else if (
              (payload.command === "export-pdf" || payload.command === "export-docx") &&
              context.exportAvailable &&
              effectiveDocumentLanguage(
                document.path,
                document.displayName,
                state.tabs.find((item) => item.tabId === context.tabId)?.syntaxMode ??
                  "plain-text",
              ) === "markdown"
            ) {
              void handleMarkdownExport(
                payload.command === "export-pdf" ? "pdf" : "docx",
                { tabId: context.tabId, documentId: context.documentId },
              );
            } else if (payload.command === "fill-column-sequence") {
              if (context.columnSequenceTarget !== null && !document.readOnly) {
                editorRef.current?.fillColumnBlockSequence(context.columnSequenceTarget);
              }
            } else if (payload.command === "format-code-block") {
              if (context.fenceFormatTarget !== null && !document.readOnly) {
                void handleFormatClick(context.fenceFormatTarget);
              }
            } else if (payload.command === "preview") {
              if (context.viewLanguage === "markdown") {
                handleMarkdownPreviewToggle(context.tabId, context.documentId);
              } else if (context.viewLanguage === "mermaid") {
                handleMermaidPreviewToggle(context.tabId, context.documentId);
              }
            } else if (
              payload.command === "wysiwyg" &&
              context.viewLanguage === "markdown"
            ) {
              handleMarkdownWysiwygToggle(context.tabId, context.documentId);
            }
          },
        );
        if (cancelled) {
          stopListening();
          return;
        }
        unlisten = stopListening;
        setEditorMenuArmed(true);
      } catch {
        // 监听未注册时，原生文件命令维持禁用。
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // 有效语言统一驱动高亮、状态栏、格式专属能力和 View 模式菜单：Untitled 采用用户选择的
  // Syntax，已保存标签始终按实际路径识别。
  const activeLanguage = effectiveDocumentLanguage(
    session.path,
    session.displayName,
    activeTab?.syntaxMode ?? "plain-text",
  );
  const markdownPreviewOpen = activeTab?.markdownPreviewOpen ?? false;
  const markdownWysiwygOpen = activeTab?.markdownWysiwygOpen ?? false;
  const menuTabId = tabSession.activeTabId;
  const menuDocumentId = session.id;
  const menuFolderPath = busy ? null : session.path;
  // 只读文档可导出；未保存编辑一并进入快照，源码、Preview 与 WYSIWYG 共用此入口。
  const menuExportAvailable = !busy && activeLanguage === "markdown";
  const mermaidPreviewOpen = activeTab?.mermaidPreviewOpen ?? false;
  const menuViewLanguage =
    activeLanguage === "markdown" || activeLanguage === "mermaid" ? activeLanguage : null;
  const menuPreviewAvailable = !busy && menuViewLanguage !== null;
  const menuWysiwygAvailable = !busy && menuViewLanguage === "markdown";
  const menuPreviewChecked = menuPreviewAvailable && (
    menuViewLanguage === "mermaid"
      ? mermaidPreviewOpen
      : markdownPreviewOpen && !markdownWysiwygOpen
  );
  const menuWysiwygChecked = menuWysiwygAvailable && markdownWysiwygOpen;
  const columnSequenceScope = JSON.stringify([menuTabId, menuDocumentId]);
  useEffect(() => {
    // The editor can store its final snapshot in passive unmount cleanup.
    const snapshots = sourceEditorSnapshots.current;
    if (snapshots.size === 0) return;
    const openTabs = new Set(tabSession.tabs.map(({ tabId }) => tabId));
    for (const tabId of snapshots.keys()) {
      if (!openTabs.has(tabId)) snapshots.delete(tabId);
    }
  }, [tabSession.tabs]);
  const menuColumnSequenceTarget =
    !busy && !session.readOnly && !menuWysiwygChecked &&
    columnSequenceTarget?.scope === columnSequenceScope
      ? columnSequenceTarget
      : null;
  const formatViewScope = activeLanguage === "markdown" && !markdownWysiwygOpen
    ? JSON.stringify([menuTabId, menuDocumentId, session.path, markdownPreviewOpen])
    : null;
  const fenceFormatScope = !busy && !session.readOnly ? formatViewScope : null;
  const menuFenceFormatTarget = !formatInFlight && fenceFormatScope !== null &&
    fenceFormatTarget?.scope === fenceFormatScope
    ? fenceFormatTarget
    : null;
  useLayoutEffect(() => {
    formatViewEpochRef.current = Symbol();
    setFormatNotice(null);
  }, [formatViewScope]);
  useLayoutEffect(() => {
    if (!editorMenuArmed) return;
    const revision = ++editorMenuRevision;
    editorMenuContextRef.current = busy
      ? null
      : {
          revision,
          tabId: menuTabId,
          documentId: menuDocumentId,
          saveAvailable: canSave,
          saveAsAvailable: canSaveAs,
          folderPath: menuFolderPath,
          exportAvailable: menuExportAvailable,
          viewLanguage: menuViewLanguage,
          columnSequenceTarget: menuColumnSequenceTarget,
          fenceFormatTarget: menuFenceFormatTarget,
        };
    void syncEditorMenu(revision, !busy, canSave, canSaveAs, menuFolderPath !== null,
      menuExportAvailable, menuColumnSequenceTarget !== null, menuFenceFormatTarget !== null, {
      previewAvailable: menuPreviewAvailable,
      wysiwygAvailable: menuWysiwygAvailable,
      previewChecked: menuPreviewChecked,
      wysiwygChecked: menuWysiwygChecked,
    }).catch(() => {});
    return () => {
      editorMenuContextRef.current = null;
    };
  }, [
    editorMenuArmed,
    busy,
    canSave,
    canSaveAs,
    menuTabId,
    menuDocumentId,
    menuFolderPath,
    menuExportAvailable,
    menuViewLanguage,
    menuPreviewAvailable,
    menuWysiwygAvailable,
    menuPreviewChecked,
    menuWysiwygChecked,
    menuColumnSequenceTarget,
    menuFenceFormatTarget,
  ]);

  // 恢复和现有模态结束后串行消费系统文件队列。revision 只表示“可能有新请求”；一次
  // drain 会读到队列为空，attempted 门禁避免 in-flight 状态自身触发空轮询循环。
  useEffect(() => {
    if (
      busy ||
      systemOpenRequestRevision === systemOpenAttemptedRevisionRef.current
    ) {
      return;
    }
    systemOpenAttemptedRevisionRef.current = systemOpenRequestRevision;
    void drainSystemOpenRequests();
  }, [busy, systemOpenRequestRevision]);

  // 活动标签语法状态同步原生 View > Syntax：监听武装前与启动恢复期间不同步，菜单保持
  // 初始禁用。活动标签未保存且未处于交互锁定时启用并唯一勾选其临时模式；已保存标签或
  // 锁定期间（保存面板、冲突等待等 busy）禁用全部模式项并清除勾选，解锁后随本效应恢复。
  // 同步失败不回滚标签状态，菜单保持最后可信状态，不阻止编辑。
  useEffect(() => {
    if (!syntaxMenuArmed || sessionRestore === "pending") {
      return;
    }
    const available = activeSyntaxMode !== null && !busy;
    void updateSyntaxMenu(
      available,
      available ? activeSyntaxMode : null,
    ).catch(() => {});
  }, [syntaxMenuArmed, sessionRestore, activeSyntaxMode, busy]);

  const editorLocked =
    exportBusy ||
    systemOpenInFlight ||
    sessionRestore === "pending" ||
    session.openStatus === "loading" ||
    session.saveStatus === "saving" ||
    conflictPending ||
    activeExternalReloadError?.status === "retrying" ||
    fileMissingPending !== null ||
    closeConfirmPending ||
    saveAsPanel.open;
  // 派发前校验闭包在异步格式化完成后读取最新锁定状态（保存、冲突、面板等）。
  editorLockedRef.current = editorLocked;
  const saveFileNameInvalid = invalidSaveFileName(saveAsPanel.fileName);
  const mixedSaveBlocked =
    session.lineEnding === "mixed" && !mixedLineEndingConfirmed;
  const markdownWysiwygVisible =
    activeLanguage === "markdown" && markdownWysiwygOpen;
  const markdownPreviewVisible =
    activeLanguage === "markdown" && markdownPreviewOpen && !markdownWysiwygOpen;
  const previousWysiwygContext = wysiwygContextRef.current;
  const wysiwygLocked = editorLocked || session.readOnly;
  if (previousWysiwygContext.tabId !== tabSession.activeTabId ||
      previousWysiwygContext.documentId !== session.id ||
      previousWysiwygContext.content !== session.content ||
      previousWysiwygContext.locked !== wysiwygLocked ||
      previousWysiwygContext.visible !== markdownWysiwygVisible) {
    wysiwygContextRef.current = {
      tabId: tabSession.activeTabId, documentId: session.id, content: session.content,
      locked: wysiwygLocked, visible: markdownWysiwygVisible,
      revision: previousWysiwygContext.revision + 1,
    };
  }
  const wysiwygRenderRevision = wysiwygContextRef.current.revision;
  const markdownMermaidPreview =
    activeTab !== undefined
      ? markdownMermaidPreviews[activeTab.tabId]
      : undefined;
  const markdownPreview = markdownPreviewVisible
    ? renderMarkdownPreview(session.content, {
        mermaidBlocks:
          markdownMermaidPreview?.source === session.content
            ? markdownMermaidPreview.blocks
            : undefined,
      })
    : null;
  // 源码块映射随活动标签源码派生；仅用于源码→预览同步滚动。
  const markdownBlockMap = useMemo(
    () => (markdownPreviewVisible ? collectMarkdownBlockMap(session.content) : []),
    [markdownPreviewVisible, session.content],
  );
  markdownBlockMapRef.current = markdownBlockMap;
  markdownPreviewVisibleRef.current = markdownPreviewVisible;

  // Preview 出现时挂载预览滚动监听，关闭/切走时卸载；同一 aside 元素在内容更新时保持。
  useEffect(() => {
    const pane = previewPaneRef.current;
    if (pane === null || !markdownPreviewVisible) {
      return;
    }
    pane.addEventListener("scroll", handlePreviewScroll, { passive: true });
    return () => pane.removeEventListener("scroll", handlePreviewScroll);
  }, [markdownPreviewVisible, markdownPreview]);
  const mermaidPreviewVisible =
    activeLanguage === "mermaid" && mermaidPreviewOpen;
  const mermaidPreview =
    activeTab !== undefined ? mermaidPreviews[activeTab.tabId] : undefined;

  useEffect(() => {
    if (!mermaidPreviewVisible || activeTab === undefined) {
      return;
    }

    const tabId = activeTab.tabId;
    const source = session.content;
    setMermaidPreviews((current) => {
      const previous = current[tabId];
      if (previous?.source === source && previous.status !== "loading") {
        return current;
      }
      return {
        ...current,
        [tabId]: {
          source,
          status: "loading",
          html: '<div class="mermaid-preview-loading" role="status">Rendering Mermaid preview…</div>',
        },
      };
    });

    const timeout = window.setTimeout(() => {
      void renderMermaidPreview(source).then((result) => {
        setMermaidPreviews((current) => {
          const existing = current[tabId];
          const tabStillExists = tabSessionRef.current.tabs.some(
            (tab) => tab.tabId === tabId && tab.document.content === source,
          );
          if (!tabStillExists || existing?.source !== source) {
            return current;
          }
          return {
            ...current,
            [tabId]: { source, ...result },
          };
        });
      });
    }, 300);

    return () => window.clearTimeout(timeout);
  }, [
    activeTab?.tabId,
    mermaidPreviewVisible,
    session.content,
    setMermaidPreviews,
  ]);

  useEffect(() => {
    if (!markdownPreviewVisible || activeTab === undefined) {
      return;
    }

    const tabId = activeTab.tabId;
    const source = session.content;
    const mermaidBlocks = collectMarkdownMermaidBlocks(source);
    if (mermaidBlocks.length === 0) {
      return;
    }

    setMarkdownMermaidPreviews((current) => {
      const previous = current[tabId];
      if (
        previous?.source === source &&
        Object.keys(previous.blocks).length === mermaidBlocks.length &&
        Object.values(previous.blocks).every((block) => block.status !== "loading")
      ) {
        return current;
      }

      const blocks: Record<number, MarkdownMermaidBlockPreview> = {};
      mermaidBlocks.forEach((_block, index) => {
        const previousBlock =
          previous?.source === source ? previous.blocks[index] : undefined;
        blocks[index] =
          previousBlock?.status === "ok" || previousBlock?.status === "error"
            ? previousBlock
            : {
                status: "loading",
                html: '<div class="mermaid-preview-loading" role="status">Rendering Mermaid preview…</div>',
              };
      });

      return {
        ...current,
        [tabId]: { source, blocks },
      };
    });

    const timeout = window.setTimeout(() => {
      void Promise.all(mermaidBlocks.map((block) => renderMermaidPreview(block))).then(
        (results) => {
          setMarkdownMermaidPreviews((current) => {
            const existing = current[tabId];
            const tabStillExists = tabSessionRef.current.tabs.some(
              (tab) => tab.tabId === tabId && tab.document.content === source,
            );
            if (!tabStillExists || existing?.source !== source) {
              return current;
            }

            const blocks: Record<number, MarkdownMermaidBlockPreview> = {};
            results.forEach((result, index) => {
              blocks[index] = {
                status: result.status,
                html: result.html,
              };
            });

            return {
              ...current,
              [tabId]: { source, blocks },
            };
          });
        },
      );
    }, 300);

    return () => window.clearTimeout(timeout);
  }, [
    activeTab?.tabId,
    markdownPreviewVisible,
    session.content,
    setMarkdownMermaidPreviews,
  ]);

  const tabMenuTarget = tabMenu && containingFolderTab(tabSession, tabMenu);
  const visibleTabMenu = tabMenu && tabMenuTarget && !tabsAreLocked() &&
    !isBusy(tabMenuTarget.document) ? tabMenu : null;
  const folderErrorTab = folderError && containingFolderTab(tabSession, folderError);
  useEffect(() => {
    if (tabMenu && !visibleTabMenu) setTabMenu(null);
    if (folderError && !folderErrorTab) setFolderError(null);
  }, [tabMenu, visibleTabMenu, folderError, folderErrorTab]);

  return (
    <main className="app-shell">
      <section className="workspace" aria-label="Document workspace">
        <div className="tab-strip">
          {tabSession.tabs.map((tab) => (
            <div
              key={tab.tabId}
              className={`document-tab ${
                tab.tabId === tabSession.activeTabId ? "is-active" : ""
              }`}
            >
              <button
                type="button"
                className="document-tab-select"
                aria-current={
                  tab.tabId === tabSession.activeTabId ? "page" : undefined
                }
                aria-haspopup={tab.document.path !== null ? "menu" : undefined}
                onClick={(event) => {
                  if (!event.ctrlKey) handleSwitchTab(tab.tabId);
                }}
                onContextMenu={(event) => {
                  const { clientX: x, clientY: y } = event;
                  if (openTabMenu(tab.tabId, event.currentTarget, { x, top: y, bottom: y })) {
                    event.preventDefault();
                  }
                }}
                onKeyDown={(event) => {
                  const keyboardMenu = event.key === "ContextMenu" ||
                    (event.shiftKey && event.key === "F10") ||
                    (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey &&
                      event.key.toLowerCase() === "m");
                  if (!keyboardMenu || event.repeat || event.nativeEvent.isComposing) return;
                  const { left: x, top, bottom } = event.currentTarget.getBoundingClientRect();
                  if (openTabMenu(tab.tabId, event.currentTarget, { x, top, bottom })) {
                    event.preventDefault();
                    event.stopPropagation();
                  }
                }}
                disabled={tabsAreLocked() && tab.tabId !== tabSession.activeTabId}
              >
                <span className="document-tab-title">{tab.document.displayName}</span>
                {tab.document.isDirty && (
                  <span className="dirty-dot" aria-label="Modified" />
                )}
              </button>
              <button
                type="button"
                className="document-tab-close"
                aria-label={`Close ${tab.document.displayName}`}
                onClick={() => {
                  void handleCloseTab(tab.tabId);
                }}
                disabled={tabsAreLocked() && tab.tabId !== tabSession.activeTabId}
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="new-tab-button"
            onClick={handleNewTabClick}
            disabled={tabsAreLocked()}
            aria-label="New tab"
          >
            +
          </button>
        </div>

        {visibleTabMenu && tabMenuTarget && (
          <ContextMenu
            className="file-tab-context-menu"
            label={`File actions for ${tabMenuTarget.document.displayName}`}
            anchor={visibleTabMenu.anchor}
            onDismiss={(restoreFocus) => dismissTabMenu(visibleTabMenu, restoreFocus)}
          >
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => handleOpenContainingFolder(visibleTabMenu)}
            >
              Open Containing Folder
            </button>
          </ContextMenu>
        )}

        <div
          className={`editor-panel ${
            markdownPreviewVisible ? "has-markdown-preview" : ""
          } ${markdownWysiwygVisible ? "has-markdown-wysiwyg" : ""
          } ${mermaidPreviewVisible ? "has-mermaid-preview" : ""
          }`}
        >
          {markdownWysiwygVisible ? (
            <MarkdownWysiwygEditor
              key={`${tabSession.activeTabId}:${session.id}`}
              content={session.content}
              disabled={editorLocked || session.readOnly}
              onChange={(content) => {
                const expectedTabId = tabSession.activeTabId;
                const expectedSource = session.content;
                const expectedId = session.id;
                const canSubmit = (current: TabSessionState) => {
                  const target = current.tabs.find((tab) => tab.tabId === current.activeTabId);
                  return wysiwygContextRef.current.revision === wysiwygRenderRevision &&
                    !editorLockedRef.current && !busyRef.current &&
                    !closeConfirmPendingRef.current && fileMissingPendingRef.current === null &&
                    current.activeTabId === expectedTabId && target?.markdownWysiwygOpen === true &&
                    !target.document.readOnly && !isBusy(target.document) &&
                    target.document.id === expectedId && target.document.content === expectedSource;
                };
                if (!canSubmit(tabSessionRef.current)) return false;
                setTabSession((current) => canSubmit(current)
                  ? updateActiveDocument(current, (document) => updateDocumentContent(document, content))
                  : current);
                return true;
              }}
            />
          ) : (
            <div className="editor-source-pane">
              <Editor
                ref={editorRef}
                sourceSession={{ tabId: menuTabId, snapshots: sourceEditorSnapshots.current }}
                content={session.content}
                disabled={editorLocked}
                language={activeLanguage}
                onChange={(content) => {
                  setSession((current) => updateDocumentContent(current, content));
                }}
                onScroll={handleEditorScroll}
                onCursorPosition={setCursorPosition}
                columnSequenceScope={columnSequenceScope}
                onColumnSequenceTarget={setColumnSequenceTarget}
                fenceFormatScope={fenceFormatScope}
                onFenceFormatTarget={setFenceFormatTarget}
                wordWrapEnabled={wordWrapEnabled}
                columnRulerVisible={columnRulerVisible}
              />
            </div>
          )}
          {markdownPreviewVisible && markdownPreview !== null && (
            <aside
              ref={previewPaneRef}
              className={`markdown-preview-pane ${
                markdownPreview.status === "error" ? "is-error" : ""
              }`}
              aria-label="Markdown preview"
            >
              <div
                ref={previewContentRef}
                className="markdown-preview-content"
                dangerouslySetInnerHTML={{ __html: markdownPreview.html }}
              />
            </aside>
          )}
          {mermaidPreviewVisible && mermaidPreview !== undefined && (
            <aside
              className={`mermaid-preview-pane ${
                mermaidPreview.status === "error" ? "is-error" : ""
              }`}
              aria-label="Mermaid preview"
            >
              <div
                className="mermaid-preview-content"
                dangerouslySetInnerHTML={{ __html: mermaidPreview.html }}
              />
            </aside>
          )}
          {backendUnavailable && (
            <div className="notice notice-error" role="alert">
              <span>Document core unavailable</span>
              <button
                type="button"
                className="notice-dismiss"
                onClick={() => setBackendUnavailable(false)}
              >
                Dismiss
              </button>
            </div>
          )}
          {exportNotice !== null && (
            <div className="notice notice-export" role="status"><span>{exportNotice}</span>
              {!exportBusy && <button type="button" className="notice-dismiss" aria-label="Dismiss export notice" onClick={() => setExportNotice(null)}>Dismiss</button>}
            </div>
          )}
          {formatNotice !== null && (
            <div className="notice notice-format-fence" role="status">
              <span>{formatNotice}</span>
              <button
                type="button"
                className="notice-dismiss"
                onClick={() => setFormatNotice(null)}
              >
                Dismiss
              </button>
            </div>
          )}
          {sessionRestore === "pending" && (
            <div className="notice notice-loading" role="status">
              Restoring previous session…
            </div>
          )}
          {sessionRestoreNotice !== null && (
            <div className="notice notice-error notice-session" role="status">
              <span>{sessionRestoreNotice}</span>
              {sessionRestore === "interrupted" && (
                <button
                  type="button"
                  className="notice-action"
                  onClick={handleSessionRestoreRetry}
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                className="notice-dismiss"
                onClick={() => setSessionRestoreNotice(null)}
              >
                Dismiss
              </button>
            </div>
          )}
          {manifestNotice !== null && (
            <div className="notice notice-error notice-session" role="status">
              <span>{manifestNotice}</span>
              <button
                type="button"
                className="notice-dismiss"
                onClick={() => setManifestNotice(null)}
              >
                Dismiss
              </button>
            </div>
          )}
          {systemOpenNotice !== null && (
            <div className="notice notice-error notice-session" role="alert">
              <span>{systemOpenNotice}</span>
              <button
                type="button"
                className="notice-dismiss"
                onClick={() => setSystemOpenNotice(null)}
              >
                Dismiss
              </button>
            </div>
          )}
          {folderErrorTab && (
            <div className="notice notice-error" role="alert">
              <span>Could not open the containing folder for {folderErrorTab.document.displayName} in Finder.</span>
              <button type="button" className="notice-dismiss" onClick={() => setFolderError(null)}>
                Dismiss
              </button>
            </div>
          )}
          {systemOpenInFlight && (
            <div className="notice notice-loading" role="status">
              Opening file…
            </div>
          )}
          {session.openStatus === "loading" && (
            <div className="notice notice-loading" role="status">Opening…</div>
          )}          {session.saveStatus === "saving" && (
            <div className="notice notice-loading" role="status">Saving…</div>
          )}
          {session.openStatus === "error" && session.openErrorCode !== null && (
            <div className="notice notice-error" role="alert">
              <span>{describeOpenError(session.openErrorCode)}</span>
              <button type="button" className="notice-dismiss" onClick={handleDismissOpenError}>
                Dismiss
              </button>
            </div>
          )}
          {session.saveStatus === "error" &&
            session.saveError !== null &&
            !conflictPending && (
              <div className="notice notice-error" role="alert">
                <span>{describeSaveError(session.saveError)}</span>
                <button
                  type="button"
                  className="notice-dismiss"
                  onClick={handleDismissSaveError}
                >
                  Dismiss
                </button>
              </div>
            )}
          {activeExternalReloadError !== undefined &&
            !session.isDirty &&
            session.openStatus !== "loading" && (
              <div className="notice notice-error notice-external-reload" role="alert">
                <span>
                  The disk version could not be reloaded.{" "}
                  {describeOpenError(activeExternalReloadError.error.code)}
                </span>
                <button
                  type="button"
                  className="notice-action"
                  onClick={handleExternalReloadRetry}
                  disabled={activeExternalReloadError.status !== "idle"}
                >
                  {activeExternalReloadError.status === "retrying"
                    ? "Retrying…"
                    : "Retry"}
                </button>
              </div>
            )}
          {conflictPending && (
            <div className="notice notice-conflict" role="alert">
              <span>
                The file changed on disk. Reload the disk version, overwrite it
                with your edits, or cancel.
              </span>
              {conflictOperation.errorMessage !== null && (
                <span className="notice-conflict-error">
                  {conflictOperation.errorMessage}
                </span>
              )}
              <div className="notice-actions">
                <button
                  type="button"
                  className="notice-action"
                  onClick={handleConflictCancel}
                  disabled={conflictOperation.status !== "idle"}
                >
                  {conflictOperation.status === "canceling"
                    ? "Cancelling…"
                    : "Cancel"}
                </button>
                <button
                  type="button"
                  className="notice-action notice-action-primary"
                  onClick={handleConflictReload}
                  disabled={conflictOperation.status !== "idle"}
                >
                  {conflictOperation.status === "reloading"
                    ? "Reloading…"
                    : "Reload"}
                </button>
                <button
                  type="button"
                  className="notice-action notice-action-danger"
                  onClick={handleConflictOverwrite}
                  disabled={conflictOperation.status !== "idle"}
                >
                  {conflictOperation.status === "overwriting"
                    ? "Overwriting…"
                    : "Overwrite"}
                </button>
              </div>
            </div>
          )}
        </div>

        <footer className="statusbar">
          <div>{session.isDirty ? "Modified" : "Saved"}</div>
          <div className="statusbar-details">
            <span className="statusbar-language">{languageDisplayName(activeLanguage)}</span>
            {cursorPosition !== null && (
              <>
                <span className="format-settings-sep" aria-hidden="true">·</span>
                <span className="statusbar-position" aria-label="Cursor position">
                  Ln {cursorPosition.line}, Col {cursorPosition.column}
                </span>
              </>
            )}
            <span className="format-settings-sep" aria-hidden="true">·</span>
            <button
              type="button"
              className="format-settings-summary"
              onClick={openFormatSettings}
              aria-label={`Encoding ${encodingChoiceDisplayName(
                saveFormat.encoding,
              )}, line ending ${
                session.lineEnding === "mixed"
                  ? "Mixed"
                  : lineEndingDisplayName(saveFormat.lineEnding)
              }. Open format settings.`}
            >
              <span>{encodingChoiceDisplayName(saveFormat.encoding)}</span>
              <span className="format-settings-sep" aria-hidden="true">·</span>
              <span>
                {session.lineEnding === "mixed"
                  ? "Mixed"
                  : lineEndingDisplayName(saveFormat.lineEnding)}
              </span>
              {session.lineEnding === "mixed" && (
                <span className="format-settings-warning" aria-hidden="true">!</span>
              )}
            </button>
            {session.readOnly && <span className="readonly-badge">Read-only</span>}
          </div>
        </footer>
        {formatSettingsOpen && (
          <div
            className="format-settings-popover"
            role="dialog"
            aria-modal="false"
            aria-label="Format settings"
          >
            <label className="save-as-field">
              <span>Encoding</span>
              <select
                value={formatDraft.encoding}
                onChange={(event) =>
                  setFormatDraft((current) => ({
                    ...current,
                    encoding: event.target.value as EncodingChoice,
                  }))
                }
              >
                <option value="utf8">UTF-8</option>
                <option value="utf8-bom">UTF-8 (BOM)</option>
                <option value="gbk">GBK / CP936</option>
                {session.encoding === "gb18030" && (
                  <option value="gb18030">GB18030</option>
                )}
              </select>
            </label>
            <label className="save-as-field">
              <span>Line ending</span>
              <select
                value={formatDraft.lineEnding}
                onChange={(event) =>
                  setFormatDraft((current) => ({
                    ...current,
                    lineEnding: event.target.value as LineEndingChoice,
                  }))
                }
              >
                <option value="lf">LF</option>
                <option value="crlf">CRLF</option>
              </select>
            </label>
            {session.lineEnding === "mixed" && (
              <p className="format-settings-mixed" role="alert">
                Content has mixed line endings. Choose LF or CRLF before saving.
              </p>
            )}
            <div className="confirm-actions">
              <button
                type="button"
                className="confirm-cancel"
                onClick={cancelFormatSettings}
              >
                Cancel
              </button>
              <button
                type="button"
                className="confirm-save"
                onClick={confirmFormatSettings}
                autoFocus
              >
                Done
              </button>
            </div>
          </div>
        )}
      </section>

      {session.openStatus === "awaiting-discard-confirm" && (
        <div className="confirm-overlay" role="dialog" aria-modal="true" aria-label="Discard changes">
          <div className="confirm-dialog">
            <p className="confirm-message">
              This document has unsaved changes. Discard them and open another file?
            </p>
            <div className="confirm-actions">
              <button type="button" className="confirm-cancel" onClick={handleConfirmCancel}>
                Cancel
              </button>
              <button
                type="button"
                className="confirm-discard"
                onClick={handleConfirmDiscard}
                autoFocus
              >
                Discard changes
              </button>
            </div>
          </div>
        </div>
      )}

      {saveAsPanel.open && (
        <div
          className="confirm-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Save file as"
        >
          <div className="confirm-dialog save-as-dialog">
            <p className="confirm-message">
              Choose the file name and save location. The current format comes
              from the setting in the bottom-right corner.
            </p>
            <label className="save-as-field">
              <span>File name</span>
              <input
                ref={saveFileNameInputRef}
                type="text"
                value={saveAsPanel.fileName}
                onChange={(event) =>
                  setSaveAsPanel((current) => ({
                    ...current,
                    fileName: event.target.value,
                    replacePending: false,
                    errorMessage: null,
                  }))
                }
                disabled={saveAsPanel.status !== "idle"}
                aria-invalid={saveFileNameInvalid}
              />
            </label>
            {saveFileNameInvalid && saveAsPanel.status === "idle" && (
              <p className="save-as-validation" role="alert">
                Enter a file name without path separators.
              </p>
            )}
            <div className="save-as-field save-as-location-field">
              <span>Location</span>
              <span className="save-as-location">
                {saveAsPanel.directory?.displayName ?? "No location selected"}
              </span>
              <button
                type="button"
                className="save-as-location-button"
                onClick={handleChooseSaveDirectory}
                disabled={saveAsPanel.status !== "idle"}
              >
                {saveAsPanel.status === "choosing-directory"
                  ? "Choosing…"
                  : "Choose location…"}
              </button>
            </div>
            <div className="save-as-format-summary">
              <span>Format</span>
              <strong>
                {encodingChoiceDisplayName(saveFormat.encoding)} · {" "}
                {lineEndingDisplayName(saveFormat.lineEnding)}
              </strong>
            </div>
            {mixedSaveBlocked && (
              <p className="save-as-validation" role="alert">
                Content has mixed line endings. Cancel this panel, then choose
                LF or CRLF in the bottom-right format setting before saving.
              </p>
            )}
            {saveAsPanel.replacePending && (
              <p className="save-as-replace-warning" role="alert">
                A file named "{saveAsPanel.fileName}" already exists in "
                {saveAsPanel.directory?.displayName ?? "the selected location"}
                ". Replace it?
              </p>
            )}
            {saveAsPanel.errorMessage !== null && (
              <p className="save-as-validation" role="alert">
                {saveAsPanel.errorMessage}
              </p>
            )}
            {saveAsPanel.status === "preparing" && (
              <p className="save-as-progress" role="status">
                Preparing save target…
              </p>
            )}
            <div className="confirm-actions">
              <button
                type="button"
                className="confirm-cancel"
                onClick={cancelSaveAsPanel}
                disabled={saveAsPanel.status === "saving"}
              >
                Cancel
              </button>
              <button
                type="button"
                className={
                  saveAsPanel.replacePending
                    ? "confirm-replace"
                    : "confirm-save"
                }
                onClick={handleSaveAsConfirm}
                disabled={
                  saveAsPanel.status !== "idle" ||
                  saveAsPanel.directory === null ||
                  saveFileNameInvalid ||
                  mixedSaveBlocked
                }
              >
                {saveAsPanel.status === "saving"
                  ? "Saving…"
                  : saveAsPanel.status === "previewing"
                    ? "Checking…"
                    : saveAsPanel.replacePending
                      ? "Replace"
                      : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {fileMissingPending && (
        <div
          className="confirm-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="File missing on disk"
        >
          <div className="confirm-dialog">
            <p className="confirm-message">
              The file "{fileMissingPending.displayName}" no longer exists on
              disk. Keep the current content in the editor (you will need to
              save it to a new location), or discard it and start fresh?
            </p>
            {fileMissingOperation.errorMessage !== null && (
              <p className="notice-conflict-error" role="alert">
                {fileMissingOperation.errorMessage}
              </p>
            )}
            <div className="confirm-actions">
              <button
                type="button"
                className="confirm-cancel"
                onClick={handleFileMissingKeep}
                disabled={fileMissingOperation.status !== "idle"}
                autoFocus
              >
                {fileMissingOperation.status === "keeping"
                  ? "Keeping…"
                  : "Keep content"}
              </button>
              <button
                type="button"
                className="confirm-discard"
                onClick={handleFileMissingDiscard}
                disabled={fileMissingOperation.status !== "idle"}
              >
                {fileMissingOperation.status === "discarding"
                  ? "Discarding…"
                  : "Discard"}
              </button>
            </div>
          </div>
        </div>
      )}

      {closeConfirmPending && (
        <div
          className="confirm-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Save before closing?"
        >
          <div className="confirm-dialog">
            <p className="confirm-message">
              Do you want to save the changes to "{session.displayName}" before
              closing?
            </p>
            {closeConfirmError !== null && (
              <p className="notice-conflict-error" role="alert">
                {closeConfirmError}
              </p>
            )}
            <div className="confirm-actions">
              <button
                type="button"
                className="confirm-cancel"
                onClick={handleCloseCancel}
                autoFocus
              >
                Cancel
              </button>
              <button
                type="button"
                className="confirm-discard"
                onClick={handleCloseDiscard}
              >
                Don't Save
              </button>
              <button
                type="button"
                className="confirm-save"
                onClick={handleCloseSave}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default App;

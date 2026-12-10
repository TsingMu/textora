// @vitest-environment jsdom

import { act } from "react";
import * as wysiwygEditorModule from "./MarkdownWysiwygEditor";
import { createRoot } from "react-dom/client";
import { redo, undo } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { EDITOR_MENU_COMMAND_EVENT, type EditorMenuCommand } from "./platform";

// jsdom does not implement Range geometry. CodeMirror schedules text measurement
// with requestAnimationFrame, so the missing method can otherwise surface after an
// assertion or unmount as a nondeterministic unhandled error.
if (!("getClientRects" in Range.prototype)) {
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [],
  });
}

const invokeMock = vi.fn();
const tauriWindowMock = vi.hoisted(() => ({
  focusHandler: undefined as
    | ((event: { payload: boolean }) => void)
    | undefined,
  closeHandler: undefined as
    | ((event: { preventDefault: () => void }) => void | Promise<void>)
    | undefined,
  close: vi.fn(),
  hide: vi.fn(),
  allowedCloseCount: 0,
  deferCloseEvent: false,
  pendingProgrammaticClose: undefined as
    | (() => Promise<void>)
    | undefined,
  unlisten: vi.fn(),
}));

const tauriEventMock = vi.hoisted(() => ({
  exitRequestedHandler: undefined as (() => void) | undefined,
  externalChangeHandler: undefined as
    | ((
        payload: {
          documentId: string;
          kind: "content" | "metadata" | "missing" | "reloadFailed";
          error?: { code: "file-too-large" | "unsupported-encoding" | "changed-during-read" | "read-failed"; message: string };
        },
      ) => void)
    | undefined,
  wordWrapHandler: undefined as ((payload: { enabled: boolean }) => void) | undefined,
  columnRulerHandler: undefined as ((payload: { enabled: boolean }) => void) | undefined,
  syntaxModeHandler: undefined as ((payload: { mode: string }) => void) | undefined,
  systemOpenHandler: undefined as (() => void) | undefined,
  editorMenuHandler: undefined as ((payload: EditorMenuCommand) => void) | undefined,
  editorMenu: {
    revision: 0,
    openAvailable: false,
    saveAvailable: false,
    saveAsAvailable: false,
    openContainingFolderAvailable: false,
    exportAvailable: false,
    fillColumnSequenceAvailable: false,
    formatCodeBlockAvailable: false,
    viewMode: { previewAvailable: false, wysiwygAvailable: false, previewChecked: false, wysiwygChecked: false },
  },
  unlisten: vi.fn(),
}));
const mermaidPreviewMock = vi.hoisted(() => ({
  renderMermaidPreview: vi.fn(async (source: string) => {
    if (source.includes("BROKEN")) {
      return {
        status: "error" as const,
        message: "mock Mermaid syntax error",
        html: '<div class="mermaid-preview-error">mock Mermaid syntax error</div>',
      };
    }
    return {
      status: "ok" as const,
      html: `<svg data-testid="mock-mermaid"><text>${source}</text></svg>`,
    };
  }),
}));

const sessionCommandsMock = vi.hoisted(() => ({
  restoreSteps: [] as unknown[],
  manifestStatus: "written" as unknown,
  manifestCalls: [] as unknown[],
  systemOpenResults: [] as unknown[],
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => {
    const cmd = args[0] as string;
    if (cmd === "restore_next_session_document") {
      const step = sessionCommandsMock.restoreSteps.shift() ?? { kind: "done" };
      return step instanceof Error ? Promise.reject(step) : Promise.resolve(step);
    }
    if (cmd === "update_open_files_manifest") {
      sessionCommandsMock.manifestCalls.push(args[1]);
      const status = sessionCommandsMock.manifestStatus;
      return status instanceof Error ? Promise.reject(status) : Promise.resolve(status);
    }
    if (cmd === "take_system_open_request") {
      const result = sessionCommandsMock.systemOpenResults.shift() ?? null;
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    }
    if (cmd === "sync_editor_menu") {
      tauriEventMock.editorMenu = args[1] as typeof tauriEventMock.editorMenu;
      return Promise.resolve();
    }
    return invokeMock(...args);
  },
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onFocusChanged: async (
      handler: (event: { payload: boolean }) => void,
    ) => {
      tauriWindowMock.focusHandler = handler;
      return tauriWindowMock.unlisten;
    },
    onCloseRequested: async (
      handler: (event: { preventDefault: () => void }) => void | Promise<void>,
    ) => {
      tauriWindowMock.closeHandler = handler;
      return tauriWindowMock.unlisten;
    },
    close: async () => {
      tauriWindowMock.close();
      const dispatchClose = async () => {
        const preventDefault = vi.fn();
        await tauriWindowMock.closeHandler?.({ preventDefault });
        if (preventDefault.mock.calls.length === 0) {
          tauriWindowMock.allowedCloseCount += 1;
        }
      };
      if (tauriWindowMock.deferCloseEvent) {
        tauriWindowMock.pendingProgrammaticClose = dispatchClose;
      } else {
        await dispatchClose();
      }
    },
    hide: async () => {
      tauriWindowMock.hide();
    },
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (
    event: string,
    handler: (event: { payload: unknown }) => void,
  ) => {
    if (event === "textora-app-exit-requested") {
      tauriEventMock.exitRequestedHandler = () => handler({ payload: null });
    } else if (event === "textora-external-document-changed") {
      tauriEventMock.externalChangeHandler = (payload) => handler({ payload });
    } else if (event === "textora-word-wrap-changed") {
      tauriEventMock.wordWrapHandler = (payload) => handler({ payload });
    } else if (event === "textora-column-ruler-changed") {
      tauriEventMock.columnRulerHandler = (payload) => handler({ payload });
    } else if (event === "textora-syntax-mode-changed") {
      tauriEventMock.syntaxModeHandler = (payload) => handler({ payload });
    } else if (event === EDITOR_MENU_COMMAND_EVENT) {
      tauriEventMock.editorMenuHandler = (payload) => handler({ payload });
    } else if (event === "textora-system-open-requested") {
      tauriEventMock.systemOpenHandler = () => handler({ payload: null });
    }
    return tauriEventMock.unlisten;
  },
}));
vi.mock("./mermaidPreview", () => mermaidPreviewMock);

// 延迟格式化竞态测试的闸门：arm 后 prettier 的 format 调用挂起，直到 release 才返回，
// 用于在格式化器异步等待期间插入标签切换/保存等用户操作；未 arm 时行为与真实模块一致。
const prettierGate = vi.hoisted(() => {
  type Deferred = {
    promise: Promise<void>;
    resolve: () => void;
  };
  type Gate = {
    started: Deferred;
    calls: number;
    released: Deferred;
    completed: Deferred;
  };
  const deferred = (): Deferred => {
    let resolve = () => {};
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  };
  let active: Gate | null = null;
  return {
    arm() {
      active?.released.resolve();
      active = {
        started: deferred(),
        calls: 0,
        released: deferred(),
        completed: deferred(),
      };
    },
    release() {
      active?.released.resolve();
    },
    startedCount() {
      return active?.calls ?? 0;
    },
    waitUntilStarted() {
      return active?.started.promise ?? Promise.resolve();
    },
    waitUntilCompleted() {
      return active?.completed.promise ?? Promise.resolve();
    },
    reset() {
      active?.released.resolve();
      active = null;
    },
    async run<T>(operation: () => T | Promise<T>): Promise<T> {
      const gate = active;
      if (gate === null) {
        return operation();
      }
      gate.calls += 1;
      gate.started.resolve();
      await gate.released.promise;
      try {
        return await operation();
      } finally {
        gate.completed.resolve();
      }
    },
  };
});

vi.mock("prettier/standalone", async (importOriginal) => {
  const actual = await importOriginal<typeof import("prettier/standalone")>();
  return {
    ...actual,
    format: (...args: Parameters<typeof actual.format>) =>
      prettierGate.run(() => actual.format(...args)),
  };
});

afterEach(() => {
  prettierGate.reset();
});
import App from "./App";
import {
  installLocalStorageStub,
  removeLocalStorageStub,
} from "./test/localStorageStub";

function setupInvoke() {
  mermaidPreviewMock.renderMermaidPreview.mockClear();
  sessionCommandsMock.restoreSteps = [{ kind: "done" }];
  sessionCommandsMock.manifestStatus = "written";
  sessionCommandsMock.manifestCalls = [];
  sessionCommandsMock.systemOpenResults = [];
  invokeMock.mockImplementation(async (cmd: string, _args?: unknown) => {
    if (cmd === "health_check") {
      return { service: "document-core", version: "0.1.0" };
    }
    if (cmd === "select_and_open_document") {
      return {
        id: "doc-9",
        path: "/tmp/notes.txt",
        displayName: "notes.txt",
        byteCount: 5,
        encoding: "gbk",
        lineEnding: "lf",
        fingerprint: { sizeBytes: 5, sha256: "deadbeef" },
        readOnly: false,
      };
    }
    if (cmd === "read_document_content") {
      const buffer = new TextEncoder().encode("Hello").buffer;
      return buffer;
    }
    if (cmd === "request_app_exit") {
      return undefined;
    }
    if (cmd === "initialize_word_wrap_menu" || cmd === "initialize_column_ruler_menu") {
      return undefined;
    }
    if (cmd === "update_syntax_menu") {
      return undefined;
    }
    if (cmd === "prepare_save_as") {
      return { fileName: "Untitled", directory: null };
    }
    throw new Error(`unexpected invoke ${cmd}`);
  });
}

async function emitWindowFocus(focused = true) {
  await vi.waitFor(() => {
    expect(tauriWindowMock.focusHandler).toBeTypeOf("function");
  });
  await act(async () => {
    tauriWindowMock.focusHandler?.({ payload: focused });
    await Promise.resolve();
  });
}

async function emitWindowClose() {
  await vi.waitFor(() => {
    expect(tauriWindowMock.closeHandler).toBeTypeOf("function");
  });
  const preventDefault = vi.fn();
  await act(async () => {
    await tauriWindowMock.closeHandler?.({ preventDefault });
  });
  return preventDefault;
}

async function emitAppExitRequest() {
  await vi.waitFor(() => {
    expect(tauriEventMock.exitRequestedHandler).toBeTypeOf("function");
  });
  await act(async () => {
    tauriEventMock.exitRequestedHandler?.();
    await Promise.resolve();
  });
}

async function emitExternalChange(
  payload: {
    documentId: string;
    kind: "content" | "metadata" | "missing" | "reloadFailed";
    error?: { code: "file-too-large" | "unsupported-encoding" | "changed-during-read" | "read-failed"; message: string };
  },
) {
  await vi.waitFor(() => {
    expect(tauriEventMock.externalChangeHandler).toBeTypeOf("function");
  });
  await act(async () => {
    tauriEventMock.externalChangeHandler?.(payload);
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function emitSystemOpenRequest() {
  await vi.waitFor(() => {
    expect(tauriEventMock.systemOpenHandler).toBeTypeOf("function");
  });
  await act(async () => {
    tauriEventMock.systemOpenHandler?.();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function openFileTabMenu(tab: Element) {
  await act(async () => {
    tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }));
  });
}

function folderMenuItem(): HTMLButtonElement | null {
  return document.querySelector('[role="menu"][aria-label^="File actions for"] [role="menuitem"]');
}

function dispatchOpenMenu(revision = tauriEventMock.editorMenu.revision) {
  expect(tauriEventMock.editorMenuHandler).toBeTypeOf("function");
  tauriEventMock.editorMenuHandler?.({ command: "open", revision });
}

function dispatchSaveMenu(revision = tauriEventMock.editorMenu.revision) {
  expect(tauriEventMock.editorMenuHandler).toBeTypeOf("function");
  tauriEventMock.editorMenuHandler?.({ command: "save", revision });
}

function dispatchSaveAsMenu(revision = tauriEventMock.editorMenu.revision) {
  expect(tauriEventMock.editorMenuHandler).toBeTypeOf("function");
  tauriEventMock.editorMenuHandler?.({ command: "save-as", revision });
}

function dispatchContainingFolderMenu(revision = tauriEventMock.editorMenu.revision) {
  expect(tauriEventMock.editorMenuHandler).toBeTypeOf("function");
  tauriEventMock.editorMenuHandler?.({ command: "open-containing-folder", revision });
}

function dispatchExportMenu(
  format: "pdf" | "docx",
  revision = tauriEventMock.editorMenu.revision,
) {
  expect(tauriEventMock.editorMenuHandler).toBeTypeOf("function");
  tauriEventMock.editorMenuHandler?.({ command: `export-${format}`, revision });
}

function dispatchColumnSequenceMenu(revision = tauriEventMock.editorMenu.revision) {
  expect(tauriEventMock.editorMenuHandler).toBeTypeOf("function");
  tauriEventMock.editorMenuHandler?.({ command: "fill-column-sequence", revision });
}

function dispatchFormatMenu(revision = tauriEventMock.editorMenu.revision) {
  expect(tauriEventMock.editorMenuHandler).toBeTypeOf("function");
  tauriEventMock.editorMenuHandler?.({ command: "format-code-block", revision });
}

function dispatchPreviewMenu(revision = tauriEventMock.editorMenu.revision) {
  expect(tauriEventMock.editorMenuHandler).toBeTypeOf("function");
  tauriEventMock.editorMenuHandler?.({ command: "preview", revision });
}

function dispatchWysiwygMenu(revision = tauriEventMock.editorMenu.revision) {
  expect(tauriEventMock.editorMenuHandler).toBeTypeOf("function");
  tauriEventMock.editorMenuHandler?.({ command: "wysiwyg", revision });
}

async function clickPreviewMenu() {
  await act(async () => {
    dispatchPreviewMenu();
  });
}

async function clickWysiwygMenu() {
  await act(async () => {
    dispatchWysiwygMenu();
  });
}

function resetTauriWindowMock() {
  tauriWindowMock.focusHandler = undefined;
  tauriWindowMock.closeHandler = undefined;
  tauriWindowMock.close.mockReset();
  tauriWindowMock.hide.mockReset();
  tauriWindowMock.allowedCloseCount = 0;
  tauriWindowMock.deferCloseEvent = false;
  tauriWindowMock.pendingProgrammaticClose = undefined;
  tauriWindowMock.unlisten.mockReset();
  tauriEventMock.exitRequestedHandler = undefined;
  tauriEventMock.externalChangeHandler = undefined;
  tauriEventMock.wordWrapHandler = undefined;
  tauriEventMock.columnRulerHandler = undefined;
  tauriEventMock.syntaxModeHandler = undefined;
  tauriEventMock.systemOpenHandler = undefined;
  tauriEventMock.editorMenuHandler = undefined;
  tauriEventMock.editorMenu = {
    revision: 0,
    openAvailable: false,
    saveAvailable: false,
    saveAsAvailable: false,
    openContainingFolderAvailable: false,
    exportAvailable: false,
    fillColumnSequenceAvailable: false,
    formatCodeBlockAvailable: false,
    viewMode: { previewAvailable: false, wysiwygAvailable: false, previewChecked: false, wysiwygChecked: false },
  };
  tauriEventMock.unlisten.mockReset();
}

describe("App workspace shell", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    prettierGate.reset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    prettierGate.reset();
    await act(async () => root.unmount());
    container.remove();
  });

  function coreNotice() {
    return [...container.querySelectorAll(".editor-panel > .notice")].find((element) =>
      element.textContent?.includes("Document core unavailable"),
    ) ?? null;
  }

  it("fills the window with the workspace alone and drops the legacy toolbar row", async () => {
    await act(async () => {
      root.render(<App />);
    });

    const shell = container.querySelector(".app-shell");
    expect(shell).not.toBeNull();
    expect(shell?.children).toHaveLength(1);
    expect(shell?.firstElementChild).toBe(container.querySelector(".workspace"));
    expect(container.querySelector(".titlebar, .toolbar, .brand, .backend-state, .status-dot")).toBeNull();
    expect(container.querySelector(".workspace > .tab-strip")).not.toBeNull();
    expect(container.querySelector(".workspace > .statusbar")).not.toBeNull();

    // 健康检查成功：不再显示服务版本、连接状态或错误通知。
    await act(async () => {
      await Promise.resolve();
    });
    expect(invokeMock.mock.calls.map((call) => call[0])).toContain("health_check");
    expect(container.textContent).not.toContain("document-core");
    expect(container.textContent).not.toContain("Connecting document core");
    expect(container.querySelector(".notice-error")).toBeNull();
  });

  it("reports a failed startup health check as a dismissible workspace notice", async () => {
    const backend = invokeMock.getMockImplementation();
    invokeMock.mockImplementation((cmd: string, ...args: unknown[]) =>
      cmd === "health_check" ? Promise.reject(new Error("core down")) : backend?.(cmd, ...args));
    await act(async () => {
      root.render(<App />);
    });

    await vi.waitFor(() => expect(coreNotice()).not.toBeNull());
    expect(coreNotice()?.getAttribute("role")).toBe("alert");
    expect(coreNotice()?.querySelector(".notice-dismiss")).not.toBeNull();
    expect(container.querySelector(".tab-strip")).not.toBeNull();

    await act(async () => {
      coreNotice()?.querySelector<HTMLButtonElement>(".notice-dismiss")?.click();
    });
    expect(coreNotice()).toBeNull();
  });
});

describe("App open flow", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    prettierGate.reset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    prettierGate.reset();
    await act(async () => root.unmount());
    container.remove();
  });

  it("opens a file and atomically replaces editor content and tab", async () => {
    await act(async () => {
      root.render(<App />);
    });

    expect(container.querySelector(".open-button")).toBeNull();
    expect(tauriEventMock.editorMenu.openAvailable).toBe(true);

    await act(async () => {
      dispatchOpenMenu();
    });

    const callNames = invokeMock.mock.calls.map((c) => c[0]);
    expect(callNames).toContain("select_and_open_document");
    expect(callNames).toContain("read_document_content");
    expect(
      invokeMock.mock.calls.find((call) => call[0] === "select_and_open_document"),
    ).toEqual(["select_and_open_document", { knownDocuments: [] }]);

    const tabText = container.querySelector(".document-tab.is-active")?.textContent ?? "";
    expect(tabText).toContain("notes.txt");

    const editorText = container.querySelector(".cm-content")?.textContent ?? "";
    expect(editorText).toContain("Hello");

    expect(container.querySelector(".statusbar")?.textContent).toContain("GBK");
    expect(container.querySelector(".statusbar")?.textContent).toContain("LF");
  });

  it("reloads a tab that has undone its edit when Rust reports an external content change", async () => {
    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    const editor = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => editor.dispatch({ changes: { from: 5, insert: " draft" } }));
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    await act(async () => { expect(undo(editor)).toBe(true); });
    expect(container.querySelector(".statusbar")?.textContent).toContain("Saved");

    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown, options?: unknown) => {
      if (cmd === "prepare_external_reload") {
        expect(args).toEqual({ id: "doc-9" });
        return {
          kind: "content",
          descriptor: {
            id: "doc-9",
            path: "/tmp/notes.txt",
            displayName: "notes.txt",
            byteCount: 16,
            encoding: { utf8: { bom: false } },
            lineEnding: "crlf",
            fingerprint: { sizeBytes: 16, sha256: "new" },
            readOnly: false,
          },
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Changed outside\r\n").buffer;
      }
      return baseInvoke(cmd, args, options);
    });

    await emitExternalChange({ documentId: "doc-9", kind: "content" });
    await vi.waitFor(() => {
      expect(container.querySelector(".cm-content")?.textContent).toContain(
        "Changed outside",
      );
    });
    expect(container.querySelector(".statusbar")?.textContent).toContain("CRLF");
    expect(invokeMock.mock.calls.some(([cmd]) => cmd === "prepare_external_conflict")).toBe(false);
    await act(async () => editor.dispatch({ changes: { from: 0, insert: "Edit: " } }));
    await act(async () => { expect(undo(editor)).toBe(true); });
    expect(editor.state.doc.toString()).toBe("Changed outside\n");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Saved");
  });

  it("updates readonly metadata without reloading editor content", async () => {
    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });

    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown, options?: unknown) => {
      if (cmd === "prepare_external_reload") {
        expect(args).toEqual({ id: "doc-9" });
        return {
          kind: "metadata",
          descriptor: {
            id: "doc-9",
            path: "/tmp/notes.txt",
            displayName: "notes.txt",
            byteCount: 5,
            encoding: "gbk",
            lineEnding: "lf",
            fingerprint: { sizeBytes: 5, sha256: "abc" },
            readOnly: true,
          },
        };
      }
      if (cmd === "read_document_content") {
        throw new Error("metadata must not read content");
      }
      return baseInvoke(cmd, args, options);
    });

    await emitExternalChange({ documentId: "doc-9", kind: "metadata" });

    await vi.waitFor(() => {
      expect(container.querySelector(".readonly-badge")?.textContent).toContain(
        "Read-only",
      );
    });
    expect(container.querySelector(".cm-content")?.textContent).toContain("Hello");
    expect(container.querySelector(".notice-loading")).toBeNull();
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
  });

  it("syncs readonly metadata on a dirty tab while preserving local edits", async () => {
    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    const editable = container.querySelector<HTMLElement>(".cm-content")!;
    await act(async () => {
      editable.textContent = "Local dirty";
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "Local dirty",
        }),
      );
    });

    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown, options?: unknown) => {
      if (cmd === "prepare_external_reload") {
        return {
          kind: "metadata",
          descriptor: {
            id: "doc-9",
            path: "/tmp/notes.txt",
            displayName: "notes.txt",
            byteCount: 5,
            encoding: "gbk",
            lineEnding: "lf",
            fingerprint: { sizeBytes: 5, sha256: "abc" },
            readOnly: true,
          },
        };
      }
      return baseInvoke(cmd, args, options);
    });

    await emitExternalChange({ documentId: "doc-9", kind: "metadata" });

    await vi.waitFor(() => {
      expect(container.querySelector(".readonly-badge")?.textContent).toContain(
        "Read-only",
      );
    });
    expect(container.querySelector(".cm-content")?.textContent).toContain("Local dirty");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    expect(container.querySelector(".notice-conflict")).toBeNull();
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    await act(async () => dispatchSaveMenu());
    expect(invokeMock.mock.calls.map(([command]) => command)).not.toContain("save_document");
  });

  it("does not adopt an external change while the tab has local edits", async () => {
    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    const editable = container.querySelector<HTMLElement>(".cm-content")!;
    await act(async () => {
      editable.textContent = "Local edit";
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "Local edit",
        }),
      );
    });
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown, options?: unknown) => {
      if (cmd === "prepare_external_conflict") return true;
      if (cmd === "cancel_conflict") return undefined;
      return baseInvoke(cmd, args, options);
    });
    invokeMock.mockClear();

    await emitExternalChange({ documentId: "doc-9", kind: "content" });

    expect(
      invokeMock.mock.calls.some((call) => call[0] === "prepare_external_reload"),
    ).toBe(false);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "prepare_external_conflict"),
    ).toBe(true);
    expect(container.querySelector(".cm-content")?.textContent).toContain("Local edit");
    expect(container.querySelector(".notice-conflict")).not.toBeNull();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".notice-action")?.click();
    });
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "cancel_conflict"),
    ).toBe(true);
    expect(container.querySelector(".notice-conflict")).toBeNull();
    expect(container.querySelector(".cm-content")?.textContent).toContain("Local edit");
  });

  it("unlocks the dirty tab when the external candidate is already stale", async () => {
    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    const editable = container.querySelector<HTMLElement>(".cm-content")!;
    await act(async () => {
      editable.textContent = "Keep this edit";
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "Keep this edit",
        }),
      );
    });
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown, options?: unknown) => {
      if (cmd === "prepare_external_conflict") return false;
      return baseInvoke(cmd, args, options);
    });

    await emitExternalChange({ documentId: "doc-9", kind: "content" });

    expect(container.querySelector(".notice-conflict")).toBeNull();
    expect(container.querySelector(".cm-content")?.textContent).toContain("Keep this edit");
    expect(
      container.querySelector<HTMLElement>(".cm-content")?.getAttribute("contenteditable"),
    ).toBe("true");
  });

  it("routes an external missing event into the missing-file keep flow", async () => {
    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown, options?: unknown) => {
      if (cmd === "check_target_exists") return false;
      if (cmd === "close_document") return undefined;
      return baseInvoke(cmd, args, options);
    });

    await emitExternalChange({ documentId: "doc-9", kind: "missing" });
    await vi.waitFor(() => {
      expect(
        container.querySelector('[aria-label="File missing on disk"]'),
      ).not.toBeNull();
    });
    expect(container.querySelector(".confirm-message")?.textContent).toContain(
      "notes.txt",
    );

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-cancel")?.click();
      await Promise.resolve();
    });

    expect(
      invokeMock.mock.calls.find((call) => call[0] === "close_document"),
    ).toEqual(["close_document", { id: "doc-9" }]);
    expect(container.querySelector('[aria-label="File missing on disk"]')).toBeNull();
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
  });

  it("binds an external missing prompt to a background tab", async () => {
    let openCount = 0;
    invokeMock.mockImplementation(async (cmd: string, args?: { id?: string }) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        openCount += 1;
        const id = `doc-${openCount}`;
        return {
          id,
          path: `/tmp/${id}.txt`,
          displayName: `${id}.txt`,
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: id },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(args?.id ?? "").buffer;
      }
      if (cmd === "check_target_exists") {
        expect(args).toEqual({ id: "doc-1" });
        return false;
      }
      if (cmd === "close_document") return undefined;
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-2.txt",
    );

    await emitExternalChange({ documentId: "doc-1", kind: "missing" });
    await vi.waitFor(() => {
      expect(container.querySelector(".confirm-message")?.textContent).toContain(
        "doc-1.txt",
      );
    });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-2.txt",
    );

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-discard")?.click();
      await Promise.resolve();
    });

    expect(
      invokeMock.mock.calls.find((call) => call[0] === "close_document"),
    ).toEqual(["close_document", { id: "doc-1" }]);
    expect(container.querySelector('[aria-label="File missing on disk"]')).toBeNull();
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-2.txt",
    );
    const tabLabels = Array.from(
      container.querySelectorAll(".document-tab"),
      (tab) => tab.textContent ?? "",
    );
    expect(tabLabels.join(" ")).not.toContain("doc-1.txt");
  });

  it("ignores a stale external missing event after the target exists again", async () => {
    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown, options?: unknown) => {
      if (cmd === "check_target_exists") return true;
      return baseInvoke(cmd, args, options);
    });

    await emitExternalChange({ documentId: "doc-9", kind: "missing" });

    expect(container.querySelector('[aria-label="File missing on disk"]')).toBeNull();
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "close_document"),
    ).toBe(false);
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "notes.txt",
    );
  });

  it("shows a retryable external reload failure and adopts the retry result", async () => {
    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown, options?: unknown) => {
      if (cmd === "retry_external_reload") {
        expect(args).toEqual({ id: "doc-9" });
        return {
          kind: "ready",
          reload: {
            kind: "content",
            descriptor: {
              id: "doc-9",
              path: "/tmp/notes.txt",
              displayName: "notes.txt",
              byteCount: 14,
              encoding: { utf8: { bom: false } },
              lineEnding: "lf",
              fingerprint: { sizeBytes: 14, sha256: "retry" },
              readOnly: false,
            },
          },
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Retry content\n").buffer;
      }
      return baseInvoke(cmd, args, options);
    });

    await emitExternalChange({
      documentId: "doc-9",
      kind: "reloadFailed",
      error: { code: "unsupported-encoding", message: "invalid" },
    });

    await vi.waitFor(() => {
      expect(container.querySelector(".notice-external-reload")?.textContent).toContain(
        "not valid UTF-8",
      );
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".notice-external-reload .notice-action")?.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(container.querySelector(".cm-content")?.textContent).toContain(
        "Retry content",
      );
    });
    expect(container.querySelector(".notice-external-reload")).toBeNull();
  });

  it("keeps an external reload failure bound to its background tab", async () => {
    let openCount = 0;
    invokeMock.mockImplementation(async (cmd: string, args?: { id?: string }) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        openCount += 1;
        const id = `doc-${openCount}`;
        return {
          id,
          path: `/tmp/${id}.txt`,
          displayName: `${id}.txt`,
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: id },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(args?.id ?? "").buffer;
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-2.txt",
    );

    await emitExternalChange({
      documentId: "doc-1",
      kind: "reloadFailed",
      error: { code: "changed-during-read", message: "changed" },
    });
    expect(container.querySelector(".notice-external-reload")).toBeNull();

    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-1.txt",
    );
    expect(container.querySelector(".notice-external-reload")?.textContent).toContain(
      "changed while being read",
    );
  });

  it("keeps the current document when the dialog is cancelled", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });

    const editor = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      editor.dispatch({ changes: { from: 0, insert: "unsaved changes" } });
    });
    const cancelledRevision = tauriEventMock.editorMenu.revision;
    await act(async () => {
      dispatchOpenMenu();
      dispatchOpenMenu(cancelledRevision);
    });
    await act(async () => dispatchOpenMenu(cancelledRevision));

    // No document/content IPC should fire when the user cancels the dialog.
    const callNames = invokeMock.mock.calls.map((c) => c[0]);
    expect(callNames.filter((name) => name === "select_and_open_document")).toHaveLength(1);
    expect(callNames).not.toContain("read_document_content");

    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain("Untitled");
    expect(container.querySelector(".cm-content")?.textContent).toBe("unsaved changes");
    expect(tauriEventMock.editorMenu.openAvailable).toBe(true);
    expect(tauriEventMock.editorMenu.revision).toBeGreaterThan(cancelledRevision);
  });

  it("ignores an open event captured for another active tab", async () => {
    await act(async () => root.render(<App />));
    const originalRevision = tauriEventMock.editorMenu.revision;
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    expect(tauriEventMock.editorMenu.revision).toBeGreaterThan(originalRevision);

    await act(async () => dispatchOpenMenu(originalRevision));
    expect(invokeMock.mock.calls.map(([command]) => command)).not.toContain(
      "select_and_open_document",
    );
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain("Untitled 2");

    await act(async () => dispatchOpenMenu());
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain("notes.txt");
  });

  it("switches to an existing tab when opening an already-open path", async () => {
    let openCount = 0;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        openCount += 1;
        if (openCount === 1) {
          return {
            id: "doc-1",
            path: "/tmp/notes.txt",
            displayName: "notes.txt",
            byteCount: 5,
            encoding: "gbk",
            lineEnding: "lf",
            fingerprint: { sizeBytes: 5, sha256: "deadbeef" },
            readOnly: false,
          };
        }
        expect(args).toEqual({
          knownDocuments: [{ tabId: "tab-2", path: "/tmp/notes.txt" }],
        });
        return { kind: "existing", tabId: "tab-2" };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchOpenMenu();
    });

    expect(container.querySelectorAll(".document-tab")).toHaveLength(2);
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "notes.txt",
    );
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "read_document_content"),
    ).toHaveLength(1);
  });

  it("shows a user-facing error notice when the file is too large", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        throw { code: "file-too-large", message: "too big" };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });

    await act(async () => {
      dispatchOpenMenu();
    });

    const notice = container.querySelector(".notice-error");
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain("50 MB");
    // Current document is untouched.
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain("Untitled");
  });

  it.each([
    ["unsupported-encoding", "not valid UTF-8"],
    ["changed-during-read", "changed while being read"],
    ["read-failed", "could not be read"],
  ] as const)("shows the %s error without replacing the document", async (code, message) => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        throw { code, message: "safe backend message" };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });

    expect(container.querySelector(".notice-error")?.textContent).toContain(message);
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain("Untitled");
  });

  it("reports a dialog failure instead of treating it as cancellation", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        throw new Error("dialog unavailable");
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });

    expect(container.querySelector(".notice-error")?.textContent).toContain(
      "could not be read",
    );
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain("Untitled");
  });

  it("makes the editor read-only while the open dialog and read are pending", async () => {
    let resolveSelection: ((descriptor: null) => void) | undefined;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "health_check") {
        return Promise.resolve({ service: "document-core", version: "0.1.0" });
      }
      if (cmd === "select_and_open_document") {
        return new Promise<null>((resolve) => {
          resolveSelection = resolve;
        });
      }
      return Promise.reject(new Error(`unexpected invoke ${cmd}`));
    });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });

    expect(
      container.querySelector<HTMLElement>(".cm-content")?.getAttribute("contenteditable"),
    ).toBe("false");
    expect(tauriEventMock.editorMenu.openAvailable).toBe(false);
    await act(async () => dispatchOpenMenu());
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "select_and_open_document"),
    ).toHaveLength(1);

    await act(async () => {
      resolveSelection?.(null);
    });
    expect(
      container.querySelector<HTMLElement>(".cm-content")?.getAttribute("contenteditable"),
    ).toBe("true");
  });
});

describe("App tab session", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function tabTitles() {
    return Array.from(container.querySelectorAll(".document-tab-title")).map(
      (node) => node.textContent,
    );
  }

  function editContent(content: string) {
    const editable = container.querySelector<HTMLElement>(".cm-content");
    if (editable === null) throw new Error("missing editor");
    editable.textContent = content;
    editable.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: content,
      }),
    );
  }

  it("tracks undo and redo against the confirmed CRLF save and closes cleanly", async () => {
    const fallback = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, ...args: unknown[]) => {
      if (cmd === "select_and_open_document" || cmd === "save_document") {
        const descriptor = await fallback("select_and_open_document");
        return { ...descriptor, encoding: { utf8: { bom: false } }, lineEnding: "crlf" };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("one\r\ntwo\r\n").buffer;
      }
      if (cmd === "close_document") return undefined;
      return fallback(cmd, ...args);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    const editor = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    const assertStatus = (status: "Saved" | "Modified") => {
      expect(container.querySelector(".statusbar")?.textContent).toContain(status);
      expect(container.querySelector(".document-tab.is-active .dirty-dot") !== null)
        .toBe(status === "Modified");
      expect(tauriEventMock.editorMenu.saveAvailable).toBe(status === "Modified");
    };

    await act(async () => editor.dispatch({
      changes: { from: 0, to: 3, insert: "ONE" },
      selection: { anchor: 3 },
      userEvent: "input.paste",
    }));
    assertStatus("Modified");
    await act(async () => { expect(undo(editor)).toBe(true); });
    expect(editor.state.doc.toString()).toBe("one\ntwo\n");
    assertStatus("Saved");
    await act(async () => dispatchSaveMenu());
    expect(invokeMock.mock.calls.some(([cmd]) => cmd === "save_document")).toBe(false);

    await act(async () => { expect(redo(editor)).toBe(true); });
    assertStatus("Modified");
    await act(async () => dispatchSaveMenu());
    const save = invokeMock.mock.calls.find(([cmd]) => cmd === "save_document");
    expect(save?.[1]).toEqual(new TextEncoder().encode("ONE\ntwo\n"));
    assertStatus("Saved");
    await act(async () => { expect(undo(editor)).toBe(true); });
    assertStatus("Modified");
    await act(async () => { expect(redo(editor)).toBe(true); });
    expect(editor.state.doc.toString()).toBe("ONE\ntwo\n");
    assertStatus("Saved");

    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Close notes.txt"]')!.click();
    });
    expect(invokeMock.mock.calls.filter(([cmd]) => cmd === "save_document")).toHaveLength(1);
    expect(container.querySelector('[aria-label="Save before closing?"]')).toBeNull();
    expect(tabTitles()).toEqual(["Untitled"]);
  });

  it("keeps GB18030 as the save format and preserves the draft after an ambiguous save", async () => {
    const fallback = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, ...args: unknown[]) => {
      if (cmd === "select_and_open_document") {
        const descriptor = await fallback(cmd, ...args);
        return { ...descriptor, encoding: "gb18030", lineEnding: "crlf" };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("\uFEFF中文𠮷").buffer;
      }
      if (cmd === "save_document") {
        throw { code: "encoding-ambiguous", message: "cannot reopen" };
      }
      return fallback(cmd, ...args);
    });
    await act(async () => root.render(<App />));
    const formatButton = () => container.querySelector<HTMLButtonElement>(".format-settings-summary")!;
    await act(async () => formatButton().click());
    expect(container.querySelector('option[value="gb18030"]')).toBeNull();
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".format-settings-popover .confirm-cancel")!.click();
    });
    await act(async () => dispatchOpenMenu());
    expect(formatButton().textContent).toContain("GB18030·CRLF");
    await act(async () => dispatchSaveMenu());
    expect(invokeMock.mock.calls.some(([cmd]) => cmd === "save_document")).toBe(false);

    const editor = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    expect(editor.state.doc.toString()).toBe("\uFEFF中文𠮷");
    await act(async () => {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: "draft" } });
    });
    await act(async () => dispatchSaveMenu());
    const saveCall = invokeMock.mock.calls.find(([cmd]) => cmd === "save_document");
    expect(saveCall?.[1]).toEqual(new TextEncoder().encode("draft"));
    expect(saveCall?.[2]).toEqual({ headers: { "textora-document-id": "doc-9" } });
    expect(editor.state.doc.toString()).toBe("draft");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    expect(container.textContent).toContain("Save as UTF-8 instead.");

    await act(async () => dispatchSaveAsMenu());
    expect(container.querySelector(".save-as-format-summary")?.textContent).toMatch(/GB18030 ·\s+CRLF/);
  });

  it.each(["Hello", "A different draft"])("keeps history and save targets separate when the draft is %s", async (draft) => {
    const fallback = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (cmd: string, ...args: unknown[]) => {
      if (cmd === "close_document") return undefined;
      if (cmd === "save_document") return fallback("select_and_open_document");
      return fallback(cmd, ...args);
    });
    await act(async () => root.render(<App />));
    const view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    const switchTo = async (name: string) => {
      const tab = [...container.querySelectorAll<HTMLButtonElement>(".document-tab-select")]
        .find((button) => button.textContent === name);
      expect(tab).toBeDefined();
      await act(async () => tab!.click());
      expect(EditorView.findFromDOM(container.querySelector(".cm-editor")!)).toBe(view);
    };
    const openNotes = async () => {
      await act(async () => dispatchOpenMenu());
      await vi.waitFor(() => expect(container.querySelector(".document-tab.is-active")?.textContent).toContain("notes.txt"));
    };
    const checkHistoryEmpty = async () => {
      await act(async () => {
        expect(undo(view)).toBe(false);
        expect(redo(view)).toBe(false);
      });
    };

    await act(async () => view.dispatch({ changes: { from: 0, insert: draft }, userEvent: "input.type" }));
    await openNotes();
    await checkHistoryEmpty();
    expect(view.state.doc.toString()).toBe("Hello");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Saved");
    expect(invokeMock.mock.calls.some(([cmd]) => cmd === "save_document")).toBe(false);

    await switchTo("Untitled");
    await act(async () => { expect(undo(view)).toBe(true); });
    await switchTo("notes.txt");
    await checkHistoryEmpty();
    await switchTo("Untitled");
    await act(async () => { expect(redo(view)).toBe(true); });
    expect(view.state.doc.toString()).toBe(draft);
    await switchTo("notes.txt");

    await act(async () => view.dispatch({ changes: { from: 5, insert: " B" }, userEvent: "input.type" }));
    await act(async () => { expect(undo(view)).toBe(true); });
    await switchTo("Untitled");
    expect(view.state.doc.toString()).toBe(draft);
    await act(async () => { expect(undo(view)).toBe(true); });
    expect(view.state.doc.toString()).toBe("");
    await switchTo("notes.txt");
    expect(view.state.doc.toString()).toBe("Hello");
    await act(async () => { expect(redo(view)).toBe(true); });
    expect(view.state.doc.toString()).toBe("Hello B");
    await act(async () => dispatchSaveMenu());
    const save = invokeMock.mock.calls.find(([cmd]) => cmd === "save_document")!;
    expect(save[2].headers["textora-document-id"]).toBe("doc-9");
    expect(new TextDecoder().decode(save[1])).toBe("Hello B");

    await switchTo("Untitled");
    await act(async () => { expect(redo(view)).toBe(true); });
    expect(view.state.doc.toString()).toBe(draft);
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Close notes.txt"]')!.click());
    await openNotes();
    expect(view.state.doc.toString()).toBe("Hello");
    await checkHistoryEmpty();
  });

  it("creates numbered Untitled tabs and keeps edits isolated when switching", async () => {
    await act(async () => {
      root.render(<App />);
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    expect(tabTitles()).toEqual(["Untitled", "Untitled 2"]);

    await act(async () => editContent("second tab"));
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    expect(container.querySelector(".cm-content")?.textContent ?? "").toBe("");

    await act(async () => editContent("first tab"));
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    expect(container.querySelector(".cm-content")?.textContent ?? "").toContain(
      "second tab",
    );
  });

  it("saves one snapshot and ignores duplicate and stale Save menu events across tabs", async () => {
    const descriptor = {
      id: "doc-menu-save",
      path: "/tmp/menu-save.md",
      displayName: "menu-save.md",
      byteCount: 8,
      encoding: { utf8: { bom: false } },
      lineEnding: "lf",
      fingerprint: { sizeBytes: 8, sha256: "old" },
      readOnly: false,
    };
    let finishSave: ((value: typeof descriptor) => void) | undefined;
    const pendingSave = new Promise<typeof descriptor>((resolve) => {
      finishSave = resolve;
    });
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation((command: string, ...args: unknown[]) => {
      if (command === "select_and_open_document") return Promise.resolve(descriptor);
      if (command === "save_document") return pendingSave;
      return baseInvoke(command, ...args);
    });
    await act(async () => root.render(<App />));
    await act(async () => editContent("draft on the other tab"));
    await act(async () => dispatchOpenMenu());

    const editor = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: "new file bytes" },
      });
    });
    const saveRevision = tauriEventMock.editorMenu.revision;
    await act(async () => {
      dispatchSaveMenu(saveRevision);
      dispatchSaveMenu(saveRevision);
    });
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);

    const tabs = container.querySelectorAll<HTMLButtonElement>(".document-tab-select");
    await act(async () => tabs[0]?.click());
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(true);
    await act(async () => dispatchSaveMenu(saveRevision));
    expect(invokeMock.mock.calls).not.toContainEqual(["prepare_save_as", { documentId: null }]);
    expect(invokeMock.mock.calls.filter(([command]) => command === "save_document")).toEqual([
      ["save_document", new TextEncoder().encode("new file bytes"), {
        headers: { "textora-document-id": "doc-menu-save" },
      }],
    ]);

    await act(async () => finishSave?.(descriptor));
    expect(container.querySelector(".cm-content")?.textContent).toBe("draft on the other tab");
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain("Untitled");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    await act(async () => tabs[1]?.click());
    expect(container.querySelector(".cm-content")?.textContent).toBe("new file bytes");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Saved");
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
  });

  it("does not start first save for an Untitled tab when another tab is switching in", async () => {
    await act(async () => root.render(<App />));
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    const originalRevision = tauriEventMock.editorMenu.revision;
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".document-tab-select")?.click();
      dispatchSaveMenu(originalRevision);
    });
    expect(container.querySelector(".document-tab.is-active .document-tab-title")?.textContent).toBe("Untitled");
    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(invokeMock.mock.calls.map(([command]) => command)).not.toContain("prepare_save_as");
  });

  it("refreshes the matching background tab without changing the active tab", async () => {
    let openCount = 0;
    let externalRead = false;
    invokeMock.mockImplementation(async (cmd: string, args?: { id?: string }) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        openCount += 1;
        const id = `doc-${openCount}`;
        return {
          id,
          path: `/tmp/${id}.txt`,
          displayName: `${id}.txt`,
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: id },
          readOnly: false,
        };
      }
      if (cmd === "prepare_external_reload") {
        externalRead = true;
        return {
          kind: "content",
          descriptor: {
            id: "doc-1",
            path: "/tmp/doc-1.txt",
            displayName: "doc-1.txt",
            byteCount: 8,
            encoding: { utf8: { bom: false } },
            lineEnding: "lf",
            fingerprint: { sizeBytes: 8, sha256: "changed" },
            readOnly: false,
          },
        };
      }
      if (cmd === "read_document_content") {
        const text = externalRead && args?.id === "doc-1" ? "updated 1" : args?.id;
        return new TextEncoder().encode(text).buffer;
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-2.txt",
    );

    await emitExternalChange({ documentId: "doc-1", kind: "content" });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-2.txt",
    );
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".cm-content")?.textContent).toContain("updated 1");
    });
  });

  it("updates readonly metadata on a background tab without changing the active tab", async () => {
    let openCount = 0;
    invokeMock.mockImplementation(async (cmd: string, args?: { id?: string }) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        openCount += 1;
        const id = `doc-${openCount}`;
        return {
          id,
          path: `/tmp/${id}.txt`,
          displayName: `${id}.txt`,
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: id },
          readOnly: false,
        };
      }
      if (cmd === "prepare_external_reload") {
        expect(args).toEqual({ id: "doc-1" });
        return {
          kind: "metadata",
          descriptor: {
            id: "doc-1",
            path: "/tmp/doc-1.txt",
            displayName: "doc-1.txt",
            byteCount: 5,
            encoding: { utf8: { bom: false } },
            lineEnding: "lf",
            fingerprint: { sizeBytes: 5, sha256: "doc-1" },
            readOnly: true,
          },
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(args?.id ?? "").buffer;
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchOpenMenu();
    });

    await emitExternalChange({ documentId: "doc-1", kind: "metadata" });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-2.txt",
    );
    expect(container.querySelector(".readonly-badge")).toBeNull();

    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-1.txt",
    );
    expect(container.querySelector(".readonly-badge")?.textContent).toContain(
      "Read-only",
    );
  });

  it("refreshes every associated tab on focus and updates a changed background tab", async () => {
    let openCount = 0;
    invokeMock.mockImplementation(async (cmd: string, args?: { id?: string }) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        openCount += 1;
        const id = `doc-${openCount}`;
        return {
          id,
          path: `/tmp/${id}.txt`,
          displayName: `${id}.txt`,
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: id },
          readOnly: false,
        };
      }
      if (cmd === "refresh_external_document") {
        if (args?.id === "doc-1") {
          return { documentId: "doc-1", kind: "content" };
        }
        return null;
      }
      if (cmd === "prepare_external_reload") {
        return {
          kind: "content",
          descriptor: {
            id: "doc-1",
            path: "/tmp/doc-1.txt",
            displayName: "doc-1.txt",
            byteCount: 13,
            encoding: { utf8: { bom: false } },
            lineEnding: "lf",
            fingerprint: { sizeBytes: 13, sha256: "changed" },
            readOnly: false,
          },
        };
      }
      if (cmd === "read_document_content") {
        const text = args?.id === "doc-1" ? "focus update\n" : args?.id;
        return new TextEncoder().encode(text).buffer;
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchOpenMenu();
    });

    await emitWindowFocus();
    await vi.waitFor(() => {
      expect(
        invokeMock.mock.calls.filter((call) => call[0] === "refresh_external_document"),
      ).toHaveLength(2);
    });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-2.txt",
    );

    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".cm-content")?.textContent).toContain(
        "focus update",
      );
    });
  });

  it("routes a focused refresh for a dirty background tab into conflict", async () => {
    let openCount = 0;
    invokeMock.mockImplementation(async (cmd: string, args?: { id?: string }) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        openCount += 1;
        const id = `doc-${openCount}`;
        return {
          id,
          path: `/tmp/${id}.txt`,
          displayName: `${id}.txt`,
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: id },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(args?.id ?? "").buffer;
      }
      if (cmd === "refresh_external_document") {
        return args?.id === "doc-1"
          ? { documentId: "doc-1", kind: "content" }
          : null;
      }
      if (cmd === "prepare_external_conflict") return true;
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    await act(async () => editContent("dirty from focus"));
    await act(async () => {
      dispatchOpenMenu();
    });

    await emitWindowFocus();
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-2.txt",
    );
    expect(container.querySelector(".notice-conflict")).toBeNull();

    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    expect(container.querySelector(".cm-content")?.textContent).toContain(
      "dirty from focus",
    );
    expect(container.querySelector(".notice-conflict")).not.toBeNull();
  });

  it("binds an external conflict to a dirty background tab", async () => {
    let openCount = 0;
    invokeMock.mockImplementation(async (cmd: string, args?: { id?: string }) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        openCount += 1;
        const id = `doc-${openCount}`;
        return {
          id,
          path: `/tmp/${id}.txt`,
          displayName: `${id}.txt`,
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: id },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(args?.id ?? "").buffer;
      }
      if (cmd === "prepare_external_conflict") return true;
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    await act(async () => editContent("dirty doc one"));
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[2]?.click();
    });

    await emitExternalChange({ documentId: "doc-1", kind: "content" });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "doc-2.txt",
    );
    expect(container.querySelector(".notice-conflict")).toBeNull();

    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    expect(container.querySelector(".cm-content")?.textContent).toContain("dirty doc one");
    expect(container.querySelector(".notice-conflict")).not.toBeNull();
  });

  it("closes clean tabs and creates a fresh Untitled after the last tab closes", async () => {
    await act(async () => {
      root.render(<App />);
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-close")[1]?.click();
    });
    expect(tabTitles()).toEqual(["Untitled"]);

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".document-tab-close")?.click();
    });
    expect(tabTitles()).toEqual(["Untitled 3"]);
    expect(container.querySelector(".cm-content")?.textContent ?? "").toBe("");
  });

  it("asks before closing a dirty tab and discards only that tab", async () => {
    await act(async () => {
      root.render(<App />);
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    await act(async () => editContent("dirty second"));
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-close")[1]?.click();
    });
    expect(container.querySelector(".confirm-dialog")?.textContent).toContain(
      "Untitled 2",
    );

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-cancel")?.click();
    });
    expect(tabTitles()).toEqual(["Untitled", "Untitled 2"]);

    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-close")[1]?.click();
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-discard")?.click();
    });
    expect(tabTitles()).toEqual(["Untitled"]);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "close_document"),
    ).toBe(false);
  });

  it("locks tab switching while the Save As modal is open", async () => {
    await act(async () => {
      root.render(<App />);
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    expect(tabTitles()).toEqual(["Untitled", "Untitled 2"]);

    await act(async () => {
      dispatchSaveMenu();
    });
    expect(container.querySelector('[aria-label="Save file as"]')).not.toBeNull();
    expect(container.querySelector<HTMLButtonElement>(".new-tab-button")?.disabled).toBe(
      true,
    );

    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    expect(
      container
        .querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]
        ?.getAttribute("aria-current"),
    ).toBe("page");
  });

  it("tracks the detected language per tab without leaking across switches", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-ts",
          path: "/tmp/app.tsx",
          displayName: "app.tsx",
          byteCount: 0,
          encoding: "utf8",
          lineEnding: "lf",
          fingerprint: { sizeBytes: 0, sha256: "zero" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("").buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });

    expect(tabTitles()).toEqual(["Untitled", "app.tsx"]);
    expect(container.querySelector(".statusbar-language")?.textContent).toBe("TypeScript");

    // 切到初始 Untitled 标签：状态栏退化为普通文本，且不影响 app.tsx 的识别。
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    expect(container.querySelector(".statusbar-language")?.textContent).toBe("Plain Text");

    // 切回 .tsx 标签：语言跟随活动标签恢复，证明高亮按标签隔离。
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    expect(container.querySelector(".statusbar-language")?.textContent).toBe("TypeScript");
  });

  it("shows a closed Mermaid preview toggle for Mermaid documents", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-mermaid",
          path: "/tmp/diagram.mmd",
          displayName: "diagram.mmd",
          byteCount: 20,
          encoding: "utf8",
          lineEnding: "lf",
          fingerprint: { sizeBytes: 20, sha256: "mermaid" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("flowchart TD\nA-->B").buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });

    expect(tabTitles()).toEqual(["Untitled", "diagram.mmd"]);
    expect(container.querySelector(".statusbar-language")?.textContent).toBe("Mermaid");
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: false,
      previewChecked: false,
      wysiwygChecked: false,
    });
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(false);
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    expect(container.querySelector(".mermaid-preview-pane")).toBeNull();
  });
});

describe("App save entry", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function openEditAndSave() {
    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });

    const editable = container.querySelector<HTMLElement>(".cm-content");
    await act(async () => {
      if (editable !== null) {
        editable.textContent = "Hello edited";
        editable.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            inputType: "insertText",
            data: " edited",
          }),
        );
      }
      await Promise.resolve();
    });
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(true);

    await act(async () => {
      dispatchSaveMenu();
    });
  }

  it("allows a fresh untitled document to enter first save", async () => {
    await act(async () => {
      root.render(<App />);
    });
    expect(container.querySelector(".save-button")).toBeNull();
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(true);

    const revision = tauriEventMock.editorMenu.revision;
    await act(async () => {
      dispatchSaveMenu(revision);
      dispatchSaveMenu(revision);
    });
    expect(container.querySelector(".save-as-dialog")).not.toBeNull();
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    expect(invokeMock.mock.calls.filter(([command]) => command === "prepare_save_as")).toEqual([
      ["prepare_save_as", { documentId: null }],
    ]);
  });

  it("cancels first save while the target preview is pending", async () => {
    const preview = { exists: false, isCurrentPath: false, occupiedTabId: null };
    let finishPreview: ((value: typeof preview) => void) | undefined;
    const pendingPreview = new Promise<typeof preview>((resolve) => {
      finishPreview = resolve;
    });
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation((command: string, ...args: unknown[]) => {
      if (command === "prepare_save_as") {
        return Promise.resolve({
          fileName: "Untitled",
          directory: { id: "grant-first-save", displayName: "Temporary folder" },
        });
      }
      if (command === "preview_save_target") return pendingPreview;
      return baseInvoke(command, ...args);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchSaveMenu());
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")?.click();
    });
    expect(invokeMock.mock.calls.map(([command]) => command)).toContain("preview_save_target");
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(container.querySelector(".save-as-dialog")).toBeNull();
    await act(async () => finishPreview?.(preview));
    expect(invokeMock.mock.calls.map(([command]) => command)).not.toContain("save_document_as_at");
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(true);
  });

  it("keeps save disabled right after opening a clean file", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    expect(tauriEventMock.editorMenu.openAvailable).toBe(true);
    await act(async () => dispatchSaveMenu());
    expect(invokeMock.mock.calls.map(([command]) => command)).not.toContain("save_document");
  });

  it("disables open and save while an open is pending", async () => {
    let resolveSelection: ((descriptor: null) => void) | undefined;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "health_check") {
        return Promise.resolve({ service: "document-core", version: "0.1.0" });
      }
      if (cmd === "select_and_open_document") {
        return new Promise<null>((resolve) => {
          resolveSelection = resolve;
        });
      }
      return Promise.reject(new Error(`unexpected invoke ${cmd}`));
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });

    expect(tauriEventMock.editorMenu.openAvailable).toBe(false);
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    expect(tauriEventMock.editorMenu.saveAsAvailable).toBe(false);

    await act(async () => {
      resolveSelection?.(null);
    });
  });

  it("removes the window Save As button and keeps Save As disabled for an Untitled tab", async () => {
    await act(async () => {
      root.render(<App />);
    });
    expect(container.querySelector(".save-as-button")).toBeNull();
    expect(tauriEventMock.editorMenu.saveAsAvailable).toBe(false);
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(true);
    await act(async () => dispatchSaveAsMenu());
    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(invokeMock.mock.calls.map(([command]) => command)).not.toContain("prepare_save_as");
    // ⌘S 仍把 Untitled 送入首次保存面板。
    await act(async () => dispatchSaveMenu());
    expect(container.querySelector(".save-as-dialog")).not.toBeNull();
    expect(invokeMock.mock.calls).toContainEqual(["prepare_save_as", { documentId: null }]);
  });

  it("opens a single Save As panel from the menu with the current file name and directory", async () => {
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation((command: string, ...args: unknown[]) => {
      if (command === "prepare_save_as") {
        return Promise.resolve({
          fileName: "notes.txt",
          directory: { id: "grant-notes", displayName: "tmp" },
        });
      }
      return baseInvoke(command, ...args);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    expect(container.querySelector(".save-as-button")).toBeNull();
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    expect(tauriEventMock.editorMenu.saveAsAvailable).toBe(true);

    const revision = tauriEventMock.editorMenu.revision;
    await act(async () => {
      dispatchSaveAsMenu(revision);
      dispatchSaveAsMenu(revision);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelectorAll(".save-as-dialog")).toHaveLength(1);
    expect(tauriEventMock.editorMenu.saveAsAvailable).toBe(false);
    expect(invokeMock.mock.calls.filter(([command]) => command === "prepare_save_as")).toEqual([
      ["prepare_save_as", { documentId: "doc-9" }],
    ]);
    const chooser = container.querySelector(".save-as-dialog");
    expect(chooser?.querySelector<HTMLInputElement>('input[type="text"]')?.value).toBe("notes.txt");
    expect(chooser?.textContent).toContain("tmp");
    // 干净文件上 ⇧⌘S 只打开面板，不触发普通保存写盘。
    expect(invokeMock.mock.calls.map(([command]) => command)).not.toContain("save_document");
  });

  it("keeps Save As available for a read-only source and opens the panel from the menu", async () => {
    const descriptor = {
      id: "doc-readonly",
      path: "/tmp/locked.md",
      displayName: "locked.md",
      byteCount: 5,
      encoding: { utf8: { bom: false } },
      lineEnding: "lf",
      fingerprint: { sizeBytes: 5, sha256: "ro" },
      readOnly: true,
    };
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation((command: string, ...args: unknown[]) => {
      if (command === "select_and_open_document") return Promise.resolve(descriptor);
      if (command === "read_document_content") {
        return Promise.resolve(new TextEncoder().encode("Hello").buffer);
      }
      return baseInvoke(command, ...args);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    expect(tauriEventMock.editorMenu.saveAsAvailable).toBe(true);
    await act(async () => dispatchSaveAsMenu());
    expect(container.querySelector(".save-as-dialog")).not.toBeNull();
    expect(invokeMock.mock.calls).toContainEqual([
      "prepare_save_as",
      { documentId: "doc-readonly" },
    ]);
  });

  it("ignores duplicate and stale Save As menu events across tabs", async () => {
    let openCount = 0;
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation((command: string, ...args: unknown[]) => {
      if (command === "select_and_open_document") {
        openCount += 1;
        const id = `doc-save-as-${openCount}`;
        return Promise.resolve({
          id,
          path: `/tmp/${id}.txt`,
          displayName: `${id}.txt`,
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: id },
          readOnly: false,
        });
      }
      return baseInvoke(command, ...args);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await act(async () => dispatchOpenMenu());
    const tabs = () => container.querySelectorAll<HTMLButtonElement>(".document-tab-select");
    expect(tabs()).toHaveLength(3);

    const saveAsRevision = tauriEventMock.editorMenu.revision;
    await act(async () => {
      dispatchSaveAsMenu(saveAsRevision);
      dispatchSaveAsMenu(saveAsRevision);
    });
    expect(container.querySelectorAll(".save-as-dialog")).toHaveLength(1);
    expect(tauriEventMock.editorMenu.saveAsAvailable).toBe(false);
    expect(invokeMock.mock.calls.filter(([command]) => command === "prepare_save_as")).toEqual([
      ["prepare_save_as", { documentId: "doc-save-as-2" }],
    ]);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(tauriEventMock.editorMenu.saveAsAvailable).toBe(true);

    // 切到另一个已关联文件的标签后，旧版本事件不得为该标签打开面板。
    await act(async () => tabs()[1]?.click());
    expect(tauriEventMock.editorMenu.saveAsAvailable).toBe(true);
    expect(tauriEventMock.editorMenu.revision).not.toBe(saveAsRevision);
    await act(async () => dispatchSaveAsMenu(saveAsRevision));
    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(invokeMock.mock.calls.filter(([command]) => command === "prepare_save_as")).toHaveLength(1);

    // 当前版本事件才为活动标签打开面板。
    await act(async () => dispatchSaveAsMenu());
    expect(container.querySelector(".save-as-dialog")).not.toBeNull();
    expect(invokeMock.mock.calls.filter(([command]) => command === "prepare_save_as")).toEqual([
      ["prepare_save_as", { documentId: "doc-save-as-2" }],
      ["prepare_save_as", { documentId: "doc-save-as-1" }],
    ]);
  });

  it("save-as shows the inline target, uses bottom-right format, and associates the new target", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-1",
          path: "/tmp/notes.txt",
          displayName: "notes.txt",
          byteCount: 5,
          encoding: "gbk",
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "deadbeef" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "notes.txt",
          directory: { id: "grant-default", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: false, isCurrentPath: false };
      }
      if (cmd === "save_document_as_at") {
        return {
          id: "doc-1",
          path: "/tmp/copy.txt",
          displayName: "copy.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "crlf",
          fingerprint: { sizeBytes: 5, sha256: "new" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".format-settings-summary")?.click();
    });
    const formatSelects = container.querySelectorAll<HTMLSelectElement>(
      ".format-settings-popover select",
    );
    await act(async () => {
      const encodingSetter = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )?.set;
      encodingSetter?.call(formatSelects[0], "utf8");
      formatSelects[0]?.dispatchEvent(new Event("change", { bubbles: true }));
      encodingSetter?.call(formatSelects[1], "crlf");
      formatSelects[1]?.dispatchEvent(new Event("change", { bubbles: true }));
      container
        .querySelector<HTMLButtonElement>(".format-settings-popover .confirm-save")
        ?.click();
    });

    await act(async () => {
      dispatchSaveAsMenu();
    });

    const chooser = container.querySelector(".save-as-dialog");
    expect(chooser).not.toBeNull();
    expect(container.querySelector('[aria-label="Save file as"]')).not.toBeNull();
    expect(chooser?.textContent).toContain("file name and save location");
    expect(chooser?.textContent).toContain("tmp");
    expect(chooser?.textContent).toContain("UTF-8");
    expect(chooser?.textContent).toContain("CRLF");

    const fileName = chooser?.querySelector<HTMLInputElement>('input[type="text"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(fileName, "copy.txt");
      fileName?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      chooser?.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain("copy.txt");
    expect(container.querySelector(".statusbar")?.textContent).toContain("UTF-8");
    expect(container.querySelector(".statusbar")?.textContent).toContain("CRLF");
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "save_document_as_at"),
    ).toBe(true);
    const saveCall = invokeMock.mock.calls.find(
      (call) => call[0] === "save_document_as_at",
    );
    expect(saveCall?.[2]).toEqual({
      headers: {
        "textora-directory-id": "grant-default",
        "textora-file-name": "copy.txt",
        "textora-target-decision": "create",
        "textora-encoding": "utf8",
        "textora-line-ending": "crlf",
        "textora-document-id": "doc-1",
      },
    });
    // 对话框已关闭。
    expect(container.querySelector(".save-as-dialog")).toBeNull();
  });

  it("cancels the whole save-as when directory selection is cancelled", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      if (cmd === "pick_save_directory") return null;
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchSaveMenu();
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-location-button")
        ?.click();
    });

    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "Untitled",
    );
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "preview_save_target"),
    ).toBe(false);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "save_document_as_at"),
    ).toBe(false);
  });

  it("treats Escape as cancelling the inline save-as", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchSaveMenu();
    });
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });

    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "save_document_as_at"),
    ).toBe(false);
  });

  it("asks before replacing an existing different target", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-replace",
          path: "/tmp/notes.txt",
          displayName: "notes.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "notes.txt",
          directory: { id: "grant-replace", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: true, isCurrentPath: false };
      }
      if (cmd === "save_document_as_at") {
        return {
          id: "doc-replace",
          path: "/tmp/existing.txt",
          displayName: "existing.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "new" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchSaveAsMenu();
    });
    const input = container.querySelector<HTMLInputElement>(
      '.save-as-dialog input[type="text"]',
    );
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(input, "existing.txt");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.click();
    });

    expect(container.querySelector(".save-as-replace-warning")).not.toBeNull();
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "save_document_as_at"),
    ).toBe(false);

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-replace")
        ?.click();
    });
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "save_document_as_at"),
    ).toHaveLength(1);
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "existing.txt",
    );
  });

  it("rejects save-as when the target is already open in another tab", async () => {
    let openCount = 0;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        openCount += 1;
        const isFirst = openCount === 1;
        return {
          id: isFirst ? "doc-notes" : "doc-other",
          path: isFirst ? "/tmp/notes.txt" : "/tmp/other.txt",
          displayName: isFirst ? "notes.txt" : "other.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: isFirst ? "notes" : "other" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "other.txt",
          directory: { id: "grant-other", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        expect(args).toMatchObject({
          currentTabId: "tab-3",
          knownDocuments: [
            { tabId: "tab-2", path: "/tmp/notes.txt" },
            { tabId: "tab-3", path: "/tmp/other.txt" },
          ],
        });
        return {
          exists: true,
          isCurrentPath: false,
          occupiedTabId: "tab-2",
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchSaveAsMenu();
    });

    const chooser = container.querySelector(".save-as-dialog");
    const fileName = chooser?.querySelector<HTMLInputElement>('input[type="text"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(fileName, "notes.txt");
      fileName?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      chooser?.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(container.querySelector(".save-as-validation")?.textContent).toContain(
      "already open in another tab",
    );
    expect(container.querySelector(".save-as-replace-warning")).toBeNull();
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "save_document_as_at"),
    ).toBe(false);
  });

  it("skips replacement confirmation for the current original path", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-current",
          path: "/tmp/notes.txt",
          displayName: "notes.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "notes.txt",
          directory: { id: "grant-current", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: true, isCurrentPath: true };
      }
      if (cmd === "save_document_as_at") {
        return {
          id: "doc-current",
          path: "/tmp/notes.txt",
          displayName: "notes.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "new" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchSaveAsMenu();
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.click();
    });

    expect(container.querySelector(".save-as-replace-warning")).toBeNull();
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "save_document_as_at"),
    ).toHaveLength(1);
  });

  it("keeps the panel retryable when the target changes after confirmation", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-race",
          path: "/tmp/race.txt",
          displayName: "race.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "copy.txt",
          directory: { id: "grant-race", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: false, isCurrentPath: false };
      }
      if (cmd === "save_document_as_at") {
        throw { code: "save-conflict", message: "appeared" };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchSaveAsMenu();
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.click();
    });

    expect(container.querySelector(".save-as-dialog")).not.toBeNull();
    expect(container.querySelector(".save-as-validation")?.textContent).toContain(
      "changed on disk",
    );
    expect(
      container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.disabled,
    ).toBe(false);
  });

  it("routes a missing current target into the existing missing-file flow", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-missing-save-as",
          path: "/tmp/missing.txt",
          displayName: "missing.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "missing.txt",
          directory: { id: "grant-missing", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: true, isCurrentPath: true };
      }
      if (cmd === "save_document_as_at") {
        throw {
          code: "save-conflict-target-missing",
          message: "missing",
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchSaveAsMenu();
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.click();
    });

    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(
      container.querySelector('[aria-label="File missing on disk"]'),
    ).not.toBeNull();
  });

  it("keeps reload failure details while leaving the conflict actionable", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw {
          code: "save-conflict-content-changed",
          message: "conflict",
        };
      }
      if (cmd === "reload_from_conflict") {
        throw { code: "file-too-large", message: "too large" };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await openEditAndSave();
    const reload = container.querySelector<HTMLButtonElement>(
      ".notice-action-primary",
    );
    expect(reload).not.toBeNull();
    await act(async () => {
      reload?.click();
    });

    expect(container.querySelector(".notice-conflict-error")?.textContent).toContain(
      "larger than 50 MB",
    );
    expect(
      container.querySelector<HTMLButtonElement>(".notice-action-primary")?.disabled,
    ).toBe(false);
    expect(container.querySelector(".notice-conflict")).not.toBeNull();
  });

  it("commits a successfully reloaded disk snapshot", async () => {
    let contentReads = 0;
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        contentReads += 1;
        return new TextEncoder()
          .encode(contentReads === 1 ? "Hello" : "Disk version")
          .buffer;
      }
      if (cmd === "save_document") {
        throw {
          code: "save-conflict-content-changed",
          message: "conflict",
        };
      }
      if (cmd === "reload_from_conflict") {
        return {
          id: "doc-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 12,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 12, sha256: "disk" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await openEditAndSave();
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".notice-action-primary")
        ?.click();
    });

    expect(container.querySelector(".cm-content")?.textContent).toContain(
      "Disk version",
    );
    expect(container.querySelector(".notice-conflict")).toBeNull();
    expect(container.querySelector(".statusbar")?.textContent).toContain("Saved");
  });

  it("commits a successful force overwrite and clears the conflict", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw {
          code: "save-conflict-content-changed",
          message: "conflict",
        };
      }
      if (cmd === "force_overwrite") {
        return {
          id: "doc-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 12,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 12, sha256: "overwritten" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await openEditAndSave();
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".notice-action-danger")
        ?.click();
    });

    expect(
      invokeMock.mock.calls.find((call) => call[0] === "force_overwrite"),
    ).toEqual(["force_overwrite", { id: "doc-conflict" }]);
    expect(container.querySelector(".notice-conflict")).toBeNull();
    expect(container.querySelector(".statusbar")?.textContent).toContain("Saved");
    const editor = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => { expect(undo(editor)).toBe(true); });
    expect(editor.state.doc.toString()).toBe("Hello");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    await act(async () => { expect(redo(editor)).toBe(true); });
    expect(container.querySelector(".statusbar")?.textContent).toContain("Saved");
  });

  it("keeps a failed force overwrite actionable with its stable error", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw {
          code: "save-conflict-content-changed",
          message: "conflict",
        };
      }
      if (cmd === "force_overwrite") {
        throw { code: "read-only", message: "read only" };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await openEditAndSave();
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".notice-action-danger")
        ?.click();
    });

    expect(container.querySelector(".notice-conflict-error")?.textContent).toContain(
      "read-only",
    );
    expect(container.querySelector(".notice-conflict")).not.toBeNull();
    for (const action of container.querySelectorAll<HTMLButtonElement>(
      ".notice-action",
    )) {
      expect(action.disabled).toBe(false);
    }
  });

  it("serializes all conflict actions while force overwrite is pending", async () => {
    let resolveOverwrite:
      | ((descriptor: {
          id: string;
          path: string;
          displayName: string;
          byteCount: number;
          encoding: { utf8: { bom: boolean } };
          lineEnding: string;
          fingerprint: { sizeBytes: number; sha256: string };
          readOnly: boolean;
        }) => void)
      | undefined;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "health_check") {
        return Promise.resolve({ service: "document-core", version: "0.1.0" });
      }
      if (cmd === "select_and_open_document") {
        return Promise.resolve({
          id: "doc-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        });
      }
      if (cmd === "read_document_content") {
        return Promise.resolve(new TextEncoder().encode("Hello").buffer);
      }
      if (cmd === "save_document") {
        return Promise.reject({
          code: "save-conflict-content-changed",
          message: "conflict",
        });
      }
      if (cmd === "force_overwrite") {
        return new Promise((resolve) => {
          resolveOverwrite = resolve;
        });
      }
      return Promise.reject(new Error(`unexpected invoke ${cmd}`));
    });

    await openEditAndSave();
    const overwrite = container.querySelector<HTMLButtonElement>(
      ".notice-action-danger",
    );
    await act(async () => {
      overwrite?.click();
    });

    const actions =
      container.querySelectorAll<HTMLButtonElement>(".notice-action");
    for (const action of actions) {
      expect(action.disabled).toBe(true);
      action.click();
    }
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "force_overwrite"),
    ).toHaveLength(1);
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "cancel_conflict"),
    ).toHaveLength(0);
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "reload_from_conflict"),
    ).toHaveLength(0);

    await act(async () => {
      resolveOverwrite?.({
        id: "doc-conflict",
        path: "/tmp/conflict.txt",
        displayName: "conflict.txt",
        byteCount: 12,
        encoding: { utf8: { bom: false } },
        lineEnding: "lf",
        fingerprint: { sizeBytes: 12, sha256: "overwritten" },
        readOnly: false,
      });
    });
    expect(container.querySelector(".notice-conflict")).toBeNull();
  });

  it("serializes conflict actions while cancellation is pending", async () => {
    let resolveCancel: (() => void) | undefined;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "health_check") {
        return Promise.resolve({ service: "document-core", version: "0.1.0" });
      }
      if (cmd === "select_and_open_document") {
        return Promise.resolve({
          id: "doc-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        });
      }
      if (cmd === "read_document_content") {
        return Promise.resolve(new TextEncoder().encode("Hello").buffer);
      }
      if (cmd === "save_document") {
        return Promise.reject({
          code: "save-conflict-content-changed",
          message: "conflict",
        });
      }
      if (cmd === "cancel_conflict") {
        return new Promise<void>((resolve) => {
          resolveCancel = resolve;
        });
      }
      if (cmd === "reload_from_conflict") {
        return Promise.reject(new Error("reload must stay disabled"));
      }
      return Promise.reject(new Error(`unexpected invoke ${cmd}`));
    });

    await openEditAndSave();
    const actions = container.querySelectorAll<HTMLButtonElement>(".notice-action");
    await act(async () => {
      actions[0]?.click();
    });

    expect(actions[0]?.disabled).toBe(true);
    expect(actions[1]?.disabled).toBe(true);
    actions[1]?.click();
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "reload_from_conflict"),
    ).toHaveLength(0);

    await act(async () => {
      resolveCancel?.();
    });
    expect(container.querySelector(".notice-conflict")).toBeNull();
  });

  it("treats Escape as cancelling a content conflict", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw {
          code: "save-conflict-content-changed",
          message: "conflict",
        };
      }
      if (cmd === "cancel_conflict") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await openEditAndSave();
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });

    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "cancel_conflict"),
    ).toHaveLength(1);
    expect(container.querySelector(".notice-conflict")).toBeNull();
  });

  it("skips focus checks for Untitled and while an open is pending", async () => {
    let resolveSelection: ((descriptor: null) => void) | undefined;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "health_check") {
        return Promise.resolve({ service: "document-core", version: "0.1.0" });
      }
      if (cmd === "select_and_open_document") {
        return new Promise<null>((resolve) => {
          resolveSelection = resolve;
        });
      }
      if (cmd === "refresh_external_document") {
        return Promise.reject(
          new Error("external refresh must not run in this state"),
        );
      }
      return Promise.reject(new Error(`unexpected invoke ${cmd}`));
    });

    await act(async () => root.render(<App />));
    await emitWindowFocus();
    await act(async () => {
      dispatchOpenMenu();
    });
    await emitWindowFocus();
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "refresh_external_document"),
    ).toHaveLength(0);

    await act(async () => {
      resolveSelection?.(null);
    });
  });

  it("keeps the session on an existence-check error and retries on next focus", async () => {
    let checkCount = 0;
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-retry",
          path: "/tmp/retry.txt",
          displayName: "retry.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "refresh_external_document") {
        return { documentId: "doc-retry", kind: "missing" };
      }
      if (cmd === "check_target_exists") {
        checkCount += 1;
        if (checkCount === 1) {
          throw { code: "read-failed", message: "permission denied" };
        }
        return false;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await emitWindowFocus();
    await vi.waitFor(() => expect(checkCount).toBe(1));
    expect(container.querySelector('[aria-label="File missing on disk"]')).toBeNull();
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "retry.txt",
    );

    await emitWindowFocus();
    await vi.waitFor(() => {
      expect(
        container.querySelector('[aria-label="File missing on disk"]'),
      ).not.toBeNull();
    });
    expect(checkCount).toBe(2);
  });

  it("deduplicates focus refreshes while one is already running", async () => {
    let resolveRefresh: ((change: null) => void) | undefined;
    invokeMock.mockImplementation(
      (cmd: string, args?: { id?: string }) => {
        if (cmd === "health_check") {
          return Promise.resolve({ service: "document-core", version: "0.1.0" });
        }
        if (cmd === "select_and_open_document") {
          return Promise.resolve({
            id: "doc-focus",
            path: "/tmp/focus.txt",
            displayName: "focus.txt",
            byteCount: 1,
            encoding: { utf8: { bom: false } },
            lineEnding: "lf",
            fingerprint: { sizeBytes: 1, sha256: "focus" },
            readOnly: false,
          });
        }
        if (cmd === "read_document_content") {
          return Promise.resolve(new TextEncoder().encode(args?.id).buffer);
        }
        if (cmd === "refresh_external_document") {
          return new Promise<null>((resolve) => {
            resolveRefresh = resolve;
          });
        }
        return Promise.reject(new Error(`unexpected invoke ${cmd}`));
      },
    );

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await emitWindowFocus();
    await emitWindowFocus();
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "refresh_external_document"),
    ).toHaveLength(1);

    await act(async () => {
      resolveRefresh?.(null);
      await Promise.resolve();
    });
    expect(container.querySelector('[aria-label="File missing on disk"]')).toBeNull();
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "focus.txt",
    );
  });

  it("treats Escape on a missing-file prompt as keeping the content", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-missing",
          path: "/tmp/missing.txt",
          displayName: "missing.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "refresh_external_document") {
        return { documentId: "doc-missing", kind: "missing" };
      }
      if (cmd === "check_target_exists") {
        return false;
      }
      if (cmd === "close_document") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await emitWindowFocus();
    await vi.waitFor(() => {
      expect(
        container.querySelector('[aria-label="File missing on disk"]'),
      ).not.toBeNull();
    });

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      await Promise.resolve();
    });

    expect(
      invokeMock.mock.calls.find((call) => call[0] === "close_document"),
    ).toEqual(["close_document", { id: "doc-missing" }]);
    expect(container.querySelector('[aria-label="File missing on disk"]')).toBeNull();
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "missing.txt",
    );
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );

    await act(async () => {
      dispatchSaveMenu();
    });
    expect(container.querySelector(".save-as-dialog")).not.toBeNull();
  });

  it("keeps the missing prompt on close failure and discards only after success", async () => {
    let closeAttempts = 0;
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-missing",
          path: "/tmp/missing.txt",
          displayName: "missing.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "refresh_external_document") {
        return { documentId: "doc-missing", kind: "missing" };
      }
      if (cmd === "check_target_exists") {
        return false;
      }
      if (cmd === "close_document") {
        closeAttempts += 1;
        if (closeAttempts === 1) {
          throw { code: "unknown-document", message: "stale" };
        }
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await emitWindowFocus();
    await vi.waitFor(() => {
      expect(
        container.querySelector('[aria-label="File missing on disk"]'),
      ).not.toBeNull();
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-cancel")?.click();
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "could not be detached",
    );
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "missing.txt",
    );
    expect(
      container.querySelector<HTMLButtonElement>(".confirm-discard")?.disabled,
    ).toBe(false);

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-discard")?.click();
    });
    expect(container.querySelector('[aria-label="File missing on disk"]')).toBeNull();
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "Untitled",
    );
  });

  it("routes a normal save missing conflict to the same safe prompt", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-missing",
          path: "/tmp/missing.txt",
          displayName: "missing.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw {
          code: "save-conflict-target-missing",
          message: "missing",
        };
      }
      if (cmd === "close_document") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await openEditAndSave();
    expect(
      container.querySelector('[aria-label="File missing on disk"]'),
    ).not.toBeNull();
    expect(
      container
        .querySelector<HTMLElement>(".cm-content")
        ?.getAttribute("contenteditable"),
    ).toBe("false");

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-cancel")?.click();
    });
    expect(container.querySelector('[aria-label="File missing on disk"]')).toBeNull();
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
  });

  it("re-detects the language from the new path after saving as a different extension", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "Untitled",
          directory: { id: "grant-default", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: false, isCurrentPath: false };
      }
      if (cmd === "save_document_as_at") {
        return {
          id: "untitled-1",
          path: "/tmp/saved.ts",
          displayName: "saved.ts",
          byteCount: 0,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 0, sha256: "new" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    expect(container.querySelector(".statusbar-language")?.textContent).toBe("Plain Text");

    await act(async () => {
      dispatchSaveMenu();
    });
    const chooser = container.querySelector(".save-as-dialog");
    const fileName = chooser?.querySelector<HTMLInputElement>('input[type="text"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(fileName, "saved.ts");
      fileName?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      chooser?.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "saved.ts",
    );
    expect(container.querySelector(".statusbar-language")?.textContent).toBe("TypeScript");
  });
});

describe("App Markdown preview", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("keeps the View mode items disabled for non-Markdown documents", async () => {
    await act(async () => root.render(<App />));

    expect(tauriEventMock.editorMenu.viewMode.previewAvailable).toBe(false);

    await act(async () => {
      dispatchOpenMenu();
    });

    await vi.waitFor(() => {
      expect(container.querySelector(".statusbar-language")?.textContent).toBe(
        "Plain Text",
      );
    });
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: false,
      wysiwygAvailable: false,
      previewChecked: false,
      wysiwygChecked: false,
    });
    // 菜单变灰前迟到或重复的点击仍会到达前端：React 门禁不得为非 Markdown 打开视图。
    await clickPreviewMenu();
    await clickWysiwygMenu();
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();
  });

  async function openTableMenu(target: Element | null = document.activeElement) {
    await act(async () => target?.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, button: 2,
    })));
    return document.querySelector(".wysiwyg-table-menu");
  }

  async function pressTableAction(text: string) {
    const matches = (item: HTMLButtonElement) => item.textContent?.replace(/^✓/, "") === text;
    const confirmationButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find(matches);
    const menu = confirmationButton ? null :
      document.querySelector(".wysiwyg-table-menu") ?? await openTableMenu();
    const button = confirmationButton ?? [...(menu?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find(matches);
    if (!button) throw new Error(`missing table action ${text}`);
    await act(async () => button.click());
  }

  it("confirms row deletion locally, preserves clean state on cancel, then saves only the deleted row change", async () => {
    const original = "# Title\n\n| H | B |\n| :---: | ---: |\n| one | 一 |\n| two | 二 |\n\ntail\n";
    const descriptor = { id: "row-doc", path: "/tmp/rows.md", displayName: "rows.md", byteCount: original.length, encoding: { utf8: { bom: false } }, lineEnding: "lf", fingerprint: { sizeBytes: original.length, sha256: "row" }, readOnly: false };
    let saved = "";
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") return { service: "document-core", version: "0.1.0" };
      if (cmd === "select_and_open_document") return descriptor;
      if (cmd === "read_document_content") return new TextEncoder().encode(original).buffer;
      if (cmd === "save_document") { saved = new TextDecoder().decode(args as Uint8Array); return { ...descriptor, fingerprint: { sizeBytes: saved.length, sha256: "saved" } }; }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await clickWysiwygMenu();
    await act(async () => container.querySelector<HTMLTextAreaElement>('[data-table-row="0"][data-table-column="1"] textarea')?.focus());
    await pressTableAction("Delete data row 1");
    expect(container.querySelector(".wysiwyg-table-row-confirm")).not.toBeNull();
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    await pressTableAction("Cancel row deletion");
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    await pressTableAction("Delete data row 1"); await pressTableAction("Confirm delete row 1");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(document.activeElement).toBe(container.querySelector('[data-table-row="0"][data-table-column="1"] textarea'));
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(true);
    await act(async () => dispatchSaveMenu());
    expect(saved).toBe(original.replace("| one | 一 |\n", ""));
    await clickPreviewMenu();
    expect(container.querySelectorAll(".markdown-preview-content tbody tr")).toHaveLength(1);
    const editable = container.querySelector<HTMLElement>(".cm-content");
    expect(editable ? EditorView.findFromDOM(editable)?.state.doc.toString() : null).toBe(saved);
  });

  it("confirms column deletion locally, preserves clean state on cancel, then saves only the column change", async () => {
    const original = "# Title\n\n| H | B |\n| :---: | ---: |\n| one | 一 |\n| two | 二 |\n\ntail\n";
    const tableBody = "| H | B |\n| :---: | ---: |\n| one | 一 |\n| two | 二 |";
    const descriptor = { id: "col-doc", path: "/tmp/columns.md", displayName: "columns.md", byteCount: original.length, encoding: { utf8: { bom: false } }, lineEnding: "lf", fingerprint: { sizeBytes: original.length, sha256: "col" }, readOnly: false };
    let saved = "";
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") return { service: "document-core", version: "0.1.0" };
      if (cmd === "select_and_open_document") return descriptor;
      if (cmd === "read_document_content") return new TextEncoder().encode(original).buffer;
      if (cmd === "save_document") { saved = new TextDecoder().decode(args as Uint8Array); return { ...descriptor, fingerprint: { sizeBytes: saved.length, sha256: "saved" } }; }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await clickWysiwygMenu();
    await act(async () => container.querySelector<HTMLTextAreaElement>('[data-table-row="0"][data-table-column="1"] textarea')?.focus());
    await pressTableAction("Delete column 2");
    expect(container.querySelector(".wysiwyg-table-column-confirm")).not.toBeNull();
    expect(container.querySelector(".wysiwyg-table-column-confirm code")?.textContent).toContain("B / 一 / 二");
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    await pressTableAction("Cancel column deletion");
    expect(container.querySelector(".wysiwyg-table-column-confirm")).toBeNull();
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    await pressTableAction("Delete column 2"); await pressTableAction("Confirm delete column 2");
    expect(container.querySelectorAll("thead th")).toHaveLength(1);
    expect(container.querySelectorAll("tbody td")).toHaveLength(2);
    expect(document.activeElement).toBe(container.querySelector('[data-table-row="0"][data-table-column="0"] textarea'));
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(true);
    await act(async () => dispatchSaveMenu());
    expect(saved).toBe(original.replace(tableBody, "| H |\n| :---: |\n| one |\n| two |"));
    await clickPreviewMenu();
    expect(container.querySelectorAll(".markdown-preview-content tbody td")).toHaveLength(2);
    const editable = container.querySelector<HTMLElement>(".cm-content");
    expect(editable ? EditorView.findFromDOM(editable)?.state.doc.toString() : null).toBe(saved);
  });

  it("creates a Markdown table, edits its focused header and saves the same table shown in Preview", async () => {
    const original = "# Before\n\nAfter";
    const descriptor = {
      id: "new-table-doc",
      path: "/tmp/new-table.md",
      displayName: "new-table.md",
      byteCount: original.length,
      encoding: { utf8: { bom: false } },
      lineEnding: "lf",
      fingerprint: { sizeBytes: original.length, sha256: "original" },
      readOnly: false,
    };
    let source = original;
    invokeMock.mockImplementation(async (command: string, args?: unknown) => {
      if (command === "health_check")
        return { service: "document-core", version: "0.1.0" };
      if (command === "select_and_open_document") return descriptor;
      if (command === "read_document_content")
        return new TextEncoder().encode(source).buffer;
      if (command === "save_document") {
        source = new TextDecoder().decode(args as Uint8Array);
        return {
          ...descriptor,
          byteCount: source.length,
          fingerprint: { sizeBytes: source.length, sha256: "saved" },
        };
      }
      throw new Error(`unexpected invoke ${command}`);
    });
    const click = async (selector: string) => {
      const target = container.querySelector<HTMLButtonElement>(selector);
      if (!target) throw new Error(`missing ${selector}`);
      await act(async () => target.click());
    };
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await clickWysiwygMenu();
    await click('[aria-label="Insert table after block 1"]');
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    await click('.wysiwyg-insert-table-form [type="submit"]');
    const header =
      container.querySelector<HTMLTextAreaElement>("table th textarea")!;
    expect(document.activeElement).toBe(header);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(header, "Name");
      header.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => dispatchSaveMenu());
    expect(source).toBe(
      "# Before\n\n|  Name|  |  |\n| --- | --- | --- |\n|  |  |  |\n\nAfter",
    );
    await clickPreviewMenu();
    expect(
      container.querySelector(".markdown-preview-content th")?.textContent,
    ).toBe("Name");
    expect(
      container.querySelectorAll(".markdown-preview-content td"),
    ).toHaveLength(3);
  });

  it("applies column alignment end to end and saves the same separator change", async () => {
    const original = "# Title\n\n| H | B |\n| :---: | --- |\n| one | 一 |\n| two | 二 |\n\ntail\n";
    const descriptor = { id: "align-doc", path: "/tmp/align.md", displayName: "align.md", byteCount: original.length, encoding: { utf8: { bom: false } }, lineEnding: "lf", fingerprint: { sizeBytes: original.length, sha256: "align" }, readOnly: false };
    let saved = "";
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") return { service: "document-core", version: "0.1.0" };
      if (cmd === "select_and_open_document") return descriptor;
      if (cmd === "read_document_content") return new TextEncoder().encode(original).buffer;
      if (cmd === "save_document") { saved = new TextDecoder().decode(args as Uint8Array); return { ...descriptor, fingerprint: { sizeBytes: saved.length, sha256: "saved" } }; }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await clickWysiwygMenu();
    await act(async () => container.querySelector<HTMLTextAreaElement>('[data-table-row="0"][data-table-column="1"] textarea')?.focus());
    const menu = await openTableMenu();
    expect(menu?.querySelector('[role="menuitemradio"][aria-label="Set column 2 alignment to default"]')?.getAttribute("aria-checked")).toBe("true");
    await pressTableAction("Align right");
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(true);
    expect(container.querySelectorAll<HTMLElement>("thead th")[1].style.textAlign).toBe("right");
    await act(async () => dispatchSaveMenu());
    expect(saved).toBe(original.replace("| :---: | --- |", "| :---: | ---: |"));
    await clickPreviewMenu();
    expect(container.querySelectorAll(".markdown-preview-content th")[1].getAttribute("style")).toBe("text-align: right");
    const editable = container.querySelector<HTMLElement>(".cm-content");
    expect(editable ? EditorView.findFromDOM(editable)?.state.doc.toString() : null).toBe(saved);
  });

  it("interleaves cell, row, column and alignment edits across modes, save and reopen without touching other fragments", async () => {
    const quote = "> 引用原样";
    const secondTable = "| 第二表 | 保留 |\n| --- | --- |\n| untouched | verbatim |";
    const original =
      "# 组合回归\n\nIntro **bold** paragraph.\n\n| 文件 | 变更 |备注|\n| :--- | ---: | --- |\n| `a\\|b.kt` | **新增** | 一 |\n|  | 空 | 二 |\n\n" +
      `${quote}\n\n${secondTable}\n\ntail 段落\n`;
    // Cell edit (escaped pipe), insert last data row, insert a 4th column
    // (canonical rebuild), then center-align only the new separator cell.
    const editedTable =
      "| 文件 | 变更 | 备注 |  |\n| :--- | ---: | --- | :---: |\n| `a\\|b.kt` | **新增** | 一 |  |\n| 中\\|文 | 空 | 二 |  |\n|  |  |  |  |";
    const savedOnce = `# 组合回归\n\nIntro **bold** paragraph.\n\n${editedTable}\n\n${quote}\n\n${secondTable}\n\ntail 段落\n`;
    let opened = original;
    let saved = "";
    const descriptorFor = (content: string) => ({
      id: "combo-doc", path: "/tmp/combo.md", displayName: "combo.md", byteCount: content.length,
      encoding: { utf8: { bom: false } }, lineEnding: "lf" as const,
      fingerprint: { sizeBytes: content.length, sha256: "combo" }, readOnly: false,
    });
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") return { service: "document-core", version: "0.1.0" };
      if (cmd === "select_and_open_document") return descriptorFor(opened);
      if (cmd === "read_document_content") return new TextEncoder().encode(opened).buffer;
      if (cmd === "save_document") {
        saved = new TextDecoder().decode(args as Uint8Array);
        opened = saved;
        return descriptorFor(saved);
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    const focusCell = async (row: number, column: number) => {
      await act(async () => container.querySelector<HTMLTextAreaElement>(`[data-table-row="${row}"][data-table-column="${column}"] textarea`)?.focus());
    };
    const cellField = (row: number, column: number) =>
      container.querySelector<HTMLTextAreaElement>(`[data-table-row="${row}"][data-table-column="${column}"] textarea`)!;

    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await clickWysiwygMenu();
    expect(container.querySelectorAll(".markdown-wysiwyg-editor table")).toHaveLength(2);

    const field = cellField(1, 0);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "中|文");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(field.value).toBe("中|文");
    await focusCell(1, 2);
    await pressTableAction("Insert row after");
    await focusCell(1, 2);
    await pressTableAction("Insert column after");
    await focusCell(1, 3);
    await pressTableAction("Align center");
    expect(container.querySelectorAll("table")[0]?.querySelectorAll("textarea")).toHaveLength(16);
    expect(container.querySelector<HTMLTextAreaElement>('[data-table-row="-1"][data-table-column="2"] textarea')?.value).toBe("备注");
    expect(cellField(1, 0).value).toBe("中|文");

    await clickPreviewMenu();
    const previewTables = container.querySelectorAll(".markdown-preview-content table");
    expect(previewTables).toHaveLength(2);
    expect(previewTables[0].querySelectorAll("th")).toHaveLength(4);
    expect(previewTables[0].querySelectorAll("tbody tr")).toHaveLength(3);
    expect(previewTables[0].querySelectorAll<HTMLElement>("th")[3].getAttribute("style")).toBe("text-align: center");
    expect(previewTables[0].querySelector("tbody code")?.textContent).toBe("a|b.kt");
    await clickWysiwygMenu();
    expect(container.querySelector<HTMLTextAreaElement>('[data-table-row="2"][data-table-column="0"] textarea')?.value).toBe("");

    await act(async () => dispatchSaveMenu());
    expect(saved).toBe(savedOnce);

    await act(async () => root.unmount());
    container.remove();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await clickWysiwygMenu();
    expect(container.querySelectorAll("table")[0]?.querySelectorAll("thead th")).toHaveLength(4);
    expect(container.querySelectorAll("table")[0]?.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    expect(cellField(1, 0).value).toBe("中|文");

    const paragraphs = container.querySelectorAll(".markdown-wysiwyg-paragraph .wysiwyg-inline-text");
    const tail = paragraphs[paragraphs.length - 1]!;
    await act(async () => {
      tail.textContent = "tail 段落 edited";
      tail.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
    await act(async () => dispatchSaveMenu());
    expect(saved).toBe(savedOnce.replace("tail 段落", "tail 段落 edited"));

    await clickWysiwygMenu();
    const editable = container.querySelector<HTMLElement>(".cm-content");
    expect(editable ? EditorView.findFromDOM(editable)?.state.doc.toString() : null).toBe(saved);
  });

  it.each([
    ["tab", false], ["mode", false], ["external", false], ["lock", false],
    ["tab", true], ["mode", true], ["external", true], ["lock", true], ["readOnly", false],
  ] as const)("protects row actions after %s (confirmation open: %s)", async (change, confirmOpen) => {
    let source = "| H |\n| --- |\n| original |";
    const descriptor = { id: "row-doc", path: "/tmp/rows.md", displayName: "rows.md", byteCount: source.length, encoding: { utf8: { bom: false } }, lineEnding: "lf", fingerprint: { sizeBytes: source.length, sha256: "row" }, readOnly: change === "readOnly" };
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") return { service: "document-core", version: "0.1.0" };
      if (cmd === "select_and_open_document") return descriptor;
      if (cmd === "read_document_content") return new TextEncoder().encode(source).buffer;
      if (cmd === "prepare_external_reload") return { kind: "content", descriptor: { ...descriptor, fingerprint: { sizeBytes: source.length, sha256: "external" } } };
      if (cmd === "refresh_external_document") return null;
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await clickWysiwygMenu();
    if (change === "readOnly") {
      expect(await openTableMenu(container.querySelector("tbody td"))).toBeNull();
      expect(container.querySelector(".wysiwyg-table-row-confirm")).toBeNull();
      expect(container.querySelectorAll("tbody tr")).toHaveLength(1); return;
    }
    await act(async () => container.querySelector<HTMLTextAreaElement>('tbody textarea')?.focus());
    const staleMenu = await openTableMenu();
    const staleDelete = [...staleMenu!.querySelectorAll<HTMLButtonElement>("button")]
      .find((item) => item.textContent === "Delete data row 1")!;
    expect(staleDelete).toBeDefined();
    if (confirmOpen) await act(async () => staleDelete.click());
    const oldConfirm = container.querySelector<HTMLButtonElement>(".wysiwyg-table-row-confirm button");
    expect(!!oldConfirm).toBe(confirmOpen);
    if (change === "tab") await act(async () => container.querySelector<HTMLButtonElement>(".new-tab-button")?.click());
    if (change === "mode") await clickPreviewMenu();
    if (change === "external") { source = source.replace("original", "external"); await emitExternalChange({ documentId: "row-doc", kind: "content" }); }
    if (change === "lock") await act(async () => dispatchSaveAsMenu());
    expect(container.querySelector(".wysiwyg-table-row-confirm")).toBeNull();
    await act(async () => oldConfirm?.click());
    if (change === "tab") await act(async () => Array.from(container.querySelectorAll<HTMLButtonElement>(".document-tab-select")).find((item) => item.textContent?.includes("rows.md"))?.click());
    if (change === "mode") await clickWysiwygMenu();
    if (change === "lock") await act(async () => container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-cancel")?.click());
    await act(async () => { oldConfirm?.click(); staleDelete.click(); });
    expect(document.querySelector(".wysiwyg-table-menu")).toBeNull();
    expect(container.querySelector<HTMLTextAreaElement>('tbody textarea')?.value).toBe(change === "external" ? "external" : "original");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
  });

  it("edits table tokens through actual controls, saves Markdown and locks inputs while saving", async () => {
    const original = "\n## Title ###  \n\n| A | B |\n| :---: | ---: |\n| **old** | next |\n\ntail\n";
    const descriptor = { id: "table-doc", path: "/tmp/table.md", displayName: "table.md", byteCount: original.length, encoding: { utf8: { bom: false } }, lineEnding: "lf", fingerprint: { sizeBytes: original.length, sha256: "table" }, readOnly: false };
    let saved = "";
    let finishSave: (() => void) | undefined;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") return { service: "document-core", version: "0.1.0" };
      if (cmd === "select_and_open_document") return descriptor;
      if (cmd === "read_document_content") return new TextEncoder().encode(original).buffer;
      if (cmd === "save_document") { saved = new TextDecoder().decode(args as Uint8Array); await new Promise<void>((resolve) => { finishSave = resolve; }); return descriptor; }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await clickWysiwygMenu();
    const field = container.querySelector<HTMLTextAreaElement>("tbody textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "中文|路径");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(field.value).toBe("中文|路径");
    await act(async () => dispatchSaveMenu());
    expect(saved).toBe(original.replace("**old**", "**中文\\|路径**"));
    expect(container.querySelector<HTMLTextAreaElement>("tbody textarea")?.disabled).toBe(true);
    await act(async () => finishSave?.());
    expect(container.querySelector<HTMLTextAreaElement>("tbody textarea")?.disabled).toBe(false);
    await clickPreviewMenu();
    expect(container.querySelector(".markdown-preview-content strong")?.textContent).toBe("中文|路径");
  });

  it.each(["tab", "mode", "external", "lock", "readOnly"])("rejects a captured old WYSIWYG submission after %s", async (change) => {
    const initial = "| H |\n| --- |\n| old |";
    let content = initial;
    const descriptor = { id: "table-doc", path: "/tmp/table.md", displayName: "table.md", byteCount: content.length, encoding: { utf8: { bom: false } }, lineEnding: "lf", fingerprint: { sizeBytes: content.length, sha256: "table" }, readOnly: change === "readOnly" };
    let captured: ((value: string) => boolean | void) | undefined;
    const Original = wysiwygEditorModule.MarkdownWysiwygEditor;
    const spy = vi.spyOn(wysiwygEditorModule, "MarkdownWysiwygEditor").mockImplementation((props) => { captured = props.onChange; return <Original {...props} />; });
    try {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") return { service: "document-core", version: "0.1.0" };
      if (cmd === "select_and_open_document") return descriptor;
      if (cmd === "read_document_content") return new TextEncoder().encode(content).buffer;
      if (cmd === "prepare_external_reload") return { kind: "content", descriptor: { ...descriptor, fingerprint: { sizeBytes: content.length, sha256: "changed" } } };
      if (cmd === "refresh_external_document") return null;
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await clickWysiwygMenu();
    const old = captured!;
    expect(old).toBeTypeOf("function");
    if (change === "tab") await act(async () => container.querySelector<HTMLButtonElement>(".new-tab-button")?.click());
    if (change === "mode") await clickPreviewMenu();
    if (change === "external") {
      content = initial.replace("old", "external");
      await emitExternalChange({ documentId: "table-doc", kind: "content" });
      await vi.waitFor(() => expect(container.querySelector<HTMLTextAreaElement>("tbody textarea")?.value).toBe("external"));
    }
    if (change === "lock") await act(async () => dispatchSaveAsMenu());
    await act(async () => expect(old(initial.replace("old", "forbidden"))).toBe(false));
    expect(container.textContent).not.toContain("forbidden");
    if (change === "tab") {
      await act(async () => Array.from(container.querySelectorAll<HTMLButtonElement>(".document-tab-select")).find((el) => el.textContent?.includes("table.md"))?.click());
    }
    if (change === "mode") await clickWysiwygMenu();
    if (change === "lock") await act(async () => container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-cancel")?.click());
    // Returning to the identical tab/source or unlocking must not revive a stale callback.
    await act(async () => expect(old(initial.replace("old", "forbidden-again"))).toBe(false));
    if (change !== "mode") expect(container.querySelector<HTMLTextAreaElement>("tbody textarea")?.value).toBe(change === "external" ? "external" : "old");
    } finally { spy.mockRestore(); }
  });

  it("displays tables across WYSIWYG/Preview/source without dirtying or normalizing opened content", async () => {
    const source = "\n## Title ###  \n \n\n | 文件 | 本次变更 | \n | :----- | ----: | \n | `app/src/文件.kt` | **新增** a\\|b | \n\n";
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") return { service: "document-core", version: "0.1.0" };
      if (cmd === "select_and_open_document") return {
        id: "table-doc", path: "/tmp/table.md", displayName: "table.md", byteCount: source.length,
        encoding: { utf8: { bom: false } }, lineEnding: "lf",
        fingerprint: { sizeBytes: source.length, sha256: "table" }, readOnly: false,
      };
      if (cmd === "read_document_content") return new TextEncoder().encode(source).buffer;
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await vi.waitFor(() => expect(container.querySelector(".statusbar-language")?.textContent).toBe("Markdown"));
    for (let i = 0; i < 2; i += 1) {
      await clickWysiwygMenu();
      expect(container.querySelectorAll(".markdown-wysiwyg-editor table")).toHaveLength(1);
      expect(container.querySelector('table [contenteditable="plaintext-only"]')).toBeNull();
      await clickPreviewMenu();
      expect(container.querySelectorAll(".markdown-preview-content table")).toHaveLength(1);
      expect(container.querySelector(".markdown-preview-content td")?.textContent).toBe("app/src/文件.kt");
      const editable = container.querySelector<HTMLElement>(".cm-content");
      const view = editable ? EditorView.findFromDOM(editable) : null;
      expect(view?.state.doc.toString()).toBe(source);
      expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    }
  });

  it("opens WYSIWYG mode, exits it through Preview, and keeps the source editable state per tab", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: 64,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 64, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("# Title\n\nBody").buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });

    await vi.waitFor(() => {
      expect(container.querySelector(".statusbar-language")?.textContent).toBe(
        "Markdown",
      );
    });
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: true,
      previewChecked: false,
      wysiwygChecked: false,
    });
    expect(container.querySelector(".markdown-preview-toggle")).toBeNull();
    expect(container.querySelector(".markdown-wysiwyg-toggle")).toBeNull();

    await act(async () => {
      dispatchWysiwygMenu();
    });

    expect(container.querySelector(".markdown-wysiwyg-editor")).not.toBeNull();
    expect(container.querySelector(".editor-source-pane")).toBeNull();
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: true,
      previewChecked: false,
      wysiwygChecked: true,
    });

    await act(async () => {
      dispatchPreviewMenu();
    });

    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: true,
      previewChecked: true,
      wysiwygChecked: false,
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    expect(tauriEventMock.editorMenu.viewMode.previewAvailable).toBe(false);

    const markdownTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select"),
    ).find((button) => button.textContent?.includes("README.md"));
    await act(async () => {
      markdownTab?.click();
    });

    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);
  });

  /** 按打开顺序排队返回描述符；`read_document_content` 按文档 id 返回对应内容。 */
  function queueDocuments(
    documents: {
      id: string;
      path: string;
      displayName: string;
      content: string;
      readOnly?: boolean;
    }[],
  ) {
    const descriptorOf = (doc: (typeof documents)[number]) => ({
      id: doc.id,
      path: doc.path,
      displayName: doc.displayName,
      byteCount: doc.content.length,
      encoding: { utf8: { bom: false } },
      lineEnding: "lf",
      fingerprint: { sizeBytes: doc.content.length, sha256: doc.id },
      readOnly: doc.readOnly ?? false,
    });
    const pending = [...documents];
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        const doc = pending.shift();
        if (!doc) throw new Error("no queued document");
        return descriptorOf(doc);
      }
      if (cmd === "read_document_content") {
        const doc = documents.find((item) => item.id === (args as { id: string }).id);
        return new TextEncoder().encode(doc?.content ?? "").buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    return descriptorOf;
  }

  function sourceText(): string {
    const editable = container.querySelector<HTMLElement>(".cm-content");
    return editable
      ? EditorView.findFromDOM(editable)?.state.doc.toString() ?? ""
      : "";
  }

  async function selectTab(name: string) {
    const tab = [
      ...container.querySelectorAll<HTMLButtonElement>(".document-tab-select"),
    ].find((button) => button.textContent?.includes(name));
    if (!tab) throw new Error(`missing tab ${name}`);
    await act(async () => tab.click());
  }

  async function openQueuedDocument(displayName: string) {
    await act(async () => dispatchOpenMenu());
    await vi.waitFor(() => {
      expect(
        container.querySelector(".document-tab.is-active")?.textContent,
      ).toContain(displayName);
    });
  }

  async function emitSyntaxMode(mode: string) {
    await vi.waitFor(() => {
      expect(tauriEventMock.syntaxModeHandler).toBeTypeOf("function");
    });
    await act(async () => {
      tauriEventMock.syntaxModeHandler?.({ mode });
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it("returns to the single source pane when the checked view mode item is chosen again", async () => {
    queueDocuments([
      { id: "md-toggle", path: "/tmp/toggle.md", displayName: "toggle.md", content: "# Title\n\nBody" },
    ]);
    await act(async () => root.render(<App />));
    await openQueuedDocument("toggle.md");
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: true,
      previewChecked: false,
      wysiwygChecked: false,
    });
    expect(container.querySelector(".editor-source-pane")).not.toBeNull();
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();

    const editor = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: "# Draft\n\n- unsaved" },
      });
    });
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");

    await clickPreviewMenu();
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(container.querySelector(".editor-source-pane")).not.toBeNull();
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);
    await clickPreviewMenu();
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    expect(container.querySelector(".editor-source-pane")).not.toBeNull();
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: true,
      previewChecked: false,
      wysiwygChecked: false,
    });

    await clickWysiwygMenu();
    expect(container.querySelector(".markdown-wysiwyg-editor")).not.toBeNull();
    expect(container.querySelector(".editor-source-pane")).toBeNull();
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: true,
      previewChecked: false,
      wysiwygChecked: true,
    });
    await clickWysiwygMenu();
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();
    expect(container.querySelector(".editor-source-pane")).not.toBeNull();
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: true,
      previewChecked: false,
      wysiwygChecked: false,
    });

    // 模式切换不触碰源码、未保存编辑和脏状态。
    expect(sourceText()).toBe("# Draft\n\n- unsaved");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
  });

  it("routes Preview by active language and preserves each tab’s mode", async () => {
    queueDocuments([
      { id: "md-a", path: "/tmp/a.md", displayName: "a.md", content: "# A" },
      { id: "md-b", path: "/tmp/b.md", displayName: "b.md", content: "# B" },
      { id: "plain-c", path: "/tmp/c.txt", displayName: "c.txt", content: "plain" },
      { id: "mmd-d", path: "/tmp/d.mmd", displayName: "d.mmd", content: "graph TD\n  A --> B" },
    ]);
    await act(async () => root.render(<App />));
    await openQueuedDocument("a.md");
    await clickPreviewMenu();
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();

    await openQueuedDocument("b.md");
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: true,
      previewChecked: false,
      wysiwygChecked: false,
    });
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    await clickWysiwygMenu();
    expect(container.querySelector(".markdown-wysiwyg-editor")).not.toBeNull();

    await selectTab("a.md");
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();

    await openQueuedDocument("c.txt");
    expect(container.querySelector(".statusbar-language")?.textContent).toBe("Plain Text");
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: false,
      wysiwygAvailable: false,
      previewChecked: false,
      wysiwygChecked: false,
    });
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();

    await openQueuedDocument("d.mmd");
    await vi.waitFor(() => {
      expect(container.querySelector(".statusbar-language")?.textContent).toBe("Mermaid");
    });
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: false,
      previewChecked: false,
      wysiwygChecked: false,
    });
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();
    expect(container.querySelector(".mermaid-preview-toggle")).toBeNull();
    await clickWysiwygMenu();
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();
    await clickPreviewMenu();
    expect(container.querySelector(".mermaid-preview-pane")).not.toBeNull();
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);

    const mermaidRevision = tauriEventMock.editorMenu.revision;
    await selectTab("a.md");
    await act(async () => dispatchPreviewMenu(mermaidRevision));
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(container.querySelector(".mermaid-preview-pane")).toBeNull();
    await selectTab("d.mmd");
    expect(container.querySelector(".mermaid-preview-pane")).not.toBeNull();
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);

    await selectTab("b.md");
    expect(tauriEventMock.editorMenu.viewMode.wysiwygChecked).toBe(true);
    expect(container.querySelector(".markdown-wysiwyg-editor")).not.toBeNull();
  });

  it("ignores stale, cross-tab and locked view mode commands", async () => {
    const descriptorOf = queueDocuments([
      { id: "md-lock-a", path: "/tmp/lock-a.md", displayName: "lock-a.md", content: "# A" },
      { id: "md-lock-b", path: "/tmp/lock-b.md", displayName: "lock-b.md", content: "# B" },
    ]);
    let finishSave: ((value: unknown) => void) | undefined;
    const pendingSave = new Promise<unknown>((resolve) => {
      finishSave = resolve;
    });
    const queued = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation((command: string, ...args: unknown[]) =>
      command === "save_document"
        ? pendingSave
        : (queued as (command: string, ...args: unknown[]) => Promise<unknown>)(command, ...args),
    );
    await act(async () => root.render(<App />));
    await openQueuedDocument("lock-a.md");
    const revisionA = tauriEventMock.editorMenu.revision;

    await openQueuedDocument("lock-b.md");
    // 切到 B 后，A 的旧版本点击既不作用于 B，也不回头改动 A。
    await act(async () => dispatchPreviewMenu(revisionA));
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(false);
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    await selectTab("lock-a.md");
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(false);
    await selectTab("lock-b.md");

    // 保存期间锁定：两项禁用且不勾选，当前版本的点击也不改变模式。
    const editor = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: "# B edited" },
      });
    });
    await act(async () => dispatchSaveMenu());
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: false,
      wysiwygAvailable: false,
      previewChecked: false,
      wysiwygChecked: false,
    });
    await clickPreviewMenu();
    await clickWysiwygMenu();
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();

    await act(async () =>
      finishSave?.({
        ...descriptorOf({
          id: "md-lock-b",
          path: "/tmp/lock-b.md",
          displayName: "lock-b.md",
          content: "# B edited",
        }),
      }),
    );
    await vi.waitFor(() => {
      expect(tauriEventMock.editorMenu.viewMode.previewAvailable).toBe(true);
    });
    expect(tauriEventMock.editorMenu.viewMode.wysiwygChecked).toBe(false);
    expect(sourceText()).toBe("# B edited");
  });

  it("rejects old Preview commands when the same Untitled tab switches between Markdown and Mermaid", async () => {
    await act(async () => root.render(<App />));
    const plainRevision = tauriEventMock.editorMenu.revision;
    await emitSyntaxMode("markdown");
    expect(tauriEventMock.editorMenu.viewMode.previewAvailable).toBe(true);
    const markdownRevision = tauriEventMock.editorMenu.revision;
    expect(markdownRevision).toBeGreaterThan(plainRevision);

    await emitSyntaxMode("mermaid");
    expect(tauriEventMock.editorMenu.revision).toBeGreaterThan(markdownRevision);
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: false,
      previewChecked: false,
      wysiwygChecked: false,
    });
    await act(async () => dispatchPreviewMenu(markdownRevision));
    expect(container.querySelector(".mermaid-preview-pane")).toBeNull();
    await clickPreviewMenu();
    expect(container.querySelector(".mermaid-preview-pane")).not.toBeNull();

    const mermaidRevision = tauriEventMock.editorMenu.revision;
    await emitSyntaxMode("markdown");
    await act(async () => dispatchPreviewMenu(mermaidRevision));
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    expect(container.querySelector(".mermaid-preview-pane")).toBeNull();
  });

  it("syncs the preview to the editor scroll when Markdown preview is visible", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: 64,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 64, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("# Title\n\nParagraph here.\n\n- item").buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    const rafSpy = vi
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 0;
      });
    try {
      await act(async () => root.render(<App />));
      await act(async () => {
        dispatchOpenMenu();
      });
      await act(async () => {
        dispatchPreviewMenu();
      });
      const previewContent = container.querySelector<HTMLElement>(
        ".markdown-preview-content",
      );
      expect(previewContent).not.toBeNull();
      const previewPane = container.querySelector<HTMLElement>(
        ".markdown-preview-pane",
      );
      expect(previewPane).not.toBeNull();
      Object.defineProperty(previewPane!, "scrollTop", {
        configurable: true,
        writable: true,
        value: 0,
      });
      vi.spyOn(previewPane!, "getBoundingClientRect").mockReturnValue({
        top: 0,
      } as DOMRect);
      const rectSpies = Array.from(previewContent!.children).map((child) =>
        vi
          .spyOn(child as HTMLElement, "getBoundingClientRect")
          .mockReturnValue({ top: 120 } as DOMRect),
      );

      const scroller = container.querySelector<HTMLElement>(".cm-scroller");
      expect(scroller).not.toBeNull();
      await act(async () => {
        scroller!.scrollTop = 40;
        scroller!.dispatchEvent(new Event("scroll"));
      });

      // 源码→预览跟随：预览某个顶层块被滚动到顶部（具体块取决于 CodeMirror 的行高估算）。
      expect(previewPane!.scrollTop).toBeGreaterThan(0);
      for (const spy of rectSpies) {
        spy.mockRestore();
      }
    } finally {
      rafSpy.mockRestore();
    }
  });

  it("does not sync the preview for a non-Markdown document", async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    });
    const rafSpy = vi
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 0;
      });
    try {
      await act(async () => root.render(<App />));
      // 默认 Untitled 为纯文本：无 Preview，同步应被跳过。
      expect(container.querySelector(".markdown-preview-content")).toBeNull();
      scrollIntoView.mockClear();

      const scroller = container.querySelector<HTMLElement>(".cm-scroller");
      expect(scroller).not.toBeNull();
      await act(async () => {
        scroller!.scrollTop = 40;
        scroller!.dispatchEvent(new Event("scroll"));
      });

      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      rafSpy.mockRestore();
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("scrolls the editor to the source line when the preview is scrolled", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: 64,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 64, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("# Title\n\nParagraph here.\n\n- item").buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    const rafSpy = vi
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 0;
      });
    const cmScrollSpy = vi.spyOn(EditorView, "scrollIntoView");
    try {
      await act(async () => root.render(<App />));
      await act(async () => {
        dispatchOpenMenu();
      });
      await act(async () => {
        dispatchPreviewMenu();
      });
      const pane = container.querySelector<HTMLElement>(".markdown-preview-pane");
      expect(pane).not.toBeNull();
      cmScrollSpy.mockClear();

      await act(async () => {
        pane!.dispatchEvent(new Event("scroll"));
      });

      // 预览→源码跟随：源码编辑区被请求滚动到对应源码块。
      expect(cmScrollSpy).toHaveBeenCalled();
      Object.defineProperty(pane!, "scrollTop", {
        configurable: true,
        writable: true,
        value: 0,
      });
      vi.spyOn(pane!, "getBoundingClientRect").mockReturnValue({ top: 0 } as DOMRect);
      const previewContent = container.querySelector<HTMLElement>(
        ".markdown-preview-content",
      );
      expect(previewContent).not.toBeNull();
      const rectSpies = Array.from(previewContent!.children).map((child) =>
        vi
          .spyOn(child as HTMLElement, "getBoundingClientRect")
          .mockReturnValue({ top: 120 } as DOMRect),
      );

      const scroller = container.querySelector<HTMLElement>(".cm-scroller");
      expect(scroller).not.toBeNull();
      await act(async () => {
        scroller!.scrollTop = 40;
        scroller!.dispatchEvent(new Event("scroll"));
      });

      // 若预览→源码没有实际产生源码 scroll 事件，程序滚动标记也应在下一帧兜底复位；
      // 后续用户主动滚动源码时，源码→预览同步不能被误吞。
      expect(pane!.scrollTop).toBeGreaterThan(0);
      for (const spy of rectSpies) {
        spy.mockRestore();
      }
    } finally {
      rafSpy.mockRestore();
      cmScrollSpy.mockRestore();
    }
  });

  it("edits Markdown through WYSIWYG and saves Markdown source text", async () => {
    let savedContent = "";
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: 64,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 64, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder()
          .encode(
            '# Title\n\nParagraph\n\n- [ ] item\n\n> quoted\n\n```json\n{"ok":true}\n```',
          )
          .buffer;
      }
      if (cmd === "save_document") {
        savedContent = new TextDecoder().decode(args as Uint8Array);
        return {
          id: "doc-md",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: savedContent.length,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: savedContent.length, sha256: "saved" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".statusbar-language")?.textContent).toBe(
        "Markdown",
      );
    });

    await act(async () => {
      dispatchWysiwygMenu();
    });

    const headingText = container.querySelector(
      ".markdown-wysiwyg-heading .wysiwyg-inline-text",
    );
    await act(async () => {
      if (headingText) {
        headingText.textContent = "Edited";
        headingText.dispatchEvent(new InputEvent("input", { bubbles: true }));
      }
    });

    const paragraphText = container.querySelector(
      ".markdown-wysiwyg-paragraph .wysiwyg-inline-text",
    );
    await act(async () => {
      if (paragraphText) {
        paragraphText.textContent = "Updated paragraph";
        paragraphText.dispatchEvent(new InputEvent("input", { bubbles: true }));
      }
    });

    await act(async () => {
      container.querySelector<HTMLInputElement>("input[aria-label='Task 1']")?.click();
    });

    const blockquoteText = container.querySelector(
      ".markdown-wysiwyg-blockquote .wysiwyg-inline-text",
    );
    await act(async () => {
      if (blockquoteText) {
        blockquoteText.textContent = "updated quote";
        blockquoteText.dispatchEvent(new InputEvent("input", { bubbles: true }));
      }
    });

    const code = container.querySelector<HTMLTextAreaElement>(
      ".markdown-wysiwyg-code",
    );
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      setter?.call(code, '{ "ok": false }');
      code?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      dispatchWysiwygMenu();
    });

    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();
    expect(container.querySelector(".cm-content")?.textContent).toContain(
      "# Edited",
    );

    await act(async () => {
      dispatchSaveMenu();
    });

    expect(savedContent).toBe(
      '# Edited\n\nUpdated paragraph\n\n- [x] item\n\n> updated quote\n\n```json\n{ "ok": false }\n```',
    );
    expect(savedContent).not.toContain("markdown-wysiwyg");
    expect(savedContent).not.toContain("<input");
  });

  it("shows and edits inline formatting in WYSIWYG list items and saves source", async () => {
    let savedContent = "";
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md-inline",
          path: "/tmp/notes.md",
          displayName: "notes.md",
          byteCount: 64,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 64, sha256: "md-inline" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder()
          .encode("- **状态**：待开始\n- 参考 `docs/tasks/current.md`")
          .buffer;
      }
      if (cmd === "save_document") {
        savedContent = new TextDecoder().decode(args as Uint8Array);
        return {
          id: "doc-md-inline",
          path: "/tmp/notes.md",
          displayName: "notes.md",
          byteCount: savedContent.length,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: savedContent.length, sha256: "saved" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".statusbar-language")?.textContent).toBe(
        "Markdown",
      );
    });

    await act(async () => {
      dispatchWysiwygMenu();
    });

    const bold = container.querySelector(
      ".markdown-wysiwyg-list-text .wysiwyg-inline-bold",
    );
    const code = container.querySelector(
      ".markdown-wysiwyg-list-text .wysiwyg-inline-code",
    );
    expect(bold?.textContent).toBe("状态");
    expect(code?.textContent).toBe("docs/tasks/current.md");
    expect(
      container.querySelector(".markdown-wysiwyg-list-text .wysiwyg-inline-run")
        ?.textContent,
    ).toBe("状态：待开始");

    await act(async () => {
      if (bold) {
        bold.textContent = "进度";
        bold.dispatchEvent(new InputEvent("input", { bubbles: true }));
      }
    });

    await act(async () => {
      dispatchSaveMenu();
    });

    expect(savedContent).toBe(
      "- **进度**：待开始\n- 参考 `docs/tasks/current.md`",
    );
    expect(savedContent).not.toContain("<span");
  });

  it("locks WYSIWYG fields for read-only Markdown documents", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md-readonly",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: 12,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 12, sha256: "md-readonly" },
          readOnly: true,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("# Locked").buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".statusbar-language")?.textContent).toBe(
        "Markdown",
      );
    });
    // 只读不限制查看：两项可用且可切换，保存保持不可用。
    expect(tauriEventMock.editorMenu.viewMode.previewAvailable).toBe(true);
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);

    await act(async () => {
      dispatchWysiwygMenu();
    });

    expect(
      container.querySelector(
        ".markdown-wysiwyg-heading .wysiwyg-inline-run > span",
      )?.getAttribute("contenteditable"),
    ).toBe("false");
    expect(container.querySelector(".readonly-badge")?.textContent).toBe(
      "Read-only",
    );
    expect(tauriEventMock.editorMenu.viewMode.wysiwygChecked).toBe(true);

    await clickPreviewMenu();
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(container.querySelector(".readonly-badge")?.textContent).toBe(
      "Read-only",
    );
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);
  });

  it("opens a per-tab Markdown split preview and updates it from source edits", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: 64,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 64, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(
          "# Title\n\n![diagram](https://example.com/a.png)\n\n<script>bad()</script>",
        ).buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });

    await vi.waitFor(() => {
      expect(container.querySelector(".statusbar-language")?.textContent).toBe(
        "Markdown",
      );
    });
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: true,
      wysiwygAvailable: true,
      previewChecked: false,
      wysiwygChecked: false,
    });

    await clickPreviewMenu();

    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(container.querySelector(".markdown-preview-content")?.innerHTML).toContain(
      "<h1>Title</h1>",
    );
    expect(container.querySelector(".markdown-preview-content")?.innerHTML).toContain(
      "markdown-preview-image-placeholder",
    );
    expect(container.querySelector(".markdown-preview-content")?.innerHTML).not.toContain(
      "<img",
    );
    expect(container.querySelector(".markdown-preview-content")?.innerHTML).not.toContain(
      "<script>",
    );

    const editable = container.querySelector<HTMLElement>(".cm-content");
    await act(async () => {
      if (editable === null) throw new Error("missing editor");
      editable.textContent = "## Updated\n\n- [x] done";
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "## Updated\n\n- [x] done",
        }),
      );
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(
        container.querySelector(".markdown-preview-content")?.innerHTML,
      ).toContain("<h2>Updated</h2>");
    });
    const taskCheckbox = container.querySelector<HTMLInputElement>(
      ".markdown-preview-content input[type='checkbox']",
    );
    expect(taskCheckbox?.disabled).toBe(true);
    expect(taskCheckbox?.checked).toBe(true);

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    expect(container.querySelector(".statusbar-language")?.textContent).toBe(
      "Plain Text",
    );
    expect(tauriEventMock.editorMenu.viewMode.previewAvailable).toBe(false);
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();

    const markdownTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select"),
    ).find((button) => button.textContent?.includes("README.md"));
    await act(async () => {
      markdownTab?.click();
    });

    expect(container.querySelector(".statusbar-language")?.textContent).toBe(
      "Markdown",
    );
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
  });

  it("renders Mermaid fenced code blocks inside Markdown preview", async () => {
    const markdownSource = `# Flow

\`\`\`mermaid
flowchart TD
A-->B
\`\`\`

\`\`\`ts
const kept = true;
\`\`\`
`;
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: markdownSource.length,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: markdownSource.length, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(markdownSource).buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchPreviewMenu();
    });

    expect(container.querySelector(".markdown-mermaid-preview")).not.toBeNull();
    expect(container.querySelector(".markdown-preview-content")?.innerHTML).toContain(
      "language-ts",
    );
    await vi.waitFor(() => {
      expect(mermaidPreviewMock.renderMermaidPreview).toHaveBeenCalledWith(
        "flowchart TD\nA-->B",
      );
      expect(container.querySelector(".markdown-mermaid-preview")?.innerHTML).toContain(
        "A--&gt;B",
      );
    });
  });

  it("shows Mermaid fenced code block errors in place without locking Markdown editing", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: 20,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 20, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder()
          .encode("```mermaid\nflowchart TD\nBROKEN\n```")
          .buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchPreviewMenu();
    });

    await vi.waitFor(() => {
      expect(container.querySelector(".markdown-mermaid-preview.is-error")).not.toBeNull();
      expect(container.querySelector(".markdown-mermaid-preview")?.textContent).toContain(
        "mock Mermaid syntax error",
      );
    });
    expect(
      container
        .querySelector<HTMLElement>(".cm-content")
        ?.getAttribute("contenteditable"),
    ).toBe("true");
  });

  it("saves Markdown source text while Mermaid fenced preview is rendered", async () => {
    const markdownSource = `# Flow

\`\`\`mermaid
flowchart TD
A-->B
\`\`\`

\`\`\`ts
const answer = 42;
\`\`\`
`;
    let savedContent = "";
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: markdownSource.length,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: markdownSource.length, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(markdownSource).buffer;
      }
      if (cmd === "save_document") {
        savedContent = new TextDecoder().decode(args as Uint8Array);
        return {
          id: "doc-md",
          path: "/tmp/README.md",
          displayName: "README.md",
          byteCount: savedContent.length,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: savedContent.length, sha256: "saved" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchPreviewMenu();
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".markdown-mermaid-preview")?.innerHTML).toContain(
        "A--&gt;B",
      );
      expect(container.querySelector(".markdown-preview-content")?.innerHTML).toContain(
        "tok-keyword",
      );
    });

    const nextSource = markdownSource.replace("A-->B", "A-->Saved");
    const editable = container.querySelector<HTMLElement>(".cm-content");
    await act(async () => {
      if (editable === null) throw new Error("missing editor");
      editable.textContent = nextSource;
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: nextSource,
        }),
      );
      await Promise.resolve();
    });
    await act(async () => {
      dispatchSaveMenu();
    });

    expect(savedContent).toBe(nextSource);
    expect(savedContent).not.toContain("<svg");
    expect(savedContent).not.toContain("mock-mermaid");
    expect(savedContent).not.toContain("tok-keyword");
  });
});

describe("App native column sequence menu", () => {
  const source = "xx-item\nxx-item\nxx-item";
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    resetTauriWindowMock();
    invokeMock.mockReset();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function activeEditor() {
    return EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
  }

  async function selectColumn(offset = 0) {
    const view = activeEditor();
    await act(async () => {
      view.dispatch({
        selection: EditorSelection.create([0, 8, 16].map((start) =>
          EditorSelection.range(start + offset, start + offset + 2),
        )),
      });
    });
  }

  function mockSource(readOnly: boolean) {
    const fallback = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (command: string, ...args: unknown[]) => {
      if (command === "select_and_open_document") return {
        id: "sequence-document", path: "/tmp/sequence.md", displayName: "sequence.md",
        byteCount: source.length, encoding: { utf8: { bom: false } }, lineEnding: "lf",
        fingerprint: { sizeBytes: source.length, sha256: "sequence" }, readOnly,
      };
      if (command === "read_document_content") return new TextEncoder().encode(source).buffer;
      return (fallback as (command: string, ...args: unknown[]) => unknown)(command, ...args);
    });
  }

  it("rejects a changed selection and duplicate commands, and undoes one fill", async () => {
    mockSource(false);
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    expect(container.querySelector(".column-sequence-button")).toBeNull();
    expect(tauriEventMock.editorMenu.fillColumnSequenceAvailable).toBe(false);
    await act(async () => {
      activeEditor().dispatch({ changes: { from: source.length, insert: "!" }, userEvent: "input.type" });
    });
    await selectColumn(1);
    expect(tauriEventMock.editorMenu.fillColumnSequenceAvailable).toBe(true);
    const staleSelection = tauriEventMock.editorMenu.revision;
    await selectColumn();
    expect(tauriEventMock.editorMenu.revision).toBeGreaterThan(staleSelection);
    await act(async () => dispatchColumnSequenceMenu(staleSelection));
    expect(activeEditor().state.doc.toString()).toBe(source + "!");

    const revision = tauriEventMock.editorMenu.revision;
    await act(async () => {
      dispatchColumnSequenceMenu(revision);
      dispatchColumnSequenceMenu(revision);
    });
    expect(activeEditor().state.doc.toString()).toBe("1-item\n2-item\n3-item!");
    await act(async () => { expect(undo(activeEditor())).toBe(true); });
    expect(activeEditor().state.doc.toString()).toBe(source + "!");
  });

  it("invalidates old events after switching tabs, locking the editor, or entering WYSIWYG", async () => {
    mockSource(false);
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    await selectColumn();
    expect(tauriEventMock.editorMenu.fillColumnSequenceAvailable).toBe(true);
    const sourceRevision = tauriEventMock.editorMenu.revision;
    await act(async () => container.querySelector<HTMLButtonElement>(".new-tab-button")?.click());
    expect(tauriEventMock.editorMenu.fillColumnSequenceAvailable).toBe(false);
    await act(async () => dispatchColumnSequenceMenu(sourceRevision));
    expect(activeEditor().state.doc.toString()).toBe("");
    const savedTab = Array.from(container.querySelectorAll<HTMLButtonElement>(".document-tab-select"))
      .find((button) => button.textContent?.includes("sequence.md"));
    await act(async () => savedTab?.click());
    expect(activeEditor().state.doc.toString()).toBe(source);

    await selectColumn();
    const beforeLock = tauriEventMock.editorMenu.revision;
    await act(async () => dispatchSaveAsMenu());
    expect(tauriEventMock.editorMenu.fillColumnSequenceAvailable).toBe(false);
    await act(async () => {
      dispatchColumnSequenceMenu(beforeLock);
      dispatchColumnSequenceMenu();
    });
    expect(activeEditor().state.doc.toString()).toBe(source);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });

    await selectColumn();
    const beforeWysiwyg = tauriEventMock.editorMenu.revision;
    await act(async () => dispatchWysiwygMenu());
    expect(tauriEventMock.editorMenu.fillColumnSequenceAvailable).toBe(false);
    await act(async () => dispatchColumnSequenceMenu(beforeWysiwyg));
    await act(async () => dispatchWysiwygMenu());
    expect(activeEditor().state.doc.toString()).toBe(source);
  });

  it("rejects sequence commands for a read-only document", async () => {
    mockSource(true);
    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    expect(container.querySelector(".readonly-badge")).not.toBeNull();
    await selectColumn();
    expect(tauriEventMock.editorMenu.fillColumnSequenceAvailable).toBe(false);
    await act(async () => dispatchColumnSequenceMenu());
    expect(activeEditor().state.doc.toString()).toBe(source);
  });
});

describe("App Mermaid preview", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function mockOpenMermaidDocument(initialContent: string, readOnly = false) {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-mermaid",
          path: "/tmp/diagram.mmd",
          displayName: "diagram.mmd",
          byteCount: initialContent.length,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: initialContent.length, sha256: "mmd" },
          readOnly,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(initialContent).buffer;
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "diagram.mmd", directory: null };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
  }

  it("opens a per-tab Mermaid split preview and updates it after source edits", async () => {
    mockOpenMermaidDocument("flowchart TD\nA-->B");

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });

    await vi.waitFor(() => {
      expect(container.querySelector(".statusbar-language")?.textContent).toBe(
        "Mermaid",
      );
    });
    expect(container.querySelector(".mermaid-preview-toggle")).toBeNull();
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(false);
    await clickPreviewMenu();
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);
    expect(container.querySelector(".mermaid-preview-pane")).not.toBeNull();
    expect(container.querySelector(".mermaid-preview-loading")).not.toBeNull();

    await vi.waitFor(() => {
      expect(mermaidPreviewMock.renderMermaidPreview).toHaveBeenCalledWith(
        "flowchart TD\nA-->B",
      );
      expect(container.querySelector(".mermaid-preview-content")?.innerHTML).toContain(
        "A--&gt;B",
      );
    });

    const editable = container.querySelector<HTMLElement>(".cm-content");
    await act(async () => {
      if (editable === null) throw new Error("missing editor");
      editable.textContent = "flowchart TD\nA-->C";
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "flowchart TD\nA-->C",
        }),
      );
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(mermaidPreviewMock.renderMermaidPreview).toHaveBeenCalledWith(
        "flowchart TD\nA-->C",
      );
      expect(container.querySelector(".mermaid-preview-content")?.innerHTML).toContain(
        "A--&gt;C",
      );
    });
  });

  it("keeps read-only Mermaid preview available and rejects commands while Save As is open", async () => {
    mockOpenMermaidDocument("flowchart TD\nA-->B", true);

    await act(async () => root.render(<App />));
    await act(async () => dispatchOpenMenu());
    expect(container.querySelector(".readonly-badge")).not.toBeNull();
    await clickPreviewMenu();
    await vi.waitFor(() => {
      expect(container.querySelector(".mermaid-preview-pane")).not.toBeNull();
    });
    const unlockedRevision = tauriEventMock.editorMenu.revision;

    await act(async () => dispatchSaveAsMenu());
    expect(tauriEventMock.editorMenu.viewMode).toEqual({
      previewAvailable: false,
      wysiwygAvailable: false,
      previewChecked: false,
      wysiwygChecked: false,
    });
    await act(async () => dispatchPreviewMenu(unlockedRevision));
    await clickPreviewMenu();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);
    await clickPreviewMenu();
    expect(container.querySelector(".mermaid-preview-pane")).toBeNull();
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(false);
  });

  it("shows Mermaid render errors without blocking editing", async () => {
    mockOpenMermaidDocument("flowchart TD\nBROKEN");

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await clickPreviewMenu();

    await vi.waitFor(() => {
      expect(container.querySelector(".mermaid-preview-pane.is-error")).not.toBeNull();
      expect(container.querySelector(".mermaid-preview-content")?.textContent).toContain(
        "mock Mermaid syntax error",
      );
    });

    const editable = container.querySelector<HTMLElement>(".cm-content");
    expect(editable?.getAttribute("contenteditable")).toBe("true");
  });

  it("saves Mermaid source text while preview is open, not the rendered SVG", async () => {
    const initialContent = "flowchart TD\nA-->B";
    let savedDescriptorContent = "";
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-mermaid",
          path: "/tmp/diagram.mmd",
          displayName: "diagram.mmd",
          byteCount: initialContent.length,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: initialContent.length, sha256: "mmd" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(initialContent).buffer;
      }
      if (cmd === "save_document") {
        savedDescriptorContent = new TextDecoder().decode(args as Uint8Array);
        return {
          id: "doc-mermaid",
          path: "/tmp/diagram.mmd",
          displayName: "diagram.mmd",
          byteCount: savedDescriptorContent.length,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: savedDescriptorContent.length, sha256: "saved" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await clickPreviewMenu();
    await vi.waitFor(() => {
      expect(container.querySelector(".mermaid-preview-content")?.innerHTML).toContain(
        "A--&gt;B",
      );
    });

    const nextSource = "flowchart TD\nA-->Saved";
    const editable = container.querySelector<HTMLElement>(".cm-content");
    await act(async () => {
      if (editable === null) throw new Error("missing editor");
      editable.textContent = nextSource;
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: nextSource,
        }),
      );
      await Promise.resolve();
    });

    await act(async () => {
      dispatchSaveMenu();
    });

    expect(savedDescriptorContent).toBe(nextSource);
    expect(savedDescriptorContent).not.toContain("<svg");
    expect(savedDescriptorContent).not.toContain("mock-mermaid");
  });

  it("keeps Mermaid preview state isolated across tab switches", async () => {
    mockOpenMermaidDocument("flowchart TD\nA-->B");

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await clickPreviewMenu();
    await vi.waitFor(() => {
      expect(container.querySelector(".mermaid-preview-content")?.innerHTML).toContain(
        "A--&gt;B",
      );
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    expect(container.querySelector(".statusbar-language")?.textContent).toBe(
      "Plain Text",
    );
    expect(container.querySelector(".mermaid-preview-toggle")).toBeNull();
    expect(container.querySelector(".mermaid-preview-pane")).toBeNull();

    const mermaidTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select"),
    ).find((button) => button.textContent?.includes("diagram.mmd"));
    await act(async () => {
      mermaidTab?.click();
    });

    expect(container.querySelector(".statusbar-language")?.textContent).toBe(
      "Mermaid",
    );
    expect(tauriEventMock.editorMenu.viewMode.previewChecked).toBe(true);
    expect(container.querySelector(".mermaid-preview-pane")).not.toBeNull();
  });
});

describe("App window close protection", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function renderAndEdit(openDocument = true) {
    await act(async () => root.render(<App />));
    if (openDocument) {
      await act(async () => {
        dispatchOpenMenu();
      });
    }
    const editable = container.querySelector<HTMLElement>(".cm-content");
    await act(async () => {
      if (editable !== null) {
        editable.textContent = openDocument ? "Hello edited" : "Draft";
        editable.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            inputType: "insertText",
            data: openDocument ? " edited" : "Draft",
          }),
        );
      }
      await Promise.resolve();
    });
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
  }

  function editActiveContent(content: string) {
    const editable = container.querySelector<HTMLElement>(".cm-content");
    if (editable === null) throw new Error("missing editor");
    editable.textContent = content;
    editable.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: content,
      }),
    );
  }

  function activeTabTitle() {
    return (
      container.querySelector(".document-tab.is-active")?.textContent ?? ""
    );
  }

  function tabTitles() {
    return Array.from(container.querySelectorAll(".document-tab-title")).map(
      (node) => node.textContent,
    );
  }

  async function renderTwoDirtyUntitledTabs() {
    await act(async () => root.render(<App />));
    await act(async () => editActiveContent("first dirty"));
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    await act(async () => editActiveContent("second dirty"));
    expect(tabTitles()).toEqual(["Untitled", "Untitled 2"]);
  }

  async function renderTwoDirtyOpenedTabs() {
    let selectionCount = 0;
    invokeMock.mockImplementation(async (cmd: string, args?: { id?: string }) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        selectionCount += 1;
        const suffix = selectionCount === 1 ? "a" : "b";
        return {
          id: `doc-${suffix}`,
          path: `/tmp/${suffix}.txt`,
          displayName: `${suffix}.txt`,
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: suffix },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder()
          .encode(args?.id === "doc-b" ? "Second" : "First")
          .buffer;
      }
      if (cmd === "save_document") {
        return {
          id: args?.id ?? "doc-a",
          path: `/tmp/${args?.id === "doc-b" ? "b" : "a"}.txt`,
          displayName: `${args?.id === "doc-b" ? "b" : "a"}.txt`,
          byteCount: 12,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 12, sha256: "saved" },
          readOnly: false,
        };
      }
      if (cmd === "close_document" || cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => editActiveContent("first edited"));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => editActiveContent("second edited"));
    expect(tabTitles()).toEqual(["Untitled", "a.txt", "b.txt"]);
  }

  it("hides a clean window close without a confirmation", async () => {
    await act(async () => root.render(<App />));

    const preventDefault = await emitWindowClose();

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(tauriWindowMock.hide).toHaveBeenCalledOnce();
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).toBeNull();
  });

  it("keeps one confirmation for repeated requests and Escape cancels it", async () => {
    await renderAndEdit();

    const first = await emitWindowClose();
    const second = await emitWindowClose();

    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(
      container.querySelectorAll('[aria-label="Save before closing?"]'),
    ).toHaveLength(1);

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).toBeNull();
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );

    const retried = await emitWindowClose();
    expect(retried).toHaveBeenCalledOnce();
    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).not.toBeNull();
  });

  it("walks dirty tabs one by one on window close and cancel stops the remaining queue", async () => {
    await renderTwoDirtyUntitledTabs();

    const firstClose = await emitWindowClose();
    const secondClose = await emitWindowClose();

    expect(firstClose).toHaveBeenCalledOnce();
    expect(secondClose).toHaveBeenCalledOnce();
    expect(activeTabTitle()).toContain("Untitled");
    expect(
      container.querySelector('[aria-label="Save before closing?"]')?.textContent,
    ).toContain("Untitled");
    expect(
      container.querySelectorAll('[aria-label="Save before closing?"]'),
    ).toHaveLength(1);

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-discard")?.click();
    });

    expect(tabTitles()).toEqual(["Untitled 2"]);
    expect(activeTabTitle()).toContain("Untitled 2");
    expect(
      container.querySelector('[aria-label="Save before closing?"]')?.textContent,
    ).toContain("Untitled 2");

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-cancel")?.click();
    });

    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).toBeNull();
    expect(tabTitles()).toEqual(["Untitled 2"]);
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
  });

  it("finishes an app-exit queue only after every dirty tab is handled", async () => {
    await renderTwoDirtyOpenedTabs();

    await emitAppExitRequest();
    expect(activeTabTitle()).toContain("a.txt");

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });
    expect(activeTabTitle()).toContain("b.txt");
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(false);

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-discard")?.click();
    });

    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "save_document"),
    ).toHaveLength(1);
    expect(
      invokeMock.mock.calls.find((call) => call[0] === "close_document"),
    ).toEqual(["close_document", { id: "doc-b" }]);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(true);
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
  });

  it("stops a multi-tab app-exit queue when saving one tab fails", async () => {
    await renderTwoDirtyOpenedTabs();
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "save_document") {
        throw { code: "save-failed", message: "failed" };
      }
      if (cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await emitAppExitRequest();
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(container.querySelector(".notice-error")).not.toBeNull();
    expect(activeTabTitle()).toContain("a.txt");
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(false);
    expect(tabTitles()).toEqual(["Untitled", "a.txt", "b.txt"]);
  });

  it("hides the window after explicitly discarding dirty content", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-discard",
          path: "/tmp/discard.txt",
          displayName: "discard.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "close_document") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitWindowClose();

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".confirm-discard")
        ?.click();
    });

    expect(
      invokeMock.mock.calls.find((call) => call[0] === "close_document"),
    ).toEqual(["close_document", { id: "doc-discard" }]);
    expect(tauriWindowMock.hide).toHaveBeenCalledOnce();
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
    expect(tauriWindowMock.allowedCloseCount).toBe(0);
    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).toBeNull();
  });

  it("discards a kept missing file without closing the detached backend document twice", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-kept-missing",
          path: "/tmp/kept-missing.txt",
          displayName: "kept-missing.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "refresh_external_document") {
        return { documentId: "doc-kept-missing", kind: "missing" };
      }
      if (cmd === "check_target_exists") {
        return false;
      }
      if (cmd === "close_document") {
        const closeCalls = invokeMock.mock.calls.filter(
          (call) => call[0] === "close_document",
        );
        if (closeCalls.length > 1) {
          throw { code: "unknown-document", message: "stale" };
        }
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await emitWindowFocus();
    await vi.waitFor(() => {
      expect(
        container.querySelector('[aria-label="File missing on disk"]'),
      ).not.toBeNull();
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-cancel")?.click();
      await Promise.resolve();
    });

    await emitWindowClose();
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-discard")?.click();
      await Promise.resolve();
    });

    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "close_document"),
    ).toEqual([["close_document", { id: "doc-kept-missing" }]]);
    expect(tauriWindowMock.hide).toHaveBeenCalledOnce();
    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("saves an opened document and hides the window", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-save-close",
          path: "/tmp/save-close.txt",
          displayName: "save-close.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        return {
          id: "doc-save-close",
          path: "/tmp/save-close.txt",
          displayName: "save-close.txt",
          byteCount: 12,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 12, sha256: "saved" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitWindowClose();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "save_document"),
    ).toHaveLength(1);
    expect(tauriWindowMock.hide).toHaveBeenCalledOnce();
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
    expect(tauriWindowMock.allowedCloseCount).toBe(0);
  });

  it.each(["the same tab", "another tab"])("keeps an edit in %s open when a close-time save completes", async (target) => {
    const fallback = invokeMock.getMockImplementation()!;
    let confirmSave: (() => void) | undefined;
    invokeMock.mockImplementation(async (cmd: string, ...args: unknown[]) => {
      if (cmd === "save_document") {
        expect(args[0]).toEqual(new TextEncoder().encode("Hello edited"));
        const descriptor = await fallback("select_and_open_document");
        return new Promise((resolve) => {
          confirmSave = () => resolve(descriptor);
        });
      }
      return fallback(cmd, ...args);
    });

    await renderAndEdit();
    await emitWindowClose();
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")!.click();
    });
    expect(confirmSave).toBeDefined();
    if (target === "another tab") {
      await act(async () => {
        container.querySelector<HTMLButtonElement>(".document-tab-select")!.click();
      });
      expect(activeTabTitle()).toContain("Untitled");
    }
    const editor = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      editor.dispatch({ changes: { from: editor.state.doc.length, insert: " newer" } });
    });
    await act(async () => confirmSave!());

    const expected = target === "the same tab" ? "Hello edited newer" : " newer";
    expect(editor.state.doc.toString()).toBe(expected);
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    expect(container.querySelector('[aria-label="Save before closing?"]')).not.toBeNull();
    expect(tauriWindowMock.hide).not.toHaveBeenCalled();
  });

  it("does not issue a delayed close authorization after saving before hiding", async () => {
    let selectionCount = 0;
    tauriWindowMock.deferCloseEvent = true;
    invokeMock.mockImplementation(
      async (cmd: string, args?: { id?: string }) => {
        if (cmd === "health_check") {
          return { service: "document-core", version: "0.1.0" };
        }
        if (cmd === "select_and_open_document") {
          selectionCount += 1;
          const suffix = selectionCount === 1 ? "a" : "b";
          return {
            id: `doc-${suffix}`,
            path: `/tmp/${suffix}.txt`,
            displayName: `${suffix}.txt`,
            byteCount: 5,
            encoding: { utf8: { bom: false } },
            lineEnding: "lf",
            fingerprint: { sizeBytes: 5, sha256: suffix },
            readOnly: false,
          };
        }
        if (cmd === "read_document_content") {
          return new TextEncoder()
            .encode(args?.id === "doc-b" ? "Second" : "Hello")
            .buffer;
        }
        if (cmd === "save_document") {
          return {
            id: "doc-a",
            path: "/tmp/a.txt",
            displayName: "a.txt",
            byteCount: 12,
            encoding: { utf8: { bom: false } },
            lineEnding: "lf",
            fingerprint: { sizeBytes: 12, sha256: "saved" },
            readOnly: false,
          };
        }
        throw new Error(`unexpected invoke ${cmd}`);
      },
    );
    await renderAndEdit();
    await emitWindowClose();
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });
    expect(tauriWindowMock.pendingProgrammaticClose).toBeUndefined();
    expect(tauriWindowMock.hide).toHaveBeenCalledOnce();
    expect(tauriWindowMock.close).not.toHaveBeenCalled();

    await act(async () => {
      dispatchOpenMenu();
    });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "b.txt",
    );

    await act(async () => {
      await tauriWindowMock.pendingProgrammaticClose?.();
    });
    expect(tauriWindowMock.allowedCloseCount).toBe(0);
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "b.txt",
    );
  });

  it("routes a close-time content conflict without closing or staying busy", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-close-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw {
          code: "save-conflict-content-changed",
          message: "conflict",
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitWindowClose();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(container.querySelector(".notice-conflict")).not.toBeNull();
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
    expect(
      container.querySelector<HTMLElement>(".cm-content")?.getAttribute(
        "contenteditable",
      ),
    ).toBe("false");
  });

  it("continues an Untitled first save into the authorized close", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      if (cmd === "pick_save_directory") {
        return { id: "grant-close", displayName: "tmp" };
      }
      if (cmd === "preview_save_target") {
        return { exists: false, isCurrentPath: false };
      }
      if (cmd === "save_document_as_at") {
        return {
          id: "doc-first-save",
          path: "/tmp/draft.txt",
          displayName: "draft.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "saved" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit(false);
    await emitWindowClose();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });
    expect(container.querySelector(".save-as-dialog")).not.toBeNull();

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .save-as-location-button")
        ?.click();
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.click();
    });

    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "save_document_as_at"),
    ).toHaveLength(1);
    expect(tauriWindowMock.hide).toHaveBeenCalledOnce();
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
    expect(tauriWindowMock.allowedCloseCount).toBe(0);
  });

  it("completes the extension of an Untitled first save requested from the close prompt", async () => {
    invokeMock.mockImplementation(
      async (
        cmd: string,
        args?: unknown,
        options?: { headers: Record<string, string> },
      ) => {
        if (cmd === "health_check") {
          return { service: "document-core", version: "0.1.0" };
        }
        if (cmd === "prepare_save_as") {
          return { fileName: "Untitled", directory: null };
        }
        if (cmd === "pick_save_directory") {
          return { id: "grant-close", displayName: "tmp" };
        }
        if (cmd === "preview_save_target") {
          expect(args).toMatchObject({
            directoryId: "grant-close",
            fileName: "draft.java",
          });
          return { exists: false, isCurrentPath: false, occupiedTabId: null };
        }
        if (cmd === "save_document_as_at") {
          const fileName = decodeURIComponent(
            options?.headers["textora-file-name"] ?? "",
          );
          return {
            id: "doc-first-save",
            path: `/tmp/${fileName}`,
            displayName: fileName,
            byteCount: 5,
            encoding: { utf8: { bom: false } },
            lineEnding: "lf",
            fingerprint: { sizeBytes: 5, sha256: "saved" },
            readOnly: false,
          };
        }
        throw new Error(`unexpected invoke ${cmd}`);
      },
    );
    await renderAndEdit(false);
    await vi.waitFor(() => {
      expect(tauriEventMock.syntaxModeHandler).toBeTypeOf("function");
    });
    await act(async () => {
      tauriEventMock.syntaxModeHandler?.({ mode: "java" });
      await Promise.resolve();
      await Promise.resolve();
    });
    await emitWindowClose();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });
    const input = await vi.waitFor(() => {
      const el = container.querySelector<HTMLInputElement>(
        '.save-as-dialog input[type="text"]',
      );
      expect(el?.disabled ?? true).toBe(false);
      return el;
    });
    expect(input?.value).toBe("Untitled.java");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        input,
        "draft",
      );
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .save-as-location-button")
        ?.click();
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.click();
    });

    const saveCall = invokeMock.mock.calls.find(
      (call) => call[0] === "save_document_as_at",
    );
    expect(saveCall?.[2]).toMatchObject({
      headers: { "textora-file-name": "draft.java" },
    });
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "draft.java",
    );
    expect(tauriWindowMock.hide).toHaveBeenCalledOnce();
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
    expect(tauriWindowMock.allowedCloseCount).toBe(0);
  });

  it("cancels the close intent when the format chooser is cancelled", async () => {
    await renderAndEdit(false);
    await emitWindowClose();
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-cancel")
        ?.click();
    });

    expect(tauriWindowMock.close).not.toHaveBeenCalled();
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
    const retried = await emitWindowClose();
    expect(retried).toHaveBeenCalledOnce();
    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).not.toBeNull();
  });

  it("cancels the close intent when directory selection is cancelled", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      if (cmd === "pick_save_directory") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit(false);
    await emitWindowClose();
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .save-as-location-button")
        ?.click();
    });

    expect(tauriWindowMock.close).not.toHaveBeenCalled();
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
    const retried = await emitWindowClose();
    expect(retried).toHaveBeenCalledOnce();
  });

  it("routes a close-time missing target and never closes after resolving it", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-close-missing",
          path: "/tmp/missing.txt",
          displayName: "missing.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw {
          code: "save-conflict-target-missing",
          message: "missing",
        };
      }
      if (cmd === "close_document") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitWindowClose();
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(
      container.querySelector('[aria-label="File missing on disk"]'),
    ).not.toBeNull();
    expect(tauriWindowMock.close).not.toHaveBeenCalled();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-cancel")?.click();
    });
    expect(
      container.querySelector('[aria-label="File missing on disk"]'),
    ).toBeNull();
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
  });

  it("exits directly when an app-exit request arrives for a clean document", async () => {
    await act(async () => root.render(<App />));

    await emitAppExitRequest();

    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(true);
    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).toBeNull();
  });

  it("prompts once for an app-exit request on a dirty document and cancel keeps it alive", async () => {
    await renderAndEdit();

    await emitAppExitRequest();

    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).toBeNull();
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(false);
  });

  it("protects a dirty document from the exit event without pre-arming any guard", async () => {
    await renderAndEdit();

    await emitAppExitRequest();

    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).not.toBeNull();
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(false);
    // 保护不依赖任何异步武装 IPC：前端从不调用 set_exit_guard，消除时序窗口。
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "set_exit_guard"),
    ).toBe(false);
  });

  it("keeps one confirmation for repeated app-exit requests", async () => {
    await renderAndEdit();

    await emitAppExitRequest();
    await emitAppExitRequest();

    expect(
      container.querySelectorAll('[aria-label="Save before closing?"]'),
    ).toHaveLength(1);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(false);
  });

  it("blocks an app-exit request while another interaction is busy", async () => {
    await renderAndEdit(false);
    await act(async () => {
      dispatchSaveMenu();
    });
    expect(container.querySelector(".save-as-dialog")).not.toBeNull();

    await emitAppExitRequest();

    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).toBeNull();
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(false);
  });

  it("blocks a window close that arrives during an app-exit intent", async () => {
    await renderAndEdit();
    await emitAppExitRequest();

    const preventDefault = await emitWindowClose();

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(
      container.querySelectorAll('[aria-label="Save before closing?"]'),
    ).toHaveLength(1);
  });

  it("upgrades a window-close intent to an app exit and completes via request_app_exit", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-exit-save",
          path: "/tmp/exit-save.txt",
          displayName: "exit-save.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        return {
          id: "doc-exit-save",
          path: "/tmp/exit-save.txt",
          displayName: "exit-save.txt",
          byteCount: 12,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 12, sha256: "saved" },
          readOnly: false,
        };
      }
      if (cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitWindowClose();
    await emitAppExitRequest();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "save_document"),
    ).toHaveLength(1);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(true);
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
  });

  it("exits via request_app_exit after saving on a direct app-exit intent", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-exit-direct",
          path: "/tmp/exit-direct.txt",
          displayName: "exit-direct.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        return {
          id: "doc-exit-direct",
          path: "/tmp/exit-direct.txt",
          displayName: "exit-direct.txt",
          byteCount: 12,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 12, sha256: "saved" },
          readOnly: false,
        };
      }
      if (cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitAppExitRequest();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "save_document"),
    ).toHaveLength(1);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(true);
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
  });

  it("exits via request_app_exit after explicitly discarding on an app-exit intent", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-exit-discard",
          path: "/tmp/exit-discard.txt",
          displayName: "exit-discard.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "close_document" || cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitAppExitRequest();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-discard")?.click();
    });

    expect(
      invokeMock.mock.calls.some((call) => call[0] === "close_document"),
    ).toBe(true);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(true);
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
  });

  it("completes an Untitled first save on an app-exit intent and exits", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      if (cmd === "pick_save_directory") {
        return { id: "grant-exit", displayName: "tmp" };
      }
      if (cmd === "preview_save_target") {
        return { exists: false, isCurrentPath: false };
      }
      if (cmd === "save_document_as_at") {
        return {
          id: "doc-exit-untitled",
          path: "/tmp/exit-untitled.txt",
          displayName: "exit-untitled.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "saved" },
          readOnly: false,
        };
      }
      if (cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit(false);
    await emitAppExitRequest();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });
    expect(container.querySelector(".save-as-dialog")).not.toBeNull();

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .save-as-location-button")
        ?.click();
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.click();
    });

    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "save_document_as_at"),
    ).toHaveLength(1);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(true);
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
  });

  it("completes a read-only save-as on an app-exit intent and exits", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-exit-ro",
          path: "/tmp/exit-ro.txt",
          displayName: "exit-ro.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: true,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "exit-ro.txt",
          directory: { id: "grant-ro", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: false, isCurrentPath: false };
      }
      if (cmd === "save_document_as_at") {
        return {
          id: "doc-exit-ro",
          path: "/tmp/exit-ro-new.txt",
          displayName: "exit-ro-new.txt",
          byteCount: 12,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 12, sha256: "saved" },
          readOnly: false,
        };
      }
      if (cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitAppExitRequest();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });
    expect(container.querySelector(".save-as-dialog")).not.toBeNull();

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.click();
    });

    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "save_document_as_at"),
    ).toHaveLength(1);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(true);
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
  });

  it("does not exit when a close-time save fails on an app-exit intent", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-exit-fail",
          path: "/tmp/exit-fail.txt",
          displayName: "exit-fail.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw { code: "save-failed", message: "fail" };
      }
      if (cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitAppExitRequest();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(false);
    expect(container.querySelector(".notice-error")).not.toBeNull();
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
  });

  it("does not exit when the format chooser is cancelled on an app-exit intent", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      if (cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit(false);
    await emitAppExitRequest();
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-cancel")
        ?.click();
    });

    expect(
      invokeMock.mock.calls.some((call) => call[0] === "save_document_as_at"),
    ).toBe(false);
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(false);
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
    await emitAppExitRequest();
    expect(
      container.querySelector('[aria-label="Save before closing?"]'),
    ).not.toBeNull();
  });

  it("clears the app-exit intent and does not exit on a close-time content conflict", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-exit-conflict",
          path: "/tmp/exit-conflict.txt",
          displayName: "exit-conflict.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw { code: "save-conflict-content-changed", message: "conflict" };
      }
      if (cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitAppExitRequest();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(container.querySelector(".notice-conflict")).not.toBeNull();
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(false);
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
  });

  it("clears the app-exit intent and does not exit on a close-time missing target", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-exit-missing",
          path: "/tmp/exit-missing.txt",
          displayName: "exit-missing.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw { code: "save-conflict-target-missing", message: "missing" };
      }
      if (cmd === "close_document" || cmd === "request_app_exit") {
        return undefined;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await renderAndEdit();
    await emitAppExitRequest();

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(
      container.querySelector('[aria-label="File missing on disk"]'),
    ).not.toBeNull();
    expect(
      invokeMock.mock.calls.some((call) => call[0] === "request_app_exit"),
    ).toBe(false);
    expect(tauriWindowMock.close).not.toHaveBeenCalled();
  });
});

describe("App bottom-right format settings", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function setSelectValue(select: HTMLSelectElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value",
    )?.set;
    setter?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  it("shows the default Untitled format (UTF-8 · LF) and stays collapsed", async () => {
    await act(async () => {
      root.render(<App />);
    });
    const summary = container.querySelector(".format-settings-summary");
    expect(summary).not.toBeNull();
    expect(summary?.textContent).toContain("UTF-8");
    expect(summary?.textContent).toContain("LF");
    expect(container.querySelector(".format-settings-popover")).toBeNull();
  });

  it("opens the popover with encoding and line-ending selectors, then cancels closed", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".format-settings-summary")?.click();
    });
    const popover = container.querySelector(".format-settings-popover");
    expect(popover).not.toBeNull();
    expect(popover?.querySelectorAll("select").length).toBe(2);

    await act(async () => {
      popover?.querySelector<HTMLButtonElement>(".confirm-cancel")?.click();
    });
    expect(container.querySelector(".format-settings-popover")).toBeNull();
  });

  it("applies the chosen encoding and line ending on Done", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".format-settings-summary")?.click();
    });
    const selects = container.querySelectorAll<HTMLSelectElement>(
      ".format-settings-popover select",
    );
    await act(async () => {
      setSelectValue(selects[0]!, "gbk");
      setSelectValue(selects[1]!, "crlf");
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".format-settings-popover .confirm-save")
        ?.click();
    });
    const summary = container.querySelector(".format-settings-summary");
    expect(summary?.textContent).toContain("GBK");
    expect(summary?.textContent).toContain("CRLF");
  });

  it("keeps saveFormat unchanged when Cancel is clicked after editing the draft", async () => {
    await act(async () => {
      root.render(<App />);
    });
    const before = container.querySelector(".format-settings-summary")?.textContent ?? "";
    expect(before).toContain("UTF-8");

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".format-settings-summary")?.click();
    });
    const selects = container.querySelectorAll<HTMLSelectElement>(
      ".format-settings-popover select",
    );
    await act(async () => {
      setSelectValue(selects[0]!, "gbk");
      setSelectValue(selects[1]!, "crlf");
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".format-settings-popover .confirm-cancel")
        ?.click();
    });
    const after = container.querySelector(".format-settings-summary")?.textContent ?? "";
    expect(after).toContain("UTF-8");
    expect(after).toContain("LF");
    expect(after).not.toContain("GBK");
  });

  it("warns about mixed line endings and marks the summary", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-mixed",
          path: "/tmp/mixed.txt",
          displayName: "mixed.txt",
          byteCount: 7,
          encoding: { utf8: { bom: false } },
          lineEnding: "mixed",
          fingerprint: { sizeBytes: 7, sha256: "mix" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("a\r\nb\nc").buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });

    expect(
      container.querySelector(".format-settings-summary")?.textContent,
    ).toContain("Mixed");

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".format-settings-summary")?.click();
    });
    expect(container.querySelector(".format-settings-mixed")).not.toBeNull();
  });

  it("blocks mixed save-as until LF or CRLF is explicitly confirmed", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-mixed-save",
          path: "/tmp/mixed.txt",
          displayName: "mixed.txt",
          byteCount: 7,
          encoding: { utf8: { bom: false } },
          lineEnding: "mixed",
          fingerprint: { sizeBytes: 7, sha256: "mix" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("a\r\nb\nc").buffer;
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "mixed.txt",
          directory: { id: "grant-mixed", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: false, isCurrentPath: false };
      }
      if (cmd === "save_document_as_at") {
        return {
          id: "doc-mixed-save",
          path: "/tmp/mixed-normalized.txt",
          displayName: "mixed-normalized.txt",
          byteCount: 7,
          encoding: { utf8: { bom: false } },
          lineEnding: "crlf",
          fingerprint: { sizeBytes: 7, sha256: "saved" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchSaveAsMenu();
    });
    expect(container.querySelector(".save-as-validation")?.textContent).toContain(
      "mixed line endings",
    );
    expect(
      container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.disabled,
    ).toBe(true);
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-cancel")
        ?.click();
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".format-settings-summary")?.click();
    });
    const selects = container.querySelectorAll<HTMLSelectElement>(
      ".format-settings-popover select",
    );
    await act(async () => {
      setSelectValue(selects[1]!, "crlf");
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".format-settings-popover .confirm-save")
        ?.click();
    });
    await act(async () => {
      dispatchSaveAsMenu();
    });
    expect(
      container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.disabled,
    ).toBe(false);
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")
        ?.click();
    });

    const saveCall = invokeMock.mock.calls.find(
      (call) => call[0] === "save_document_as_at",
    );
    expect(saveCall?.[2]).toMatchObject({
      headers: { "textora-line-ending": "crlf" },
    });
  });

  it("discards the stale draft and closes the popover when the document changes mid-edit", async () => {
    // 文档 B 设为 UTF-8/LF，与即将编辑的旧草稿 GBK/CRLF 在两个字段上都区分开。
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-b",
          path: "/tmp/notes-b.txt",
          displayName: "notes-b.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "beef" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("World").buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));

    // 在 Untitled 上打开弹层并把草稿改成 GBK/CRLF，但不点 Done。
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".format-settings-summary")?.click();
    });
    const draftSelects = container.querySelectorAll<HTMLSelectElement>(
      ".format-settings-popover select",
    );
    await act(async () => {
      setSelectValue(draftSelects[0]!, "gbk");
      setSelectValue(draftSelects[1]!, "crlf");
    });

    // 未提交草稿就切换到文档 B。
    await act(async () => {
      dispatchOpenMenu();
    });

    // 弹层关闭——旧草稿不再有可提交的入口，无法覆盖新文档格式。
    expect(container.querySelector(".format-settings-popover")).toBeNull();
    // saveFormat 反映文档 B（UTF-8/LF），旧草稿 GBK/CRLF 不残留。
    const summary = container.querySelector(".format-settings-summary");
    expect(summary?.textContent).toContain("UTF-8");
    expect(summary?.textContent).toContain("LF");
    expect(summary?.textContent).not.toContain("GBK");
    expect(summary?.textContent).not.toContain("CRLF");

    // 重新打开弹层，草稿应为文档 B 的格式（UTF-8/LF），而非旧草稿。
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".format-settings-summary")?.click();
    });
    const reopenedSelects = container.querySelectorAll<HTMLSelectElement>(
      ".format-settings-popover select",
    );
    expect(reopenedSelects[0]?.value).toBe("utf8");
    expect(reopenedSelects[1]?.value).toBe("lf");
  });
});

describe("App Format", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function mockOpenMarkdown(content: string, readOnly = false) {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/test.md",
          displayName: "test.md",
          byteCount: content.length,
          encoding: "utf8",
          lineEnding: "lf",
          fingerprint: { sizeBytes: content.length, sha256: "md" },
          readOnly,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(content).buffer;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
  }

  async function openMarkdown(content: string, readOnly = false) {
    mockOpenMarkdown(content, readOnly);
    await act(async () => {
      dispatchOpenMenu();
    });
  }

  it("enables Format Code Block for Markdown and removes the toolbar button", async () => {
    await act(async () => root.render(<App />));
    expect(container.querySelector(".format-fence-button")).toBeNull();

    expect(tauriEventMock.editorMenu.formatCodeBlockAvailable).toBe(false);
    await openMarkdown("# title\n");
    expect(tauriEventMock.editorMenu.formatCodeBlockAvailable).toBe(true);
    expect(container.querySelector(".format-fence-button")).toBeNull();
  });

  it("auto-closes a markdown opening fence with an info string from the app editor", async () => {
    await act(async () => root.render(<App />));
    await openMarkdown("```json");

    const editable = container.querySelector<HTMLElement>(".cm-content");
    expect(editable).not.toBeNull();
    const view = editable === null ? null : EditorView.findFromDOM(editable);
    expect(view).not.toBeNull();
    await act(async () => {
      view?.dispatch({ selection: EditorSelection.cursor(view.state.doc.length) });
      editable?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });

    expect(view?.state.doc.toString()).toBe("```json\n\n```");
  });

  it("disables Format Code Block while WYSIWYG is active", async () => {
    await act(async () => root.render(<App />));
    await openMarkdown("# title\n");

    await act(async () => {
      dispatchWysiwygMenu();
    });
    expect(tauriEventMock.editorMenu.formatCodeBlockAvailable).toBe(false);
    expect(container.querySelector('[aria-label="Markdown WYSIWYG editor"]')).not.toBeNull();
  });

  it("disables Format for a read-only markdown document", async () => {
    await act(async () => root.render(<App />));
    await openMarkdown("# title\n", true);

    expect(tauriEventMock.editorMenu.formatCodeBlockAvailable).toBe(false);
  });

  it("shows an unsupported-language notice and leaves the document unchanged", async () => {
    const content = "```xml\n<a/>\n```";
    await act(async () => root.render(<App />));
    await openMarkdown(content);

    const editable = container.querySelector<HTMLElement>(".cm-content");
    const view = editable === null ? null : EditorView.findFromDOM(editable);
    await act(async () => {
      view?.dispatch({ selection: EditorSelection.cursor(content.indexOf("<")) });
    });

    await act(async () => {
      dispatchFormatMenu();
    });

    const notice = container.querySelector(".notice-format-fence");
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain(
      "Formatting xml fenced code blocks is not supported.",
    );
    expect(view?.state.doc.toString()).toBe(content);
  });

  it.each([false, true])("formats only the selected JSON fence and isolates undo (Preview: %s)", async (preview) => {
    const fence = '```json\n{"a": 1}\n```';
    const content = `${fence}\n\n${fence}`;
    const formatted = `${fence}\n\n` + '```json\n{\n  "a": 1\n}\n```';
    await act(async () => root.render(<App />));
    await openMarkdown(content);
    if (preview) {
      await act(async () => dispatchPreviewMenu());
      expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    }
    const view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      view.dispatch({ selection: EditorSelection.cursor(content.lastIndexOf("{")) });
    });
    await act(async () => dispatchFormatMenu());
    expect(container.querySelector(".notice-format-fence")).toBeNull();
    expect(view.state.doc.toString()).toBe(formatted);

    await act(async () => {
      view.dispatch({ changes: { from: view.state.selection.main.from, insert: "!" }, userEvent: "input.type" });
      expect(undo(view)).toBe(true);
      expect(view.state.doc.toString()).toBe(formatted);
      expect(undo(view)).toBe(true);
      expect(view.state.doc.toString()).toBe(content);
    });
  });

  it("rejects a queued Format Code Block event as soon as the cursor moves to another fence", async () => {
    const fence = '```json\n{"a": 1}\n```';
    const content = `${fence}\n\n${fence}`;
    await act(async () => root.render(<App />));
    await openMarkdown(content);
    const view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      view.dispatch({ selection: EditorSelection.cursor(content.indexOf("{")) });
    });
    const stale = tauriEventMock.editorMenu.revision;
    await act(async () => {
      view.dispatch({ selection: EditorSelection.cursor(content.lastIndexOf("{")) });
      dispatchFormatMenu(stale);
    });
    expect(tauriEventMock.editorMenu.revision).toBeGreaterThan(stale);
    expect(view.state.doc.toString()).toBe(content);
    expect(container.querySelector(".notice-format-fence")).toBeNull();
  });

  it.each([false, true])("discards a result after moving to an identical fence (changed document: %s)", async (editDocument) => {
    const fence = "```js\nconst a={b:1}\n```";
    const content = `${fence}\n\n${fence}`;
    await act(async () => root.render(<App />));
    await openMarkdown(content);
    const view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      view.dispatch({ selection: EditorSelection.cursor(content.indexOf("const")) });
    });
    prettierGate.arm();
    const revision = tauriEventMock.editorMenu.revision;
    await act(async () => {
      dispatchFormatMenu(revision);
      dispatchFormatMenu(revision);
    });
    await prettierGate.waitUntilStarted();
    expect(tauriEventMock.editorMenu.formatCodeBlockAvailable).toBe(false);
    const edited = editDocument ? `# Draft\n${content}` : content;
    await act(async () => {
      view.dispatch({
        changes: editDocument ? { from: 0, insert: "# Draft\n" } : undefined,
        selection: EditorSelection.cursor(edited.lastIndexOf("const")),
      });
      dispatchFormatMenu();
    });
    await act(async () => {
      prettierGate.release();
      await prettierGate.waitUntilCompleted();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(prettierGate.startedCount()).toBe(1);
    expect(view.state.doc.toString()).toBe(edited);
    expect(tauriEventMock.editorMenu.formatCodeBlockAvailable).toBe(true);
    expect(container.querySelector(".notice-format-fence")?.textContent).toContain("Nothing was changed.");
  });

  it("drops a delayed format result after entering Preview and returning to source", async () => {
    const content = "```js\nconst a={b:1}\n```";
    await act(async () => root.render(<App />));
    await openMarkdown(content);
    const view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      view.dispatch({ selection: EditorSelection.cursor(content.indexOf("const")) });
    });
    prettierGate.arm();
    await act(async () => dispatchFormatMenu());
    await prettierGate.waitUntilStarted();
    await act(async () => dispatchPreviewMenu());
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    await act(async () => dispatchPreviewMenu());
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();

    await act(async () => {
      prettierGate.release();
      await prettierGate.waitUntilCompleted();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(view.state.doc.toString()).toBe(content);
    expect(container.querySelector(".notice-format-fence")).toBeNull();
    expect(tauriEventMock.editorMenu.formatCodeBlockAvailable).toBe(true);
  });

  it("shows a non-blocking notice and leaves the document unchanged when the cursor is not in a closed json fence", async () => {
    const content = "```json\n{}\n```";
    await act(async () => root.render(<App />));
    await openMarkdown(content);

    await act(async () => {
      dispatchFormatMenu();
    });

    const notice = container.querySelector(".notice-format-fence");
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain("Place the cursor inside a closed fenced code block.");
    // 光标默认在行首（opening fence 行），文档不变。
    expect(container.querySelector(".cm-content")?.textContent ?? "").toContain("```json");
    // 提示是非阻塞的：其它编辑入口仍可用。
    expect(container.querySelector(".cm-content")?.getAttribute("contenteditable")).toBe("true");

    await act(async () => {
      notice?.querySelector<HTMLButtonElement>(".notice-dismiss")?.click();
    });
    expect(container.querySelector(".notice-format-fence")).toBeNull();
  });

  it("clears the format notice when switching to another tab", async () => {
    await act(async () => root.render(<App />));
    await openMarkdown("```json\n{}\n```");

    await act(async () => {
      dispatchFormatMenu();
    });
    expect(container.querySelector(".notice-format-fence")).not.toBeNull();

    // 切换到初始 Untitled 标签：光标与文档上下文变化，提示应被清除。
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    expect(container.querySelector(".notice-format-fence")).toBeNull();
  });

  it("clears the format notice when toggling WYSIWYG", async () => {
    await act(async () => root.render(<App />));
    await openMarkdown("```json\n{}\n```");

    await act(async () => {
      dispatchFormatMenu();
    });
    expect(container.querySelector(".notice-format-fence")).not.toBeNull();

    await act(async () => {
      dispatchWysiwygMenu();
    });
    expect(container.querySelector(".notice-format-fence")).toBeNull();
  });

  it("does not apply delayed formatting to another tab with identical content", async () => {
    const content = "```js\nconst a={b:1}\n```";
    await act(async () => root.render(<App />));

    // 初始 Untitled 标签输入相同内容（模拟用户粘贴），与稍后打开的 markdown 文档完全一致。
    const initialEditable = container.querySelector<HTMLElement>(".cm-content");
    const initialView =
      initialEditable === null ? null : EditorView.findFromDOM(initialEditable);
    expect(initialView).not.toBeNull();
    await act(async () => {
      initialView?.dispatch({
        changes: { from: 0, to: initialView.state.doc.length, insert: content },
      });
    });

    await openMarkdown(content);
    const editable = container.querySelector<HTMLElement>(".cm-content");
    const view = editable === null ? null : EditorView.findFromDOM(editable);
    await act(async () => {
      view?.dispatch({
        selection: EditorSelection.cursor(content.indexOf("const")),
      });
    });

    // 格式化器异步等待期间切换回内容相同的 Untitled 标签。
    prettierGate.arm();
    await act(async () => {
      dispatchFormatMenu();
    });
    await prettierGate.waitUntilStarted();
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    // 等待真实 formatter 返回，再跨一个宏任务，确保调用方守卫与 React 更新完成。
    await act(async () => {
      prettierGate.release();
      await prettierGate.waitUntilCompleted();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // 切换后的 Untitled 不得收到格式化结果，旧标签的迟到提示也不得污染当前标签。
    expect(view?.state.doc.toString()).toBe(content);
    expect(container.querySelector(".notice-format-fence")).toBeNull();

    // 原格式化发起标签（test.md）同样保持原文，未被写入。
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });
    expect(view?.state.doc.toString()).toBe(content);
  });

  it("keeps saved disk content and session content consistent when saving starts during delayed formatting", async () => {
    const original = "```js\nconst a={b:1}\n```";
    const savedPayloads: string[] = [];
    let resolveSave: ((descriptor: unknown) => void) | undefined;
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/test.md",
          displayName: "test.md",
          byteCount: original.length,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: original.length, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(original).buffer;
      }
      if (cmd === "save_document") {
        savedPayloads.push(new TextDecoder().decode(args as Uint8Array));
        return new Promise((resolve) => {
          resolveSave = resolve;
        });
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    const editable = container.querySelector<HTMLElement>(".cm-content");
    const view = editable === null ? null : EditorView.findFromDOM(editable);
    // 在 fence 外输入使文档变脏（保存入口要求 isDirty），光标放入 js fence 内容区。
    const dirtyContent = `# note\n${original}`;
    await act(async () => {
      view?.dispatch({
        changes: { from: 0, to: 0, insert: "# note\n" },
        selection: EditorSelection.cursor(dirtyContent.indexOf("const")),
      });
    });

    // 格式化器异步等待期间触发保存；保存写入挂起未完成时格式化返回。
    prettierGate.arm();
    await act(async () => {
      dispatchFormatMenu();
    });
    await prettierGate.waitUntilStarted();
    await act(async () => {
      dispatchSaveMenu();
    });
    // formatter 返回时保存仍挂起，派发守卫必须拒绝结果。
    await act(async () => {
      prettierGate.release();
      await prettierGate.waitUntilCompleted();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.querySelector(".notice-format-fence")?.textContent).toContain(
      "The document changed while formatting. Nothing was changed.",
    );

    // 保存完成后会话内容必须与磁盘写入内容一致且标记为已保存：格式化内容不得在保存
    // 期间提交后又被 commitSavedDocument 清除脏标记（磁盘旧内容 + 会话新内容 + isDirty=false）。
    const descriptor = {
      id: "doc-md",
      path: "/tmp/test.md",
      displayName: "test.md",
      byteCount: dirtyContent.length,
      encoding: { utf8: { bom: false } },
      lineEnding: "lf",
      fingerprint: { sizeBytes: dirtyContent.length, sha256: "saved" },
      readOnly: false,
    };
    await act(async () => {
      resolveSave?.(descriptor);
    });

    expect(savedPayloads).toEqual([dirtyContent]);
    expect(view?.state.doc.toString()).toBe(dirtyContent);
    const statusbar = container.querySelector(".statusbar");
    expect(statusbar?.textContent ?? "").toContain("Saved");
    expect(statusbar?.textContent ?? "").not.toContain("Modified");
  });

  it("clears the format notice after saving the markdown document as plain text", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/test.md",
          displayName: "test.md",
          byteCount: 14,
          encoding: "utf8",
          lineEnding: "lf",
          fingerprint: { sizeBytes: 14, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("```json\n{}\n```").buffer;
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "test.md",
          directory: { id: "grant", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: false, isCurrentPath: false };
      }
      if (cmd === "save_document_as_at") {
        return {
          id: "doc-md",
          path: "/tmp/notes.txt",
          displayName: "notes.txt",
          byteCount: 14,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 14, sha256: "new" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => root.render(<App />));
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchFormatMenu();
    });
    expect(container.querySelector(".notice-format-fence")).not.toBeNull();

    // 另存为 notes.txt：活动文档身份（路径）改变，提示应被清除。
    await act(async () => {
      dispatchSaveAsMenu();
    });
    const chooser = container.querySelector(".save-as-dialog");
    const fileName = chooser?.querySelector<HTMLInputElement>('input[type="text"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(fileName, "notes.txt");
      fileName?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      chooser?.querySelector<HTMLButtonElement>(".confirm-save")?.click();
    });

    expect(container.querySelector(".notice-format-fence")).toBeNull();
    // 活动语言随 .txt 回到 plain-text，Format 按钮消失。
    expect(container.querySelector(".format-fence-button")).toBeNull();
  });
});

describe("App system file open flow", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const droppedDescriptor = {
    id: "doc-drop",
    path: "/tmp/dropped.md",
    displayName: "dropped.md",
    byteCount: 5,
    encoding: { utf8: { bom: false } },
    lineEnding: "lf" as const,
    fingerprint: { sizeBytes: 5, sha256: "drop" },
    readOnly: false,
  };

  it("opens the folder of the clicked background tab even when file names match", async () => {
    await act(async () => root.render(<App />));
    sessionCommandsMock.systemOpenResults.push(
      { kind: "opened", source: "drag-drop", descriptor: droppedDescriptor },
      {
        kind: "opened",
        source: "finder",
        descriptor: { ...droppedDescriptor, id: "doc-second", path: "/tmp/elsewhere/dropped.md" },
      },
    );
    await emitSystemOpenRequest();
    await vi.waitFor(() => expect(container.querySelectorAll(".document-tab-select")).toHaveLength(3));
    const [untitled, background, active] = container.querySelectorAll<HTMLButtonElement>(".document-tab-select");

    await act(async () => {
      const editable = container.querySelector<HTMLElement>(".cm-content")!;
      editable.textContent = "unsaved edits";
      editable.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
    });
    await vi.waitFor(() => expect(active.querySelector('[aria-label="Modified"]')).not.toBeNull());

    await openFileTabMenu(untitled);
    expect(folderMenuItem()).toBeNull();
    await openFileTabMenu(background);
    expect(folderMenuItem()?.textContent?.trim()).toBe("Open Containing Folder");
    await act(async () => {
      folderMenuItem()!.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Escape", bubbles: true, cancelable: true,
      }));
    });
    expect(folderMenuItem()).toBeNull();
    expect(document.activeElement).toBe(background);
    await openFileTabMenu(background);
    await act(async () => {
      active.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(folderMenuItem()).toBeNull();
    expect(invokeMock.mock.calls.filter(([cmd]) => cmd === "open_containing_folder")).toEqual([]);

    // The default mock rejects unknown commands, exercising the dismissible Finder error.
    await act(async () => {
      background.dispatchEvent(new KeyboardEvent("keydown", {
        key: "m", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
      }));
    });
    await act(async () => {
      folderMenuItem()!.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter", bubbles: true, cancelable: true,
      }));
    });
    expect(invokeMock.mock.calls.filter(([cmd]) => cmd === "open_containing_folder"))
      .toEqual([["open_containing_folder", { id: "doc-drop" }]]);
    expect(active.getAttribute("aria-current")).toBe("page");
    expect(active.querySelector('[aria-label="Modified"]')).not.toBeNull();
    expect(container.querySelector(".cm-content")?.textContent).toBe("unsaved edits");
    const alert = [...container.querySelectorAll('[role="alert"]')].find(
      (notice) => notice.textContent?.includes("Could not open the containing folder for dropped.md"),
    );
    expect(alert).toBeDefined();
    await act(async () => alert!.querySelector<HTMLButtonElement>("button")!.click());
    expect(alert?.isConnected).toBe(false);
  });

  it("discards a Finder failure that returns after the target tab closes", async () => {
    let rejectFolderRequest!: (error: Error) => void;
    const folderRequest = new Promise<never>((_, reject) => {
      rejectFolderRequest = reject;
    });
    const invokeDefault = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation((cmd, args) => {
      if (cmd === "open_containing_folder") return folderRequest;
      if (cmd === "close_document") return Promise.resolve();
      return invokeDefault(cmd, args);
    });
    await act(async () => root.render(<App />));
    sessionCommandsMock.systemOpenResults.push(
      { kind: "opened", source: "drag-drop", descriptor: droppedDescriptor },
    );
    await emitSystemOpenRequest();
    const tab = await vi.waitFor(() => {
      const selected = container.querySelector<HTMLButtonElement>(".document-tab.is-active .document-tab-select")!;
      expect(selected.textContent).toBe("dropped.md");
      return selected;
    });
    await openFileTabMenu(tab);
    await act(async () => folderMenuItem()!.click());
    await act(async () => {
      tab.parentElement!.querySelector<HTMLButtonElement>(".document-tab-close")!.click();
    });
    await vi.waitFor(() => expect(tab.isConnected).toBe(false));

    await act(async () => rejectFolderRequest(new Error("Finder unavailable")));
    expect(container.textContent).not.toContain("Could not open the containing folder");
  });

  it("targets the active file from the native File menu and ignores a previous tab's revision", async () => {
    await act(async () => root.render(<App />));
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.openAvailable).toBe(true));
    expect(tauriEventMock.editorMenu.openContainingFolderAvailable).toBe(false);
    await act(async () => dispatchContainingFolderMenu());

    sessionCommandsMock.systemOpenResults.push(
      { kind: "opened", source: "drag-drop", descriptor: droppedDescriptor },
      {
        kind: "opened",
        source: "finder",
        descriptor: { ...droppedDescriptor, id: "doc-second", path: "/tmp/elsewhere/dropped.md" },
      },
    );
    await emitSystemOpenRequest();
    await vi.waitFor(() => expect(container.querySelectorAll(".document-tab-select")).toHaveLength(3));
    expect(tauriEventMock.editorMenu.openContainingFolderAvailable).toBe(true);
    const secondRevision = tauriEventMock.editorMenu.revision;
    await act(async () => dispatchContainingFolderMenu());

    const firstFile = container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1];
    await act(async () => firstFile.click());
    expect(tauriEventMock.editorMenu.openContainingFolderAvailable).toBe(true);
    await act(async () => dispatchContainingFolderMenu(secondRevision));
    await act(async () => dispatchContainingFolderMenu());

    expect(invokeMock.mock.calls.filter(([cmd]) => cmd === "open_containing_folder")).toEqual([
      ["open_containing_folder", { id: "doc-second" }],
      ["open_containing_folder", { id: "doc-drop" }],
    ]);
  });

  it("adopts a dropped file as a new active tab without replacing the current tab", async () => {
    await act(async () => {
      root.render(<App />);
    });
    sessionCommandsMock.systemOpenResults = [
      { kind: "opened", source: "drag-drop", descriptor: droppedDescriptor },
    ];

    await emitSystemOpenRequest();

    await vi.waitFor(() => {
      expect(
        container.querySelector(".document-tab.is-active .document-tab-title")
          ?.textContent,
      ).toBe("dropped.md");
    });
    expect(
      Array.from(container.querySelectorAll(".document-tab-title")).map(
        (node) => node.textContent,
      ),
    ).toEqual(["Untitled", "dropped.md"]);
    expect(container.querySelector(".cm-content")?.textContent).toContain("Hello");
  });

  it("activates an existing tab for a repeated system request", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    await vi.waitFor(() => {
      expect(
        container.querySelector(".document-tab.is-active .document-tab-title")
          ?.textContent,
      ).toBe("notes.txt");
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    sessionCommandsMock.systemOpenResults = [
      { kind: "existing", source: "drag-drop", documentId: "doc-9" },
    ];

    await emitSystemOpenRequest();

    await vi.waitFor(() => {
      expect(
        container.querySelector(".document-tab.is-active .document-tab-title")
          ?.textContent,
      ).toBe("notes.txt");
    });
    expect(
      Array.from(container.querySelectorAll(".document-tab-title")).filter(
        (node) => node.textContent === "notes.txt",
      ),
    ).toHaveLength(1);
  });

  it("processes a cold-start Finder request after session restore and makes it active", async () => {
    const restored = {
      id: "doc-restored",
      path: "/tmp/restored.md",
      displayName: "restored.md",
      byteCount: 8,
      encoding: { utf8: { bom: false } },
      lineEnding: "lf" as const,
      fingerprint: { sizeBytes: 8, sha256: "restored" },
      readOnly: false,
    };
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 1, activeIndex: 0 },
      { kind: "item", descriptor: restored, manifestIndex: 0 },
      { kind: "done" },
    ];
    sessionCommandsMock.systemOpenResults = [
      { kind: "opened", source: "finder", descriptor: droppedDescriptor },
    ];
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "read_document_content") {
        const { id } = args as { id: string };
        return new TextEncoder()
          .encode(id === "doc-restored" ? "restored" : "finder")
          .buffer;
      }
      if (cmd === "refresh_external_document") return null;
      if (cmd === "initialize_word_wrap_menu") return undefined;
      if (cmd === "update_syntax_menu") return undefined;
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });

    await vi.waitFor(() => {
      expect(
        container.querySelector(".document-tab.is-active .document-tab-title")
          ?.textContent,
      ).toBe("dropped.md");
    });
    expect(
      Array.from(container.querySelectorAll(".document-tab-title")).map(
        (node) => node.textContent,
      ),
    ).toEqual(["restored.md", "dropped.md"]);
  });

  it("keeps a dropped request queued while a modal is open and reports rejection after unlock", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await vi.waitFor(() => {
      expect(tauriEventMock.editorMenu.saveAvailable).toBe(true);
    });
    await act(async () => {
      dispatchSaveMenu();
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-dialog")).not.toBeNull();
    });
    sessionCommandsMock.systemOpenResults = [
      {
        kind: "rejected",
        source: "drag-drop",
        reason: "not-single-file",
      },
    ];

    await emitSystemOpenRequest();
    expect(sessionCommandsMock.systemOpenResults).toHaveLength(1);

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-cancel")
        ?.click();
    });
    await vi.waitFor(() => {
      expect(sessionCommandsMock.systemOpenResults).toHaveLength(0);
      expect(container.textContent).toContain("Open one file at a time.");
    });
  });
});

describe("App session restore", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function restoredDescriptor(
    id: string,
    path: string,
    displayName: string,
  ) {
    return {
      id,
      path,
      displayName,
      byteCount: 3,
      encoding: { utf8: { bom: false } },
      lineEnding: "lf" as const,
      fingerprint: { sizeBytes: 3, sha256: id },
      readOnly: false,
    };
  }

  function mockContentReads(
    contentById: Record<string, string | Error | Promise<string | Error>>,
  ) {
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "read_document_content") {
        const { id } = args as { id: string };
        const value = contentById[id];
        if (value === undefined) {
          throw new Error(`unexpected content read for ${id}`);
        }
        const content = await value;
        if (content instanceof Error) {
          throw content;
        }
        return new TextEncoder().encode(content).buffer;
      }
      if (cmd === "close_document") {
        return undefined;
      }
      if (cmd === "refresh_external_document") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
  }

  it("adopts restored files in order with the manifest active tab and projects the session", async () => {
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 2, activeIndex: 1 },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-b", "/tmp/b.txt", "b.txt"),
        manifestIndex: 1,
      },
      { kind: "done" },
    ];
    mockContentReads({ "doc-a": "alpha", "doc-b": "beta" });

    await act(async () => {
      root.render(<App />);
    });

    const tabTitles = Array.from(
      container.querySelectorAll(".document-tab-select .document-tab-title"),
    ).map((node) => node.textContent);
    expect(tabTitles).toEqual(["a.md", "b.txt"]);
    expect(
      container.querySelector(".document-tab.is-active .document-tab-title")
        ?.textContent,
    ).toBe("b.txt");
    expect(container.querySelector(".cm-content")?.textContent ?? "").toContain(
      "beta",
    );
    expect(container.querySelector(".notice-session")).toBeNull();
    // 初始 Untitled 被恢复的文件替换；投影含顺序与活动项。
    expect(sessionCommandsMock.manifestCalls).toEqual([
      {
        projection: {
          generation: 1,
          documentIds: ["doc-a", "doc-b"],
          activeDocumentId: "doc-b",
        },
      },
    ]);
    // 恢复完成后对每个已恢复文件执行一次可信复核。
    expect(
      invokeMock.mock.calls
        .filter((call) => call[0] === "refresh_external_document")
        .map((call) => (call[1] as { id: string }).id),
    ).toEqual(["doc-a", "doc-b"]);
  });

  it("skips failed files, cleans up failed content reads, and falls back to the last restored tab", async () => {
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 3, activeIndex: 0 },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      {
        kind: "failed",
        displayName: "gone.md",
        error: { code: "read-failed", message: "io" },
      },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-b", "/tmp/b.txt", "b.txt"),
        manifestIndex: 2,
      },
      { kind: "done" },
    ];
    mockContentReads({
      "doc-a": new Error("content fetch failed"),
      "doc-b": "beta",
    });

    await act(async () => {
      root.render(<App />);
    });

    const tabTitles = Array.from(
      container.querySelectorAll(".document-tab-select .document-tab-title"),
    ).map((node) => node.textContent);
    expect(tabTitles).toEqual(["b.txt"]);
    // 建议活动项（清单索引 0）失败时，回落到最后成功恢复的文件。
    expect(
      container.querySelector(".document-tab.is-active .document-tab-title")
        ?.textContent,
    ).toBe("b.txt");
    // 内容取回失败的条目被逐项清理，不阻塞其他文件。
    expect(
      invokeMock.mock.calls.filter((call) => call[0] === "close_document"),
    ).toEqual([["close_document", { id: "doc-a" }]]);
    // 非模态汇总提示列出打开失败与取回失败的原因，可关闭。
    const notice = container.querySelector(".notice-session");
    expect(notice?.textContent).toContain("could not be restored");
    expect(notice?.textContent).toContain("gone.md");
    expect(notice?.textContent).toContain("a.md");
    await act(async () => {
      notice?.querySelector<HTMLButtonElement>(".notice-dismiss")?.click();
    });
    expect(container.querySelector(".notice-session")).toBeNull();
    // 下一份清单只含成功恢复的文件，失败路径被移除。
    expect(sessionCommandsMock.manifestCalls).toEqual([
      {
        projection: {
          generation: 1,
          documentIds: ["doc-b"],
          activeDocumentId: "doc-b",
        },
      },
    ]);
  });

  it("keeps the default Untitled startup when there is nothing to restore", async () => {
    sessionCommandsMock.restoreSteps = [{ kind: "done" }];

    await act(async () => {
      root.render(<App />);
    });

    expect(
      Array.from(
        container.querySelectorAll(".document-tab-select .document-tab-title"),
      ).map((node) => node.textContent),
    ).toEqual(["Untitled"]);
    expect(container.querySelector(".notice-session")).toBeNull();
    expect(sessionCommandsMock.manifestCalls).toEqual([
      {
        projection: {
          generation: 1,
          documentIds: [],
          activeDocumentId: null,
        },
      },
    ]);
  });

  it("locks competing operations while the restore is running and unlocks after", async () => {
    let resolveStep: ((step: unknown) => void) | undefined;
    sessionCommandsMock.restoreSteps = [
      new Promise((resolve) => {
        resolveStep = resolve;
      }),
    ];

    await act(async () => {
      root.render(<App />);
    });

    expect(tauriEventMock.editorMenu.openAvailable).toBe(false);
    await act(async () => dispatchOpenMenu());
    expect(invokeMock.mock.calls.map(([command]) => command)).not.toContain(
      "select_and_open_document",
    );
    expect(
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.disabled,
    ).toBe(true);
    expect(
      container.querySelector(".notice-loading")?.textContent,
    ).toContain("Restoring previous session");

    await act(async () => {
      resolveStep?.({ kind: "done" });
    });

    expect(tauriEventMock.editorMenu.openAvailable).toBe(true);
    expect(container.querySelector(".notice-loading")).toBeNull();
  });

  it("projects a new generation after switching the active tab", async () => {
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 2, activeIndex: 1 },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-b", "/tmp/b.txt", "b.txt"),
        manifestIndex: 1,
      },
      { kind: "done" },
    ];
    mockContentReads({ "doc-a": "alpha", "doc-b": "beta" });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });

    expect(sessionCommandsMock.manifestCalls).toEqual([
      {
        projection: {
          generation: 1,
          documentIds: ["doc-a", "doc-b"],
          activeDocumentId: "doc-b",
        },
      },
      {
        projection: {
          generation: 2,
          documentIds: ["doc-a", "doc-b"],
          activeDocumentId: "doc-a",
        },
      },
    ]);
  });

  it("keeps an external change of the first file while the second content read is delayed", async () => {
    let resolveBeta: ((value: string | Error) => void) | undefined;
    const betaPending = new Promise<string | Error>((resolve) => {
      resolveBeta = resolve;
    });
    const contentById: Record<string, string | Error | Promise<string | Error>> = {
      "doc-a": "alpha",
      "doc-b": betaPending,
    };
    const externallyChanged = {
      ...restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
      fingerprint: { sizeBytes: 8, sha256: "a-external" },
    };
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 2, activeIndex: 1 },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-b", "/tmp/b.txt", "b.txt"),
        manifestIndex: 1,
      },
      { kind: "done" },
    ];
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "read_document_content") {
        const { id } = args as { id: string };
        const value = contentById[id];
        if (value === undefined) {
          throw new Error(`unexpected content read for ${id}`);
        }
        const content = await value;
        if (content instanceof Error) {
          throw content;
        }
        return new TextEncoder().encode(content).buffer;
      }
      if (cmd === "prepare_external_reload") {
        return { kind: "content", descriptor: externallyChanged };
      }
      if (cmd === "refresh_external_document") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });

    // 第一个文件已采用为标签；第二个文件的正文读取被延迟，恢复仍在进行。此刻第一个
    // 文件发生外部修改：事件不得因恢复未完成而被丢弃。
    await act(async () => {
      contentById["doc-a"] = "alpha-v2";
      await emitExternalChange({ documentId: "doc-a", kind: "content" });
      await vi.waitFor(() => {
        expect(
          invokeMock.mock.calls.filter(
            (call) =>
              call[0] === "read_document_content" &&
              (call[1] as { id: string }).id === "doc-a",
          ),
        ).toHaveLength(2);
      });
    });

    await act(async () => {
      resolveBeta?.("beta");
    });

    expect(
      Array.from(
        container.querySelectorAll(".document-tab-select .document-tab-title"),
      ).map((node) => node.textContent),
    ).toEqual(["a.md", "b.txt"]);
    expect(
      container.querySelector(".document-tab.is-active .document-tab-title")
        ?.textContent,
    ).toBe("b.txt");
    // 恢复完成后的可信复核覆盖每个已恢复文件。
    expect(
      invokeMock.mock.calls
        .filter((call) => call[0] === "refresh_external_document")
        .map((call) => (call[1] as { id: string }).id),
    ).toEqual(["doc-a", "doc-b"]);
    // 第一个文件的会话内容已更新为外部版本。
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    expect(container.querySelector(".cm-content")?.textContent ?? "").toContain(
      "alpha-v2",
    );
  });

  it("keeps the launch manifest untouched when the first restore step rejects", async () => {
    sessionCommandsMock.restoreSteps = [new Error("restore transport failed")];

    await act(async () => {
      root.render(<App />);
    });

    // 中断不是完成：保持默认 Untitled，不把空会话写回清单。
    expect(
      Array.from(
        container.querySelectorAll(".document-tab-select .document-tab-title"),
      ).map((node) => node.textContent),
    ).toEqual(["Untitled"]);
    expect(sessionCommandsMock.manifestCalls).toEqual([]);
    // 非模态错误提示，编辑入口解锁，并提供安全重试。
    const notice = container.querySelector(".notice-session");
    expect(notice?.textContent).toContain("could not be fully restored");
    expect(notice?.textContent).toContain("stay on the restore list");
    expect(container.querySelector(".cm-content")?.getAttribute("contenteditable")).toBe("true");
    expect(notice?.querySelector<HTMLButtonElement>(".notice-action")?.textContent).toBe(
      "Retry",
    );
  });

  it("keeps the launch manifest untouched when a later step rejects after adopting the first item", async () => {
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 2, activeIndex: null },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      new Error("restore transport failed"),
    ];
    mockContentReads({ "doc-a": "alpha" });

    await act(async () => {
      root.render(<App />);
    });

    // 已采用的第一项保留并成为活动标签（回落最后成功项）。
    expect(
      Array.from(
        container.querySelectorAll(".document-tab-select .document-tab-title"),
      ).map((node) => node.textContent),
    ).toEqual(["a.md"]);
    expect(
      container.querySelector(".document-tab.is-active .document-tab-title")
        ?.textContent,
    ).toBe("a.md");
    expect(container.querySelector(".cm-content")?.textContent ?? "").toContain(
      "alpha",
    );
    // 中断不是完成：不得把部分会话写回清单，未处理文件留给下次启动。
    expect(container.querySelector(".notice-session")?.textContent).toContain(
      "could not be fully restored",
    );
    expect(sessionCommandsMock.manifestCalls).toEqual([]);
  });

  it("resumes safely after retrying an interrupted restore and then projects the full session", async () => {
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 2, activeIndex: 1 },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      new Error("restore transport failed"),
    ];
    mockContentReads({ "doc-a": "alpha", "doc-b": "beta" });

    await act(async () => {
      root.render(<App />);
    });
    expect(sessionCommandsMock.manifestCalls).toEqual([]);

    // 重试继续同一后端游标：剩余条目处理完后才写完整投影。
    sessionCommandsMock.restoreSteps = [
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-b", "/tmp/b.txt", "b.txt"),
        manifestIndex: 1,
      },
      { kind: "done" },
    ];
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".notice-session .notice-action")
        ?.click();
    });

    expect(
      Array.from(
        container.querySelectorAll(".document-tab-select .document-tab-title"),
      ).map((node) => node.textContent),
    ).toEqual(["a.md", "b.txt"]);
    expect(
      container.querySelector(".document-tab.is-active .document-tab-title")
        ?.textContent,
    ).toBe("b.txt");
    expect(container.querySelector(".notice-session")).toBeNull();
    expect(sessionCommandsMock.manifestCalls).toEqual([
      {
        projection: {
          generation: 1,
          documentIds: ["doc-a", "doc-b"],
          activeDocumentId: "doc-b",
        },
      },
    ]);
  });

  it("preserves an edited initial Untitled when a retried restore completes", async () => {
    sessionCommandsMock.restoreSteps = [new Error("restore transport failed")];
    mockContentReads({ "doc-a": "alpha", "doc-b": "beta" });

    await act(async () => {
      root.render(<App />);
    });
    expect(container.querySelector(".notice-session")).not.toBeNull();

    // 中断解锁后用户编辑了初始 Untitled（脏状态）。
    const editable = container.querySelector<HTMLElement>(".cm-content")!;
    await act(async () => {
      editable.textContent = "draft notes";
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "draft notes",
        }),
      );
      await Promise.resolve();
    });
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );

    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 2, activeIndex: 1 },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-b", "/tmp/b.txt", "b.txt"),
        manifestIndex: 1,
      },
      { kind: "done" },
    ];
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".notice-session .notice-action")
        ?.click();
    });

    // 编辑过的占位标签保留，两个文件按序恢复，清单活动项成为活动标签。
    expect(
      Array.from(
        container.querySelectorAll(".document-tab-select .document-tab-title"),
      ).map((node) => node.textContent),
    ).toEqual(["Untitled", "a.md", "b.txt"]);
    expect(
      container.querySelector(".document-tab.is-active .document-tab-title")
        ?.textContent,
    ).toBe("b.txt");

    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    expect(container.querySelector(".cm-content")?.textContent ?? "").toContain(
      "draft notes",
    );
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
  });

  it("preserves a new Untitled tab created during an interrupted restore", async () => {
    sessionCommandsMock.restoreSteps = [new Error("restore transport failed")];
    mockContentReads({ "doc-a": "alpha" });

    await act(async () => {
      root.render(<App />);
    });

    // 中断解锁后用户新建并编辑了一个 Untitled 标签。
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    const editable = container.querySelector<HTMLElement>(".cm-content")!;
    await act(async () => {
      editable.textContent = "scratch";
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "scratch",
        }),
      );
      await Promise.resolve();
    });

    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 1, activeIndex: 0 },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      { kind: "done" },
    ];
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".notice-session .notice-action")
        ?.click();
    });

    // 用户新建的标签保留（含内容与脏状态）；未触碰的初始占位照常移除。
    expect(
      Array.from(
        container.querySelectorAll(".document-tab-select .document-tab-title"),
      ).map((node) => node.textContent),
    ).toEqual(["Untitled 2", "a.md"]);
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    expect(container.querySelector(".cm-content")?.textContent ?? "").toContain(
      "scratch",
    );
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
  });

  it("removes the untouched initial placeholder after a normal completed restore", async () => {
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 1, activeIndex: 0 },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      { kind: "done" },
    ];
    mockContentReads({ "doc-a": "alpha" });

    await act(async () => {
      root.render(<App />);
    });

    expect(
      Array.from(
        container.querySelectorAll(".document-tab-select .document-tab-title"),
      ).map((node) => node.textContent),
    ).toEqual(["a.md"]);
    expect(
      container.querySelector(".document-tab.is-active .document-tab-title")
        ?.textContent,
    ).toBe("a.md");
  });

  it("maps manifest entries the user opened during an interruption to the existing tab", async () => {
    // 首次推进即中断（清单 [a.md(0), b.txt(1)]，活动项指向 b）。
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 2, activeIndex: 1 },
      new Error("restore transport failed"),
    ];
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return restoredDescriptor("doc-b", "/tmp/b.txt", "b.txt");
      }
      if (cmd === "read_document_content") {
        const { id } = args as { id: string };
        const content = id === "doc-b" ? "beta" : "alpha";
        return new TextEncoder().encode(content).buffer;
      }
      if (cmd === "refresh_external_document") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    // 中断解锁后用户经普通 Open 打开下一清单文件 b.txt。
    await act(async () => {
      dispatchOpenMenu();
    });
    expect(
      Array.from(
        container.querySelectorAll(".document-tab-select .document-tab-title"),
      ).map((node) => node.textContent),
    ).toEqual(["Untitled", "b.txt"]);

    // Retry：剩余清单项 a 正常恢复，b 映射到现有标签而不重复。
    sessionCommandsMock.restoreSteps = [
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      { kind: "already-open", documentId: "doc-b", manifestIndex: 1 },
      { kind: "done" },
    ];
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".notice-session .notice-action")
        ?.click();
    });

    const titles = Array.from(
      container.querySelectorAll(".document-tab-select .document-tab-title"),
    ).map((node) => node.textContent);
    expect(titles).toEqual(["b.txt", "a.md"]);
    expect(titles.filter((title) => title === "b.txt")).toHaveLength(1);
    // 清单声明的活动项指向用户已打开的文件：活动标签落到现有标签。
    expect(
      container.querySelector(".document-tab.is-active .document-tab-title")
        ?.textContent,
    ).toBe("b.txt");
    expect(container.querySelector(".cm-content")?.textContent ?? "").toContain(
      "beta",
    );
    // 完整投影（现有标签在前）成功写出，不因重复路径被拒绝。
    expect(sessionCommandsMock.manifestCalls).toEqual([
      {
        projection: {
          generation: 1,
          documentIds: ["doc-b", "doc-a"],
          activeDocumentId: "doc-b",
        },
      },
    ]);
  });

  it("accumulates failure summaries across an interruption and retries until done", async () => {
    // 首次运行：一个单项失败后命令中断。
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 3, activeIndex: 1 },
      {
        kind: "failed",
        displayName: "gone.md",
        error: { code: "read-failed", message: "io" },
      },
      new Error("restore transport failed"),
    ];
    mockContentReads({ "doc-a": "alpha", "doc-b": "beta" });

    await act(async () => {
      root.render(<App />);
    });
    expect(container.querySelector(".notice-session")?.textContent).toContain(
      "gone.md",
    );

    // Retry：剩余两个文件成功并返回 done；最终提示仍包含先前失败文件，清单只含成功文件。
    sessionCommandsMock.restoreSteps = [
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-b", "/tmp/b.txt", "b.txt"),
        manifestIndex: 2,
      },
      { kind: "done" },
    ];
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".notice-session .notice-action")
        ?.click();
    });

    const notice = container.querySelector(".notice-session");
    expect(notice?.textContent).toContain("1 file(s) from the last session could not be restored");
    expect(notice?.textContent).toContain("gone.md");
    expect(
      Array.from(
        container.querySelectorAll(".document-tab-select .document-tab-title"),
      ).map((node) => node.textContent),
    ).toEqual(["a.md", "b.txt"]);
    expect(
      container.querySelector(".document-tab.is-active .document-tab-title")
        ?.textContent,
    ).toBe("b.txt");
    expect(sessionCommandsMock.manifestCalls).toEqual([
      {
        projection: {
          generation: 1,
          documentIds: ["doc-a", "doc-b"],
          activeDocumentId: "doc-b",
        },
      },
    ]);
  });

  it("shows the restore failure summary and the manifest write failure at the same time", async () => {
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 2, activeIndex: 0 },
      {
        kind: "failed",
        displayName: "gone.md",
        error: { code: "read-failed", message: "io" },
      },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 1,
      },
      { kind: "done" },
    ];
    sessionCommandsMock.manifestStatus = new Error("disk full");
    mockContentReads({ "doc-a": "alpha" });

    await act(async () => {
      root.render(<App />);
    });

    const notices = container.querySelectorAll(".notice-session");
    expect(notices).toHaveLength(2);
    const restoreNotice = notices[0];
    const manifestNotice = notices[1];
    expect(restoreNotice?.textContent).toContain("could not be restored");
    expect(restoreNotice?.textContent).toContain("gone.md");
    expect(manifestNotice?.textContent).toContain("could not be saved");
    // 两个提示都保持非模态：编辑入口不受影响。
    expect(container.querySelector(".cm-content")?.getAttribute("contenteditable")).toBe("true");

    // 各自独立关闭。
    await act(async () => {
      restoreNotice?.querySelector<HTMLButtonElement>(".notice-dismiss")?.click();
    });
    expect(container.querySelectorAll(".notice-session")).toHaveLength(1);
    expect(
      container.querySelector(".notice-session")?.textContent,
    ).toContain("could not be saved");
    await act(async () => {
      manifestNotice?.querySelector<HTMLButtonElement>(".notice-dismiss")?.click();
    });
    expect(container.querySelector(".notice-session")).toBeNull();
  });

  it("keeps the manifest write notice for rejected projections until a newer write succeeds", async () => {
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 2, activeIndex: 1 },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-b", "/tmp/b.txt", "b.txt"),
        manifestIndex: 1,
      },
      { kind: "done" },
    ];
    sessionCommandsMock.manifestStatus = new Error("disk full");
    mockContentReads({ "doc-a": "alpha", "doc-b": "beta" });

    await act(async () => {
      root.render(<App />);
    });
    expect(
      container.querySelector(".notice-session")?.textContent,
    ).toContain("could not be saved");
    expect(sessionCommandsMock.manifestCalls).toHaveLength(1);

    // 切换活动标签触发第二次投影；rejected 未写入，旧提示必须保留。
    sessionCommandsMock.manifestStatus = "rejected";
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });

    expect(
      container.querySelector(".notice-session")?.textContent,
    ).toContain("could not be saved");
    expect(sessionCommandsMock.manifestCalls).toHaveLength(2);
    expect(sessionCommandsMock.manifestCalls[1]).toEqual({
      projection: {
        generation: 2,
        documentIds: ["doc-a", "doc-b"],
        activeDocumentId: "doc-a",
      },
    });

    // 再切回另一标签触发第三次投影；只有 written 才确认恢复并清除提示。
    sessionCommandsMock.manifestStatus = "written";
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[1]?.click();
    });

    expect(container.querySelector(".notice-session")).toBeNull();
    expect(sessionCommandsMock.manifestCalls).toHaveLength(3);
    expect(sessionCommandsMock.manifestCalls[2]).toEqual({
      projection: {
        generation: 3,
        documentIds: ["doc-a", "doc-b"],
        activeDocumentId: "doc-b",
      },
    });
  });

  it("ignores a late failure of an older manifest write after a newer success", async () => {
    let rejectFirstWrite: ((reason?: unknown) => void) | undefined;
    const firstWrite = new Promise<never>((_resolve, reject) => {
      rejectFirstWrite = reject;
    });
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 2, activeIndex: 1 },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-a", "/tmp/a.md", "a.md"),
        manifestIndex: 0,
      },
      {
        kind: "item",
        descriptor: restoredDescriptor("doc-b", "/tmp/b.txt", "b.txt"),
        manifestIndex: 1,
      },
      { kind: "done" },
    ];
    sessionCommandsMock.manifestStatus = firstWrite;
    mockContentReads({ "doc-a": "alpha", "doc-b": "beta" });

    // 第一次写入悬而未决。
    await act(async () => {
      root.render(<App />);
    });
    expect(container.querySelector(".notice-session")).toBeNull();

    // 切换活动标签触发第二次写入并成功。
    sessionCommandsMock.manifestStatus = "written";
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    expect(sessionCommandsMock.manifestCalls).toHaveLength(2);

    // 第一次写入现在才失败：迟到的旧请求不得覆盖较新成功状态。
    await act(async () => {
      rejectFirstWrite?.(new Error("late write failure"));
    });
    expect(container.querySelector(".notice-session")).toBeNull();
  });

  it("shows a dismissible non-modal notice when the manifest write fails", async () => {
    sessionCommandsMock.manifestStatus = new Error("disk full");

    await act(async () => {
      root.render(<App />);
    });

    const notice = container.querySelector(".notice-session");
    expect(notice?.textContent).toContain("could not be saved");
    // 非模态：编辑入口不受影响。
    expect(container.querySelector(".cm-content")?.getAttribute("contenteditable")).toBe("true");
    await act(async () => {
      notice?.querySelector<HTMLButtonElement>(".notice-dismiss")?.click();
    });
    expect(container.querySelector(".notice-session")).toBeNull();
  });
});

describe("App word wrap preference", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let storage: Storage;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    storage = installLocalStorageStub();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    removeLocalStorageStub();
  });

  function hasLineWrapping(): boolean {
    return (
      container.querySelector(".cm-content")?.classList.contains("cm-lineWrapping") ??
      false
    );
  }

  async function emitWordWrapEvent(enabled: boolean) {
    await vi.waitFor(() => {
      expect(tauriEventMock.wordWrapHandler).toBeTypeOf("function");
    });
    await act(async () => {
      tauriEventMock.wordWrapHandler?.({ enabled });
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  function menuInitCalls(): unknown[][] {
    return invokeMock.mock.calls.filter((call) => call[0] === "initialize_word_wrap_menu");
  }

  it("enables line wrapping by default and initializes the menu with the stored preference", async () => {
    await act(async () => {
      root.render(<App />);
    });

    expect(hasLineWrapping()).toBe(true);
    await vi.waitFor(() => {
      expect(menuInitCalls()).toHaveLength(1);
    });
    expect(menuInitCalls()[0]).toEqual([
      "initialize_word_wrap_menu",
      { enabled: true },
    ]);
  });

  it("applies a disabled stored preference on first paint without remount flash", async () => {
    storage.setItem("textora.wordWrapEnabled", "false");

    await act(async () => {
      root.render(<App />);
    });

    expect(hasLineWrapping()).toBe(false);
    await vi.waitFor(() => {
      expect(menuInitCalls()).toHaveLength(1);
    });
    expect(menuInitCalls()[0]).toEqual([
      "initialize_word_wrap_menu",
      { enabled: false },
    ]);
  });

  it("adopts menu toggle events, persists, and keeps content and dirty state untouched", async () => {
    await act(async () => {
      root.render(<App />);
    });
    const editable = container.querySelector<HTMLElement>(".cm-content")!;
    await act(async () => {
      editable.textContent = "keep";
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "keep",
        }),
      );
      await Promise.resolve();
    });
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");

    await emitWordWrapEvent(false);

    expect(hasLineWrapping()).toBe(false);
    expect(storage.getItem("textora.wordWrapEnabled")).toBe("false");
    expect(container.querySelector(".cm-line")?.textContent).toBe("keep");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");

    await emitWordWrapEvent(true);

    expect(hasLineWrapping()).toBe(true);
    expect(storage.getItem("textora.wordWrapEnabled")).toBe("true");
    expect(container.querySelector(".cm-line")?.textContent).toBe("keep");
  });

  it("keeps the preference across mode and tab switches", async () => {    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/notes.md",
          displayName: "notes.md",
          byteCount: 4,
          encoding: "utf8",
          lineEnding: "lf",
          fingerprint: { sizeBytes: 4, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("# hi").buffer;
      }
      if (cmd === "initialize_word_wrap_menu") {
        return undefined;
      }
      if (cmd === "refresh_external_document") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    // Preview 模式下仍可切换偏好：左侧源码区立即生效。
    await act(async () => {
      dispatchPreviewMenu();
    });
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(hasLineWrapping()).toBe(true);

    await emitWordWrapEvent(false);
    expect(hasLineWrapping()).toBe(false);

    await act(async () => {
      dispatchPreviewMenu();
    });
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    expect(hasLineWrapping()).toBe(false);

    // 新建标签与标签切换后同一偏好继续生效。
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    expect(hasLineWrapping()).toBe(false);
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    expect(hasLineWrapping()).toBe(false);
    expect(storage.getItem("textora.wordWrapEnabled")).toBe("false");
  });

  it("toggles word wrap while the active document is read-only", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-ro",
          path: "/tmp/readonly.txt",
          displayName: "readonly.txt",
          byteCount: 4,
          encoding: "utf8",
          lineEnding: "lf",
          fingerprint: { sizeBytes: 4, sha256: "ro" },
          readOnly: true,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("keep").buffer;
      }
      if (cmd === "initialize_word_wrap_menu") {
        return undefined;
      }
      if (cmd === "refresh_external_document") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    expect(container.querySelector(".readonly-badge")).not.toBeNull();

    await emitWordWrapEvent(false);

    expect(hasLineWrapping()).toBe(false);
    expect(container.querySelector(".cm-line")?.textContent).toBe("keep");
    expect(container.querySelector(".readonly-badge")).not.toBeNull();
  });

  it("keeps the editor working when menu initialization fails", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "initialize_word_wrap_menu") {
        throw new Error("menu unavailable");
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });

    await vi.waitFor(() => {
      expect(menuInitCalls()).toHaveLength(1);
    });
    // 初始化失败：无阻塞提示，编辑器仍按前端偏好工作且可编辑。
    expect(hasLineWrapping()).toBe(true);
    expect(container.querySelector(".notice-session")).toBeNull();
    const editable = container.querySelector<HTMLElement>(".cm-content");
    expect(editable?.getAttribute("contenteditable")).toBe("true");
  });
});

describe("App cursor position in the status bar", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function positionText(): string | null {
    return container.querySelector(".statusbar-position")?.textContent ?? null;
  }

  it("shows the initial position and follows typing in the current document", async () => {
    await act(async () => {
      root.render(<App />);
    });

    expect(positionText()).toBe("Ln 1, Col 1");

    const editable = container.querySelector<HTMLElement>(".cm-content")!;
    await act(async () => {
      editable.textContent = "ab";
      editable.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "ab",
        }),
      );
      await Promise.resolve();
    });

    expect(positionText()).toBe("Ln 1, Col 3");
    // 位置更新不影响内容脏状态语义。
    expect(container.querySelector(".statusbar")?.textContent).toContain(
      "Modified",
    );
  });

  it("hides the position in WYSIWYG and restores it when returning to the source view", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/notes.md",
          displayName: "notes.md",
          byteCount: 4,
          encoding: "utf8",
          lineEnding: "lf",
          fingerprint: { sizeBytes: 4, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("# hi").buffer;
      }
      if (cmd === "initialize_word_wrap_menu") {
        return undefined;
      }
      if (cmd === "refresh_external_document") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    expect(positionText()).toBe("Ln 1, Col 1");

    await act(async () => {
      dispatchWysiwygMenu();
    });
    expect(positionText()).toBeNull();

    await act(async () => {
      dispatchWysiwygMenu();
    });
    expect(positionText()).toBe("Ln 1, Col 1");
  });

  it("keeps showing the position in Markdown Preview and does not leak across tabs", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/notes.md",
          displayName: "notes.md",
          byteCount: 4,
          encoding: "utf8",
          lineEnding: "lf",
          fingerprint: { sizeBytes: 4, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("# hi").buffer;
      }
      if (cmd === "initialize_word_wrap_menu") {
        return undefined;
      }
      if (cmd === "refresh_external_document") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchPreviewMenu();
    });
    // Preview 左侧源码区仍存在：位置继续显示，并跟随光标移动。
    const editorHost = container.querySelector<HTMLElement>(".cm-editor")!;
    const view = EditorView.findFromDOM(editorHost)!;
    await act(async () => {
      view.dispatch({ selection: { anchor: 0, head: 3 } });
    });
    expect(positionText()).toBe("Ln 1, Col 4");

    // 新建标签后位置跟随新文档，不显示上一视图的陈旧坐标。
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    expect(positionText()).toBe("Ln 1, Col 1");
  });
});

describe("App column ruler", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    const storage = installLocalStorageStub();
    storage.setItem("textora.wordWrapEnabled", "false");
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    removeLocalStorageStub();
  });

  function ruler(): Element | null {
    return container.querySelector(".column-ruler");
  }

  async function emitWordWrap(enabled: boolean) {
    await vi.waitFor(() => {
      expect(tauriEventMock.wordWrapHandler).toBeTypeOf("function");
    });
    await act(async () => {
      tauriEventMock.wordWrapHandler?.({ enabled });
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  async function emitColumnRuler(enabled: boolean) {
    await vi.waitFor(() => {
      expect(tauriEventMock.columnRulerHandler).toBeTypeOf("function");
    });
    await act(async () => tauriEventMock.columnRulerHandler?.({ enabled }));
  }

  it("restores the independently stored ruler value before enabling its native menu", async () => {
    window.localStorage.setItem("textora.columnRulerVisible", "false");
    await act(async () => root.render(<App />));
    expect(invokeMock).toHaveBeenCalledWith("initialize_column_ruler_menu", { enabled: false });
    expect(ruler()).toBeNull();
    expect(container.querySelector(".cm-lineWrapping")).toBeNull();
    await emitColumnRuler(true);
    expect(ruler()).not.toBeNull();
    expect(window.localStorage.getItem("textora.columnRulerVisible")).toBe("true");
    expect(window.localStorage.getItem("textora.wordWrapEnabled")).toBe("false");
  });

  it("falls back to showing the ruler and keeps a later toggle when storage writes fail", async () => {
    const storage = window.localStorage;
    storage.setItem("textora.columnRulerVisible", "invalid");
    await act(async () => root.render(<App />));
    expect(invokeMock).toHaveBeenCalledWith("initialize_column_ruler_menu", { enabled: true });
    expect(ruler()).not.toBeNull();
    const fail = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("storage unavailable"); });
    try {
      await emitColumnRuler(false);
      expect(ruler()).toBeNull();
      expect(container.querySelector(".cm-lineWrapping")).toBeNull();
      expect(storage.getItem("textora.columnRulerVisible")).toBe("invalid");
    } finally {
      fail.mockRestore();
    }
  });

  it("shows the ruler in source and preview modes, hiding it in WYSIWYG and soft wrap", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-md",
          path: "/tmp/notes.md",
          displayName: "notes.md",
          byteCount: 4,
          encoding: "utf8",
          lineEnding: "lf",
          fingerprint: { sizeBytes: 4, sha256: "md" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("# hi").buffer;
      }
      if (cmd === "initialize_word_wrap_menu" || cmd === "initialize_column_ruler_menu") {
        return undefined;
      }
      if (cmd === "refresh_external_document") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    // 存储偏好为关闭软换行：源码视图上方出现标尺。
    expect(ruler()).not.toBeNull();

    await act(async () => {
      dispatchOpenMenu();
    });
    // Markdown Preview 左侧源码区仍显示标尺。
    await act(async () => {
      dispatchPreviewMenu();
    });
    expect(ruler()).not.toBeNull();

    // WYSIWYG 没有源码编辑器：标尺隐藏。
    await act(async () => {
      dispatchWysiwygMenu();
    });
    expect(ruler()).toBeNull();

    // 预先关闭偏好，即使当前 WYSIWYG 没有源码区，也应在返回 Preview 时应用。
    await emitColumnRuler(false);

    await act(async () => {
      dispatchWysiwygMenu();
    });
    expect(ruler()).toBeNull();
    expect(container.querySelector(".statusbar-position")).not.toBeNull();
    expect(tauriEventMock.editorMenu.saveAvailable).toBe(false);
    await emitColumnRuler(true);
    expect(ruler()).not.toBeNull();

    // 重新开启软换行：标尺隐藏。
    await emitWordWrap(true);
    expect(ruler()).toBeNull();
    await emitColumnRuler(false);
    await emitWordWrap(false);
    expect(ruler()).toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>(".new-tab-button")?.click());
    expect(ruler()).toBeNull();
    await emitColumnRuler(true);
    expect(ruler()).not.toBeNull();
  });
});

describe("App syntax mode menu", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function syntaxMenuCalls(): unknown[][] {
    return invokeMock.mock.calls.filter((call) => call[0] === "update_syntax_menu");
  }

  function lastSyntaxMenuCall(): unknown[] {
    const calls = syntaxMenuCalls();
    return calls[calls.length - 1];
  }

  function statusLanguage(): string {
    return container.querySelector(".statusbar-language")?.textContent ?? "";
  }

  async function emitSyntaxMode(mode: string) {
    await vi.waitFor(() => {
      expect(tauriEventMock.syntaxModeHandler).toBeTypeOf("function");
    });
    await act(async () => {
      tauriEventMock.syntaxModeHandler?.({ mode });
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  async function clickTabButton(selector: string, index: number) {
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(selector)[index]?.click();
      await Promise.resolve();
    });
  }

  it("initializes the menu with Plain Text for a fresh untitled tab", async () => {
    await act(async () => {
      root.render(<App />);
    });

    expect(statusLanguage()).toBe("Plain Text");
    await vi.waitFor(() => {
      expect(syntaxMenuCalls().length).toBeGreaterThan(0);
    });
    expect(lastSyntaxMenuCall()).toEqual([
      "update_syntax_menu",
      { available: true, checkedMode: "plain-text" },
    ]);
  });

  it("adopts a selection on the active unsaved tab without dirtying it", async () => {
    await act(async () => {
      root.render(<App />);
    });

    await emitSyntaxMode("java");

    expect(statusLanguage()).toBe("Java");
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: true, checkedMode: "java" },
      ]);
    });
    // 临时选择不产生脏状态，也不改动内容。
    expect(container.querySelector(".statusbar")?.textContent).not.toContain(
      "Modified",
    );
    expect(container.querySelector(".cm-line")?.textContent).toBe("");
  });

  it("keeps per-tab isolation and resyncs the menu after tab changes", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    await clickTabButton(".new-tab-button", 0);
    expect(statusLanguage()).toBe("Plain Text");
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: true, checkedMode: "plain-text" },
      ]);
    });

    await emitSyntaxMode("sql");
    expect(statusLanguage()).toBe("SQL");

    // 切回第一个标签：恢复各自的临时选择，菜单勾选同步。
    await clickTabButton(".document-tab-select", 0);
    expect(statusLanguage()).toBe("Java");
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: true, checkedMode: "java" },
      ]);
    });

    // 关闭第二个标签后活动标签仍是 Untitled，菜单保持一致。
    await clickTabButton(".document-tab-close", 1);
    expect(statusLanguage()).toBe("Java");
    expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
      "Untitled",
    );
  });

  it("disables the menu for saved tabs and refuses to override their language", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await vi.waitFor(() => {
      expect(syntaxMenuCalls().length).toBeGreaterThan(0);
    });

    await act(async () => {
      dispatchOpenMenu();
    });
    await vi.waitFor(() => {
      expect(statusLanguage()).toBe("Plain Text");
      expect(
        container.querySelector(".document-tab.is-active")?.textContent,
      ).toContain("notes.txt");
    });
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: false, checkedMode: null },
      ]);
    });

    await emitSyntaxMode("java");
    expect(statusLanguage()).toBe("Plain Text");
    expect(lastSyntaxMenuCall()).toEqual([
      "update_syntax_menu",
      { available: false, checkedMode: null },
    ]);
  });

  it("ignores unsupported mode payloads", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await vi.waitFor(() => {
      expect(syntaxMenuCalls().length).toBeGreaterThan(0);
    });
    const callsBefore = syntaxMenuCalls().length;

    await emitSyntaxMode("cobol");

    expect(statusLanguage()).toBe("Plain Text");
    expect(syntaxMenuCalls().length).toBe(callsBefore);
  });

  it("survives menu sync failures without blocking the editor state", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "update_syntax_menu") {
        throw new Error("menu unavailable");
      }
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      return undefined;
    });
    await act(async () => {
      root.render(<App />);
    });
    await vi.waitFor(() => {
      expect(syntaxMenuCalls().length).toBeGreaterThan(0);
    });

    await emitSyntaxMode("rust");

    expect(statusLanguage()).toBe("Rust");
    expect(container.querySelector(".cm-content")).not.toBeNull();
  });

  it.each(["pdf", "docx"] as const)("exports the unsaved Markdown snapshot as %s from the native menu without changing source", async (format) => {
    let finish: (saved: boolean) => void = () => {};
    const pending = new Promise<boolean>((resolve) => { finish = resolve; });
    const backend = invokeMock.getMockImplementation();
    invokeMock.mockImplementation((cmd: string, ...args: unknown[]) => cmd === `export_markdown_${format}` ? pending : backend?.(cmd, ...args));
    await act(async () => root.render(<App />));
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.openAvailable).toBe(true));
    // 工具栏已整体移除；未保存标签只有在 Syntax 选为 Markdown 后才启用原生入口。
    expect(container.querySelector(".markdown-export-select")).toBeNull();
    expect(container.querySelector("select")).toBeNull();
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(false);
    await emitSyntaxMode("markdown");
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(true);
    const editable = container.querySelector<HTMLElement>(".cm-content");
    const view = editable ? EditorView.findFromDOM(editable) : null;
    if (!view) throw new Error("missing source editor");
    await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "# 未保存内容\n\n**格式**" } }));
    await act(async () => dispatchExportMenu(format));
    await vi.waitFor(() => expect(invokeMock.mock.calls.some(([cmd]) => cmd === `export_markdown_${format}`)).toBe(true));
    if (format === "pdf") expect(document.getElementById("markdown-export-root")?.innerHTML).toContain("<strong>格式</strong>");
    else {
      const call = invokeMock.mock.calls.find(([cmd]) => cmd === "export_markdown_docx");
      expect(call?.[1]).toBeInstanceOf(Uint8Array);
      expect(call?.[2]?.headers?.["textora-export-filename"]).toContain(".docx");
    }
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(false);
    expect(view.contentDOM.getAttribute("contenteditable")).toBe("false");
    const before = view.state.doc.toString();
    await act(async () => { finish(false); await pending; });
    await vi.waitFor(() => expect(document.getElementById("markdown-export-root")).toBeNull());
    expect(view.state.doc.toString()).toBe(before);
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(true));
    expect(view.contentDOM.getAttribute("contenteditable")).toBe("true");
    expect(container.querySelector(".dirty-dot")).not.toBeNull();
  });

  it.each(["pdf", "docx"] as const)("restores editing after a failed %s export from the native menu", async (format) => {
    const backend = invokeMock.getMockImplementation();
    invokeMock.mockImplementation((cmd: string, ...args: unknown[]) => cmd === `export_markdown_${format}`
      ? Promise.reject("Cannot save export") : backend?.(cmd, ...args));
    await act(async () => root.render(<App />));
    await emitSyntaxMode("markdown");
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(true));
    await act(async () => dispatchExportMenu(format));
    await vi.waitFor(() => expect(container.querySelector(".notice-export")?.textContent).toContain("Cannot save export"));
    expect(document.getElementById("markdown-export-root")).toBeNull();
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(true);
    expect(container.querySelector(".cm-content")?.getAttribute("contenteditable")).toBe("true");
  });

  it("keeps source numbering and Preview aligned after deleting an ordered item", async () => {
    await act(async () => root.render(<App />));
    await emitSyntaxMode("markdown");
    const editable = container.querySelector<HTMLElement>(".cm-content");
    const view = editable ? EditorView.findFromDOM(editable) : null;
    if (!view) throw new Error("missing source editor");
    const source = "1. 搭建环境\n2. 删除项\n3. 归档日志\n4. 收集统计";
    await act(async () => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source } });
      dispatchPreviewMenu();
    });
    await act(async () => {
      view.dispatch({ changes: { from: source.indexOf("2."), to: source.indexOf("3.") },
        userEvent: "delete.selection" });
    });
    expect(view.state.doc.toString()).toBe("1. 搭建环境\n2. 归档日志\n3. 收集统计");
    expect(Array.from(container.querySelectorAll(".markdown-preview-content ol li"), (li) => li.textContent))
      .toEqual(["搭建环境", "归档日志", "收集统计"]);
    await act(async () => {
      dispatchPreviewMenu();
    });
    expect(view.state.doc.toString()).toBe("1. 搭建环境\n2. 归档日志\n3. 收集统计");
  });

  it("keeps an Untitled Markdown document responsive through Preview and WYSIWYG heading input", async () => {
    await act(async () => root.render(<App />));
    await emitSyntaxMode("markdown");
    await act(async () => {
      dispatchPreviewMenu();
    });
    const editable = container.querySelector<HTMLElement>(".cm-content");
    const view = editable === null ? null : EditorView.findFromDOM(editable);
    if (!view) throw new Error("missing source editor");
    for (const text of ["#", "##", "## ", "##\t", "## Title", "## "]) {
      await act(async () => {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      });
      expect(view.state.doc.toString()).toBe(text);
      expect(container.querySelector(".markdown-preview-content")?.textContent).toBe(
        text === "## Title" ? "Title" : text.trim(),
      );
    }
    await act(async () => {
      dispatchWysiwygMenu();
    });
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    for (const text of ["## ", "##\t", "## Title"]) {
      const span = container.querySelector(".markdown-wysiwyg-editor .wysiwyg-inline-text");
      if (!span) throw new Error("missing editable WYSIWYG text");
      await act(async () => {
        span.textContent = text;
        span.dispatchEvent(new InputEvent("input", { bubbles: true }));
      });
      expect(container.querySelector('[contenteditable="plaintext-only"]')).not.toBeNull();
    }
    expect(container.querySelector(".is-h2 .wysiwyg-inline-text")?.textContent).toBe("Title");
    await act(async () => {
      dispatchPreviewMenu();
    });
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();
    expect(container.querySelector(".markdown-preview-content h2")?.textContent).toBe("Title");
    expect(container.querySelector(".cm-content")?.textContent).toBe("## Title");
  });

  it("gives an Untitled Markdown tab the same Preview, WYSIWYG, and Format capabilities", async () => {
    await act(async () => {
      root.render(<App />);
    });

    const content = "# Draft\n\n```js\nconst value={ok:true}\n```";
    const editable = container.querySelector<HTMLElement>(".cm-content");
    const view = editable === null ? null : EditorView.findFromDOM(editable);
    expect(view).not.toBeNull();
    await act(async () => {
      view?.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: content },
        selection: EditorSelection.cursor(content.indexOf("const")),
      });
    });

    await emitSyntaxMode("markdown");
    expect(statusLanguage()).toBe("Markdown");
    expect(tauriEventMock.editorMenu.viewMode.previewAvailable).toBe(true);
    expect(tauriEventMock.editorMenu.formatCodeBlockAvailable).toBe(true);

    await act(async () => {
      dispatchFormatMenu();
    });
    expect(view?.state.doc.toString()).toContain(
      "const value = { ok: true };",
    );

    await act(async () => {
      dispatchPreviewMenu();
    });
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(container.querySelector(".markdown-preview-content")?.innerHTML).toContain(
      "<h1>Draft</h1>",
    );

    await act(async () => {
      dispatchWysiwygMenu();
    });
    expect(container.querySelector(".markdown-preview-pane")).toBeNull();
    expect(container.querySelector(".markdown-wysiwyg-editor")).not.toBeNull();

    await emitSyntaxMode("plain-text");
    expect(statusLanguage()).toBe("Plain Text");
    expect(tauriEventMock.editorMenu.viewMode.previewAvailable).toBe(false);
    expect(container.querySelector(".markdown-wysiwyg-editor")).toBeNull();
    expect(container.querySelector(".cm-content")?.textContent).toContain("# Draft");
  });

  it("gives each Untitled tab the format capabilities selected by its own Syntax", async () => {
    await act(async () => {
      root.render(<App />);
    });

    await emitSyntaxMode("markdown");
    await act(async () => {
      dispatchPreviewMenu();
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    expect(statusLanguage()).toBe("Plain Text");
    expect(tauriEventMock.editorMenu.viewMode.previewAvailable).toBe(false);

    await emitSyntaxMode("mermaid");
    expect(statusLanguage()).toBe("Mermaid");
    expect(tauriEventMock.editorMenu.viewMode.previewAvailable).toBe(true);
    expect(tauriEventMock.editorMenu.viewMode.wysiwygAvailable).toBe(false);

    const editable = container.querySelector<HTMLElement>(".cm-content");
    const view = editable === null ? null : EditorView.findFromDOM(editable);
    await act(async () => {
      view?.dispatch({ changes: { from: 0, insert: "flowchart TD\nA-->B" } });
      dispatchPreviewMenu();
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".mermaid-preview-content")?.innerHTML).toContain(
        "A--&gt;B",
      );
    });

    await clickTabButton(".document-tab-select", 0);
    expect(statusLanguage()).toBe("Markdown");
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(container.querySelector(".mermaid-preview-pane")).toBeNull();
  });

  it("discards delayed Markdown formatting after the Untitled Syntax changes", async () => {
    const content = "```js\nconst value={ok:true}\n```";
    await act(async () => {
      root.render(<App />);
    });
    const editable = container.querySelector<HTMLElement>(".cm-content");
    const view = editable === null ? null : EditorView.findFromDOM(editable);
    await act(async () => {
      view?.dispatch({
        changes: { from: 0, insert: content },
        selection: EditorSelection.cursor(content.indexOf("const")),
      });
    });
    await emitSyntaxMode("markdown");

    prettierGate.arm();
    await act(async () => {
      dispatchFormatMenu();
    });
    await prettierGate.waitUntilStarted();
    await emitSyntaxMode("plain-text");
    await act(async () => {
      prettierGate.release();
      await prettierGate.waitUntilCompleted();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(view?.state.doc.toString()).toBe(content);
    expect(tauriEventMock.editorMenu.formatCodeBlockAvailable).toBe(false);
    expect(container.querySelector(".notice-format-fence")).toBeNull();
  });

  it("clears Markdown format feedback when the Untitled Syntax changes", async () => {
    const content = "```xml\n<node/>\n```";
    await act(async () => {
      root.render(<App />);
    });
    const editable = container.querySelector<HTMLElement>(".cm-content");
    const view = editable === null ? null : EditorView.findFromDOM(editable);
    await act(async () => {
      view?.dispatch({
        changes: { from: 0, insert: content },
        selection: EditorSelection.cursor(content.indexOf("<node")),
      });
    });
    await emitSyntaxMode("markdown");
    await act(async () => {
      dispatchFormatMenu();
    });
    expect(container.querySelector(".notice-format-fence")).not.toBeNull();

    await emitSyntaxMode("plain-text");
    expect(container.querySelector(".notice-format-fence")).toBeNull();
  });

  it("ignores menu selections while the session restore is still pending", async () => {
    sessionCommandsMock.restoreSteps = [new Promise<never>(() => {})];
    await act(async () => {
      root.render(<App />);
    });

    await emitSyntaxMode("java");

    expect(statusLanguage()).toBe("Plain Text");
    expect(syntaxMenuCalls()).toHaveLength(0);
  });

  it("disables the menu while the save panel is open and restores it after cancel", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: true, checkedMode: "java" },
      ]);
    });

    // 首次保存面板打开即进入交互锁定：菜单禁用并清除勾选。
    await act(async () => {
      dispatchSaveMenu();
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-dialog")).not.toBeNull();
    });
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: false, checkedMode: null },
      ]);
    });

    // 锁定期间菜单事件被忽略，不改变标签临时模式。
    await emitSyntaxMode("sql");
    expect(statusLanguage()).toBe("Java");
    expect(lastSyntaxMenuCall()).toEqual([
      "update_syntax_menu",
      { available: false, checkedMode: null },
    ]);

    // 取消面板解锁后恢复可用并重新勾选原临时模式。
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".save-as-dialog .confirm-cancel")
        ?.click();
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-dialog")).toBeNull();
    });
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: true, checkedMode: "java" },
      ]);
    });
  });

  it("keeps the menu disabled while a save conflict is pending", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "select_and_open_document") {
        return {
          id: "doc-menu-conflict",
          path: "/tmp/conflict.txt",
          displayName: "conflict.txt",
          byteCount: 5,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 5, sha256: "old" },
          readOnly: false,
        };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode("Hello").buffer;
      }
      if (cmd === "save_document") {
        throw { code: "save-conflict-content-changed", message: "conflict" };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    await vi.waitFor(() => {
      expect(statusLanguage()).toBe("Plain Text");
      expect(
        container.querySelector(".document-tab.is-active")?.textContent,
      ).toContain("conflict.txt");
    });

    await act(async () => {
      const editable = container.querySelector<HTMLElement>(".cm-content");
      editable!.textContent = "Local edit";
      editable!.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "Local edit",
        }),
      );
    });
    await act(async () => {
      dispatchSaveMenu();
    });

    // 冲突等待期间处于交互锁定：菜单保持禁用且无勾选。
    await vi.waitFor(() => {
      expect(container.querySelector(".notice-conflict")).not.toBeNull();
    });
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: false, checkedMode: null },
      ]);
    });
  });
});

describe("App markdown export menu", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    // 用例中途失败时挂起的导出不会自行清理打印快照。
    document.getElementById("markdown-export-root")?.remove();
  });

  type Sample = { id: string; path: string; content: string; readOnly?: boolean };
  const notes: Sample = { id: "doc-export-notes", path: "/tmp/export/notes.md", content: "# Notes\n\nSaved body\n" };
  const second: Sample = { id: "doc-export-second", path: "/tmp/export/second.md", content: "# Second\n" };
  const locked: Sample = { id: "doc-export-locked", path: "/tmp/export/locked.md", content: "# Locked\n", readOnly: true };
  const plain: Sample = { id: "doc-export-plain", path: "/tmp/export/plain.txt", content: "Plain text\n" };
  const diagram: Sample = { id: "doc-export-diagram", path: "/tmp/export/diagram.mmd", content: "graph TD;\n  A-->B;\n" };

  function descriptor(file: Sample) {
    return {
      id: file.id,
      path: file.path,
      displayName: file.path.slice(file.path.lastIndexOf("/") + 1),
      byteCount: 5,
      encoding: { utf8: { bom: false } },
      lineEnding: "lf",
      fingerprint: { sizeBytes: 5, sha256: file.id },
      readOnly: file.readOnly ?? false,
    };
  }

  // 读取内容按文档 id 返回；未挂起的导出请求默认返回成功（用户确认保存）。
  function mockBackend(...files: Sample[]) {
    const contents = Object.fromEntries(files.map((file) => [file.id, file.content]));
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "read_document_content") {
        return new TextEncoder().encode(contents[(args as { id: string }).id] ?? "").buffer;
      }
      if (cmd === "refresh_external_document") return null;
      if (cmd === "prepare_save_as") return { fileName: "notes", directory: null };
      if (cmd === "update_syntax_menu" || cmd === "initialize_word_wrap_menu" || cmd === "initialize_column_ruler_menu") {
        return undefined;
      }
      if (cmd === "export_markdown_pdf" || cmd === "export_markdown_docx") return true;
      throw new Error(`unexpected invoke ${cmd}`);
    });
  }

  async function openThroughSystemQueue(...files: Sample[]) {
    sessionCommandsMock.systemOpenResults.push(
      ...files.map((file) => ({ kind: "opened", source: "drag-drop", descriptor: descriptor(file) })),
    );
    await emitSystemOpenRequest();
  }

  function exportCalls(): unknown[][] {
    return invokeMock.mock.calls.filter(
      ([cmd]) => cmd === "export_markdown_pdf" || cmd === "export_markdown_docx",
    );
  }

  function activeTabName(): string {
    return container.querySelector(".document-tab.is-active .document-tab-title")?.textContent ?? "";
  }

  async function activateTab(name: string) {
    const tab = Array.from(container.querySelectorAll<HTMLButtonElement>(".document-tab-select"))
      .find((item) => item.querySelector(".document-tab-title")?.textContent === name);
    await act(async () => {
      tab?.click();
      await Promise.resolve();
    });
  }

  async function emitSyntaxMode(mode: string) {
    await vi.waitFor(() => {
      expect(tauriEventMock.syntaxModeHandler).toBeTypeOf("function");
    });
    await act(async () => {
      tauriEventMock.syntaxModeHandler?.({ mode });
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  function editorView() {
    return EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
  }

  it("enables Export for Markdown in source, Preview and WYSIWYG views, including read-only, without a toolbar duplicate", async () => {
    mockBackend(notes, locked);
    await act(async () => root.render(<App />));
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.openAvailable).toBe(true));
    // 新建 Untitled 默认 Plain Text：原生入口禁用，工具栏已整体移除，没有导出控件。
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(false);
    expect(container.querySelector(".markdown-export-select")).toBeNull();
    expect(container.querySelector("select")).toBeNull();

    await openThroughSystemQueue(notes);
    await vi.waitFor(() => expect(activeTabName()).toBe("notes.md"));
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(true);

    await act(async () => dispatchPreviewMenu());
    expect(container.querySelector(".markdown-preview-pane")).not.toBeNull();
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(true);

    await act(async () => dispatchWysiwygMenu());
    expect(container.querySelector('[aria-label="Markdown WYSIWYG editor"]')).not.toBeNull();
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(true);

    await act(async () => dispatchWysiwygMenu());
    expect(container.querySelector('[aria-label="Markdown WYSIWYG editor"]')).toBeNull();
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(true);

    // 只读文档同样可以导出。
    await openThroughSystemQueue(locked);
    await vi.waitFor(() => expect(activeTabName()).toBe("locked.md"));
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(true);
  });

  it("disables Export for other languages and while the Save As panel is open", async () => {
    mockBackend(plain, diagram, notes);
    await act(async () => root.render(<App />));
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.openAvailable).toBe(true));

    await openThroughSystemQueue(plain);
    await vi.waitFor(() => expect(activeTabName()).toBe("plain.txt"));
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(false);

    await openThroughSystemQueue(diagram);
    await vi.waitFor(() => expect(activeTabName()).toBe("diagram.mmd"));
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(false);

    await openThroughSystemQueue(notes);
    await vi.waitFor(() => expect(activeTabName()).toBe("notes.md"));
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(true);

    // 另存为面板打开期间禁用；当前版本的命令也不得发起导出。
    await act(async () => dispatchSaveAsMenu());
    await vi.waitFor(() => expect(container.querySelector(".save-as-dialog")).not.toBeNull());
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(false));
    await act(async () => {
      dispatchExportMenu("pdf");
      dispatchExportMenu("docx");
    });
    expect(exportCalls()).toEqual([]);

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-cancel")?.click();
    });
    await vi.waitFor(() => expect(container.querySelector(".save-as-dialog")).toBeNull());
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(true));
  });

  it("keeps Export disabled for a restored Markdown tab until the session restore finishes", async () => {
    mockBackend(notes);
    let finishRestore = () => {};
    sessionCommandsMock.restoreSteps = [
      { kind: "started", total: 1, activeIndex: 0 },
      { kind: "item", descriptor: descriptor(notes), manifestIndex: 0 },
      new Promise<{ kind: "done" }>((resolve) => {
        finishRestore = () => resolve({ kind: "done" });
      }),
    ];
    await act(async () => root.render(<App />));
    // 恢复收尾前活动标签仍是占位 Untitled，恢复出的 Markdown 只在后台。
    await vi.waitFor(() =>
      expect(Array.from(container.querySelectorAll(".document-tab-title"), (node) => node.textContent))
        .toContain("notes.md"),
    );
    expect(activeTabName()).toBe("Untitled");
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(false);

    await act(async () => {
      dispatchExportMenu("pdf");
      dispatchExportMenu("docx");
    });
    expect(exportCalls()).toEqual([]);

    await act(async () => {
      finishRestore();
    });
    await vi.waitFor(() => expect(activeTabName()).toBe("notes.md"));
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(true));
  });

  it.each(["pdf", "docx"] as const)("exports the unsaved marker as %s from a saved file and keeps the source path, bytes and dirty state", async (format) => {
    mockBackend(notes);
    let finish: (saved: boolean) => void = () => {};
    const pending = new Promise<boolean>((resolve) => { finish = resolve; });
    const backend = invokeMock.getMockImplementation();
    invokeMock.mockImplementation((cmd: string, ...args: unknown[]) =>
      cmd === `export_markdown_${format}` ? pending : backend?.(cmd, ...args));
    await act(async () => root.render(<App />));
    await openThroughSystemQueue(notes);
    await vi.waitFor(() => expect(activeTabName()).toBe("notes.md"));
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(true));
    expect(container.querySelector(".dirty-dot")).toBeNull();

    const view = editorView();
    const marker = `UNSAVED-${format}-7f3a`;
    await act(async () => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: `${notes.content}${marker}\n` } });
    });
    expect(container.querySelector(".dirty-dot")).not.toBeNull();
    const source = view.state.doc.toString();

    await act(async () => dispatchExportMenu(format));
    await vi.waitFor(() => expect(exportCalls()).toHaveLength(1));
    const call = exportCalls()[0];
    expect(call[0]).toBe(`export_markdown_${format}`);
    // 输出取自发起当下的未保存内容。
    if (format === "pdf") {
      expect(call[1]).toEqual({ fileName: "notes.pdf" });
      expect(document.getElementById("markdown-export-root")?.innerHTML).toContain(marker);
    } else {
      const zip = await JSZip.loadAsync(call[1] as Uint8Array);
      expect(await zip.file("word/document.xml")!.async("string")).toContain(marker);
      expect((call[2] as { headers: Record<string, string> }).headers["textora-export-filename"]).toBe("notes.docx");
    }
    // 导出期间锁定编辑，结束后恢复；源文件未被保存或改写，路径与脏状态保留。
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(false);
    expect(view.contentDOM.getAttribute("contenteditable")).toBe("false");
    expect(activeTabName()).toBe("notes.md");

    await act(async () => { finish(true); await pending; });
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(true));
    expect(document.getElementById("markdown-export-root")).toBeNull();
    expect(container.querySelector(".notice-export")?.textContent).toContain(
      format === "pdf" ? "PDF exported." : "Word document exported.",
    );
    expect(view.state.doc.toString()).toBe(source);
    expect(view.contentDOM.getAttribute("contenteditable")).toBe("true");
    expect(activeTabName()).toBe("notes.md");
    expect(container.querySelector(".dirty-dot")).not.toBeNull();
    expect(invokeMock.mock.calls.some(([cmd]) => String(cmd).startsWith("save_document"))).toBe(false);
  });

  it("rejects stale, cross-tab, language-changed and locked export events", async () => {
    mockBackend(notes, second);
    await act(async () => root.render(<App />));
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.openAvailable).toBe(true));

    // 语言改变：切回 Plain Text 后，旧版本事件和当前版本事件都不得导出。
    await emitSyntaxMode("markdown");
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(true));
    const untitledRevision = tauriEventMock.editorMenu.revision;
    await emitSyntaxMode("java");
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(false));
    await act(async () => {
      dispatchExportMenu("pdf", untitledRevision);
      dispatchExportMenu("docx");
    });
    expect(exportCalls()).toEqual([]);

    // 跨标签：后台标签的菜单版本不能作用于当前活动标签。
    await openThroughSystemQueue(notes, second);
    await vi.waitFor(() => expect(activeTabName()).toBe("second.md"));
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(true);
    const secondRevision = tauriEventMock.editorMenu.revision;
    await activateTab("notes.md");
    expect(activeTabName()).toBe("notes.md");
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(true);
    await act(async () => dispatchExportMenu("pdf", secondRevision));
    expect(exportCalls()).toEqual([]);
  });

  it("starts only one export while requests repeat or alternate formats", async () => {
    mockBackend(notes);
    let finish: (saved: boolean) => void = () => {};
    const pending = new Promise<boolean>((resolve) => { finish = resolve; });
    const backend = invokeMock.getMockImplementation();
    invokeMock.mockImplementation((cmd: string, ...args: unknown[]) =>
      cmd === "export_markdown_pdf" || cmd === "export_markdown_docx" ? pending : backend?.(cmd, ...args));
    await act(async () => root.render(<App />));
    await openThroughSystemQueue(notes);
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(true));

    // 菜单尚未变灰时同一拍内连续点选并交替格式。
    await act(async () => {
      dispatchExportMenu("pdf");
      dispatchExportMenu("pdf");
      dispatchExportMenu("docx");
    });
    await vi.waitFor(() => expect(exportCalls()).toHaveLength(1));
    expect(exportCalls()[0]).toEqual(["export_markdown_pdf", { fileName: "notes.pdf" }]);
    expect(tauriEventMock.editorMenu.exportAvailable).toBe(false);

    // 导出尚未结束时再次点选，仍只有一次请求。
    await act(async () => {
      dispatchExportMenu("docx");
      dispatchExportMenu("pdf");
    });
    expect(exportCalls()).toHaveLength(1);
    expect(document.getElementById("markdown-export-root")).not.toBeNull();

    // 取消后恢复可用性，可以再次发起另一格式。
    await act(async () => { finish(false); await pending; });
    await vi.waitFor(() => expect(tauriEventMock.editorMenu.exportAvailable).toBe(true));
    expect(document.getElementById("markdown-export-root")).toBeNull();
    expect(container.querySelector(".notice-export")).toBeNull();
    await act(async () => dispatchExportMenu("docx"));
    await vi.waitFor(() => expect(exportCalls()).toHaveLength(2));
    await vi.waitFor(() => expect(exportCalls()[1]?.[0]).toBe("export_markdown_docx"));
  });
});

describe("App first-save file name", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    invokeMock.mockReset();
    resetTauriWindowMock();
    setupInvoke();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function statusLanguage(): string {
    return container.querySelector(".statusbar-language")?.textContent ?? "";
  }

  function syntaxMenuCalls(): unknown[][] {
    return invokeMock.mock.calls.filter((call) => call[0] === "update_syntax_menu");
  }

  function lastSyntaxMenuCall(): unknown[] {
    const calls = syntaxMenuCalls();
    return calls[calls.length - 1];
  }

  async function emitSyntaxMode(mode: string) {
    await vi.waitFor(() => {
      expect(tauriEventMock.syntaxModeHandler).toBeTypeOf("function");
    });
    await act(async () => {
      tauriEventMock.syntaxModeHandler?.({ mode });
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  /** 打开首次保存面板并等待准备完成（输入框变为可用），返回文件名输入框。 */
  async function openFirstSavePanel(): Promise<HTMLInputElement | null> {
    await act(async () => {
      dispatchSaveMenu();
    });
    return vi.waitFor(() => {
      const input = container.querySelector<HTMLInputElement>(
        '.save-as-dialog input[type="text"]',
      );
      expect(input?.disabled ?? true).toBe(false);
      return input;
    });
  }

  async function setPanelFileName(
    input: HTMLInputElement | null | undefined,
    value: string,
  ) {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(input, value);
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  async function clickPanelButton(selector: string) {
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(`.save-as-dialog ${selector}`)
        ?.click();
    });
  }

  function backendCalls(command: string): unknown[][] {
    return invokeMock.mock.calls.filter((call) => call[0] === command);
  }

  function writtenSaveHeaders(): Record<string, string> {
    const call = backendCalls("save_document_as_at")[0];
    return (call?.[2] as { headers: Record<string, string> }).headers;
  }

  /** 每次目标预览使用的目录授权与最终文件名。 */
  function previewedTargets(): unknown[] {
    return backendCalls("preview_save_target").map((call) => {
      const { directoryId, fileName } = call[1] as {
        directoryId: string;
        fileName: string;
      };
      return { directoryId, fileName };
    });
  }

  /** 在活动编辑器输入内容，形成未保存编辑。 */
  async function editDraft(content: string) {
    const editable = container.querySelector<HTMLElement>(".cm-content");
    await act(async () => {
      if (editable !== null) {
        editable.textContent = content;
        editable.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            inputType: "insertText",
            data: content,
          }),
        );
      }
      await Promise.resolve();
    });
  }

  /**
   * 首次保存补全用例的后端：prepare 默认发放 tmp 目录授权，选择目录返回 documents 授权；
   * 目标预览按目录授权与最终文件名决定，写入按提交的文件名 header 生成描述符。
   */
  function mockFirstSaveBackend(config: {
    prepare?: (documentId: string | null) => unknown;
    preview?: (target: { directoryId: string; fileName: string }) => unknown;
    save?: (fileName: string, directoryId: string) => unknown;
    /** 首次写入以此错误拒绝，模拟目标在预览后出现或变化；之后的写入成功。 */
    rejectFirstSave?: unknown;
    openedDocument?: unknown;
  } = {}) {
    let firstSave = true;
    invokeMock.mockImplementation(
      async (
        cmd: string,
        args?: unknown,
        options?: { headers: Record<string, string> },
      ) => {
        if (cmd === "health_check") {
          return { service: "document-core", version: "0.1.0" };
        }
        if (cmd === "select_and_open_document") {
          return config.openedDocument;
        }
        if (cmd === "read_document_content") {
          return new TextEncoder().encode("Hello").buffer;
        }
        if (cmd === "prepare_save_as") {
          return (
            config.prepare?.((args as { documentId: string | null }).documentId) ?? {
              fileName: "Untitled",
              directory: { id: "grant-default", displayName: "tmp" },
            }
          );
        }
        if (cmd === "pick_save_directory") {
          return { id: "grant-other", displayName: "documents" };
        }
        if (cmd === "preview_save_target") {
          const { directoryId, fileName } = args as {
            directoryId: string;
            fileName: string;
          };
          return (
            config.preview?.({ directoryId, fileName }) ?? {
              exists: false,
              isCurrentPath: false,
              occupiedTabId: null,
            }
          );
        }
        if (cmd === "save_document_as_at") {
          const fileName = decodeURIComponent(
            options?.headers["textora-file-name"] ?? "",
          );
          if (config.save !== undefined) {
            return config.save(fileName, options?.headers["textora-directory-id"] ?? "");
          }
          if (config.rejectFirstSave !== undefined && firstSave) {
            firstSave = false;
            throw config.rejectFirstSave;
          }
          return {
            id: "doc-saved",
            path: `/tmp/${fileName}`,
            displayName: fileName,
            byteCount: 5,
            encoding: { utf8: { bom: false } },
            lineEnding: "lf",
            fingerprint: { sizeBytes: 5, sha256: "saved" },
            readOnly: false,
          };
        }
        throw new Error(`unexpected invoke ${cmd}`);
      },
    );
  }

  /** 各次写入提交的覆盖决定。 */
  function saveDecisions(): string[] {
    return backendCalls("save_document_as_at").map(
      (call) =>
        (call[2] as { headers: Record<string, string> }).headers[
          "textora-target-decision"
        ],
    );
  }

  it("keeps the same editing history after first save and Save As", async () => {
    mockFirstSaveBackend();
    await act(async () => root.render(<App />));
    const view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => view.dispatch({ changes: { from: 0, insert: "draft" }, userEvent: "input.type" }));
    const firstName = await openFirstSavePanel();
    await setPanelFileName(firstName, "original.txt");
    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => expect(container.querySelector(".document-tab-title")?.textContent).toBe("original.txt"));
    await act(async () => { expect(undo(view)).toBe(true); });
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    await act(async () => { expect(redo(view)).toBe(true); });
    expect(container.querySelector(".statusbar")?.textContent).toContain("Saved");

    await act(async () => dispatchSaveAsMenu());
    const copyName = await vi.waitFor(() => {
      const field = container.querySelector<HTMLInputElement>('.save-as-dialog input[type="text"]');
      expect(field?.disabled).toBe(false);
      return field;
    });
    await setPanelFileName(copyName, "copy.txt");
    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => expect(container.querySelector(".document-tab-title")?.textContent).toBe("copy.txt"));
    await act(async () => { expect(undo(view)).toBe(true); });
    expect(view.state.doc.toString()).toBe("");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    await act(async () => { expect(redo(view)).toBe(true); });
    expect(view.state.doc.toString()).toBe("draft");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Saved");
  });

  it("enables the folder action after first save and invalidates an open menu during Save As", async () => {
    mockFirstSaveBackend({
      save: (fileName, directoryId) => ({
        id: "doc-saved",
        path: `/tmp/${directoryId}/${fileName}`,
        displayName: fileName,
        byteCount: 0,
        encoding: { utf8: { bom: false } },
        lineEnding: "lf",
        fingerprint: { sizeBytes: 0, sha256: "saved" },
        readOnly: false,
      }),
    });
    await act(async () => root.render(<App />));
    const tab = container.querySelector<HTMLButtonElement>(".document-tab-select")!;
    await openFileTabMenu(tab);
    expect(folderMenuItem()).toBeNull();

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "saved.txt");
    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => expect(tab.textContent).toBe("saved.txt"));
    expect(tauriEventMock.editorMenu.openContainingFolderAvailable).toBe(true);
    const originalRevision = tauriEventMock.editorMenu.revision;
    await openFileTabMenu(tab);
    const originalItem = folderMenuItem();
    expect(originalItem).not.toBeNull();

    await act(async () => dispatchSaveAsMenu());
    await vi.waitFor(() => expect(container.querySelector(".save-as-dialog")).not.toBeNull());
    expect(tauriEventMock.editorMenu.openContainingFolderAvailable).toBe(false);
    await act(async () => dispatchContainingFolderMenu());
    expect(originalItem?.isConnected).toBe(false);
    await clickPanelButton(".save-as-location-button");
    await vi.waitFor(() => expect(container.querySelector(".save-as-location")?.textContent).toContain("documents"));
    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => expect(container.querySelector(".save-as-dialog")).toBeNull());
    expect(tauriEventMock.editorMenu.openContainingFolderAvailable).toBe(true);
    await act(async () => dispatchContainingFolderMenu(originalRevision));
    expect(folderMenuItem()).toBeNull();
    expect(backendCalls("open_containing_folder")).toEqual([]);

    await openFileTabMenu(tab);
    await act(async () => folderMenuItem()!.click());
    await act(async () => dispatchContainingFolderMenu());
    expect(writtenSaveHeaders()["textora-directory-id"]).toBe("grant-default");
    expect((backendCalls("save_document_as_at")[1][2] as { headers: Record<string, string> })
      .headers["textora-directory-id"]).toBe("grant-other");
    expect(backendCalls("open_containing_folder")).toEqual([
      ["open_containing_folder", { id: "doc-saved" }],
      ["open_containing_folder", { id: "doc-saved" }],
    ]);
  });

  it("prefills the suggested file name from the temporary syntax mode", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();

    expect(input?.value).toBe("Untitled.java");
    expect(statusLanguage()).toBe("Java");
    await clickPanelButton(".confirm-cancel");
  });

  it("keeps the suggested suffix after prepare fails and the directory is re-picked", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        throw { code: "save-failed", message: "prepare failed" };
      }
      if (cmd === "pick_save_directory") {
        return { id: "grant-default", displayName: "tmp" };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });
    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    await act(async () => {
      dispatchSaveMenu();
    });

    // 准备失败后面板仍可操作并显示错误，文件名保留打开时算好的建议后缀。
    const input = await vi.waitFor(() => {
      const el = container.querySelector<HTMLInputElement>(
        '.save-as-dialog input[type="text"]',
      );
      expect(el?.disabled ?? true).toBe(false);
      return el;
    });
    expect(input?.value).toBe("Untitled.java");
    expect(
      container.querySelector(".save-as-validation[role='alert']")?.textContent,
    ).toBeTruthy();

    // 重新选择目录成功后建议名不被覆盖回显示名。
    await clickPanelButton(".save-as-location-button");
    await vi.waitFor(() => {
      expect(
        invokeMock.mock.calls.some((call) => call[0] === "pick_save_directory"),
      ).toBe(true);
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-location")?.textContent).toContain(
        "tmp",
      );
    });
    expect(input?.value).toBe("Untitled.java");
    await clickPanelButton(".confirm-cancel");
  });

  it("keeps full numbered display names and appends nothing for Plain Text", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    await emitSyntaxMode("sql");
    expect(
      container.querySelector(".document-tab.is-active")?.textContent,
    ).toContain("Untitled 2");

    const sqlInput = await openFirstSavePanel();
    expect(sqlInput?.value).toBe("Untitled 2.sql");
    await clickPanelButton(".confirm-cancel");

    // 未选择模式的带编号标签：建议名保持完整显示名，不追加后缀也不丢编号。
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    const plainNumberedInput = await openFirstSavePanel();
    expect(plainNumberedInput?.value).toBe("Untitled 3");
    await clickPanelButton(".confirm-cancel");

    // 切回第一个 Plain Text 标签同样不带后缀。
    await act(async () => {
      container.querySelectorAll<HTMLButtonElement>(".document-tab-select")[0]?.click();
    });
    const plainInput = await openFirstSavePanel();
    expect(plainInput?.value).toBe("Untitled");
    await clickPanelButton(".confirm-cancel");
  });

  it("completes an extension-less edited name and re-detects the language from the saved path", async () => {
    mockFirstSaveBackend({
      prepare: (documentId) => ({
        fileName: documentId === null ? "Untitled" : "notes.java",
        directory: { id: "grant-default", displayName: "tmp" },
      }),
    });

    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    expect(input?.value).toBe("Untitled.java");
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");

    // 目标预览与写入使用同一个补全后的名称。
    await vi.waitFor(() => {
      expect(container.querySelector(".document-tab.is-active")?.textContent).toContain(
        "notes.java",
      );
    });
    expect(previewedTargets()).toEqual([
      { directoryId: "grant-default", fileName: "notes.java" },
    ]);
    expect(writtenSaveHeaders()["textora-file-name"]).toBe("notes.java");
    // 保存后语言按实际路径（.java）识别，临时模式清除，菜单禁用。
    expect(statusLanguage()).toBe("Java");
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: false, checkedMode: null },
      ]);
    });

    // 保存成功后 Save As 的初始名来自实际文件，不再使用临时建议。
    await act(async () => {
      dispatchSaveAsMenu();
    });
    const saveAsInput = await vi.waitFor(() => {
      const input = container.querySelector<HTMLInputElement>(
        '.save-as-dialog input[type="text"]',
      );
      expect(input?.disabled ?? true).toBe(false);
      return input;
    });
    expect(saveAsInput?.value).toBe("notes.java");
    await clickPanelButton(".confirm-cancel");
  });

  it("keeps an explicitly typed extension and re-detects the language from the saved name", async () => {
    mockFirstSaveBackend();

    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes.md");
    await clickPanelButton(".confirm-save");

    await vi.waitFor(() => {
      expect(writtenSaveHeaders()["textora-file-name"]).toBe("notes.md");
    });
    expect(previewedTargets()).toEqual([
      { directoryId: "grant-default", fileName: "notes.md" },
    ]);
    // 语言按实际保存的 .md 识别，而不是沿用临时 Java。
    await vi.waitFor(() => {
      expect(statusLanguage()).toBe("Markdown");
    });
  });

  it("saves the typed name as is under Plain Text", async () => {
    mockFirstSaveBackend();

    await act(async () => {
      root.render(<App />);
    });

    const input = await openFirstSavePanel();
    expect(input?.value).toBe("Untitled");
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");

    await vi.waitFor(() => {
      expect(writtenSaveHeaders()["textora-file-name"]).toBe("notes");
    });
    expect(previewedTargets()).toEqual([
      { directoryId: "grant-default", fileName: "notes" },
    ]);
    expect(statusLanguage()).toBe("Plain Text");
  });

  it("does not complete extensions for a saved document's Save As", async () => {
    mockFirstSaveBackend({
      prepare: () => ({
        fileName: "notes.java",
        directory: { id: "grant-default", displayName: "tmp" },
      }),
      openedDocument: {
        id: "doc-saved-java",
        path: "/tmp/notes.java",
        displayName: "notes.java",
        byteCount: 5,
        encoding: { utf8: { bom: false } },
        lineEnding: "lf",
        fingerprint: { sizeBytes: 5, sha256: "old" },
        readOnly: false,
      },
    });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      dispatchSaveAsMenu();
    });
    const input = await vi.waitFor(() => {
      const el = container.querySelector<HTMLInputElement>(
        '.save-as-dialog input[type="text"]',
      );
      expect(el?.disabled ?? true).toBe(false);
      return el;
    });
    expect(input?.value).toBe("notes.java");

    await setPanelFileName(input, "archive");
    await clickPanelButton(".confirm-save");

    await vi.waitFor(() => {
      expect(writtenSaveHeaders()["textora-file-name"]).toBe("archive");
    });
    expect(previewedTargets()).toEqual([
      { directoryId: "grant-default", fileName: "archive" },
    ]);
  });

  it("keeps the temporary mode when the save-as panel is cancelled", async () => {
    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    expect(input?.value).toBe("Untitled.java");
    await clickPanelButton(".confirm-cancel");

    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(statusLanguage()).toBe("Java");
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: true, checkedMode: "java" },
      ]);
    });
  });

  it("keeps the temporary mode when directory selection is cancelled", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        return { fileName: "Untitled", directory: null };
      }
      if (cmd === "pick_save_directory") {
        return null;
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    expect(input?.value).toBe("Untitled.java");
    await clickPanelButton(".save-as-location-button");

    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(statusLanguage()).toBe("Java");
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: true, checkedMode: "java" },
      ]);
    });
  });

  it("keeps the temporary mode when the first save fails", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "Untitled",
          directory: { id: "grant-default", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: false, isCurrentPath: false, occupiedTabId: null };
      }
      if (cmd === "save_document_as_at") {
        throw { code: "save-failed", message: "disk full" };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    expect(input?.value).toBe("Untitled.java");
    await clickPanelButton(".confirm-save");

    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-validation")).not.toBeNull();
    });
    // 失败后面板保留，临时 Java 模式与建议名不变；面板打开处于交互锁定，菜单禁用。
    expect(container.querySelector(".save-as-dialog")).not.toBeNull();
    expect(statusLanguage()).toBe("Java");
    expect(
      container.querySelector<HTMLInputElement>(
        '.save-as-dialog input[type="text"]',
      )?.value,
    ).toBe("Untitled.java");
    expect(lastSyntaxMenuCall()).toEqual([
      "update_syntax_menu",
      { available: false, checkedMode: null },
    ]);
  });

  it("keeps the temporary mode while waiting for the replace confirmation", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "health_check") {
        return { service: "document-core", version: "0.1.0" };
      }
      if (cmd === "prepare_save_as") {
        return {
          fileName: "Untitled",
          directory: { id: "grant-default", displayName: "tmp" },
        };
      }
      if (cmd === "preview_save_target") {
        return { exists: true, isCurrentPath: false, occupiedTabId: null };
      }
      if (cmd === "save_document_as_at") {
        return {
          id: "untitled-1",
          path: "/tmp/saved.txt",
          displayName: "saved.txt",
          byteCount: 0,
          encoding: { utf8: { bom: false } },
          lineEnding: "lf",
          fingerprint: { sizeBytes: 0, sha256: "new" },
          readOnly: false,
        };
      }
      throw new Error(`unexpected invoke ${cmd}`);
    });

    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    expect(input?.value).toBe("Untitled.java");
    await clickPanelButton(".confirm-save");

    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-replace-warning")).not.toBeNull();
    });
    // 目标冲突等待期间临时模式保留；面板打开处于交互锁定，菜单禁用。
    expect(statusLanguage()).toBe("Java");
    expect(
      container.querySelector<HTMLInputElement>(
        '.save-as-dialog input[type="text"]',
      )?.value,
    ).toBe("Untitled.java");
    expect(lastSyntaxMenuCall()).toEqual([
      "update_syntax_menu",
      { available: false, checkedMode: null },
    ]);

    await clickPanelButton(".confirm-replace");
    // 确认替换并成功后：按实际路径（.txt）识别，临时模式清除，菜单禁用。
    await vi.waitFor(() => {
      expect(statusLanguage()).toBe("Plain Text");
    });
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: false, checkedMode: null },
      ]);
    });
  });

  it("asks before replacing an existing completed target and then writes the previewed name", async () => {
    mockFirstSaveBackend({
      preview: () => ({ exists: true, isCurrentPath: false, occupiedTabId: null }),
    });

    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");

    // 覆盖提示显示补全后的完整目标，确认前不发起写入，临时模式保留。
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-replace-warning")).not.toBeNull();
    });
    const warning =
      container.querySelector(".save-as-replace-warning")?.textContent ?? "";
    expect(warning).toContain('"notes.java"');
    expect(warning).toContain('"tmp"');
    expect(input?.value).toBe("notes.java");
    expect(backendCalls("save_document_as_at")).toHaveLength(0);
    expect(statusLanguage()).toBe("Java");

    await clickPanelButton(".confirm-replace");
    await vi.waitFor(() => {
      expect(writtenSaveHeaders()["textora-file-name"]).toBe("notes.java");
    });
    expect(saveDecisions()).toEqual(["replace"]);
    expect(previewedTargets()).toEqual([
      { directoryId: "grant-default", fileName: "notes.java" },
    ]);
  });

  it("asks before overwriting a target that appeared after the preview", async () => {
    let previews = 0;
    mockFirstSaveBackend({
      preview: () => ({
        exists: previews++ > 0,
        isCurrentPath: false,
        occupiedTabId: null,
      }),
      rejectFirstSave: { code: "save-conflict", message: "target appeared" },
    });

    await act(async () => {
      root.render(<App />);
    });
    await editDraft("Draft");
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");

    // 预览时不存在，写入时目标已出现：后端拒绝后按同一补全名称重新预览并等待 Replace。
    const warning = await vi.waitFor(() => {
      const element = container.querySelector(".save-as-replace-warning");
      expect(element).not.toBeNull();
      return element?.textContent ?? "";
    });
    expect(warning).toContain('"notes.java"');
    expect(warning).toContain('"tmp"');
    // 用户此前没有确认过替换：只提示覆盖，不附带「检查后变化」的说明。
    expect(container.querySelector(".save-as-validation")).toBeNull();
    expect(input?.value).toBe("notes.java");
    expect(previewedTargets()).toEqual([
      { directoryId: "grant-default", fileName: "notes.java" },
      { directoryId: "grant-default", fileName: "notes.java" },
    ]);
    // 第一次写入只声明创建，没有伪装成已确认的替换；重新预览后没有自动重试。
    expect(saveDecisions()).toEqual(["create"]);
    // 草稿、未保存状态与临时模式都保留。
    expect(container.querySelector(".cm-content")?.textContent).toContain("Draft");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    expect(statusLanguage()).toBe("Java");

    await clickPanelButton(".confirm-replace");
    await vi.waitFor(() => {
      expect(saveDecisions()).toEqual(["create", "replace"]);
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-dialog")).toBeNull();
    });
  });

  it("asks again when the confirmed target changed before it was written", async () => {
    mockFirstSaveBackend({
      preview: () => ({ exists: true, isCurrentPath: false, occupiedTabId: null }),
      rejectFirstSave: { code: "save-conflict", message: "target changed" },
    });

    await act(async () => {
      root.render(<App />);
    });
    await editDraft("Draft");
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-replace-warning")).not.toBeNull();
    });
    await clickPanelButton(".confirm-replace");

    // 确认所依据的目标已变化：写入被拒，重新预览后再次等待 Replace，不自动重试。
    await vi.waitFor(() => {
      expect(previewedTargets()).toHaveLength(2);
      expect(
        container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-replace")?.disabled,
      ).toBe(false);
    });
    expect(saveDecisions()).toEqual(["replace"]);
    expect(container.querySelector(".save-as-replace-warning")?.textContent).toContain(
      '"notes.java"',
    );
    // 重新提示附上说明，避免被误读为已经保存。
    expect(container.querySelector(".save-as-validation")?.textContent).toContain(
      "changed on disk after it was checked",
    );
    expect(container.querySelector(".cm-content")?.textContent).toContain("Draft");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    expect(statusLanguage()).toBe("Java");

    await clickPanelButton(".confirm-replace");
    await vi.waitFor(() => {
      expect(saveDecisions()).toEqual(["replace", "replace"]);
    });
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-dialog")).toBeNull();
    });
  });

  it("asks the user to confirm again when the target vanished after a refused write", async () => {
    mockFirstSaveBackend({
      rejectFirstSave: { code: "save-conflict", message: "target appeared" },
    });

    await act(async () => {
      root.render(<App />);
    });
    await editDraft("Draft");
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");

    // 重新预览时目标又不存在：不自动重试，交还用户确认。
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-validation")?.textContent).toContain(
        "changed on disk while saving",
      );
    });
    expect(container.querySelector(".save-as-replace-warning")).toBeNull();
    expect(saveDecisions()).toEqual(["create"]);
    expect(previewedTargets()).toHaveLength(2);
    expect(input?.value).toBe("notes.java");
    expect(container.querySelector(".cm-content")?.textContent).toContain("Draft");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    expect(statusLanguage()).toBe("Java");

    // 用户再次确认后重新预览并写入。
    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => {
      expect(saveDecisions()).toEqual(["create", "create"]);
    });
    expect(previewedTargets()).toHaveLength(3);
  });

  it("leaves Saving when the confirmed target became a named pipe and stays editable", async () => {
    // 预览之后、确认替换之前目标被换成命名管道：写入按冲突被拒，按同一名称的重新预览同样
    // 失败。面板必须退出 Saving，用户可以改名、取消并继续编辑。
    let previews = 0;
    mockFirstSaveBackend({
      preview: () => {
        if (previews++ > 0) {
          throw { code: "save-failed", message: "not a regular file" };
        }
        return { exists: true, isCurrentPath: false, occupiedTabId: null };
      },
      rejectFirstSave: { code: "save-conflict", message: "target became a named pipe" },
    });

    await act(async () => {
      root.render(<App />);
    });
    await editDraft("Draft");
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-replace-warning")).not.toBeNull();
    });
    await clickPanelButton(".confirm-replace");

    // 写入被拒后重新预览失败：只尝试过这一次替换，没有自动重试。
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-validation")?.textContent).toContain(
        "could not be saved",
      );
    });
    expect(saveDecisions()).toEqual(["replace"]);
    expect(previewedTargets()).toEqual([
      { directoryId: "grant-default", fileName: "notes.java" },
      { directoryId: "grant-default", fileName: "notes.java" },
    ]);
    expect(container.querySelector(".save-as-replace-warning")).toBeNull();
    // 面板已不在 Saving：名称可编辑，Save 与 Cancel 都可用。
    const recovered = container.querySelector<HTMLInputElement>(
      '.save-as-dialog input[type="text"]',
    );
    expect(recovered?.disabled).toBe(false);
    expect(recovered?.value).toBe("notes.java");
    const confirm = container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save");
    const cancel = container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-cancel");
    expect(confirm?.disabled).toBe(false);
    expect(confirm?.textContent).toBe("Save");
    expect(cancel?.disabled).toBe(false);

    // 改名清除错误提示；取消后草稿、未保存状态与临时模式保留，可以继续编辑。
    await setPanelFileName(recovered, "renamed");
    expect(container.querySelector(".save-as-validation")).toBeNull();
    await clickPanelButton(".confirm-cancel");
    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(container.querySelector(".cm-content")?.textContent).toContain("Draft");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    expect(statusLanguage()).toBe("Java");
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: true, checkedMode: "java" },
      ]);
    });

    await editDraft("Draft and more");
    expect(container.querySelector(".cm-content")?.textContent).toContain("Draft and more");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    expect(statusLanguage()).toBe("Java");
  });

  it("does not write when the completed target is already open in another tab", async () => {
    mockFirstSaveBackend({
      openedDocument: {
        id: "doc-open-java",
        path: "/tmp/notes.java",
        displayName: "notes.java",
        byteCount: 5,
        encoding: { utf8: { bom: false } },
        lineEnding: "lf",
        fingerprint: { sizeBytes: 5, sha256: "old" },
        readOnly: false,
      },
      preview: () => ({
        exists: true,
        isCurrentPath: false,
        occupiedTabId: "tab-2",
      }),
    });

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      dispatchOpenMenu();
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".new-tab-button")?.click();
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");

    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-validation")?.textContent).toContain(
        "already open in another tab",
      );
    });
    expect(container.querySelector(".save-as-replace-warning")).toBeNull();
    expect(backendCalls("save_document_as_at")).toHaveLength(0);
    // 已打开判断使用补全后的名称。
    expect(backendCalls("preview_save_target")[0]?.[1]).toMatchObject({
      directoryId: "grant-default",
      fileName: "notes.java",
      currentTabId: "tab-3",
      knownDocuments: [{ tabId: "tab-2", path: "/tmp/notes.java" }],
    });
    expect(input?.value).toBe("notes.java");
    expect(statusLanguage()).toBe("Java");
  });

  it("clears the replace confirmation and re-previews after the file name is edited", async () => {
    mockFirstSaveBackend({
      preview: ({ fileName }) => ({
        exists: fileName === "notes.java",
        isCurrentPath: false,
        occupiedTabId: null,
      }),
    });

    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-replace-warning")).not.toBeNull();
    });

    // 改名后覆盖确认失效，新名称重新补全并预览。
    await setPanelFileName(input, "other");
    expect(container.querySelector(".save-as-replace-warning")).toBeNull();
    await clickPanelButton(".confirm-save");

    await vi.waitFor(() => {
      expect(writtenSaveHeaders()["textora-file-name"]).toBe("other.java");
    });
    expect(previewedTargets()).toEqual([
      { directoryId: "grant-default", fileName: "notes.java" },
      { directoryId: "grant-default", fileName: "other.java" },
    ]);
  });

  it("clears the replace confirmation and re-previews after the save location changes", async () => {
    mockFirstSaveBackend({
      preview: ({ directoryId }) => ({
        exists: directoryId === "grant-default",
        isCurrentPath: false,
        occupiedTabId: null,
      }),
    });

    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-replace-warning")).not.toBeNull();
    });

    // 换目录后覆盖确认失效；补全后的名称保留，并在新目录重新预览。
    await clickPanelButton(".save-as-location-button");
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-location")?.textContent).toContain(
        "documents",
      );
    });
    expect(container.querySelector(".save-as-replace-warning")).toBeNull();
    expect(input?.value).toBe("notes.java");

    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => {
      expect(writtenSaveHeaders()["textora-file-name"]).toBe("notes.java");
    });
    expect(previewedTargets()).toEqual([
      { directoryId: "grant-default", fileName: "notes.java" },
      { directoryId: "grant-other", fileName: "notes.java" },
    ]);
    expect(writtenSaveHeaders()["textora-directory-id"]).toBe("grant-other");
  });

  it("keeps the draft and the temporary mode when a completed replace prompt is cancelled", async () => {
    mockFirstSaveBackend({
      preview: () => ({ exists: true, isCurrentPath: false, occupiedTabId: null }),
    });

    await act(async () => {
      root.render(<App />);
    });
    await editDraft("Draft");
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");
    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-replace-warning")).not.toBeNull();
    });
    await clickPanelButton(".confirm-cancel");

    expect(container.querySelector(".save-as-dialog")).toBeNull();
    expect(container.querySelector(".cm-content")?.textContent).toContain("Draft");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    expect(statusLanguage()).toBe("Java");
    await vi.waitFor(() => {
      expect(lastSyntaxMenuCall()).toEqual([
        "update_syntax_menu",
        { available: true, checkedMode: "java" },
      ]);
    });
    expect(backendCalls("save_document_as_at")).toHaveLength(0);
  });

  it("keeps the draft and the temporary mode when the completed first save fails", async () => {
    mockFirstSaveBackend({
      save: () => {
        throw { code: "save-failed", message: "disk full" };
      },
    });

    await act(async () => {
      root.render(<App />);
    });
    await editDraft("Draft");
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    await setPanelFileName(input, "notes");
    await clickPanelButton(".confirm-save");

    await vi.waitFor(() => {
      expect(container.querySelector(".save-as-validation")).not.toBeNull();
    });
    // 失败后面板保留补全后的名称，未保存编辑与临时 Java 模式不变。
    expect(
      container.querySelector<HTMLInputElement>('.save-as-dialog input[type="text"]')?.value,
    ).toBe("notes.java");
    expect(container.querySelector(".cm-content")?.textContent).toContain("Draft");
    expect(container.querySelector(".statusbar")?.textContent).toContain("Modified");
    expect(statusLanguage()).toBe("Java");
    expect(lastSyntaxMenuCall()).toEqual([
      "update_syntax_menu",
      { available: false, checkedMode: null },
    ]);
  });

  it("rejects invalid file names before completing the extension", async () => {
    mockFirstSaveBackend();

    await act(async () => {
      root.render(<App />);
    });
    await emitSyntaxMode("java");

    const input = await openFirstSavePanel();
    for (const invalid of ["", "..", "a/b"]) {
      await setPanelFileName(input, invalid);
      expect(
        container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")?.disabled,
      ).toBe(true);
      expect(container.querySelector(".save-as-validation")?.textContent).toContain(
        "without path separators",
      );
    }
    expect(backendCalls("preview_save_target")).toHaveLength(0);
    expect(backendCalls("save_document_as_at")).toHaveLength(0);

    await setPanelFileName(input, "notes");
    expect(
      container.querySelector<HTMLButtonElement>(".save-as-dialog .confirm-save")?.disabled,
    ).toBe(false);
  });
});

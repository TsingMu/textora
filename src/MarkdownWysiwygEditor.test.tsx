// @vitest-environment jsdom

import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarkdownWysiwygEditor } from "./MarkdownWysiwygEditor";

function setValueOnTextarea(
  textarea: HTMLTextAreaElement,
  value: string,
): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

function inputInline(span: Element, text: string): void {
  span.textContent = text;
  span.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

describe("MarkdownWysiwygEditor", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & {
        IS_REACT_ACT_ENVIRONMENT: boolean;
      }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("inserts the selected dimensions once, focuses the new header and leaves adjacent content intact", async () => {
    const changed = vi.fn();
    function Document() {
      const [source, setSource] = useState("# Before\n\nAfter");
      return (
        <MarkdownWysiwygEditor
          content={source}
          onChange={(next) => {
            changed(next);
            setSource(next);
          }}
        />
      );
    }
    await act(async () => root.render(<Document />));
    const trigger = container.querySelector<HTMLButtonElement>(
      '[aria-label="Insert table after block 1"]',
    )!;
    await act(async () => trigger.click());
    const form = container.querySelector<HTMLFormElement>(
      ".wysiwyg-insert-table-form",
    )!;
    const [columns, rows] = form.querySelectorAll("input");
    expect([columns.value, rows.value]).toEqual(["3", "2"]);
    expect(document.activeElement).toBe(columns);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(columns, "4");
      columns.dispatchEvent(new Event("input", { bubbles: true }));
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(rows, "3");
      rows.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const insert = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
    await act(async () => {
      insert.click();
      insert.click();
    });
    expect(changed).toHaveBeenCalledExactlyOnceWith(
      "# Before\n\n|  |  |  |  |\n| --- | --- | --- | --- |\n|  |  |  |  |\n|  |  |  |  |\n\nAfter",
    );
    expect(document.activeElement).toBe(
      container.querySelector("table th textarea"),
    );
    expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  });

  it("cancels without changes and invalidates an open size form when the source or lock changes", async () => {
    const changed = vi.fn();
    const render = (content: string, disabled = false) =>
      act(async () =>
        root.render(
          <MarkdownWysiwygEditor
            content={content}
            disabled={disabled}
            onChange={changed}
          />,
        ),
      );
    const trigger = () =>
      container.querySelector<HTMLButtonElement>(
        ".wysiwyg-insert-table-trigger",
      )!;
    const open = () => act(async () => trigger().click());
    const confirm = () =>
      container.querySelector<HTMLButtonElement>(
        '.wysiwyg-insert-table-form [type="submit"]',
      )!;
    await render("Original");
    await open();
    await act(async () =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    expect(container.querySelector("[role=dialog]")).toBeNull();
    expect(document.activeElement).toBe(trigger());
    await open();
    const stale = confirm();
    await render("Changed");
    await render("Original");
    await act(async () => stale.click());
    expect(confirm()).toBeNull();
    await open();
    await render("Original", true);
    expect(trigger().disabled).toBe(true);
    expect(confirm()).toBeNull();
    expect(changed).not.toHaveBeenCalled();
  });

  it("keeps the insert command out of an in-progress paragraph composition", async () => {
    const changed = vi.fn();
    await act(async () =>
      root.render(
        <MarkdownWysiwygEditor content="Original" onChange={changed} />,
      ),
    );
    const field = container.querySelector(
      '[contenteditable="plaintext-only"]',
    )!;
    const trigger = container.querySelector<HTMLButtonElement>(
      ".wysiwyg-insert-table-trigger",
    )!;
    await act(async () =>
      field.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true }),
      ),
    );
    await act(async () => trigger.click());
    expect(container.querySelector("[role=dialog]")).toBeNull();
    await act(async () =>
      field.dispatchEvent(
        new CompositionEvent("compositionend", { bubbles: true }),
      ),
    );
    await act(async () => trigger.click());
    expect(container.querySelector("[role=dialog]")).not.toBeNull();
    expect(changed).not.toHaveBeenCalled();
  });

  it("keeps a controlled editor editable through incomplete heading input", async () => {
    const onChange = vi.fn();
    function EditableDocument() {
      const [content, setContent] = useState("draft");
      return (
        <MarkdownWysiwygEditor
          content={content}
          onChange={(next) => {
            onChange(next);
            setContent(next);
          }}
        />
      );
    }
    await act(async () => root.render(<EditableDocument />));
    for (const text of ["#", "##", "## ", "##\t", "## Title"]) {
      const span = container.querySelector(".wysiwyg-inline-text");
      if (!span) throw new Error("missing editable text after heading input");
      await act(async () => inputInline(span, text));
      expect(onChange).toHaveBeenLastCalledWith(text);
      expect(container.querySelector('[contenteditable="plaintext-only"]')).not.toBeNull();
    }
    expect(container.querySelector(".is-h2 .wysiwyg-inline-text")?.textContent).toBe("Title");
    const heading = container.querySelector(".is-h2 .wysiwyg-inline-text");
    if (!heading) throw new Error("missing heading editor");
    await act(async () => inputInline(heading, "Edited"));
    expect(onChange).toHaveBeenLastCalledWith("## Edited");
  });

  it("renders inline-formatted fragments inside the structured text blocks", async () => {
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content={
            "# **Title**\n\nplain _em_ text\n\n- `item`\n\n> ~~quote~~\n\n```js\ncode\n```"
          }
          onChange={vi.fn()}
        />,
      );
    });

    expect(
      container.querySelector(".markdown-wysiwyg-heading .wysiwyg-inline-bold")
        ?.textContent,
    ).toBe("Title");
    expect(
      container.querySelector(".markdown-wysiwyg-paragraph .wysiwyg-inline-italic")
        ?.textContent,
    ).toBe("em");
    expect(
      container.querySelector(".markdown-wysiwyg-list-text .wysiwyg-inline-code")
        ?.textContent,
    ).toBe("item");
    expect(
      container.querySelector(".markdown-wysiwyg-blockquote .wysiwyg-inline-strike")
        ?.textContent,
    ).toBe("quote");
    // fenced code stays a literal textarea, not inline-formatted.
    expect(
      container.querySelector<HTMLTextAreaElement>(".markdown-wysiwyg-code")
        ?.value,
    ).toBe("code");
  });

  it("edits an inline heading fragment and emits Markdown source", async () => {
    const onChange = vi.fn();
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor content="# Title" onChange={onChange} />,
      );
    });

    const headingText = container.querySelector(
      ".markdown-wysiwyg-heading .wysiwyg-inline-text",
    );
    expect(headingText).not.toBeNull();

    await act(async () => {
      if (headingText === null) throw new Error("missing heading text span");
      inputInline(headingText, "Edited");
    });

    expect(onChange).toHaveBeenLastCalledWith("# Edited");
  });

  it("edits list item text via the inline editor and keeps other items", async () => {
    const onChange = vi.fn();
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content={"- one\n- two"}
          onChange={onChange}
        />,
      );
    });

    const itemSpans = container.querySelectorAll(
      ".markdown-wysiwyg-list-text .wysiwyg-inline-text",
    );
    await act(async () => {
      inputInline(itemSpans[1] as Element, "TWO");
    });

    expect(onChange).toHaveBeenLastCalledWith("- one\n- TWO");
  });

  it("allows multiline paragraphs and block quotes while keeping headings and lists single-line", async () => {
    const onChange = vi.fn();
    const content = "# heading\n\nparagraph\n\n- item\n\n> quote";
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor content={content} onChange={onChange} />,
      );
    });

    const heading = container.querySelector(
      ".markdown-wysiwyg-heading .wysiwyg-inline-text",
    );
    const paragraph = container.querySelector(
      ".markdown-wysiwyg-paragraph .wysiwyg-inline-text",
    );
    const listItem = container.querySelector(
      ".markdown-wysiwyg-list-text .wysiwyg-inline-text",
    );
    const quote = container.querySelector(
      ".markdown-wysiwyg-blockquote .wysiwyg-inline-text",
    );
    if (!heading || !paragraph || !listItem || !quote) {
      throw new Error("missing structured inline editor");
    }

    await act(async () => inputInline(heading, "line one\nline two"));
    expect(onChange).toHaveBeenLastCalledWith(
      "# line one line two\n\nparagraph\n\n- item\n\n> quote",
    );

    await act(async () => inputInline(paragraph, "line one\nline two"));
    expect(onChange).toHaveBeenLastCalledWith(
      "# heading\n\nline one\nline two\n\n- item\n\n> quote",
    );

    await act(async () => inputInline(listItem, "line one\nline two"));
    expect(onChange).toHaveBeenLastCalledWith(
      "# heading\n\nparagraph\n\n- line one line two\n\n> quote",
    );

    await act(async () => inputInline(quote, "line one\nline two"));
    expect(onChange).toHaveBeenLastCalledWith(
      "# heading\n\nparagraph\n\n- item\n\n> line one\n> line two",
    );
  });

  it("keeps fenced code and source islands as literal editable textareas", async () => {
    const onChange = vi.fn();
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content={"```mermaid\nflowchart TD\nA-->B\n```"}
          onChange={onChange}
        />,
      );
    });

    const island = container.querySelector<HTMLTextAreaElement>(
      ".markdown-wysiwyg-source-island",
    );
    expect(island).not.toBeNull();

    await act(async () => {
      if (island === null) throw new Error("missing source island");
      setValueOnTextarea(island, "```mermaid\nflowchart TD\nA-->C\n```");
    });

    expect(onChange).toHaveBeenLastCalledWith(
      "```mermaid\nflowchart TD\nA-->C\n```",
    );
  });

  it("keeps the code block language single-line", async () => {
    const onChange = vi.fn();
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content={"```js\nvar a = 1;\n```"}
          onChange={onChange}
        />,
      );
    });

    const language = container.querySelector<HTMLTextAreaElement>(
      ".markdown-wysiwyg-code-language",
    );
    await act(async () => {
      if (language === null) throw new Error("missing code language");
      setValueOnTextarea(language, "java\nscript");
    });

    expect(onChange).toHaveBeenLastCalledWith("```java script\nvar a = 1;\n```");
  });

  it("locks every control when disabled", async () => {
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content="# Title\n\n```js\ncode\n```"
          disabled
          onChange={vi.fn()}
        />,
      );
    });

    container
      .querySelectorAll<HTMLElement>(".wysiwyg-inline-run > span")
      .forEach((span) => {
        expect(span.getAttribute("contenteditable")).toBe("false");
      });
    container
      .querySelectorAll<HTMLTextAreaElement>(".markdown-wysiwyg-editor textarea")
      .forEach((textarea) => {
        expect(textarea.disabled).toBe(true);
      });
  });

  it.each(["\n", "\r\n", "\r"])(
    "edits every non-table block locally without changing tables or separators (%j)",
    async (eol) => {
      const table = [" | 文件 | 本次变更 | ", " | ----- | :-----: |", " | `app/src/文件.kt` | __新增__ | "].join(eol);
      const blocks = ["## Title ###  ", "paragraph", "7. first\n8. second", "> quote", "```js\nold\n```", "```mermaid\ngraph TD\nA-->B\n```"].map((s) => s.replace(/\n/g, eol));
      const gap = eol + " " + eol + eol;
      const content = eol + table + gap + blocks.join(gap) + gap + table + eol;
      const cases = [
        [".is-h2 .wysiwyg-inline-text", 0, "## Edited"],
        [".markdown-wysiwyg-paragraph .wysiwyg-inline-text", 1, "Edited"],
        [".markdown-wysiwyg-list-text .wysiwyg-inline-text", 2, "1. Edited\n2. second"],
        [".markdown-wysiwyg-blockquote .wysiwyg-inline-text", 3, "> Edited"],
        [".markdown-wysiwyg-code", 4, "```js\nEdited\n```"],
        [".is-mermaid", 5, "Edited"],
      ] as const;
      for (const [selector, blockIndex, replacement] of cases) {
        const onChange = vi.fn();
        await act(async () => root.render(<MarkdownWysiwygEditor content={content} onChange={onChange} />));
        expect(onChange).not.toHaveBeenCalled();
        expect(container.querySelectorAll("table")).toHaveLength(2);
        const input = container.querySelector(selector);
        if (!input) throw new Error(`Missing ${selector}`);
        await act(async () => {
          if (input instanceof HTMLTextAreaElement) setValueOnTextarea(input, "Edited");
          else inputInline(input, "Edited");
        });
        expect(onChange).toHaveBeenCalledExactlyOnceWith(content.replace(blocks[blockIndex], replacement));
      }
    },
  );

  it("displays supported tables without writing back, retains unsupported source, and honors locking", async () => {
    const onChange = vi.fn();
    const content = "# Title\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| invalid | table |\n| --- | --- |\n| too | many | cells |";
    for (const disabled of [false, true]) {
      await act(async () => root.render(<MarkdownWysiwygEditor content={content} disabled={disabled} onChange={onChange} />));
      expect(container.querySelectorAll("table")).toHaveLength(1);
      expect(container.querySelector<HTMLTextAreaElement>(".is-table")?.value).toBe("| invalid | table |\n| --- | --- |\n| too | many | cells |");
      expect(container.querySelector('table [contenteditable="plaintext-only"]')).toBeNull();
    }
    const locked = container.querySelector(".is-h1 .wysiwyg-inline-text");
    if (!locked) throw new Error("Missing heading");
    await act(async () => inputInline(locked, "unexpected input"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not throw when rendering many blocks without layout (jsdom)", async () => {
    await expect(
      act(async () => {
        root.render(
          <MarkdownWysiwygEditor
            content={"# Title\n\nlong paragraph ".repeat(10).trim()}
            onChange={vi.fn()}
          />,
        );
      }),
    ).resolves.toBeUndefined();
    expect(
      container.querySelectorAll(".markdown-wysiwyg-editor > *").length,
    ).toBeGreaterThan(0);
  });
});

type ResizeObserverCallback = (entries: {
  contentRect: { width: number };
}[]) => void;

describe("AutoGrowTextarea resize behavior (code block content)", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let originalScrollHeight: PropertyDescriptor | undefined;
  let originalOffsetHeight: PropertyDescriptor | undefined;
  let originalClientHeight: PropertyDescriptor | undefined;
  let originalResizeObserver: typeof globalThis.ResizeObserver;
  let mockHeight: number;
  let mockOffsetHeight: number;
  let mockClientHeight: number;
  let resizeCallbacks: ResizeObserverCallback[];

  beforeEach(() => {
    originalScrollHeight = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "scrollHeight",
    );
    originalOffsetHeight = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "offsetHeight",
    );
    originalClientHeight = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "clientHeight",
    );
    mockHeight = 0;
    mockOffsetHeight = 0;
    mockClientHeight = 0;
    Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", {
      configurable: true,
      get: () => mockHeight,
    });
    Object.defineProperty(HTMLTextAreaElement.prototype, "offsetHeight", {
      configurable: true,
      get: () => mockOffsetHeight,
    });
    Object.defineProperty(HTMLTextAreaElement.prototype, "clientHeight", {
      configurable: true,
      get: () => mockClientHeight,
    });

    originalResizeObserver = globalThis.ResizeObserver;
    resizeCallbacks = [];
    globalThis.ResizeObserver = class {
      constructor(callback: ResizeObserverCallback) {
        resizeCallbacks.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof globalThis.ResizeObserver;

    (
      globalThis as typeof globalThis & {
        IS_REACT_ACT_ENVIRONMENT: boolean;
      }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    if (originalScrollHeight) {
      Object.defineProperty(
        HTMLTextAreaElement.prototype,
        "scrollHeight",
        originalScrollHeight,
      );
    } else {
      delete (
        HTMLTextAreaElement.prototype as unknown as { scrollHeight?: number }
      ).scrollHeight;
    }
    if (originalOffsetHeight) {
      Object.defineProperty(
        HTMLTextAreaElement.prototype,
        "offsetHeight",
        originalOffsetHeight,
      );
    } else {
      delete (
        HTMLTextAreaElement.prototype as unknown as { offsetHeight?: number }
      ).offsetHeight;
    }
    if (originalClientHeight) {
      Object.defineProperty(
        HTMLTextAreaElement.prototype,
        "clientHeight",
        originalClientHeight,
      );
    } else {
      delete (
        HTMLTextAreaElement.prototype as unknown as { clientHeight?: number }
      ).clientHeight;
    }
    globalThis.ResizeObserver = originalResizeObserver;
  });

  function fireResizeObserver(width: number) {
    resizeCallbacks.forEach((callback) =>
      callback([{ contentRect: { width } }]),
    );
  }

  function codeHeight(): string {
    return (
      container.querySelector<HTMLTextAreaElement>(".markdown-wysiwyg-code")
        ?.style.height ?? ""
    );
  }

  it("measures height from scrollHeight on mount", async () => {
    mockHeight = 40;
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content={"```js\ncode\n```"}
          onChange={vi.fn()}
        />,
      );
    });
    expect(codeHeight()).toBe("40px");
  });

  it("re-measures when the code content changes", async () => {
    mockHeight = 40;
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content={"```js\none\n```"}
          onChange={vi.fn()}
        />,
      );
    });
    expect(codeHeight()).toBe("40px");

    mockHeight = 90;
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content={"```js\ntwo\n```"}
          onChange={vi.fn()}
        />,
      );
    });
    expect(codeHeight()).toBe("90px");
  });

  it("re-measures on the first ResizeObserver notification at the final width", async () => {
    mockHeight = 40;
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content={"```js\ncode\n```"}
          onChange={vi.fn()}
        />,
      );
    });
    expect(codeHeight()).toBe("40px");

    mockHeight = 70;
    act(() => fireResizeObserver(120));
    expect(codeHeight()).toBe("70px");

    mockHeight = 250;
    act(() => fireResizeObserver(120));
    expect(codeHeight()).toBe("70px");
  });

  it("re-measures when ResizeObserver reports a width change without looping", async () => {
    mockHeight = 40;
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content={"```js\ncode\n```"}
          onChange={vi.fn()}
        />,
      );
    });
    act(() => fireResizeObserver(100));
    mockHeight = 70;
    act(() => fireResizeObserver(60));
    expect(codeHeight()).toBe("70px");

    mockHeight = 250;
    act(() => fireResizeObserver(60));
    expect(codeHeight()).toBe("70px");
  });

  it("includes top and bottom border thickness in the final height (border-box)", async () => {
    mockHeight = 40;
    mockOffsetHeight = 50;
    mockClientHeight = 48;
    await act(async () => {
      root.render(
        <MarkdownWysiwygEditor
          content={"```js\ncode\n```"}
          onChange={vi.fn()}
        />,
      );
    });
    expect(codeHeight()).toBe("42px");
  });
});

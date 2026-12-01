import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type TextareaHTMLAttributes,
} from "react";

import {
  parseMarkdownWysiwygDocument,
  replaceWysiwygBlock,
  serializeMarkdownWysiwygBlock,
  type MarkdownTaskState,
  type MarkdownWysiwygBlock,
} from "./markdownWysiwyg";
import {
  changeMarkdownTableAlignment,
  changeMarkdownTableColumn,
  changeMarkdownTableRow,
  replaceMarkdownTableCell,
} from "./markdownTable";
import {
  MarkdownWysiwygTableEditor,
  type TableInteraction,
} from "./MarkdownWysiwygTableEditor";
import { MarkdownWysiwygInlineEditor } from "./MarkdownWysiwygInlineEditor";
import {
  insertWysiwygTable,
  maxInsertTableColumns,
  maxInsertTableRows,
  readTableDimension,
} from "./markdownWysiwygInsertTable";

type MarkdownWysiwygEditorProps = {
  content: string;
  disabled?: boolean;
  onChange: (content: string) => boolean | void;
};

export function MarkdownWysiwygEditor({
  content,
  disabled = false,
  onChange,
}: MarkdownWysiwygEditorProps) {
  const parsed = useMemo(
    () => parseMarkdownWysiwygDocument(content),
    [content],
  );
  const { blocks, ranges } = parsed;
  const host = useRef<HTMLDivElement>(null);
  const insertFormTitle = useId();
  type InsertTarget = {
    index: number;
    source: string;
    origin: HTMLButtonElement;
  };
  const [insertTarget, setInsertTarget] = useState<InsertTarget | null>(null);
  const currentInsert = useRef<InsertTarget | null>(null);
  const insertedFocus = useRef<{
    source: string;
    previousSource: string;
    from: number;
  } | null>(null);
  const [insertFailure, setInsertFailure] = useState(false);
  const [columnCount, setColumnCount] = useState("3");
  const [rowCount, setRowCount] = useState("2");
  const columnInput = useRef<HTMLInputElement>(null);
  const restoreInsertFocus = useRef<HTMLButtonElement | null>(null);
  const expectedContent = useRef(content);
  const documentRevision = useRef(0);
  const tableInteraction = useRef<TableInteraction>({
    dismissMenu: null,
    confirmation: null,
  }).current;
  const composing = useRef<{ input: HTMLElement; source: string } | null>(null);
  if (disabled || (composing.current && composing.current.source !== content))
    composing.current = null;
  if (content !== expectedContent.current) {
    expectedContent.current = content;
    documentRevision.current += 1;
  }
  const submit = (next: string): boolean => {
    if (disabled || onChange(next) === false) return false;
    expectedContent.current = next;
    return true;
  };

  const activeInsert =
    !disabled && insertTarget?.source === content ? insertTarget : null;
  useLayoutEffect(() => {
    if (!activeInsert && insertTarget) {
      currentInsert.current = null;
      setInsertTarget(null);
    }
  }, [activeInsert, insertTarget]);
  useLayoutEffect(() => {
    if (activeInsert) columnInput.current?.focus();
    else if (restoreInsertFocus.current) {
      const origin = restoreInsertFocus.current;
      restoreInsertFocus.current = null;
      if (!disabled && origin.isConnected) origin.focus();
    }
  }, [activeInsert, disabled]);
  useLayoutEffect(() => {
    const request = insertedFocus.current;
    if (!request) return;
    if (!disabled && request.source === content) {
      insertedFocus.current = null;
      host.current
        ?.querySelector<HTMLTextAreaElement>(
          `[data-table-source-start="${request.from}"] [data-table-row="-1"][data-table-column="0"] textarea`,
        )
        ?.focus();
    } else if (disabled || request.previousSource !== content) {
      insertedFocus.current = null;
    }
  });
  useLayoutEffect(
    () => () => {
      currentInsert.current = null;
      insertedFocus.current = null;
    },
    [],
  );

  const columns = readTableDimension(columnCount, maxInsertTableColumns);
  const rows = readTableDimension(rowCount, maxInsertTableRows);
  const closeInsert = (target: InsertTarget) => {
    if (currentInsert.current !== target) return false;
    currentInsert.current = null;
    setInsertTarget(null);
    return true;
  };
  const beginInsert = (index: number, origin: HTMLButtonElement) => {
    if (
      disabled ||
      currentInsert.current ||
      composing.current?.input.isConnected ||
      tableInteraction.confirmation ||
      expectedContent.current !== content
    )
      return;
    tableInteraction.dismissMenu?.();
    const target = { index, source: content, origin };
    currentInsert.current = target;
    setInsertFailure(false);
    setColumnCount("3");
    setRowCount("2");
    setInsertTarget(target);
  };
  const cancelInsert = (target: InsertTarget) => {
    if (closeInsert(target)) restoreInsertFocus.current = target.origin;
  };
  const confirmInsert = (target: InsertTarget) => {
    if (
      disabled ||
      composing.current?.input.isConnected ||
      tableInteraction.confirmation ||
      target.source !== content ||
      expectedContent.current !== content ||
      columns === null ||
      rows === null ||
      !closeInsert(target)
    )
      return;
    const next = insertWysiwygTable(content, parsed, target.index, {
      columns,
      rows,
    });
    if (next === null || !submit(next.source)) {
      setInsertFailure(true);
      restoreInsertFocus.current = target.origin;
      return;
    }
    insertedFocus.current = { ...next, previousSource: content };
  };
  const insertSlot = (index: number) => (
    <div
      className={`wysiwyg-insert-table-slot${blocks.length === 0 ? " is-empty" : ""}`}
    >
      <button
        type="button"
        className="wysiwyg-insert-table-trigger"
        aria-label={
          blocks.length === 0
            ? "Insert table into empty document"
            : index === 0
              ? "Insert table at start of document"
              : index === blocks.length
                ? "Insert table at end of document"
                : `Insert table after block ${index}`
        }
        aria-expanded={activeInsert?.index === index}
        disabled={disabled}
        hidden={activeInsert?.index === index}
        onPointerDown={(event) => {
          if (composing.current?.input.isConnected) event.preventDefault();
        }}
        onClick={(event) => beginInsert(index, event.currentTarget)}
      >
        Insert table…
      </button>
      {activeInsert?.index === index && (
        <form
          className="wysiwyg-insert-table-form"
          role="dialog"
          aria-labelledby={insertFormTitle}
          onSubmit={(event) => {
            event.preventDefault();
            confirmInsert(activeInsert);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              cancelInsert(activeInsert);
            }
          }}
        >
          <div id={insertFormTitle}>Insert table</div>
          <label>
            Columns
            <input
              ref={columnInput}
              inputMode="numeric"
              value={columnCount}
              aria-invalid={columns === null}
              onChange={(event) => setColumnCount(event.target.value)}
            />
          </label>
          <label>
            Rows (including header)
            <input
              inputMode="numeric"
              value={rowCount}
              aria-invalid={rows === null}
              onChange={(event) => setRowCount(event.target.value)}
            />
          </label>
          <button type="submit" disabled={columns === null || rows === null}>
            Insert
          </button>
          <button type="button" onClick={() => cancelInsert(activeInsert)}>
            Cancel
          </button>
          {(columns === null || rows === null) && (
            <div role="status">
              Enter 1–{maxInsertTableColumns} columns and 1–{maxInsertTableRows}{" "}
              rows.
            </div>
          )}
        </form>
      )}
    </div>
  );

  function updateBlock(index: number, block: MarkdownWysiwygBlock) {
    if (disabled) return;
    const range = ranges[index];
    if (!range) return;
    const next = replaceWysiwygBlock(
      content,
      range,
      content.slice(range.from, range.to),
      serializeMarkdownWysiwygBlock(block),
    );
    if (next !== null && next !== content) submit(next);
  }

  return (
    <div
      ref={host}
      className="markdown-wysiwyg-editor"
      aria-label="Markdown WYSIWYG editor"
      onCompositionStartCapture={(event) => {
        if (
          !disabled &&
          event.target instanceof HTMLElement &&
          event.target.matches(
            "textarea:not(:disabled), [contenteditable=true], [contenteditable=plaintext-only]",
          )
        ) {
          composing.current = { input: event.target, source: content };
        }
      }}
      onCompositionEndCapture={(event) => {
        if (composing.current?.input === event.target) composing.current = null;
      }}
    >
      {insertFailure && (
        <p role="status">
          A table cannot be inserted safely here. Choose another position.
        </p>
      )}
      {blocks.length === 0 ? (
        <>
          {insertSlot(0)}
          <AutoGrowTextarea
            className="markdown-wysiwyg-empty"
            value=""
            disabled={disabled}
            aria-label="Empty Markdown document"
            placeholder="Start writing Markdown…"
            onChange={(value) => onChange(value)}
          />
        </>
      ) : (
        <>
          {blocks.map((block, index) => (
            <Fragment key={`${index}:${block.type}`}>
              {insertSlot(index)}
              {block.type === "table" ? (
                <MarkdownWysiwygTableEditor
                  key={`${index}:table`}
                  table={block.table}
                  disabled={disabled}
                  contextRevision={documentRevision.current}
                  documentSource={content}
                  interaction={tableInteraction}
                  isEditorComposing={() =>
                    composing.current?.input.isConnected === true
                  }
                  onRowChange={(command) => {
                    if (disabled) return null;
                    const next = changeMarkdownTableRow(
                      content,
                      block.table,
                      command,
                    );
                    return next !== null && submit(next) ? next : null;
                  }}
                  onColumnChange={(command) => {
                    if (disabled) return null;
                    const next = changeMarkdownTableColumn(
                      content,
                      block.table,
                      command,
                    );
                    return next !== null && submit(next) ? next : null;
                  }}
                  onAlignmentChange={(column, alignment) => {
                    if (disabled) return null;
                    const next = changeMarkdownTableAlignment(
                      content,
                      block.table,
                      column,
                      alignment,
                    );
                    return next !== null && submit(next) ? next : null;
                  }}
                  onCellChange={(row, column, inlineSource) => {
                    if (disabled) return false;
                    const next = replaceMarkdownTableCell(
                      content,
                      block.table,
                      row,
                      column,
                      inlineSource,
                    );
                    if (next === null) return false;
                    return next === content || submit(next);
                  }}
                />
              ) : (
                <MarkdownWysiwygBlockEditor
                  key={`${index}:${block.type}`}
                  block={block}
                  disabled={disabled}
                  onChange={(nextBlock) => updateBlock(index, nextBlock)}
                />
              )}
            </Fragment>
          ))}
          {insertSlot(blocks.length)}
        </>
      )}
    </div>
  );
}
function MarkdownWysiwygBlockEditor({
  block,
  disabled,
  onChange,
}: {
  block: Exclude<MarkdownWysiwygBlock, { type: "table" }>;
  disabled: boolean;
  onChange: (block: MarkdownWysiwygBlock) => void;
}) {
  switch (block.type) {
    case "heading":
      return (
        <div className={`markdown-wysiwyg-heading is-h${block.level}`}>
          <MarkdownWysiwygInlineEditor
            source={block.text}
            disabled={disabled}
            ariaLabel={`Heading level ${block.level}`}
            singleLine
            onChange={(text) => onChange({ ...block, text })}
          />
        </div>
      );
    case "paragraph":
      return (
        <div className="markdown-wysiwyg-paragraph">
          <MarkdownWysiwygInlineEditor
            source={block.text}
            disabled={disabled}
            ariaLabel="Paragraph"
            onChange={(text) => onChange({ ...block, text })}
          />
        </div>
      );
    case "list":
      return (
        <div className="markdown-wysiwyg-list">
          {block.items.map((item, index) => (
            <div
              className={`markdown-wysiwyg-list-item ${
                item.taskState !== null ? "has-task" : ""
              }`}
              key={index}
            >
              <span className="markdown-wysiwyg-list-marker">
                {block.ordered ? `${index + 1}.` : "•"}
              </span>
              {item.taskState !== null && (
                <input
                  type="checkbox"
                  className="markdown-wysiwyg-task-checkbox"
                  checked={item.taskState === "checked"}
                  disabled={disabled}
                  aria-label={`Task ${index + 1}`}
                  onChange={(event) => {
                    const items = block.items.map((current, itemIndex) =>
                      itemIndex === index
                        ? {
                            ...current,
                            taskState: event.currentTarget.checked
                              ? ("checked" as MarkdownTaskState)
                              : ("unchecked" as MarkdownTaskState),
                          }
                        : current,
                    );
                    onChange({ ...block, items });
                  }}
                />
              )}
              <div className="markdown-wysiwyg-list-text">
                <MarkdownWysiwygInlineEditor
                  source={item.text}
                  disabled={disabled}
                  ariaLabel={`List item ${index + 1}`}
                  singleLine
                  onChange={(text) => {
                    const items = block.items.map((current, itemIndex) =>
                      itemIndex === index ? { ...current, text } : current,
                    );
                    onChange({ ...block, items });
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      );
    case "blockquote":
      return (
        <div className="markdown-wysiwyg-blockquote">
          <MarkdownWysiwygInlineEditor
            source={block.text}
            disabled={disabled}
            ariaLabel="Block quote"
            onChange={(text) => onChange({ ...block, text })}
          />
        </div>
      );
    case "code":
      return (
        <div className="markdown-wysiwyg-code-block">
          <AutoGrowTextarea
            className="markdown-wysiwyg-code-language"
            value={block.language}
            singleLine
            disabled={disabled}
            aria-label="Code block language"
            onChange={(language) => onChange({ ...block, language })}
          />
          <AutoGrowTextarea
            className="markdown-wysiwyg-code"
            value={block.code}
            disabled={disabled}
            aria-label="Code block source"
            spellCheck={false}
            onChange={(code) => onChange({ ...block, code })}
          />
        </div>
      );
    case "horizontal-rule":
      return <div className="markdown-wysiwyg-hr" role="separator" />;
    case "source":
      return (
        <AutoGrowTextarea
          className={`markdown-wysiwyg-source-island is-${block.reason}`}
          value={block.source}
          disabled={disabled}
          aria-label={`${block.reason} source island`}
          spellCheck={false}
          onChange={(source) => onChange({ ...block, source })}
        />
      );
  }
}

type AutoGrowTextareaProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  "onChange" | "value"
> & {
  value: string;
  singleLine?: boolean;
  onChange: (value: string) => void;
};

function AutoGrowTextarea({
  value,
  singleLine = false,
  className,
  onChange,
  ...rest
}: AutoGrowTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);
  const widthRef = useRef<number | null>(null);

  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    el.style.height = "auto";
    // scrollHeight excludes borders; border-box sizing needs them added back.
    const next = el.scrollHeight + el.offsetHeight - el.clientHeight;
    if (next > 0) {
      el.style.height = `${next}px`;
    }
  }, []);

  useLayoutEffect(() => {
    resize();
  }, [value, className, resize]);

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const el = ref.current;
    if (!el) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width === undefined) {
        return;
      }
      if (widthRef.current === null) {
        widthRef.current = width;
        resize();
        return;
      }
      if (width !== widthRef.current) {
        widthRef.current = width;
        resize();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [resize]);

  return (
    <textarea
      ref={ref}
      rows={1}
      className={className}
      value={value}
      onChange={(event) => {
        const raw = event.currentTarget.value;
        onChange(
          singleLine
            ? raw.replace(/\r/g, "").replace(/[ \t]*\n+[ \t]*/g, " ")
            : raw,
        );
      }}
      onCompositionStart={() => {
        composingRef.current = true;
      }}
      onCompositionEnd={() => {
        composingRef.current = false;
      }}
      onKeyDown={
        singleLine
          ? (event) => {
              if (
                event.key === "Enter" &&
                !composingRef.current &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
              }
            }
          : undefined
      }
      {...rest}
    />
  );
}

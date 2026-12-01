import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import {
  MarkdownWysiwygTableMenu,
  type TableMenuAnchor,
  type TableMenuItem,
} from "./MarkdownWysiwygTableMenu";
import { MarkdownWysiwygTableCellEditor } from "./MarkdownWysiwygTableCellEditor";
import {
  decodeMarkdownTableCell,
  type MarkdownTable,
  type MarkdownTableAlignment,
  type MarkdownTableColumnCommand,
  type MarkdownTableRowCommand,
} from "./markdownTable";

type Cell = { row: number; column: number };
type Confirmation = Cell & {
  kind: "row" | "column";
  epoch: number;
  preview: string;
};
type OpenMenu = Cell & {
  anchor: TableMenuAnchor;
  epoch: number;
  origin: HTMLTextAreaElement | null;
  dismiss: () => void;
};

export type TableInteraction = {
  dismissMenu: (() => void) | null;
  confirmation: Confirmation | null;
};

type MarkdownWysiwygTableEditorProps = {
  table: MarkdownTable;
  disabled?: boolean;
  contextRevision?: number;
  documentSource?: string;
  interaction?: TableInteraction;
  isEditorComposing?: () => boolean;
  onRowChange?: (command: MarkdownTableRowCommand) => string | null;
  onColumnChange?: (command: MarkdownTableColumnCommand) => string | null;
  onAlignmentChange?: (
    column: number,
    alignment: MarkdownTableAlignment,
  ) => string | null;
  onCellChange?: (row: number, column: number, inlineSource: string) => boolean;
};

// Only validated Markdown token patches leave this view.
export function MarkdownWysiwygTableEditor({
  table,
  disabled = false,
  onCellChange,
  contextRevision = 0,
  documentSource = table.rawSource,
  interaction,
  isEditorComposing,
  onRowChange,
  onColumnChange,
  onAlignmentChange,
}: MarkdownWysiwygTableEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const localInteraction = useRef<TableInteraction>({ dismissMenu: null, confirmation: null });
  const shared = interaction ?? localInteraction.current;
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const menuRef = useRef<OpenMenu | null>(null);
  const [structureRevision, setStructureRevision] = useState(0);
  // Column commands rebuild the header row too; row commands must not remount
  // the header input hosts and their native text history.
  const [headerRevision, setHeaderRevision] = useState(0);
  const [error, setError] = useState<"row" | "column" | "alignment" | null>(
    null,
  );
  const [composing, setComposing] = useState(false);
  const compositionActive = useRef(false);
  const compositionTarget = useRef<EventTarget | null>(null);
  const [pending, setPending] = useState<Confirmation | null>(null);
  const pendingRef = useRef<Confirmation | null>(null);
  const invalidateMenu = () => {
    if (menuRef.current && shared.dismissMenu === menuRef.current.dismiss)
      shared.dismissMenu = null;
    menuRef.current = null;
  };
  const invalidateConfirmation = () => {
    if (pendingRef.current && shared.confirmation === pendingRef.current)
      shared.confirmation = null;
    pendingRef.current = null;
  };
  const context = useRef({
    source: documentSource,
    contextRevision,
    disabled,
    from: table.from,
    epoch: 0,
  });
  const focusRequest = useRef<{
    source: string;
    previousSource: string;
    contextRevision: number;
    row: number;
    column: number;
  } | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  if (
    context.current.source !== documentSource ||
    context.current.contextRevision !== contextRevision ||
    context.current.disabled !== disabled ||
    context.current.from !== table.from
  ) {
    context.current = {
      source: documentSource,
      contextRevision,
      disabled,
      from: table.from,
      epoch: context.current.epoch + 1,
    };
    invalidateMenu();
    invalidateConfirmation();
    if (menu) setMenu(null);
    compositionActive.current = false;
    compositionTarget.current = null;
    if (composing) setComposing(false);
    if (pending) setPending(null);
    if (error) setError(null);
  }
  const epoch = context.current.epoch;
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      invalidateMenu();
      invalidateConfirmation();
      focusRequest.current = null;
    };
  }, []);
  const focus = (row: number, column: number) => {
    host.current
      ?.querySelector<HTMLTextAreaElement>(
        `[data-table-row="${row}"][data-table-column="${column}"] textarea:not(:disabled)`,
      )
      ?.focus();
  };
  useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request) return;
    if (
      !disabled &&
      request.contextRevision === contextRevision &&
      request.source === documentSource
    ) {
      focusRequest.current = null;
      focus(request.row, request.column);
    } else if (
      disabled ||
      request.contextRevision !== contextRevision ||
      request.previousSource !== documentSource
    ) {
      focusRequest.current = null;
    }
  });
  useLayoutEffect(() => {
    if (pending) cancelButton.current?.focus();
  }, [pending]);
  const valid = () =>
    alive.current &&
    !disabled &&
    epoch === context.current.epoch &&
    !focusRequest.current;
  const isComposing = () => compositionActive.current || isEditorComposing?.() === true;
  const canOpenMenu = () =>
    valid() && !isComposing() && !shared.confirmation &&
    !!(onRowChange || onColumnChange || onAlignmentChange);
  const submit = (
    kind: "row" | "column",
    command: MarkdownTableRowCommand,
    target: { row: number; column: number },
  ) => {
    const change = kind === "row" ? onRowChange : onColumnChange;
    if (
      !valid() ||
      isComposing() ||
      shared.confirmation ||
      !change
    )
      return;
    // Guard repeated clicks before React commits the controlled snapshot.
    focusRequest.current = {
      source: "",
      previousSource: documentSource,
      contextRevision,
      row: target.row,
      column: target.column,
    };
    const source = change(command);
    if (source === null) {
      focusRequest.current = null;
      setError(kind);
      return;
    }
    focusRequest.current = {
      source,
      previousSource: documentSource,
      contextRevision,
      row: target.row,
      column: target.column,
    };
    setStructureRevision((value) => value + 1);
    if (kind === "column") setHeaderRevision((value) => value + 1);
    setError(null);
  };
  const requestDeleteRow = (cell: Cell) => {
    if (
      !valid() ||
      isComposing() ||
      shared.confirmation ||
      cell.row < 0
    )
      return;
    const row = table.rows[cell.row];
    if (!row) return;
    if (row.cells.every((cell) => cell.source === "")) {
      submit("row", { type: "delete", index: cell.row }, {
        row: Math.min(cell.row, table.rows.length - 2),
        column: cell.column,
      });
    } else {
      const confirmation: Confirmation = {
        kind: "row",
        ...cell,
        epoch,
        preview:
          row.source.slice(0, 160) + (row.source.length > 160 ? "…" : ""),
      };
      pendingRef.current = confirmation;
      shared.confirmation = confirmation;
      setPending(confirmation);
    }
  };
  // Alignment edits keep the structure; no rebuild or focus request is needed,
  // so the focused cell host and its native input history stay untouched.
  const applyAlignment = (column: number, alignment: MarkdownTableAlignment) => {
    if (
      !valid() ||
      isComposing() ||
      shared.confirmation ||
      !onAlignmentChange ||
      table.alignments[column] === alignment
    )
      return;
    if (onAlignmentChange(column, alignment) === null) setError("alignment");
  };
  const requestDeleteColumn = (cell: Cell) => {
    if (
      !valid() ||
      isComposing() ||
      shared.confirmation ||
      table.header.cells.length <= 1
    )
      return;
    const column = cell.column;
    const cells = [table.header, ...table.rows].map(
      (row) => row.cells[column],
    );
    if (cells.some((cell) => cell === undefined)) return;
    if (cells.every((cell) => cell.source === "")) {
      submit("column", { type: "delete", index: column }, {
        row: cell.row,
        column: Math.min(column, table.header.cells.length - 2),
      });
    } else {
      const previewSource = cells.map((cell) => cell.source).join(" / ");
      const confirmation: Confirmation = {
        kind: "column",
        ...cell,
        column,
        epoch,
        preview:
          previewSource.slice(0, 160) + (previewSource.length > 160 ? "…" : ""),
      };
      pendingRef.current = confirmation;
      shared.confirmation = confirmation;
      setPending(confirmation);
    }
  };
  const confirmDelete = () => {
    if (
      !valid() ||
      isComposing() ||
      !pending ||
      pendingRef.current !== pending ||
      pending.epoch !== epoch
    )
      return;
    invalidateConfirmation();
    setPending(null);
    if (pending.kind === "row") {
      submit("row", { type: "delete", index: pending.row }, {
        row: Math.min(pending.row, table.rows.length - 2),
        column: pending.column,
      });
    } else {
      submit("column", { type: "delete", index: pending.column }, {
        row: pending.row,
        column: Math.min(pending.column, table.header.cells.length - 2),
      });
    }
  };
  const cancelDelete = () => {
    if (!valid() || !pending || pendingRef.current !== pending) return;
    invalidateConfirmation();
    setPending(null);
    focus(pending.row, pending.column);
  };
  const cellContent = (source: string, row: number, column: number) => (
    <MarkdownWysiwygTableCellEditor
      source={decodeMarkdownTableCell(source)}
      disabled={disabled || !onCellChange}
      contextRevision={contextRevision + structureRevision}
      hasTableMenu={!!(onRowChange || onColumnChange || onAlignmentChange)}
      label={`${row === -1 ? "Table header" : `Table row ${row + 1}`}, column ${column + 1}`}
      onChange={(inlineSource) =>
        onCellChange?.(row, column, inlineSource) ?? false
      }
    />
  );
  const closeMenu = (opened: OpenMenu, restoreFocus: boolean) => {
    if (menuRef.current !== opened) return;
    invalidateMenu();
    setMenu(null);
    if (!restoreFocus || !valid() || opened.epoch !== epoch || isComposing()) return;
    if (opened.origin?.isConnected && !opened.origin.disabled)
      opened.origin.focus({ preventScroll: true });
    else focus(opened.row, opened.column);
  };
  const openMenu = (
    cell: Cell,
    element: HTMLTableCellElement,
    origin: EventTarget | null,
    anchor: TableMenuAnchor,
  ) => {
    if (!canOpenMenu()) return false;
    const active = document.activeElement;
    const input =
      active instanceof HTMLTextAreaElement && element.contains(active) ? active :
      origin instanceof HTMLTextAreaElement ? origin :
      element.querySelector<HTMLTextAreaElement>("textarea:not(:disabled)");
    const opened: OpenMenu = {
      ...cell, epoch, anchor, origin: input,
      dismiss: () => closeMenu(opened, false),
    };
    shared.dismissMenu?.();
    menuRef.current = opened;
    shared.dismissMenu = opened.dismiss;
    setMenu(opened);
    return true;
  };
  const menuEvents = (row: number, column: number) => ({
    onContextMenu: (event: MouseEvent<HTMLTableCellElement>) => {
      if (openMenu({ row, column }, event.currentTarget, event.target, {
        x: event.clientX, top: event.clientY, bottom: event.clientY,
      })) event.preventDefault();
    },
    onKeyDownCapture: (event: KeyboardEvent<HTMLTableCellElement>) => {
      if (event.nativeEvent.isComposing || event.repeat ||
          !event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey ||
          event.key.toLowerCase() !== "m" || event.target !== document.activeElement)
        return;
      const { left, top, bottom } = event.currentTarget.getBoundingClientRect();
      if (openMenu({ row, column }, event.currentTarget, event.target, { x: left, top, bottom })) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
  });
  const menuGroups = ({ row, column }: Cell) => {
    const rowName = row < 0 ? "header" : `data row ${row + 1}`;
    const colName = `column ${column + 1}`;
    const insertRow = (index: number) =>
      submit("row", { type: "insert", index }, { row: index, column });
    const insertColumn = (index: number) =>
      submit("column", { type: "insert", index }, { row, column: index });
    const groups: { label: string; items: TableMenuItem[] }[] = [];
    if (onRowChange) groups.push({
      label: "Row",
      items: row < 0
        ? [{ label: "Insert data row after header", run: () => insertRow(0) }]
        : [
            { label: "Insert row before", detail: `Insert row before ${rowName}`, run: () => insertRow(row) },
            { label: "Insert row after", detail: `Insert row after ${rowName}`, run: () => insertRow(row + 1) },
            { label: `Delete ${rowName}`, run: () => requestDeleteRow({ row, column }) },
          ],
    });
    if (onColumnChange) groups.push({
      label: "Column",
      items: [
        { label: "Insert column before", detail: `Insert column before ${colName}`, run: () => insertColumn(column) },
        { label: "Insert column after", detail: `Insert column after ${colName}`, run: () => insertColumn(column + 1) },
        { label: `Delete ${colName}`, disabled: table.header.cells.length <= 1, run: () => requestDeleteColumn({ row, column }) },
      ],
    });
    if (onAlignmentChange) groups.push({
      label: `Column ${column + 1} alignment`,
      items: (["default", "left", "center", "right"] as const).map((value) => ({
        label: `Align ${value}`,
        detail: `Set ${colName} alignment to ${value}`,
        checked: table.alignments[column] === value,
        disabled: table.alignments[column] === value,
        run: () => applyAlignment(column, value),
      })),
    });
    return groups;
  };
  const focusCell = (event: MouseEvent<HTMLTableCellElement>) => {
    if (!(event.target instanceof HTMLTextAreaElement))
      event.currentTarget
        .querySelector<HTMLTextAreaElement>("textarea:not(:disabled)")
        ?.focus();
  };
  const alignment = (column: number) => {
    const value = table.alignments[column];
    return { textAlign: value === "default" ? undefined : value };
  };

  return (
    <div
      className="markdown-wysiwyg-table-block"
      data-table-source-start={table.from}
      ref={host}
      onCompositionStartCapture={(event) => {
        if (
          !(event.target instanceof HTMLTextAreaElement) ||
          event.target.disabled
        )
          return;
        compositionTarget.current = event.target;
        compositionActive.current = true;
        setComposing(true);
        shared.dismissMenu?.();
      }}
      onCompositionEndCapture={(event) => {
        if (compositionTarget.current !== event.target) return;
        compositionTarget.current = null;
        compositionActive.current = false;
        setComposing(false);
      }}
    >
      {menu && (
        <MarkdownWysiwygTableMenu
          label={`${menu.row < 0 ? "Header" : `Data row ${menu.row + 1}`}, column ${menu.column + 1}`}
          anchor={menu.anchor}
          groups={menuGroups(menu)}
          onDismiss={(restoreFocus) => closeMenu(menu, restoreFocus)}
          onChoose={(item) => {
            if (menuRef.current !== menu || shared.dismissMenu !== menu.dismiss ||
                menu.epoch !== epoch || !canOpenMenu() || item.disabled ||
                !table.header.cells[menu.column] ||
                (menu.row !== -1 && !table.rows[menu.row]?.cells[menu.column]))
              return;
            closeMenu(menu, true);
            item.run();
          }}
        />
      )}
      {pending?.kind === "row" && (
        <div
          className="wysiwyg-table-row-confirm"
          role="group"
          aria-label={`Confirm deletion of data row ${pending.row + 1}`}
        >
          <p role="alert">
            Delete data row {pending.row + 1}? Its contents will be deleted.
          </p>
          <code>{pending.preview}</code>
          <div className="wysiwyg-table-confirm-actions">
            <button
              type="button"
              onClick={confirmDelete}
              disabled={disabled || composing}
            >
              Confirm delete row {pending.row + 1}
            </button>
            <button type="button" ref={cancelButton} onClick={cancelDelete}>
              Cancel row deletion
            </button>
          </div>
        </div>
      )}
      {pending?.kind === "column" && (
        <div
          className="wysiwyg-table-column-confirm"
          role="group"
          aria-label={`Confirm deletion of column ${pending.column + 1}`}
        >
          <p role="alert">
            Delete column {pending.column + 1}? Its contents will be deleted.
          </p>
          <code>{pending.preview}</code>
          <div className="wysiwyg-table-confirm-actions">
            <button
              type="button"
              onClick={confirmDelete}
              disabled={disabled || composing}
            >
              Confirm delete column {pending.column + 1}
            </button>
            <button type="button" ref={cancelButton} onClick={cancelDelete}>
              Cancel column deletion
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="status">
          {error === "row"
            ? "This row operation cannot be represented safely. Use source mode."
            : error === "column"
              ? "This column operation cannot be represented safely. Use source mode."
              : "This alignment change cannot be represented safely. Use source mode."}
        </p>
      )}
      <div
        className="markdown-wysiwyg-table-scroll"
        role="region"
        aria-label={
          disabled || !onCellChange
            ? "Markdown table (read only)"
            : "Markdown table"
        }
        aria-disabled={disabled}
        tabIndex={0}
      >
        <table className="markdown-wysiwyg-table">
          <thead key={`head:${headerRevision}`}>
            <tr>
              {table.header.cells.map((cell, column) => (
                <th
                  key={column}
                  data-table-row={-1}
                  data-table-column={column}
                  {...menuEvents(-1, column)}
                  scope="col"
                  style={alignment(column)}
                  onClick={focusCell}
                >
                  {cellContent(cell.source, -1, column)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody key={`body:${structureRevision}`}>
            {table.rows.map((row, index) => (
              <tr key={index}>
                {row.cells.map((cell, column) => (
                  <td
                    key={column}
                    style={alignment(column)}
                    onClick={focusCell}
                    data-table-row={index}
                    data-table-column={column}
                    {...menuEvents(index, column)}
                  >
                    {cellContent(cell.source, index, column)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

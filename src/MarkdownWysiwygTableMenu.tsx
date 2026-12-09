import { ContextMenu, type ContextMenuAnchor } from "./ContextMenu";

export type TableMenuItem = {
  label: string;
  detail?: string;
  checked?: boolean;
  disabled?: boolean;
  run: () => void;
};

export type TableMenuAnchor = ContextMenuAnchor;

export function MarkdownWysiwygTableMenu({
  label,
  anchor,
  groups,
  onDismiss,
  onChoose,
}: {
  label: string;
  anchor: TableMenuAnchor;
  groups: { label: string; items: TableMenuItem[] }[];
  onDismiss: (restoreFocus: boolean) => void;
  onChoose: (item: TableMenuItem) => void;
}) {
  return (
    <ContextMenu className="wysiwyg-table-menu" label={label} anchor={anchor} onDismiss={onDismiss}>
      <div className="wysiwyg-table-menu-target" aria-hidden="true">{label}</div>
      {groups.map(({ label: group, items }) => (
        <div key={group} role="group" aria-label={group} className="wysiwyg-table-menu-group">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role={item.checked === undefined ? "menuitem" : "menuitemradio"}
              aria-label={item.detail}
              aria-checked={item.checked}
              disabled={item.disabled}
              tabIndex={-1}
              onClick={() => onChoose(item)}
            >
              {item.checked !== undefined && <span aria-hidden="true">{item.checked ? "✓" : ""}</span>}
              {item.label}
            </button>
          ))}
        </div>
      ))}
    </ContextMenu>
  );
}

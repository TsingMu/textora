import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

export type TableMenuItem = {
  label: string;
  detail?: string;
  checked?: boolean;
  disabled?: boolean;
  run: () => void;
};

export type TableMenuAnchor = { x: number; top: number; bottom: number };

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
  const host = useRef<HTMLDivElement>(null);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  useLayoutEffect(() => {
    const menu = host.current;
    if (!menu) return;
    const place = () => {
      const margin = 8;
      const { width, height } = menu.getBoundingClientRect();
      const x = Math.max(margin, Math.min(anchor.x, window.innerWidth - width - margin));
      const preferredY = anchor.bottom + height <= window.innerHeight - margin
        ? anchor.bottom : anchor.top - height;
      const y = Math.max(margin, Math.min(preferredY, window.innerHeight - height - margin));
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
    };
    place();
    (menu.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? menu)
      .focus({ preventScroll: true });

    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && menu.contains(event.target)) return;
      dismiss.current(false);
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    window.addEventListener("scroll", dismissOutside, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      window.removeEventListener("scroll", dismissOutside, true);
      window.removeEventListener("resize", place);
    };
  }, [anchor]);

  return createPortal(
    <div
      ref={host}
      className="wysiwyg-table-menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Escape" || event.key === "Tab") {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
          }
          onDismiss(true);
          return;
        }
        if (event.key === "Enter" && event.target instanceof HTMLButtonElement) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) event.target.click();
          return;
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        event.stopPropagation();
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled)",
        ));
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "ArrowDown"
          ? (index + 1) % buttons.length
          : (index < 0 ? buttons.length - 1 : (index - 1 + buttons.length) % buttons.length);
        buttons[next]?.focus();
      }}
    >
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
    </div>,
    document.body,
  );
}

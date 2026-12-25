import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "./ui";

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])";

/**
 * Bottom sheet on phones, centred dialog from `sm` up. Closes on Esc, on a
 * tap outside, or with the × button. Locks page scroll while open. The keyboard
 * focus moves in, stays in, and goes back to where it was.
 */
export default function Sheet({ open, onClose, title, children, footer }) {
  const panel = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Read while rendering: a field with autoFocus takes the focus before the effect runs.
  const opener = useRef(null);
  if (!open) opener.current = null;
  else if (!opener.current) opener.current = document.activeElement;

  useEffect(() => {
    if (!open) return undefined;
    const box = panel.current;
    const back = opener.current;
    if (!box.contains(document.activeElement)) box.focus();
    const onKey = (e) => {
      if (e.key === "Escape") return close.current();
      if (e.key !== "Tab") return;
      const stops = [...box.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length);
      const at = stops.indexOf(document.activeElement);
      const next = stops.at(e.shiftKey ? Math.max(at, 0) - 1 : (at + 1) % stops.length);
      if (e.shiftKey ? at <= 0 : at === stops.length - 1) {
        e.preventDefault();
        next.focus();
      } else {
        // The browser moves the focus. Safari passes over buttons and can end up outside.
        setTimeout(() => box.isConnected && !box.contains(document.activeElement) && next.focus());
      }
    };
    // Another open sheet may have it: two that pull at the focus would never end.
    const onFocus = (e) => !e.target.closest?.("[role=dialog]") && box.focus();
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
      document.body.style.overflow = prev;
      if (back?.isConnected) back.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet-fade absolute inset-0 bg-black/65 backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={panel}
        tabIndex={-1}
        className="sheet-up outline-none relative flex max-h-[92vh] w-full max-w-md flex-col rounded-t-3xl border border-line-strong bg-card shadow-2xl sm:rounded-2xl"
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-2 pt-3">
          <h3 className="text-lg font-semibold">{title}</h3>
          <Button size="icon" variant="ghost" onClick={onClose} aria-label="ปิด">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex flex-col gap-4 overflow-y-auto px-5 pb-4">{children}</div>
        {footer ? (
          <div className="flex shrink-0 gap-2 border-t border-line px-5 pb-[calc(14px+env(safe-area-inset-bottom))] pt-3.5">{footer}</div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}

import { useCallback, useEffect, useState } from "react";
import { Info } from "lucide-react";
import { helpFor } from "../lib/help";
import { renderMarkdown } from "../lib/markdown";
import { Modal } from "./ui";

/**
 * The "i" beside a page title: what this screen is for, on demand.
 *
 * Built on the shared Modal rather than a bespoke popover, which buys the
 * things that are easy to get wrong here — it portals to document.body, so the
 * header's backdrop-filter cannot clip it; its Escape handling is stack-aware,
 * so opening help from inside another modal closes the right one; and it
 * moves focus into the dialog on open and back to this icon on close.
 *
 * "?" opens it too, from anywhere on the page that is not a text field, so
 * the guidance is reachable without the mouse.
 */
export default function HelpButton({ topic }: { topic: string }) {
  const [open, setOpen] = useState(false);

  const help = helpFor(topic);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      // Not over another dialog — a form's help is its field hints.
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!help) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`About ${help.title}`}
        aria-label={`About ${help.title}`}
        className="flex items-center justify-center w-7 h-7 shrink-0 rounded-[var(--radius-md)] border border-[var(--border)] text-[var(--text-dim)] hover:text-[var(--mint)] hover:bg-[var(--navy-surface)] cursor-pointer transition-colors"
      >
        <Info size={15} strokeWidth={1.5} />
      </button>

      {open && (
        <Modal title={help.title} onClose={close}>
          <div
            data-help-panel
            className="rich-text-content text-sm max-h-[65vh] overflow-y-auto pr-1"
          >
            {/* A link in the body navigates and dismisses — "see Tax Invoicing"
                should be a click, not an errand. */}
            {renderMarkdown(help.body, close)}
          </div>
        </Modal>
      )}
    </>
  );
}

import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { badgeTone } from "../lib/objects";
import { titleCase } from "../lib/format";

/* ---------- Buttons ---------- */

type ButtonVariant = "primary" | "ghost" | "destructive" | "subtle";

export function Button({
  variant = "primary",
  className = "",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
}) {
  const base =
    "inline-flex items-center gap-2 font-medium text-sm px-4 py-2 rounded-[var(--radius-md)] cursor-pointer transition-all duration-300 ease-in-out focus:outline-none focus:ring-2 focus:ring-[var(--ring)] focus:ring-offset-2 focus:ring-offset-[var(--background)] disabled:opacity-50 disabled:cursor-not-allowed";
  const variants: Record<ButtonVariant, string> = {
    primary:
      "bg-[var(--mint)] text-[var(--primary-foreground)] hover:scale-[1.02] hover:shadow-[0_0_30px_var(--mint-a30)]",
    ghost:
      "bg-transparent text-[var(--mint)] border border-[var(--mint-a25)] hover:bg-[var(--mint-a08)] hover:border-[var(--mint-a40)]",
    destructive:
      "bg-[var(--destructive)] text-[var(--destructive-foreground)] hover:opacity-90",
    subtle:
      "bg-[var(--navy-surface)] text-[var(--text-light)] border border-[var(--border-soft)] hover:border-[var(--mint-a25)] hover:text-[var(--foreground)]",
  };
  return (
    <button className={`${base} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

/* ---------- Form controls ---------- */

const inputClasses =
  "w-full bg-[var(--section-darker)] text-[var(--foreground)] border border-[var(--input)] rounded-[var(--radius-md)] px-3.5 py-2.5 text-sm placeholder:text-[var(--text-faint)] transition-all duration-300 focus:outline-none focus:border-[var(--mint)] focus:ring-2 focus:ring-[var(--mint-glow)]";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputClasses} ${props.className ?? ""}`} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={3}
      {...props}
      className={`${inputClasses} resize-y ${props.className ?? ""}`}
    />
  );
}

export function Select({
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`${inputClasses} cursor-pointer appearance-none ${props.className ?? ""}`}
    >
      {children}
    </select>
  );
}

export function FieldLabel({
  children,
  required,
  htmlFor,
}: {
  children: ReactNode;
  required?: boolean;
  htmlFor?: string;
}) {
  const ref = useRef<HTMLLabelElement>(null);
  const autoId = useId();
  // Every form in the app is a FieldLabel followed by its control inside one
  // wrapper, and no call site passes ids. Linking the label to the first
  // control beside it is what lets a click on the label focus the field and
  // a screen reader name it — done here once rather than at a hundred call
  // sites. An explicit htmlFor wins.
  useEffect(() => {
    const label = ref.current;
    if (htmlFor || !label) return;
    const control = label.parentElement?.querySelector<HTMLElement>(
      "input, select, textarea, button, [contenteditable]",
    );
    if (!control) return;
    if (!control.id) control.id = autoId;
    label.htmlFor = control.id;
  });
  return (
    <label ref={ref} htmlFor={htmlFor} className="label-mono block mb-1.5">
      {children}
      {required && <span className="text-[var(--mint)] ml-1">*</span>}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex items-center gap-3 cursor-pointer group"
    >
      <span
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-300 ${
          checked ? "bg-[var(--mint)]" : "bg-[var(--navy-surface)]"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[var(--foreground)] transition-transform duration-300 ${
            checked ? "translate-x-[18px]" : "translate-x-[3px]"
          }`}
        />
      </span>
      {label && (
        <span className="text-sm text-[var(--text-mid)] group-hover:text-[var(--foreground)] transition-colors">
          {label}
        </span>
      )}
    </button>
  );
}

/* ---------- Badge ---------- */

export function Badge({ value }: { value: string }) {
  const tone = badgeTone(value);
  const tones = {
    mint: "bg-[var(--mint-a10)] text-[var(--mint)] border-[var(--mint-a20)]",
    neutral:
      "bg-[var(--hairline)] text-[var(--text-mid)] border-[var(--border)]",
    warn: "bg-[var(--warning-a08)] text-[var(--warning)] border-[var(--warning-a20)]",
    danger:
      "bg-[var(--danger-a08)] text-[var(--danger)] border-[var(--danger-a25)]",
  } as const;
  return (
    <span
      className={`inline-flex items-center gap-1.5 border font-[var(--font-mono)] text-[0.62rem] uppercase tracking-[0.13em] px-2 py-0.5 rounded-[var(--radius-sm)] whitespace-nowrap ${tones[tone]}`}
    >
      {tone === "mint" && (
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--mint)] animate-pulse" />
      )}
      {titleCase(value)}
    </span>
  );
}

/* ---------- Modal ---------- */

// Stack of open modals so Escape only dismisses the top-most one
const modalStack: symbol[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
const CONTROL =
  'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], button:not([disabled])';

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0,
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const idRef = useRef<symbol | null>(null);
  if (idRef.current === null) idRef.current = Symbol("modal");
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // Focus lives in the dialog while it is open: in on mount — the first
  // control in the body, or the panel itself when there is none — back to
  // whatever opened it on unmount, and Tab wraps at either end. A child that
  // has already taken focus (ConfirmModal's autoFocus on Confirm) is left
  // where it is.
  useEffect(() => {
    const panel = panelRef.current;
    const opener =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (panel && !panel.contains(document.activeElement)) {
      const body = panel.querySelector<HTMLElement>("[data-modal-body]") ?? panel;
      (body.querySelector<HTMLElement>(CONTROL) ?? panel).focus();
    }
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const trapTab = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const panel = panelRef.current;
    if (e.key !== "Tab" || !panel) return;
    const items = focusables(panel);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panel)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  useEffect(() => {
    const id = idRef.current as symbol;
    modalStack.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && modalStack[modalStack.length - 1] === id) {
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const i = modalStack.indexOf(id);
      if (i >= 0) modalStack.splice(i, 1);
    };
  }, []);

  // Render to document.body so the fixed overlay isn't trapped by an ancestor
  // that establishes a containing block for fixed elements (e.g. the header's
  // backdrop-filter) — which would otherwise clip/mis-position the modal.
  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={trapTab}
        className={`bg-[var(--card)] border border-[var(--border)] rounded-[var(--radius-xl)] p-7 mx-4 sm:mx-auto my-[4vh] sm:my-[8vh] shadow-[0_0_60px_var(--mint-a05)] focus:outline-none ${
          wide ? "max-w-3xl" : "max-w-xl"
        }`}
      >
        <div className="flex items-center justify-between mb-5">
          <h2
            id={titleId}
            className="font-[var(--font-heading)] font-bold text-lg text-[var(--foreground)]"
          >
            {title}
          </h2>
          <button
            onClick={onClose}
            className="text-[var(--text-dim)] hover:text-[var(--foreground)] cursor-pointer transition-colors p-1.5"
            aria-label="Close"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>
        <div data-modal-body>{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Confirmation dialog over the portaled Modal, for bulk/destructive actions. */
export function ConfirmModal({
  title,
  children,
  confirmLabel = "Confirm",
  destructive,
  busy,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="text-sm text-[var(--text-mid)] space-y-3">{children}</div>
      <div className="flex justify-end gap-3 mt-6">
        <Button variant="subtle" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant={destructive ? "destructive" : "primary"}
          onClick={onConfirm}
          disabled={busy}
          // Enter confirms: the question was asked, the answer is one key.
          autoFocus
        >
          {busy ? "Working…" : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

/* ---------- Misc ---------- */

export function Spinner() {
  return (
    <div className="flex items-center justify-center py-16">
      <div className="w-7 h-7 border-2 border-[var(--navy-surface)] border-t-[var(--mint)] rounded-full animate-spin" />
    </div>
  );
}

export function EmptyState({
  message,
  action,
}: {
  message: string;
  /** What to do about it — a New button, usually — so the state is not a dead end. */
  action?: ReactNode;
}) {
  return (
    <div className="text-center py-12">
      <div className="flex items-center justify-center gap-4 mb-4">
        <div className="h-px w-16 bg-gradient-to-r from-transparent to-[var(--mint-a20)]" />
        <div className="w-2.5 h-2.5 rotate-45 border border-[var(--mint)]" />
        <div className="h-px w-16 bg-gradient-to-l from-transparent to-[var(--mint-a20)]" />
      </div>
      <p className="text-[var(--text-dim)] text-sm">{message}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="bg-[var(--danger-a08)] border border-[var(--danger-a25)] rounded-[var(--radius-md)] px-4 py-3 text-sm text-[var(--danger)]">
      {message}
    </div>
  );
}

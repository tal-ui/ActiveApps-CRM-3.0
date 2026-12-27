import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Calculator, Check, Copy } from "lucide-react";
import { supabase } from "../lib/supabase";
import { copyText } from "../lib/clipboard";
import { DEFAULT_CURRENCY, fmtHoursExact, fmtMoney } from "../lib/format";
import { invalidateLookup } from "../lib/lookups";
import { monthFigures, money, type BillableEntry } from "../lib/monthFigures";
import {
  fetchLooseEntries,
  isClosedMonth,
  linkEntriesToSummary,
  monthLabel,
  monthRange,
  nextOpenMonth,
  type LooseEntry,
} from "../lib/monthlySummary";
import { useWorkspaceSettings, vatRateFor } from "../lib/workspaceSettings";
import { Button, ErrorNote } from "./ui";

interface MonthEntry extends BillableEntry {
  id: string;
  date: number;
}

interface LinkedInvoice {
  id: string;
  invoice_number: string;
  external_doc_number: string | null;
  tax_rate: number | string | null;
  tax_amount: number | string | null;
  total_amount: number | string | null;
  amount_paid: number | string | null;
}

interface Loaded {
  entries: MonthEntry[];
  loose: LooseEntry[];
  invoice: LinkedInvoice | null;
  vatExempt: boolean;
}

/** One figure. Tapping it copies the bare number, ready to paste into Morning. */
function Figure({
  label,
  value,
  raw,
  strong,
}: {
  label: string;
  value: string;
  raw: number;
  strong?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    if (!(await copyText(String(raw)))) return;
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={`${label} ${value}. Copy`}
      className="group text-left rounded-[var(--radius-md)] px-3 py-2 -mx-3 cursor-pointer transition-colors hover:bg-[var(--mint-a08)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"
    >
      <span className="label-mono mb-1 flex items-center gap-1.5">
        {label}
        {copied ? (
          <Check size={11} strokeWidth={2} className="text-[var(--mint)]" />
        ) : (
          <Copy
            size={11}
            strokeWidth={1.5}
            className="opacity-50 group-hover:opacity-100 transition-opacity"
          />
        )}
      </span>
      <span
        className={`font-[var(--font-mono)] text-[var(--foreground)] ${
          strong ? "text-lg font-semibold" : "text-sm"
        }`}
      >
        {copied ? "Copied" : value}
      </span>
    </button>
  );
}

const sumHours = (rows: BillableEntry[]) =>
  money(rows.reduce((s, e) => s + Number(e.duration ?? 0), 0));

/**
 * What to bill for the month, and whether anything has been left out of it.
 *
 * An open month shows figures worked out from its billable hours. Once an
 * invoice is on the month, the invoice's own amounts are shown instead: from
 * then on they are what the client was charged. A month marked paid with no
 * invoice shows no figures at all, because the hours cannot say what was
 * really billed.
 */
export default function MonthCard({
  summary,
  refreshKey,
  onChanged,
}: {
  summary: Record<string, unknown>;
  refreshKey: number;
  onChanged: () => void;
}) {
  const settings = useWorkspaceSettings();
  const summaryId = String(summary.id ?? "");
  const accountId = String(summary.account_id ?? "");
  const year = String(summary.year ?? "");
  const month = String(summary.month ?? "");
  const status = String(summary.status ?? "draft");
  const currency = String(summary.currency ?? DEFAULT_CURRENCY);
  const closed = isClosedMonth(status);

  const [data, setData] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [moved, setMoved] = useState<{ id: string; name: string; hours: number } | null>(
    null,
  );

  useEffect(() => {
    if (!summaryId) return;
    let cancelled = false;
    (async () => {
      const [entries, loose, invoice, account] = await Promise.all([
        supabase
          .from("time_entries")
          .select("id, date, duration, hourly_rate, is_billable, is_running")
          .eq("monthly_summary_id", summaryId)
          .eq("is_deleted", false)
          .limit(2000),
        fetchLooseEntries(accountId, year, month),
        supabase
          .from("invoices")
          .select(
            "id, invoice_number, external_doc_number, tax_rate, tax_amount, total_amount, amount_paid",
          )
          .eq("monthly_summary_id", summaryId)
          .eq("is_deleted", false)
          .order("created_at", { ascending: false })
          .limit(1),
        supabase.from("accounts").select("vat_exempt").eq("id", accountId).maybeSingle(),
      ]);
      if (cancelled) return;
      const failed =
        entries.error?.message ??
        loose.error ??
        invoice.error?.message ??
        account.error?.message;
      if (failed) {
        // Wrong money is worse than no money: show nothing rather than a
        // total that is missing part of the month.
        setLoadError(`Could not work out this month: ${failed}`);
        setData(null);
        return;
      }
      setLoadError("");
      setData({
        entries: (entries.data ?? []) as MonthEntry[],
        loose: loose.entries,
        invoice: ((invoice.data ?? [])[0] as LinkedInvoice | undefined) ?? null,
        vatExempt: !!(account.data as { vat_exempt?: boolean } | null)?.vat_exempt,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [summaryId, accountId, year, month, refreshKey]);

  async function addLoose(rows: LooseEntry[]) {
    setBusy(true);
    setError("");
    const failed = await linkEntriesToSummary(
      summaryId,
      rows.map((e) => e.id),
    );
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    onChanged();
  }

  async function billNextMonth(rows: LooseEntry[]) {
    setBusy(true);
    setError("");
    const next = await nextOpenMonth(summaryId);
    const failed = next.id
      ? await linkEntriesToSummary(
          next.id,
          rows.map((e) => e.id),
        )
      : (next.error ?? "Could not find the next month.");
    setBusy(false);
    if (failed || !next.id) {
      setError(failed ?? "Could not find the next month.");
      return;
    }
    invalidateLookup("monthly_summaries");
    setMoved({
      id: next.id,
      name: next.name ?? "the next month",
      hours: sumHours(rows),
    });
    onChanged();
  }

  if (!data && !loadError) return null;

  const figures = data
    ? monthFigures(
        data.entries,
        Number(summary.discount ?? 0),
        vatRateFor(settings, { vat_exempt: data.vatExempt }),
      )
    : null;
  const invoice = data?.invoice ?? null;
  const paidWithoutInvoice = status === "paid" && !invoice;

  // On a closed month only unbilled money is worth raising. Internal hours
  // that missed it change nothing for the client.
  const loose = (data?.loose ?? []).filter((e) => !closed || e.is_billable);
  const looseHours = sumHours(loose);
  const looseBillable = sumHours(loose.filter((e) => e.is_billable));

  const range = monthRange(year, month);
  const outside = range
    ? (data?.entries ?? []).filter(
        (e) => Number(e.date) < range.start || Number(e.date) >= range.end,
      )
    : [];
  const label = range ? monthLabel(year, month) : "this month";

  return (
    <section className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5 mb-6">
      <div className="flex items-center gap-2.5 mb-4">
        <Calculator size={16} strokeWidth={1.5} className="text-[var(--mint)]" />
        <h3 className="font-[var(--font-heading)] font-semibold text-sm text-[var(--foreground)]">
          {invoice
            ? `Invoice ${invoice.external_doc_number ?? invoice.invoice_number}`
            : "To Bill"}
        </h3>
      </div>

      {loadError && <ErrorNote message={loadError} />}
      {error && (
        <div className="mb-4">
          <ErrorNote message={error} />
        </div>
      )}

      {data && paidWithoutInvoice && (
        <p className="text-sm text-[var(--text-mid)]">
          Marked paid. No invoice linked.
        </p>
      )}

      {invoice && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-3">
          <Figure
            label="Before VAT"
            value={fmtMoney(
              Number(invoice.total_amount ?? 0) - Number(invoice.tax_amount ?? 0),
              currency,
            )}
            raw={money(
              Number(invoice.total_amount ?? 0) - Number(invoice.tax_amount ?? 0),
            )}
          />
          <Figure
            label={`VAT ${Number(invoice.tax_rate ?? 0)}%`}
            value={fmtMoney(invoice.tax_amount ?? 0, currency)}
            raw={money(Number(invoice.tax_amount ?? 0))}
          />
          <Figure
            label="Total"
            value={fmtMoney(invoice.total_amount ?? 0, currency)}
            raw={money(Number(invoice.total_amount ?? 0))}
            strong
          />
          <Figure
            label="Paid"
            value={fmtMoney(invoice.amount_paid ?? 0, currency)}
            raw={money(Number(invoice.amount_paid ?? 0))}
          />
        </div>
      )}

      {figures && !invoice && !paidWithoutInvoice && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-3">
          <Figure
            label="Billable hours"
            value={fmtHoursExact(figures.billableHours)}
            raw={figures.billableHours}
          />
          {figures.rates.map((r) => (
            <Figure
              key={r.rate}
              label={
                figures.rates.length > 1
                  ? `Rate for ${fmtHoursExact(r.hours)}`
                  : "Hourly rate"
              }
              value={fmtMoney(r.rate, currency)}
              raw={r.rate}
            />
          ))}
          {figures.discountPercent > 0 && (
            <Figure
              label={`Discount ${figures.discountPercent}%`}
              value={fmtMoney(figures.discountAmount, currency)}
              raw={figures.discountAmount}
            />
          )}
          <Figure
            label="Before VAT"
            value={fmtMoney(figures.net, currency)}
            raw={figures.net}
          />
          <Figure
            label={`VAT ${figures.vatRate}%`}
            value={fmtMoney(figures.vat, currency)}
            raw={figures.vat}
          />
          <Figure
            label="Total"
            value={fmtMoney(figures.total, currency)}
            raw={figures.total}
            strong
          />
        </div>
      )}

      {figures && !invoice && !paidWithoutInvoice && figures.hours > figures.billableHours && (
        <p className="text-xs text-[var(--text-faint)] mt-3">
          {fmtHoursExact(figures.hours - figures.billableHours)} not billable, left out
          of these figures.
        </p>
      )}

      {!closed && outside.length > 0 && (
        <p className="text-xs text-[var(--warning)] mt-3">
          {fmtHoursExact(sumHours(outside))} on this month{" "}
          {sumHours(outside) === 1 ? "is" : "are"} dated outside {label}.
        </p>
      )}

      {loose.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-4 border-t border-[var(--border-soft)]">
          <p className="text-sm text-[var(--warning)]">
            {fmtHoursExact(looseHours)} dated {label}{" "}
            {looseHours === 1 ? "is" : "are"} on no month
            {!closed && looseBillable !== looseHours
              ? `, ${fmtHoursExact(looseBillable)} of them billable`
              : ""}
            .
          </p>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => void (closed ? billNextMonth(loose) : addLoose(loose))}
          >
            {busy ? "Working…" : closed ? "Bill next month" : "Add them"}
          </Button>
        </div>
      )}

      {moved && (
        <p className="text-sm text-[var(--text-mid)] mt-3">
          {fmtHoursExact(moved.hours)} moved to{" "}
          <Link
            to={`/monthly_summaries/${moved.id}`}
            className="text-[var(--mint)] hover:underline"
          >
            {moved.name}
          </Link>
          .
        </p>
      )}
    </section>
  );
}

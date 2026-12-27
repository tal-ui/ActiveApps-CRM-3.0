import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { RefreshCw, Wrench } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { useLookupMaps } from "../../lib/lookups";
import { invalidateLookup } from "../../lib/lookups";
import { fmtCurrency, fmtDate, fmtHours, timeAgo } from "../../lib/format";
import { notifyTimeEntriesChanged } from "../../components/TimerWidget";
import {
  fetchDeletedRecords,
  fetchNoTaskEntries,
  fetchOverdueTasks,
  fetchPastDueInvoices,
  fetchSoftDeletedCounts,
  fetchStuckTimers,
  fetchUnlinkedEntryGroups,
  fixSummaryGroup,
  markInvoicesOverdue,
  restoreRecord,
  restoreSoftDeleted,
  stopStuckTimers,
  type DeletedRecord,
  type NoTaskEntry,
  type OverdueTask,
  type PastDueInvoice,
  type SoftDeleteTable,
  type StuckTimer,
  type SummaryGroup,
  type UnlinkedEntriesResult,
  type Severity,
} from "../../lib/health";
import {
  Button,
  ConfirmModal,
  EmptyState,
  ErrorNote,
  Spinner,
} from "../../components/ui";
import HelpButton from "../../components/HelpButton";

const SEVERITY_TONES: Record<Severity, string> = {
  critical: "bg-[var(--danger-a08)] text-[var(--danger)] border-[var(--danger-a25)]",
  warning: "bg-[var(--warning-a08)] text-[var(--warning)] border-[var(--warning-a20)]",
  info: "bg-[var(--hairline)] text-[var(--text-mid)] border-[var(--border)]",
};

function SeverityChip({ severity }: { severity: Severity }) {
  return (
    <span
      className={`inline-flex items-center border font-[var(--font-mono)] text-[0.62rem] uppercase tracking-[0.13em] px-2 py-0.5 rounded-[var(--radius-sm)] ${SEVERITY_TONES[severity]}`}
    >
      {severity}
    </span>
  );
}

function CheckCard({
  title,
  severity,
  count,
  description,
  action,
  children,
}: {
  title: string;
  severity: Severity;
  count: number;
  description: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const healthy = count === 0;
  return (
    <section
      className={`bg-[var(--card)] border rounded-[var(--radius-lg)] p-5 ${
        healthy
          ? "border-[var(--border-soft)]"
          : severity === "critical"
            ? "border-[var(--danger-a30)]"
            : "border-[var(--border-soft)]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-1.5">
        <div className="flex items-center gap-2.5">
          <h3 className="font-[var(--font-heading)] font-semibold text-sm text-[var(--foreground)]">
            {title}
          </h3>
          <SeverityChip severity={severity} />
          <span
            className={`font-[var(--font-mono)] text-sm ${healthy ? "text-[var(--mint)]" : "text-[var(--foreground)]"}`}
          >
            {healthy ? "✓ 0" : count}
          </span>
        </div>
        {!healthy && action}
      </div>
      <p className="text-xs text-[var(--text-faint)] mb-3">{description}</p>
      {!healthy && children}
    </section>
  );
}

export default function MaintenancePage() {
  const { profile } = useAuth();
  const lookupMaps = useLookupMaps(["projects", "accounts"]);

  const [unlinked, setUnlinked] = useState<UnlinkedEntriesResult | null>(null);
  const [stuck, setStuck] = useState<StuckTimer[] | null>(null);
  const [noTask, setNoTask] = useState<NoTaskEntry[] | null>(null);
  const [overdueTasks, setOverdueTasks] = useState<OverdueTask[] | null>(null);
  const [pastDue, setPastDue] = useState<PastDueInvoice[] | null>(null);
  const [softDeleted, setSoftDeleted] = useState<
    { table: SoftDeleteTable; count: number }[] | null
  >(null);
  // Trash drill-down: which table is expanded and its deleted rows
  const [expandedTrash, setExpandedTrash] = useState<string | null>(null);
  const [trashRows, setTrashRows] = useState<DeletedRecord[] | null>(null);

  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null); // id of the running fix
  const [confirm, setConfirm] = useState<
    | { kind: "fix-all-summaries" }
    | { kind: "fix-group"; group: SummaryGroup }
    | { kind: "stop-timers" }
    | { kind: "restore"; table: SoftDeleteTable; count: number }
    | null
  >(null);

  const loadAll = useCallback(() => {
    fetchUnlinkedEntryGroups().then(setUnlinked);
    fetchStuckTimers().then(setStuck);
    fetchNoTaskEntries().then(setNoTask);
    fetchOverdueTasks().then(setOverdueTasks);
    fetchPastDueInvoices().then(setPastDue);
    fetchSoftDeletedCounts().then(setSoftDeleted);
  }, []);

  useEffect(loadAll, [loadAll]);

  // Refresh the expanded trash list whenever it opens or a restore lands
  useEffect(() => {
    if (!expandedTrash) return;
    let live = true;
    setTrashRows(null);
    fetchDeletedRecords(expandedTrash).then((rows) => {
      if (live) setTrashRows(rows);
    });
    return () => {
      live = false;
    };
  }, [expandedTrash, softDeleted]);

  function toggleTrash(table: string) {
    setExpandedTrash((cur) => (cur === table ? null : table));
  }

  const loading =
    !unlinked || !stuck || !noTask || !overdueTasks || !pastDue || !softDeleted;

  const softDeletedTotal = useMemo(
    () => (softDeleted ?? []).reduce((s, t) => s + t.count, 0),
    [softDeleted],
  );

  const issueTotals = useMemo(() => {
    if (loading) return { critical: 0, warning: 0, info: 0 };
    return {
      critical: stuck!.length,
      warning: unlinked!.total + overdueTasks!.length + pastDue!.length,
      info: noTask!.length + softDeletedTotal,
    };
  }, [loading, stuck, unlinked, overdueTasks, pastDue, noTask, softDeletedTotal]);

  async function runFix(id: string, fn: () => Promise<string | null>, after?: () => void) {
    setError("");
    setNote("");
    setBusy(id);
    const err = await fn();
    setBusy(null);
    setConfirm(null);
    if (err) {
      setError(err);
      return;
    }
    after?.();
    loadAll();
  }

  // Months already invoiced or paid take no more hours, so they are skipped
  // and reported rather than failing the rest.
  const fixable = (unlinked?.groups ?? []).filter((g) => !g.closedMonthId);
  const skipped = (unlinked?.groups ?? []).filter((g) => g.closedMonthId);

  async function fixAllGroups(): Promise<string | null> {
    for (const g of fixable) {
      const err = await fixSummaryGroup(g, profile);
      if (err) return err;
    }
    invalidateLookup("monthly_summaries");
    if (skipped.length > 0) {
      setNote(
        `Skipped, already invoiced or paid: ${skipped
          .map((g) => `${g.accountName} — ${g.label}`)
          .join(", ")}. Open the month to bill its late hours next month.`,
      );
    }
    return null;
  }

  const projName = (id: string) => lookupMaps.projects?.[id] ?? id;
  const acctName = (id: string) => lookupMaps.accounts?.[id] ?? id;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-[var(--radius)] bg-[var(--mint-a08)] border border-[var(--mint-a20)] flex items-center justify-center">
            <Wrench size={20} strokeWidth={1.5} className="text-[var(--mint)]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-[var(--font-heading)] font-bold text-xl text-[var(--foreground)]">
                Data Maintenance
              </h1>
              <HelpButton topic="/settings/maintenance" />
            </div>
            <p className="label-mono">health checks & bulk fixes</p>
          </div>
        </div>
        <Button variant="subtle" onClick={loadAll} disabled={loading}>
          <RefreshCw size={15} strokeWidth={1.8} className={loading ? "animate-spin" : ""} />
          Re-run Checks
        </Button>
      </div>

      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}
      {note && <p className="mb-6 text-sm text-[var(--text-mid)]">{note}</p>}

      {loading ? (
        <Spinner />
      ) : (
        <>
          {/* Severity summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
            {(
              [
                ["critical", issueTotals.critical],
                ["warning", issueTotals.warning],
                ["info", issueTotals.info],
              ] as [Severity, number][]
            ).map(([sev, n]) => (
              <div
                key={sev}
                className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5"
              >
                <p className="label-mono mb-2">{sev}</p>
                <p
                  className={`font-[var(--font-heading)] font-bold text-2xl ${
                    n === 0
                      ? "text-[var(--mint)]"
                      : sev === "critical"
                        ? "text-[var(--danger)]"
                        : "text-[var(--foreground)]"
                  }`}
                >
                  {n === 0 ? "Clear" : n}
                </p>
              </div>
            ))}
          </div>

          <div className="space-y-6">
            {/* (c) Stuck timers */}
            <CheckCard
              title="Stuck Running Timers"
              severity="critical"
              count={stuck!.length}
              description="Timers running for more than 8 hours. Fixing stops each timer and writes its actual elapsed hours."
              action={
                <Button onClick={() => setConfirm({ kind: "stop-timers" })} disabled={!!busy}>
                  Stop & Finalize
                </Button>
              }
            >
              <div className="space-y-1.5 text-sm">
                {stuck!.slice(0, 25).map((t) => (
                  <div key={t.id} className="flex items-center gap-3">
                    <Link
                      to={`/time_entries/${t.id}`}
                      className="text-[var(--mint)] hover:underline truncate"
                    >
                      {projName(t.project_id)}
                    </Link>
                    <span className="font-[var(--font-mono)] text-xs text-[var(--danger)]">
                      {fmtHours((Date.now() - t.start_time) / 3600000)} elapsed
                    </span>
                    <span className="text-xs text-[var(--text-faint)] truncate">
                      {t.description ?? ""}
                    </span>
                  </div>
                ))}
              </div>
            </CheckCard>

            {/* (a) Unlinked time entries */}
            <CheckCard
              title="Time Entries Without a Monthly Summary"
              severity="warning"
              count={unlinked!.total}
              description="Completed entries not linked to any Monthly Summary — their hours are invisible to billing roll-ups. Fixing creates (or reuses) the summary for each account + month and links the entries; totals recompute automatically. Months already invoiced or paid are skipped."
              action={
                <Button
                  onClick={() => setConfirm({ kind: "fix-all-summaries" })}
                  disabled={!!busy || fixable.length === 0}
                >
                  Fix All Groups
                </Button>
              }
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left">
                      {["Account", "Month", "Entries", "Hours", ""].map((h, i) => (
                        <th key={i} className="label-mono font-normal pb-2 pr-4">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {unlinked!.groups.slice(0, 25).map((g) => (
                      <tr
                        key={`${g.accountId}-${g.year}-${g.month}`}
                        className="border-t border-[var(--border-soft)]"
                      >
                        <td className="py-2 pr-4 text-[var(--foreground)]">{g.accountName}</td>
                        <td className="py-2 pr-4 text-[var(--text-mid)]">{g.label}</td>
                        <td className="py-2 pr-4 font-[var(--font-mono)] text-xs">
                          {g.entryIds.length}
                        </td>
                        <td className="py-2 pr-4 font-[var(--font-mono)] text-xs">
                          {fmtHours(g.hours)}
                        </td>
                        <td className="py-2">
                          {g.closedMonthId ? (
                            <Link
                              to={`/monthly_summaries/${g.closedMonthId}`}
                              className="text-[var(--mint)] hover:underline"
                            >
                              Month closed, open it
                            </Link>
                          ) : (
                            <Button
                              variant="ghost"
                              className="!px-3 !py-1"
                              disabled={!!busy}
                              onClick={() => setConfirm({ kind: "fix-group", group: g })}
                            >
                              Generate & Link
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {unlinked!.groups.length > 25 && (
                  <p className="label-mono mt-2">
                    +{unlinked!.groups.length - 25} more groups
                  </p>
                )}
                {unlinked!.unfixable.length > 0 && (
                  <p className="text-xs text-[var(--warning)] mt-3">
                    {unlinked!.unfixable.length} entr
                    {unlinked!.unfixable.length === 1 ? "y" : "ies"} belong to projects
                    with no account and can't be fixed automatically.
                  </p>
                )}
              </div>
            </CheckCard>

            {/* (e) Past-due sent invoices */}
            <CheckCard
              title="Sent Invoices Past Due"
              severity="warning"
              count={pastDue!.length}
              description="Invoices still marked 'sent' after their due date. Fixing marks them overdue (same as the hourly automation)."
              action={
                <Button
                  disabled={!!busy}
                  onClick={() =>
                    runFix("invoices", () => markInvoicesOverdue(pastDue!, profile))
                  }
                >
                  {busy === "invoices" ? "Working…" : "Mark Overdue"}
                </Button>
              }
            >
              <div className="space-y-1.5 text-sm">
                {pastDue!.slice(0, 25).map((i) => (
                  <div key={i.id} className="flex flex-wrap items-center gap-3">
                    <Link
                      to={`/invoices/${i.id}`}
                      className="text-[var(--mint)] hover:underline"
                    >
                      {i.invoice_number}
                    </Link>
                    <span className="text-xs text-[var(--text-mid)] truncate">{acctName(i.account_id)}</span>
                    <span className="font-[var(--font-mono)] text-xs text-[var(--text-dim)]">
                      {fmtCurrency(i.total_amount)}
                    </span>
                    <span className="text-xs text-[var(--danger)]">due {fmtDate(i.due_date)}</span>
                  </div>
                ))}
              </div>
            </CheckCard>

            {/* (d) Overdue tasks — informational */}
            <CheckCard
              title="Overdue Open Tasks"
              severity="warning"
              count={overdueTasks!.length}
              description="Open tasks past their due date. Review and reschedule or complete them individually — bulk-editing due dates would falsify planning data."
            >
              <div className="space-y-1.5 text-sm">
                {overdueTasks!.slice(0, 25).map((t) => (
                  <div key={t.id} className="flex items-center gap-3">
                    <Link to={`/tasks/${t.id}`} className="text-[var(--mint)] hover:underline truncate">
                      {t.name}
                    </Link>
                    <span className="text-xs text-[var(--text-mid)] truncate">
                      {projName(t.project_id)}
                    </span>
                    <span className="text-xs text-[var(--danger)] shrink-0">
                      due {fmtDate(t.due_date)}
                    </span>
                  </div>
                ))}
              </div>
            </CheckCard>

            {/* (b) Entries without a task — informational */}
            <CheckCard
              title="Time Entries Without a Task"
              severity="info"
              count={noTask!.length}
              description="Completed entries with no task relationship. Assigning the right task needs human judgment — open each entry to fix."
            >
              <div className="space-y-1.5 text-sm">
                {noTask!.slice(0, 25).map((e) => (
                  <div key={e.id} className="flex items-center gap-3">
                    <Link
                      to={`/time_entries/${e.id}`}
                      className="text-[var(--mint)] hover:underline"
                    >
                      {fmtDate(e.date)} · {fmtHours(Number(e.duration ?? 0))}
                    </Link>
                    <span className="text-xs text-[var(--text-mid)] truncate">
                      {projName(e.project_id)}
                    </span>
                    <span className="text-xs text-[var(--text-faint)] truncate">
                      {e.description ?? ""}
                    </span>
                  </div>
                ))}
              </div>
            </CheckCard>

            {/* (f) Soft-deleted rows */}
            <CheckCard
              title="Soft-Deleted Rows"
              severity="info"
              count={softDeletedTotal}
              description="Rows flagged is_deleted across core tables. Restore brings them back; permanent purge is intentionally not offered."
            >
              <div className="space-y-2 text-sm">
                {softDeleted!
                  .filter((t) => t.count > 0)
                  .map((t) => {
                    const open = expandedTrash === t.table;
                    return (
                      <div key={t.table}>
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            onClick={() => toggleTrash(t.table)}
                            className="font-[var(--font-mono)] text-xs text-[var(--text-mid)] w-40 text-left hover:text-[var(--mint)] cursor-pointer transition-colors"
                            aria-expanded={open}
                          >
                            {open ? "▾" : "▸"} {t.table}
                          </button>
                          <span className="font-[var(--font-mono)] text-xs">{t.count}</span>
                          <Button
                            variant="ghost"
                            className="!px-3 !py-1"
                            disabled={!!busy}
                            onClick={() =>
                              setConfirm({ kind: "restore", table: t.table, count: t.count })
                            }
                          >
                            Restore All
                          </Button>
                        </div>
                        {open && (
                          <div className="mt-2 ml-4 pl-3 border-l border-[var(--border)] space-y-1.5">
                            {trashRows === null ? (
                              <p className="label-mono">Loading…</p>
                            ) : trashRows.length === 0 ? (
                              <p className="label-mono">Nothing to show.</p>
                            ) : (
                              trashRows.map((r) => (
                                <div
                                  key={r.id}
                                  className="flex flex-wrap items-center gap-3"
                                >
                                  <span className="text-[var(--text-light)] truncate max-w-[260px]">
                                    {r.title}
                                  </span>
                                  <span className="label-mono">
                                    {r.updated_at ? timeAgo(r.updated_at) : "—"}
                                  </span>
                                  <Button
                                    variant="ghost"
                                    className="!px-2.5 !py-0.5 !text-xs"
                                    disabled={!!busy}
                                    onClick={() =>
                                      runFix(`restore-${r.id}`, () =>
                                        restoreRecord(t.table, r.id, r.title, profile),
                                      )
                                    }
                                  >
                                    Restore
                                  </Button>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </CheckCard>
          </div>
        </>
      )}

      {/* Confirmations */}
      {confirm?.kind === "fix-all-summaries" && unlinked && (
        <ConfirmModal
          title="Generate & Link Monthly Summaries"
          confirmLabel={`Fix ${fixable.length} group${fixable.length === 1 ? "" : "s"}`}
          busy={busy === "fix-all"}
          onClose={() => setConfirm(null)}
          onConfirm={() => runFix("fix-all", fixAllGroups)}
        >
          <p>
            This will create or reuse{" "}
            <span className="text-[var(--foreground)]">
              {fixable.length} monthly summar
              {fixable.length === 1 ? "y" : "ies"}
            </span>{" "}
            and link{" "}
            <span className="text-[var(--foreground)]">
              {fixable.reduce((s, g) => s + g.entryIds.length, 0)} time entries
            </span>{" "}
            to them. Summary totals recompute automatically. This action is recorded in
            the audit log.
          </p>
        </ConfirmModal>
      )}
      {confirm?.kind === "fix-group" && (
        <ConfirmModal
          title="Generate & Link Monthly Summary"
          confirmLabel="Generate & Link"
          busy={busy === "fix-group"}
          onClose={() => setConfirm(null)}
          onConfirm={() =>
            runFix("fix-group", async () => {
              const err = await fixSummaryGroup(confirm.group, profile);
              if (!err) invalidateLookup("monthly_summaries");
              return err;
            })
          }
        >
          <p>
            Link{" "}
            <span className="text-[var(--foreground)]">
              {confirm.group.entryIds.length} entries ({fmtHours(confirm.group.hours)})
            </span>{" "}
            to <span className="text-[var(--foreground)]">{confirm.group.accountName}</span>{" "}
            — {confirm.group.label}?
          </p>
        </ConfirmModal>
      )}
      {confirm?.kind === "stop-timers" && stuck && (
        <ConfirmModal
          title="Stop & Finalize Stuck Timers"
          confirmLabel={`Stop ${stuck.length} timer${stuck.length === 1 ? "" : "s"}`}
          destructive
          busy={busy === "stop-timers"}
          onClose={() => setConfirm(null)}
          onConfirm={() =>
            runFix(
              "stop-timers",
              () => stopStuckTimers(stuck, profile),
              notifyTimeEntriesChanged,
            )
          }
        >
          <p>Each timer is stopped and its full elapsed time is written as the duration:</p>
          <ul className="space-y-1">
            {stuck.map((t) => (
              <li key={t.id} className="font-[var(--font-mono)] text-xs">
                {projName(t.project_id)} — {fmtHours((Date.now() - t.start_time) / 3600000)}
              </li>
            ))}
          </ul>
        </ConfirmModal>
      )}
      {confirm?.kind === "restore" && (
        <ConfirmModal
          title={`Restore ${confirm.table}`}
          confirmLabel={`Restore ${confirm.count} row${confirm.count === 1 ? "" : "s"}`}
          busy={busy === "restore"}
          onClose={() => setConfirm(null)}
          onConfirm={() =>
            runFix("restore", () => restoreSoftDeleted(confirm.table, profile))
          }
        >
          <p>
            Restore all{" "}
            <span className="text-[var(--foreground)]">
              {confirm.count} soft-deleted row{confirm.count === 1 ? "" : "s"}
            </span>{" "}
            in <span className="font-[var(--font-mono)]">{confirm.table}</span>? They will
            reappear throughout the app.
          </p>
        </ConfirmModal>
      )}
    </div>
  );
}

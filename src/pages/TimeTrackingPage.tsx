import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Clock, Download, FileSpreadsheet, Plus } from "lucide-react";
import { supabase } from "../lib/supabase";
import { OBJECTS } from "../lib/objects";
import { invalidateLookup, useLookupMaps, useLookupOptions } from "../lib/lookups";
import { useAuth } from "../lib/auth";
import {
  ensureMonthlySummary,
  isClosedMonth,
  linkEntriesToSummary,
  monthLabel,
} from "../lib/monthlySummary";
import { insertAudit } from "../lib/audit";
import { fmtCurrency, fmtHours, fmtHoursExact } from "../lib/format";
import {
  Button,
  EmptyState,
  ErrorNote,
  Input,
  Modal,
  Select,
  Spinner,
} from "../components/ui";
import DataTable from "../components/DataTable";
import RecordForm from "../components/RecordForm";
import HelpButton from "../components/HelpButton";

interface Entry {
  id: string;
  project_id: string;
  task_id: string | null;
  date: number;
  duration: number | string;
  is_billable: boolean;
  hourly_rate: number | null;
  description: string | null;
  is_running: boolean;
  monthly_summary_id: string | null;
  [key: string]: unknown;
}

/** A month some of the listed entries already sit on. */
interface EntryMonth {
  id: string;
  name: string;
  status: string | null;
  account_id: string;
  year: string | null;
  month: string | null;
  is_deleted: boolean | null;
}

function currentMonthInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthBounds(month: string): { start: number; end: number; label: string } {
  const [y, m] = month.split("-").map(Number);
  const start = new Date(y, m - 1, 1);
  const end = new Date(y, m, 1);
  return {
    start: start.getTime(),
    end: end.getTime(),
    label: start.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
  };
}

export default function TimeTrackingPage() {
  const def = OBJECTS.time_entries;
  const navigate = useNavigate();
  const { profile } = useAuth();
  const [accountId, setAccountId] = useState("");
  const [month, setMonth] = useState(currentMonthInput());
  const [billableFilter, setBillableFilter] = useState<"all" | "billable" | "non">("all");
  const [rows, setRows] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [reload, setReload] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  // Entries already filed on another open month, waiting for a yes or no.
  const [elsewhere, setElsewhere] = useState<{ month: EntryMonth; entries: Entry[] }[]>(
    [],
  );
  const [monthReady, setMonthReady] = useState(false);

  const accounts = useLookupOptions("accounts");
  const lookupMaps = useLookupMaps(["projects", "tasks"]);

  // project_id -> account_id, so entries can be filtered by account.
  const [projectAccount, setProjectAccount] = useState<Record<string, string>>({});
  useEffect(() => {
    supabase
      .from("projects")
      .select("id,account_id")
      .then(({ data }) => {
        const m: Record<string, string> = {};
        for (const p of (data ?? []) as { id: string; account_id: string }[]) {
          m[p.id] = p.account_id;
        }
        setProjectAccount(m);
      });
  }, []);

  const accountProjectIds = useMemo(
    () =>
      accountId
        ? Object.entries(projectAccount)
            .filter(([, a]) => a === accountId)
            .map(([id]) => id)
        : [],
    [accountId, projectAccount],
  );

  // Refresh when the global timer saves an entry
  useEffect(() => {
    const handler = () => setReload((r) => r + 1);
    window.addEventListener("time-entries-changed", handler);
    return () => window.removeEventListener("time-entries-changed", handler);
  }, []);

  // Entries may not fall in the current calendar month (e.g. right after the
  // month rolls over — which happens earlier in UTC+ timezones). Land on the
  // most recent month that actually has data so the page never looks empty
  // when entries exist.
  useEffect(() => {
    supabase
      .from("time_entries")
      .select("date")
      .eq("is_deleted", false)
      .order("date", { ascending: false })
      .limit(1)
      .then(({ data }) => {
        const latest = data?.[0]?.date as number | undefined;
        if (latest) {
          const d = new Date(Number(latest));
          setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
        }
        setMonthReady(true);
      });
  }, []);

  useEffect(() => {
    if (!monthReady) return;
    // Generate files whatever is listed, so a slow answer for the previous
    // account must never land under the one selected now.
    let cancelled = false;
    setLoading(true);
    const { start, end } = monthBounds(month);
    let query = supabase
      .from("time_entries")
      .select("*")
      .eq("is_deleted", false)
      .gte("date", start)
      .lt("date", end)
      .order("date", { ascending: false })
      .limit(2000);
    if (accountId) {
      // no matching projects -> force empty result
      query = query.in("project_id", accountProjectIds.length ? accountProjectIds : ["__none__"]);
    }
    query.then(({ data, error: loadError }) => {
      if (cancelled) return;
      setError(loadError ? `Could not load the time entries: ${loadError.message}` : "");
      setRows((data ?? []) as Entry[]);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [month, accountId, accountProjectIds, reload, monthReady]);

  const filtered = useMemo(() => {
    if (billableFilter === "all") return rows;
    return rows.filter((r) =>
      billableFilter === "billable" ? r.is_billable : !r.is_billable,
    );
  }, [rows, billableFilter]);

  const totals = useMemo(() => {
    const completed = filtered.filter((r) => !r.is_running);
    const total = completed.reduce((s, r) => s + Number(r.duration ?? 0), 0);
    const billable = completed
      .filter((r) => r.is_billable)
      .reduce((s, r) => s + Number(r.duration ?? 0), 0);
    const value = completed
      .filter((r) => r.is_billable)
      .reduce((s, r) => s + Number(r.duration ?? 0) * Number(r.hourly_rate ?? 0), 0);
    return { total, billable, nonBillable: total - billable, value };
  }, [filtered]);

  const byProject = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of filtered) {
      if (r.is_running) continue;
      const label = lookupMaps.projects?.[r.project_id] ?? "Unknown project";
      map.set(label, (map.get(label) ?? 0) + Number(r.duration ?? 0));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [filtered, lookupMaps]);
  const maxProjectHours = Math.max(1, ...byProject.map(([, h]) => h));

  const columns = useMemo(() => {
    const names = ["project_id", "task_id", "date", "duration", "is_billable", "description"];
    return names
      .map((n) => def.fields.find((f) => f.name === n))
      .filter((f): f is NonNullable<typeof f> => !!f);
  }, [def]);

  const accountName = accountId
    ? (accounts.find((a) => a.value === accountId)?.label ?? "Account")
    : "All Accounts";
  const reportEntries = filtered.filter((r) => !r.is_running);

  async function exportPdf() {
    setExporting(true);
    const { generateMonthlyReport } = await import("../lib/pdf");
    const { label } = monthBounds(month);
    await generateMonthlyReport({
      monthLabel: label,
      projectFilter: accountName,
      entries: reportEntries.map((r) => ({
        date: Number(r.date),
        duration: Number(r.duration ?? 0),
        is_billable: r.is_billable,
        description: r.description,
        project: lookupMaps.projects?.[r.project_id] ?? "Unknown project",
        task: r.task_id ? (lookupMaps.tasks?.[r.task_id] ?? "") : "",
      })),
    });
    setExporting(false);
  }

  // Generate the report as a Monthly Summary: create (or reuse) the summary for
  // this account + month and link the listed time entries to it. The DB
  // roll-up triggers then compute its total hours / sub-total / total amount.
  //
  // It takes the entries that are on no month, or on a deleted one. Entries on
  // another open month were put there by someone, so they move only after a
  // yes; entries on a closed month are already billed and never move.
  async function generateSummary(moveElsewhere?: boolean) {
    if (!accountId || loading || reportEntries.length === 0) return;
    setError("");
    setGenerating(true);
    const [yStr, mStr] = month.split("-"); // YYYY, MM
    const me = profile?.id ?? "system";
    const fail = (message: string) => {
      setError(message);
      setGenerating(false);
      setElsewhere([]);
    };

    const monthIds = Array.from(
      new Set(reportEntries.map((r) => r.monthly_summary_id).filter(Boolean)),
    ) as string[];
    let months: EntryMonth[] = [];
    if (monthIds.length > 0) {
      const { data, error: monthsError } = await supabase
        .from("monthly_summaries")
        .select("id, name, status, account_id, year, month, is_deleted")
        .in("id", monthIds);
      if (monthsError) return fail(monthsError.message);
      months = (data ?? []) as EntryMonth[];
    }
    const monthOf = new Map(
      months.filter((m) => !m.is_deleted).map((m) => [m.id, m] as const),
    );
    const isTarget = (m: EntryMonth) =>
      m.account_id === accountId && m.year === yStr && m.month === mStr;

    const free = reportEntries.filter((r) => !monthOf.has(r.monthly_summary_id ?? ""));
    const onOtherOpen = months
      .filter((m) => !m.is_deleted && !isTarget(m) && !isClosedMonth(m.status))
      .map((m) => ({
        month: m,
        entries: reportEntries.filter((r) => r.monthly_summary_id === m.id),
      }));
    if (onOtherOpen.length > 0 && moveElsewhere === undefined) {
      setElsewhere(onOtherOpen);
      setGenerating(false);
      return;
    }
    setElsewhere([]);

    const res = await ensureMonthlySummary({
      accountId,
      accountName,
      year: yStr,
      month: mStr,
      ownerId: me,
    });
    if (!res.id) return fail(res.error ?? "Could not create the monthly summary.");

    // A closed month takes no more hours. Its page counts the late ones and
    // offers to bill them next month, so go there rather than fail here.
    if (!isClosedMonth(res.status)) {
      const toLink = [
        ...free,
        ...(moveElsewhere ? onOtherOpen.flatMap((g) => g.entries) : []),
      ].map((r) => r.id);
      const linkErr = await linkEntriesToSummary(res.id, toLink);
      if (linkErr) return fail(linkErr);
      if (toLink.length > 0) {
        void insertAudit(profile, {
          action: "link_summary",
          entity_type: "monthly_summary",
          entity_id: res.id,
          summary: `Generated monthly summary for ${accountName} (${month}) linking ${toLink.length} time entries`,
        });
      }
    }
    invalidateLookup("monthly_summaries");
    setGenerating(false);
    navigate(`/monthly_summaries/${res.id}`);
  }

  const stats = [
    { label: "Total Hours", value: fmtHours(totals.total) },
    { label: "Billable", value: fmtHours(totals.billable) },
    { label: "Non-Billable", value: fmtHours(totals.nonBillable) },
    { label: "Billable Value", value: fmtCurrency(totals.value) },
  ];

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-[var(--radius)] bg-[var(--mint-a08)] border border-[var(--mint-a20)] flex items-center justify-center">
            <Clock size={20} strokeWidth={1.5} className="text-[var(--mint)]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-[var(--font-heading)] font-bold text-xl text-[var(--foreground)]">
                Time Tracking
              </h1>
              <HelpButton topic="/time_entries" />
            </div>
            <p className="label-mono">
              {filtered.length} entr{filtered.length === 1 ? "y" : "ies"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="ghost"
            onClick={exportPdf}
            disabled={exporting || reportEntries.length === 0}
          >
            <Download size={15} strokeWidth={1.5} />
            {exporting ? "Generating…" : "Export PDF"}
          </Button>
          <Button variant="ghost" onClick={() => setShowForm(true)}>
            <Plus size={16} strokeWidth={2} />
            Log Time
          </Button>
          <Button
            onClick={() => void generateSummary()}
            disabled={generating || loading || !accountId || reportEntries.length === 0}
            title={
              !accountId
                ? "Select an account to generate a Monthly Summary"
                : reportEntries.length === 0
                  ? "No time entries to log"
                  : "Log this report as a Monthly Summary"
            }
          >
            <FileSpreadsheet size={15} strokeWidth={1.5} />
            {generating ? "Logging…" : "Generate Monthly Summary"}
          </Button>
        </div>
      </div>

      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      {/* Filters: Account, then Month */}
      <div className="flex flex-wrap items-end gap-4 bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-4 mb-6">
        <div className="w-full min-w-0 sm:w-auto">
          <p className="label-mono mb-1.5">Account</p>
          <Select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="w-60"
          >
            <option value="">All accounts</option>
            {accounts.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-full min-w-0 sm:w-auto">
          <p className="label-mono mb-1.5">Month</p>
          <Input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="w-44"
          />
        </div>
        <div className="w-full min-w-0 sm:w-auto">
          <p className="label-mono mb-1.5">Billing</p>
          <Select
            value={billableFilter}
            onChange={(e) =>
              setBillableFilter(e.target.value as "all" | "billable" | "non")
            }
            className="w-40"
          >
            <option value="all">All entries</option>
            <option value="billable">Billable only</option>
            <option value="non">Non-billable</option>
          </Select>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-6">
        {stats.map((s) => (
          <div
            key={s.label}
            className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5"
          >
            <p className="label-mono mb-2">{s.label}</p>
            <p className="font-[var(--font-heading)] font-bold text-2xl text-[var(--foreground)]">
              {s.value}
            </p>
          </div>
        ))}
      </div>

      {/* Hours by project */}
      {byProject.length > 0 && (
        <section className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5 mb-6">
          <h3 className="font-[var(--font-heading)] font-semibold text-sm text-[var(--foreground)] mb-4">
            Hours by Project
          </h3>
          <div className="space-y-3">
            {byProject.map(([label, hours], i) => (
              <div key={label}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm text-[var(--text-mid)] truncate">{label}</span>
                  <span className="font-[var(--font-mono)] text-xs text-[var(--text-light)]">
                    {fmtHours(hours)}
                  </span>
                </div>
                <div className="h-2 bg-[var(--section-darker)] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{
                      width: `${Math.max(2, (hours / maxProjectHours) * 100)}%`,
                      background: `var(--chart-${Math.min(i + 1, 5)})`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Entries table */}
      {loading ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <EmptyState message="No time entries for this period. Start the timer or log time manually." />
      ) : (
        <DataTable
          columns={columns}
          rows={filtered}
          lookupMaps={lookupMaps}
          onRowClick={(row) => navigate(`/time_entries/${row.id}`)}
        />
      )}

      {elsewhere.length > 0 && (
        <Modal title="Some hours are on another month" onClose={() => setElsewhere([])}>
          <div className="text-sm text-[var(--text-mid)] space-y-3">
            {elsewhere.map(({ month: m, entries }) => {
              const hours = entries.reduce((sum, e) => sum + Number(e.duration ?? 0), 0);
              return (
                <p key={m.id}>
                  <span className="text-[var(--foreground)]">{fmtHoursExact(hours)}</span>{" "}
                  dated {monthLabel(...(month.split("-") as [string, string]))}{" "}
                  {hours === 1 ? "is" : "are"} on{" "}
                  <span className="text-[var(--foreground)]">{m.name}</span>.
                </p>
              );
            })}
            <p>Move them here, or leave them to be billed where they are?</p>
          </div>
          <div className="flex flex-wrap justify-end gap-3 mt-6">
            <Button
              variant="subtle"
              disabled={generating}
              onClick={() => void generateSummary(false)}
            >
              Leave them
            </Button>
            <Button disabled={generating} onClick={() => void generateSummary(true)}>
              Move them here
            </Button>
          </div>
        </Modal>
      )}

      {showForm && (
        <RecordForm
          object="time_entries"
          record={null}
          onClose={() => setShowForm(false)}
          onSaved={() => {
            setShowForm(false);
            setReload((r) => r + 1);
          }}
        />
      )}
    </div>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import { Boxes, Check, Lock } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { insertAudit } from "../../lib/audit";
import {
  CORE_OBJECTS,
  NAV_OBJECTS,
  OBJECTS,
  SWITCHABLE_OBJECTS,
} from "../../lib/objects";
import {
  saveWorkspaceSettings,
  useWorkspaceSettings,
} from "../../lib/workspaceSettings";
import { ErrorNote, Toggle } from "../../components/ui";
import HelpButton from "../../components/HelpButton";

// One line on what each object is for, so the decision can be made here
// without visiting the object. Core objects say why they are locked instead.
const BLURB: Record<string, string> = {
  leads: "Prospects before they become accounts.",
  contacts: "People at client companies.",
  opportunities: "Deals in the pipeline, with stages and forecasts.",
  quotes: "Priced proposals, usually sent from an opportunity.",
  recurring_invoices: "Retainers that raise an invoice on a schedule.",
  services: "The catalogue of what you sell, with rates.",
  accounts: "Every project, invoice and contact belongs to an account.",
  projects: "Time entries are logged against a project.",
  tasks: "Time entries are logged against a task.",
  time_entries: "The unit of billable work.",
  monthly_summaries: "Hours roll up here before they are invoiced.",
  invoices: "The billing record itself.",
};

function Row({
  name,
  count,
  off,
  control,
}: {
  name: string;
  count: number | null | undefined;
  off: boolean;
  control: ReactNode;
}) {
  const def = OBJECTS[name];
  const Icon = def.icon;
  return (
    <li className="flex items-center gap-4 py-3.5 border-t border-[var(--border-soft)] first:border-t-0">
      <span
        className={`w-9 h-9 shrink-0 rounded-[var(--radius-sm)] border flex items-center justify-center transition-colors ${
          off
            ? "bg-transparent border-[var(--border)] text-[var(--text-faint)]"
            : "bg-[var(--mint-a08)] border-[var(--mint-a20)] text-[var(--mint)]"
        }`}
      >
        <Icon size={16} strokeWidth={1.5} />
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={`text-sm font-medium ${off ? "text-[var(--text-dim)]" : "text-[var(--foreground)]"}`}
        >
          {def.plural}
        </p>
        <p className="text-xs text-[var(--text-dim)] truncate">{BLURB[name]}</p>
      </div>
      <span className="label-mono shrink-0 w-24 text-right hidden sm:block">
        {count == null ? "…" : `${count} record${count === 1 ? "" : "s"}`}
      </span>
      <div className="shrink-0 w-28 flex justify-end">{control}</div>
    </li>
  );
}

export default function ObjectsPage() {
  const { profile } = useAuth();
  const { hiddenObjects } = useWorkspaceSettings();
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  // Live row counts: "0 records" is the whole argument for switching an
  // object off, so it is shown beside the toggle rather than looked up.
  useEffect(() => {
    let mounted = true;
    Promise.all(
      NAV_OBJECTS.map(async (name) => {
        const { count } = await supabase
          .from(name)
          .select("id", { count: "exact", head: true });
        return [name, count] as const;
      }),
    ).then((pairs) => {
      if (mounted) setCounts(Object.fromEntries(pairs));
    });
    return () => {
      mounted = false;
    };
  }, []);

  async function setOn(name: string, on: boolean) {
    const without = hiddenObjects.filter((h) => h !== name);
    const next = on ? without : [...without, name];
    setBusy(name);
    setError("");
    const { error: err } = await saveWorkspaceSettings({ hiddenObjects: next });
    setBusy(null);
    if (err) {
      setError(err);
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    void insertAudit(profile, {
      action: "settings_update",
      entity_type: "workspace_settings",
      entity_id: "objects",
      summary: `${on ? "Switched on" : "Switched off"} ${OBJECTS[name].plural}`,
      before: { hiddenObjects },
      after: { hiddenObjects: next },
    });
  }

  const core = NAV_OBJECTS.filter((n) => CORE_OBJECTS.has(n));
  const shown = NAV_OBJECTS.length - hiddenObjects.length;

  return (
    <div>
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-[var(--radius)] bg-[var(--mint-a08)] border border-[var(--mint-a20)] flex items-center justify-center">
          <Boxes size={20} strokeWidth={1.5} className="text-[var(--mint)]" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="font-[var(--font-heading)] font-bold text-xl text-[var(--foreground)]">
              Objects
            </h1>
            <HelpButton topic="/settings/objects" />
          </div>
          <p className="label-mono">
            {shown} of {NAV_OBJECTS.length} shown
          </p>
        </div>
        {saved && (
          <span className="label-mono !text-[var(--mint)] flex items-center gap-1.5">
            <Check size={12} strokeWidth={2} />
            Saved
          </span>
        )}
      </div>

      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        <section className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5">
          <p className="label-mono mb-2">Optional</p>
          <ul>
            {SWITCHABLE_OBJECTS.map((name) => {
              const off = hiddenObjects.includes(name);
              return (
                <Row
                  key={name}
                  name={name}
                  count={counts[name]}
                  off={off}
                  control={
                    <div
                      className={busy === name ? "opacity-50 pointer-events-none" : ""}
                      title={off ? `Show ${OBJECTS[name].plural}` : `Hide ${OBJECTS[name].plural}`}
                    >
                      <Toggle
                        checked={!off}
                        onChange={(v) => setOn(name, v)}
                        label={off ? "Hidden" : "Shown"}
                      />
                    </div>
                  }
                />
              );
            })}
          </ul>
          <p className="text-xs text-[var(--text-dim)] mt-4">
            A hidden object leaves the sidebar, search, dashboards, forms and
            related lists. Its records stay, and automation rules on it keep
            running.
          </p>
        </section>

        <section className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5">
          <p className="label-mono mb-2">Always on</p>
          <ul>
            {core.map((name) => (
              <Row
                key={name}
                name={name}
                count={counts[name]}
                off={false}
                control={
                  <span className="flex items-center gap-1.5 text-xs text-[var(--text-faint)]">
                    <Lock size={12} strokeWidth={1.5} />
                    Core
                  </span>
                }
              />
            ))}
          </ul>
          <p className="text-xs text-[var(--text-dim)] mt-4">
            Time is logged against a project and a task, rolls up into a
            monthly summary for an account, and is billed on an invoice.
            Hiding any of these would break the rest.
          </p>
        </section>
      </div>
    </div>
  );
}

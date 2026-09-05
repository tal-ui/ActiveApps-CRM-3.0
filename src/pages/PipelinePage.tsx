import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Kanban, Plus } from "lucide-react";
import { supabase } from "../lib/supabase";
import { OBJECTS, type PicklistOption } from "../lib/objects";
import { useLookupMaps } from "../lib/lookups";
import { fmtCurrency, fmtDate } from "../lib/format";
import { Button, EmptyState, ErrorNote, Spinner } from "../components/ui";
import KanbanBoard from "../components/KanbanBoard";
import RecordForm from "../components/RecordForm";
import HelpButton from "../components/HelpButton";

interface Opportunity {
  id: string;
  name: string;
  account_id: string;
  stage: string;
  amount: number | string | null;
  currency: string | null;
  close_date: number | null;
  probability: number | null;
}

const STAGES: PicklistOption[] =
  OBJECTS.opportunities.fields.find((f) => f.name === "stage")?.options ?? [];
const CLOSED = ["closed_won", "closed_lost"];

// Default win probability per stage. Applied when a deal moves stage, unless
// the deal carries a manually set probability that differs from its old
// stage's default (i.e. someone deliberately overrode it).
export const STAGE_PROBABILITY: Record<string, number> = {
  discovery: 10,
  qualification: 25,
  proposal: 50,
  negotiation: 75,
  closed_won: 100,
  closed_lost: 0,
};

/** Probability to use for weighting — falls back to the stage default. */
function weightOf(o: Opportunity): number {
  const p = o.probability ?? STAGE_PROBABILITY[o.stage] ?? 0;
  return Number(o.amount ?? 0) * (p / 100);
}

function DealCardBody({
  opp,
  accountName,
}: {
  opp: Opportunity;
  accountName?: string;
}) {
  const overdue =
    !!opp.close_date && Number(opp.close_date) < Date.now() && !CLOSED.includes(opp.stage);
  return (
    <>
      <p className="text-sm font-medium text-[var(--foreground)] truncate">{opp.name}</p>
      <p className="text-xs text-[var(--text-faint)] truncate">{accountName ?? "—"}</p>
      <div className="flex items-center justify-between gap-2 mt-2">
        <span className="font-[var(--font-mono)] text-xs text-[var(--mint)]">
          {fmtCurrency(opp.amount, opp.currency || undefined)}
        </span>
        <span className={`text-xs ${overdue ? "text-[var(--danger)]" : "text-[var(--text-dim)]"}`}>
          {fmtDate(opp.close_date)}
        </span>
      </div>
    </>
  );
}

export default function PipelinePage() {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [opps, setOpps] = useState<Opportunity[] | null>(null);
  const [error, setError] = useState("");
  const maps = useLookupMaps(["accounts"]);

  useEffect(() => {
    supabase
      .from("opportunities")
      .select("*")
      .order("close_date", { ascending: true, nullsFirst: false })
      .limit(1000)
      .then(({ data, error: err }) => {
        if (err) setError(err.message);
        setOpps((data ?? []) as Opportunity[]);
      });
  }, []);

  const view = useMemo(() => {
    const list = opps ?? [];
    const open = list.filter((o) => !CLOSED.includes(o.stage));
    return {
      openCount: open.length,
      openTotal: open.reduce((s, o) => s + Number(o.amount ?? 0), 0),
      weightedTotal: open.reduce((s, o) => s + weightOf(o), 0),
    };
  }, [opps]);

  async function onMove(id: string, toStage: string): Promise<string | null> {
    const opp = (opps ?? []).find((o) => o.id === id);
    if (!opp || opp.stage === toStage) return null;
    const fromStage = opp.stage;
    // Respect a manual override: only re-apply the stage default when the
    // current value is empty or still equals the previous stage's default.
    const overridden =
      opp.probability != null &&
      opp.probability !== STAGE_PROBABILITY[fromStage];
    const nextProbability = overridden
      ? opp.probability
      : (STAGE_PROBABILITY[toStage] ?? opp.probability);
    setError("");
    const { error: err } = await supabase
      .from("opportunities")
      .update({
        stage: toStage,
        probability: nextProbability,
        updated_at: Date.now(),
        // stamp the close date entering a closed stage; clear it when a deal
        // is reopened so reporting never sees an open deal with a close date
        ...(CLOSED.includes(toStage)
          ? { actual_close_date: Date.now() }
          : CLOSED.includes(fromStage)
            ? { actual_close_date: null }
            : {}),
      })
      .eq("id", id);
    if (err) return err.message;
    setOpps((prev) =>
      prev
        ? prev.map((o) =>
            o.id === id
              ? { ...o, stage: toStage, probability: nextProbability ?? null }
              : o,
          )
        : prev,
    );
    return null;
  }

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-[var(--radius)] bg-[var(--mint-a08)] border border-[var(--mint-a20)] flex items-center justify-center">
          <Kanban size={20} strokeWidth={1.5} className="text-[var(--mint)]" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-[var(--font-heading)] font-bold text-xl text-[var(--foreground)]">
              Pipeline
            </h1>
            <HelpButton topic="/pipeline" />
          </div>
          <p className="label-mono">
            {view.openCount} open deal{view.openCount === 1 ? "" : "s"} ·{" "}
            {fmtCurrency(view.openTotal)} in play ·{" "}
            {fmtCurrency(view.weightedTotal)} weighted
          </p>
        </div>
      </div>
      <Button onClick={() => setCreating(true)}>
        <Plus size={16} strokeWidth={2} />
        New Opportunity
      </Button>
    </div>
  );

  if (!opps) return (
      <div>
        {header}
        <Spinner />
      </div>
    );

  return (
    <div>
      {header}

      {error && (
        <div className="mb-4">
          <ErrorNote message={error} />
        </div>
      )}

      {opps.length === 0 ? (
        <EmptyState
          message="No opportunities yet."
          action={
            <Button onClick={() => setCreating(true)}>
              <Plus size={16} strokeWidth={2} />
              New Opportunity
            </Button>
          }
        />
      ) : (
        <KanbanBoard<Opportunity>
          items={opps}
          columns={STAGES}
          getColumn={(o) => o.stage}
          onMove={onMove}
          columnTone={{ closed_won: "positive", closed_lost: "muted" }}
          columnMeta={(deals, stage) => {
            const won = stage.value === "closed_won";
            const lost = stage.value === "closed_lost";
            const total = deals.reduce((sum, o) => sum + Number(o.amount ?? 0), 0);
            const weighted = deals.reduce((sum, o) => sum + weightOf(o), 0);
            return (
              <div className="text-right">
                <p
                  className={`font-[var(--font-mono)] text-xs ${
                    won
                      ? "text-[var(--mint)]"
                      : lost
                        ? "text-[var(--text-faint)]"
                        : "text-[var(--text-mid)]"
                  }`}
                >
                  {fmtCurrency(total)}
                </p>
                {!won && !lost && deals.length > 0 && (
                  <p
                    className="font-[var(--font-mono)] text-[0.62rem] text-[var(--text-faint)]"
                    title="Weighted by win probability"
                  >
                    {fmtCurrency(weighted)} wtd
                  </p>
                )}
              </div>
            );
          }}
          renderCard={(o) => (
            <DealCardBody opp={o} accountName={maps.accounts?.[o.account_id]} />
          )}
          renderOverlay={(o) => (
            <div className="w-60 bg-[var(--navy-surface)] border border-[var(--mint-a45)] rounded-[var(--radius-md)] p-3 shadow-[0_0_20px_var(--mint-a20)]">
              <p className="text-sm font-medium text-[var(--foreground)] truncate">{o.name}</p>
              <p className="font-[var(--font-mono)] text-xs text-[var(--mint)] mt-1">
                {fmtCurrency(o.amount, o.currency || undefined)}
              </p>
            </div>
          )}
          onOpen={(o) => navigate(`/opportunities/${o.id}`)}
          onError={setError}
          emptyLabel="Drop deals here"
        />
      )}
      {creating && (
        <RecordForm
          object="opportunities"
          record={null}
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            navigate(`/opportunities/${id}`);
          }}
        />
      )}
    </div>
  );
}

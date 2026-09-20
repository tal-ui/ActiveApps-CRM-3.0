// The client's deal room, on the account and opportunity record pages.
//
// Pasted from tal-ui/activeapps-rooms/crm-widget/RoomWidget.tsx (spec §4.11)
// and adapted to this app's tokens and helpers; the data shape and the states
// are upstream's. It reads the room_crm_widget RPC that project's migrations
// installed on the shared Supabase project — staff only, by is_internal() —
// and links into the Rooms app.
import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { supabase } from "../lib/supabase";
import { timeAgo } from "../lib/format";

/**
 * Where the Rooms app lives. The Rooms project records its live URL in
 * room_settings (key app_url — the Vercel alias until rooms.activeapps.io has
 * DNS), so that is read once per session and the custom domain is the
 * fallback: the links follow the switch without a CRM deploy.
 */
const ROOMS_FALLBACK_URL = "https://rooms.activeapps.io";
let roomsUrlPromise: Promise<string> | null = null;
async function fetchRoomsUrl(): Promise<string> {
  try {
    const { data } = await supabase
      .from("room_settings")
      .select("value")
      .eq("key", "app_url")
      .maybeSingle();
    const v = String((data as { value?: unknown } | null)?.value ?? "").trim();
    return /^https?:\/\//.test(v) ? v.replace(/\/+$/, "") : ROOMS_FALLBACK_URL;
  } catch {
    return ROOMS_FALLBACK_URL;
  }
}
function roomsUrl(): Promise<string> {
  const pending = roomsUrlPromise ?? fetchRoomsUrl();
  roomsUrlPromise = pending;
  return pending;
}

interface Widget {
  room: { id: string; slug: string; name: string; phase: string; language: string; updated_at: string } | null;
  engagement: { id: string; name: string; status: string; agreed_at: string | null; offer_valid_until: string | null } | null;
  sow: { id: string; title: string; current_version: number; status: string } | null;
  readiness: { total: number; agreed: number; pending: number; ready: boolean } | null;
  open_questions: number;
  members: number;
  last_client_seen_at: string | null;
  last_event: { type: string; created_at: string; payload: Record<string, unknown> } | null;
}

/** Room timestamps are ISO (timestamptz); the CRM's helper wants ms. */
const when = (iso: string | null | undefined): string =>
  iso ? timeAgo(new Date(iso).getTime()) : "—";

const CARD =
  "bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-4";
const BUTTON =
  "inline-flex items-center gap-2 font-medium text-sm px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--mint)] text-[var(--primary-foreground)] hover:scale-[1.02] transition-transform shrink-0";

export default function RoomWidget({
  accountId,
  opportunityId,
}: {
  accountId?: string | null;
  opportunityId?: string | null;
}) {
  // undefined: not answered yet (renders nothing); null: no room or not allowed.
  const [w, setW] = useState<Widget | null | undefined>(undefined);
  const [base, setBase] = useState(ROOMS_FALLBACK_URL);

  useEffect(() => {
    let alive = true;
    void roomsUrl().then((url) => {
      if (alive) setBase(url);
    });
    supabase
      .rpc("room_crm_widget", {
        p_account_id: accountId ?? null,
        p_opportunity_id: opportunityId ?? null,
      })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) {
          console.error("room_crm_widget", error.message);
          setW(null);
          return;
        }
        setW(data as Widget);
      });
    return () => {
      alive = false;
    };
  }, [accountId, opportunityId]);

  if (w === undefined) return null;

  if (!w || !w.room) {
    const createHref = `${base}/admin/rooms?account=${encodeURIComponent(accountId ?? "")}`;
    return (
      <div className={CARD}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="label-mono mb-1">Room</p>
            <p className="text-sm text-[var(--text-mid)]">No deal room yet for this account.</p>
          </div>
          <a href={createHref} target="_blank" rel="noreferrer" className={BUTTON}>
            Create room
          </a>
        </div>
      </div>
    );
  }

  const roomHref = `${base}/r/${w.room.slug}`;
  const stats: [string, string][] = [
    ["Phase", w.room.phase],
    ["Engagement", w.engagement ? `${w.engagement.name} · ${w.engagement.status}` : "—"],
    ["SOW", w.sow ? (w.sow.current_version > 0 ? `v${w.sow.current_version}` : "draft") : "—"],
    ["Approvals", w.readiness ? `${w.readiness.agreed}/${w.readiness.total}` : "—"],
    ["Open questions", String(w.open_questions)],
    ["Client members", String(w.members)],
    ["Last client visit", when(w.last_client_seen_at)],
    [
      "Last activity",
      w.last_event
        ? `${w.last_event.type.replace(/_/g, " ")} · ${when(w.last_event.created_at)}`
        : "—",
    ],
  ];

  return (
    <div className={CARD}>
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="min-w-0">
          <p className="label-mono mb-1">Room</p>
          <p className="text-sm font-medium text-[var(--foreground)] truncate">{w.room.name}</p>
        </div>
        <a href={roomHref} target="_blank" rel="noreferrer" className={BUTTON}>
          Open room
          <ExternalLink size={14} strokeWidth={1.5} />
        </a>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-2">
        {stats.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <p className="label-mono">{k}</p>
            <p className="text-sm text-[var(--text-light)] truncate">{v}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

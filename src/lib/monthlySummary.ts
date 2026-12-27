// Find-or-create a Monthly Summary for an account + month and link time
// entries to it. Factored out of TimeTrackingPage so the maintenance console
// can reuse the exact same, proven semantics. The DB roll-up triggers
// recompute total_hrs / sub_total / total_amount when entries are linked.
//
// Two rules hold everywhere, and the database refuses to break the first:
// nothing moves into or out of a closed month, and an entry on a deleted month
// counts as being on no month.
import { supabase } from "./supabase";
import type { BillableEntry } from "./monthFigures";

/** Closed: billed, so its hours and totals describe what the client was charged. */
export function isClosedMonth(status: unknown): boolean {
  return status === "invoiced" || status === "paid";
}

export function monthLabel(year: string, month: string): string {
  return new Date(Number(year), Number(month) - 1, 1).toLocaleDateString(
    undefined,
    { month: "long", year: "numeric" },
  );
}

/** First and last+1 instant of the month, in local time like every date here. */
export function monthRange(
  year: string,
  month: string,
): { start: number; end: number } | null {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || !Number.isInteger(m) || y < 2000 || m < 1 || m > 12)
    return null;
  return {
    start: new Date(y, m - 1, 1).getTime(),
    end: new Date(y, m, 1).getTime(),
  };
}

export async function ensureMonthlySummary({
  accountId,
  accountName,
  year,
  month,
  ownerId,
  status = "submitted",
}: {
  accountId: string;
  accountName: string;
  year: string; // "2026"
  month: string; // "01".."12"
  ownerId: string;
  status?: string;
}): Promise<{ id?: string; status?: string; created?: boolean; error?: string }> {
  const { data: existing, error: findError } = await supabase
    .from("monthly_summaries")
    .select("id, status")
    .eq("account_id", accountId)
    .eq("month", month)
    .eq("year", year)
    .eq("is_deleted", false)
    .limit(1);
  // A failed lookup is not "no month yet": creating one here would give the
  // client the same month twice.
  if (findError) return { error: findError.message };
  if (existing && existing.length > 0) {
    const row = existing[0] as { id: string; status: string | null };
    return { id: row.id, status: row.status ?? "draft", created: false };
  }

  // The agreed discount carries on from the last month that was billed. An
  // open month is no guide: it may be waiting for its own discount.
  const { data: closed, error: discountError } = await supabase
    .from("monthly_summaries")
    .select("discount")
    .eq("account_id", accountId)
    .eq("is_deleted", false)
    .in("status", ["invoiced", "paid"])
    .order("year", { ascending: false })
    .order("month", { ascending: false })
    .limit(1);
  if (discountError) return { error: discountError.message };
  const discount = Number(
    (closed?.[0] as { discount?: number | null } | undefined)?.discount ?? 0,
  );

  const now = Date.now();
  const { data, error } = await supabase
    .from("monthly_summaries")
    .insert({
      account_id: accountId,
      name: `${accountName} — ${monthLabel(year, month)}`,
      month,
      year,
      status,
      discount,
      currency: "ILS",
      owner_id: ownerId,
      created_by_id: ownerId,
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .single();
  if (error || !data) {
    return { error: error?.message ?? "Could not create the monthly summary." };
  }
  return { id: (data as { id: string }).id, status, created: true };
}

/** Bulk-link time entries to a summary. Returns an error message or null. */
export async function linkEntriesToSummary(
  summaryId: string,
  entryIds: string[],
): Promise<string | null> {
  if (entryIds.length === 0) return null;
  const { error } = await supabase
    .from("time_entries")
    .update({ monthly_summary_id: summaryId, updated_at: Date.now() })
    .in("id", entryIds);
  return error ? error.message : null;
}

/** Ids of deleted months, whose entries count as being on no month. */
export async function deletedMonthIds(
  accountId?: string,
): Promise<{ ids: string[]; error: string | null }> {
  let q = supabase.from("monthly_summaries").select("id").eq("is_deleted", true);
  if (accountId) q = q.eq("account_id", accountId);
  const { data, error } = await q.limit(1000);
  return {
    ids: ((data ?? []) as { id: string }[]).map((r) => r.id),
    error: error?.message ?? null,
  };
}

export interface LooseEntry extends BillableEntry {
  id: string;
}

/**
 * The client's finished hours dated in this month that sit on no month. These
 * are the hours that quietly never get billed.
 */
export async function fetchLooseEntries(
  accountId: string,
  year: string,
  month: string,
): Promise<{ entries: LooseEntry[]; error: string | null }> {
  const range = monthRange(year, month);
  if (!accountId || !range) return { entries: [], error: null };

  const [projects, deleted] = await Promise.all([
    supabase.from("projects").select("id").eq("account_id", accountId).limit(1000),
    deletedMonthIds(accountId),
  ]);
  if (projects.error) return { entries: [], error: projects.error.message };
  if (deleted.error) return { entries: [], error: deleted.error };
  const projectIds = ((projects.data ?? []) as { id: string }[]).map((p) => p.id);
  if (projectIds.length === 0) return { entries: [], error: null };

  const { data, error } = await supabase
    .from("time_entries")
    .select("id, duration, hourly_rate, is_billable, is_running, monthly_summary_id")
    .in("project_id", projectIds)
    .eq("is_deleted", false)
    .eq("is_running", false)
    .gte("date", range.start)
    .lt("date", range.end)
    .limit(2000);
  if (error) return { entries: [], error: error.message };
  const gone = new Set(deleted.ids);
  return {
    entries: (
      (data ?? []) as (LooseEntry & { monthly_summary_id: string | null })[]
    ).filter((e) => !e.monthly_summary_id || gone.has(e.monthly_summary_id)),
    error: null,
  };
}

/**
 * The open month that late hours go to, created when there is none. Decided in
 * the database, so this page and the invoice link always pick the same one.
 */
export async function nextOpenMonth(
  summaryId: string,
): Promise<{ id?: string; name?: string; error?: string }> {
  const { data, error } = await supabase.rpc("next_open_month", {
    p_summary_id: summaryId,
  });
  if (error || !data) {
    return { error: error?.message ?? "Could not find the next month." };
  }
  const id = String(data);
  const { data: row } = await supabase
    .from("monthly_summaries")
    .select("name")
    .eq("id", id)
    .maybeSingle();
  return { id, name: (row as { name: string } | null)?.name };
}

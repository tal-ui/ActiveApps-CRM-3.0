// Recently viewed records — the ten this person opened last, shown by the
// command palette before anything is typed. Per browser, under the app's
// localStorage prefix like the theme; nothing here reaches the database.
// Written by RecordPage on view, forgotten on delete.
const KEY = "aa-crm-recent";
const MAX = 10;

export interface RecentRecord {
  object: string;
  id: string;
  label: string;
  at: number;
}

function valid(v: unknown): v is RecentRecord {
  const r = v as Partial<RecentRecord> | null;
  return (
    !!r &&
    typeof r.object === "string" &&
    typeof r.id === "string" &&
    typeof r.label === "string"
  );
}

export function readRecent(): RecentRecord[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter(valid) : [];
  } catch {
    return [];
  }
}

function write(list: RecentRecord[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* storage unavailable — the list is a convenience */
  }
}

export function recordRecent(object: string, id: string, label: string): void {
  const rest = readRecent().filter((r) => !(r.object === object && r.id === id));
  write([{ object, id, label, at: Date.now() }, ...rest]);
}

export function forgetRecent(object: string, id: string): void {
  write(readRecent().filter((r) => !(r.object === object && r.id === id)));
}

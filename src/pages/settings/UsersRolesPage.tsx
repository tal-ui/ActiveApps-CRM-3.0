import { useEffect, useState } from "react";
import { Check, Users } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { insertAudit } from "../../lib/audit";
import { fmtDate } from "../../lib/format";
import { ErrorNote, Select, Spinner, Toggle } from "../../components/ui";
import HelpButton from "../../components/HelpButton";

interface ProfileRow {
  id: string;
  auth_user_id: string | null;
  email: string;
  full_name: string;
  title: string | null;
  role: string;
  is_active: boolean;
  created_at: number;
}

export default function UsersRolesPage() {
  const { profile } = useAuth();
  const [rows, setRows] = useState<ProfileRow[] | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    supabase
      .from("profiles")
      .select("id, auth_user_id, email, full_name, title, role, is_active, created_at")
      .order("created_at")
      .then(({ data, error: err }) => {
        if (err) setError(err.message);
        setRows((data ?? []) as ProfileRow[]);
      });
  }, []);

  async function updateRow(row: ProfileRow, patch: Partial<Pick<ProfileRow, "role" | "is_active">>) {
    setError("");
    const { error: err } = await supabase
      .from("profiles")
      .update({ ...patch, updated_at: Date.now() })
      .eq("id", row.id);
    if (err) {
      setError(err.message);
      return;
    }
    setRows((prev) =>
      prev ? prev.map((r) => (r.id === row.id ? { ...r, ...patch } : r)) : prev,
    );
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    void insertAudit(profile, {
      action: patch.role !== undefined ? "role_change" : "active_toggle",
      entity_type: "profile",
      entity_id: row.id,
      summary:
        patch.role !== undefined
          ? `Changed role of ${row.email} from ${row.role} to ${patch.role}`
          : `${patch.is_active ? "Activated" : "Deactivated"} ${row.email}`,
      before: { role: row.role, is_active: row.is_active },
      after: { role: patch.role ?? row.role, is_active: patch.is_active ?? row.is_active },
    });
  }

  return (
    <div>
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-[var(--radius)] bg-[var(--mint-a08)] border border-[var(--mint-a20)] flex items-center justify-center">
          <Users size={20} strokeWidth={1.5} className="text-[var(--mint)]" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="font-[var(--font-heading)] font-bold text-xl text-[var(--foreground)]">
              Users & Roles
            </h1>
            <HelpButton topic="/settings/users" />
          </div>
          <p className="label-mono">
            {rows ? `${rows.length} profile${rows.length === 1 ? "" : "s"}` : "loading"}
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

      {!rows ? (
        <Spinner />
      ) : (
        <div className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                {["Name", "Email", "Title", "Role", "Active", "Created"].map((h) => (
                  <th key={h} className="label-mono font-normal pb-3 pr-4">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isSelf = r.id === profile?.id;
                return (
                  <tr
                    key={r.id}
                    className="border-t border-[var(--border-soft)]"
                  >
                    <td className="py-3 pr-4 text-[var(--foreground)]">
                      {r.full_name || "—"}
                      {isSelf && (
                        <span className="label-mono ml-2 !text-[var(--mint)]">you</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-[var(--text-mid)]">{r.email}</td>
                    <td className="py-3 pr-4 text-[var(--text-dim)]">{r.title || "—"}</td>
                    <td className="py-3 pr-4">
                      <Select
                        value={r.role}
                        disabled={isSelf}
                        title={isSelf ? "You can't change your own role" : undefined}
                        onChange={(e) => updateRow(r, { role: e.target.value })}
                        className="!w-32 !py-1.5"
                      >
                        <option value="admin">Admin</option>
                        <option value="member">Member</option>
                      </Select>
                    </td>
                    <td className="py-3 pr-4">
                      <div
                        title={isSelf ? "You can't deactivate yourself" : undefined}
                        className={isSelf ? "opacity-50 pointer-events-none" : ""}
                      >
                        <Toggle
                          checked={r.is_active}
                          onChange={(v) => updateRow(r, { is_active: v })}
                        />
                      </div>
                    </td>
                    <td className="py-3 text-[var(--text-dim)]">{fmtDate(r.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

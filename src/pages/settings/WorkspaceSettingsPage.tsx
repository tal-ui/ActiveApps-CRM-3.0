import { useEffect, useState } from "react";
import { Check, Settings2 } from "lucide-react";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { insertAudit } from "../../lib/audit";
import {
  getWorkspaceSettings,
  saveWorkspaceSettings,
} from "../../lib/workspaceSettings";
import {
  ACCENT_INFO,
  DEFAULT_ACCENT,
  isAccent,
  previewAccent,
  setAccent,
  type Accent,
} from "../../lib/accent";
import { useTheme } from "../../lib/theme";
import {
  Button,
  ConfirmModal,
  ErrorNote,
  FieldLabel,
  Input,
  Select,
  Spinner,
} from "../../components/ui";
import HelpButton from "../../components/HelpButton";

type SettingsJson = Record<string, unknown>;

export default function WorkspaceSettingsPage() {
  const { profile } = useAuth();
  const [fetched, setFetched] = useState<SettingsJson | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  // Edited fields (v1 keys)
  const [workspaceName, setWorkspaceName] = useState("");
  const [pdfFooterText, setPdfFooterText] = useState("");
  const [pdfAccentColor, setPdfAccentColor] = useState("#3CC998");
  const [defaultHourlyRate, setDefaultHourlyRate] = useState("300");
  const [defaultCurrency, setDefaultCurrency] = useState("ILS");
  const [uiAccent, setUiAccent] = useState<Accent>(DEFAULT_ACCENT);
  const theme = useTheme();

  // AI Assistant (Claude) — integrations row key = "anthropic".
  // Invariant: only id/connected are ever read here — the stored API key is
  // never selected by the browser and never rendered (masked display only).
  const [aiRowId, setAiRowId] = useState<string | null>(null);
  const [aiConnected, setAiConnected] = useState(false);
  const [aiKeyInput, setAiKeyInput] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiNote, setAiNote] = useState("");
  const [aiSavedFlash, setAiSavedFlash] = useState(false);
  const [showDisconnect, setShowDisconnect] = useState(false);

  useEffect(() => {
    supabase
      .from("workspace_settings")
      .select("id, settings")
      .limit(1)
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (err) setError(err.message);
        const row = data as { id: string; settings: SettingsJson } | null;
        if (row) {
          setFetched(row.settings ?? {});
          const s = row.settings ?? {};
          setWorkspaceName(String(s.workspaceName ?? ""));
          setPdfFooterText(String(s.pdfFooterText ?? ""));
          setPdfAccentColor(String(s.pdfAccentColor ?? "#3CC998"));
          if (s.defaultHourlyRate != null) setDefaultHourlyRate(String(s.defaultHourlyRate));
          if (s.defaultCurrency != null) setDefaultCurrency(String(s.defaultCurrency));
          setUiAccent(isAccent(s.uiAccent) ? s.uiAccent : DEFAULT_ACCENT);
        } else {
          setFetched({});
        }
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    supabase
      .from("integrations")
      .select("id, connected")
      .eq("key", "anthropic")
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setAiRowId(String(data.id));
          setAiConnected(Boolean(data.connected));
        }
      });
  }, []);

  // The picker previews a choice on the whole app as it is made; leaving the
  // page without saving puts the stored accent back.
  useEffect(() => {
    return () => previewAccent(getWorkspaceSettings().uiAccent);
  }, []);

  function chooseAccent(key: Accent) {
    setUiAccent(key);
    previewAccent(key);
  }
  const chosen = ACCENT_INFO.find((a) => a.key === uiAccent) ?? ACCENT_INFO[0];

  async function save() {
    setError("");
    setBusy(true);
    // Only the keys this page owns. Tax Invoicing edits the same row, so the
    // helper re-reads it and merges rather than writing a mount-time snapshot
    // back over whatever that page saved.
    const before = fetched;
    const patch = {
      workspaceName,
      pdfFooterText,
      pdfAccentColor,
      defaultHourlyRate: parseFloat(defaultHourlyRate) || 300,
      defaultCurrency,
      uiAccent,
    };
    const { error: err, settings } = await saveWorkspaceSettings(patch);
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    setAccent(uiAccent);
    void insertAudit(profile, {
      action: "settings_update",
      entity_type: "workspace_settings",
      entity_id: "default",
      summary: "Updated workspace settings",
      before,
      after: settings,
    });
    setFetched(settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  async function saveAiKey() {
    // Never write when the input is empty — an existing key must not be
    // clobbered with a blank value (button is also disabled in that state).
    const value = aiKeyInput.trim();
    if (!value) return;
    setAiError("");
    setAiNote("");
    setAiBusy(true);
    let err: string | null = null;
    let idForAudit = aiRowId;
    if (aiRowId) {
      const { error: e } = await supabase
        .from("integrations")
        .update({
          connected: true,
          config: { api_key: value },
          updated_at: Date.now(),
        })
        .eq("id", aiRowId);
      err = e?.message ?? null;
    } else {
      const { data, error: e } = await supabase
        .from("integrations")
        .insert({
          key: "anthropic",
          name: "Anthropic",
          category: "ai",
          connected: true,
          config: { api_key: value },
          created_at: Date.now(),
          updated_at: Date.now(),
        })
        .select("id")
        .single();
      err = e?.message ?? null;
      if (!e && data) {
        idForAudit = String((data as { id: string }).id);
        setAiRowId(idForAudit);
      }
    }
    setAiBusy(false);
    if (err) {
      setAiError(
        err.includes("policy")
          ? "Only admins can change integration settings."
          : err,
      );
      return;
    }
    setAiConnected(true);
    setAiKeyInput("");
    setAiSavedFlash(true);
    setTimeout(() => setAiSavedFlash(false), 2000);
    // Audit never includes the key — summary only, no before/after payloads.
    void insertAudit(profile, {
      action: "settings_update",
      entity_type: "integration",
      entity_id: idForAudit,
      summary: "Anthropic API key updated",
    });
  }

  async function testAi() {
    setAiBusy(true);
    setAiError("");
    setAiNote("");
    const { error: e } = await supabase.functions.invoke("ai-assist", {
      body: { test: true },
    });
    setAiBusy(false);
    if (!e) {
      setAiNote("Claude responded — AI assistant is working.");
      return;
    }
    if (e instanceof FunctionsHttpError) {
      let body: { error?: string; detail?: string } | null = null;
      try {
        body = (await e.context.json()) as { error?: string; detail?: string };
      } catch {
        /* error body wasn't JSON */
      }
      if (body?.error === "not_configured") {
        setAiNote("Not configured yet — save an API key first.");
        return;
      }
      if (body?.error === "invalid_key") {
        setAiNote(
          "The Anthropic API key was rejected — check it and save again.",
        );
        return;
      }
      setAiError(`Test failed: ${body?.detail ?? e.message}`);
      return;
    }
    setAiError(`Test failed: ${String((e as Error).message ?? e)}`);
  }

  async function disconnectAi() {
    if (!aiRowId) {
      setShowDisconnect(false);
      return;
    }
    setAiError("");
    setAiNote("");
    setAiBusy(true);
    const { error: e } = await supabase
      .from("integrations")
      .update({ connected: false, config: {}, updated_at: Date.now() })
      .eq("id", aiRowId);
    setAiBusy(false);
    setShowDisconnect(false);
    if (e) {
      setAiError(
        e.message.includes("policy")
          ? "Only admins can change integration settings."
          : e.message,
      );
      return;
    }
    setAiConnected(false);
    void insertAudit(profile, {
      action: "settings_update",
      entity_type: "integration",
      entity_id: aiRowId,
      summary: "Anthropic disconnected",
    });
  }

  if (loading) return <Spinner />;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-[var(--radius)] bg-[var(--mint-a08)] border border-[var(--mint-a20)] flex items-center justify-center">
            <Settings2 size={20} strokeWidth={1.5} className="text-[var(--mint)]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-[var(--font-heading)] font-bold text-xl text-[var(--foreground)]">
                Workspace
              </h1>
              <HelpButton topic="/settings/workspace" />
            </div>
            <p className="label-mono">branding & defaults</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {saved && (
            <span className="inline-flex items-center gap-1.5 text-sm text-[var(--mint)]">
              <Check size={15} strokeWidth={2} />
              Saved
            </span>
          )}
          <Button onClick={save} disabled={busy}>
            {busy ? "Saving…" : "Save Changes"}
          </Button>
        </div>
      </div>

      {error && (
        <div className="mb-6">
          <ErrorNote message={error} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5 space-y-4">
          <h3 className="font-[var(--font-heading)] font-semibold text-sm text-[var(--foreground)]">
            PDF Branding
          </h3>
          <div>
            <FieldLabel>Workspace Name</FieldLabel>
            <Input
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder="ActiveApps"
            />
          </div>
          <div>
            <FieldLabel>PDF Footer Text</FieldLabel>
            <Input
              value={pdfFooterText}
              onChange={(e) => setPdfFooterText(e.target.value)}
              placeholder="ActiveApps — Professional Services"
            />
          </div>
          <div>
            <FieldLabel>PDF Accent Color</FieldLabel>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={pdfAccentColor}
                onChange={(e) => setPdfAccentColor(e.target.value)}
                className="h-10 w-14 rounded-[var(--radius-md)] border border-[var(--input)] bg-[var(--section-darker)] cursor-pointer"
                aria-label="PDF accent color"
              />
              <span className="font-[var(--font-mono)] text-sm text-[var(--text-mid)]">
                {pdfAccentColor}
              </span>
            </div>
          </div>
        </section>

        <section className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5 space-y-4">
          <h3 className="font-[var(--font-heading)] font-semibold text-sm text-[var(--foreground)]">
            Defaults
          </h3>
          <div>
            <FieldLabel>Default Hourly Rate</FieldLabel>
            <Input
              type="number"
              step="any"
              min="0"
              value={defaultHourlyRate}
              onChange={(e) => setDefaultHourlyRate(e.target.value)}
            />
            <p className="text-xs text-[var(--text-faint)] mt-1.5">
              New projects currently default to ₪300/h at the database level;
              this stored value is for upcoming consumers.
            </p>
          </div>
          <div>
            <FieldLabel>Default Currency</FieldLabel>
            <Select
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value)}
            >
              <option value="ILS">ILS — Israeli New Shekel</option>
              <option value="USD">USD — US Dollar</option>
              <option value="EUR">EUR — Euro</option>
              <option value="GBP">GBP — British Pound</option>
            </Select>
          </div>
        </section>
      </div>

      <section className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5 space-y-4 mt-6">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-[var(--font-heading)] font-semibold text-sm text-[var(--foreground)]">
            Appearance
          </h3>
          {uiAccent !== DEFAULT_ACCENT && (
            <button
              type="button"
              onClick={() => chooseAccent(DEFAULT_ACCENT)}
              className="text-xs text-[var(--text-dim)] hover:text-[var(--mint)] cursor-pointer"
            >
              Reset to brand
            </button>
          )}
        </div>
        <div>
          <FieldLabel>Accent</FieldLabel>
          <div
            role="radiogroup"
            aria-label="Accent preset"
            className="flex flex-wrap gap-2"
            onMouseLeave={() => previewAccent(uiAccent)}
          >
            {ACCENT_INFO.map((a) => {
              const active = a.key === uiAccent;
              return (
                <button
                  key={a.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={a.label}
                  onClick={() => chooseAccent(a.key)}
                  onMouseEnter={() => previewAccent(a.key)}
                  onFocus={() => previewAccent(a.key)}
                  onBlur={() => previewAccent(uiAccent)}
                  className={`flex flex-col items-center gap-1.5 w-[4.5rem] py-2.5 rounded-[var(--radius-md)] border cursor-pointer transition-colors ${
                    active
                      ? "border-[var(--mint-a45)] bg-[var(--mint-a08)]"
                      : "border-transparent hover:border-[var(--border)]"
                  }`}
                >
                  <span
                    className="w-8 h-8 rounded-full border border-[var(--border)]"
                    style={{ background: a.swatch[theme] }}
                  />
                  <span
                    className={`text-xs ${active ? "text-[var(--foreground)]" : "text-[var(--text-dim)]"}`}
                  >
                    {a.label}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-[var(--text-faint)] mt-2">
            Applies to everyone in the workspace after Save. Dark or light
            stays each person's own choice.
          </p>
          {chosen.print.toLowerCase() !== pdfAccentColor.toLowerCase() && (
            <button
              type="button"
              onClick={() => setPdfAccentColor(chosen.print)}
              className="mt-2 text-xs text-[var(--mint)] hover:underline cursor-pointer"
            >
              Use {chosen.label} for PDFs too ({chosen.print})
            </button>
          )}
        </div>
      </section>

      <section className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5 space-y-4 mt-6">
        <div className="flex items-center justify-between">
          <h3 className="font-[var(--font-heading)] font-semibold text-sm text-[var(--foreground)]">
            AI Assistant (Claude)
          </h3>
          <p className="label-mono flex items-center gap-2">
            {aiConnected ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--mint)] animate-pulse" />
                Connected
              </>
            ) : (
              <span className="text-[var(--text-faint)]">Not configured</span>
            )}
          </p>
        </div>
        {aiConnected && (
          <p className="text-sm text-[var(--text-mid)]">
            API key: <span className="font-[var(--font-mono)]">••••••••</span>
          </p>
        )}
        {aiError && <ErrorNote message={aiError} />}
        {aiNote && (
          <div className="bg-[var(--mint-a08)] border border-[var(--mint-a25)] rounded-[var(--radius-md)] px-4 py-3 text-sm text-[var(--mint)]">
            {aiNote}
          </div>
        )}
        <div>
          <FieldLabel>Anthropic API Key</FieldLabel>
          <Input
            type="password"
            autoComplete="off"
            placeholder="sk-ant-…"
            value={aiKeyInput}
            onChange={(e) => setAiKeyInput(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={saveAiKey} disabled={aiBusy || !aiKeyInput.trim()}>
            {aiSavedFlash ? (
              <>
                <Check size={15} strokeWidth={2} />
                Saved
              </>
            ) : aiBusy ? (
              "Working…"
            ) : (
              "Save Key"
            )}
          </Button>
          <Button
            variant="subtle"
            onClick={testAi}
            disabled={aiBusy || !aiConnected}
          >
            Test
          </Button>
          {aiConnected && (
            <Button
              variant="subtle"
              onClick={() => setShowDisconnect(true)}
              disabled={aiBusy}
            >
              Disconnect
            </Button>
          )}
        </div>
      </section>
      {showDisconnect && (
        <ConfirmModal
          title="Disconnect AI Assistant"
          confirmLabel="Disconnect"
          destructive
          busy={aiBusy}
          onConfirm={disconnectAi}
          onClose={() => setShowDisconnect(false)}
        >
          <p>
            This removes the stored Anthropic API key. AI insights will stop
            working until a new key is added.
          </p>
        </ConfirmModal>
      )}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, FileCheck2, FolderKanban, Pencil, Sparkles, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import {
  OBJECTS,
  SOFT_DELETE_OBJECTS,
  recordTitle,
  type RelatedListDef,
} from "../lib/objects";
import { invalidateLookup, useLookupMaps } from "../lib/lookups";
import { useObjectFilter } from "../lib/visibility";
import { forgetRecent, recordRecent } from "../lib/recent";
import { timeAgo } from "../lib/format";
import { isClosedMonth } from "../lib/monthlySummary";
import {
  fetchValueRows,
  useCustomFields,
  type CustomFieldValueRow,
} from "../lib/customFields";
import {
  customFieldId,
  fetchDefaultLayout,
  isCustomFieldName,
  packBlocks,
  type BlockWidth,
  type LayoutJson,
} from "../lib/layouts";
import { Button, EmptyState, ErrorNote, Modal, Spinner } from "../components/ui";
import FieldValue from "../components/FieldValue";
import { CustomFieldDisplay } from "../components/customFields";
import RecordForm from "../components/RecordForm";
import RelatedList from "../components/RelatedList";
import ActivityTimeline from "../components/ActivityTimeline";
import LeadConvertModal from "../components/LeadConvertModal";
import OpportunityConvertModal from "../components/OpportunityConvertModal";
import AccountInsights from "../components/AccountInsights";
import RoomWidget from "../components/RoomWidget";
import ProjectBudget from "../components/ProjectBudget";
import InvoiceActions from "../components/InvoiceActions";
import InvoicePayments from "../components/InvoicePayments";
import QuoteActions from "../components/QuoteActions";
import RetainerActions from "../components/RetainerActions";
import MonthlySummaryActions from "../components/MonthlySummaryActions";
import MonthCard from "../components/MonthCard";
import QuoteCreateModal from "../components/QuoteCreateModal";
import AttachmentsPanel from "../components/AttachmentsPanel";
import AiInsightPanel from "../components/AiInsightPanel";
import HelpButton from "../components/HelpButton";

// Objects that support file attachments / AI insight
const ATTACHABLE = [
  "accounts",
  "opportunities",
  "projects",
  "invoices",
  "quotes",
  "tasks",
  "monthly_summaries",
];
const AI_OBJECTS = ["accounts", "opportunities", "projects"] as const;

interface RenderItem {
  key: string;
  label: string;
  span: number;
  node: ReactNode;
}
interface RenderSection {
  title: string;
  width: BlockWidth;
  items: RenderItem[];
}
/** One card on the page, once sections and related lists are a single flow. */
interface Block {
  key: string;
  width: BlockWidth;
  node: ReactNode;
}

export default function RecordPage() {
  const { object = "", id = "" } = useParams();
  const def = OBJECTS[object];
  const navigate = useNavigate();

  const [record, setRecord] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [showEdit, setShowEdit] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [showConvert, setShowConvert] = useState(false);
  const [showProjectConvert, setShowProjectConvert] = useState(false);
  const [showQuoteCreate, setShowQuoteCreate] = useState(false);
  const [linkedProjectId, setLinkedProjectId] = useState<string | null>(null);
  const [projectChecked, setProjectChecked] = useState(false);
  const [reload, setReload] = useState(0);
  // Bumped by the header's Record Payment button to open the payments modal.
  const [paymentSignal, setPaymentSignal] = useState(0);

  const { defs: customDefs } = useCustomFields(object);
  const [cfRows, setCfRows] = useState<Record<string, CustomFieldValueRow>>({});
  const [layout, setLayout] = useState<LayoutJson | null>(null);

  // Lookups to a switched-off object are left out, as on the form — except a
  // required one, which stays so the page shows what the form will ask for.
  const isOn = useObjectFilter();
  const visibleFields = useMemo(
    () =>
      def
        ? def.fields.filter(
            (f) =>
              !f.hidden &&
              (f.type !== "lookup" || f.required || isOn(f.lookup)),
          )
        : [],
    [def, isOn],
  );

  const lookupObjects = useMemo(
    () =>
      Array.from(
        new Set(
          visibleFields
            .filter((f) => f.type === "lookup" && f.lookup)
            .map((f) => f.lookup as string),
        ),
      ),
    [visibleFields],
  );
  const lookupMaps = useLookupMaps(lookupObjects);

  // Record. The spinner replaces the whole page, which unmounts everything on
  // it, so it is only for a record not on screen yet. A reload after a save
  // runs in the background: an open window stays open, and if the read fails
  // the record already shown stays too.
  const shownKey = useRef("");
  useEffect(() => {
    if (!def) return;
    const key = `${object}/${id}`;
    const first = shownKey.current !== key;
    if (first) setLoading(true);
    let cancelled = false;
    supabase
      .from(object)
      .select("*")
      .eq("id", id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled || (error && !first)) return;
        shownKey.current = key;
        setRecord(data as Record<string, unknown> | null);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [object, id, def, reload]);

  // Recently viewed, for the command palette's empty state.
  useEffect(() => {
    if (def && record) recordRecent(object, id, recordTitle(def, record));
  }, [def, record, object, id]);

  // Linked project for won opportunities
  const oppStage =
    object === "opportunities" ? (record?.stage as string | undefined) : undefined;
  useEffect(() => {
    setLinkedProjectId(null);
    setProjectChecked(false);
    if (oppStage !== "closed_won") return;
    let cancelled = false;
    supabase
      .from("projects")
      .select("id")
      .eq("opportunity_id", id)
      .limit(1)
      .then(({ data }) => {
        if (cancelled) return;
        setLinkedProjectId(
          data && data.length > 0 ? (data[0] as { id: string }).id : null,
        );
        setProjectChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id, oppStage]);

  // Custom field values
  useEffect(() => {
    if (!def || customDefs.length === 0) {
      setCfRows({});
      return;
    }
    fetchValueRows(object, id).then(setCfRows);
  }, [object, id, def, customDefs, reload]);

  // Saved page layout
  useEffect(() => {
    if (!def) return;
    setLayout(null);
    fetchDefaultLayout(object).then((res) => setLayout(res?.layout ?? null));
  }, [object, def]);

  /* Build render sections: saved layout if present, registry fallback otherwise */
  const sections: RenderSection[] = useMemo(() => {
    if (!record) return [];

    const standardItem = (name: string, span?: number): RenderItem | null => {
      const f = visibleFields.find((vf) => vf.name === name);
      if (!f) return null;
      return {
        key: name,
        label: f.label,
        span: span ?? (f.type === "textarea" ? 2 : 1),
        node: <FieldValue field={f} record={record} lookupMaps={lookupMaps} />,
      };
    };
    const customItem = (cfId: string, span?: number): RenderItem | null => {
      const cf = customDefs.find((c) => c.id === cfId);
      if (!cf) return null;
      return {
        key: `cf:${cfId}`,
        label: cf.label,
        span:
          span ??
          (cf.field_type === "textarea" || cf.field_type === "richtext" ? 2 : 1),
        node: <CustomFieldDisplay def={cf} row={cfRows[cfId]} />,
      };
    };

    // A stored layout that predates section widths (or was re-saved from the
    // Page Layouts builder, which does not know about them) falls back to the
    // registry by title — so the builder cannot silently flatten the page.
    const widthOf = (title: string, stored?: BlockWidth): BlockWidth =>
      stored ?? def?.sectionWidths?.[title] ?? "full";

    if (layout) {
      return layout.sections
        .map((s) => ({
          title: s.title,
          width: widthOf(s.title, s.width),
          items: s.fields
            .filter((f) => f.isVisible)
            .map((f) =>
              isCustomFieldName(f.fieldName)
                ? customItem(customFieldId(f.fieldName), f.span)
                : standardItem(f.fieldName, f.span),
            )
            .filter((i): i is RenderItem => i !== null),
        }))
        .filter((s) => s.items.length > 0);
    }

    // Registry fallback
    const map = new Map<string, RenderItem[]>();
    for (const f of visibleFields) {
      if (!map.has(f.section)) map.set(f.section, []);
      const item = standardItem(f.name);
      if (item) map.get(f.section)!.push(item);
    }
    const out: RenderSection[] = Array.from(map.entries()).map(
      ([title, items]) => ({ title, width: widthOf(title), items }),
    );
    if (customDefs.length > 0) {
      out.push({
        title: "Custom Fields",
        width: widthOf("Custom Fields"),
        items: customDefs
          .map((cf) => customItem(cf.id))
          .filter((i): i is RenderItem => i !== null),
      });
    }
    return out;
  }, [record, layout, visibleFields, customDefs, cfRows, lookupMaps, def]);

  /* Related lists: layout order/visibility if configured */
  const relatedLists: (RelatedListDef & { width: BlockWidth })[] = useMemo(() => {
    const base = (def?.relatedLists ?? []).filter((rl) => isOn(rl.object));
    const withWidth = (rl: RelatedListDef, stored?: BlockWidth) => ({
      ...rl,
      width: stored ?? rl.width ?? ("full" as BlockWidth),
    });
    if (!layout || layout.relatedLists.length === 0)
      return base.map((rl) => withWidth(rl));
    return layout.relatedLists
      .filter((rl) => !rl.hidden)
      .map((rl) => {
        const b = base.find((x) => x.object === rl.objectName);
        return b ? withWidth(b, rl.width) : null;
      })
      .filter((b): b is RelatedListDef & { width: BlockWidth } => !!b);
  }, [def, layout, isOn]);

  if (!def) return <EmptyState message={`Unknown object: ${object}`} />;
  if (loading)
    return (
      <div>
        <Link
          to={`/${object}`}
          className="inline-flex items-center gap-1.5 text-[var(--text-dim)] hover:text-[var(--mint)] text-sm cursor-pointer transition-colors mb-5"
        >
          <ArrowLeft size={14} strokeWidth={1.5} />
          {def.plural}
        </Link>
        <Spinner />
      </div>
    );
  if (!record) return <EmptyState message={`${def.singular} not found.`} />;

  const Icon = def.icon;
  const title = recordTitle(def, record);
  const isConvertibleLead = object === "leads" && record.status !== "converted";
  const highlightDefs = def.highlightFields
    .map((name) => visibleFields.find((f) => f.name === name))
    .filter((f): f is NonNullable<typeof f> => !!f);

  const softDeletes = SOFT_DELETE_OBJECTS.has(object);

  async function onDelete() {
    forgetRecent(object, id);
    if (softDeletes) {
      // Recoverable: flag the row and leave custom field values + attachments
      // intact so Settings → Maintenance can restore the record whole.
      const { error } = await supabase
        .from(object)
        .update({ is_deleted: true, updated_at: Date.now() })
        .eq("id", id);
      if (error) {
        setDeleteError(error.message);
        return;
      }
      invalidateLookup(object);
      navigate(`/${object}`);
      return;
    }

    await supabase
      .from("custom_field_values")
      .delete()
      .eq("object_name", object)
      .eq("record_id", id);
    // Attachments are polymorphic (no FK) — remove storage objects and rows
    // here or they orphan when the record goes away.
    if (ATTACHABLE.includes(object)) {
      const { data: atts } = await supabase
        .from("attachments")
        .select("id, storage_path")
        .eq("entity_type", object)
        .eq("entity_id", id);
      if (atts && atts.length > 0) {
        await supabase.storage
          .from("attachments")
          .remove(atts.map((a) => a.storage_path as string));
        await supabase
          .from("attachments")
          .delete()
          .eq("entity_type", object)
          .eq("entity_id", id);
      }
    }
    const { error } = await supabase.from(object).delete().eq("id", id);
    if (error) {
      setDeleteError(error.message);
      return;
    }
    invalidateLookup(object);
    navigate(`/${object}`);
  }

  /* One card per section / related list, built once and arranged twice: the
     classic main + rail split, or a single full-width flow for objects that
     declare section widths. */
  const sectionCard = (section: RenderSection) => (
    <section
      key={section.title}
      className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-5"
    >
      <h3 className="font-[var(--font-heading)] font-semibold text-sm text-[var(--foreground)] mb-4">
        {section.title}
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
        {section.items.map((item) => (
          <div key={item.key} className={item.span === 2 ? "sm:col-span-2" : ""}>
            <p className="label-mono mb-1">{item.label}</p>
            <div className="text-sm text-[var(--text-light)]">{item.node}</div>
          </div>
        ))}
      </div>
    </section>
  );

  const relatedCard = (rl: RelatedListDef) => (
    <RelatedList
      key={rl.object + rl.foreignKey}
      def={rl}
      parentId={id}
      refreshKey={reload}
      closedMonth={object === "monthly_summaries" && isClosedMonth(record.status)}
      onChanged={() => setReload((r) => r + 1)}
    />
  );

  const railNodes: ReactNode[] = [];
  if ((AI_OBJECTS as readonly string[]).includes(object))
    railNodes.push(
      <AiInsightPanel
        key="ai"
        objectType={object as (typeof AI_OBJECTS)[number]}
        recordId={id}
      />,
    );
  if (def.activityType)
    railNodes.push(
      <ActivityTimeline
        key="activity"
        relatedToType={def.activityType}
        relatedToId={id}
      />,
    );
  if (ATTACHABLE.includes(object))
    railNodes.push(
      // refreshKey: an attachment written from elsewhere on the page (Export
      // PDF) is invisible until the panel reloads, and it owns its own rows.
      <AttachmentsPanel
        key="files"
        entityType={object}
        entityId={id}
        refreshKey={reload}
      />,
    );
  for (const rl of relatedLists.filter((r) => r.inRail))
    railNodes.push(relatedCard(rl));

  const flowLayout = !!def.sectionWidths;
  const blocks: Block[] = [
    ...sections.map((s) => ({
      key: `section:${s.title}`,
      width: s.width,
      node: sectionCard(s),
    })),
    ...relatedLists
      .filter((rl) => !rl.inRail)
      .map((rl) => ({
        key: `related:${rl.object}:${rl.foreignKey}`,
        width: rl.width,
        node: relatedCard(rl),
      })),
    // With no rail, its panels join the flow at full width rather than vanish.
    ...(flowLayout
      ? railNodes.map((node, i) => ({
          key: `rail:${i}`,
          width: "full" as BlockWidth,
          node,
        }))
      : []),
  ];

  return (
    <div>
      {/* Breadcrumb */}
      <Link
        to={`/${object}`}
        className="inline-flex items-center gap-1.5 text-[var(--text-dim)] hover:text-[var(--mint)] text-sm cursor-pointer transition-colors mb-5"
      >
        <ArrowLeft size={14} strokeWidth={1.5} />
        {def.plural}
      </Link>

      {/* Highlights panel */}
      <div className="bg-[var(--card)] border border-[var(--border-soft)] rounded-[var(--radius-lg)] p-6 mb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-[var(--radius)] bg-[var(--mint-a08)] border border-[var(--mint-a20)] flex items-center justify-center glow-mint">
              <Icon size={22} strokeWidth={1.5} className="text-[var(--mint)]" />
            </div>
            <div>
              <p className="label-mono">{def.singular}</p>
              <div className="flex items-center gap-2">
                <h1 className="font-[var(--font-heading)] font-bold text-xl text-[var(--foreground)]">
                  {title}
                </h1>
                <HelpButton topic={`object:${object}:record`} />
              </div>
              <p className="text-xs text-[var(--text-faint)] mt-0.5">
                Updated {timeAgo(record.updated_at as number)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {isConvertibleLead && (
              <Button onClick={() => setShowConvert(true)}>
                <Sparkles size={15} strokeWidth={1.5} />
                Convert
              </Button>
            )}
            {object === "invoices" && (
              <InvoiceActions
                invoice={record}
                onChanged={() => setReload((r) => r + 1)}
                onRecordPayment={() => setPaymentSignal((s) => s + 1)}
              />
            )}
            {object === "quotes" && (
              <QuoteActions
                quote={record}
                onChanged={() => setReload((r) => r + 1)}
              />
            )}
            {object === "recurring_invoices" && (
              <RetainerActions
                retainer={record}
                onChanged={() => setReload((r) => r + 1)}
              />
            )}
            {object === "monthly_summaries" && (
              <MonthlySummaryActions
                summary={record}
                refreshKey={reload}
                onChanged={() => setReload((r) => r + 1)}
              />
            )}
            {object === "opportunities" && isOn("quotes") && (
              <Button variant="ghost" onClick={() => setShowQuoteCreate(true)}>
                <FileCheck2 size={15} strokeWidth={1.5} />
                Create Quote
              </Button>
            )}
            {oppStage === "closed_won" &&
              projectChecked &&
              (linkedProjectId ? (
                <Button
                  variant="subtle"
                  onClick={() => navigate(`/projects/${linkedProjectId}`)}
                >
                  <FolderKanban size={15} strokeWidth={1.5} />
                  View Project
                </Button>
              ) : (
                <Button onClick={() => setShowProjectConvert(true)}>
                  <FolderKanban size={15} strokeWidth={1.5} />
                  Create Project
                </Button>
              ))}
            <Button variant="ghost" onClick={() => setShowEdit(true)}>
              <Pencil size={14} strokeWidth={1.5} />
              Edit
            </Button>
            <Button variant="subtle" onClick={() => setShowDelete(true)}>
              <Trash2 size={14} strokeWidth={1.5} />
            </Button>
          </div>
        </div>

        {/* Key fields strip */}
        {highlightDefs.length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6 pt-5 border-t border-[var(--border-soft)]">
            {highlightDefs.map((f) => (
              <div key={f.name}>
                <p className="label-mono mb-1">{f.label}</p>
                <div className="text-sm text-[var(--text-light)]">
                  <FieldValue field={f} record={record} lookupMaps={lookupMaps} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Object-specific insight widgets (Sprint 5) */}
      {object === "accounts" && <AccountInsights accountId={id} refreshKey={reload} />}
      {/* The client's deal room in ActiveApps Rooms (spec §4.11) */}
      {object === "accounts" && (
        <div className="mb-6">
          <RoomWidget accountId={id} />
        </div>
      )}
      {object === "opportunities" && (
        <div className="mb-6">
          <RoomWidget
            opportunityId={id}
            accountId={String(record.account_id ?? "") || null}
          />
        </div>
      )}
      {object === "projects" && <ProjectBudget project={record} />}
      {object === "monthly_summaries" && (
        <MonthCard
          summary={record}
          refreshKey={reload}
          onChanged={() => setReload((r) => r + 1)}
        />
      )}
      {object === "invoices" && (
        <div className="mb-6">
          <InvoicePayments
            invoice={record}
            refreshKey={reload}
            onChanged={() => setReload((r) => r + 1)}
            openSignal={paymentSignal}
          />
        </div>
      )}

      {flowLayout ? (
        /* Full-width flow: half-width blocks pair up across the whole page.
           Only objects declaring sectionWidths get here — everything else
           keeps the main + rail split below, unchanged. */
        <div className="space-y-6">
          {packBlocks(blocks).map((row) => (
            <div
              key={row[0].key}
              className={
                row[0].width === "half"
                  ? "grid grid-cols-1 md:grid-cols-2 gap-6 items-start"
                  : undefined
              }
            >
              {row.map((b) => b.node)}
            </div>
          ))}
        </div>
      ) : (
        /* Main + rail composition: record data and its children on the left,
           supporting panels (AI insight, activity, files) in the right rail */
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-6 xl:items-start">
          <div className="xl:col-span-3 space-y-6">
            {blocks.map((b) => b.node)}
          </div>
          <div className="xl:col-span-2 space-y-6">{railNodes}</div>
        </div>
      )}

      {/* Modals */}
      {showEdit && (
        <RecordForm
          object={object}
          record={record}
          onClose={() => setShowEdit(false)}
          onSaved={() => {
            setShowEdit(false);
            setReload((r) => r + 1);
          }}
        />
      )}
      {showDelete && (
        <Modal title={`Delete ${def.singular}?`} onClose={() => setShowDelete(false)}>
          <p className="text-sm text-[var(--text-mid)] mb-6">
            {softDeletes ? (
              <>
                <span className="text-[var(--foreground)]">{title}</span> will be
                removed from lists and lookups. An admin can restore it from
                Settings → Maintenance.
              </>
            ) : (
              <>
                This will permanently delete{" "}
                <span className="text-[var(--foreground)]">{title}</span> and its
                custom field values. This action cannot be undone.
              </>
            )}
          </p>
          {deleteError && (
            <div className="mb-4">
              <ErrorNote message={deleteError} />
            </div>
          )}
          <div className="flex justify-end gap-3">
            <Button variant="subtle" onClick={() => setShowDelete(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={onDelete}>
              <Trash2 size={14} strokeWidth={1.5} />
              Delete
            </Button>
          </div>
        </Modal>
      )}
      {showConvert && (
        <LeadConvertModal
          lead={record}
          allowOpportunity={isOn("opportunities")}
          onClose={() => setShowConvert(false)}
          onConverted={(accountId) => {
            setShowConvert(false);
            navigate(`/accounts/${accountId}`);
          }}
        />
      )}
      {showQuoteCreate && (
        <QuoteCreateModal
          opportunity={record}
          onClose={() => setShowQuoteCreate(false)}
          onCreated={(quoteId) => {
            setShowQuoteCreate(false);
            navigate(`/quotes/${quoteId}`);
          }}
        />
      )}
      {showProjectConvert && (
        <OpportunityConvertModal
          opportunity={record}
          onClose={() => setShowProjectConvert(false)}
          onConverted={(projectId) => {
            setShowProjectConvert(false);
            navigate(`/projects/${projectId}`);
          }}
        />
      )}
    </div>
  );
}

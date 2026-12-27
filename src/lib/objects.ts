import {
  Building2,
  UserCog,
  Users,
  Target,
  TrendingUp,
  FolderKanban,
  CheckSquare,
  Clock,
  FileText,
  FileCheck2,
  Package,
  ListOrdered,
  Receipt,
  Banknote,
  Repeat,
  Mail,
  type LucideIcon,
} from "lucide-react";

// Month picklist options ("01".."12" -> month names) for Monthly Summary.
const MONTH_OPTIONS: PicklistOption[] = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
].map((label, i) => ({ value: String(i + 1).padStart(2, "0"), label }));

export type FieldType =
  | "text"
  | "textarea"
  | "number"
  | "currency"
  | "picklist"
  | "date"
  | "boolean"
  | "lookup"
  | "url"
  | "email"
  | "phone";

export interface PicklistOption {
  value: string;
  label: string;
}

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: PicklistOption[];
  lookup?: string; // target object name
  section: string;
  showInList?: boolean;
  hidden?: boolean; // never shown in forms or detail
  readOnly?: boolean; // shown on the record, but not editable (DB-computed)
  defaultValue?: string | number | boolean;
  // Dependent lookup: options are filtered to rows whose `column` equals the
  // value of the sibling form field `field` (when set); `exclude` removes
  // rows by value (e.g. closed projects). Picking a value while the parent
  // field is empty reverse-fills the parent from the chosen row.
  dependsOn?: {
    field: string;
    column: string;
    exclude?: { column: string; values: string[] };
  };
}

export interface RelatedListDef {
  object: string;
  foreignKey: string;
  title?: string;
  columns: string[];
  // Render in the record page's right rail instead of the main column
  inRail?: boolean;
  // How much of the page the list occupies when its parent uses the
  // full-width flow layout (see ObjectDef.sectionWidths). Default "full".
  width?: "half" | "full";
  // Which columns may be edited in place. Omitted means none — inline editing
  // on a related list is opt-in, because a child row's parent is showing
  // rolled-up totals right above it. `readOnly` fields are skipped regardless.
  editableFields?: string[];
  // Many-to-many: resolve the child ids through a junction table instead of a
  // foreign key on the child. `parentKey` is the junction column holding this
  // record's id, `childKey` the one holding the child's. When set,
  // `foreignKey` is unused. Junction rows are derived, so these lists are
  // read-only — there is nothing meaningful to "add" from here.
  through?: { table: string; parentKey: string; childKey: string };
}

export interface ObjectDef {
  name: string; // table name
  singular: string;
  plural: string;
  icon: LucideIcon;
  titleFields: string[]; // joined with space for record title
  highlightFields: string[]; // shown in the highlights panel
  fields: FieldDef[];
  searchFields: string[];
  relatedLists?: RelatedListDef[];
  activityType?: string; // related_to_type value if activities supported
  inNav?: boolean;
  ownerFields?: string[]; // auto-filled with current profile id on create
  // Default page width per section title. Declaring this switches the record
  // page from the main + right-rail split to a single full-width flow, so a
  // "half" section is half the *page* rather than half of three fifths.
  // Objects that leave it undefined are untouched.
  sectionWidths?: Record<string, "half" | "full">;
}

// Shared by leads, accounts and opportunities so source attribution survives
// lead conversion with identical values.
const LEAD_SOURCE_VALUES = [
  "website",
  "referral",
  "linkedin",
  "conference",
  "cold_outreach",
  "partner",
  "other",
];

const opts = (...vals: string[]): PicklistOption[] =>
  vals.map((v) => ({
    value: v,
    label: v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
  }));

const LEAD_SOURCES: PicklistOption[] = opts(...LEAD_SOURCE_VALUES);

export const OBJECTS: Record<string, ObjectDef> = {
  leads: {
    name: "leads",
    singular: "Lead",
    plural: "Leads",
    icon: Target,
    titleFields: ["first_name", "last_name"],
    highlightFields: ["company", "status", "rating", "source"],
    searchFields: ["first_name", "last_name", "company", "email"],
    activityType: "lead",
    inNav: true,
    ownerFields: ["owner_id", "created_by_id"],
    fields: [
      { name: "first_name", label: "First Name", type: "text", section: "Lead Information", showInList: true },
      { name: "last_name", label: "Last Name", type: "text", required: true, section: "Lead Information", showInList: true },
      { name: "company", label: "Company", type: "text", section: "Lead Information", showInList: true },
      { name: "title", label: "Title", type: "text", section: "Lead Information" },
      { name: "email", label: "Email", type: "email", section: "Contact Details", showInList: true },
      { name: "phone", label: "Phone", type: "phone", section: "Contact Details" },
      { name: "source", label: "Source", type: "picklist", section: "Qualification", options: LEAD_SOURCES, showInList: true },
      { name: "status", label: "Status", type: "picklist", required: true, defaultValue: "new", section: "Qualification", options: opts("new", "contacted", "qualified", "unqualified", "converted"), showInList: true },
      { name: "rating", label: "Rating", type: "picklist", section: "Qualification", options: opts("hot", "warm", "cold") },
      { name: "description", label: "Description", type: "textarea", section: "Notes" },
    ],
  },

  accounts: {
    name: "accounts",
    singular: "Account",
    plural: "Accounts",
    icon: Building2,
    titleFields: ["name"],
    highlightFields: ["type", "status", "industry", "website"],
    searchFields: ["name", "industry", "city", "email"],
    activityType: "account",
    inNav: true,
    ownerFields: ["owner_id", "created_by_id"],
    fields: [
      { name: "name", label: "Account Name", type: "text", required: true, section: "Account Information", showInList: true },
      { name: "type", label: "Type", type: "picklist", required: true, defaultValue: "prospect", section: "Account Information", options: opts("prospect", "customer", "partner", "vendor", "other"), showInList: true },
      { name: "status", label: "Status", type: "picklist", required: true, defaultValue: "active", section: "Account Information", options: opts("active", "inactive", "churned"), showInList: true },
      { name: "source", label: "Source", type: "picklist", section: "Account Information", options: LEAD_SOURCES },
      { name: "industry", label: "Industry", type: "text", section: "Account Information", showInList: true },
      { name: "website", label: "Website", type: "url", section: "Contact Details" },
      { name: "phone", label: "Phone", type: "phone", section: "Contact Details" },
      { name: "email", label: "Email", type: "email", section: "Contact Details" },
      { name: "address", label: "Address", type: "textarea", section: "Address" },
      { name: "city", label: "City", type: "text", section: "Address", showInList: true },
      { name: "country", label: "Country", type: "text", section: "Address" },
      { name: "annual_revenue", label: "Annual Revenue", type: "currency", section: "Profile" },
      { name: "employee_count", label: "Employees", type: "number", section: "Profile" },
      { name: "description", label: "Description", type: "textarea", section: "Notes" },
      { name: "slack_channel", label: "Slack Channel", type: "text", section: "Profile" },
      // Billing identity — what an Israeli tax invoice has to name the client by.
      { name: "legal_name", label: "Legal Name", type: "text", section: "Billing" },
      // How the client is addressed in email ("Hi Kodem team"), and the Latin
      // fallback when the account name is Hebrew — the PDF cannot render it.
      { name: "short_name", label: "Short Name", type: "text", section: "Billing" },
      { name: "tax_id", label: "Tax ID (ח.פ. / ע.מ.)", type: "text", section: "Billing" },
      { name: "vat_exempt", label: "VAT Exempt", type: "boolean", defaultValue: false, section: "Billing" },
    ],
    relatedLists: [
      { object: "contacts", foreignKey: "account_id", columns: ["first_name", "last_name", "email", "title"] },
      { object: "opportunities", foreignKey: "account_id", columns: ["name", "stage", "amount", "close_date"] },
      { object: "projects", foreignKey: "account_id", columns: ["name", "status", "start_date", "budget_hours"] },
      { object: "tasks", foreignKey: "account_id", columns: ["name", "status", "priority", "due_date"] },
      { object: "invoices", foreignKey: "account_id", columns: ["invoice_number", "status", "total_amount", "balance", "due_date"] },
      { object: "recurring_invoices", foreignKey: "account_id", title: "Retainers", columns: ["name", "status", "amount", "next_run_date"] },
      { object: "quotes", foreignKey: "account_id", columns: ["quote_number", "status", "total_amount", "valid_until"] },
      { object: "monthly_summaries", foreignKey: "account_id", title: "Monthly Summaries", columns: ["name", "status", "month", "year"] },
    ],
  },

  contacts: {
    name: "contacts",
    singular: "Contact",
    plural: "Contacts",
    icon: Users,
    titleFields: ["first_name", "last_name"],
    highlightFields: ["account_id", "title", "email", "phone"],
    searchFields: ["first_name", "last_name", "email", "title"],
    activityType: "contact",
    inNav: true,
    ownerFields: ["owner_id", "created_by_id"],
    fields: [
      { name: "account_id", label: "Account", type: "lookup", lookup: "accounts", required: true, section: "Contact Information", showInList: true },
      { name: "first_name", label: "First Name", type: "text", required: true, section: "Contact Information", showInList: true },
      { name: "last_name", label: "Last Name", type: "text", required: true, section: "Contact Information", showInList: true },
      { name: "title", label: "Title", type: "text", section: "Contact Information", showInList: true },
      { name: "department", label: "Department", type: "text", section: "Contact Information" },
      { name: "role", label: "Buying Role", type: "picklist", section: "Contact Information", options: opts("decision_maker", "influencer", "champion", "end_user", "other") },
      { name: "is_primary", label: "Primary Contact", type: "boolean", section: "Contact Information" },
      { name: "email", label: "Email", type: "email", section: "Reach", showInList: true },
      { name: "phone", label: "Phone", type: "phone", section: "Reach" },
      { name: "mobile", label: "Mobile", type: "phone", section: "Reach" },
      { name: "linkedin_url", label: "LinkedIn", type: "url", section: "Reach" },
      { name: "description", label: "Notes", type: "textarea", section: "Notes" },
    ],
    relatedLists: [
      { object: "opportunities", foreignKey: "contact_id", columns: ["name", "stage", "amount", "close_date"] },
    ],
  },

  opportunities: {
    name: "opportunities",
    singular: "Opportunity",
    plural: "Opportunities",
    icon: TrendingUp,
    titleFields: ["name"],
    highlightFields: ["account_id", "stage", "amount", "close_date"],
    searchFields: ["name"],
    activityType: "opportunity",
    inNav: true,
    ownerFields: ["owner_id", "created_by_id"],
    fields: [
      { name: "name", label: "Opportunity Name", type: "text", required: true, section: "Deal Information", showInList: true },
      { name: "account_id", label: "Account", type: "lookup", lookup: "accounts", required: true, section: "Deal Information", showInList: true },
      { name: "contact_id", label: "Primary Contact", type: "lookup", lookup: "contacts", section: "Deal Information" },
      { name: "stage", label: "Stage", type: "picklist", required: true, defaultValue: "discovery", section: "Deal Information", options: opts("discovery", "qualification", "proposal", "negotiation", "closed_won", "closed_lost"), showInList: true },
      { name: "type", label: "Type", type: "picklist", section: "Deal Information", options: opts("new_business", "expansion", "renewal", "other") },
      // Carried from the originating lead on conversion — lets won revenue be
      // traced back to the channel that produced it.
      { name: "source", label: "Source", type: "picklist", section: "Deal Information", options: LEAD_SOURCES },
      { name: "amount", label: "Amount", type: "currency", section: "Financials", showInList: true },
      { name: "currency", label: "Currency", type: "text", defaultValue: "ILS", section: "Financials" },
      { name: "probability", label: "Probability (%)", type: "number", section: "Financials" },
      { name: "close_date", label: "Close Date", type: "date", section: "Timeline", showInList: true },
      { name: "actual_close_date", label: "Actual Close Date", type: "date", section: "Timeline" },
      { name: "lost_reason", label: "Lost Reason", type: "text", section: "Timeline" },
      { name: "description", label: "Description", type: "textarea", section: "Notes" },
    ],
    relatedLists: [
      { object: "opportunity_line_items", foreignKey: "opportunity_id", title: "Line Items", columns: ["service_id", "quantity", "unit_price", "total_price"] },
      { object: "projects", foreignKey: "opportunity_id", columns: ["name", "status", "start_date", "budget_amount"] },
      { object: "quotes", foreignKey: "opportunity_id", columns: ["quote_number", "status", "total_amount", "valid_until"] },
    ],
  },

  opportunity_line_items: {
    name: "opportunity_line_items",
    singular: "Line Item",
    plural: "Line Items",
    icon: ListOrdered,
    titleFields: ["id"],
    highlightFields: ["service_id", "quantity", "unit_price", "total_price"],
    searchFields: [],
    fields: [
      { name: "opportunity_id", label: "Opportunity", type: "lookup", lookup: "opportunities", required: true, section: "Line Item" },
      { name: "service_id", label: "Service", type: "lookup", lookup: "services", required: true, section: "Line Item", showInList: true },
      { name: "description", label: "Description", type: "textarea", section: "Line Item" },
      { name: "quantity", label: "Quantity", type: "number", required: true, defaultValue: 1, section: "Pricing", showInList: true },
      { name: "unit_price", label: "Unit Price", type: "currency", required: true, section: "Pricing", showInList: true },
      { name: "discount", label: "Discount (%)", type: "number", defaultValue: 0, section: "Pricing" },
      { name: "total_price", label: "Total", type: "currency", section: "Pricing", showInList: true },
    ],
  },

  projects: {
    name: "projects",
    singular: "Project",
    plural: "Projects",
    icon: FolderKanban,
    titleFields: ["name"],
    highlightFields: ["account_id", "status", "budget_hours", "end_date"],
    searchFields: ["name"],
    activityType: "project",
    inNav: true,
    ownerFields: ["owner_id", "created_by_id"],
    fields: [
      { name: "name", label: "Project Name", type: "text", required: true, section: "Project Information", showInList: true },
      { name: "account_id", label: "Account", type: "lookup", lookup: "accounts", required: true, section: "Project Information", showInList: true },
      { name: "opportunity_id", label: "Source Opportunity", type: "lookup", lookup: "opportunities", section: "Project Information" },
      { name: "status", label: "Status", type: "picklist", required: true, defaultValue: "planning", section: "Project Information", options: opts("planning", "in_progress", "on_hold", "completed", "cancelled"), showInList: true },
      { name: "start_date", label: "Start Date", type: "date", section: "Timeline", showInList: true },
      { name: "end_date", label: "End Date", type: "date", section: "Timeline", showInList: true },
      { name: "budget_hours", label: "Budget (Hours)", type: "number", section: "Budget" },
      { name: "budget_amount", label: "Budget (Amount)", type: "currency", section: "Budget" },
      { name: "hourly_rate", label: "Hourly Rate", type: "currency", defaultValue: 300, section: "Budget" },
      { name: "currency", label: "Currency", type: "text", defaultValue: "ILS", section: "Budget" },
      { name: "description", label: "Scope & Notes", type: "textarea", section: "Notes" },
    ],
    relatedLists: [
      { object: "tasks", foreignKey: "project_id", columns: ["name", "status", "priority", "due_date"] },
      { object: "time_entries", foreignKey: "project_id", columns: ["date", "duration", "is_billable", "description"] },
      // An invoice covers a month across several projects, so this side is a
      // junction lookup too rather than a foreign key on the invoice.
      { object: "invoices", foreignKey: "id", columns: ["invoice_number", "status", "total_amount", "due_date"], through: { table: "invoice_projects", parentKey: "project_id", childKey: "invoice_id" } },
    ],
  },

  tasks: {
    name: "tasks",
    singular: "Task",
    plural: "Tasks",
    icon: CheckSquare,
    titleFields: ["name"],
    highlightFields: ["project_id", "status", "priority", "due_date"],
    searchFields: ["name"],
    inNav: true,
    ownerFields: ["owner_id", "created_by_id"],
    fields: [
      { name: "name", label: "Task Name", type: "text", required: true, section: "Task Information", showInList: true },
      { name: "account_id", label: "Account", type: "lookup", lookup: "accounts", section: "Task Information", showInList: true },
      // Master-detail: required + DB NOT NULL + ON DELETE CASCADE. Options are
      // scoped to the selected account's open projects; the DB keeps account_id
      // synced to the project's account.
      { name: "project_id", label: "Project", type: "lookup", lookup: "projects", required: true, section: "Task Information", showInList: true, dependsOn: { field: "account_id", column: "account_id", exclude: { column: "status", values: ["completed", "cancelled"] } } },
      { name: "status", label: "Status", type: "picklist", required: true, defaultValue: "todo", section: "Task Information", options: opts("todo", "in_progress", "in_review", "done", "blocked"), showInList: true },
      { name: "priority", label: "Priority", type: "picklist", section: "Task Information", options: opts("low", "medium", "high", "urgent"), showInList: true },
      { name: "assignee_id", label: "Assignee", type: "lookup", lookup: "profiles", section: "Task Information", showInList: true },
      { name: "due_date", label: "Due Date", type: "date", section: "Planning", showInList: true },
      { name: "estimated_hours", label: "Estimated Hours", type: "number", section: "Planning" },
      { name: "description", label: "Details", type: "textarea", section: "Notes" },
    ],
    relatedLists: [
      { object: "time_entries", foreignKey: "task_id", columns: ["date", "duration", "is_billable", "description"], inRail: true },
    ],
  },

  time_entries: {
    name: "time_entries",
    singular: "Time Entry",
    plural: "Time Entries",
    icon: Clock,
    titleFields: ["description"],
    highlightFields: ["task_id", "monthly_summary_id", "date", "duration"],
    searchFields: ["description"],
    inNav: true,
    ownerFields: ["user_id"],
    fields: [
      { name: "task_id", label: "Task", type: "lookup", lookup: "tasks", required: true, section: "Work", showInList: true },
      // Optional: hours can be logged before their month exists, or after it
      // was billed. The month page finds the ones left without a month.
      { name: "monthly_summary_id", label: "Monthly Summary", type: "lookup", lookup: "monthly_summaries", section: "Work", showInList: true },
      { name: "project_id", label: "Project", type: "lookup", lookup: "projects", required: true, section: "Work", showInList: true },
      { name: "date", label: "Date", type: "date", required: true, section: "Work", showInList: true },
      { name: "duration", label: "Hours", type: "number", required: true, section: "Work", showInList: true },
      { name: "is_billable", label: "Billable", type: "boolean", defaultValue: true, section: "Billing", showInList: true },
      // Rate is managed on the project; each entry inherits it (DB trigger).
      { name: "hourly_rate", label: "Rate (from project)", type: "currency", readOnly: true, section: "Billing" },
      { name: "description", label: "What was done", type: "textarea", section: "Notes" },
      { name: "is_running", label: "Running", type: "boolean", hidden: true, defaultValue: false, section: "Billing" },
    ],
  },

  invoices: {
    name: "invoices",
    singular: "Invoice",
    plural: "Invoices",
    icon: FileText,
    titleFields: ["invoice_number"],
    highlightFields: ["account_id", "status", "total_amount", "balance", "due_date"],
    searchFields: ["invoice_number"],
    inNav: true,
    ownerFields: ["created_by_id"],
    fields: [
      { name: "invoice_number", label: "Invoice #", type: "text", required: true, section: "Invoice Information", showInList: true },
      { name: "account_id", label: "Account", type: "lookup", lookup: "accounts", required: true, section: "Invoice Information", showInList: true },
      // An invoice bills a month of work across however many projects it
      // touched — the projects are a related list, not a field.
      { name: "monthly_summary_id", label: "Monthly Summary", type: "lookup", lookup: "monthly_summaries", readOnly: true, section: "Invoice Information" },
      { name: "status", label: "Status", type: "picklist", required: true, defaultValue: "draft", section: "Invoice Information", options: opts("draft", "sent", "paid", "overdue", "cancelled"), showInList: true },
      { name: "issue_date", label: "Issue Date", type: "date", required: true, section: "Dates", showInList: true },
      { name: "due_date", label: "Due Date", type: "date", required: true, section: "Dates", showInList: true },
      { name: "paid_date", label: "Paid Date", type: "date", readOnly: true, section: "Dates" },
      // Formula fields — the DB rolls subtotal up from the line items, and
      // tax/total are generated from it. Nothing here may be written by hand.
      { name: "subtotal", label: "Subtotal", type: "currency", readOnly: true, section: "Amounts" },
      { name: "discount_percent", label: "Discount (%)", type: "number", defaultValue: 0, section: "Amounts" },
      { name: "discount_amount", label: "Discount", type: "currency", readOnly: true, section: "Amounts" },
      { name: "tax_rate", label: "Tax Rate (%)", type: "number", defaultValue: 0, section: "Amounts" },
      { name: "tax_amount", label: "Tax Amount", type: "currency", readOnly: true, section: "Amounts" },
      { name: "total_amount", label: "Total", type: "currency", readOnly: true, section: "Amounts", showInList: true },
      // Rolled up from invoice_payments by the same trigger.
      { name: "amount_paid", label: "Paid", type: "currency", readOnly: true, section: "Amounts" },
      { name: "balance", label: "Balance Due", type: "currency", readOnly: true, section: "Amounts", showInList: true },
      { name: "currency", label: "Currency", type: "text", defaultValue: "ILS", section: "Amounts" },
      { name: "notes", label: "Notes", type: "textarea", section: "Notes" },
      // Written by the issue-invoice edge function once Green Invoice has
      // allocated a legal document; a DB trigger freezes the amounts after.
      { name: "external_doc_number", label: "Tax Invoice #", type: "text", readOnly: true, section: "Tax Document" },
      { name: "allocation_number", label: "Allocation # (מספר הקצאה)", type: "text", readOnly: true, section: "Tax Document" },
      { name: "external_doc_url", label: "Provider PDF", type: "url", readOnly: true, section: "Tax Document" },
      { name: "issued_at", label: "Issued At", type: "date", readOnly: true, section: "Tax Document" },
    ],
    relatedLists: [
      { object: "invoice_line_items", foreignKey: "invoice_id", title: "Line Items", columns: ["description", "quantity", "unit_price", "total_price"] },
      { object: "invoice_payments", foreignKey: "invoice_id", title: "Payments", columns: ["paid_at", "amount", "method", "reference"] },
      { object: "projects", foreignKey: "id", title: "Projects Covered", columns: ["name", "status", "hourly_rate"], through: { table: "invoice_projects", parentKey: "invoice_id", childKey: "project_id" } },
    ],
  },

  invoice_payments: {
    name: "invoice_payments",
    singular: "Payment",
    plural: "Payments",
    icon: Banknote,
    titleFields: ["reference"],
    highlightFields: ["invoice_id", "amount", "paid_at", "method"],
    searchFields: ["reference"],
    fields: [
      { name: "invoice_id", label: "Invoice", type: "lookup", lookup: "invoices", required: true, section: "Payment" },
      { name: "amount", label: "Amount", type: "currency", required: true, section: "Payment", showInList: true },
      { name: "paid_at", label: "Date Received", type: "date", required: true, section: "Payment", showInList: true },
      { name: "method", label: "Method", type: "picklist", required: true, defaultValue: "bank_transfer", section: "Payment", options: opts("bank_transfer", "credit_card", "check", "cash", "paypal", "other"), showInList: true },
      { name: "reference", label: "Reference", type: "text", section: "Payment", showInList: true },
      { name: "notes", label: "Notes", type: "textarea", section: "Notes" },
    ],
  },

  recurring_invoices: {
    name: "recurring_invoices",
    singular: "Retainer",
    plural: "Retainers",
    icon: Repeat,
    titleFields: ["name"],
    highlightFields: ["account_id", "status", "amount", "next_run_date"],
    searchFields: ["name"],
    inNav: true,
    ownerFields: ["owner_id", "created_by_id"],
    fields: [
      { name: "name", label: "Retainer Name", type: "text", required: true, section: "Retainer", showInList: true },
      { name: "account_id", label: "Account", type: "lookup", lookup: "accounts", required: true, section: "Retainer", showInList: true },
      { name: "project_id", label: "Project", type: "lookup", lookup: "projects", section: "Retainer", dependsOn: { field: "account_id", column: "account_id" } },
      { name: "status", label: "Status", type: "picklist", required: true, defaultValue: "active", section: "Retainer", options: opts("active", "paused", "ended"), showInList: true },
      { name: "amount", label: "Amount per Period", type: "currency", required: true, section: "Billing", showInList: true },
      { name: "currency", label: "Currency", type: "text", defaultValue: "ILS", section: "Billing" },
      { name: "tax_rate", label: "Tax Rate (%)", type: "number", defaultValue: 18, section: "Billing" },
      { name: "frequency", label: "Frequency", type: "picklist", required: true, defaultValue: "monthly", section: "Schedule", options: opts("monthly", "quarterly", "annual"), showInList: true },
      { name: "line_description", label: "Invoice Line Description", type: "text", section: "Billing" },
      { name: "include_unbilled_hours", label: "Also bill unbilled hours", type: "boolean", defaultValue: false, section: "Billing" },
      { name: "start_date", label: "Start Date", type: "date", section: "Schedule" },
      { name: "end_date", label: "End Date", type: "date", section: "Schedule" },
      { name: "next_run_date", label: "Next Invoice On", type: "date", section: "Schedule", showInList: true },
      { name: "last_run_date", label: "Last Generated", type: "date", readOnly: true, section: "Schedule" },
    ],
    relatedLists: [
      { object: "invoices", foreignKey: "recurring_invoice_id", title: "Generated Invoices", columns: ["invoice_number", "status", "total_amount", "balance", "issue_date"] },
    ],
  },

  invoice_line_items: {
    name: "invoice_line_items",
    singular: "Invoice Line",
    plural: "Invoice Lines",
    icon: ListOrdered,
    titleFields: ["description"],
    highlightFields: ["quantity", "unit_price", "total_price"],
    searchFields: ["description"],
    fields: [
      { name: "invoice_id", label: "Invoice", type: "lookup", lookup: "invoices", required: true, section: "Line" },
      { name: "description", label: "Description", type: "text", required: true, section: "Line", showInList: true },
      { name: "quantity", label: "Quantity", type: "number", required: true, defaultValue: 1, section: "Line", showInList: true },
      { name: "unit_price", label: "Unit Price", type: "currency", required: true, section: "Line", showInList: true },
      { name: "total_price", label: "Total", type: "currency", section: "Line", showInList: true },
    ],
  },

  quotes: {
    name: "quotes",
    singular: "Quote",
    plural: "Quotes",
    icon: FileCheck2,
    titleFields: ["quote_number"],
    highlightFields: ["account_id", "status", "total_amount", "valid_until"],
    searchFields: ["quote_number"],
    inNav: true,
    ownerFields: ["owner_id", "created_by_id"],
    fields: [
      { name: "quote_number", label: "Quote #", type: "text", required: true, section: "Quote Information", showInList: true },
      { name: "account_id", label: "Account", type: "lookup", lookup: "accounts", required: true, section: "Quote Information", showInList: true },
      { name: "opportunity_id", label: "Opportunity", type: "lookup", lookup: "opportunities", section: "Quote Information" },
      { name: "status", label: "Status", type: "picklist", required: true, defaultValue: "draft", section: "Quote Information", options: opts("draft", "sent", "accepted", "declined", "expired"), showInList: true },
      { name: "valid_until", label: "Valid Until", type: "date", section: "Dates", showInList: true },
      // Formula fields — DB rolls subtotal up from line items; tax/total are generated columns
      { name: "subtotal", label: "Subtotal", type: "currency", readOnly: true, section: "Amounts" },
      { name: "tax_rate", label: "Tax Rate (%)", type: "number", defaultValue: 0, section: "Amounts" },
      { name: "tax_amount", label: "Tax Amount", type: "currency", readOnly: true, section: "Amounts" },
      { name: "total_amount", label: "Total", type: "currency", readOnly: true, section: "Amounts", showInList: true },
      { name: "currency", label: "Currency", type: "text", defaultValue: "ILS", section: "Amounts" },
      { name: "invoice_id", label: "Converted Invoice", type: "lookup", lookup: "invoices", readOnly: true, section: "Quote Information" },
      { name: "notes", label: "Notes", type: "textarea", section: "Notes" },
    ],
    relatedLists: [
      { object: "quote_line_items", foreignKey: "quote_id", title: "Line Items", columns: ["description", "quantity", "unit_price", "total_price"] },
    ],
  },

  quote_line_items: {
    name: "quote_line_items",
    singular: "Quote Line",
    plural: "Quote Lines",
    icon: ListOrdered,
    titleFields: ["description"],
    highlightFields: ["quantity", "unit_price", "total_price"],
    searchFields: ["description"],
    fields: [
      { name: "quote_id", label: "Quote", type: "lookup", lookup: "quotes", required: true, section: "Line" },
      { name: "service_id", label: "Service", type: "lookup", lookup: "services", section: "Line" },
      { name: "description", label: "Description", type: "text", section: "Line", showInList: true },
      { name: "quantity", label: "Quantity", type: "number", required: true, defaultValue: 1, section: "Line", showInList: true },
      { name: "unit_price", label: "Unit Price", type: "currency", required: true, section: "Line", showInList: true },
      // Formula field — DB computes quantity × unit price
      { name: "total_price", label: "Total", type: "currency", readOnly: true, section: "Line", showInList: true },
    ],
  },

  services: {
    name: "services",
    singular: "Service",
    plural: "Services",
    icon: Package,
    titleFields: ["name"],
    highlightFields: ["category", "rate_type", "default_rate", "is_active"],
    searchFields: ["name", "category"],
    inNav: true,
    fields: [
      { name: "name", label: "Service Name", type: "text", required: true, section: "Service Information", showInList: true },
      { name: "category", label: "Category", type: "picklist", required: true, defaultValue: "consulting", section: "Service Information", options: opts("consulting", "implementation", "integration", "support", "training", "managed_service"), showInList: true },
      { name: "rate_type", label: "Rate Type", type: "picklist", required: true, defaultValue: "hourly", section: "Pricing", options: opts("hourly", "fixed", "monthly", "per_unit"), showInList: true },
      { name: "default_rate", label: "Default Rate", type: "currency", section: "Pricing", showInList: true },
      { name: "is_active", label: "Active", type: "boolean", defaultValue: true, section: "Pricing", showInList: true },
      { name: "description", label: "Description", type: "textarea", section: "Notes" },
    ],
  },

  // Monthly Summary — master-detail of Account. total_hrs / sub_total roll up
  // from its Time Entries; total_amount is a DB-generated column (sub_total
  // minus discount %). These are read-only here. Rate is managed on the project.
  monthly_summaries: {
    name: "monthly_summaries",
    singular: "Monthly Summary",
    plural: "Monthly Summaries",
    icon: Receipt,
    titleFields: ["name"],
    highlightFields: ["account_id", "status", "total_hrs", "total_amount"],
    searchFields: ["name"],
    inNav: true,
    ownerFields: ["owner_id", "created_by_id"],
    fields: [
      { name: "account_id", label: "Customer", type: "lookup", lookup: "accounts", required: true, section: "Summary", showInList: true },
      { name: "name", label: "Summary Name", type: "text", required: true, section: "Summary", showInList: true },
      { name: "month", label: "Month", type: "picklist", section: "Period", options: MONTH_OPTIONS, showInList: true },
      { name: "year", label: "Year", type: "text", section: "Period", showInList: true },
      { name: "summary_date", label: "Date", type: "date", section: "Period" },
      { name: "status", label: "Status", type: "picklist", required: true, defaultValue: "draft", section: "Summary", options: opts("draft", "submitted", "approved", "invoiced", "paid"), showInList: true },
      { name: "discount", label: "Discount (%)", type: "number", defaultValue: 0, section: "Billing" },
      { name: "currency", label: "Currency", type: "text", defaultValue: "ILS", section: "Billing" },
      // Computed (DB roll-ups from Time Entries) — read-only.
      { name: "total_hrs", label: "Total Hours", type: "number", readOnly: true, section: "Totals", showInList: true },
      { name: "sub_total", label: "Sub Total", type: "currency", readOnly: true, section: "Totals", showInList: true },
      { name: "total_amount", label: "Total Amount", type: "currency", readOnly: true, section: "Totals", showInList: true },
    ],
    // Reads top to bottom the way the month does: identify it, see its totals,
    // review the hours, then look at what was billed and sent.
    sectionWidths: {
      Summary: "half",
      Period: "half",
      Billing: "half",
      Totals: "half",
    },
    relatedLists: [
      // Hours, description and billable are correctable in place; date,
      // project, task and rate are not — see RelatedList.
      { object: "time_entries", foreignKey: "monthly_summary_id", title: "Time Entries", columns: ["date", "project_id", "task_id", "duration", "is_billable", "description"], editableFields: ["duration", "is_billable", "description"] },
      { object: "invoices", foreignKey: "monthly_summary_id", title: "Invoice", columns: ["invoice_number", "status", "total_amount", "balance"], width: "half" },
      { object: "email_log", foreignKey: "entity_id", title: "Emails Sent", columns: ["sent_at", "status", "subject"], width: "half" },
    ],
  },

  // What was emailed to a client, and whether it arrived. Written only by the
  // send-summary-email edge function; registered so the send history renders
  // as a related list with no bespoke page code.
  email_log: {
    name: "email_log",
    singular: "Email",
    plural: "Emails Sent",
    icon: Mail,
    titleFields: ["subject"],
    highlightFields: ["sent_at", "status"],
    searchFields: ["subject"],
    inNav: false,
    fields: [
      { name: "subject", label: "Subject", type: "text", readOnly: true, section: "Message", showInList: true },
      { name: "sent_at", label: "Sent", type: "date", readOnly: true, section: "Message", showInList: true },
      { name: "status", label: "Status", type: "picklist", readOnly: true, options: opts("sent", "failed"), section: "Message", showInList: true },
      { name: "to_addresses", label: "To", type: "text", readOnly: true, section: "Message" },
      { name: "body", label: "Message", type: "textarea", readOnly: true, section: "Message" },
      { name: "error", label: "Error", type: "textarea", readOnly: true, section: "Message" },
      { name: "sent_by_email", label: "Sent By", type: "email", readOnly: true, section: "Message" },
    ],
    relatedLists: [],
  },

  // Team members — not a CRM object users create records in; registered so
  // user lookups (task assignee, and future owner fields) resolve to names.
  // Managed at /settings/users, hence no nav entry and no editable fields.
  profiles: {
    name: "profiles",
    singular: "User",
    plural: "Users",
    icon: UserCog,
    titleFields: ["full_name"],
    highlightFields: ["email", "title", "role"],
    searchFields: ["full_name", "email"],
    fields: [
      { name: "full_name", label: "Name", type: "text", readOnly: true, section: "User", showInList: true },
      { name: "email", label: "Email", type: "email", readOnly: true, section: "User", showInList: true },
      { name: "title", label: "Title", type: "text", readOnly: true, section: "User" },
      { name: "role", label: "Role", type: "text", readOnly: true, section: "User", showInList: true },
      { name: "is_active", label: "Active", type: "boolean", readOnly: true, section: "User", showInList: true },
    ],
  },
};

// Objects whose delete flags `is_deleted` instead of removing the row, so a
// record can be restored from Settings → Maintenance. Lists, related lists and
// lookups all filter these out.
export const SOFT_DELETE_OBJECTS = new Set([
  "leads",
  "accounts",
  "contacts",
  "opportunities",
  "projects",
  "tasks",
  "time_entries",
  "invoices",
  "recurring_invoices",
  "quotes",
  "monthly_summaries",
  "services",
]);

export const NAV_OBJECTS = [
  "leads",
  "accounts",
  "contacts",
  "opportunities",
  "projects",
  "tasks",
  "time_entries",
  "invoices",
  "recurring_invoices",
  "quotes",
  "monthly_summaries",
  "services",
];

/**
 * The spine of the workspace: time is logged against a project and a task,
 * rolls up into a monthly summary for an account, and is billed on an
 * invoice. Switching any of these off would not hide a feature, it would
 * break the ones left on — so Settings → Objects locks them.
 */
export const CORE_OBJECTS: ReadonlySet<string> = new Set([
  "accounts",
  "projects",
  "tasks",
  "time_entries",
  "monthly_summaries",
  "invoices",
]);

/** Objects an admin may switch off: everything in the nav that is not core. */
export const SWITCHABLE_OBJECTS: readonly string[] = NAV_OBJECTS.filter(
  (o) => !CORE_OBJECTS.has(o),
);

export function getObject(name: string): ObjectDef | undefined {
  return OBJECTS[name];
}

export function recordTitle(def: ObjectDef, record: Record<string, unknown>): string {
  const parts = def.titleFields
    .map((f) => (record[f] != null ? String(record[f]) : ""))
    .filter(Boolean);
  const title = parts.join(" ").trim();
  return title || def.singular;
}

// Badge tone mapping for picklist values
export function badgeTone(value: string): "mint" | "neutral" | "warn" | "danger" {
  const mint = ["active", "customer", "qualified", "closed_won", "done", "completed", "paid", "hot", "in_progress", "accepted"];
  const danger = ["churned", "closed_lost", "unqualified", "blocked", "overdue", "cancelled", "urgent", "declined"];
  const warn = ["on_hold", "negotiation", "in_review", "warm", "high", "sent", "contacted", "expired"];
  if (mint.includes(value)) return "mint";
  if (danger.includes(value)) return "danger";
  if (warn.includes(value)) return "warn";
  return "neutral";
}

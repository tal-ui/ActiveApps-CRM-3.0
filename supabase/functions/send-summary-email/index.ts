// send-summary-email — emails a client the month's paperwork: the hours
// breakdown the CRM renders, and the legal tax document Morning issued
// (Morning is the current name of Green Invoice, חשבונית ירוקה).
//
// It also answers two read-only questions about Morning for the browser, which
// never holds the API key: which documents exist, and what is this one's PDF.
//
// Deploy with verify_jwt = true. Beyond that this function checks the caller is
// an admin: issuing a document to yourself is one thing, mailing a client on
// the company's behalf is another.
//
// The subject and body arrive already rendered from the browser, so what the
// sender read in the modal is exactly what the client receives — there is no
// second rendering that could disagree.
//
// The Gmail app password lives only here, in integrations.config (key =
// "email_smtp"). The browser writes it and never reads it back.
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@^9";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const API_BASE = "https://api.greeninvoice.co.il/api/v1";
/** Logging in moved to its own address; everything else stayed on API_BASE. */
const LOGIN_URL = "https://api.morning.co/idp/v1/oauth/token";
/** חשבונית מס, a tax invoice. */
const DOC_TAX_INVOICE = 305;
const PROVIDER_TIMEOUT_MS = 15_000;
/** Gmail refuses anything past 25 MB, and does it opaquely. Stop earlier. */
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

type Row = Record<string, unknown>;

function truncate(s: unknown, n: number): string {
  const v = String(s ?? "");
  return v.length > n ? v.slice(0, n) : v;
}

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanAddresses(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [
    ...new Set(
      v.map((a) => str(a).trim()).filter((a) => a && EMAIL_RE.test(a)),
    ),
  ];
}

interface SendRequest {
  /** Verify the SMTP credentials. Sends nothing unless testTo is given. */
  test?: boolean;
  testTo?: string;
  /** Do everything except hand the message to Gmail. */
  dryRun?: boolean;
  /**
   * Send the finished email to the caller's own address and nobody else. It
   * leaves no trace: not in the email log, and not on the month.
   */
  testCopy?: boolean;
  /** List documents that exist at Morning. Reads only. */
  listDocuments?: {
    types?: number[];
    fromDate?: string; // YYYY-MM-DD
    toDate?: string;
  };
  /** Fetch and store the PDF of an invoice's Morning document. */
  fetchPdf?: { invoiceId?: string };
  summaryId?: string;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject?: string;
  body?: string;
  hoursPdfBase64?: string;
  hoursPdfFilename?: string;
  /** Escape hatch: a tax PDF downloaded by hand from the provider's web UI. */
  taxPdfBase64?: string;
}

interface SmtpConfig {
  username: string;
  app_password: string;
  from_name: string;
  from_address: string;
  reply_to: string;
  default_bcc: string;
}

/* ---------------------------------------------------------------------------
 * Credentials
 * ------------------------------------------------------------------------- */

async function getSmtpConfig(): Promise<SmtpConfig | null> {
  const { data } = await supabase
    .from("integrations")
    .select("connected, config")
    .eq("key", "email_smtp")
    .maybeSingle();
  if (!data || data.connected !== true) return null;
  const cfg = (data.config ?? {}) as Row;
  const username = str(cfg.username).trim();
  const password = str(cfg.app_password);
  if (!username || !password) return null;
  const from = str(cfg.from_address).trim() || username;
  return {
    username,
    app_password: password,
    from_name: str(cfg.from_name).trim(),
    from_address: from,
    reply_to: str(cfg.reply_to).trim() || from,
    default_bcc: str(cfg.default_bcc).trim(),
  };
}

interface ProviderFailure {
  status: number;
  error: string;
  detail?: string;
}

type Login = { token: string } | { failure: ProviderFailure };

/**
 * Exchange the stored API key for an access token (valid one hour, so one per
 * request). Each way this can fail needs something different from the user, so
 * each gets its own code. Neither the key nor the token is ever logged or
 * returned; `detail` carries only Morning's own error name.
 */
async function morningLogin(): Promise<Login> {
  const { data } = await supabase
    .from("integrations")
    .select("connected, config")
    .eq("key", "green_invoice")
    .maybeSingle();
  const cfg = (data?.config ?? {}) as Row;
  const id = str(cfg.api_key_id);
  const secret = str(cfg.api_secret);
  if (!data || data.connected !== true || !id || !secret) {
    return { failure: { status: 400, error: "not_configured" } };
  }
  let res: Response;
  let body: Row = {};
  try {
    res = await fetch(LOGIN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "client_credentials",
        client_id: id,
        client_secret: secret,
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    body = (await res.json().catch(() => ({}))) as Row;
  } catch {
    return { failure: { status: 502, error: "morning_unreachable" } };
  }
  const token = str(body.accessToken);
  if (res.ok && token) return { token };
  const reason = truncate(body.error, 60);
  switch (reason) {
    case "invalid_client":
      return { failure: { status: 401, error: "invalid_key" } };
    case "invalid_grant":
      return { failure: { status: 401, error: "key_expired" } };
    case "unauthorized_client":
      return { failure: { status: 403, error: "no_api_access" } };
  }
  if (res.status >= 500 || res.status === 429) {
    return { failure: { status: 502, error: "morning_unreachable" } };
  }
  return {
    failure: {
      status: 502,
      error: "morning_login_failed",
      detail: `Morning refused the login (HTTP ${res.status}${reason ? `, ${reason}` : ""}).`,
    },
  };
}

function failed(f: ProviderFailure): Response {
  return json(f.status, {
    error: f.error,
    ...(f.detail ? { detail: f.detail } : {}),
  });
}

/* ---------------------------------------------------------------------------
 * Reading Morning's documents
 * ------------------------------------------------------------------------- */

const MAX_PAGES = 50;

/** Every document matching the filter, across all result pages. */
async function searchDocuments(
  token: string,
  filter: Row,
): Promise<
  { items: Row[]; complete: boolean } | { failure: ProviderFailure }
> {
  const found = new Map<string, Row>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    let body: Row;
    try {
      const res = await fetch(`${API_BASE}/documents/search`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ...filter, page, pageSize: 100 }),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
      if (!res.ok) {
        return {
          failure: {
            status: 502,
            error: "morning_search_failed",
            detail: `Morning could not list documents (HTTP ${res.status}).`,
          },
        };
      }
      body = (await res.json()) as Row;
    } catch {
      return { failure: { status: 502, error: "morning_unreachable" } };
    }
    const items = (body.items ?? []) as Row[];
    for (const d of items) found.set(str(d.id), d);
    // `pages` is counted with the page size Morning actually used, which may be
    // smaller than the one asked for.
    if (items.length === 0 || page >= Number(body.pages ?? 1)) {
      return { items: [...found.values()], complete: true };
    }
  }
  return { items: [...found.values()], complete: false };
}

const agorot = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** A document in the CRM's own terms: net before VAT, VAT as a percentage. */
function describeDocument(d: Row): Row {
  const total = Number(d.amount ?? 0) || 0;
  const vat = Number(d.vat ?? 0) || 0;
  // Morning writes 18% as 0.18. An exempt document can still carry the rate.
  const rate = Number(d.vatRate ?? 0) || 0;
  const client = (d.client ?? {}) as Row;
  const data = (d.data ?? {}) as Row;
  return {
    id: str(d.id),
    type: Number(d.type ?? 0),
    number: str(d.number),
    date: str(d.documentDate),
    status: d.status == null ? null : Number(d.status),
    clientId: str(client.id),
    clientName: str(client.name),
    currency: str(d.currency) || "ILS",
    net: agorot(total - vat),
    vatRate: vat === 0 ? 0 : agorot(rate < 1 ? rate * 100 : rate),
    vat: agorot(vat),
    total: agorot(total),
    allocationNumber:
      str(data.taxAuthorityConfirmationNumber) || str(d.allocationNumber) || null,
  };
}

/* ---------------------------------------------------------------------------
 * Retrieving the issued document's PDF
 *
 * The client's email carries the legal document itself, so we need its bytes,
 * not a link. Checked against this account's real documents: download/links
 * answers with { he, origin }, and those signed links serve the PDF with no
 * auth header. The others are fallbacks, ordered by trustworthiness. Each
 * attempt is logged, because that is what makes a failure diagnosable in one
 * pass.
 * ------------------------------------------------------------------------- */

/**
 * An HTML login or error page served with 200 OK is the realistic failure
 * mode. Emailing that to a client named "Tax-Invoice-12345.pdf" is far worse
 * than failing, so nothing is trusted until it actually looks like a PDF.
 */
function looksLikePdf(bytes: Uint8Array): boolean {
  if (bytes.length < 1024) return false;
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function documentUrl(doc: Row): string {
  const url = doc.url as Row | string | null | undefined;
  if (typeof url === "string") return url;
  const u = (url ?? null) as Row | null;
  return str(u?.origin ?? u?.he ?? u?.en ?? doc.urlOrigin ?? doc.docUrl ?? "");
}

/** A fetchable link out of a download-links response, flat or wrapped. */
function linkFrom(doc: Row | null): string {
  if (!doc) return "";
  const links = (doc.links ?? doc) as Row;
  return str(links.origin ?? links.he ?? links.en ?? "") || documentUrl(doc);
}

async function giGet(token: string, path: string): Promise<Row | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return (await res.json()) as Row;
  } catch {
    return null;
  }
}

async function getPdfFromUrl(
  url: string,
  attempts: string[],
  label: string,
): Promise<Uint8Array | null> {
  try {
    // No Authorization header — these are signed links, and sending a bearer
    // token to a redirect target would leak it.
    const res = await fetch(url, {
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!res.ok) {
      attempts.push(`${label} -> HTTP ${res.status}`);
      return null;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!looksLikePdf(bytes)) {
      attempts.push(
        `${label} -> ${bytes.length}B of ${res.headers.get("content-type") ?? "unknown"}, not a PDF`,
      );
      return null;
    }
    attempts.push(`${label} -> ok (${bytes.length}B)`);
    return bytes;
  } catch (e) {
    attempts.push(`${label} -> ${truncate((e as Error)?.message, 120)}`);
    return null;
  }
}

/**
 * Recover a tax invoice's document id from its number, for invoices typed in by
 * hand. Only an exact match counts: taking the nearest result instead would put
 * another client's invoice in this client's email.
 */
async function findDocumentId(token: string, number: string): Promise<string> {
  if (!/^\d+$/.test(number)) return "";
  const res = await searchDocuments(token, {
    number: Number(number),
    type: [DOC_TAX_INVOICE],
  });
  if ("failure" in res) return "";
  const hits = res.items.filter(
    (d) => str(d.number) === number && Number(d.type) === DOC_TAX_INVOICE,
  );
  return hits.length === 1 ? str(hits[0].id) : "";
}

interface PdfResult {
  bytes?: Uint8Array;
  source?: string;
  attempts: string[];
  /** Why Morning could not be asked, when that is what stopped us. */
  failure?: ProviderFailure;
}

async function fetchTaxPdf(invoice: Row): Promise<PdfResult> {
  const attempts: string[] = [];
  const number = str(invoice.external_doc_number);
  let id = str(invoice.external_doc_id);

  // 0. Already captured. A legal document never changes, so once we hold it a
  //    re-send never depends on the provider being reachable.
  const cached = str(invoice.doc_pdf_path);
  if (cached) {
    const { data } = await supabase.storage.from("attachments").download(cached);
    if (data) {
      const bytes = new Uint8Array(await data.arrayBuffer());
      if (looksLikePdf(bytes)) {
        attempts.push("storage cache -> ok");
        return { bytes, source: "cached", attempts };
      }
    }
    attempts.push("storage cache -> miss");
  }

  // Only now: a stored PDF must keep working when the key does not.
  const login = await morningLogin();
  if ("failure" in login) {
    attempts.push(`login -> ${login.failure.error}`);
    return { attempts, failure: login.failure };
  }
  const token = login.token;

  if (!id && number) {
    id = await findDocumentId(token, number);
    attempts.push(
      id ? `documents/search -> id ${id}` : "documents/search -> no match",
    );
  }

  if (id) {
    const links = await giGet(token, `/documents/${id}/download/links`);
    const linkUrl = linkFrom(links);
    if (linkUrl) {
      const bytes = await getPdfFromUrl(linkUrl, attempts, "download/links");
      if (bytes) return { bytes, source: "download_links", attempts };
    } else {
      attempts.push("download/links -> no url in response");
    }

    const doc = await giGet(token, `/documents/${id}`);
    const url = documentUrl(doc ?? {});
    if (url) {
      const bytes = await getPdfFromUrl(url, attempts, "GET /documents/{id}");
      if (bytes) return { bytes, source: "document_url", attempts };
    } else {
      attempts.push("GET /documents/{id} -> no url in response");
    }
  } else {
    attempts.push("no document id - id strategies skipped");
  }

  const stored = str(invoice.external_doc_url);
  if (stored) {
    const bytes = await getPdfFromUrl(stored, attempts, "external_doc_url");
    if (bytes) return { bytes, source: "stored_url", attempts };
  }

  // The raw issue response may already hold the PDF the way preview does.
  // Costs no network call, and it is the one strategy that cannot be defeated
  // by a wrong guess about endpoints.
  const raw = (invoice.provider_response ?? {}) as Row;
  for (const key of ["file", "pdf", "document"]) {
    const b64 = str(raw[key]);
    if (b64.length > 1000) {
      try {
        const bytes = base64ToBytes(b64);
        if (looksLikePdf(bytes)) {
          attempts.push(`provider_response.${key} -> ok (${bytes.length}B)`);
          return { bytes, source: `provider_response.${key}`, attempts };
        }
      } catch {
        /* not base64 */
      }
    }
  }
  attempts.push("provider_response -> no embedded PDF");

  return { attempts };
}

async function cacheTaxPdf(
  invoiceId: string,
  number: string,
  bytes: Uint8Array,
): Promise<boolean> {
  const safe = (number || "tax-document").replace(/[^\w.-]+/g, "_");
  const path = `invoices/${invoiceId}/${safe}.pdf`;
  const { error } = await supabase.storage
    .from("attachments")
    .upload(path, bytes, { contentType: "application/pdf", upsert: true });
  if (error) return false;
  const { error: saveError } = await supabase
    .from("invoices")
    .update({ doc_pdf_path: path, doc_pdf_fetched_at: Date.now() })
    .eq("id", invoiceId);
  return !saveError;
}

/* ---------------------------------------------------------------------------
 * Transport
 * ------------------------------------------------------------------------- */

const INVOICE_PDF_COLUMNS =
  "id, invoice_number, external_doc_id, external_doc_number, external_doc_url, doc_pdf_path, provider_response";

interface Attachment {
  filename: string;
  content: string; // base64
  bytes: number;
  source: string;
}

function makeTransport(cfg: SmtpConfig) {
  // Built per invocation and closed in a finally: edge isolates are reused,
  // and a hoisted transport surfaces its dead socket as a baffling ECONNRESET
  // on the second send only.
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true, // 465 is implicit TLS
    auth: { user: cfg.username, pass: cfg.app_password },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

function isAuthFailure(message: string): boolean {
  return /535|534|5\.7\.8|5\.7\.9|invalid login|username and password/i.test(
    message,
  );
}

/* ---------------------------------------------------------------------------
 * Handler
 * ------------------------------------------------------------------------- */

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = (await req.json()) as SendRequest;

    // Mailing a client is more consequential than issuing a document to
    // yourself, so this function checks the role rather than trusting any
    // authenticated session.
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    const { data: userData } = await supabase.auth.getUser(jwt);
    const userId = userData?.user?.id ?? "";
    if (!userId) return json(401, { error: "unauthorized" });
    // profiles.id is the CRM's own id, NOT the auth user id — the two differ,
    // and auth_user_id is the join. Matching on id would 403 everybody.
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, role, email, full_name")
      .eq("auth_user_id", userId)
      .maybeSingle();
    const role = str((profile as Row | null)?.role);
    if (role !== "admin") return json(403, { error: "forbidden" });
    const actorEmail = str((profile as Row | null)?.email);
    const actorId = str((profile as Row | null)?.id);

    // Both questions for Morning come ahead of the SMTP check: they send no
    // mail, so they must work before an app password exists.
    if (body.listDocuments) {
      const q = body.listDocuments;
      const day = /^\d{4}-\d{2}-\d{2}$/;
      const types = Array.isArray(q.types) ? q.types : [DOC_TAX_INVOICE];
      if (
        types.some((t) => !Number.isInteger(t)) ||
        (q.fromDate && !day.test(q.fromDate)) ||
        (q.toDate && !day.test(q.toDate))
      ) {
        return json(400, { error: "bad_request" });
      }
      const login = await morningLogin();
      if ("failure" in login) return failed(login.failure);
      const res = await searchDocuments(login.token, {
        type: types,
        ...(q.fromDate ? { fromDate: q.fromDate } : {}),
        ...(q.toDate ? { toDate: q.toDate } : {}),
      });
      if ("failure" in res) return failed(res.failure);
      const documents = res.items
        .map(describeDocument)
        .sort(
          (a, b) =>
            str(b.date).localeCompare(str(a.date)) ||
            Number(b.number) - Number(a.number),
        );
      return json(200, { ok: true, documents, complete: res.complete });
    }

    if (body.fetchPdf) {
      const invoiceId = str(body.fetchPdf.invoiceId);
      if (!invoiceId) return json(400, { error: "bad_request" });
      const { data: row } = await supabase
        .from("invoices")
        .select(INVOICE_PDF_COLUMNS)
        .eq("id", invoiceId)
        .eq("is_deleted", false)
        .maybeSingle();
      if (!row) return json(404, { error: "not_found" });
      const target = row as Row;
      if (!str(target.external_doc_number)) {
        return json(409, { error: "not_issued" });
      }
      const found = await fetchTaxPdf(target);
      if (!found.bytes) {
        return found.failure
          ? failed(found.failure)
          : json(502, {
            error: "tax_pdf_unavailable",
            detail: found.attempts.join("; "),
          });
      }
      if (
        found.source !== "cached" &&
        !(await cacheTaxPdf(
          invoiceId,
          str(target.external_doc_number),
          found.bytes,
        ))
      ) {
        return json(500, {
          error: "pdf_not_stored",
          detail: "The PDF was found but could not be stored. Try again.",
        });
      }
      return json(200, { ok: true, source: found.source });
    }

    // Nullable on purpose: a dry run resolves attachments and sends nothing,
    // so it has to work before an app password exists — otherwise the modal
    // cannot tell you whether the documents are retrievable until you have
    // already set up Gmail.
    const cfg = await getSmtpConfig();

    // Credential check. With no testTo this performs EHLO + AUTH + QUIT and
    // sends nothing at all.
    if (body.test === true) {
      if (!cfg) return json(400, { error: "smtp_not_configured" });
      const transport = makeTransport(cfg);
      try {
        await transport.verify();
        const testTo = str(body.testTo).trim();
        if (!testTo) return json(200, { ok: true, verified: true });
        // A test message may only go to the sender themselves or their own
        // domain — never to a client, however the caller phrases it.
        const domain = cfg.from_address.split("@")[1] ?? "";
        const allowed =
          testTo === actorEmail ||
          testTo === cfg.from_address ||
          (!!domain && testTo.endsWith(`@${domain}`));
        if (!EMAIL_RE.test(testTo) || !allowed) {
          return json(422, {
            error: "test_recipient_refused",
            detail:
              "A test message can only be sent to your own address or your own domain.",
          });
        }
        const info = await transport.sendMail({
          from: `"${cfg.from_name || cfg.username}" <${cfg.from_address}>`,
          to: [testTo],
          replyTo: cfg.reply_to,
          subject: "ActiveApps CRM — email test",
          text:
            "This is a test message from ActiveApps CRM.\n\n" +
            "If you are reading it, the Gmail app password works and client " +
            "invoice emails will send from this address.",
        });
        return json(200, {
          ok: true,
          verified: true,
          sentTo: testTo,
          messageId: str((info as Row).messageId),
        });
      } catch (e) {
        const detail = truncate((e as Error)?.message ?? String(e), 500);
        if (isAuthFailure(detail)) return json(401, { error: "smtp_invalid_key" });
        return json(502, { error: "smtp_failed", detail });
      } finally {
        transport.close();
      }
    }

    /* ---- a real send ---- */

    const summaryId = str(body.summaryId);
    const subject = str(body.subject).trim();
    const emailBody = str(body.body);
    if (!summaryId || !subject || !emailBody) {
      return json(400, { error: "bad_request" });
    }

    // A test copy is the real email with the real attachments, addressed to the
    // sender alone. Whatever recipients came along are dropped, not filtered.
    const testCopy = body.testCopy === true;
    if (testCopy && !EMAIL_RE.test(actorEmail)) {
      return json(422, { error: "no_own_address" });
    }
    const to = testCopy ? [actorEmail] : cleanAddresses(body.to);
    const cc = testCopy ? [] : cleanAddresses(body.cc);
    const bcc = testCopy ? [] : cleanAddresses(body.bcc);
    if (!testCopy && cfg?.default_bcc && !bcc.includes(cfg.default_bcc)) {
      // Gmail does not file SMTP submissions in Sent, so this copy is both the
      // archive and the human-checkable proof the message really went.
      bcc.push(cfg.default_bcc);
    }
    // A dry run only asks whether the attachments resolve, which has nothing to
    // do with whether an address has been typed yet.
    if (to.length === 0 && body.dryRun !== true) {
      return json(422, { error: "no_recipients" });
    }

    const { data: summary } = await supabase
      .from("monthly_summaries")
      .select("id, name, account_id")
      .eq("id", summaryId)
      .maybeSingle();
    if (!summary) return json(404, { error: "not_found" });

    const { data: invoice } = await supabase
      .from("invoices")
      .select(INVOICE_PDF_COLUMNS)
      .eq("monthly_summary_id", summaryId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!invoice) return json(404, { error: "not_found" });

    const inv = invoice as Row;
    const docNumber = str(inv.external_doc_number);
    if (!docNumber && !body.taxPdfBase64) {
      return json(409, { error: "not_issued" });
    }

    const attachments: Attachment[] = [];
    const attemptLog: string[] = [];

    const hoursB64 = str(body.hoursPdfBase64);
    if (hoursB64) {
      attachments.push({
        filename: str(body.hoursPdfFilename) || "Monthly-Hours.pdf",
        content: hoursB64,
        bytes: Math.floor((hoursB64.length * 3) / 4),
        source: "crm",
      });
    }

    // The tax document, in order of trustworthiness.
    const manual = str(body.taxPdfBase64);
    if (manual) {
      const bytes = base64ToBytes(manual);
      if (!looksLikePdf(bytes)) {
        return json(422, {
          error: "bad_attachment",
          detail: "The uploaded file is not a PDF.",
        });
      }
      attachments.push({
        filename: `Tax-Invoice-${docNumber || "document"}.pdf`,
        content: manual,
        bytes: bytes.length,
        source: "manual_upload",
      });
    } else {
      const found = await fetchTaxPdf(inv);
      attemptLog.push(...found.attempts);
      if (!found.bytes) {
        return found.failure
          ? failed(found.failure)
          : json(502, {
            error: "tax_pdf_unavailable",
            detail: found.attempts.join("; "),
          });
      }
      if (found.source !== "cached") {
        await cacheTaxPdf(str(inv.id), docNumber, found.bytes);
      }
      attachments.push({
        filename: `Tax-Invoice-${docNumber}.pdf`,
        content: bytesToBase64(found.bytes),
        bytes: found.bytes.length,
        source: str(found.source),
      });
    }

    const totalBytes = attachments.reduce((s, a) => s + a.bytes, 0);
    if (totalBytes > MAX_ATTACHMENT_BYTES) {
      return json(413, {
        error: "too_large",
        detail: `${(totalBytes / 1024 / 1024).toFixed(1)} MB of attachments; the limit is 15 MB.`,
      });
    }

    const manifest = attachments.map((a) => ({
      name: a.filename,
      bytes: a.bytes,
      source: a.source,
    }));

    if (body.dryRun === true) {
      // Everything except transport — this is what lets the modal prove both
      // attachments resolve before it enables Send.
      return json(200, {
        ok: true,
        dryRun: true,
        smtpConfigured: !!cfg,
        to,
        cc,
        bcc,
        attachments: manifest,
        attempts: attemptLog,
      });
    }

    if (!cfg) return json(400, { error: "smtp_not_configured" });
    const transport = makeTransport(cfg);
    let messageId = "";
    let sendError = "";
    try {
      const info = await transport.sendMail({
        from: `"${cfg.from_name || cfg.username}" <${cfg.from_address}>`,
        to,
        cc: cc.length ? cc : undefined,
        bcc: bcc.length ? bcc : undefined,
        replyTo: cfg.reply_to,
        subject,
        // Plain text only. The template is plain text; an HTML alternative is
        // a second thing that can disagree with the first.
        text: emailBody,
        attachments: attachments.map((a) => ({
          filename: a.filename,
          content: a.content,
          encoding: "base64",
          contentType: "application/pdf",
        })),
      });
      messageId = str((info as Row).messageId);
    } catch (e) {
      sendError = truncate((e as Error)?.message ?? String(e), 500);
    } finally {
      transport.close();
    }

    if (testCopy) {
      if (!sendError) {
        return json(200, {
          ok: true,
          testCopy: true,
          messageId,
          to,
          attachments: manifest,
        });
      }
      return isAuthFailure(sendError)
        ? json(401, { error: "smtp_invalid_key", detail: sendError })
        : json(502, { error: "smtp_failed", detail: sendError });
    }

    // Logged on both outcomes, with the service role, so a browser that dies
    // mid-request still leaves the record. A failed row carrying the retrieval
    // log is what makes the unverified provider path debuggable in production.
    const { data: logRow } = await supabase
      .from("email_log")
      .insert({
        entity_type: "monthly_summary",
        entity_id: summaryId,
        invoice_id: str(inv.id),
        account_id: str((summary as Row).account_id),
        to_addresses: to,
        cc_addresses: cc,
        bcc_addresses: bcc,
        subject,
        body: emailBody,
        attachments: manifest.map((a) => a.name),
        attachment_meta: manifest,
        status: sendError ? "failed" : "sent",
        error: sendError
          ? [sendError, ...attemptLog].join(" | ")
          : null,
        provider_message_id: messageId || null,
        sent_by_id: actorId || userId,
        sent_by_email: actorEmail || null,
        sent_at: Date.now(),
      })
      .select("id")
      .single();

    if (sendError) {
      if (isAuthFailure(sendError)) {
        return json(401, { error: "smtp_invalid_key", detail: sendError });
      }
      return json(502, { error: "smtp_failed", detail: sendError });
    }

    await supabase
      .from("monthly_summaries")
      .update({ emailed_at: Date.now(), updated_at: Date.now() })
      .eq("id", summaryId);

    return json(200, {
      ok: true,
      messageId,
      logId: str((logRow as Row | null)?.id),
      to,
      cc,
      bcc,
      attachments: manifest,
    });
  } catch (e) {
    return json(500, {
      error: "unexpected",
      detail: truncate((e as Error)?.message ?? String(e), 500),
    });
  }
});

// Turns an edge-function error envelope into something worth reading.
//
// Lifted out of InvoiceActions once send-summary-email became a second caller:
// two copies of this decoder would drift, and the half that drifted would be
// the one showing a user why their invoice email didn't go out.
import { FunctionsHttpError } from "@supabase/supabase-js";

const MESSAGES: Record<string, string> = {
  not_configured:
    "Morning isn't connected yet. Add its API key in Settings → Tax Invoicing.",
  invalid_key:
    "Morning rejected the API key. Create a new one in Morning and save it in Settings → Tax Invoicing.",
  key_expired:
    "Morning's API key has expired or was revoked. Create a new one in Morning and save it in Settings → Tax Invoicing.",
  no_api_access:
    "Your Morning plan doesn't include API access, so the CRM can't read your documents. You can still type the invoice in and add its PDF.",
  morning_unreachable:
    "Morning isn't answering right now. Try again in a few minutes.",
  tax_pdf_unavailable:
    "Morning has the invoice but not a PDF the CRM could open. Download it in Morning and add it by hand.",
  issuing_off:
    "Tax invoices are issued in Morning, not from the CRM.",
  no_own_address:
    "Your profile has no email address, so there is nowhere to send the test copy.",
  smtp_not_configured:
    "Email sending isn't set up yet — add the Gmail app password in Settings → Email.",
  smtp_invalid_key:
    "Gmail rejected the app password. Regenerate it in your Google account and save it again in Settings → Email.",
  not_issued:
    "This invoice has no tax document yet. Issue it in Morning first.",
  no_recipients: "Add at least one valid recipient address.",
  too_large:
    "The attachments are too large to email. Gmail refuses anything over 25 MB.",
  forbidden: "Only admins can email clients.",
};

export async function describeFunctionError(e: unknown): Promise<string> {
  if (e instanceof FunctionsHttpError) {
    let body: { error?: string; detail?: string } | null = null;
    try {
      body = (await e.context.json()) as { error?: string; detail?: string };
    } catch {
      /* error body wasn't JSON */
    }
    if (body?.error && MESSAGES[body.error]) return MESSAGES[body.error];
    if (body?.detail) {
      // Provider errors arrive as a JSON string; surface the message alone.
      try {
        const inner = JSON.parse(body.detail) as { errorMessage?: string };
        if (inner?.errorMessage) return `Morning: ${inner.errorMessage}`;
      } catch {
        /* not nested JSON — show it as-is */
      }
      return body.detail;
    }
    return e.message;
  }
  return String((e as Error)?.message ?? e);
}

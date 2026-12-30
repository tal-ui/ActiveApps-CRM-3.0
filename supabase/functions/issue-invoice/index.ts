// issue-invoice — switched off. Tax invoices are issued in Morning itself, and
// the CRM links them afterwards (see send-summary-email's listDocuments).
//
// The function stays deployed only to answer: older installed app versions
// still have Preview and Issue buttons that call it, and it used to accept any
// signed-in caller. The code that built and issued documents is in this file's
// git history, before December 2026.
const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  return new Response(
    JSON.stringify({
      error: "issuing_off",
      detail:
        "Tax invoices are issued in Morning. Issue it there, then link it to the month in the CRM.",
    }),
    {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    },
  );
});

// App Store screenshots, rendered from the web app at the exact sizes App
// Store Connect accepts: iPhone 6.9" (1320×2868) and iPad 13" (2064×2752).
// The iOS app is this same web bundle inside a WKWebView, so a Chromium
// render at the device's CSS viewport and scale is the app as shipped, minus
// the status bar (which Apple does not require in screenshots).
//
// The workspace holds live client data, so every account, contact and lead
// name — and every email address — is replaced with a fictional one in the
// DOM before each capture. Review the output before uploading it anyway.
//
//   SCREENSHOT_EMAIL=… SCREENSHOT_PASSWORD=… npm run screenshots:appstore
//
// Options (environment):
//   BASE_URL          app to capture (default http://127.0.0.1:4173, `vite preview`)
//   OUT_DIR           default docs/app-store/screenshots
//   SCREENSHOT_RELAY  set to 1 in a sandbox whose browser cannot reach Supabase;
//                     API calls are then relayed through Node.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:4173";
const OUT = process.env.OUT_DIR ?? "docs/app-store/screenshots";
const EMAIL = process.env.SCREENSHOT_EMAIL;
const PASS = process.env.SCREENSHOT_PASSWORD;
const RELAY = process.env.SCREENSHOT_RELAY === "1";
const SUPA = "https://ndzvqldluzfstowhhkvd.supabase.co";
const ANON =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5kenZxbGRsdXpmc3Rvd2hoa3ZkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ2OTkxMTMsImV4cCI6MjA5MDI3NTExM30.YSNvdwoE9Qo_QnHzXf4HrmC8b4hLOagfBDPhy8DILhk";
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? (fs.existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);

if (!EMAIL || !PASS) {
  console.error("Set SCREENSHOT_EMAIL and SCREENSHOT_PASSWORD (a member of the workspace).");
  process.exit(2);
}

// Apple's accepted sizes. Viewport × scale must land exactly on these.
const DEVICES = {
  "iphone-6.9": { viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, want: [1320, 2868] },
  "ipad-13": { viewport: { width: 1032, height: 1376 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, want: [2064, 2752] },
};

// A Kanban board is columns, and a phone shows one; the phone set uses the
// task list instead.
const SCENES = [
  ["01-dashboard", "/"],
  ["02-tasks", { "iphone-6.9": "/tasks", "ipad-13": "/tasks/board" }],
  ["03-account", "@account"],
  ["04-time-tracking", "/time_entries"],
  ["05-financial", "/financial"],
  ["06-monthly-summary", "@summary"],
];

const FICTION = ["Northwind Traders", "Contoso", "Fabrikam", "Lumen Studio", "Tailspin Toys", "Wide World Importers", "Adventure Works", "Blue Yonder Airlines", "Proseware", "Litware", "Coho Winery", "Alpine Ski House"];
const PEOPLE = ["Dana Levi", "Noa Cohen", "Omer Katz", "Maya Peretz", "Yael Mizrahi", "Eitan Bar", "Tamar Friedman", "Ido Shapira"];

/* ---------- names to hide, from the database, as the same user ---------- */
const db = createClient(SUPA, ANON, { auth: { persistSession: false } });
{
  const { error } = await db.auth.signInWithPassword({ email: EMAIL, password: PASS });
  if (error) { console.error("sign-in failed:", error.message); process.exit(2); }
}
const [{ data: accounts }, { data: contacts }, { data: leads }, { data: profiles }] = await Promise.all([
  db.from("accounts").select("id, name").limit(500),
  db.from("contacts").select("first_name, last_name").limit(500),
  db.from("leads").select("first_name, last_name, company").limit(500),
  db.from("profiles").select("full_name").limit(100),
]);
const mask = new Map();
let fi = 0, pi = 0;
const company = () => FICTION[fi++ % FICTION.length];
const person = () => PEOPLE[pi++ % PEOPLE.length];
for (const a of accounts ?? []) if (a.name) mask.set(a.name, company());
for (const l of leads ?? []) if (l.company && !mask.has(l.company)) mask.set(l.company, company());
for (const c of [...(contacts ?? []), ...(leads ?? [])]) {
  const full = [c.first_name, c.last_name].filter(Boolean).join(" ");
  if (full && !mask.has(full)) mask.set(full, person());
}
for (const p of profiles ?? []) {
  if (!p.full_name || mask.has(p.full_name)) continue;
  const fake = person();
  mask.set(p.full_name, fake);
  // The dashboard greets by first name.
  const first = p.full_name.split(/\s+/)[0];
  if (first && first.length >= 3 && !mask.has(first)) mask.set(first, fake.split(" ")[0]);
}
// A distinctive first word of a company name often stands alone in project
// and task names ("Campaign Setup - Kodem").
for (const [real, fake] of [...mask]) {
  const first = real.split(/\s+/)[0];
  if (first && first.length >= 4 && !mask.has(first) && !/^(the|ltd|inc|llc)$/i.test(first)) mask.set(first, fake.split(" ")[0]);
}
// Longest first, so "Kodem Security" is replaced before "Kodem".
const MASK = [...mask].sort((a, b) => b[0].length - a[0].length);
const firstAccountId = accounts?.[0]?.id;
const { data: summaries } = await db.from("monthly_summaries").select("id").order("created_at", { ascending: false }).limit(1);
const firstSummaryId = summaries?.[0]?.id;

/* ---------- browser ---------- */
const relay = async (route) => {
  const req = route.request(); const headers = { ...req.headers() };
  for (const h of ["host", "origin", "referer", "accept-encoding", "content-length"]) delete headers[h];
  try {
    const res = await fetch(req.url(), { method: req.method(), headers, body: ["GET", "HEAD"].includes(req.method()) ? undefined : (req.postDataBuffer() ?? undefined) });
    const body = Buffer.from(await res.arrayBuffer()); const out = {};
    res.headers.forEach((v, k) => { if (!["content-encoding", "content-length", "transfer-encoding"].includes(k)) out[k] = v; });
    out["access-control-expose-headers"] = "*";
    await route.fulfill({ status: res.status, headers: out, body });
  } catch (e) { await route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ relay_error: String(e) }) }); }
};

const jpegSize = (buf) => {
  // Walk the JPEG markers to the first SOF and read its dimensions.
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return [0, 0];
};

const browser = await chromium.launch({ executablePath: CHROMIUM, args: ["--no-sandbox"] });
let failures = 0;
const written = [];
for (const [device, cfg] of Object.entries(DEVICES)) {
  const dir = path.join(OUT, device);
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: cfg.viewport, deviceScaleFactor: cfg.deviceScaleFactor, isMobile: cfg.isMobile, hasTouch: cfg.hasTouch, reducedMotion: "reduce", locale: "en-US" });
  if (RELAY) {
    await ctx.route(`${SUPA}/**`, relay);
    await ctx.route("https://open.er-api.com/**", relay);
    await ctx.route("https://api.frankfurter.dev/**", relay);
  }
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').fill(EMAIL);
  await page.locator('input[type="password"]').fill(PASS);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !/login/i.test(u.pathname), { timeout: 30000 });

  for (const [name, target] of SCENES) {
    let url = typeof target === "string" ? target : target[device];
    if (target === "@account") url = firstAccountId ? `/accounts/${firstAccountId}` : "/accounts";
    if (target === "@summary") url = firstSummaryId ? `/monthly_summaries/${firstSummaryId}` : "/monthly_summaries";
    await page.goto(BASE + url, { waitUntil: "domcontentloaded" });
    await page.locator("h1").first().waitFor({ state: "visible", timeout: 20000 }).catch(() => {});
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    // Replace real names and emails in every text node, longest match first.
    await page.evaluate((pairs) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const n of nodes) {
        let t = n.nodeValue ?? "";
        if (!t.trim()) continue;
        for (const [real, fake] of pairs) t = t.split(real).join(fake);
        t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "hello@northwind.example");
        if (t !== n.nodeValue) n.nodeValue = t;
      }
      for (const el of document.querySelectorAll("input, textarea")) {
        for (const [real, fake] of pairs) if (el.value?.includes(real)) el.value = el.value.split(real).join(fake);
      }
    }, MASK);
    await page.waitForTimeout(150);
    const file = path.join(dir, `${name}.jpg`);
    await page.screenshot({ path: file, type: "jpeg", quality: 92, animations: "disabled", caret: "hide" });
    const [w, h] = jpegSize(fs.readFileSync(file));
    const ok = w === cfg.want[0] && h === cfg.want[1];
    if (!ok) failures++;
    written.push(`${ok ? "ok  " : "BAD "} ${file} ${w}×${h}`);
  }
  await ctx.close();
}
await browser.close();
console.log(written.join("\n"));
console.log(failures ? `\n${failures} screenshot(s) have the wrong size` : `\n${written.length} screenshots at the accepted sizes; masked ${MASK.length} names`);
process.exit(failures ? 1 : 0);

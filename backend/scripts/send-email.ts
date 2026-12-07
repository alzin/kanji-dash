// Sends one announcement email, through Resend, to every learner who has not unsubscribed.
//
//   npm run email:send --prefix backend -- --campaign 2027-01-n2 --subject "N2 is here" --html emails/n2.html
//
// Without --send it is a dry run: it reads the recipient list, writes a preview of the first
// email to email-logs/, and sends nothing. Each run re-reads who has opted out, and every
// delivered account is appended to email-logs/<campaign>.log, so running the same campaign
// again (after a crash, or the next day with --max under a daily cap) never emails anyone twice.
//
// --schedule "2027-01-10T09:00:00+09:00" hands every email to Resend now, to be delivered at
// that time (up to 30 days ahead). --cancel cancels the campaign's emails that are still waiting.
//
// Environment (backend/.env): DATABASE_URL, API_PUBLIC_URL (the API origin the unsubscribe link
// points at, e.g. https://kanji-api.nipporia.com), and for --send or --cancel also RESEND_API_KEY.
// EMAIL_FROM and EMAIL_REPLY_TO are optional.
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { sendCampaign } from "../src/application/email-campaign.js";
import { renderEmail, type EmailTemplate } from "../src/domain/email.js";
import { createDatabasePool } from "../src/infrastructure/db/pool.js";
import { PgEmailPreferenceRepository } from "../src/infrastructure/db/repositories.js";

const { values: args } = parseArgs({
  options: {
    campaign: { type: "string" },
    subject: { type: "string" },
    html: { type: "string" },
    text: { type: "string" },
    send: { type: "boolean", default: false },
    schedule: { type: "string" },
    cancel: { type: "boolean", default: false },
    only: { type: "string" },
    max: { type: "string", default: "100000" },
    "per-minute": { type: "string", default: "60" },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const campaign = args.campaign ?? fail("Pass --campaign, a short name such as 2027-01-n2-launch.");
if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(campaign)) fail("--campaign may use only lowercase letters, digits and dashes.");
const RESEND = process.env.RESEND_API_URL || "https://api.resend.com";
const FROM = process.env.EMAIL_FROM || "Kanji Dash <news@updates.nipporia.com>";
const REPLY_TO = process.env.EMAIL_REPLY_TO || "info@nipporia.com";
const logDir = new URL("../email-logs/", import.meta.url);
const logFile = new URL(`${campaign}.log`, logDir);
await mkdir(logDir, { recursive: true });
/** One line per delivered account: "<account id> <Resend email id>". */
const logLines = (await readFile(logFile, "utf8").catch(() => "")).split("\n").map((line) => line.trim()).filter(Boolean);

if (args.cancel) {
  const apiKey = process.env.RESEND_API_KEY ?? fail("Set RESEND_API_KEY.");
  const kept: string[] = [];
  let cancelled = 0;
  for (const line of logLines) {
    const emailId = line.split(" ")[1];
    if (emailId && (await resend(apiKey, "POST", `/emails/${emailId}/cancel`).then(() => true, () => false))) cancelled += 1;
    else kept.push(line);
  }
  await writeFile(logFile, kept.map((line) => `${line}\n`).join(""));
  console.log(`Cancelled ${cancelled} scheduled emails of ${campaign}. ${kept.length} had already been delivered (or could not be cancelled) and stay in the log.`);
  process.exit(0);
}

const subject = args.subject ?? fail("Pass --subject.");
const htmlPath = args.html ?? fail("Pass --html, the path of the email's HTML file.");
const scheduledAt = args.schedule;
if (scheduledAt && /^\d{4}-\d{2}-\d{2}T/.test(scheduledAt)) {
  const at = Date.parse(scheduledAt);
  if (Number.isNaN(at)) fail("--schedule must be a date like 2027-01-10T09:00:00+09:00.");
  if (at < Date.now() + 60_000 || at > Date.now() + 30 * 86_400_000) fail("--schedule must be between one minute and 30 days from now.");
}
const max = Number(args.max), perMinute = Number(args["per-minute"]);
if (!Number.isSafeInteger(max) || max < 1) fail("--max must be a positive whole number.");
if (!(perMinute > 0 && perMinute <= 600)) fail("--per-minute must be between 1 and 600.");
const databaseUrl = process.env.DATABASE_URL ?? fail("Set DATABASE_URL.");
const apiOrigin = process.env.API_PUBLIC_URL ?? fail("Set API_PUBLIC_URL to the API origin the unsubscribe link should use, e.g. https://kanji-api.nipporia.com.");
if (new URL(apiOrigin).protocol !== "https:" && args.send) fail("API_PUBLIC_URL must be HTTPS for real sends: mail providers only accept HTTPS one-click links.");

const html = await readFile(htmlPath, "utf8");
const template: EmailTemplate = { subject, html, text: args.text ? await readFile(args.text, "utf8") : htmlToText(html) };
const alreadySent = new Set(logLines.map((line) => line.split(" ")[0]!));

const pool = createDatabasePool(databaseUrl);
try {
  const everyone = await new PgEmailPreferenceRepository(pool).recipients();
  const recipients = args.only ? everyone.filter((r) => r.email.toLowerCase() === args.only!.toLowerCase()) : everyone;
  if (args.only && !recipients.length) fail(`${args.only} is not an account that receives emails (it does not exist or has unsubscribed).`);
  const optedOut = Number((await pool.query<{ count: string }>("SELECT count(*) FROM users WHERE email_opt_out")).rows[0]!.count);
  const waiting = recipients.filter((r) => !alreadySent.has(r.id));
  console.log(`Campaign ${campaign}: ${recipients.length} can receive it, ${optedOut} unsubscribed and skipped, ${recipients.length - waiting.length} already sent, ${waiting.length} to go.`);
  if (waiting[0]) {
    const preview = renderEmail(template, waiting[0], apiOrigin);
    await writeFile(new URL(`${campaign}.preview.html`, logDir), preview.html);
    console.log(`Preview of the email to ${waiting[0].email}: email-logs/${campaign}.preview.html`);
  }
  if (!args.send) {
    console.log("Dry run: nothing was sent. Add --send to send.");
  } else {
    const apiKey = process.env.RESEND_API_KEY ?? fail("Set RESEND_API_KEY (Resend → API keys).");
    const emailIds = new Map<string, string>();
    const result = await sendCampaign({
      recipients, alreadySent, max, intervalMs: Math.ceil(60_000 / perMinute),
      deliver: async (recipient) => {
        const email = renderEmail(template, recipient, apiOrigin);
        const body = { from: FROM, to: [recipient.email], reply_to: REPLY_TO, subject: email.subject, html: email.html, text: email.text,
          headers: email.headers, tags: [{ name: "campaign", value: campaign }], ...(scheduledAt ? { scheduled_at: scheduledAt } : {}) };
        // The same key on a retry within 24 hours returns the first result instead of sending again.
        const sent = await resend(apiKey, "POST", "/emails", body, `${campaign}/${recipient.id}`);
        emailIds.set(recipient.id, String((sent as { id?: unknown }).id ?? ""));
      },
      record: (recipient) => appendFile(logFile, `${recipient.id} ${emailIds.get(recipient.id) ?? ""}\n`),
    });
    console.log(`${scheduledAt ? `Scheduled for ${scheduledAt}` : "Sent"}: ${result.sent}. ${result.remaining} still to go.`);
    if (scheduledAt && result.sent) console.log(`To call them back before then: npm run email:send --prefix backend -- --campaign ${campaign} --cancel`);
    for (const failure of result.failed) console.log(`  Failed: ${failure.email}: ${failure.reason}`);
    if (result.stoppedEarly) console.log("Stopped after several failures in a row. Check the provider (daily limit? key?), then run the same command again.");
    else if (result.remaining) console.log("Run the same command again (for example tomorrow) to continue where this stopped.");
  }
} finally {
  await pool.end();
}

/** One Resend API call. A 429 (more than 10 requests a second) waits and tries again. */
async function resend(apiKey: string, method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${RESEND}${path}`, {
      method,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json: unknown = await response.json().catch(() => null);
    if (response.ok) return json;
    if (response.status === 429 && attempt < 4) { await new Promise((resolve) => setTimeout(resolve, 1_500 * attempt)); continue; }
    const message = (json as { message?: unknown } | null)?.message;
    throw new Error(`Resend ${response.status}: ${typeof message === "string" ? message : response.statusText}`);
  }
}

/** A plain-text part for clients that do not show HTML. Links keep their address in brackets. */
function htmlToText(source: string): string {
  return source
    .replace(/<(head|style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => `${label.replace(/<[^>]+>/g, "").trim()} (${href})`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h[1-6]|li|div|tr)>/gi, "\n\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n")
    .trim();
}

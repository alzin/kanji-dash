// Sends one announcement email to every learner who has not unsubscribed.
//
//   npm run email:send --prefix backend -- --campaign 2027-01-n2 --subject "N2 is here" --html emails/n2.html
//
// Without --send it is a dry run: it reads the recipient list, writes a preview of the first
// email to email-logs/, and sends nothing. Each run re-reads who has opted out, and every
// delivered account id is appended to email-logs/<campaign>.log, so running the same campaign
// again (after a crash, or the next day with --max under a daily cap) never emails anyone twice.
//
// Environment (backend/.env): DATABASE_URL, API_PUBLIC_URL (the API origin the unsubscribe link
// points at, e.g. https://kanji-api.nipporia.com), and for --send also SMTP_URL and EMAIL_FROM.
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import nodemailer from "nodemailer";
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
    only: { type: "string" },
    max: { type: "string", default: "100000" },
    "per-minute": { type: "string", default: "30" },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const campaign = args.campaign ?? fail("Pass --campaign, a short name such as 2027-01-n2-launch.");
if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(campaign)) fail("--campaign may use only lowercase letters, digits and dashes.");
const subject = args.subject ?? fail("Pass --subject.");
const htmlPath = args.html ?? fail("Pass --html, the path of the email's HTML file.");
const max = Number(args.max), perMinute = Number(args["per-minute"]);
if (!Number.isSafeInteger(max) || max < 1) fail("--max must be a positive whole number.");
if (!(perMinute > 0 && perMinute <= 600)) fail("--per-minute must be between 1 and 600.");
const databaseUrl = process.env.DATABASE_URL ?? fail("Set DATABASE_URL.");
const apiOrigin = process.env.API_PUBLIC_URL ?? fail("Set API_PUBLIC_URL to the API origin the unsubscribe link should use, e.g. https://kanji-api.nipporia.com.");
if (new URL(apiOrigin).protocol !== "https:" && args.send) fail("API_PUBLIC_URL must be HTTPS for real sends: mail providers only accept HTTPS one-click links.");

const html = await readFile(htmlPath, "utf8");
const template: EmailTemplate = { subject, html, text: args.text ? await readFile(args.text, "utf8") : htmlToText(html) };
const logDir = new URL("../email-logs/", import.meta.url);
const logFile = new URL(`${campaign}.log`, logDir);
await mkdir(logDir, { recursive: true });
const alreadySent = new Set((await readFile(logFile, "utf8").catch(() => "")).split("\n").map((line) => line.trim()).filter(Boolean));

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
    const smtpUrl = process.env.SMTP_URL ?? fail("Set SMTP_URL, e.g. smtps://resend:API_KEY@smtp.resend.com:465.");
    const from = process.env.EMAIL_FROM ?? fail('Set EMAIL_FROM, e.g. "Kanji Dash <news@nipporia.com>".');
    const transport = nodemailer.createTransport(smtpUrl);
    await transport.verify();
    const result = await sendCampaign({
      recipients, alreadySent, max, intervalMs: Math.ceil(60_000 / perMinute),
      deliver: async (recipient) => {
        const email = renderEmail(template, recipient, apiOrigin);
        await transport.sendMail({ from, to: recipient.email, subject: email.subject, html: email.html, text: email.text, headers: email.headers });
      },
      record: (recipient) => appendFile(logFile, `${recipient.id}\n`),
    });
    transport.close();
    console.log(`Sent ${result.sent}. ${result.remaining} still to go.`);
    for (const failure of result.failed) console.log(`  Failed: ${failure.email}: ${failure.reason}`);
    if (result.stoppedEarly) console.log("Stopped after several failures in a row. Check the provider (daily limit? key?), then run the same command again.");
    else if (result.remaining) console.log("Run the same command again (for example tomorrow) to continue where this stopped.");
  }
} finally {
  await pool.end();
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

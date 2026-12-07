/** A learner who may receive announcement emails, as the send script reads them. */
export type EmailRecipient = { id: string; email: string; name: string; token: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isEmailToken(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** The API path that unsubscribes in one click (RFC 8058) and shows the confirmation page. */
export const UNSUBSCRIBE_PATH = "/api/email/unsubscribe";

export function unsubscribeUrl(apiOrigin: string, token: string): string {
  const url = new URL(UNSUBSCRIBE_PATH, apiOrigin);
  url.searchParams.set("token", token);
  return url.toString();
}

/**
 * Gmail, Yahoo and Outlook show their own "Unsubscribe" button next to the sender for these
 * headers, and POST "List-Unsubscribe=One-Click" to the URL when it is pressed. Only an HTTPS
 * address is given: a mailto: fallback would turn button presses back into emails to answer by hand.
 */
export function unsubscribeHeaders(url: string): Record<string, string> {
  return { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function givenName(name: string, email: string): string {
  return name.trim().split(/\s+/)[0] || email.split("@")[0]!;
}

export type EmailTemplate = { subject: string; html: string; text: string };
export type RenderedEmail = EmailTemplate & { headers: Record<string, string> };

const HTML_FOOTER = (url: string) => `
<p style="margin-top:32px;font-size:12px;line-height:1.5;color:#7a6f63">
  You are receiving this because you created a Kanji Dash account.
  <a href="${escapeHtml(url)}" style="color:#7a6f63">Unsubscribe in one click</a>, or turn emails off and on again in Camp → Settings.
</p>`;
const TEXT_FOOTER = (url: string) => `\n\n--\nYou are receiving this because you created a Kanji Dash account.\nUnsubscribe in one click: ${url}\n`;

/**
 * Fills {{name}} and {{unsubscribe_url}} for one learner. A template that does not place the
 * unsubscribe link itself gets a standard footer, so no announcement can go out without one.
 */
export function renderEmail(template: EmailTemplate, recipient: EmailRecipient, apiOrigin: string): RenderedEmail {
  const url = unsubscribeUrl(apiOrigin, recipient.token);
  const name = givenName(recipient.name, recipient.email);
  const fill = (source: string, escape: (value: string) => string) =>
    source.replaceAll("{{name}}", escape(name)).replaceAll("{{unsubscribe_url}}", escape(url));
  const html = template.html.includes("{{unsubscribe_url}}") ? fill(template.html, escapeHtml) : appendHtml(fill(template.html, escapeHtml), HTML_FOOTER(url));
  const text = template.text.includes("{{unsubscribe_url}}") ? fill(template.text, (v) => v) : fill(template.text, (v) => v).trimEnd() + TEXT_FOOTER(url);
  return { subject: fill(template.subject, (v) => v), html, text, headers: unsubscribeHeaders(url) };
}

function appendHtml(html: string, footer: string): string {
  const end = html.toLowerCase().lastIndexOf("</body>");
  return end < 0 ? html + footer : html.slice(0, end) + footer + html.slice(end);
}

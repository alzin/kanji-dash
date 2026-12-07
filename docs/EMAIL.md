# News emails and unsubscribing

Announcements (new levels, new features) go to signed-in learners by email. Unsubscribing is
fully automatic: nobody has to read "unsubscribe" replies or edit the database by hand.

## How unsubscribing works

- `users.email_opt_out` (migration `005_email_preferences.sql`) is the single source of truth.
  `email_opt_out_at` records when the learner unsubscribed. Accounts are never deleted for this.
- Every email carries a personal link, `https://kanji-api.nipporia.com/api/email/unsubscribe?token=…`,
  built from `users.email_token`, a random UUID per account. The token can only turn emails
  off, so a forwarded email exposes nothing else.
- Every email also carries the `List-Unsubscribe` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
  headers (RFC 8058). Gmail, Yahoo and Outlook then show their own **Unsubscribe** button next to
  the sender, and pressing it POSTs straight to the API. Gmail and Yahoo require these headers
  from bulk senders.
- Opening the link shows a page with one **Unsubscribe** button. The GET itself changes nothing,
  because mail scanners and link previews open links automatically.
- Learners can turn emails back on, or off, in **Camp → Settings → News emails**.
- Daily reminders are push notifications, not email, and have their own setting.

If someone still replies "unsubscribe", run this in the Neon SQL editor (Kanji Quest Production,
`production` branch):

```sql
UPDATE users SET email_opt_out = true, email_opt_out_at = COALESCE(email_opt_out_at, now())
WHERE lower(email) = lower('person@example.com') RETURNING email;
```

## Sending an email

Sending to everyone from Outlook (BCC) cannot add the unsubscribe headers or a personal link,
and it does not skip people who opted out. Use the send script instead. It works with any SMTP
provider; Resend is the simplest:

1. Create a Resend account, add the domain `nipporia.com` (or a subdomain such as
   `mail.nipporia.com`) and add the DNS records it shows (SPF, DKIM). Add a DMARC record
   if the domain has none. Gmail only shows its one-click button for authenticated mail.
2. Create an API key and put these in `backend/.env` next to the **production** `DATABASE_URL`:

   ```sh
   API_PUBLIC_URL=https://kanji-api.nipporia.com
   SMTP_URL=smtps://resend:YOUR_RESEND_API_KEY@smtp.resend.com:465
   EMAIL_FROM="Kanji Dash <news@nipporia.com>"
   ```

3. Write the email as an HTML file. `{{name}}` becomes the learner's first name. The script
   adds an unsubscribe footer unless the HTML places `{{unsubscribe_url}}` itself, and it
   derives the plain-text part from the HTML unless you pass `--text`.
4. Dry run (sends nothing; writes a preview to `backend/email-logs/`):

   ```sh
   npm run email:send --prefix backend -- --campaign 2027-01-n2 --subject "N2 is here" --html emails/n2.html
   ```

5. Send yourself a copy first with `--send --only you@example.com`, using a different
   `--campaign` name such as `2027-01-n2-test`, so the real campaign still includes you.
6. Send for real by adding `--send`.

Each run re-reads who has opted out. Every delivery is logged by account id in
`backend/email-logs/<campaign>.log`, so running the same command again never emails anyone twice.
Resend's free plan allows 100 emails a day; with it, add `--max 100` and run the same command once
a day until it reports nothing left, or use the Pro plan, which has no daily limit.
`--per-minute` (default 30) paces the sends.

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
and it does not skip people who opted out. Use the send script instead. It sends through
[Resend](https://resend.com) from `news@updates.nipporia.com`. Replies go to `info@nipporia.com`.

**Already set up (7 December 2026):** the Resend domain `updates.nipporia.com` (Tokyo region,
tracking off) and its three DNS records in GoDaddy: TXT `resend._domainkey.updates`, CNAME
`send.updates` and CNAME `rsend.updates`. A subdomain keeps announcement mail from affecting the
reputation of `info@nipporia.com`. The existing `_dmarc.nipporia.com` policy covers it.

**Once, on your computer:** the send settings live in `backend/.env.email`, which the send script
loads after `.env` (git ignores it). It needs three values:

```sh
RESEND_API_KEY=re_...          # Resend → API keys: "Sending access", domain updates.nipporia.com
API_PUBLIC_URL=https://kanji-api.nipporia.com
DATABASE_URL=postgresql://...  # the PRODUCTION database, from Neon's Connect dialog
```

**Each time:**

1. Write the email as an HTML file, for example `backend/emails/2027-01-n2.html`. `{{name}}`
   becomes the learner's first name. The script adds an unsubscribe footer unless the HTML
   places `{{unsubscribe_url}}` itself, and it builds the plain-text part from the HTML unless
   you pass `--text`.
2. Dry run. It sends nothing, tells you how many people will get it, and writes a preview to
   `backend/email-logs/`:

   ```sh
   npm run email:send --prefix backend -- --campaign 2027-01-n2 --subject "N2 is here" --html emails/2027-01-n2.html
   ```

3. Send yourself a copy: add `--send --only you@example.com` and use another campaign name,
   such as `2027-01-n2-test`, so the real campaign still includes you.
4. Send to everyone: add `--send`. Or schedule it: add `--send --schedule "2027-01-10T09:00:00+09:00"`
   (Japan time in this example; up to 30 days ahead). Resend holds the emails and delivers them then.
   Scheduled emails show in Resend → Emails as *Scheduled*.
5. Changed your mind about a scheduled send? `--campaign 2027-01-n2 --cancel` calls back every
   email of that campaign that has not gone out yet.

Each run re-reads who has opted out. Every delivery is logged in `backend/email-logs/<campaign>.log`,
and each email carries an idempotency key, so running the same command again never emails anyone
twice. Someone who unsubscribes after you schedule but before delivery still gets that one email,
so schedule close to the send time.

Resend's free plan allows 100 emails a day (UTC) and 3,000 a month. That covers today's ~64
accounts in one run. Past 100 accounts, add `--max 100` and run the same command once a day until
it reports nothing left, or move to Pro ($20/month), which has no daily limit.

Resend's dashboard **Broadcasts** can also write and schedule emails, but they go to Resend's own
contact list, not to the accounts in the database, and they would not respect the in-game setting.
Use the script.

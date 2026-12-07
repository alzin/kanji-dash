-- Announcement emails (new levels, news) are separate from daily push reminders.
-- email_opt_out_at records when a learner unsubscribed and is cleared when they opt back in.
-- email_token identifies a learner in the unsubscribe link without signing in. It can only
-- turn these emails off, so a forwarded email cannot be used to read or change anything else.
ALTER TABLE users
  ADD COLUMN email_opt_out boolean NOT NULL DEFAULT false,
  ADD COLUMN email_opt_out_at timestamptz,
  ADD COLUMN email_token uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD CONSTRAINT users_email_opt_out_at_check CHECK (email_opt_out = (email_opt_out_at IS NOT NULL));
CREATE UNIQUE INDEX users_email_token_idx ON users (email_token);

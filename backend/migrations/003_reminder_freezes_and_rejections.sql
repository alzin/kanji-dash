ALTER TABLE push_subscriptions
  ADD COLUMN freeze_count smallint NOT NULL DEFAULT 0 CHECK (freeze_count >= 0),
  ADD COLUMN rejected_since date;

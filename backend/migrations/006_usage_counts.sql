CREATE TABLE usage_counts (
  day date NOT NULL,
  event text NOT NULL CHECK (char_length(event) BETWEEN 1 AND 40),
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (day, event)
);

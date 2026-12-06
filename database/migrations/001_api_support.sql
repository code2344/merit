-- Apply to a disposable database first. This file is not applied automatically.
ALTER TABLE criteria ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE auth_rate_limits (
  key_hash char(64) PRIMARY KEY,
  attempts integer NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz
);
CREATE INDEX auth_rate_limits_window_idx ON auth_rate_limits (window_start);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event text NOT NULL,
  subject_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_occurred_idx ON audit_events (occurred_at);

CREATE UNIQUE INDEX results_supersedes_once ON results (supersedes_id) WHERE supersedes_id IS NOT NULL;

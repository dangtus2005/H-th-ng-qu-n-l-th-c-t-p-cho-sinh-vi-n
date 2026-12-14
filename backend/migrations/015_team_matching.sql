-- Team suggestions are separate from confirmed membership and topic offers.
CREATE TABLE IF NOT EXISTS team_preferences (
  campaign_id uuid REFERENCES campaigns(id) ON DELETE CASCADE,
  student_id uuid REFERENCES users(id) ON DELETE CASCADE,
  directions text[] NOT NULL,
  desired_skills text[] NOT NULL,
  preferred_role text NOT NULL,
  slots text[] NOT NULL,
  mode text NOT NULL CHECK (mode IN ('ONLINE','ONSITE','EITHER')),
  willing_leader boolean NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (campaign_id,student_id)
);

CREATE TABLE IF NOT EXISTS team_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  round integer NOT NULL,
  config jsonb NOT NULL,
  fingerprint text NOT NULL,
  unmatched jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  published_at timestamptz,
  UNIQUE (campaign_id, round)
);
CREATE TABLE IF NOT EXISTS team_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES team_runs(id) ON DELETE CASCADE,
  leader_id uuid NOT NULL REFERENCES users(id),
  direction text NOT NULL,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  details jsonb NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PENDING','DECLINED','EXPIRED','CANCELLED','CONFIRMED')),
  expires_at timestamptz,
  group_id uuid REFERENCES student_groups(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS team_proposals_run ON team_proposals(run_id);
CREATE INDEX IF NOT EXISTS team_proposals_due ON team_proposals(expires_at) WHERE status='PENDING';
CREATE TABLE IF NOT EXISTS team_members (
  proposal_id uuid REFERENCES team_proposals(id) ON DELETE CASCADE,
  student_id uuid REFERENCES users(id) ON DELETE CASCADE,
  decision text NOT NULL DEFAULT 'PENDING' CHECK (decision IN ('PENDING','CONFIRMED','DECLINED')),
  PRIMARY KEY(proposal_id,student_id)
);
CREATE INDEX IF NOT EXISTS team_members_student ON team_members(student_id);

ALTER TABLE student_groups ADD COLUMN IF NOT EXISTS recruiting boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS group_requests (
  group_id uuid NOT NULL,
  campaign_id uuid NOT NULL,
  student_id uuid REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','DECLINED','INVITED')),
  FOREIGN KEY (group_id,campaign_id) REFERENCES student_groups(id,campaign_id) ON DELETE CASCADE,
  PRIMARY KEY(group_id,student_id)
);
CREATE INDEX IF NOT EXISTS group_requests_student ON group_requests(campaign_id,student_id);

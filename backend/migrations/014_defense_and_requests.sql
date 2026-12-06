BEGIN;
ALTER TABLE rubric_templates DROP CONSTRAINT IF EXISTS rubric_templates_target_check;
ALTER TABLE rubric_templates ADD CONSTRAINT rubric_templates_target_check CHECK(target IN
 ('THESIS_SUPERVISOR','THESIS_REVIEWER','THESIS_COUNCIL','INTERNSHIP_MENTOR','INTERNSHIP_LECTURER'));
ALTER TABLE campaign_rubric_templates DROP CONSTRAINT IF EXISTS campaign_rubric_templates_slot_check;
ALTER TABLE campaign_rubric_templates ADD CONSTRAINT campaign_rubric_templates_slot_check CHECK(slot IN
 ('OUTLINE_SUBMISSION','MIDTERM_REPORT_1','MIDTERM_REPORT_2','FINAL_SUBMISSION','THESIS_REVIEWER','THESIS_COUNCIL','INTERNSHIP_MENTOR','INTERNSHIP_LECTURER'));

CREATE TABLE IF NOT EXISTS defense_grades (
 assignment_id uuid NOT NULL REFERENCES thesis_assignments(id),
 student_id uuid NOT NULL REFERENCES users(id),
 evaluator_id uuid NOT NULL REFERENCES users(id),
 slot text NOT NULL CHECK(slot IN ('THESIS_COUNCIL','THESIS_REVIEWER')),
 template_id uuid NOT NULL REFERENCES rubric_templates(id),
 scores jsonb NOT NULL,
 total_score numeric(4,2) NOT NULL CHECK(total_score BETWEEN 0 AND 10),
 PRIMARY KEY(assignment_id,student_id,evaluator_id,slot)
);
ALTER TABLE defense_grades ADD COLUMN IF NOT EXISTS comment text;
CREATE TABLE IF NOT EXISTS defense_deposits (
 assignment_id uuid PRIMARY KEY REFERENCES thesis_assignments(id),
 filename text NOT NULL,
 content bytea NOT NULL CHECK(octet_length(content) BETWEEN 5 AND 5242880),
 submitted_by uuid NOT NULL REFERENCES users(id),
 submitted_at timestamptz NOT NULL DEFAULT now(),
 approved_at timestamptz,
 approved_by uuid REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS defense_schedule_window ON defense_schedules(start_time,end_time);
ALTER TABLE matching_offers DROP CONSTRAINT IF EXISTS matching_offers_status_check;
ALTER TABLE matching_offers ADD CONSTRAINT matching_offers_status_check CHECK(status IN ('PENDING','CONFIRMED','DECLINED','EXPIRED','SUPERSEDED'));
CREATE INDEX IF NOT EXISTS exception_campaign_time ON exception_requests(campaign_id,created_at);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS email_next_attempt timestamptz;
ALTER TABLE notifications ALTER COLUMN email_next_attempt SET DEFAULT now();
CREATE INDEX IF NOT EXISTS notice_email_queue ON notifications(email_next_attempt) WHERE NOT is_email_sent;
CREATE UNIQUE INDEX IF NOT EXISTS defense_reminder_once ON notifications(recipient_id,reference_id) WHERE type='DEFENSE_REMINDER';
CREATE UNIQUE INDEX IF NOT EXISTS internship_due_notice_once ON notifications(recipient_id,reference_id) WHERE type='INTERNSHIP_DUE';
COMMIT;

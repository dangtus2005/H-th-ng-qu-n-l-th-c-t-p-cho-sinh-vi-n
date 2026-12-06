CREATE TABLE IF NOT EXISTS public.thesis_appointments (
 id uuid PRIMARY KEY DEFAULT public.uuid_generate_v4(),
 assignment_id uuid NOT NULL REFERENCES public.thesis_assignments(id) ON DELETE CASCADE,
 starts_at timestamptz NOT NULL,
 location text NOT NULL,
 agenda text NOT NULL,
 UNIQUE (assignment_id, starts_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS report_deadline_notice_once
 ON public.notifications(recipient_id,reference_id) WHERE type='THESIS_REPORT_DUE';

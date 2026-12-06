CREATE TABLE IF NOT EXISTS public.thesis_tasks (
 id uuid PRIMARY KEY DEFAULT public.uuid_generate_v4(),
 assignment_id uuid NOT NULL REFERENCES public.thesis_assignments(id) ON DELETE CASCADE,
 milestone_id uuid NOT NULL REFERENCES public.campaign_milestones(id),
 title text NOT NULL, completed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS thesis_tasks_assignment_idx ON public.thesis_tasks(assignment_id);

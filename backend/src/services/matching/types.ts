export const algorithms = [
  'GALE_SHAPLEY_GROUP',
  'GALE_SHAPLEY_TOPIC',
  'SERIAL',
  'OPTIMAL',
] as const;
export const criteria = ['LECTURER_RANK', 'GPA', 'SKILLS', 'REGISTERED_AT', 'CODE'] as const;
type Criterion = (typeof criteria)[number];
export type Config = { algorithm: (typeof algorithms)[number]; criteria: Criterion[] };
export type Pair = { group_id: string; topic_id: string; locked: boolean; manual: boolean };
export type Input = {
  groups: {
    id: string;
    name: string;
    code: string;
    size: number;
    eligible: boolean;
    gpa: number | null;
    skills: string[];
  }[];
  topics: {
    id: string;
    title: string;
    capacity: number;
    supervisor_id: string;
    supervisor: string;
    skills: string[];
  }[];
  quota: { supervisor_id: string; assigned?: number; students: number; topics: number }[];
  wishes: {
    group_id: string;
    topic_id: string;
    priority: number;
    rank: number | null;
    registered_at: string | null;
  }[];
  declined: { group_id: string; topic_id: string }[];
};
export type Group = Input['groups'][number];
export type Topic = Input['topics'][number];
export type Edge = { group: Group; topic: Topic; wish?: Input['wishes'][number] };
export function pair(e: Edge): Pair {
  return { group_id: e.group.id, topic_id: e.topic.id, locked: false, manual: false };
}

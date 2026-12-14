import type { Config, Input, Edge, Pair } from './types';

const aliases = new Map([
  ['js', 'javascript'],
  ['ts', 'typescript'],
  ['node.js', 'nodejs'],
  ['node js', 'nodejs'],
  ['react.js', 'react'],
  ['reactjs', 'react'],
  ['react js', 'react'],
  ['vuejs', 'vue'],
  ['vue.js', 'vue'],
  ['postgres', 'postgresql'],
  ['postgre sql', 'postgresql'],
  ['springboot', 'spring boot'],
  ['dotnet', '.net'],
  ['c sharp', 'c#'],
  ['k8s', 'kubernetes'],
  ['ml', 'machine learning'],
  ['học máy', 'machine learning'],
  ['ai', 'artificial intelligence'],
  ['trí tuệ nhân tạo', 'artificial intelligence'],
]);

export function normalizeSkills(values: string[]) {
  const skills = new Set<string>();
  for (const value of values) {
    const name = value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
    if (name) skills.add(aliases.get(name) ?? name);
  }
  return skills;
}

const key = (group: string, topic: string) => group + '/' + topic;

export function matchingModel(input: Input, config: Config) {
  const groups = new Map(input.groups.map((g) => [g.id, g]));
  const topics = new Map(input.topics.map((t) => [t.id, t]));
  const quota = new Map(input.quota.map((q) => [q.supervisor_id, q]));
  const wishes = new Map(input.wishes.map((w) => [key(w.group_id, w.topic_id), w]));
  const declined = new Set(input.declined.map((w) => key(w.group_id, w.topic_id)));
  const groupSkills = new Map(input.groups.map((g) => [g.id, normalizeSkills(g.skills)]));
  const topicSkills = new Map(input.topics.map((t) => [t.id, normalizeSkills(t.skills)]));
  function score(e: Edge) {
    const skills = groupSkills.get(e.group.id)!;
    const required = topicSkills.get(e.topic.id)!;
    let count = 0;
    for (const skill of required) if (skills.has(skill)) count++;
    return required.size ? count / required.size : 0;
  }
  function rejection(groupId: string, topicId: string) {
    const group = groups.get(groupId);
    const topic = topics.get(topicId);
    if (!group?.eligible) return 'Nhóm chưa đủ điều kiện';
    if (declined.has(key(groupId, topicId))) return 'Cặp đã bị từ chối hoặc hết hạn ở vòng trước';
    if (!topic) return 'Đề tài không còn khả dụng trong vòng này';
    if (group.size > topic.capacity) return 'Số thành viên vượt sức chứa của đề tài';
    const q = quota.get(topic.supervisor_id);
    if (!q) return 'Giảng viên chưa có hạn mức hướng dẫn';
    if (q.topics < 1) return 'Giảng viên đã hết hạn mức đề tài';
    if (q.students < group.size) return 'Hạn mức sinh viên còn lại không đủ cho nhóm';
  }
  function edge(groupId: string, topicId: string): Edge | undefined {
    if (rejection(groupId, topicId)) return;
    return {
      group: groups.get(groupId)!,
      topic: topics.get(topicId)!,
      wish: wishes.get(key(groupId, topicId)),
    };
  }
  function compare(a: Edge, b: Edge) {
    for (const criterion of config.criteria) {
      const delta = {
        LECTURER_RANK: () => (a.wish?.rank ?? 1e9) - (b.wish?.rank ?? 1e9),
        GPA: () => (b.group.gpa ?? -1) - (a.group.gpa ?? -1),
        SKILLS: () => score(b) - score(a),
        REGISTERED_AT: () =>
          (a.wish?.registered_at ?? '~').localeCompare(b.wish?.registered_at ?? '~'),
        CODE: () => a.group.code.localeCompare(b.group.code),
      }[criterion]();
      if (delta) return delta;
    }
    // Only use this tie-break when lecturer rank was requested and neither
    // applicant was ranked. Keep the configured criteria in front of it.
    if (config.criteria.includes('LECTURER_RANK') && a.wish?.rank == null && b.wish?.rank == null) {
      const earlier = (a.wish?.registered_at ?? '~').localeCompare(b.wish?.registered_at ?? '~');
      if (earlier) return earlier;
    }
    return (
      a.group.code.localeCompare(b.group.code) ||
      a.group.id.localeCompare(b.group.id) ||
      a.topic.id.localeCompare(b.topic.id)
    );
  }
  function fits(pairs: readonly Pair[]) {
    const usedGroups = new Set<string>();
    const usedTopics = new Set<string>();
    const used = new Map<string, { students: number; topics: number }>();
    for (const pair of pairs) {
      const candidate = edge(pair.group_id, pair.topic_id);
      if (!candidate || usedGroups.has(pair.group_id) || usedTopics.has(pair.topic_id))
        return false;
      const supervisor = candidate.topic.supervisor_id;
      const limit = quota.get(supervisor)!;
      const load = used.get(supervisor) ?? { students: 0, topics: 0 };
      load.students += candidate.group.size;
      load.topics++;
      if (load.students > limit.students || load.topics > limit.topics) return false;
      used.set(supervisor, load);
      usedGroups.add(pair.group_id);
      usedTopics.add(pair.topic_id);
    }
    return true;
  }
  const edges: Edge[] = [];
  for (const wish of input.wishes) {
    const e = edge(wish.group_id, wish.topic_id);
    if (e) edges.push(e);
  }
  const candidates = new Map<string, Edge[]>();
  const byTopic = new Map<string, Edge[]>();
  for (const e of edges) {
    if (!candidates.has(e.group.id)) candidates.set(e.group.id, []);
    if (!byTopic.has(e.topic.id)) byTopic.set(e.topic.id, []);
    candidates.get(e.group.id)!.push(e);
    byTopic.get(e.topic.id)!.push(e);
  }
  for (const choices of candidates.values())
    choices.sort((a, b) => a.wish!.priority - b.wish!.priority || compare(a, b));
  for (const applicants of byTopic.values()) applicants.sort(compare);
  return { edge, compare, fits, candidates, byTopic, edges, quota, rejection };
}

export type Model = ReturnType<typeof matchingModel>;

export function allocations(model: Model, fixed: Pair[]) {
  const available = new Map([...model.quota].map(([id, q]) => [id, { ...q }]));
  const byGroup = new Map<string, Edge>();
  const byTopic = new Map<string, Edge>();
  function add(e: Edge) {
    const q = available.get(e.topic.supervisor_id)!;
    q.students -= e.group.size;
    q.topics--;
    byGroup.set(e.group.id, e);
    byTopic.set(e.topic.id, e);
  }
  function remove(e: Edge) {
    const q = available.get(e.topic.supervisor_id)!;
    q.students += e.group.size;
    q.topics++;
    byGroup.delete(e.group.id);
    byTopic.delete(e.topic.id);
  }
  function canAdd(e: Edge) {
    const q = available.get(e.topic.supervisor_id)!;
    return (
      !byGroup.has(e.group.id) &&
      !byTopic.has(e.topic.id) &&
      q.students >= e.group.size &&
      q.topics > 0
    );
  }
  for (const p of fixed) add(model.edge(p.group_id, p.topic_id)!);
  return { available, byGroup, byTopic, add, remove, canAdd };
}

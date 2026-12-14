import type { Config, Input, Pair } from './types';
import { matchingModel } from './model';

export function summarize(input: Input, config: Config, pairs: Pair[]) {
  const model = matchingModel(input, config);
  const groups = new Map(pairs.map((p) => [p.group_id, p]));
  const topics = new Map(pairs.map((p) => [p.topic_id, p]));
  const byPriority = [0, 0, 0, 0, 0];
  const used = new Map<string, { students: number; topics: number }>();
  let outside = 0;
  let blocking = 0;
  for (const p of pairs) {
    const e = model.edge(p.group_id, p.topic_id);
    if (e?.wish) byPriority[e.wish.priority - 1] = (byPriority[e.wish.priority - 1] ?? 0) + 1;
    else outside++;
    // A manual removal can leave other outdated pairs until the next preview.
    if (!e) continue;
    const load = used.get(e.topic.supervisor_id) ?? { students: 0, topics: 0 };
    load.students += e.group.size;
    load.topics++;
    used.set(e.topic.supervisor_id, load);
  }
  function explain(wish: Input['wishes'][number]) {
    const own = groups.get(wish.group_id);
    const occupant = topics.get(wish.topic_id);
    const rejected = model.rejection(wish.group_id, wish.topic_id);
    if (rejected) return rejected;
    if (own?.topic_id === wish.topic_id)
      return own.manual ? 'Quản lý đã ghép thủ công' : 'Được ghép theo nguyện vọng này';
    if (own?.locked) return 'Nhóm đã được khóa với đề tài khác';
    if (occupant?.locked) return 'Đề tài đã được khóa cho nhóm khác';
    const current = own && model.edge(own.group_id, own.topic_id);
    if (current?.wish && current.wish.priority < wish.priority)
      return 'Đã đạt nguyện vọng ưu tiên hơn';
    const candidate = model.edge(wish.group_id, wish.topic_id)!;
    const other = occupant && model.edge(occupant.group_id, occupant.topic_id);
    const id = candidate.topic.supervisor_id;
    const quota = model.quota.get(id)!;
    const load = used.get(id) ?? { students: 0, topics: 0 };
    let students = quota.students - load.students;
    let slots = quota.topics - load.topics;
    for (const released of [current, other]) {
      if (released?.topic.supervisor_id === id) {
        students += released.group.size;
        slots++;
      }
    }
    const preferred = !other || model.compare(candidate, other) < 0;
    if (preferred && slots > 0 && students >= candidate.group.size) blocking++;
    if (occupant?.manual) return 'Đề tài đã được ghép thủ công cho nhóm khác';
    if (occupant)
      return !preferred && config.algorithm.startsWith('GALE_SHAPLEY')
        ? 'Đề tài được ghép với nhóm có thứ tự xét cao hơn'
        : 'Đề tài đã được ghép với nhóm khác';
    if (slots < 1) return 'Giảng viên đã hết hạn mức đề tài';
    if (students < candidate.group.size) return 'Hạn mức sinh viên còn lại không đủ cho nhóm';
    return own ? 'Nhóm được ghép với đề tài khác' : 'Chưa ghép trong phương án hiện tại';
  }

  const details: Record<string, { topic_id: string; priority: number; reason: string }[]> =
    Object.create(null);
  const groupIds = new Set(input.groups.map((g) => g.id));
  for (const wish of input.wishes) {
    if (!groupIds.has(wish.group_id)) continue;
    const list = (details[wish.group_id] ??= []);
    list.push({ topic_id: wish.topic_id, priority: wish.priority, reason: explain(wish) });
  }
  for (const list of Object.values(details)) list.sort((a, b) => a.priority - b.priority);
  return {
    by_priority: byPriority,
    outside_wishes: outside,
    matched: pairs.length,
    blocking_pairs: config.algorithm.startsWith('GALE_SHAPLEY') ? blocking : null,
    wish_details: details,
    unmatched: input.groups
      .filter((g) => !groups.has(g.id))
      .map((g) => ({
        group_id: g.id,
        reason: !g.eligible
          ? 'Nhóm chưa đủ điều kiện'
          : (details[g.id]?.[0]?.reason ?? 'Chưa đăng ký nguyện vọng'),
      })),
  };
}

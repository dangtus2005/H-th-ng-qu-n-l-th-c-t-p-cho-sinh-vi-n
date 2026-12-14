import GLPK, { type LP } from 'glpk.js';
import { fail, integer, text } from '../utils/validation';
import { normalizeSkills } from './matching/model';

export const defaults = {
  threshold: 60,
  hours: 24,
  triples: false,
  weights: { direction: 35, skills: 30, role: 10, schedule: 20, mode: 5 },
};
export type Settings = typeof defaults;
export type Preferences = {
  directions: string[];
  desired_skills: string[];
  preferred_role: string;
  slots: string[];
  mode: string;
  willing_leader: boolean;
};
export type Candidate = Preferences & { id: string; skills: string[] };
export type TeamInput = { students: Candidate[]; excluded: string[] };
export const pairKey = (a: string, b: string) => [a, b].sort().join('/');

export function settings(body: any, capacity: number) {
  if (capacity < 2) fail('Đợt chỉ cho phép làm cá nhân', 409);
  const weights = { ...defaults.weights };
  for (const key of Object.keys(weights) as (keyof typeof weights)[]) {
    if (body?.weights !== undefined)
      weights[key] = integer(body.weights?.[key], 'Trọng số', 0, 100);
  }
  if (Object.values(weights).reduce((a, b) => a + b, 0) !== 100)
    fail('Tổng trọng số phải bằng 100');
  const triples = body?.triples ?? false;
  if (typeof triples !== 'boolean' || (triples && capacity < 3))
    fail('Không thể ghép nhóm ba trong đợt này');
  return {
    weights,
    triples,
    threshold: integer(body?.threshold ?? defaults.threshold, 'Điểm tối thiểu', 0, 100),
    hours: integer(body?.hours ?? defaults.hours, 'Số giờ xác nhận', 1, 168),
  };
}
export function preferences(body: any): Preferences {
  function list(value: unknown, label: string, max: number, required = true) {
    if (!Array.isArray(value) || value.length > max || (required && !value.length))
      fail(label + ' cần từ ' + (required ? 1 : 0) + ' đến ' + max + ' mục');
    return [...new Set(value.map((s) => text(s, label, 80)))];
  }
  const slots = list(body?.slots, 'Lịch rảnh', 4);
  if (slots.some((s) => !['MORNING', 'AFTERNOON', 'EVENING', 'WEEKEND'].includes(s)))
    fail('Lịch rảnh không hợp lệ');
  if (
    !['ONLINE', 'ONSITE', 'EITHER'].includes(body.mode) ||
    typeof body.willing_leader !== 'boolean'
  )
    fail('Hình thức hoặc lựa chọn trưởng nhóm không hợp lệ');
  return {
    directions: list(body.directions, 'Hướng đề tài', 5),
    desired_skills: list(body.desired_skills ?? [], 'Kỹ năng cần bổ sung', 12, false),
    preferred_role: text(body.preferred_role, 'Vai trò', 50),
    slots,
    mode: body.mode,
    willing_leader: body.willing_leader,
  };
}

const prepare = (s: Candidate) => ({
  ...s,
  fields: normalizeSkills(s.directions),
  known: normalizeSkills(s.skills),
  wants: normalizeSkills(s.desired_skills),
  role: s.preferred_role.toLowerCase(),
});
type Person = ReturnType<typeof prepare>;
type Team = {
  ids: string[];
  leader_id: string;
  direction: string;
  score: number;
  details: { slots: string[]; points: Settings['weights'] };
};
function coverage(a: Person, b: Person) {
  if (!a.wants.size) return 0.5;
  return [...a.wants].filter((k) => b.known.has(k)).length / a.wants.size;
}
function scorePair(a: Person, b: Person, w: Settings['weights']) {
  const common = a.slots.filter((s) => b.slots.includes(s));
  if (!common.length || (a.mode !== b.mode && a.mode !== 'EITHER' && b.mode !== 'EITHER')) return;
  return {
    direction: [...a.fields].some((f) => b.fields.has(f)) ? w.direction : 0,
    skills: (w.skills * (coverage(a, b) + coverage(b, a))) / 2,
    role: a.role === b.role ? 0 : w.role,
    schedule: (w.schedule * common.length) / Math.min(a.slots.length, b.slots.length),
    mode: w.mode,
  };
}
type Points = NonNullable<ReturnType<typeof scorePair>>;
const total = (p: Points) => Math.round(Object.values(p).reduce((x, y) => x + y, 0));

// Input is ordered by time in the pool, then student id. Every pair in a
// triple must pass the threshold and all three must share a time slot.
export function solveTeams(input: TeamInput, config: Settings) {
  const people = input.students.map(prepare);
  const excluded = new Set(input.excluded);
  const teams: Team[] = [];
  const seen = new Set<string>();
  const compatible = new Set<string>();
  const edges = people.map(() => new Map<number, Points>());
  let checks = 0;
  function limit() {
    if (++checks > 1000000 || teams.length >= 25000)
      fail('Quá nhiều tổ hợp. Hãy tăng ngưỡng hoặc tắt nhóm ba và chạy lại.', 409);
  }
  function add(members: Person[], points: Points) {
    const leader = members.find((m) => m.willing_leader) ?? members[0]!;
    const slots = leader.slots.filter((s) => members.every((m) => m.slots.includes(s)));
    if (!slots.length) return;
    const direction =
      leader.directions.find((d) => {
        const [field] = normalizeSkills([d]);
        return field && members.every((m) => m.fields.has(field));
      }) ?? leader.directions[0]!;
    const ids = members.map((m) => m.id);
    ids.forEach((id) => seen.add(id));
    teams.push({
      ids,
      leader_id: leader.id,
      direction,
      score: total(points),
      details: { slots, points },
    });
  }
  // Identical matching criteria yield the same score for every group. In
  // this case chronological pairs plus one optional triple are already optimal.
  const signature = (s: Person) =>
    JSON.stringify([s.directions, s.skills, s.desired_skills, s.role, s.slots, s.mode]);
  if (!excluded.size && people.length >= 2) {
    const first = signature(people[0]!);
    if (people.every((s) => signature(s) === first)) {
      const points = scorePair(people[0]!, people[1]!, config.weights)!;
      if (total(points) < config.threshold)
        return {
          teams,
          unmatched: people.map(({ id }) => ({ id, reason: 'Chưa đạt ngưỡng điểm' })),
        };
      let i = 0;
      for (; i + 1 < people.length;) {
        const size = config.triples && people.length - i === 3 ? 3 : 2;
        add(people.slice(i, i + size), points);
        i += size;
      }
      return {
        teams,
        unmatched: people
          .slice(i)
          .map(({ id }) => ({ id, reason: 'Còn lẻ một sinh viên trong lượt ghép' })),
      };
    }
  }
  for (const [i, a] of people.entries()) {
    for (let j = i + 1; j < people.length; j++) {
      limit();
      const b = people[j]!;
      if (excluded.has(pairKey(a.id, b.id))) continue;
      const p = scorePair(a, b, config.weights);
      if (!p) continue;
      compatible.add(a.id);
      compatible.add(b.id);
      if (total(p) < config.threshold) continue;
      edges[i]!.set(j, p);
      add([a, b], p);
    }
  }
  if (config.triples)
    for (const [i, neighbors] of edges.entries()) {
      for (const [j, ab] of neighbors)
        for (const [k, bc] of edges[j]!) {
          limit();
          const ac = neighbors.get(k);
          if (!ac) continue;
          const points = { ...ab };
          for (const key of Object.keys(points) as (keyof Points)[])
            points[key] = (ab[key] + bc[key] + ac[key]) / 3;
          add([people[i]!, people[j]!, people[k]!], points);
        }
    }
  const selected = optimize(teams, people);
  const used = new Set(selected.flatMap((t) => t.ids));
  return {
    teams: selected,
    unmatched: people
      .filter((p) => !used.has(p.id))
      .map(({ id }) => ({
        id,
        reason: seen.has(id)
          ? 'Chưa xếp được trong phương án tối ưu'
          : compatible.has(id)
            ? 'Chưa đạt ngưỡng điểm'
            : 'Không có bạn phù hợp về lịch, hình thức hoặc lịch sử phản hồi',
      })),
  };
}

function optimize(teams: Team[], students: Person[]) {
  if (!teams.length) return [];
  const glpk = GLPK();
  const priority = new Map(students.map((s, i) => [s.id, students.length - i]));
  const terms = new Map<string, LP['objective']['vars']>();
  const problem: LP = {
    name: 'teams',
    objective: { direction: glpk.GLP_MAX, name: 'objective', vars: [] },
    subjectTo: [],
    binaries: teams.map((_, i) => 'x' + i),
  };
  const constrain = (vars: LP['objective']['vars'], value: number, type = glpk.GLP_UP) => {
    problem.subjectTo.push({
      name: 'c' + problem.subjectTo.length,
      vars,
      bnds: { type, lb: value, ub: value },
    });
  };
  teams.forEach((t, i) =>
    t.ids.forEach((id) => {
      if (!terms.has(id)) terms.set(id, []);
      terms.get(id)!.push({ name: 'x' + i, coef: 1 });
    }),
  );
  for (const vars of terms.values()) constrain(vars, 1);
  if (teams.every((t) => t.ids.length === 2))
    constrain(
      teams.map((_, i) => ({ name: 'x' + i, coef: 1 })),
      Math.floor(terms.size / 2),
    );
  // Fix each optimum before moving on, so no score can displace a student.
  let selected: Team[] = [];
  for (const value of [
    (t: Team) => t.ids.length,
    (t: Team) => t.ids.length * t.score,
    (t: Team) => t.ids.reduce((n, id) => n + priority.get(id)!, 0) * (students.length + 1) + 1,
  ]) {
    const vars = teams.map((t, i) => ({ name: 'x' + i, coef: value(t) }));
    problem.objective.vars = vars;
    const { result } = glpk.solve(problem, { msglev: glpk.GLP_MSG_OFF, tmlim: 9, mipgap: 0 });
    if (result.status !== glpk.GLP_OPT)
      fail('Chưa tìm được phương án tối ưu trong thời gian cho phép. Hãy tăng ngưỡng ghép.', 409);
    selected = teams.filter((_, i) => result.vars['x' + i]! > 0.5);
    constrain(vars, Math.round(result.z), glpk.GLP_FX);
  }
  return selected;
}

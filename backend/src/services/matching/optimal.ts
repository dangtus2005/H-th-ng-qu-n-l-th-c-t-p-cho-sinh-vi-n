import GLPK, { type LP } from 'glpk.js';
import { fail } from '../../utils/validation';
import { allocations, type Model } from './model';
import { pair, type Pair, type Edge } from './types';

let solver: ReturnType<typeof GLPK> | undefined;

type Terms = LP['objective']['vars'];

export function optimize(model: Model, locked: Pair[]): Pair[] {
  const state = allocations(model, locked);
  const edges = model.edges
    .filter(state.canAdd)
    .sort((a, b) => a.group.id.localeCompare(b.group.id) || a.topic.id.localeCompare(b.topic.id));
  if (!edges.length) return [...locked];

  // When every group can get its first choice there are no remaining tie-breaks.
  const first = edges.filter((e) => e.wish!.priority === 1);
  const groupCount = new Set(edges.map((e) => e.group.id)).size;
  const allFirst = [...locked, ...first.map(pair)];
  if (first.length === groupCount && model.fits(allFirst)) return allFirst;

  const glpk = (solver ??= GLPK());
  const problem: LP = {
    name: 'matching',
    objective: { direction: glpk.GLP_MAX, name: 'score', vars: [] },
    subjectTo: [],
    binaries: edges.map((_, i) => 'x' + i),
  };
  function constrain(vars: Terms, limit: number, type = glpk.GLP_UP) {
    problem.subjectTo.push({
      name: 'c' + problem.subjectTo.length,
      vars,
      bnds: { type, lb: limit, ub: limit },
    });
  }
  const groups = new Map<string, Terms>();
  const topics = new Map<string, Terms>();
  const counts = new Map<string, Terms>();
  const loads = new Map<string, Terms>();
  function append(map: Map<string, Terms>, id: string, name: string, coef = 1) {
    if (!map.has(id)) map.set(id, []);
    map.get(id)!.push({ name, coef });
  }
  const coverage: Terms = [];
  const satisfaction: Terms = [];
  const ranks = new Map<Edge, number>();
  for (const list of model.byTopic.values()) list.forEach((e, i) => ranks.set(e, i + 1));
  edges.forEach((edge, i) => {
    const name = 'x' + i;
    const supervisor = edge.topic.supervisor_id;
    append(groups, edge.group.id, name);
    append(topics, edge.topic.id, name);
    append(counts, supervisor, name);
    append(loads, supervisor, name, edge.group.size);
    const priority = edge.wish!.priority;
    // One more matched group outweighs every possible first-choice bonus.
    coverage.push({ name, coef: groupCount + 1 + Number(priority === 1) });
    satisfaction.push({ name, coef: (6 - priority) * 1000 + Math.round(900 / ranks.get(edge)!) });
  });
  for (const terms of groups.values()) constrain(terms, 1);
  for (const terms of topics.values()) constrain(terms, 1);
  for (const [id, terms] of counts) {
    const quota = state.available.get(id)!;
    constrain(terms, quota.topics);
    constrain(loads.get(id)!, quota.students);
  }

  const deadline = Date.now() + 30000;
  function solveStage(vars: Terms, direction = glpk.GLP_MAX) {
    problem.objective = { name: 'score', direction, vars };
    const seconds = (deadline - Date.now()) / 1000;
    if (seconds <= 0) fail('Quá thời gian tối ưu. Hãy thử thuật toán khác.', 409);
    const { result } = glpk.solve(problem, { msglev: glpk.GLP_MSG_OFF, tmlim: seconds, mipgap: 0 });
    if (result.status !== glpk.GLP_OPT)
      fail('Chưa tìm được nghiệm tối ưu trong thời gian cho phép. Hãy thử thuật toán khác.', 409);
    return result;
  }
  const bestCoverage = Math.round(solveStage(coverage).z);
  constrain(coverage, bestCoverage, glpk.GLP_FX);
  const bestScore = Math.round(solveStage(satisfaction).z);
  constrain(satisfaction, bestScore, glpk.GLP_FX);
  // Minimize the largest projected student load, including fixed pairs and previous rounds.
  for (const [id, terms] of loads) {
    const quota = model.quota.get(id)!;
    const assigned = (quota.assigned ?? 0) + quota.students - state.available.get(id)!.students;
    constrain([...terms, { name: 'peak', coef: -1 }], -assigned);
  }
  const best = solveStage([{ name: 'peak', coef: 1 }], glpk.GLP_MIN);
  const chosen = edges.filter((_, i) => best.vars['x' + i]! > 0.5);
  return [...locked, ...chosen.map(pair)];
}

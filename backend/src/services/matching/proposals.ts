import { allocations, type Model } from './model';
import { pair, type Edge, type Pair, type Config } from './types';

type State = ReturnType<typeof allocations>;

function serial(model: Model, state: State, options: Edge[][]) {
  const earliest = (xs: Edge[]) =>
    xs.reduce((min, e) => {
      const time = e.wish?.registered_at ?? '~';
      return time < min ? time : min;
    }, '~');
  options.sort(
    (a, b) =>
      (b[0]!.group.gpa ?? -1) - (a[0]!.group.gpa ?? -1) ||
      earliest(a).localeCompare(earliest(b)) ||
      model.compare(a[0]!, b[0]!),
  );
  for (const choices of options) {
    const choice = choices.find(state.canAdd);
    if (choice) state.add(choice);
  }
}

function groupProposals(model: Model, state: State, options: Edge[][]) {
  const queue = options.map((choices) => ({ choices, index: 0 }));
  const proposals = new Map(queue.map((item) => [item.choices[0]!.group.id, item]));
  const held = new Map<string, Edge[]>();
  for (const item of queue) {
    const candidate = item.choices[item.index++]!;
    const supervisor = candidate.topic.supervisor_id;
    const previous = held.get(supervisor) ?? [];
    for (const e of previous) state.remove(e);
    const accepted: Edge[] = [];
    for (const e of [...previous, candidate].sort(model.compare)) {
      if (state.canAdd(e)) {
        state.add(e);
        accepted.push(e);
      } else {
        const applicant = proposals.get(e.group.id)!;
        if (applicant.index < applicant.choices.length) queue.push(applicant);
      }
    }
    held.set(supervisor, accepted);
  }
}

function topicProposals(state: State, byTopic: Map<string, Edge[]>) {
  const queue = [...byTopic.values()].map((choices) => ({ choices, index: 0 }));
  const proposals = new Map(queue.map((item) => [item.choices[0]!.topic.id, item]));
  for (const item of queue) {
    while (item.index < item.choices.length) {
      const candidate = item.choices[item.index++]!;
      const old = state.byGroup.get(candidate.group.id);
      if (old && old.wish!.priority <= candidate.wish!.priority) continue;
      if (old) state.remove(old);
      if (state.canAdd(candidate)) {
        state.add(candidate);
        if (old) queue.push(proposals.get(old.topic.id)!);
        break;
      }
      if (old) state.add(old);
    }
  }
}

// A smaller replacement can release quota on a different topic. Each move
// fills a vacancy or strictly improves a group's preference, so this terminates.
function reconsiderVacancies(model: Model, state: State, choices: Edge[]) {
  choices.sort((a, b) => a.wish!.priority - b.wish!.priority || model.compare(a, b));
  let changed;
  do {
    changed = false;
    for (const candidate of choices) {
      if (state.byTopic.has(candidate.topic.id)) continue;
      const old = state.byGroup.get(candidate.group.id);
      if (old && old.wish!.priority <= candidate.wish!.priority) continue;
      if (old) state.remove(old);
      if (state.canAdd(candidate)) {
        state.add(candidate);
        changed = true;
      } else if (old) state.add(old);
    }
  } while (changed);
}

export function propose(model: Model, algorithm: Config['algorithm'], locked: Pair[]) {
  const state = allocations(model, locked);
  const fixed = new Set(state.byGroup.keys());
  const options = [...model.candidates.values()]
    .map((choices) => choices.filter(state.canAdd))
    .filter((choices) => choices.length)
    .sort((a, b) => a[0]!.group.id.localeCompare(b[0]!.group.id));
  if (algorithm === 'SERIAL') {
    serial(model, state, options);
  } else {
    if (algorithm === 'GALE_SHAPLEY_TOPIC') {
      const topics = new Map<string, Edge[]>();
      for (const id of [...model.byTopic.keys()].sort()) {
        const candidates = model.byTopic.get(id)!.filter(state.canAdd);
        if (candidates.length) topics.set(id, candidates);
      }
      topicProposals(state, topics);
    } else {
      groupProposals(model, state, options);
    }
    reconsiderVacancies(model, state, options.flat());
  }
  return [
    ...locked,
    ...[...state.byGroup.values()].filter((e) => !fixed.has(e.group.id)).map(pair),
  ];
}

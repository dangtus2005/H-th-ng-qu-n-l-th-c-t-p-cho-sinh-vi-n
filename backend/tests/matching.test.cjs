const assert = require('node:assert/strict');
const test = require('node:test');
const { solve, summarize, matchingModel, algorithms } = require('../dist/services/matching');

function fixture() {
  return {
    groups: [
      { id: 'a', name: 'A', code: 'A', size: 2, eligible: true, gpa: 4, skills: ['SQL'] },
      { id: 'b', name: 'B', code: 'B', size: 1, eligible: true, gpa: 3, skills: [] },
      { id: 'c', name: 'C', code: 'C', size: 1, eligible: false, gpa: 4, skills: [] },
    ],
    topics: [
      { id: 'x', title: 'X', capacity: 2, supervisor_id: 'u', supervisor: 'U', skills: ['SQL'] },
      { id: 'y', title: 'Y', capacity: 2, supervisor_id: 'v', supervisor: 'V', skills: [] },
    ],
    quota: [
      { supervisor_id: 'u', students: 2, topics: 1 },
      { supervisor_id: 'v', students: 2, topics: 1 },
    ],
    wishes: [
      { group_id: 'a', topic_id: 'x', priority: 1, rank: 2, registered_at: null },
      { group_id: 'a', topic_id: 'y', priority: 2, rank: 1, registered_at: null },
      { group_id: 'b', topic_id: 'y', priority: 1, rank: 2, registered_at: null },
      { group_id: 'b', topic_id: 'x', priority: 2, rank: 1, registered_at: null },
      { group_id: 'c', topic_id: 'x', priority: 1, rank: 1, registered_at: null },
    ],
    declined: [],
  };
}
const config = (algorithm) => ({ algorithm, criteria: ['LECTURER_RANK', 'GPA', 'CODE'] });
const pairs = (result) => result.map((p) => p.group_id + p.topic_id).sort();

test('Gale–Shapley proposes from the selected side', () => {
  const input = fixture();
  assert.deepEqual(pairs(solve(input, config('GALE_SHAPLEY_GROUP'), [])), ['ax', 'by']);
  assert.deepEqual(pairs(solve(input, config('GALE_SHAPLEY_TOPIC'), [])), ['ay', 'bx']);
});

test('ranks competing applicants and measures a feasible blocking pair', () => {
  const input = fixture();
  input.wishes.find((w) => w.group_id === 'b' && w.topic_id === 'x').priority = 1;
  input.wishes.find((w) => w.group_id === 'b' && w.topic_id === 'y').priority = 2;
  const settings = config('GALE_SHAPLEY_GROUP');
  assert.deepEqual(pairs(solve(input, settings, [])), ['ay', 'bx']);
  const previous = [
    { group_id: 'a', topic_id: 'x', locked: false, manual: false },
    { group_id: 'b', topic_id: 'y', locked: false, manual: false },
  ];
  assert.equal(summarize(input, settings, previous).blocking_pairs, 1);
});

test('all algorithms respect shared supervisor quotas, group eligibility and published refusals', () => {
  const input = fixture();
  input.topics[1].supervisor_id = 'u';
  input.declined = [{ group_id: 'a', topic_id: 'x' }];
  for (const algorithm of algorithms) {
    const settings = config(algorithm);
    const result = solve(input, settings, []);
    assert.equal(result.length, 1);
    assert.ok(!pairs(result).includes('ax') && result.every((p) => p.group_id !== 'c'));
    assert.ok(matchingModel(input, settings).fits(result));
  }
});

test('exact optimization can use a second choice to accommodate another group', () => {
  const input = fixture();
  input.wishes = input.wishes.filter((w) => w.group_id !== 'b' || w.topic_id === 'x');
  input.wishes.find((w) => w.group_id === 'b').priority = 1;
  assert.deepEqual(pairs(solve(input, config('SERIAL'), [])), ['ax']);
  assert.deepEqual(pairs(solve(input, config('OPTIMAL'), [])), ['ay', 'bx']);
});

test('reconsiders a rejected wish after a smaller group releases shared quota, regardless of order', () => {
  const input = fixture();
  input.groups[2].eligible = true;
  input.topics[1].supervisor_id = 'u';
  input.quota[0].topics = 2;
  const [a, , b, , c] = input.wishes;
  b.rank = null;
  for (const algorithm of ['GALE_SHAPLEY_GROUP', 'GALE_SHAPLEY_TOPIC']) {
    const settings = config(algorithm);
    for (const order of [
      [a, b, c],
      [b, c, a],
      [c, a, b],
      [b, a, c],
      [a, c, b],
      [c, b, a],
    ]) {
      input.wishes = order;
      const result = solve(input, settings, []);
      assert.deepEqual(pairs(result), ['by', 'cx']);
      assert.equal(summarize(input, settings, result).blocking_pairs, 0);
    }
  }
});

test('optimal prefers two fifth choices to a single first choice and keeps locked pairs', () => {
  const input = fixture();
  input.wishes = [input.wishes[0], input.wishes[1], input.wishes[3]];
  input.wishes[1].priority = 5;
  input.wishes[2].priority = 5;
  const settings = config('OPTIMAL');
  assert.deepEqual(pairs(solve(input, settings, [])), ['ay', 'bx']);
  const locked = [{ group_id: 'a', topic_id: 'x', locked: true, manual: true }];
  assert.deepEqual(solve(input, settings, locked), locked);
});

test('unranked applicants use the chosen criteria, then registration time and stable codes', () => {
  const input = fixture();
  input.wishes = [input.wishes[0], input.wishes[3]];
  for (const wish of input.wishes) wish.rank = null;
  input.wishes[0].registered_at = '2026-05-02T00:00:00Z';
  input.wishes[1].registered_at = '2026-05-01T00:00:00Z';
  const settings = { algorithm: 'GALE_SHAPLEY_GROUP', criteria: ['LECTURER_RANK'] };
  assert.deepEqual(pairs(solve(input, settings, [])), ['bx']);
  settings.criteria.push('GPA');
  assert.deepEqual(pairs(solve(input, settings, [])), ['ax']);
  input.wishes[1].rank = 2;
  assert.deepEqual(pairs(solve(input, settings, [])), ['bx']);
});

test('skill aliases match once, without treating Java and JavaScript as the same skill', () => {
  const input = fixture();
  input.wishes = [input.wishes[0], input.wishes[3]];
  input.groups[0].skills = ['Java', 'PostgreSQL'];
  input.groups[1].skills = ['JS', 'postgres', 'node js'];
  input.topics[0].skills = ['JavaScript', 'js', 'postgresql', 'Node.js'];
  const settings = { algorithm: 'GALE_SHAPLEY_GROUP', criteria: ['SKILLS'] };
  assert.deepEqual(pairs(solve(input, settings, [])), ['bx']);
  input.groups[1].skills = ['JavaScript'];
  input.topics[0].skills = ['JavaScript', 'js', 'PostgreSQL'];
  assert.deepEqual(pairs(solve(input, settings, [])), ['ax']);
});

test('optimal prioritizes first choices before satisfaction and then minimizes peak load', () => {
  const input = fixture();
  const settings = config('OPTIMAL');
  const [ax, ay, by, bx] = input.wishes;
  by.priority = 5;
  bx.priority = 2;
  ay.priority = 2;
  // Two second choices have higher total utility than a first plus a fifth choice.
  assert.deepEqual(pairs(solve(input, settings, [])), ['ax', 'by']);
  by.priority = 2;
  bx.priority = 1;
  ax.rank = 1;
  ay.rank = 1;
  bx.rank = 2;
  by.rank = 2;
  input.quota[0].assigned = 4;
  assert.deepEqual(pairs(solve(input, settings, [])), ['ay', 'bx']);
  input.quota[0].assigned = 0;
  input.quota[1].assigned = 4;
  assert.deepEqual(pairs(solve(input, settings, [])), ['ax', 'by']);
});

test('optimal solves competing wishes above the former 25-group limit', () => {
  const input = { groups: [], topics: [], wishes: [], quota: [], declined: [] };
  for (let i = 0; i < 16; i++) {
    const block = fixture();
    for (const group of block.groups.slice(0, 2)) input.groups.push({ ...group, id: group.id + i });
    for (const topic of block.topics)
      input.topics.push({ ...topic, id: topic.id + i, supervisor_id: topic.supervisor_id + i });
    for (const q of block.quota) input.quota.push({ ...q, supervisor_id: q.supervisor_id + i });
    for (const wish of [block.wishes[0], block.wishes[1], block.wishes[3]])
      input.wishes.push({ ...wish, group_id: wish.group_id + i, topic_id: wish.topic_id + i });
  }
  const settings = config('OPTIMAL');
  const result = solve(input, settings, []);
  assert.equal(result.length, 32);
  assert.ok(matchingModel(input, settings).fits(result));
});

test('explains each wish separately including prior refusals, capacity and locked assignments', () => {
  const input = fixture();
  input.declined.push({ group_id: 'a', topic_id: 'y' });
  input.topics[0].capacity = 1;
  const locked = [{ group_id: 'b', topic_id: 'y', locked: true, manual: true }];
  const stats = summarize(input, config('GALE_SHAPLEY_GROUP'), locked);
  assert.match(stats.wish_details.a[0].reason, /sức chứa/);
  assert.match(stats.wish_details.a[1].reason, /từ chối/);
  assert.match(stats.wish_details.b[0].reason, /thủ công/);
  assert.match(stats.wish_details.b[1].reason, /khóa/);
  assert.match(stats.wish_details.c[0].reason, /đủ điều kiện/);
});

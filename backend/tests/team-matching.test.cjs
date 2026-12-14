const test = require('node:test');
const assert = require('node:assert/strict');
const { solveTeams, defaults } = require('../dist/services/team-matching');

function student(id, patch = {}) {
  return {
    id,
    skills: [],
    desired_skills: [],
    directions: ['Web'],
    slots: ['EVENING'],
    preferred_role: 'Backend',
    mode: 'EITHER',
    willing_leader: false,
    ...patch,
  };
}
function solve(students, options = {}, excluded = []) {
  return solveTeams({ students, excluded }, { ...defaults, ...options });
}
test('maximize coverage before taking the highest scoring pair', () => {
  const result = solve(
    [
      student('a', { skills: ['JS'], desired_skills: ['SQL'] }),
      student('b', { skills: ['SQL'], desired_skills: ['javascript'] }),
      student('c'),
      student('d'),
    ],
    {},
    ['a/d', 'b/c', 'c/d'],
  );
  assert.deepEqual(
    result.teams.map((t) => t.ids),
    [
      ['a', 'c'],
      ['b', 'd'],
    ],
  );
  assert.deepEqual(result.unmatched, []);
});
test('skills, aliases, roles and leader preference determine a perfect match', () => {
  const first = student('a', { skills: ['JS'], desired_skills: ['Postgres'], directions: ['AI'] });
  const second = student('b', {
    skills: ['PostgreSQL'],
    desired_skills: ['javascript'],
    directions: ['Trí tuệ nhân tạo'],
    preferred_role: 'Frontend',
    willing_leader: true,
  });
  const { teams } = solve([first, second], { threshold: 100 });
  assert.equal(teams[0].score, 100);
  assert.equal(teams[0].leader_id, 'b');
  assert.equal(solve([first, student('c')]).teams.length, 0);
});
test('same scores favor earlier signups and optional triples cover the odd student', () => {
  const list = ['a', 'b', 'c'].map((id) => student(id));
  assert.equal(solve(list).unmatched[0].id, 'c');
  assert.equal(solve(list, { triples: true }).teams[0].ids.length, 3);
  assert.equal(solve(list, { triples: true }, ['a/b']).unmatched.length, 1);
});
test('no common availability or conflicting modes prevent matching even at threshold zero', () => {
  const list = [
    student('a', { slots: ['MORNING', 'EVENING'] }),
    student('b', { slots: ['MORNING', 'WEEKEND'] }),
    student('c', { slots: ['WEEKEND', 'EVENING'] }),
  ];
  assert.equal(solve(list, { triples: true, threshold: 0 }).unmatched.length, 1);
  assert.equal(
    solve([student('a', { mode: 'ONLINE' }), student('b', { mode: 'ONSITE' })], { threshold: 0 })
      .teams.length,
    0,
  );
  assert.equal(
    solve([student('a'), student('b', { slots: ['MORNING'] })], { threshold: 0 }).teams.length,
    0,
  );
});

test('a large identical cohort can form pairs and a final triple without enumerating all triples', () => {
  const list = Array.from({ length: 501 }, (_, i) => student(String(i)));
  const result = solve(list, { triples: true });
  assert.equal(result.teams.length, 250);
  assert.equal(result.unmatched.length, 0);
  assert.equal(new Set(result.teams.flatMap((t) => t.ids)).size, 501);
});
test('a triple uses the mean of all three pair scores and requires every pair to qualify', () => {
  const list = [student('a'), student('b'), student('c', { preferred_role: 'Frontend' })];
  assert.equal(solve(list, { triples: true }).teams[0].score, 82);
  assert.equal(solve(list, { triples: true, threshold: 80 }).unmatched.length, 1);
});

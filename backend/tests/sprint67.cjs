const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  { spawnSync } = require('node:child_process');
// Run against the team's Sprint 1–3 demo snapshot (plain pg_dump).
// node tests/sprint67.cjs <snapshot.sql>; set PSQL_BIN when psql is outside PATH.
// Set PLAYWRIGHT_MODULE and optionally CHROME_BIN to include browser checks.
const fixture = process.argv[2] && path.resolve(process.argv[2]);
if (!fixture || !fs.existsSync(fixture))
  throw Error('Cần cung cấp đường dẫn bản SQL dữ liệu mẫu Sprint 1–3.');
process.chdir(path.join(__dirname, '..'));
const req = require('node:module').createRequire(path.resolve('package.json'));
req('dotenv').config({ quiet: true });
const { Client } = req('pg'),
  admin = new Client({ connectionString: process.env.DATABASE_URL });
const name = 'qlth_s67_test_' + require('node:crypto').randomBytes(8).toString('hex'),
  url = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  throw Error('Kiểm thử cần PostgreSQL cục bộ.');
let pool,
  server,
  created = false,
  checks = 0;
async function run() {
  await admin.connect();
  await admin.query('CREATE DATABASE ' + name);
  created = true;
  url.pathname = '/' + name;
  process.env.DATABASE_URL = url.href;
  const restored = spawnSync(
    process.env.PSQL_BIN || 'psql',
    ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', '-'],
    {
      env: {
        ...process.env,
        PGHOST: url.hostname,
        PGPORT: url.port || '5432',
        PGDATABASE: name,
        PGUSER: decodeURIComponent(url.username),
        PGPASSWORD: decodeURIComponent(url.password),
      },
      input: fs.readFileSync(fixture),
      windowsHide: true,
    },
  );
  if (restored.error) throw restored.error;
  if (restored.status !== 0) throw Error('Không khôi phục được bản dữ liệu mẫu.');
  pool = req('./dist/config/db').pool;
  for (const f of [
    '011_thesis_tasks.sql',
    '012_thesis_followup.sql',
    '013_internship_weekly_difficulties.sql',
    '014_defense_and_requests.sql',
    '014_defense_and_requests.sql',
  ])
    await pool.query(fs.readFileSync('migrations/' + f, 'utf8'));
  const q = async (s, p) => (await pool.query(s, p)).rows;
  const [a] = await q(
    'select a.*,g.leader_id,c.faculty_id from thesis_assignments a join student_groups g on g.id=a.group_id join campaigns c on c.id=a.campaign_id where g.leader_id is not null limit 1',
  );
  if (!a) throw Error('no fixture assignment');
  await q("update campaigns set status='IN_PROGRESS' where id=$1", [a.campaign_id]);
  await q("update thesis_assignments set status='IN_PROGRESS' where id=$1", [a.id]);
  await q('delete from campaign_results where campaign_id=$1', [a.campaign_id]);
  const [m] = await q(
    "insert into campaign_milestones(campaign_id,phase,title,start_at,end_at,sequence_order) values($1,'FINAL_SUBMISSION','Sprint 4 test',now()-interval '1 day',now()+interval '1 hour',99) on conflict(campaign_id,phase) do update set start_at=excluded.start_at,end_at=excluded.end_at,is_locked_override=false returning id",
    [a.campaign_id],
  );
  await q('delete from submissions where assignment_id=$1 and milestone_id=$2', [a.id, m.id]);
  server = req('./dist/server').app.listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
  async function call(route, token, body, expected = 200) {
    const multi = body instanceof FormData;
    const res = await fetch(base + route, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(!multi && body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: multi ? body : body ? JSON.stringify(body) : undefined,
    });
    const data = res.headers.get('content-type')?.includes('application/json')
      ? await res.json()
      : await res.text();
    assert.equal(
      res.status,
      expected,
      route + ' ' + (res.status === expected ? '' : JSON.stringify(data)),
    );
    checks++;
    return data;
  }
  async function login(id, role) {
    const password = require('node:crypto').randomUUID();
    const [u] = await q(
      'update users set password_hash=$2,is_active=true where id=$1 returning email',
      [id, await req('bcryptjs').hash(password, 4)],
    );
    const s = await call('/auth/login', null, { email: u.email, password });
    if (s.active_role.role_code === role) return s.access_token;
    const selected = s.available_roles.find((item) => item.role_code === role);
    assert(selected, 'fixture missing role ' + role);
    const session = await call('/auth/switch-role', s.access_token, {
      user_role_id: selected.user_role_id,
    });
    return session.access_token;
  }
  const gv = await login(a.supervisor_id, 'LECTURER'),
    sv = await login(a.leader_id, 'STUDENT');
  const id = a.campaign_id,
    cr = '/campaigns/' + id,
    defRoute = cr + '/defense/' + a.id,
    ex = cr + '/exceptions';
  const [adminUser] = await q(
    "select ur.user_id id from user_roles ur join roles r on r.id=ur.role_id where r.code='SYSTEM_ADMIN' and ur.is_default limit 1",
  );
  const k = await login(adminUser.id, 'SYSTEM_ADMIN');
  const faculty = a.faculty_id,
    [dep] = await q('select id from departments where faculty_id=$1 limit 1', [faculty]);
  const makeTeacher = async (n) => {
    const [u] = await q('insert into users(code,email,full_name) values($1,$2,$1) returning id', [
      'Teacher' + n,
      'teacher' + n + '@example.invalid',
    ]);
    await q(
      "insert into lecturer_profiles(user_id,department_id,specialization) values($1,$2,'Web')",
      [u.id, dep.id],
    );
    await q(
      "insert into user_roles(user_id,role_id,is_default,faculty_id) select $1,id,true,$2 from roles where code='LECTURER'",
      [u.id, faculty],
    );
    return { ...u, token: await login(u.id, 'LECTURER') };
  };
  const review = await makeTeacher(1),
    chair = await makeTeacher(2),
    sec = await makeTeacher(3);
  const methods = async (method, path, t, b, code = 200) => {
    const multi = b instanceof FormData;
    const r = await fetch(base + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + t,
        ...(!multi && b ? { 'Content-Type': 'application/json' } : {}),
      },
      body: multi ? b : b ? JSON.stringify(b) : undefined,
    });
    const data = r.headers.get('content-type')?.includes('application/json')
      ? await r.json()
      : await r.text();
    assert.equal(
      r.status,
      code,
      method + ' ' + path + ' ' + (r.status === code ? '' : JSON.stringify(data)),
    );
    checks++;
    return data;
  };
  const post = (path, t, b, code) => methods('POST', path, t, b, code),
    get = (path, t, code) => methods('GET', path, t, null, code);
  const reqEx = async (type, extra = {}) =>
    (await post(ex, sv, { reason: 'Kiểm thử đơn', type, ...extra }, 201)).id;
  const vote = (id, t, decision = 'approve', code = 200) =>
    post(ex + '/' + id, t, { decision, comment: 'Đã kiểm tra' }, code);
  let data = await get(ex, sv);
  assert(data.milestones.length);
  let rid = await reqEx('EXTEND_DEADLINE', {
    target: m.id,
    until: new Date(Date.now() + 7 * 86400000).toISOString(),
  });
  await vote(rid, k, 'approve', 403);
  await vote(rid, gv);
  await vote(rid, k);
  await vote(rid, k, 'approve', 409);
  assert.equal(
    (
      await q('select * from timeline_overrides where milestone_id=$1 and target_user_id=$2', [
        m.id,
        a.leader_id,
      ])
    ).length,
    1,
  );
  let reject = await reqEx('WITHDRAW_COURSE');
  await vote(reject, gv, 'reject');
  let cancel = await reqEx('WITHDRAW_COURSE');
  await vote(cancel, sv, 'cancel');
  await q("update thesis_assignments set status='ALLOWED_TO_DEFEND' where id=$1", [a.id]);
  let defer = await reqEx('DEFER_DEFENSE');
  await vote(defer, gv);
  await vote(defer, k);
  assert.equal(
    (await q('select status from thesis_assignments where id=$1', [a.id]))[0].status,
    'BANNED_FROM_DEFENSE',
  );
  await q("update thesis_assignments set status='ALLOWED_TO_DEFEND' where id=$1", [a.id]);
  const [newTopic] = await q(
    `insert into topics(campaign_id,department_id,supervisor_id,proposed_by_id,source,title_vi,description,status,max_students)
 select campaign_id,department_id,supervisor_id,proposed_by_id,source,'Đề tài thay thế','Kiểm thử','APPROVED',max_students from topics where id=$1 returning id`,
    [a.topic_id],
  );
  let change = await reqEx('CHANGE_TOPIC', { target: newTopic.id });
  await vote(change, gv);
  await vote(change, k);
  assert.equal(
    (await q('select topic_id from thesis_assignments where id=$1', [a.id]))[0].topic_id,
    newTopic.id,
  );
  await q(
    'insert into lecturer_quotas(campaign_id,lecturer_id,max_students,max_topics) values($1,$2,50,30) on conflict do nothing',
    [id, chair.id],
  );
  change = await reqEx('CHANGE_SUPERVISOR', { target: chair.id });
  await vote(change, gv);
  await vote(change, k);
  assert.equal(
    (await q('select supervisor_id from thesis_assignments where id=$1', [a.id]))[0].supervisor_id,
    chair.id,
  );
  await q(
    'insert into lecturer_quotas(campaign_id,lecturer_id,max_students,max_topics) values($1,$2,50,30) on conflict(campaign_id,lecturer_id) do update set max_students=50,max_topics=30',
    [id, a.supervisor_id],
  );
  change = await reqEx('CHANGE_SUPERVISOR', { target: a.supervisor_id });
  await vote(change, chair.token);
  await vote(change, k);
  const [ip] = await q("SELECT id FROM campaigns WHERE code='TTCN_01'");
  const [company1] = await q(
    "insert into companies(name,managing_faculty_id,is_verified) select 'Công ty A',faculty_id,true from campaigns where id=$1 returning id",
    [ip.id],
  );
  const [company2] = await q(
    "insert into companies(name,managing_faculty_id,is_verified) select 'Công ty B',faculty_id,true from campaigns where id=$1 returning id",
    [ip.id],
  );
  const [isv] = await q("select id from users where code='DAMH_KHMT_SV1'"),
    [igv] = await q("select id from users where code='DAMH_KHMT_GV1'");
  const it = await login(isv.id, 'STUDENT'),
    itr = await login(igv.id, 'LECTURER');
  await q(
    'insert into campaign_enrollments(campaign_id,student_id) values($1,$2) on conflict do nothing',
    [ip.id, isv.id],
  );
  await q(
    "insert into internship_placements(campaign_id,student_id,company_id,supervisor_lecturer_id,status,source) values($1,$2,$3,$4,'APPROVED','SCHOOL_ASSIGNED') on conflict(campaign_id,student_id) do update set status='APPROVED',supervisor_lecturer_id=excluded.supervisor_lecturer_id,company_id=excluded.company_id",
    [ip.id, isv.id, company1.id, igv.id],
  );
  const ix = '/campaigns/' + ip.id + '/exceptions';
  async function act(t, b, code) {
    return post(ix, t, b, code);
  }
  const cReq = await act(
    it,
    { type: 'CHANGE_COMPANY', target: company2.id, reason: 'Đổi nơi thực tập' },
    201,
  );
  await post(ix + '/' + cReq.id, itr, { decision: 'approve', comment: 'đồng ý' });
  await post(ix + '/' + cReq.id, k, { decision: 'approve', comment: 'đã kiểm tra' });
  assert.equal(
    (
      await q(
        'select company_id from internship_placements where campaign_id=$1 and student_id=$2',
        [ip.id, isv.id],
      )
    )[0].company_id,
    company2.id,
  );
  const wReq = await act(it, { type: 'WITHDRAW_COURSE', reason: 'Đơn xin rút' }, 201);
  await post(ix + '/' + wReq.id, k, { decision: 'approve', comment: 'duyệt' });
  assert.equal(
    (
      await q(
        'select status from campaign_eligible_students where campaign_id=$1 and student_id=$2',
        [ip.id, isv.id],
      )
    )[0].status,
    'DROPPED_OUT',
  );
  assert.equal(
    (
      await q('select status from internship_placements where campaign_id=$1 and student_id=$2', [
        ip.id,
        isv.id,
      ])
    )[0].status,
    'CANCELLED',
  );

  const templates = {};
  for (const slot of ['THESIS_COUNCIL', 'THESIS_REVIEWER']) {
    const rb = {
      name: 'Bảo vệ ' + slot,
      target: slot,
      criteria: [
        { title: 'Báo cáo', max: 10, weight: 60, levels: '0: thiếu; 10: đạt đủ' },
        { title: 'Trả lời', max: 10, weight: 40 },
      ],
    };
    await post(cr + '/rubrics', k, { ...rb, criteria: [rb.criteria[0]] }, 400);
    const r = await post(cr + '/rubrics', k, rb, 201);
    assert(r.criteria[0].levels);
    await methods('PUT', cr + '/rubrics/' + slot, k, { template_id: r.id });
    templates[slot] = r.id;
  }
  const begin = new Date();
  begin.setUTCHours(3, 0, 0, 0);
  if (begin <= new Date()) begin.setUTCDate(begin.getUTCDate() + 1);
  const sched = {
    name: 'Hội đồng kiểm thử',
    room: 'P101',
    reviewer_id: review.id,
    chair_id: chair.id,
    secretary_id: sec.id,
    start_time: begin.toISOString(),
    end_time: new Date(begin.getTime() + 3600000).toISOString(),
  };
  await post(defRoute + '/schedule', sv, sched, 403);
  await post(defRoute + '/schedule', k, { ...sched, chair_id: a.supervisor_id }, 400);
  await post(defRoute + '/schedule', k, sched);
  await post(defRoute + '/schedule', k, sched, 409);
  const [otherAssignment] = await q(
    'select a.id from thesis_assignments a where a.campaign_id=$1 and a.id<>$2 and not exists(select from defense_schedules ds where ds.assignment_id=a.id) limit 1',
    [id, a.id],
  );
  let otherId = otherAssignment?.id;
  if (!otherId) {
    const [newGroup] = await q(
      `insert into student_groups(campaign_id,leader_id,name)
 select $1,u.id,'Nhóm kiểm tra trùng lịch' from users u join student_profiles p on p.user_id=u.id
 where not exists(select from group_members m where m.student_id=u.id and m.campaign_id=$1) limit 1 returning id`,
      [id],
    );
    const [nextTopic] = await q(
      `insert into topics(campaign_id,department_id,supervisor_id,proposed_by_id,source,title_vi,description,status,max_students)
 select campaign_id,department_id,supervisor_id,proposed_by_id,source,'Đề tài khác','Kiểm thử','ASSIGNED',max_students from topics where id=$1 returning id`,
      [a.topic_id],
    );
    otherId = (
      await q(
        'insert into thesis_assignments(campaign_id,group_id,topic_id,supervisor_id) values($1,$2,$3,$4) returning id',
        [id, newGroup.id, nextTopic.id, a.supervisor_id],
      )
    )[0].id;
  }
  await q("update thesis_assignments set status='ALLOWED_TO_DEFEND',supervisor_id=$2 where id=$1", [
    otherId,
    a.supervisor_id,
  ]);
  await post(cr + '/defense/' + otherId + '/schedule', k, sched, 409);
  await post(cr + '/defense/' + otherId + '/schedule', k, { ...sched, room: 'P202' }, 409);
  const later = {
    ...sched,
    start_time: sched.end_time,
    end_time: new Date(Date.parse(sched.end_time) + 900000).toISOString(),
  };
  if (
    new Date(later.start_time).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) ===
    new Date(later.end_time).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
  ) {
    await post(cr + '/defense/' + otherId + '/schedule', k, later);
    const pair = await q(
      'select council_id,presentation_order from defense_schedules where assignment_id=any($1::uuid[]) order by presentation_order',
      [[a.id, otherId]],
    );
    assert.equal(pair.length, 2);
    assert.equal(pair[0].council_id, pair[1].council_id);
  }

  const ns = req('./dist/services/campaign-notices');
  await ns.defenseReminders();
  await ns.defenseReminders();
  assert.equal(
    (
      await q("select * from notifications where type='DEFENSE_REMINDER' and recipient_id=$1", [
        a.leader_id,
      ])
    ).length,
    1,
  );
  const [info] = (await get(cr + '/defense', sv)).assignments.filter((x) => x.id === a.id);
  assert.equal(info.members.length, 3);
  assert.equal((await get(cr + '/defense', sv)).grades.length, 0);
  const grade = {
    student_id: info.students[0].id,
    slot: 'THESIS_COUNCIL',
    template_id: templates.THESIS_COUNCIL,
    scores: [8, 9],
    comment: 'Tốt',
  };
  await post(defRoute + '/grade', gv, grade, 403);
  await post(defRoute + '/grade', chair.token, grade, 409);
  await q(
    "update defense_schedules set start_time=now()-interval '1 hour',end_time=now()+interval '1 hour' where assignment_id=$1",
    [a.id],
  );
  await post(defRoute + '/minutes', sec.token, { minutes: 'Chưa đủ phiếu' }, 409);
  await post(defRoute + '/grade', chair.token, { ...grade, scores: [11, 1] }, 400);
  for (const s of info.students) {
    for (const [slot, t] of [
      ['THESIS_COUNCIL', chair.token],
      ['THESIS_COUNCIL', review.token],
      ['THESIS_COUNCIL', sec.token],
      ['THESIS_REVIEWER', review.token],
    ])
      await post(defRoute + '/grade', t, {
        ...grade,
        slot,
        template_id: templates[slot],
        student_id: s.id,
      });
  }
  await post(defRoute + '/minutes', sec.token, { minutes: 'Thông qua', revision: 'Sửa tên bảng' });
  await post(defRoute + '/grade', chair.token, grade, 409);
  await methods('PUT', cr + '/results/weights', k, {
    weights: { THESIS_COUNCIL: 60, THESIS_REVIEWER: 40 },
  });
  const result = await get(cr + '/results', k);
  assert.equal(result.grades.find((r) => r.student_id === a.leader_id).final_numeric_score, 8.4);
  await q("delete from campaign_milestones where campaign_id=$1 and phase='POST_DEFENSE_ARCHIVE'", [
    id,
  ]);
  function upload(content) {
    const f = new FormData();
    f.set('document', new Blob([content]), 'final.pdf');
    return f;
  }
  await post(defRoute + '/deposit', sv, upload('bad'), 400);
  await post(defRoute + '/deposit', sv, upload('%PDF-1.4 fixture'));
  assert.match(await get(defRoute + '/file', gv), /%PDF/);
  await post(defRoute + '/accept', sv, {}, 403);
  await post(defRoute + '/accept', gv, {});
  await post(defRoute + '/deposit', sv, upload('%PDF-1.4 fixture'), 409);
  assert.equal(
    (await q('select status from thesis_assignments where id=$1', [a.id]))[0].status,
    'COMPLETED',
  );
  for (const [scope, target] of [
    ['campaign', null],
    ['group', a.group_id],
    [
      'class',
      (await q('select class_name from student_profiles where user_id=$1', [a.leader_id]))[0]
        .class_name,
    ],
  ]) {
    if (scope === 'class' && !target)
      await q("update student_profiles set class_name='TEST_CLASS' where user_id=$1", [
        a.leader_id,
      ]);
    const n = await post(cr + '/broadcast', k, {
      scope,
      target: target || 'TEST_CLASS',
      title: 'Thông báo kiểm thử',
      content: 'Lịch mới',
    });
    assert(n.count > 0);
  }
  await post(cr + '/broadcast', sv, { scope: 'campaign', title: 'test', content: 'test' }, 403);
  const mailEvents = [];
  await q("update notifications set email_next_attempt=null where type<>'ANNOUNCEMENT'");
  await ns.deliverEmails({
    sendMail: async (m) => {
      mailEvents.push(m);
      return {};
    },
  });
  assert(mailEvents.length > 0);
  const activity = await get(cr + '/results/activity', k);
  assert(activity.some((r) => r.action === 'DEFENSE_GRADE'));
  assert(activity.some((r) => r.action === 'DECIDE_EXCEPTION'));
  await get('/admin/audit', sv, 403);
  await get('/admin/audit', k);
  console.log(
    'PASS defense scoring, minutes, deposit, 2-step extension/defer, broadcasts, reminders, audit',
  );

  const audits = await get('/admin/audit?filter=DEFENSE_GRADE', k);
  assert(audits.length > 0 && audits.every((x) => x.action === 'DEFENSE_GRADE'));
  await q('update campaign_results set published_at=now() where campaign_id=$1', [id]);
  const [fg] = await q(
    'insert into final_grades(campaign_id,student_id,assignment_id,final_numeric_score,is_published) values($1,$2,$3,8.4,true) on conflict(campaign_id,student_id) do update set is_published=true,is_final_locked=false returning id',
    [id, a.leader_id, a.id],
  );
  await post(cr + '/results/appeals', sv, { reason: 'Xin kiểm tra lại phiếu' }, 201);
  const [appeal] = await q(
    "select id from grade_appeals where final_grade_id=$1 and status='PENDING'",
    [fg.id],
  );
  await methods('PATCH', cr + '/results/appeals/' + appeal.id, k, {
    decision: 'approve',
    score: 8.6,
    note: 'Đã đối chiếu phiếu',
  });
  assert.equal(
    Number((await get(cr + '/results', sv)).grades.find((x) => x.id === fg.id).final_numeric_score),
    8.6,
  );
  if (process.env.PLAYWRIGHT_MODULE) {
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN,
      headless: true,
    });
    try {
      for (const [token, pageName, content] of [
        [sv, 'defense', 'Đã nghiệm thu lưu chiểu'],
        [k, 'exceptions', 'Gửi thông báo'],
        [review.token, 'defense', 'Biên bản hội đồng'],
      ]) {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.context().addCookies([{
          name: 'qlth_session', value: token, domain: new URL(base).hostname,
          path: '/api/v1', httpOnly: true,
        }]);
        await page.goto(base.replace('/api/v1', '') + '/#' + pageName);
        await page.locator('[data-campaign]').selectOption(id);
        await page.getByText(content, { exact: true }).first().waitFor({ timeout: 7000 });
        if (pageName === 'exceptions') {
          const f = page.locator('form[data-action="/broadcast"]');
          await f.locator('[name=scope]').selectOption('group');
          await f.locator('[name=target]').selectOption(a.group_id);
          await f.locator('[name=title]').fill('Thông báo từ giao diện');
          await f.locator('[name=content]').fill('Xác nhận trình duyệt gửi đúng nhóm');
          await Promise.all([
            page.waitForResponse((r) => r.url().endsWith('/broadcast') && r.status() === 200),
            f.locator('button').click(),
          ]);
        }
        assert.equal(errors.length, 0, errors.join('\n'));
        await page.close();
      }
    } finally {
      await browser.close();
    }
    console.log('PASS Chrome: student, lecturer, manager, group announcement');
  } else console.log('SKIP Chrome: set PLAYWRIGHT_MODULE');
  console.log('PASS change topic/supervisor/company, withdrawal, grade appeal, audit search');

  const net = require('node:net');
  const delivered = [];
  const smtp = net.createServer((socket) => {
    socket.setEncoding('utf8');
    socket.write('220 localhost test SMTP\r\n');
    let buffer = '',
      data = null;
    socket.on('data', (chunk) => {
      buffer += chunk;
      let n;
      while ((n = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, n);
        buffer = buffer.slice(n + 2);
        if (data !== null) {
          if (line === '.') {
            delivered.push(data);
            data = null;
            socket.write('250 queued\r\n');
          } else data += line + '\n';
          continue;
        }
        if (/^EHLO|^HELO/i.test(line)) socket.write('250 localhost\r\n');
        else if (/^DATA/i.test(line)) {
          data = '';
          socket.write('354 send message\r\n');
        } else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('250 OK\r\n');
      }
    });
  });
  await new Promise((ok) => smtp.listen(0, '127.0.0.1', ok));
  try {
    Object.assign(process.env, {
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.address().port),
      SMTP_SECURE: 'false',
      SMTP_FROM: 'robot@example.invalid',
      SMTP_USER: '',
    });
    await q('update notifications set email_next_attempt=null');
    const [message] = await q(
      "insert into notifications(recipient_id,title,content,type) values($1,'SMTP test','Synthetic data','TEST') returning id",
      [a.leader_id],
    );
    assert.equal(await ns.deliverEmails(), 1);
    assert.equal(delivered.length, 1);
    assert(delivered[0].includes('Synthetic data'));
    assert(
      (await q('select is_email_sent from notifications where id=$1', [message.id]))[0]
        .is_email_sent,
    );
  } finally {
    await new Promise((ok) => smtp.close(ok));
  }
  console.log('PASS local SMTP envelope and stored delivery receipt');

  console.log('PASS ' + checks + ' HTTP checks');
}
run()
  .catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (server) await new Promise((ok) => server.close(ok));
    if (pool) await pool.end();
    if (created) await admin.query('DROP DATABASE ' + name);
    await admin.end();
  });

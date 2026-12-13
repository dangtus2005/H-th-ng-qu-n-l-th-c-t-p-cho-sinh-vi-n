// Continuation of the two real assignments created by sprint3-topics.cjs.
const assert = require('node:assert/strict');
module.exports = async function ({
  base,
  pool,
  ids,
  createUser,
  prefix,
  password,
  student,
  ineligibleStudent: second,
  lecturer,
  facultyManager: k,
  departmentHead,
}) {
  const sql = async (query, args) => (await pool.query(query, args)).rows[0];
  let checks = 0;
  async function api(who, route, body, status = 200, method = body ? 'POST' : 'GET') {
    const form = body instanceof FormData;
    const r = await fetch(base + '/api/v1' + route, {
      method,
      headers: {
        Authorization: 'Bearer ' + who.token,
        ...(!form && body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: form ? body : JSON.stringify(body),
    });
    const value = r.headers.get('content-type')?.includes('application/json')
      ? await r.json()
      : Buffer.from(await r.arrayBuffer());
    assert.equal(
      r.status,
      status,
      method + ' ' + route + ' ' + (value?.message || value?.error || ''),
    );
    checks++;
    return value;
  }
  function upload(milestone, content = '%PDF-1.4\n% QA\n%%EOF') {
    const f = new FormData();
    f.set('milestone_id', milestone);
    f.set('document', new Blob([content], { type: 'application/pdf' }), 'demo.pdf');
    return f;
  }
  const milestone = async (id, phase) =>
    (
      await sql(
        "INSERT INTO campaign_milestones(campaign_id,phase,title,start_at,end_at,sequence_order) VALUES($1,$2::milestone_phase_enum,$2::text,now()-interval '1 day',now()+interval '1 day',9) RETURNING id",
        [id, phase],
      )
    ).id;
  async function rubric(root, target, slot = target) {
    const { id } = await api(
      k,
      root + '/rubrics',
      {
        name: target,
        target,
        criteria: [
          { title: 'Sản phẩm', max: 10, weight: 60 },
          { title: 'Báo cáo', max: 10, weight: 40 },
        ],
      },
      201,
    );
    await api(k, root + '/rubrics/' + slot, { template_id: id }, 200, 'PUT');
    return id;
  }
  async function finish(root, who, weights, expected) {
    const path = root + '/results';
    await api(k, path + '/weights', { weights }, 200, 'PUT');
    assert.equal((await api(who, path)).grades.length, 0);
    await api(k, path + '/publish', {});
    const { grades } = await api(who, path);
    assert.equal(grades.length, 1);
    assert.equal(Number(grades[0].final_numeric_score), expected);
    await api(who, path + '/appeals', { reason: 'Đề nghị đối chiếu điểm' }, 201);
    await api(k, path + '/lock', {}, 409);
    const appeal = (await api(who, path)).grades[0].appeals[0];
    await api(
      k,
      path + '/appeals/' + appeal.id,
      { decision: 'reject', note: 'Đã đối chiếu các thành phần' },
      200,
      'PATCH',
    );
    await api(k, path + '/lock', {});
    assert.equal((await api(who, path)).grades[0].is_final_locked, true);
    await api(k, path + '/weights', { weights }, 409, 'PUT');
  }

  const root = '/campaigns/' + ids.campaign;
  const reports = root + '/thesis-reports';
  const m = await milestone(ids.campaign, 'FINAL_SUBMISSION');
  const template_id = await rubric(root, 'THESIS_SUPERVISOR', 'FINAL_SUBMISSION');
  const [a] = (await api(student, reports)).assignments;
  const path = reports + '/assignments/' + a.id;
  await api(second, path, undefined, 404);
  await api(lecturer, path + '/progress/tasks', { title: 'Hoàn thiện tài liệu', milestone_id: m });
  await api(lecturer, path + '/progress/appointments', {
    starts_at: new Date(Date.now() + 3600000),
    location: 'A1',
    agenda: 'Rà soát',
  });
  await api(student, path + '/progress/meetings', { work_done: 'Bản thử', next_plan: 'Nộp bài' });
  const info = await api(student, path);
  assert.equal(info.appointments.length, 1);
  await api(student, path + '/progress/complete-task', { item_id: info.tasks[0].id });
  await api(lecturer, path + '/progress/confirm-meeting', { item_id: info.meetings[0].id });
  await api(student, path, upload(m, 'invalid'), 400);
  const v1 = await api(student, path, upload(m), 201);
  await api(
    lecturer,
    reports + '/' + v1.id + '/feedback',
    { content: 'Bổ sung kết quả', approved: false },
    201,
  );
  await sql(
    "UPDATE campaign_milestones SET end_at=now()-interval '10 minutes',hard_deadline_at=now()+interval '1 hour' WHERE id=$1",
    [m],
  );
  for (const who of [student, second]) {
    const assignment = (await api(who, reports)).assignments[0];
    const dir = reports + '/assignments/' + assignment.id;
    const v = await api(who, dir, upload(m), 201);
    assert.equal(v.version_number, who === student ? 2 : 1);
    assert(v.is_late && v.late_minutes >= 10);
    assert((await api(who, reports + '/' + v.id + '/file')).toString().startsWith('%PDF'));
    await api(who === student ? second : student, reports + '/' + v.id + '/file', undefined, 404);
    await api(
      lecturer,
      reports + '/' + v.id + '/feedback',
      { content: 'Đạt', approved: true },
      201,
    );
    const grade = reports + '/' + v.id + '/grades/' + who.id;
    await api(lecturer, grade, { template_id, scores: [11, 8] }, 400, 'PUT');
    await api(lecturer, grade, { template_id, scores: [9, 8] }, 200, 'PUT');
    await api(lecturer, dir + '/progress/defense', { status: 'ALLOWED_TO_DEFEND' });
  }
  await finish(root, student, { FINAL_SUBMISSION: 100 }, 8.6);
  await api(student, path, upload(m), 403);
  console.log(
    'PASS thesis tasks, meeting, versions, lateness, feedback, access, grade, appeal, lock',
    checks,
  );

  const { id } = await sql(
    "INSERT INTO campaigns(semester_id,faculty_id,major_id,code,name,type,status,allow_self_find_company) VALUES ($1,$2,$3,$4,'Thực tập thử','INTERNSHIP','OPEN',true) RETURNING id",
    [ids.semester, ids.faculty, ids.major, prefix + '_tt'],
  );
  const it = '/campaigns/' + id;
  const studentTT = await createUser('intern', [
    {
      code: 'STUDENT',
      facultyId: ids.faculty,
      majorId: ids.major,
      departmentId: ids.department,
      isDefault: true,
    },
  ]);
  const mentor = await createUser('mentor', [
    { code: 'ENTERPRISE_MENTOR', facultyId: ids.faculty, isDefault: true },
  ]);
  await sql('INSERT INTO student_profiles(user_id,major_id) VALUES($1,$2)', [
    studentTT.id,
    ids.major,
  ]);
  await milestone(id, 'CAMPAIGN_ENROLLMENT');
  await api(studentTT, it + '/enroll', {}, 403);
  await sql(
    "INSERT INTO campaign_eligible_students(campaign_id,student_id,status) VALUES ($1,$2,'ELIGIBLE')",
    [id, studentTT.id],
  );
  await api(studentTT, it + '/enroll', {});
  const start_date = '2026-11-01',
    end_date = '2026-11-30';
  const body = { name: 'Công ty thử nghiệm', job_title: 'Kiểm thử', start_date, end_date };
  const placements = it + '/internships';
  const p = await api(studentTT, placements, body, 201);
  await api(studentTT, placements, body, 409);
  const place = placements + '/' + p.id;
  const approval = { decision: 'approve', mentor_id: mentor.id, lecturer_id: lecturer.id };
  await api(k, place, approval, 409, 'PATCH');
  const company = placements + '/companies/' + p.company_id;
  await api(k, company, { name: body.name }, 200, 'PATCH');
  await api(k, company + '/mentors', { code: prefix + '_mentor' });
  await api(k, place, approval, 200, 'PATCH');
  const log = place + '/logs/1';
  const week = {
    start_date,
    end_date: '2026-11-07',
    tasks_performed: 'Test',
    results_achieved: 'Xong',
    difficulties: 'Thiếu mẫu',
  };
  await api(studentTT, log, { ...week, end_date: '2026-12-01' }, 400, 'PUT');
  await api(studentTT, log, week, 200, 'PUT');
  await api(lecturer, log, { feedback: 'Đạt', confirm: true }, 403, 'PATCH');
  await api(lecturer, log, { feedback: 'Đạt', confirm: false }, 200, 'PATCH');
  await api(mentor, log, { feedback: 'Đạt', confirm: true }, 200, 'PATCH');
  await api(studentTT, log, week, 409, 'PUT');
  const final = await milestone(id, 'FINAL_SUBMISSION');
  const report = await api(studentTT, place + '/reports', upload(final), 201);
  assert(
    (await api(mentor, place + '/reports/' + report.id + '/file')).toString().startsWith('%PDF'),
  );
  for (const [slot, who, n] of [
    ['INTERNSHIP_MENTOR', mentor, 9],
    ['INTERNSHIP_LECTURER', lecturer, 7],
  ]) {
    await api(
      who,
      place + '/grade',
      { template_id: await rubric(it, slot), scores: [n, n] },
      200,
      'PUT',
    );
  }
  await finish(it, studentTT, { INTERNSHIP_MENTOR: 40, INTERNSHIP_LECTURER: 60 }, 7.8);
  assert.equal((await api(mentor, it + '/dashboard')).placements, 1);
  console.log('PASS internship, verification, supervision, log, file, scoring, publication, lock');
  assert.deepEqual(
    (await api(mentor, '/master-data/campaigns')).map((c) => c.id),
    [id],
    'Mentor sees only assigned campaigns',
  );
  // A faculty-wide campaign can contain confirmed members from different majors.
  const mixed = await sql(
    "INSERT INTO campaigns(semester_id,faculty_id,code,name,type,status,max_students_per_topic) VALUES ($1,$2,$3,'Đồ án liên ngành','THESIS','IN_PROGRESS',3) RETURNING id",
    [ids.semester, ids.faculty, prefix + '_mix'],
  );
  const mix = '/campaigns/' + mixed.id;
  const member = await createUser('member', [
    {
      code: 'STUDENT',
      facultyId: ids.faculty,
      majorId: ids.otherMajor,
      departmentId: ids.otherDepartment,
      isDefault: true,
    },
  ]);
  await sql('INSERT INTO student_profiles(user_id,major_id) VALUES($1,$2)', [
    member.id,
    ids.otherMajor,
  ]);
  await sql(
    "INSERT INTO campaign_eligible_students(campaign_id,student_id,status) VALUES ($1,$2,'ELIGIBLE'),($1,$3,'ELIGIBLE')",
    [mixed.id, studentTT.id, member.id],
  );
  await milestone(mixed.id, 'DIRECTION_SELECTION');
  const group = await api(
    studentTT,
    mix + '/groups',
    { name: 'Liên ngành', research_direction: 'Web' },
    201,
  );
  const invite = mix + '/groups/' + group.id + '/invitations';
  await api(studentTT, invite, { student_code: prefix + '_member' });
  await api(member, invite + '/me', { decision: 'CONFIRMED' }, 200, 'PATCH');
  await api(member, mix + '/groups', { name: 'Nhóm khác', research_direction: 'Web' }, 409);
  assert.equal((await api(k, mix + '/dashboard')).students, 2);
  const filtered = await api(k, mix + '/dashboard?major_id=' + ids.major);
  assert.equal(filtered.groups, 1);
  assert.equal(filtered.students, 1, 'Count only the selected major within a mixed group');
  assert.equal((await api(departmentHead, mix + '/dashboard')).students, 1);
  const book = new (require('exceljs').Workbook)();
  await book.xlsx.load(await api(k, mix + '/dashboard/export?major_id=' + ids.major));
  assert.equal(book.getWorksheet('Tổng hợp').getCell('B5').value, 1);
  const sibling = await sql(
    'INSERT INTO majors(department_id,code,name) VALUES($1,$2,$3) RETURNING id',
    [ids.department, prefix + '_other', 'Ngành cùng bộ môn'],
  );
  assert.equal(
    (await api(k, root + '/dashboard?major_id=' + sibling.id)).topics,
    0,
    'Exclude topics in another major-specific campaign',
  );
  console.log('PASS delivery HTTP checks', checks);
  if (process.env.PLAYWRIGHT_MODULE) {
    const browser = await require(process.env.PLAYWRIGHT_MODULE).chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_BIN,
    });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + '/#login');
      const login = page.locator('form[data-form=login]');
      await login.locator('[name=email]').fill(prefix + '_intern@example.invalid');
      await login.locator('[name=password]').fill(password);
      await login.locator('[name=password]').press('Enter');
      const logout = page.locator('[data-action=logout]');
      await logout.waitFor();
      await page.goto(base + '/#internships');
      await page.locator('[data-academic-campaign]').selectOption(id);
      await page
        .locator('[data-academic-content]')
        .getByText('Nhật ký thực tập', { exact: true })
        .first()
        .waitFor();
      await page.goto(base + '/#results');
      await page.locator('[data-result-campaign]').selectOption(id);
      await page.locator('[data-result-content] summary').filter({ hasText: '7.80/10' }).waitFor();
      assert.equal(await page.locator('[data-result-form=appeal]').count(), 0);
      await logout.click();
      await login.waitFor();
      await page.reload();
      await login.waitFor();
      await login.locator('[name=email]').fill(prefix + '_mentor@example.invalid');
      await login.locator('[name=password]').fill(password);
      await login.locator('[name=password]').press('Enter');
      await logout.waitFor();
      await page.goto(base + '/#dashboard');
      await page.locator('[data-dashboard-content] .data-table').first().waitFor();
      assert.equal(await page.locator('[data-dashboard-campaign] option').count(), 1);
      assert.equal(await page.locator('[data-dashboard-campaign]').inputValue(), id);
      await logout.click();
      await login.waitFor();
      assert.deepEqual(errors, []);
      console.log(
        'PASS Chrome login, weekly logs, published internship grade, locked appeals, logout, reload, mentor scope',
      );
    } finally {
      await browser.close();
    }
  }
};

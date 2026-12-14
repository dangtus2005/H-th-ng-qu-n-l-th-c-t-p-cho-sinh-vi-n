const assert = require('node:assert/strict');

module.exports = async function testTeams({
  pool,
  root,
  call,
  admin,
  student,
  second,
  ids,
  base,
  createUser,
}) {
  async function checkScreen(actor, screen, verify) {
    if (!process.argv.includes('--browser')) return;
    const browser = await require(process.env.PLAYWRIGHT_MODULE).chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_BIN,
    });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      await page
        .context()
        .addCookies([
          {
            name: 'qlth_session',
            value: actor.token,
            httpOnly: true,
            domain: new URL(base).hostname,
            path: '/api/v1',
          },
        ]);
      await page.goto(base + '/#' + screen);
      await page.selectOption('[data-prep-campaign]', ids.campaign);
      await verify(page);
    } finally {
      await browser.close();
    }
  }
  const team = root + '/team-matching';
  const pref = {
    directions: ['Web'],
    desired_skills: [],
    slots: ['EVENING'],
    mode: 'ONLINE',
    preferred_role: 'Backend',
    willing_leader: false,
  };
  const register = (s, data = pref, status = 200) =>
    call(team + '/me', s.token, data, status, 'PUT');
  const view = (s) => call(team + '/me', s.token);
  const preview = () => call(team + '/runs', admin.token, {}, 201);
  const publish = (run, status = 200) =>
    call(team + '/runs/' + run.id + '/publish', admin.token, {}, status);
  const respond = (s, t, decision = 'CONFIRMED', status = 200) =>
    call(team + '/proposals/' + t.id, s.token, { decision }, status, 'PATCH');
  const info = () => call(team, admin.token);
  await call(team, student.token, null, 403);
  await call(team + '/runs', student.token, {}, 403);
  await register(student, { ...pref, slots: [] }, 400);
  await checkScreen(student, 'thesis-groups', async (page) => {
    await page.getByRole('button', { name: 'Tự tạo nhóm' }).waitFor();
    await page.getByRole('button', { name: 'Đăng ký ghép nhóm' }).waitFor();
    await page.getByText('Chưa có nhóm phù hợp đang tuyển.', { exact: false }).waitFor();
    console.log('PASS group creation, automatic signup and empty recruitment list in Chrome');
  });
  await register(student);
  await preview();
  assert.equal((await info()).teams.length, 0);
  await register(second);
  const old = await preview();
  await register(second, { ...pref, willing_leader: true, preferred_role: 'Frontend' });
  await publish(old, 409);
  const run = await preview();
  await publish(old, 409);
  assert.equal((await view(student)).pending, undefined);
  await publish(run);
  await publish(run, 409);
  await call(team + '/runs', admin.token, {}, 409);
  const t = (await view(student)).pending;
  assert.equal(t.score, 85);
  assert.equal(t.members.find((m) => m.leader).me, false);
  assert.ok(Date.parse(t.expires_at) <= Date.now() + 3600000);
  await register(student, pref, 409);
  assert.equal((await call(root + '/groups', student.token)).groups.length, 0);
  await checkScreen(student, 'thesis-groups', async (page) => {
    await page.getByText('Web · 85/100', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Đồng ý tham gia' }).waitFor();
    await page.getByRole('button', { name: 'Từ chối và chờ ghép lại' }).waitFor();
  });
  await checkScreen(admin, 'team-matching', async (page) => {
    await page.getByText('Web · 85/100', { exact: true }).waitFor();
    console.log('PASS student and manager team proposals in Chrome');
  });
  const responses = await Promise.all([respond(student, t), respond(second, t)]);
  assert.equal(responses.filter((r) => r.group_id).length, 1);
  const groupId = (await respond(student, t)).group_id;
  const group = (await call(root + '/groups', second.token)).groups[0];
  assert.equal(group.id, groupId);
  assert.equal(group.members.length, 2);
  assert.equal(group.is_leader, true);
  await register(student, pref, 409);
  assert.equal((await view(second)).pref, undefined);
  // Remove only this fixture's group in the disposable test database.
  await pool.query('DELETE FROM student_groups WHERE id=$1', [groupId]);
  await register(student);
  await register(second);
  await publish(await preview());
  const cancelled = (await view(second)).pending;
  const manual = await call(
    root + '/groups',
    student.token,
    { name: 'Manual', research_direction: 'Web' },
    201,
  );
  await respond(second, cancelled, 'CONFIRMED', 409);
  assert.ok((await view(second)).pref);
  const path = root + '/groups/' + manual.id;
  await call(path + '/recruiting', student.token, { recruiting: true }, 200, 'PATCH');
  assert.equal((await view(second)).groups[0].id, manual.id);
  await checkScreen(second, 'thesis-groups', async (page) => {
    await page.getByRole('heading', { name: 'Nhóm đang tuyển thành viên' }).waitFor();
    await page.getByRole('button', { name: 'Xin vào nhóm' }).waitFor();
    console.log('PASS recruitment list and request button in Chrome');
  });
  await call(path + '/requests', second.token, {});
  await call(path + '/requests', second.token, {}, 409);
  const request = (await call(root + '/groups', student.token)).groups[0].requests[0];
  await call(path + '/invitations', student.token, { student_code: request.code });
  await call(path + '/invitations/me', second.token, { decision: 'CONFIRMED' }, 200, 'PATCH');
  assert.equal((await view(second)).pref, undefined);
  await pool.query('DELETE FROM student_groups WHERE id=$1', [manual.id]);
  await register(student);
  await register(second);
  const third = await createUser('_team_third', [
    {
      code: 'STUDENT',
      facultyId: ids.faculty,
      departmentId: ids.department,
      majorId: ids.major,
      campaignId: ids.campaign,
      isDefault: true,
    },
  ]);
  await pool.query('INSERT INTO student_profiles (user_id,major_id) VALUES ($1,$2)', [
    third.id,
    ids.major,
  ]);
  await pool.query(
    "INSERT INTO campaign_eligible_students (campaign_id,student_id,status) VALUES ($1,$2,'ELIGIBLE')",
    [ids.campaign, third.id],
  );
  await register(third, { ...pref, preferred_role: 'Frontend' });
  await publish(await call(team + '/runs', admin.token, { triples: true }, 201));
  const triple = (await view(third)).pending;
  assert.equal(triple.members.length, 3);
  await respond(student, triple);
  await respond(second, triple);
  assert.equal((await call(root + '/groups', student.token)).groups.length, 0);
  const complete = await respond(third, triple);
  assert.equal((await call(root + '/groups', third.token)).groups[0].members.length, 3);
  await pool.query('DELETE FROM student_groups WHERE id=$1', [complete.group_id]);
  await pool.query(
    "UPDATE campaign_eligible_students SET status='INELIGIBLE' WHERE student_id=$1 AND campaign_id=$2",
    [third.id, ids.campaign],
  );
  await register(third, pref, 403);
  await register(student);
  await register(second);
  const expiry = await preview();
  await publish(expiry);
  const expired = (await view(student)).pending;
  await pool.query("UPDATE team_proposals SET expires_at=now()-interval '1 second' WHERE id=$1", [
    expired.id,
  ]);
  await respond(student, expired, 'CONFIRMED', 409);
  assert.equal((await info()).teams[0].status, 'EXPIRED');
  await preview();
  assert.equal((await info()).teams.length, 0);
  await pool.query('DELETE FROM team_runs WHERE id=$1', [expiry.id]);
  await publish(await preview());
  const pending = (await view(student)).pending;
  await respond(student, pending);
  await respond(second, pending, 'DECLINED');
  await preview();
  assert.equal((await info()).teams.length, 0);
  await call(team + '/me', student.token, {}, 200, 'DELETE');
  assert.equal((await view(student)).pref, undefined);
  console.log(
    'PASS team matching, stale previews, concurrent responses, recruitment, expiry and refusal',
  );
};

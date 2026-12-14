// Local presentation database only. Run after migrations and npm run build.
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const bcrypt = require('bcryptjs');
const JSZip = require('jszip');
const { id, pdf } = require('./seed-demo.cjs');
const { pool } = require('../dist/config/db');
const { snapshot } = require('../dist/services/team-lifecycle');
const { defaults, solveTeams } = require('../dist/services/team-matching');
const { catalog, projects, companies, rubrics, forms, milestones } = require('./showcase-data.cjs');
const accountsPath = path.resolve(__dirname, '../.env.demo-accounts.md');
const uid = (type, n) => id('showcase-2026-' + type, n);
const root = path.resolve(__dirname, '../uploads/templates');
const createdFiles = [];
const day = 86400000;
const now = Date.now();
const at = (days) => new Date(now + day * days);
const date = (days) => new Date(at(days).getTime() + 7 * 3600000).toISOString().slice(0, 10);
const year = Number(date(0).slice(0, 4)) - (Number(date(0).slice(5, 7)) < 8 ? 1 : 0);
const f = uid('faculty', 0),
  d = uid('department', 0),
  m = uid('major', 0);
const cid = (n) => uid('campaign', n);
const sv = (n) => uid('user', 'sv' + String(n).padStart(2, '0'));
const gv = (n) => uid('user', 'gv0' + n);
const company = (n) => uid('company', n);
const counts = {};
async function add(db, table, row) {
  const keys = Object.keys(row);
  await db.query(
    'INSERT INTO ' +
      table +
      ' (' +
      keys.join(',') +
      ') VALUES (' +
      keys.map((_, i) => '$' + (i + 1)).join(',') +
      ')',
    Object.values(row),
  );
  counts[table] = (counts[table] || 0) + 1;
}
async function writeNew(file, buffer) {
  await fs.writeFile(file, buffer, { flag: 'wx', mode: 0o600 });
  createdFiles.push(file);
}

async function catalogs(db) {
  const programs = [
    'Chính quy',
    'Chương trình tiên tiến',
    'Chương trình dạy bằng tiếng Anh',
    'Đào tạo từ xa',
    'Liên thông đại học',
  ];
  for (const [i, name] of programs.entries()) {
    const found = (
      await db.query('SELECT code FROM training_systems WHERE lower(name)=lower($1)', [name])
    ).rows[0];
    if (!found) await add(db, 'training_systems', { code: i ? 'TD_HE_' + i : 'CHINH_QUY', name });
  }
  const system = (
    await db.query("SELECT code FROM training_systems WHERE lower(name)=lower('Chính quy')")
  ).rows[0].code;
  let semester;
  for (const [i, [code, faculty, dep, majorCode, major, specialty]] of catalog.entries()) {
    const prefix = 'TD_' + code;
    await add(db, 'faculties', {
      id: uid('faculty', i),
      code: prefix,
      name: 'Khoa ' + faculty,
      description: 'Danh mục tham khảo UIT · Dữ liệu trình diễn nội bộ.',
    });
    await add(db, 'departments', {
      id: uid('department', i),
      faculty_id: uid('faculty', i),
      code: prefix + '_BM',
      name: 'Bộ môn ' + dep,
    });
    await add(db, 'majors', {
      id: uid('major', i),
      department_id: uid('department', i),
      code: 'TD_' + majorCode,
      name: major,
      training_system: system,
    });
    await add(db, 'specializations', {
      major_id: uid('major', i),
      code: prefix + '_CN',
      name: specialty,
    });
    const start = year - i;
    let academic = (
      await db.query(
        'SELECT id FROM academic_years WHERE start_year=$1 AND end_year=$1+1 ORDER BY code LIMIT 1',
        [start],
      )
    ).rows[0]?.id;
    if (!academic) {
      academic = uid('year', start);
      await add(db, 'academic_years', {
        id: academic,
        code: start + '-' + (start + 1),
        start_year: start,
        end_year: start + 1,
      });
    }
    const first = Number(date(0).slice(5, 7)) >= 8 || Number(date(0).slice(5, 7)) === 1;
    const start_date = first ? start + '-08-01' : start + 1 + '-02-01';
    const end_date = start + 1 + (first ? '-01-31' : '-07-31');
    let term = (
      await db.query(
        'SELECT id FROM semesters WHERE academic_year_id=$1 AND start_date<=$2 AND end_date>=$2 ORDER BY code LIMIT 1',
        [academic, date(0).replace(/^\d{4}/, String(Number(date(0).slice(0, 4)) - i))],
      )
    ).rows[0]?.id;
    if (!term) {
      term = uid('term', start);
      await add(db, 'semesters', {
        id: term,
        academic_year_id: academic,
        code: first ? 'TD_HK1' : 'TD_HK2',
        name: 'Học kỳ ' + (first ? 1 : 2),
        start_date,
        end_date,
        is_current: false,
      });
    }
    if (!i) semester = term;
  }
  for (const [i, [name, website]] of companies.entries()) {
    await add(db, 'companies', {
      id: company(i),
      name,
      website,
      industry: 'Công nghệ thông tin',
      managing_faculty_id: f,
      is_verified: true,
    });
  }
  return { semester, system };
}

async function accounts(db) {
  const roles = Object.fromEntries(
    (await db.query('SELECT code,id FROM roles')).rows.map((r) => [r.code, r.id]),
  );
  const lines = [
    '# Tài khoản trình diễn cục bộ',
    '',
    'Chỉ dùng trên máy demo. Không đưa tệp này lên Git hoặc chiếu mật khẩu lên màn hình chung.',
    '',
    '| Vai trò | Tên mô phỏng | Email | Mật khẩu |',
    '| --- | --- | --- | --- |',
  ];
  async function user(key, name, role, scope = {}) {
    const user_id = uid('user', key);
    const email = key + '@demo.test';
    const secret = randomBytes(13).toString('base64url');
    await add(db, 'users', {
      id: user_id,
      code: 'TD_' + key.toUpperCase(),
      full_name: name,
      email,
      password_hash: await bcrypt.hash(secret, 11),
      is_active: true,
    });
    await add(db, 'user_roles', { user_id, role_id: roles[role], is_default: true, ...scope });
    lines.push('| ' + [role, name, email, secret].join(' | ') + ' |');
    return user_id;
  }
  const admin = await user('admin', 'Quản trị trình diễn', 'SYSTEM_ADMIN');
  await user('daotao', 'Phòng đào tạo trình diễn', 'TRAINING_DEPT');
  const manager = await user('khoa', 'Nguyễn Hoài Phương', 'FACULTY_MANAGER', { faculty_id: f });
  const staff = { faculty_id: f, department_id: d };
  await user('bomon', 'Trần Minh Khôi', 'DEPT_HEAD', staff);
  const teachers = [
    'Phạm Đức Minh',
    'Lê Thảo Nguyên',
    'Trần Quốc Duy',
    'Võ Thu Hà',
    'Bùi Thanh Sơn',
  ];
  const mentors = ['Ngô Nhật Huy', 'Vũ Tường Vi', 'Phan Hải Đăng', 'Trần Ánh Dương', 'Đỗ Nam Anh'];
  for (const [i, name] of teachers.entries()) {
    const user_id = await user('gv0' + (i + 1), name, 'LECTURER', staff);
    await add(db, 'lecturer_profiles', {
      user_id,
      department_id: d,
      academic_degree: i % 2 ? 'ThS' : 'TS',
      specialization: projects[i].field,
      research_directions: [projects[i].field, 'Công nghệ phần mềm'],
      default_thesis_quota: 12,
      default_internship_quota: 10,
      is_accepting_students: true,
    });
  }
  const students = [
    'Đặng Minh Khang',
    'Nguyễn Bảo Trâm',
    'Lý Gia Linh',
    'Trần Thanh Tùng',
    'Bùi Mỹ Duyên',
    'Đoàn Đức Anh',
    'Hoàng Nhật Linh',
    'Phạm Gia Bảo',
    'Lê Khánh An',
    'Vũ Tuấn Kiệt',
  ];
  for (const [i, name] of students.entries()) {
    const user_id = await user('sv' + String(i + 1).padStart(2, '0'), name, 'STUDENT', {
      ...staff,
      major_id: m,
    });
    await add(db, 'student_profiles', {
      user_id,
      major_id: m,
      cohort: 'K' + (year - 3),
      class_name: 'KTPM0' + ((i % 2) + 1),
      gpa: (3.05 + i * 0.09).toFixed(2),
      accumulated_credits: 112 + i,
      skills: [...projects[i % 5].skills, i % 2 ? 'React' : 'Node.js', 'SQL'],
      interests: projects[i % 5].field,
    });
  }
  for (const [i, name] of mentors.entries()) {
    const user_id = await user('dn0' + (i + 1), name, 'ENTERPRISE_MENTOR', { faculty_id: f });
    await add(db, 'mentor_profiles', {
      user_id,
      company_id: company(i),
      position: 'Hướng dẫn kỹ thuật',
      expertise_area: companies[i][3],
    });
    await add(db, 'internship_company_mentors', { company_id: company(i), mentor_id: user_id });
  }
  return { admin, manager, credentials: lines.join('\n') + '\n' };
}

async function templateFiles(db, owner) {
  await fs.mkdir(root, { recursive: true });
  for (const [i, [title, ...fields]] of forms.entries()) {
    const zip = new JSZip();
    zip.file(
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    );
    zip.file(
      '_rels/.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    );
    const paras = [
      'KHOA CÔNG NGHỆ PHẦN MỀM · BIỂU MẪU TRÌNH DIỄN',
      title.toUpperCase(),
      'Họ tên sinh viên ………………………………     Mã sinh viên ………………',
      'Lớp …………………………     Người hướng dẫn ………………………………',
      ...fields.flatMap((s, n) => [
        n + 1 + '. ' + s,
        '……………………………………………………………………………………………………………',
        '……………………………………………………………………………………………………………',
      ]),
      'Ngày …… tháng …… năm …………                         Người lập phiếu',
    ];
    zip.file(
      'word/document.xml',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        paras
          .map(
            (line, j) =>
              '<w:p><w:pPr><w:spacing w:after="220"/></w:pPr><w:r><w:rPr>' +
              (j < 2 ? '<w:b/>' : '') +
              '<w:sz w:val="24"/></w:rPr><w:t>' +
              line +
              '</w:t></w:r></w:p>',
          )
          .join('') +
        '</w:body></w:document>',
    );
    const content = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const file_id = uid('file', i);
    const file_path = path.join(root, file_id + '.docx');
    await writeNew(file_path, content);
    await add(db, 'system_files', {
      id: file_id,
      uploaded_by: owner,
      original_name: title + '.docx',
      file_path,
      file_size: content.length,
      mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      checksum: createHash('sha256').update(content).digest('hex'),
    });
    await add(db, 'document_templates', {
      faculty_id: f,
      code: 'TD_BM0' + (i + 1),
      name: title,
      file_id,
      is_active: true,
    });
  }
}
const phaseId = (n, phase) => uid('phase' + n, phase);
const campaigns = [
  'Lập nhóm và duyệt đề tài',
  'Đăng ký nguyện vọng',
  'Xếp hạng và ghép đề tài',
  'Tiến độ, chấm điểm và bảo vệ',
  'Thực tập doanh nghiệp',
];
async function openCampaigns(db, { semester, system }, manager) {
  for (const [i, [target, label, titles]] of rubrics.entries()) {
    const criteria = titles.map((title, k) => ({
      title,
      max: 10,
      weight: [15, 20, 30, 20, 15][k],
      levels: '0–4 chưa đạt, 5–6 đạt, 7–8 tốt, 9–10 xuất sắc',
      guide: 'Đối chiếu với minh chứng và nhận xét từng phần.',
    }));
    await add(db, 'rubric_templates', {
      id: uid('rubric', i),
      faculty_id: f,
      name: 'TD · ' + label,
      target,
      criteria: JSON.stringify(criteria),
      created_by: manager,
    });
  }
  for (const [k, title] of campaigns.entries()) {
    const n = k + 1,
      campaign_id = cid(n);
    await add(db, 'campaigns', {
      id: campaign_id,
      semester_id: semester,
      faculty_id: f,
      major_id: m,
      training_system: system,
      code: 'TD0' + n,
      name: 'TD0' + n + ' · ' + title,
      type: n === 5 ? 'INTERNSHIP' : 'THESIS',
      status: 'OPEN',
      min_credits_required: 100,
      enforce_min_credits: true,
      max_students_per_topic: 3,
      max_wish_choices: 5,
      allow_student_propose_topic: true,
      allow_self_find_company: true,
      created_by: manager,
      created_at: new Date(now - n * 1000),
    });
    const [first, last] = [
      [0, 3],
      [1, 4],
      [5, 5],
      [6, 11],
      [0, 10],
    ][k];
    for (const [j, [phase, name]] of milestones.entries()) {
      if (n === 5 && ((j >= 1 && j <= 5) || j === 11)) continue;
      const [start, end] =
        j < first
          ? [-45 + j * 5, -40 + j * 5]
          : j <= last
            ? [-12, 30]
            : [31 + (j - last - 1) * 3, 33 + (j - last - 1) * 3];
      await add(db, 'campaign_milestones', {
        id: phaseId(n, phase),
        campaign_id,
        phase,
        title: name,
        sequence_order: j + 1,
        start_at: at(start),
        end_at: at(end),
        hard_deadline_at: at(end + 1),
      });
    }
    for (const [j, slot] of [
      'OUTLINE_SUBMISSION',
      'MIDTERM_REPORT_1',
      'MIDTERM_REPORT_2',
      'FINAL_SUBMISSION',
      'THESIS_REVIEWER',
      'THESIS_COUNCIL',
      'INTERNSHIP_MENTOR',
      'INTERNSHIP_LECTURER',
    ].entries()) {
      if (j >= 6 !== (n === 5)) continue;
      await add(db, 'campaign_rubric_templates', {
        campaign_id,
        slot,
        template_id: uid('rubric', Math.max(0, j - 3)),
      });
    }
    for (let i = 1; i <= 10; i++) {
      const student_id = sv(i);
      await add(db, 'campaign_eligible_students', {
        campaign_id,
        student_id,
        status: 'ELIGIBLE',
        verified_credits: 111 + i,
        verified_by: manager,
      });
      await add(db, 'campaign_enrollments', {
        campaign_id,
        student_id,
        registered_at: at(n === 1 || n === 5 ? -10 : -42),
      });
    }
    for (let i = 1; i <= 5; i++)
      await add(db, 'lecturer_quotas', {
        campaign_id,
        lecturer_id: gv(i),
        max_students: 12,
        max_topics: 6,
        current_assigned_students: n === 4 ? [3, 1, 0, 0, 1][i - 1] : 0,
      });
  }
}

async function group(db, n, i, leader, recruiting = false) {
  const group_id = uid('group' + n, i),
    campaign_id = cid(n),
    p = projects[i];
  await add(db, 'student_groups', {
    id: group_id,
    campaign_id,
    leader_id: sv(leader),
    name: p.group + ' · TD0' + n,
    research_direction: p.field,
    recruiting,
    created_at: at(n <= 2 ? -7 : -37),
  });
  // The group trigger inserts its leader.
  if (n === 3)
    await add(db, 'group_members', {
      campaign_id,
      group_id,
      student_id: sv(leader + 5),
      confirmation_status: 'CONFIRMED',
    });
  return group_id;
}

async function teamCases(db) {
  for (const [i, leader] of [3, 5, 6, 7, 8].entries()) await group(db, 1, i, leader, true);
  await add(db, 'group_requests', {
    campaign_id: cid(1),
    group_id: uid('group1', 0),
    student_id: sv(9),
  });
  await add(db, 'group_members', {
    campaign_id: cid(1),
    group_id: uid('group1', 1),
    student_id: sv(10),
    confirmation_status: 'PENDING',
  });
  for (const [n, students] of [
    [1, [2, 4, 9, 10]],
    [2, [4, 6]],
  ]) {
    for (const [i, num] of students.entries()) {
      await add(db, 'team_preferences', {
        campaign_id: cid(n),
        student_id: sv(num),
        directions: ['Ứng dụng web', projects[(num - 1) % 5].field],
        desired_skills: ['SQL'],
        preferred_role: i % 2 ? 'Frontend' : 'Backend',
        slots: ['EVENING', 'WEEKEND'],
        mode: 'EITHER',
        willing_leader: i % 2 === 0,
        joined_at: at(-4 + i / 24),
      });
    }
  }
  // Use the actual optimizer for the published example. TD01 remains ready for a live preview.
  const campaign_id = cid(2);
  const { input, fingerprint } = await snapshot(db, { id: campaign_id, max_students_per_topic: 3 });
  const config = { ...defaults, hours: 168 };
  const result = solveTeams(input, config);
  assert.equal(result.teams.length, 1);
  const t = result.teams[0],
    run_id = uid('teamRun', 1),
    proposal_id = uid('proposal', 1);
  await add(db, 'team_runs', {
    id: run_id,
    campaign_id,
    round: 1,
    config,
    fingerprint,
    unmatched: JSON.stringify(result.unmatched),
    created_at: at(-0.01),
    published_at: at(0),
  });
  await add(db, 'team_proposals', {
    id: proposal_id,
    run_id,
    leader_id: t.leader_id,
    direction: t.direction,
    score: t.score,
    details: t.details,
    status: 'PENDING',
    expires_at: at(7),
  });
  for (const student_id of t.ids) await add(db, 'team_members', { proposal_id, student_id });
}

async function topicCases(db, manager) {
  for (let n = 1; n <= 4; n++) {
    const campaign_id = cid(n);
    const wishes = [];
    for (const [i, p] of projects.entries()) {
      const topic_id = uid('topic' + n, i);
      const supervisor_id = gv(
        n === 4 ? [1, 1, 1, 2, 5][i] : n === 1 || n === 3 ? (i < 3 ? 1 : i + 1) : i + 1,
      );
      const studentProposal = n === 1 && i < 3;
      await add(db, 'topics', {
        id: topic_id,
        campaign_id,
        department_id: d,
        supervisor_id,
        proposed_by_id: studentProposal ? sv(i + 1) : supervisor_id,
        source: studentProposal ? 'STUDENT_PROPOSED' : 'LECTURER_PROPOSED',
        code: 'TD0' + n + '-' + (i + 1),
        title_vi: p.titles[n - 1],
        description: p.task + ' Bài tập mô phỏng dựa trên hướng nghiên cứu UIT ' + p.ref + '.',
        objectives: p.metric + '.',
        required_skills: p.skills,
        technologies: [...p.skills, 'PostgreSQL'],
        research_field: p.field,
        max_students: 3,
        status: n === 1 ? 'PENDING_APPROVAL' : n === 4 ? 'ASSIGNED' : 'APPROVED',
        created_at: at(n <= 2 ? -9 : -33),
        updated_at: at(n <= 2 ? -6 : -27),
      });
      if (n === 1) continue;
      await add(db, 'topic_approval_logs', {
        topic_id,
        reviewer_id: manager,
        previous_status: 'PENDING_APPROVAL',
        new_status: 'APPROVED',
        feedback_comment: 'Phạm vi và tiêu chí nghiệm thu đã rõ.',
        created_at: at(n === 2 ? -6 : -27),
      });
      const group_id = await group(db, n, i, n === 2 ? [1, 2, 3, 5, 7][i] : i + 1);
      if (n === 2 || n === 3) {
        if (n === 2 && i === 0) continue;
        for (const [j, target] of [i, (i + 1) % 5].entries()) {
          wishes.push({
            campaign_id,
            group_id,
            topic_id: uid('topic' + n, target),
            priority_order: j + 1,
            status: 'PENDING_LECTURER',
            student_note: 'Nhóm có kinh nghiệm ' + projects[target].skills.join(' và ') + '.',
            registered_at: at(n === 2 ? -3 : -22),
          });
        }
      } else await reports(db, { i, p, supervisor_id, campaign_id, group_id, topic_id, manager });
    }
    // Every alternative topic must exist before its registration can be inserted.
    for (const wish of wishes) await add(db, 'topic_registrations', wish);
  }
}

// Print a standalone report from the demo data. No network resources.
let browser;
async function reportFile(title, items) {
  if (!process.env.PLAYWRIGHT_MODULE) return pdf('QLTH - Demo report');
  browser ??= await require(process.env.PLAYWRIGHT_MODULE).chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_BIN,
  });
  const page = await browser.newPage({ offline: true });
  try {
    await page.setContent(`<!doctype html><html lang="vi"><meta charset="utf-8">
    <style>body{font:15px/1.6 Arial;color:#16334c;margin:56px}header{border-bottom:2px solid #157777;padding-bottom:16px;color:#157777;font-weight:bold}
    h1{font-size:26px;line-height:1.3;margin:32px 0}h2{font-size:16px;color:#157777;margin:24px 0 4px}p{margin:0}footer{border-top:1px solid #bbcbd1;margin-top:40px;padding-top:12px;font-size:12px}</style>
    <header>QLTH &nbsp; / &nbsp; KHOA CÔNG NGHỆ PHẦN MỀM</header><h1>${title}</h1>
    ${items.map(([head, body], i) => '<h2>0' + (i + 1) + ' &nbsp; ' + head + '</h2><p>' + body + '</p>').join('')}
    <footer>Hồ sơ mô phỏng dùng cho giảng dạy. Không phải chứng nhận hoặc kết quả nghiên cứu chính thức.</footer></html>`);
    return await page.pdf({ format: 'A4', printBackground: true });
  } finally {
    await page.close();
  }
}

async function reports(db, { i, p, supervisor_id, campaign_id, group_id, topic_id, manager }) {
  const assignment_id = uid('assignment', i),
    student_id = sv(i + 1);
  const ready = i > 0;
  const board = [1, 2, 3, 4, 5].map(gv).filter((g) => g !== supervisor_id);
  await add(db, 'thesis_assignments', {
    id: assignment_id,
    campaign_id,
    group_id,
    topic_id,
    supervisor_id,
    reviewer_id: ready ? board[0] : null,
    assignment_method: 'MANUAL',
    assigned_by: manager,
    assigned_at: at(-17),
    status: ready ? 'ALLOWED_TO_DEFEND' : 'IN_PROGRESS',
  });
  const milestone_id = phaseId(4, ready ? 'FINAL_SUBMISSION' : 'MIDTERM_REPORT_1');
  await add(db, 'thesis_tasks', {
    assignment_id,
    milestone_id,
    title: 'Hoàn thành kiểm thử · ' + p.metric,
    completed_at: ready ? at(-6) : null,
  });
  await add(db, 'meeting_logs', {
    assignment_id,
    meeting_date: date(-6),
    location_or_link: 'Phòng B.' + (201 + i),
    work_done: p.task,
    next_plan: 'Bổ sung phần đánh giá. ' + p.metric,
    issues: 'Cần thống nhất bộ dữ liệu thử nghiệm.',
    created_by: student_id,
    is_confirmed_by_lecturer: ready,
    confirmed_at: ready ? at(-5) : null,
  });
  await add(db, 'thesis_appointments', {
    assignment_id,
    starts_at: new Date(date(3 + i) + 'T09:00:00+07:00'),
    location: 'Phòng B.' + (201 + i),
    agenda: 'Rà soát kết quả và góp ý báo cáo cho nhóm ' + p.group,
  });
  const submission_id = uid('submission', i);
  await add(db, 'submissions', {
    id: submission_id,
    assignment_id,
    milestone_id,
    submitted_by: student_id,
    version_number: 1,
    description: p.task + ' Chỉ số đánh giá dự kiến gồm ' + p.metric.toLowerCase() + '.',
    submitted_at: at(-4),
    is_late: false,
    late_minutes: 0,
  });
  const content = await reportFile(p.titles[3], [
    ['Phạm vi', p.task],
    ['Công nghệ', p.skills.join(', ') + '. Dữ liệu thử nghiệm được lưu trên PostgreSQL.'],
    [
      'Phương pháp kiểm tra',
      p.metric + '. Đối chiếu kết quả của từng lần chạy với bộ dữ liệu chuẩn.',
    ],
    [
      'Tiến độ',
      'Đã xây dựng nguyên mẫu và bộ kiểm thử. Bước tiếp theo là phân tích các trường hợp sai lệch.',
    ],
    ['Nguồn tham khảo', 'Danh mục nghiên cứu đã công bố của UIT, mã ' + p.ref + '.'],
  ]);
  await add(db, 'thesis_report_files', {
    submission_id,
    original_name: 'TD04-bao-cao-' + (i + 1) + '.pdf',
    content,
  });
  await add(db, 'submission_feedbacks', {
    submission_id,
    author_id: supervisor_id,
    content: 'Bổ sung bảng đối chiếu và mô tả giới hạn của bộ dữ liệu đầu vào.',
    is_approved_milestone: ready,
  });
  if (!ready) return;
  const council_id = uid('council', i),
    defense_date = date(10 + i);
  await add(db, 'defense_councils', {
    id: council_id,
    campaign_id,
    department_id: d,
    code: 'TD_HD0' + i,
    name: 'Hội đồng ' + p.field,
    room: 'B.' + (301 + i),
    defense_date,
    start_time: '09:00',
    end_time: '09:45',
  });
  for (const [j, position] of ['REVIEWER_MEMBER', 'CHAIRMAN', 'SECRETARY'].entries())
    await add(db, 'council_members', { council_id, lecturer_id: board[j], position });
  await add(db, 'defense_schedules', {
    council_id,
    assignment_id,
    presentation_order: 1,
    start_time: defense_date + 'T09:00:00+07:00',
    end_time: defense_date + 'T09:45:00+07:00',
  });
}

async function internships(db) {
  const campaign_id = cid(5);
  for (const [i, [name, , title, skills]] of companies.entries()) {
    const company_id = company(i),
      position_id = uid('position', i),
      placement_id = uid('placement', i);
    await add(db, 'internship_positions', {
      id: position_id,
      campaign_id,
      company_id,
      title,
      description: 'Vị trí thực tập mô phỏng. Lập kế hoạch, phát triển chức năng và kiểm thử.',
      requirements: skills,
      slots: 5,
      filled_slots: 1,
      status: 'OPEN',
    });
    const supervisor_lecturer_id = gv(i < 3 ? 1 : i + 1);
    await add(db, 'internship_placements', {
      id: placement_id,
      campaign_id,
      student_id: sv(i + 1),
      company_id,
      position_id,
      supervisor_lecturer_id,
      company_mentor_id: uid('user', 'dn0' + (i + 1)),
      source: 'SCHOOL_ASSIGNED',
      job_title: title,
      start_date: date(-9),
      end_date: date(28),
      status: 'IN_PROGRESS',
      created_at: at(-10),
    });
    await add(db, 'internship_weekly_logs', {
      placement_id,
      week_number: 1,
      start_date: date(-9),
      end_date: date(-3),
      tasks_performed: 'Thiết lập môi trường và thực hiện bài tập ' + title.toLowerCase() + '.',
      results_achieved: 'Đã chạy thử chức năng và viết 5 ca kiểm thử.',
      difficulties: 'Cần bổ sung dữ liệu cho trường hợp biên.',
      is_confirmed_by_mentor: false,
    });
    await add(db, 'internship_reports', {
      placement_id,
      milestone_id: phaseId(5, 'MIDTERM_REPORT_1'),
      version_number: 1,
      original_name: 'TD05-tuan-1-' + (i + 1) + '.pdf',
      description: 'Báo cáo tuần đầu · ' + title,
      submitted_at: at(-2),
      late_minutes: 0,
      content: await reportFile('Báo cáo thực tập · ' + title, [
        ['Đơn vị tham khảo', name + ' · vị trí và nhiệm vụ được mô phỏng.'],
        ['Công cụ', skills],
        [
          'Kết quả tuần đầu',
          'Đã hoàn thành cấu hình môi trường, quy trình kiểm tra và năm ca thử nghiệm.',
        ],
        [
          'Khó khăn',
          'Bộ dữ liệu còn thiếu trường hợp biên. Cần người hướng dẫn xác nhận tiêu chí nghiệm thu.',
        ],
        ['Tuần tiếp theo', 'Hoàn thiện chức năng, kiểm tra lỗi và trình bày kết quả trước nhóm.'],
      ]),
    });
  }
}

async function reviewCases(db) {
  if (
    (
      await db.query(
        "SELECT FROM audit_logs WHERE action='SEED_SHOWCASE_REVIEWS' AND entity_id=$1",
        [f],
      )
    ).rowCount
  )
    return;
  const reasons = [
    'Cần thêm một ngày đối chiếu bộ dữ liệu thử nghiệm với nhận xét của giảng viên.',
    'Đề nghị dời buổi bảo vệ do trùng lịch thi chứng chỉ cuối khóa.',
    'Xin lùi lịch bảo vệ để hoàn tất việc kiểm tra kết quả thử nghiệm.',
    'Xin bổ sung đánh giá của nhóm dự án trước khi nộp báo cáo thực tập.',
    'Cần bổ sung kết quả đo trên thiết bị của phòng thực nghiệm.',
  ];
  for (const [i, reason] of reasons.entries()) {
    const internship = i >= 3;
    const campaign_id = cid(internship ? 5 : 4);
    const adviser = gv([1, 1, 1, 4, 5][i]);
    const defer = i === 1 || i === 2;
    const payload_data = {
      assignment: internship ? null : uid('assignment', i),
      placement: internship ? uid('placement', i) : null,
      adviser,
    };
    if (!defer) {
      payload_data.target = phaseId(internship ? 5 : 4, 'FINAL_SUBMISSION');
      const { rows } = await db.query('SELECT end_at FROM campaign_milestones WHERE id=$1', [
        payload_data.target,
      ]);
      payload_data.until = new Date(rows[0].end_at.getTime() + day).toISOString();
    }
    await add(db, 'exception_requests', {
      campaign_id,
      requester_id: sv(i + 1),
      type: defer ? 'DEFER_DEFENSE' : 'EXTEND_DEADLINE',
      reason,
      payload_data,
      status: 'PENDING',
    });
    if (i === 0) continue; // Leave the first case blank for live grading.
    const scores = [8, 7 + (i % 3), 9, 8, 8];
    const { gradeScores } = require('../dist/controllers/rubrics.controller');
    for (const slot of [0, 3]) {
      const template = (
        await db.query('SELECT * FROM rubric_templates WHERE id=$1', [uid('rubric', slot)])
      ).rows[0];
      const grade = gradeScores(template, scores);
      const values = {
        template_id: template.id,
        scores: JSON.stringify(grade.scores),
        total_score: grade.total_score,
        comment: 'Kết quả có minh chứng. Cần giải thích kỹ hơn các trường hợp ngoại lệ.',
      };
      if (slot === 0)
        await add(db, 'thesis_report_grades', {
          ...values,
          submission_id: uid('submission', i),
          student_id: sv(i + 1),
          evaluator_id: gv([1, 1, 1, 2, 5][i]),
        });
      else
        await add(db, 'internship_rubric_grades', {
          ...values,
          placement_id: uid('placement', i),
          evaluator_role: template.target,
          evaluator_id: uid('user', 'dn0' + (i + 1)),
        });
    }
  }
  await add(db, 'audit_logs', {
    action: 'SEED_SHOWCASE_REVIEWS',
    entity_table: 'faculties',
    entity_id: f,
  });
}

async function run() {
  assert(
    ['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL).hostname) &&
      process.env.NODE_ENV !== 'production',
    'Local demo only',
  );
  const db = await pool.connect();
  let committing = false;
  try {
    await db.query('BEGIN');
    await db.query("SELECT pg_advisory_xact_lock(hashtext('qlth-showcase-2026'))");
    if (
      (await db.query("SELECT FROM audit_logs WHERE action='SEED_SHOWCASE' AND entity_id=$1", [f]))
        .rowCount
    ) {
      await reviewCases(db);
      await db.query('COMMIT');
      console.log('Bổ sung', counts);
      console.log('Đã có bộ TD01–TD05. Giữ nguyên tài khoản, lịch và dữ liệu đang dùng.');
      return;
    }
    const terms = await catalogs(db);
    const { admin, manager, credentials } = await accounts(db);
    await openCampaigns(db, terms, manager);
    await topicCases(db, manager);
    await teamCases(db);
    await internships(db);
    await reviewCases(db);
    for (const [i, title] of campaigns.entries()) {
      await add(db, 'notifications', {
        recipient_id: gv(1),
        title: 'TD0' + (i + 1) + ' · ' + title,
        content: 'Mở đợt TD0' + (i + 1) + ' để xem dữ liệu trình diễn.',
        type: 'ANNOUNCEMENT',
        reference_id: cid(i + 1),
        action_url: ['#thesis-topics', '#wishes', '#wishes', '#thesis-reports', '#internships'][i],
        email_next_attempt: 'infinity',
      });
    }
    for (const n of [4, 6])
      await add(db, 'notifications', {
        recipient_id: sv(n),
        title: 'Đề xuất ghép nhóm TD02',
        content: 'Chọn TD02 trong Nhóm đồ án để xác nhận hoặc từ chối.',
        type: 'MATCH_RESULT',
        reference_id: cid(2),
        action_url: '#thesis-groups',
        email_next_attempt: 'infinity',
      });
    await templateFiles(db, admin);
    await add(db, 'audit_logs', {
      action: 'SEED_SHOWCASE',
      entity_table: 'faculties',
      entity_id: f,
      new_values: JSON.stringify(counts),
    });
    assert.equal(counts.users, 24);
    assert.equal(counts.campaigns, 5);
    await writeNew(accountsPath, credentials);
    committing = true;
    await db.query('COMMIT');
    console.log('Đã tạo bộ trình diễn', counts);
  } catch (err) {
    await db.query('ROLLBACK');
    if (!committing) for (const file of createdFiles) await fs.unlink(file);
    throw err;
  } finally {
    db.release();
    if (browser) await browser.close();
  }
}
run()
  .catch((e) => {
    console.error(e.message, e.constraint || '', e.stack.split('\n').slice(1, 5).join('\n'));
    process.exitCode = 1;
  })
  .finally(() => pool.end());

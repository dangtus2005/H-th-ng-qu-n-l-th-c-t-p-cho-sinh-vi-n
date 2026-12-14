import { records } from './records.js';
import { icon } from './ui.js';
const slotNames = {
  MORNING: 'Buổi sáng',
  AFTERNOON: 'Buổi chiều',
  EVENING: 'Buổi tối',
  WEEKEND: 'Cuối tuần',
};
const weights = {
  direction: 'Hướng đề tài',
  skills: 'Kỹ năng bổ sung',
  role: 'Vai trò',
  schedule: 'Lịch rảnh',
  mode: 'Hình thức',
};
const states = {
  DRAFT: 'Chạy thử',
  PENDING: 'Chờ xác nhận',
  DECLINED: 'Đã từ chối',
  EXPIRED: 'Hết hạn',
  CANCELLED: 'Đã hủy',
  CONFIRMED: 'Đã xác nhận',
};
const date = (value) =>
  new Date(value).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
const split = (value) =>
  value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
const submit = (title, disabled = false) =>
  `<button type="submit" class="primary" ${disabled ? 'disabled' : ''}>${title}</button>`;
const checkbox = (name, value, selected, title) =>
  `<label class="checkbox"><input type="checkbox" name="${name}" value="${value}" ${selected ? 'checked' : ''}> ${title}</label>`;
const form = (route, body, method = 'POST') =>
  `<form data-team="${route}" data-method="${method}">${body}</form>`;
const section = (title, body, actions = '') =>
  `<section class="panel"><div class="panel-header"><h2>${title}</h2>${actions}</div><div class="panel-body">${body}</div></section>`;
const refresh = `<button type="button" data-refresh-team>${icon('refresh')}Làm mới</button>`;
function proposal(t, esc) {
  const { badge, person, facts, chips } = records(esc);
  return `<article class="team-offer">
    <div class="item-line"><strong>${esc(t.direction)} · ${t.score}/100</strong>${badge(states[t.status], t.status === 'PENDING' ? 'wait' : t.status === 'CONFIRMED' ? 'good' : 'info')}</div>
    <div class="team-people">${t.members.map((m) => `<div class="item-line">${person(m.full_name, [m.code, m.leader ? 'Trưởng nhóm' : 'Thành viên', m.role].filter(Boolean).join(' · '))}${t.status === 'DRAFT' ? '' : badge(states[m.decision], m.decision === 'CONFIRMED' ? 'good' : 'neutral')}</div>`).join('')}</div>
    <div>Thời gian chung &nbsp; ${chips(t.details.slots.map((k) => slotNames[k]))}</div>
    ${facts(Object.entries(weights).map(([key, label]) => [label, '+' + Number(t.details.points[key].toFixed(1))]))}
    ${t.status === 'PENDING' ? `<strong>Hạn xác nhận · ${date(t.expires_at)}</strong>` : ''}
  </article>`;
}

function studentPanel(data, gate, esc) {
  const { chips, person, badge } = records(esc);
  const { pending, groups, skills, capacity } = data;
  if (pending) {
    const waiting = pending.members.find((m) => m.me)?.decision === 'PENDING';
    return section(
      'Đề xuất nhóm của bạn',
      proposal(pending, esc) +
        (waiting
          ? form(
              '/team-matching/proposals/' + pending.id,
              `
      <p>Nhóm chỉ được tạo khi tất cả đồng ý. Nếu có người từ chối hoặc hết hạn, các bạn sẽ trở lại danh sách chờ.</p>
      <div class="row-actions"><button class="primary" value="CONFIRMED" ${gate.allowed ? '' : 'disabled'}>Đồng ý tham gia</button>
      <button value="DECLINED">Từ chối và chờ ghép lại</button></div>`,
              'PATCH',
            )
          : '<p>Bạn đã đồng ý. Đang chờ các thành viên còn lại.</p>'),
      refresh,
    );
  }
  const p = data.pref ?? {};
  if (!gate.allowed && !data.pref) return '';
  if (capacity < 2 && !data.pref) return section('Ghép nhóm', 'Đợt này chỉ cho phép làm cá nhân.');
  const signup =
    gate.allowed && capacity >= 2
      ? form(
          '/team-matching/me',
          `
    <p>Đăng ký để khoa tìm bạn cùng nhóm. Bạn vẫn có thể tự lập nhóm hoặc nhận lời mời. Khi vào nhóm, đăng ký này sẽ tự kết thúc.</p>
    <p>Kỹ năng trong hồ sơ · ${skills.length ? chips(skills) : 'Chưa cập nhật'}</p>
    <div class="form-grid">
    <label>Hướng đề tài (tối đa 5, cách nhau bằng dấu phẩy)<input name="directions" placeholder="Web, AI" value="${esc(p.directions?.join(', ') ?? '')}" required></label>
    <label>Kỹ năng mong muốn ở bạn cùng nhóm<input name="desired_skills" placeholder="React, SQL" value="${esc(p.desired_skills?.join(', ') ?? '')}"></label>
    <label>Vai trò mong muốn<input name="preferred_role" list="team-roles" maxlength="50" required placeholder="Backend" value="${esc(p.preferred_role ?? '')}"></label>
    <datalist id="team-roles">${['Frontend', 'Backend', 'AI', 'Thiết kế', 'Kiểm thử', 'Phân tích dữ liệu'].map((v) => '<option>' + v + '</option>').join('')}</datalist>
    <label>Hình thức làm việc<select name="mode">${Object.entries({
      EITHER: 'Linh hoạt',
      ONLINE: 'Trực tuyến',
      ONSITE: 'Trực tiếp',
    })
      .map(([k, v]) => `<option value="${k}" ${p.mode === k ? 'selected' : ''}>${v}</option>`)
      .join('')}</select></label></div>
    <p>Chọn ít nhất một khoảng thời gian rảnh trong tuần</p>
    <div class="slot-row">${Object.entries(slotNames)
      .map(([k, v]) => checkbox('slots', k, p.slots?.includes(k), v))
      .join('')}</div>
    ${checkbox('willing_leader', 'yes', p.willing_leader, 'Tôi sẵn sàng làm trưởng nhóm')}
    <p class="label-note">Nếu không ai xung phong, người đăng ký sớm nhất sẽ được đề xuất làm trưởng nhóm. Các bạn sẽ thấy tên, mã sinh viên và vai trò của nhau khi có đề xuất.</p>
    <div class="form-actions">${submit(data.pref ? 'Cập nhật đăng ký' : 'Đăng ký ghép nhóm')}</div>`,
          'PUT',
        )
      : '';
  const proposalHint =
    data.pref && gate.allowed
      ? '<p>Bạn đang chờ ghép nhóm. Khi khoa công bố đề xuất cho bạn, bạn có thể đồng ý hoặc từ chối ngay tại đây.</p>'
      : '';
  const leave = data.pref
    ? form('/team-matching/me', '<button>Rút đăng ký ghép nhóm</button>', 'DELETE')
    : '';
  return (
    section(
      data.pref ? 'Đã đăng ký ghép nhóm' : 'Tìm bạn cùng nhóm',
      proposalHint + signup + (leave ? `<div class="team-actions">${leave}</div>` : ''),
      refresh,
    ) +
    (groups.length
      ? section(
          `Nhóm đang tuyển thành viên (${groups.length})`,
          `<div class="teams-list">${groups
            .map(
              (g) => `<article class="team-row">
            <div class="item-line"><h3>${esc(g.name)}</h3>${badge('Còn ' + g.remaining + ' chỗ', 'good')}</div>
            <strong>${esc(g.research_direction || 'Chưa chọn hướng')}</strong>
            ${person(g.leader_name, 'Trưởng nhóm')}
            ${g.status ? badge({ PENDING: 'Đã gửi yêu cầu', DECLINED: 'Yêu cầu bị từ chối', INVITED: 'Đã gửi lời mời' }[g.status], g.status === 'PENDING' ? 'wait' : 'neutral') : form('/groups/' + g.id + '/requests', '<button type="submit">' + icon('plus') + 'Xin vào nhóm</button>')}
          </article>`,
            )
            .join('')}</div>`,
        )
      : gate.allowed && capacity >= 2
        ? section(
            'Nhóm đang tuyển thành viên',
            '<p>Chưa có nhóm phù hợp đang tuyển. Khi có nhóm còn chỗ, bạn có thể chọn <strong>Xin vào nhóm</strong> tại đây.</p>',
          )
        : '')
  );
}

export function recruiting(g, esc) {
  return `<div class="panel-body">${form('/groups/' + g.id + '/recruiting', `<button value="${!g.recruiting}">${g.recruiting ? 'Dừng tuyển thành viên' : 'Mở tuyển thành viên'}</button>`, 'PATCH')}
    ${(g.requests ?? [])
      .map(
        (r) => `<p>${esc(r.full_name)} (${esc(r.code)}) muốn tham gia</p>
    <div class="row-actions">${['invitations', 'requests/decline'].map((path, i) => form('/groups/' + g.id + '/' + path, `<input type="hidden" name="student_code" value="${esc(r.code)}"><button>${i ? 'Từ chối' : 'Gửi lời mời'}</button>`)).join('')}</div>`,
      )
      .join('')}${refresh}</div>`;
}

function managerPanel(data, esc) {
  const { students, teams, eligible, grouped, config, run, capacity } = data;
  const registered = students.filter((s) => s.joined_at).length;
  const pending = teams.some((t) => t.status === 'PENDING');
  const number = (label, key, value, min, max) =>
    `<label>${label}<input required type="number" name="${key}" value="${value}" min="${min}" max="${max}"></label>`;
  const intro = section(
    'Ghép sinh viên chưa có nhóm',
    `
    ${records(esc).metrics([
      ['Đủ điều kiện', eligible, 'school'],
      ['Đã có nhóm', grouped, 'users', 'teal'],
      ['Chưa có nhóm', students.length, 'clock', 'amber'],
      ['Đăng ký ghép', registered, 'link', 'violet'],
    ])}
    ${
      capacity < 2
        ? 'Đợt này chỉ cho phép làm cá nhân.'
        : pending
          ? 'Đang chờ phản hồi. Lượt tiếp theo sẽ mở khi hết đề xuất đang chờ.'
          : form(
              '/team-matching/runs',
              `
      <p class="hint-box">Ưu tiên số sinh viên được ghép, tiếp đến điểm phù hợp và thời gian chờ. Hạn phản hồi kết thúc muộn nhất khi đóng mốc chọn hướng đề tài.</p>
      <div class="form-grid">${number('Điểm tối thiểu / 100', 'threshold', config.threshold, 0, 100)}${number('Thời gian xác nhận (giờ)', 'hours', config.hours, 1, 168)}</div>
      ${capacity >= 3 ? checkbox('triples', 'yes', config.triples, 'Cho phép ghép nhóm ba người') : ''}
      <details><summary>Trọng số tính điểm (tổng 100)</summary><div class="form-grid">${Object.entries(
        weights,
      )
        .map(([k, v]) => number(v, k, config.weights[k], 0, 100))
        .join('')}</div></details>
      <div class="form-actions">${submit('Chạy thử ghép nhóm', !registered)}</div>`,
            )
    }`,
    refresh,
  );
  const results = run
    ? section(
        'Lượt ' + run.round + (run.published_at ? ' · Đã công bố' : ' · Bản chạy thử'),
        `
    <p>${teams.length} nhóm · ${teams.reduce((n, t) => n + t.members.length, 0)} sinh viên được đề xuất</p>
    ${teams.map((t) => proposal(t, esc)).join('')}
    ${!run.published_at && teams.length ? form('/team-matching/runs/' + run.id + '/publish', submit('Công bố và gửi đề xuất')) : ''}`,
      )
    : '';
  return (
    intro +
    results +
    section(
      'Sinh viên chưa có nhóm',
      students.length
        ? `
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Sinh viên</th><th>Đăng ký ghép</th><th>Trạng thái</th></tr></thead>
    <tbody>${students.map((s) => `<tr><td>${records(esc).person(s.full_name, s.code)}</td><td>${s.joined_at ? date(s.joined_at) : '—'}</td><td>${esc(s.reason)}</td></tr>`).join('')}</tbody></table></div>`
        : 'Tất cả sinh viên đủ điều kiện đã có nhóm.',
    )
  );
}

export function teamPanel(data, gate, esc) {
  return gate ? studentPanel(data, gate, esc) : managerPanel(data, esc);
}

export function bindTeams(output, campaign, api, notify, load) {
  let busy = false;
  output.addEventListener('click', (e) => {
    if (e.target.closest('[data-show-groups]')) {
      const heading = output.querySelector('.teams-list')?.closest('section').querySelector('h2');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: 'start' });
      }
    }
    if (e.target.closest('[data-refresh-team]')) void load();
  });
  output.addEventListener('submit', async (e) => {
    const form = e.target;
    if (!form.matches('[data-team]')) return;
    e.preventDefault();
    if (busy) return;
    const route = form.dataset.team;
    const method = form.dataset.method;
    const fields = new FormData(form);
    let body = Object.fromEntries(fields);
    if (method === 'PUT') {
      body.directions = split(body.directions);
      body.desired_skills = split(body.desired_skills);
      body.slots = fields.getAll('slots');
      body.willing_leader = fields.has('willing_leader');
    } else if (route.endsWith('/runs')) {
      body = {
        threshold: Number(body.threshold),
        hours: Number(body.hours),
        triples: fields.has('triples'),
        weights: Object.fromEntries(Object.keys(weights).map((k) => [k, Number(fields.get(k))])),
      };
    } else if (route.endsWith('/recruiting')) body.recruiting = e.submitter.value === 'true';
    else if (method === 'PATCH') body.decision = e.submitter.value;
    busy = true;
    if (e.submitter) e.submitter.disabled = true;
    try {
      await api('/campaigns/' + campaign.value + route, { method, body });
      if (form.isConnected) {
        notify('Đã cập nhật ghép nhóm.');
        await load();
      }
    } catch (err) {
      if (form.isConnected) notify(err.message, true);
    } finally {
      busy = false;
      if (e.submitter) e.submitter.disabled = false;
    }
  });
}

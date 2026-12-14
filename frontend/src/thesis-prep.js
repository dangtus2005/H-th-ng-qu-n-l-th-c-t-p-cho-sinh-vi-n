import { records } from './records.js';
import { bindTeams, teamPanel, recruiting } from './team-formation.js';
import { campaignLabel, campaignBar } from './ui.js';

const statusNames = {
  DRAFT: 'Bản nháp',
  PENDING_APPROVAL: 'Chờ duyệt',
  REVISION_REQUIRED: 'Cần chỉnh sửa',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
  ASSIGNED: 'Đã phân công',
  CANCELLED: 'Đã hủy',
  PENDING: 'Đang chờ',
  CONFIRMED: 'Đã xác nhận',
  DECLINED: 'Đã từ chối',
};

export async function renderThesisPrep(page, area, { api, request, esc, notify, role }) {
  const { person, badge, chips, facts } = records(esc);
  const panel = (title, content) =>
    `<section class="panel"><div class="panel-header"><h2>${title}</h2></div>${content}</section>`;
  const option = (value, label, selected = '') =>
    `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
  const buttons = (label) =>
    `<div class="form-actions"><button type="submit" class="primary">${label}</button></div>`;
  const field = (label, name, value, max, required = false) =>
    `<label>${label}<input name="${name}" maxlength="${max}" value="${esc(value)}"${required ? ' required' : ''}></label>`;
  const status = (value) =>
    badge(
      statusNames[value] || value,
      ['APPROVED', 'CONFIRMED', 'ASSIGNED'].includes(value)
        ? 'good'
        : ['PENDING', 'PENDING_APPROVAL', 'REVISION_REQUIRED'].includes(value)
          ? 'wait'
          : ['DECLINED', 'REJECTED'].includes(value)
            ? 'error'
            : 'neutral',
    );
  const errorBox = (error) => `<p class="screen-error" role="alert">${esc(error.message)}</p>`;
  const ownsForm = (form) => form instanceof HTMLFormElement && form.hasAttribute('data-prep');
  const findTopic = (id) => topics.find((t) => t.id === id);
  let topics = [];
  let currentPath = '';
  let loadId = 0;
  let working = false;

  async function archive(form, output) {
    const id = ++loadId;
    const params = new URLSearchParams(new FormData(form));
    try {
      const rows = await api('/topic-archive?' + params);
      if (!output.isConnected || loadId !== id) return;
      output.innerHTML = rows.length
        ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Đề tài</th><th>Năm học</th><th>Hướng</th><th>Giảng viên</th></tr></thead>
           <tbody>${rows
             .map(
               (
                 t,
               ) => `<tr><td><details><summary>${esc(t.title_vi)}</summary><p>${esc(t.description)}</p></details></td>
             <td>${esc(t.start_year)}–${esc(t.end_year)}</td><td>${esc(t.research_field || '—')}</td>
             <td>${esc(t.supervisor_name || 'Chờ phân công')}</td></tr>`,
             )
             .join('')}</tbody></table></div>`
        : '<p class="empty">Không tìm thấy đề tài phù hợp.</p>';
    } catch (error) {
      if (output.isConnected && loadId === id) output.innerHTML = errorBox(error);
    }
  }

  if (page === 'topic-archive') {
    area.innerHTML = panel(
      'Tra cứu đề tài đã duyệt',
      `<form class="panel-body" data-prep="archive"><div class="form-grid">
      ${field('Tên đề tài', 'q', '', 255)}
      <label>Năm bắt đầu<input type="number" name="year" min="1900" max="3000"></label>
      ${field('Hướng', 'direction', '', 255)}${field('Giảng viên hướng dẫn', 'lecturer', '', 255)}
      </div>${buttons('Tìm đề tài')}</form><div data-archive-results aria-live="polite"></div>`,
    );
    const form = area.querySelector('form');
    const output = area.querySelector('[data-archive-results]');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void archive(form, output);
    });
    await archive(form, output);
    return;
  }
  if (page === 'thesis-groups' && role !== 'STUDENT') {
    area.innerHTML = '<p class="empty">Trang này dành cho sinh viên.</p>';
    return;
  }
  const campaigns = (await api('/master-data/campaigns')).filter((c) => c.type !== 'INTERNSHIP');
  if (!area.isConnected) return;
  if (!campaigns.length) {
    area.innerHTML = '<p class="empty">Không có đợt đồ án trong phạm vi của bạn.</p>';
    return;
  }
  const groupPage = page === 'thesis-groups' || page === 'team-matching';
  const preferred = groupPage
    ? campaigns.find((c) => ['OPEN', 'IN_PROGRESS'].includes(c.status))
    : undefined;
  const campaignOption = (c) => {
    const labels = {
      DRAFT: 'Bản nháp',
      OPEN: 'Đang mở',
      IN_PROGRESS: 'Đang thực hiện',
      DEFENSE: 'Bảo vệ',
      CLOSED: 'Đã đóng',
      ARCHIVED: 'Lưu trữ',
    };
    const label =
      groupPage && labels[c.status]
        ? campaignLabel(c) + ' · ' + labels[c.status]
        : campaignLabel(c);
    return option(c.id, label, preferred?.id);
  };
  area.innerHTML =
    campaignBar(
      'Đợt đồ án',
      `<select aria-label="Đợt đồ án" data-prep-campaign>${campaigns.map(campaignOption).join('')}</select>`,
    ) + '<div data-prep-content aria-live="polite"></div>';
  const campaign = area.querySelector('[data-prep-campaign]');
  const output = area.querySelector('[data-prep-content]');
  const formMarkup = (type, body, label, id = '') =>
    `<form class="panel-body" data-prep="${type}" data-id="${esc(id)}"><div class="form-grid">${body}</div>${buttons(label)}</form>`;

  function renderGroups(data, teams) {
    const active = data.groups.find((g) => g.confirmation_status === 'CONFIRMED');
    const availability = active
      ? 'Bạn đã xác nhận tham gia nhóm trong đợt này. Chỉ sinh viên chưa có nhóm mới có thể tự lập nhóm, đăng ký ghép tự động hoặc xin vào nhóm khác.'
      : !data.gate.allowed
        ? 'Chức năng lập nhóm, đăng ký ghép tự động và xin vào nhóm chỉ mở cho sinh viên đủ điều kiện trong mốc chọn hướng đề tài.'
        : '';
    const signup = !active ? teamPanel(teams, data.gate, esc) : '';
    const groupForm =
      !active && data.gate.allowed
        ? panel(
            'Tự lập nhóm',
            formMarkup(
              'create-group',
              field('Tên nhóm', 'name', '', 150, true) +
                field('Hướng đề tài', 'research_direction', '', 255, true),
              'Tự tạo nhóm',
            ),
          )
        : '';
    output.innerHTML =
      `<div class="group-notice">${badge(data.gate.reason, data.gate.allowed ? 'good' : 'wait')}
        ${availability ? `<span>${availability}</span>` : !teams.pending && !data.groups.length ? '<span>Bạn chưa có nhóm. Hãy tự tạo nhóm, đăng ký ghép hoặc xin vào một nhóm đang tuyển.</span>' : ''}
        ${!active && !teams.pending && teams.groups?.length ? `<button type="button" data-show-groups>Xem ${teams.groups.length} nhóm đang tuyển</button>` : ''}</div>` +
      (teams.pending ? signup + groupForm : groupForm + signup) +
      data.groups
        .map((g) => {
          const editable = g.is_leader && !g.locked && data.gate.allowed;
          const invite = g.confirmation_status === 'PENDING';
          return panel(
            esc(g.name || 'Nhóm đồ án'),
            `<div class="panel-body">
          <div class="item-line">${person(g.leader_name, 'Trưởng nhóm')}${status(g.confirmation_status)}</div>
          <p>Hướng đề tài · <strong>${esc(g.research_direction || 'Chưa chọn')}</strong></p>
          ${g.members?.length ? `<div class="team-people">${g.members.map((m) => `<div class="item-line">${person(m.full_name, m.code)}${status(m.status)}</div>`).join('')}</div>` : ''}
          ${g.locked && !invite ? '<p class="muted">Nhóm đang khóa thành viên do đã gửi nguyện vọng hoặc đã được phân công.</p>' : ''}
        </div>
        ${
          editable
            ? formMarkup(
                'edit-direction',
                field('Hướng đề tài', 'research_direction', g.research_direction, 255, true),
                'Lưu hướng',
                g.id,
              ) +
              formMarkup(
                'invite',
                field('Mã sinh viên', 'student_code', '', 50, true),
                'Mời thành viên',
                g.id,
              ) +
              recruiting(g, esc)
            : ''
        }
        ${
          invite
            ? `<form class="panel-body row-actions" data-prep="respond" data-id="${esc(g.id)}">
          <button type="submit" class="primary" value="CONFIRMED" ${data.gate.allowed && !g.locked && !active ? '' : 'disabled'}>Xác nhận vào nhóm</button>
          <button type="submit" value="DECLINED">Từ chối lời mời</button></form>`
            : ''
        }`,
          );
        })
        .join('');
  }

  function renderTopics(data, editId) {
    topics = data.topics;
    const selected = data.topics.find((t) => t.id === editId && t.can_edit);
    const remark = (label, name, value, max, required = false) =>
      `<label class="span-2">${label}<textarea name="${name}" maxlength="${max}" ${required ? 'required' : ''}>${esc(value)}</textarea></label>`;
    const t = selected || {};
    const mentor =
      role === 'STUDENT'
        ? `<label>Giảng viên hướng dẫn<select name="supervisor_id">
      ${option('', 'Chưa chọn · lưu nháp')}${data.advisers.map((a) => option(a.id, a.full_name, t.supervisor_id)).join('')}</select></label>`
        : '';
    const fields =
      field('Tên đề tài', 'title_vi', t.title_vi, 500, true) +
      field('Hướng đề tài', 'research_field', t.research_field, 255, true) +
      remark('Mô tả', 'description', t.description, 8000, true) +
      remark('Mục tiêu', 'objectives', t.objectives, 4000) +
      field(
        'Yêu cầu kiến thức (phân cách bằng dấu phẩy)',
        'required_skills',
        t.required_skills?.join(', '),
        1500,
      ) +
      field(
        'Công nghệ (phân cách bằng dấu phẩy)',
        'technologies',
        t.technologies?.join(', '),
        1500,
      ) +
      `<label>Số sinh viên tối đa<input type="number" name="max_students" min="1" max="${esc(data.max_students)}" value="${esc(t.max_students ?? data.max_students)}" required></label>` +
      mentor +
      '<label>Tài liệu PDF (tối đa 5 MB)<input type="file" name="document" accept=".pdf,application/pdf"></label>';
    output.innerHTML =
      (data.can_submit
        ? panel(
            selected ? 'Chỉnh sửa đề tài' : 'Đề xuất đề tài',
            formMarkup('topic', fields, 'Lưu đề tài', t.id),
          )
        : ['STUDENT', 'LECTURER'].includes(role)
          ? '<p class="panel-body muted">Chưa thể đề xuất. Xem thời gian và quyền tự đề xuất tại mục Đợt.</p>'
          : '') +
      panel(
        'Danh sách đề tài',
        `<div class="panel-body">${
          data.topics.length
            ? data.topics
                .map(
                  (row) =>
                    `<details><summary><span class="topic-title">${esc(row.title_vi)}</span> ${status(row.status)}</summary>
          ${facts([
            ['Tác giả', row.author_name],
            ['Hướng dẫn', row.supervisor_name || 'Chờ phân công'],
            ['Hướng đề tài', row.research_field || '—'],
            ['Số sinh viên tối đa', row.max_students],
          ])}
          <p>${esc(row.description)}</p>
          ${row.objectives ? `<p><strong>Mục tiêu</strong> · ${esc(row.objectives)}</p>` : ''}
          ${row.required_skills?.length ? `<p>Kiến thức &nbsp; ${chips(row.required_skills)}</p>` : ''}
          ${row.technologies?.length ? `<p>Công nghệ &nbsp; ${chips(row.technologies)}</p>` : ''}
          ${row.feedback ? `<p>Nhận xét: ${esc(row.feedback)}</p>` : ''}
          <div class="row-actions">
            ${row.has_document ? `<button type="button" data-prep-action="download" data-id="${esc(row.id)}">Tải PDF</button>` : ''}
            ${row.can_edit ? `<button type="button" data-prep-action="edit" data-id="${esc(row.id)}">Chỉnh sửa</button>` : ''}
            ${row.can_review ? `<button type="button" data-prep-action="similar" data-id="${esc(row.id)}">Kiểm tra trùng</button>` : ''}
          </div><div data-duplicates aria-live="polite"></div>
          ${
            row.assign_advisers?.length
              ? `<form class="panel-body" data-prep="assign-adviser" data-id="${esc(row.id)}">
            <label>Giảng viên hướng dẫn<select name="supervisor_id" required>
            ${option('', 'Chọn giảng viên')}${row.assign_advisers.map((a) => option(a.id, a.full_name)).join('')}
            </select></label>${buttons('Phân công hướng dẫn')}</form>`
              : row.assign_advisers
                ? '<p>Chưa có giảng viên phù hợp với bộ môn và đợt.</p>'
                : ''
          }
          ${
            row.can_review || row.can_adviser_review
              ? `<form class="panel-body" data-prep="review" data-id="${esc(row.id)}">
            ${remark('Nhận xét', 'feedback', '', 2000)}
            <div class="row-actions">
              ${row.can_review ? '<button type="submit" value="approve" class="primary">Duyệt</button>' : ''}
              <button type="submit" value="revise">Yêu cầu sửa</button><button type="submit" value="reject">Từ chối</button>
            </div></form>`
              : ''
          }
        </details>`,
                )
                .join('')
            : '<p class="empty">Chưa có đề tài để hiển thị.</p>'
        }</div>`,
      );
  }

  async function load(editId = '') {
    const id = ++loadId;
    const section =
      page === 'team-matching' ? 'team-matching' : page === 'thesis-groups' ? 'groups' : 'topics';
    currentPath = `/campaigns/${campaign.value}/${section}`;
    output.innerHTML = '<p class="loading">Đang tải…</p>';
    try {
      const [data, teams] = await Promise.all([
        api(currentPath),
        section === 'groups' ? api('/campaigns/' + campaign.value + '/team-matching/me') : null,
      ]);
      if (!output.isConnected || loadId !== id) return;
      if (section === 'groups') renderGroups(data, teams);
      else if (section === 'team-matching') output.innerHTML = teamPanel(data, null, esc);
      else {
        renderTopics(data, editId);
        if (editId) output.querySelector('form[data-prep=topic] input')?.focus();
      }
    } catch (error) {
      if (output.isConnected && loadId === id) output.innerHTML = errorBox(error);
    }
  }

  output.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!ownsForm(form)) return;
    event.preventDefault();
    if (working) return;
    const kind = form.dataset.prep;
    const id = form.dataset.id;
    const fields = new FormData(form);
    let path = currentPath + (id ? '/' + id : '');
    let method = 'POST';
    let body = Object.fromEntries(fields);
    if (kind === 'edit-direction') method = 'PATCH';
    if (kind === 'invite') path += '/invitations';
    if (kind === 'respond') {
      path += '/invitations/me';
      method = 'PATCH';
      body = { decision: event.submitter?.value };
    }
    if (kind === 'review') {
      path += '/review';
      body.decision = event.submitter?.value;
    }
    if (kind === 'assign-adviser') {
      path += '/adviser';
      method = 'PUT';
    }
    if (kind === 'topic') {
      if (id) method = 'PATCH';
      if (!fields.get('document')?.size) fields.delete('document');
      body = fields;
    }
    const generation = loadId;
    const submitter = event.submitter;
    const initiallyDisabled = submitter?.disabled;
    working = true;
    if (submitter) submitter.disabled = true;
    try {
      await api(path, { method, body });
      if (generation === loadId && form.isConnected) {
        notify('Đã lưu thay đổi.');
        await load();
      }
    } catch (error) {
      if (form.isConnected) notify(error.message, true);
    } finally {
      working = false;
      if (submitter) submitter.disabled = initiallyDisabled;
    }
  });

  output.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-prep-action]');
    if (!btn) return;
    const { id, prepAction } = btn.dataset;
    if (prepAction === 'edit') {
      await load(id);
      return;
    }
    const path = currentPath + '/' + id;
    try {
      if (prepAction === 'similar') {
        const matches = await api(path + '/similar');
        if (!btn.isConnected) return;
        btn.closest('details').querySelector('[data-duplicates]').innerHTML = matches.length
          ? `<ul>${matches.map((t) => `<li>${esc(t.title_vi)} · ${esc(t.score)}% tương đồng tên</li>`).join('')}</ul>`
          : '<p>Chưa tìm thấy tiêu đề tương tự trong bộ môn.</p>';
      } else {
        const topic = findTopic(id);
        const response = await request(path + '/document');
        const url = URL.createObjectURL(await response.blob());
        const a = document.createElement('a');
        a.href = url;
        a.download = (topic?.title_vi || 'de-tai') + '.pdf';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      if (btn.isConnected) notify(error.message, true);
    }
  });
  if (groupPage) bindTeams(output, campaign, api, notify, load);
  campaign.addEventListener('change', () => void load());
  await load();
}

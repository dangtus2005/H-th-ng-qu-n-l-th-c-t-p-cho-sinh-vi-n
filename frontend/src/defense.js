import { campaignBar, icon } from './ui.js';
import { records, shortDate } from './records.js';
const labels = {
  THESIS_REVIEWER: 'Phản biện',
  THESIS_COUNCIL: 'Hội đồng',
  CHAIRMAN: 'Chủ tịch',
  SECRETARY: 'Thư ký',
  REVIEWER_MEMBER: 'Phản biện',
  CHANGE_TOPIC: 'Đổi đề tài',
  CHANGE_SUPERVISOR: 'Đổi người hướng dẫn',
  CHANGE_COMPANY: 'Đổi nơi thực tập',
  EXTEND_DEADLINE: 'Gia hạn',
  DEFER_DEFENSE: 'Hoãn bảo vệ',
  WITHDRAW_COURSE: 'Bỏ cuộc',
  PENDING: 'Chờ duyệt',
  APPROVED_STEP_1: 'Giảng viên đã đồng ý',
  APPROVED_FINAL: 'Đã duyệt',
  CANCELLED: 'Đã rút',
  REJECTED: 'Từ chối',
};
export async function renderDefense(page, area, { api, request, esc, notify, role }) {
  const { badge, facts, person } = records(esc);
  const defense = page === 'defense',
    campaigns = (await api('/master-data/campaigns')).filter(
      (c) => !defense || c.type !== 'INTERNSHIP',
    );
  const options = (rows) =>
    rows.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
  const select = (key, label, rows) =>
    `<label>${label}<select name="${key}" required><option value="">Chọn</option>${options(rows)}</select></label>`;
  const input = (key, label, type = 'text', attrs = 'required') =>
    `<label>${label}<input type="${type}" name="${key}" ${attrs}></label>`;
  const note = (key, label, required = true) =>
    `<label class="span-2">${label}<textarea name="${key}" ${required ? 'required' : ''}></textarea></label>`;
  const panel = (title, body) =>
    `<section class="panel"><header class="panel-header"><h2>${esc(title)}</h2></header><div class="panel-body">${body}</div></section>`;
  const form = (action, body, button) =>
    `<form data-action="${esc(action)}"><div class="form-grid">${body}</div><div class="form-actions"><button class="primary">${button}</button></div></form>`;
  if (!campaigns.length) {
    area.innerHTML = panel('Đợt', 'Chưa có đợt phù hợp.');
    return;
  }
  area.innerHTML =
    campaignBar(
      'Chọn đợt',
      `<select aria-label="Đợt" data-campaign>${options(campaigns)}</select>`,
    ) + '<div data-content></div>';
  const picker = area.querySelector('[data-campaign]'),
    out = area.querySelector('[data-content]');
  let serial = 0,
    base = '';
  async function load() {
    const generation = ++serial;
    const route = '/campaigns/' + picker.value;
    out.innerHTML = 'Đang tải…';
    base = route;
    try {
      const d = await api(route + (defense ? '/defense' : '/exceptions'));
      if (serial !== generation) return;
      out.innerHTML = defense ? defenseView(d) : requestsView(d);
      const type = out.querySelector('[name=type]');
      if (type) {
        type.onchange = () => targetFields(type, d);
        type.onchange();
      }
      const scope = out.querySelector('[name=scope]');
      if (scope) {
        scope.onchange = () => {
          const target = scope.form.querySelector('[data-target]');
          target.innerHTML =
            scope.value === 'group'
              ? select('target', 'Nhóm', d.groups)
              : scope.value === 'class'
                ? input('target', 'Mã lớp')
                : '';
        };
        scope.onchange();
      }
    } catch (e) {
      if (serial === generation) out.textContent = e.message;
    }
  }
  function defenseView(d) {
    if (!d.assignments.length)
      return panel('Phân công', 'Chưa có phân công thuộc phạm vi của bạn.');
    return d.assignments
      .map((a) => {
        const path = '/defense/' + a.id + '/',
          members = a.members || [],
          students = a.students || [];
        let body = `<div class="record"><div class="item-line">${person(a.supervisor, 'Giảng viên hướng dẫn')}
          ${a.schedule_id ? badge(a.meeting_minutes_qa ? 'Đã có biên bản' : 'Đã xếp lịch', 'good') : badge('Chưa xếp lịch', 'wait')}</div>
          <h3>${esc(a.title_vi)}</h3></div>`;
        if (!a.schedule_id) {
          if (d.manager && a.status === 'ALLOWED_TO_DEFEND') {
            const normalize = (v) =>
              (v || '')
                .toLocaleLowerCase('vi')
                .split(/[^\p{L}0-9]+/u)
                .filter((x) => x.length > 2);
            const relevant = new Set(normalize(a.research_field));
            const fit = (l) => normalize(l.specialization).filter((x) => relevant.has(x)).length;
            const choices = d.lecturers
              .filter((l) => l.id !== a.supervisor_id && l.id !== a.co_supervisor_id)
              .sort((x, y) => fit(y) - fit(x) || x.load - y.load)
              .map((l) => ({
                ...l,
                name:
                  l.name +
                  ' · ' +
                  (l.specialization || 'Chưa ghi chuyên môn') +
                  ' · ' +
                  l.load +
                  ' phản biện',
              }));
            body +=
              `<p>Chọn giảng viên theo chuyên môn và số lượt phản biện đang phụ trách.</p><p>Hướng đề tài: ${esc(a.research_field || 'Chưa ghi')}</p>` +
              form(
                path + 'schedule',
                input('name', 'Tên hội đồng') +
                  input('room', 'Phòng') +
                  input('start_time', 'Bắt đầu', 'datetime-local') +
                  input('end_time', 'Kết thúc', 'datetime-local') +
                  select('reviewer_id', 'Phản biện', choices) +
                  select('chair_id', 'Chủ tịch', choices) +
                  select('secretary_id', 'Thư ký', choices),
                'Xếp lịch bảo vệ',
              );
          }
        } else {
          body += `<div class="board-meta"><strong>${esc(a.council)}</strong>
            <span>${icon('building')}${esc(a.room)}</span><span>${icon('calendar')}${shortDate(a.start_time, false)}</span>
            <span>${icon('clock')}${[a.start_time, a.end_time].map((t) => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })).join(' – ')}</span></div>
            ${facts(members.map((m) => [labels[m.position], m.name]))}`;
          for (const s of students) {
            for (const slot of ['THESIS_REVIEWER', 'THESIS_COUNCIL']) {
              const prior = d.grades.find(
                (g) =>
                  g.student_id === s.id &&
                  g.assignment_id === a.id &&
                  g.evaluator_id === d.me &&
                  g.slot === slot,
              );
              const can =
                role === 'LECTURER' &&
                (slot === 'THESIS_REVIEWER'
                  ? d.me === a.reviewer_id
                  : members.some((m) => m.id === d.me));
              if (!can || a.meeting_minutes_qa) continue;
              const rubric = prior || d.templates.find((t) => t.slot === slot);
              body += `<details><summary>${labels[slot]} · ${esc(s.name)}${prior ? ' · ' + esc(prior.total_score) + '/10' : ''}</summary>`;
              if (!rubric) body += '<p>Khoa cần gắn rubric cho đợt.</p>';
              else
                body += form(
                  path + 'grade',
                  `<input name="template_id" type="hidden" value="${esc(prior?.template_id || rubric.id)}"><input name="slot" type="hidden" value="${slot}"><input name="student_id" type="hidden" value="${esc(s.id)}">` +
                    rubric.criteria
                      .map((c, i) =>
                        input(
                          'score',
                          esc(c.title) +
                            ' · ' +
                            esc(c.weight) +
                            '% · tối đa ' +
                            esc(c.max) +
                            (c.guide ? ' · ' + esc(c.guide) : '') +
                            (c.levels ? ' · ' + esc(c.levels) : ''),
                          'number',
                          `min="0" max="${esc(c.max)}" step=".01" required value="${esc(prior?.scores[i] ?? '')}"`,
                        ),
                      )
                      .join('') +
                    note('comment', 'Nhận xét', false),
                  'Lưu phiếu chấm',
                );
              body += '</details>';
            }
          }
          for (const g of d.grades.filter((g) => g.assignment_id === a.id))
            body += `<p>${esc(students.find((s) => s.id === g.student_id)?.name)} · ${labels[g.slot]} · ${esc(members.find((m) => m.id === g.evaluator_id)?.name)} · ${esc(g.total_score)}/10 · ${esc(g.comment || '')}</p>`;
          if (
            !a.meeting_minutes_qa &&
            role === 'LECTURER' &&
            members.some((m) => m.id === d.me && ['CHAIRMAN', 'SECRETARY'].includes(m.position))
          )
            body += form(
              path + 'minutes',
              note('minutes', 'Nội dung hỏi đáp và kết luận') +
                note('revision', 'Yêu cầu chỉnh sửa sau bảo vệ', false),
              'Chốt biên bản',
            );
          if (a.meeting_minutes_qa) {
            body +=
              '<h4>Biên bản hội đồng</h4><p>' +
              esc(a.meeting_minutes_qa) +
              '</p><p>' +
              esc(a.revision_notes || '') +
              '</p>';
            if (role === 'STUDENT' && a.leader_id === d.me && !a.approved_at)
              body += form(
                path + 'deposit',
                input(
                  'document',
                  'Bản lưu chiểu PDF (tối đa 5 MB)',
                  'file',
                  'accept=".pdf" required',
                ),
                'Nộp bản lưu chiểu',
              );
            if (a.filename)
              body +=
                '<button data-file="' +
                path +
                'file">' +
                esc(a.filename) +
                '</button><p>' +
                (a.approved_at ? 'Đã nghiệm thu lưu chiểu' : 'Chờ nghiệm thu') +
                '</p>';
            if (
              a.filename &&
              !a.approved_at &&
              (d.manager || (role === 'LECTURER' && a.supervisor_id === d.me))
            )
              body += form(path + 'accept', '', 'Duyệt bản lưu chiểu');
          }
        }
        return panel(a.group_name || 'Nhóm đồ án', body);
      })
      .join('');
  }
  function targetFields(field, d) {
    const dest = field.form.querySelector('[data-target]');
    const map = {
      CHANGE_TOPIC: ['Đề tài mới', d.topics],
      CHANGE_SUPERVISOR: ['Người hướng dẫn mới', d.lecturers],
      CHANGE_COMPANY: ['Doanh nghiệp mới', d.companies],
      EXTEND_DEADLINE: ['Mốc cần gia hạn', d.milestones],
    };
    const choice = map[field.value];
    dest.innerHTML =
      (choice ? select('target', ...choice) : '') +
      (field.value === 'EXTEND_DEADLINE' ? input('until', 'Hạn mới', 'datetime-local') : '');
  }
  function requestsView(d) {
    let html = '';
    if (d.student)
      html += panel(
        'Gửi đơn',
        form(
          '/exceptions',
          select(
            'type',
            'Loại đơn',
            [
              'CHANGE_TOPIC',
              'CHANGE_SUPERVISOR',
              'CHANGE_COMPANY',
              'EXTEND_DEADLINE',
              'DEFER_DEFENSE',
              'WITHDRAW_COURSE',
            ].map((id) => ({ id, name: labels[id] })),
          ) +
            '<div data-target></div>' +
            note('reason', 'Lý do'),
          'Gửi đơn',
        ) + '<p><a href="#results">Gửi phúc khảo điểm đã công bố</a></p>',
      );
    if (d.manager)
      html += panel(
        'Gửi thông báo',
        form(
          '/broadcast',
          select('scope', 'Người nhận', [
            { id: 'campaign', name: 'Cả đợt' },
            { id: 'class', name: 'Theo lớp' },
            { id: 'group', name: 'Theo nhóm' },
          ]) +
            '<div data-target></div>' +
            input('title', 'Tiêu đề') +
            note('content', 'Nội dung'),
          'Gửi thông báo',
        ) + '<p><a href="#results">Xử lý phúc khảo và xem nhật ký đợt</a></p>',
      );
    return (
      html +
      (d.requests.length
        ? d.requests
            .map((r) => {
              const waiting = ['PENDING', 'APPROVED_STEP_1'].includes(r.status);
              const first = r.status === 'PENDING' && r.payload_data.adviser;
              let body = `<div class="record"><div class="item-line">${person(r.requester, 'Người gửi đơn')}${badge(labels[r.status] || r.status, waiting ? 'wait' : r.status === 'APPROVED_FINAL' ? 'good' : 'neutral')}</div>
              <p>${esc(r.reason)}</p>
              ${r.target_label || r.payload_data.until ? facts([...(r.target_label ? [['Đề nghị', r.target_label]] : []), ...(r.payload_data.until ? [['Hạn đề nghị', shortDate(r.payload_data.until)]] : [])]) : ''}</div>`;
              for (const v of [r.step1_comment, r.final_comment])
                if (v) body += '<p>' + esc(v) + '</p>';
              if (waiting && (d.student || (d.manager ? !first : first)))
                body +=
                  '<details><summary>' +
                  (d.student ? 'Rút đơn' : 'Xử lý đơn') +
                  '</summary>' +
                  form(
                    '/exceptions/' + r.id,
                    select(
                      'decision',
                      'Xử lý',
                      d.student
                        ? [{ id: 'cancel', name: 'Rút đơn' }]
                        : [
                            { id: 'approve', name: 'Đồng ý' },
                            { id: 'reject', name: 'Từ chối' },
                          ],
                    ) + note('comment', 'Ý kiến'),
                    'Lưu quyết định',
                  ) +
                  '</details>';
              return panel(labels[r.type] || r.type, body);
            })
            .join('')
        : panel('Danh sách đơn', 'Chưa có đơn trong phạm vi của bạn.'))
    );
  }
  out.onclick = async (e) => {
    const btn = e.target.closest('[data-file]');
    if (!btn) return;
    try {
      const res = await request(base + btn.dataset.file);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = btn.textContent;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      notify(err.message);
    }
  };
  out.onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target,
      fd = new FormData(f),
      fields = Object.fromEntries(fd),
      action = f.dataset.action;
    const button = f.querySelector('button');
    button.disabled = true;
    try {
      for (const k of ['start_time', 'end_time', 'until'])
        if (fields[k]) fields[k] = new Date(fields[k]).toISOString();
      if (fd.has('score')) fields.scores = fd.getAll('score').map(Number);
      const result = await api(base + action, {
        method: 'POST',
        body: fd.has('document') ? fd : fields,
      });
      notify(result.message || 'Đã lưu');
      await load();
    } catch (err) {
      notify(err.message);
      button.disabled = false;
    }
  };
  picker.onchange = load;
  await load();
}

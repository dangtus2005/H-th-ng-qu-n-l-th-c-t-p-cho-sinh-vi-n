import { records, shortDate } from './records.js';
import { campaignLabel, icon } from './ui.js';

export async function renderDashboard(area, { api, request, esc, notify }) {
  const { metrics, progress } = records(esc);
  const campaigns = await api('/master-data/campaigns');
  const majors = await api('/master-data/majors');
  if (!area.isConnected) return;
  if (!campaigns.length) {
    area.innerHTML = '<p class="empty">Chưa có đợt trong phạm vi của bạn.</p>';
    return;
  }
  area.innerHTML = `<section class="panel dashboard-controls"><div class="panel-body"><label>Đợt<select data-dashboard-campaign>${campaigns.map((c) => `<option value="${esc(c.id)}">${esc(campaignLabel(c))}</option>`).join('')}</select></label>
    <form data-dashboard-filters class="form-grid"><label>Ngành<select name="major_id"><option value="">Tất cả</option>${majors.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></label><label>Giảng viên<select name="lecturer_id"><option value="">Tất cả</option></select></label><label>Doanh nghiệp<select name="company_id"><option value="">Tất cả</option></select></label><button type="submit" class="primary">Áp dụng bộ lọc</button></form>
    <div class="action-bar"><button type="button" data-dashboard-refresh>${icon('refresh')}Làm mới</button><div class="row-actions"><button type="button" data-dashboard-export>${icon('download')}Xuất Excel</button><button type="button" data-dashboard-print>${icon('print')}In / Lưu PDF</button></div></div></div></section><div data-dashboard-content aria-live="polite"></div>`;
  const select = area.querySelector('[data-dashboard-campaign]'),
    out = area.querySelector('[data-dashboard-content]');
  let version = 0,
    query = '';
  const path = () => `/campaigns/${select.value}/dashboard`;
  const table = (headers, rows) =>
    `<div class="table-wrap"><table class="data-table"><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  async function load() {
    const current = ++version;
    out.innerHTML = '<p class="empty">Đang tải thống kê…</p>';
    try {
      const d = await api(path() + query);
      if (current !== version || !area.isConnected) return;
      if (!query)
        for (const [name, values] of [
          ['lecturer_id', d.lecturers],
          ['company_id', d.companies],
        ])
          area.querySelector(`[name="${name}"]`).innerHTML =
            '<option value="">Tất cả</option>' +
            values.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('');
      const cards = [
        ['Sinh viên', d.students, 'users'],
        ['Đề tài', d.topics, 'book', 'violet'],
        ['Nhóm đã phân công', d.matched, 'save', 'teal'],
        ['Nhóm chưa phân công', d.unmatched, 'clock', 'amber'],
        ['Thực tập đã duyệt', d.placements, 'briefcase', 'teal'],
        ['Thực tập chờ duyệt', d.waiting_placements, 'clock', 'amber'],
      ];
      const total = d.grades.reduce((n, g) => n + Number(g.count), 0);
      out.innerHTML = `<section aria-label="Số liệu tổng quan"><div class="item-line"><h2>${esc(d.campaign.name)}</h2><span class="label-note">Cập nhật ${shortDate(d.generated_at)}</span></div>
       ${metrics(cards, 'dashboard-metrics')}</section>
       <section class="panel"><div class="panel-header"><h2>Tiến độ báo cáo</h2><small class="label-note">Tính theo bản nộp mới nhất</small></div>
       ${d.reports.length ? table(['Mốc', 'Đồ án đã nộp / phân công', 'Đồ án trễ', 'Thực tập đã nộp / đã duyệt', 'Thực tập trễ'], d.reports.map((r) => `<tr><td>${esc(r.title)}</td><td>${progress(r.thesis_submitted, d.matched, 'Đồ án đã nộp')}</td><td>${esc(r.thesis_late)}</td><td>${progress(r.internship_submitted, d.placements, 'Thực tập đã nộp')}</td><td>${esc(r.internship_late)}</td></tr>`).join('')) : '<p class="empty">Chưa có mốc báo cáo.</p>'}</section>
       <section class="panel"><div class="panel-header"><h2>Phân bố điểm tổng kết</h2></div><div class="panel-body">
       <p class="label-note">Ngưỡng đạt 5/10. Chỉ tính sinh viên đã có điểm. Sinh viên chỉ xem điểm đã công bố của mình.</p>
       ${total ? `<dl class="grade-bands">${d.grades.map((g) => `<div><dt>${esc(g.label)}</dt><dd><progress max="${total}" value="${esc(g.count)}" aria-label="${esc(g.label)}"></progress><strong>${esc(g.count)}</strong></dd></div>`).join('')}</dl>` : '<p>Chưa có điểm trong phạm vi này.</p>'}</div></section>`;
    } catch (e) {
      if (current === version && area.isConnected)
        out.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  }
  select.addEventListener('change', () => {
    query = '';
    area.querySelector('form').reset();
    void load();
  });
  area.querySelector('[data-dashboard-filters]').addEventListener('submit', (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(e.target)) if (v.trim()) params.set(k, v.trim());
    query = params.size ? '?' + params : '';
    void load();
  });
  area.querySelector('[data-dashboard-refresh]').addEventListener('click', () => void load());
  area.querySelector('[data-dashboard-print]').addEventListener('click', () => window.print());
  area.querySelector('[data-dashboard-export]').addEventListener('click', async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      const response = await request(path() + '/export' + query);
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bao-cao-tong-hop.xlsx';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      notify(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  await load();
}

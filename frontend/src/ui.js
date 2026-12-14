export function campaignLabel(campaign) {
  const semester = campaign.semester_name || '';
  const year =
    campaign.academic_year_start &&
    campaign.academic_year_end &&
    !semester.includes(String(campaign.academic_year_start))
      ? `${campaign.academic_year_start}–${campaign.academic_year_end}`
      : '';
  return [semester, year, campaign.name].filter(Boolean).join(' · ');
}

const paths = {
  chart: '<path d="M4 3v17h17M9 15v-5m5 5V5m5 10v-3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  link: '<path d="m10 13 4-4m-6 2-2 2a4 4 0 0 0 6 6l3-3m1-3 2-2a4 4 0 0 0-6-6L9 8"/>',
  briefcase:
    '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V4h8v3M3 12q9 4 18 0m-9 0v3"/>',
  message:
    '<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z"/><path d="M7 9h10M7 13h6"/>',
  refresh: '<path d="M20 10a8 8 0 1 0-1 7M20 4v6h-6"/>',
  bell: '<path d="M4 18h16l-2-4V9a6 6 0 0 0-12 0v5ZM10 21h4"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  print: '<path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6Z"/>',
  school: '<path d="m3 9 9-6 9 6-9 6-9-6Z"/><path d="M6 11v6l6 4 6-4v-6M21 9v7"/>',
  users:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  book: '<path d="M4 4h6a3 3 0 0 1 3 3v14a4 4 0 0 0-4-3H4V4ZM20 4h-4a3 3 0 0 0-3 3v14a4 4 0 0 1 4-3h3V4Z"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  building:
    '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h1m4 0h1M9 11h1m4 0h1M10 21v-5h4v5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18M8 15h2m4 0h2M8 18h2"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6ZM14 2v6h6M8 13h8M8 17h5"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8 12 3 3 5-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="m16 3 5 5-12 12-6 1 1-6L16 3ZM13 6l5 5"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  save: '<path d="m5 12 4 4L19 6"/>',
  logout: '<path d="M9 4H4v16h5M9 12h12m-4-4 4 4-4 4"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
};

export const icon = (name) =>
  /* HTML */ `<svg
    class="icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    ${paths[name] || paths.grid}
  </svg>`;

export function campaignBar(title, control) {
  return `<section class="panel campaign-bar"><h2>${icon('calendar')}${title}</h2>${control}</section>`;
}

export const pageIcons = {
  dashboard: 'chart',
  'team-matching': 'link',
  defense: 'school',
  exceptions: 'message',
  profile: 'user',
  'bulk-import': 'upload',
  users: 'users',
  majors: 'book',
  specializations: 'layers',
  campaigns: 'calendar',
  wishes: 'book',
  matching: 'users',
  'thesis-reports': 'file',
  internships: 'briefcase',
  rubrics: 'book',
  results: 'chart',
  notifications: 'bell',
  'thesis-groups': 'users',
  'thesis-topics': 'file',
  'topic-workflow': 'file',
  'topic-archive': 'book',
  audit: 'history',
  faculties: 'building',
  departments: 'grid',
  'academic-years': 'calendar',
  semesters: 'calendar',
  'training-systems': 'school',
  'document-templates': 'file',
  account: 'user',
};

export function enhanceUI(root) {
  root.querySelectorAll('.panel-header h2').forEach((heading) => {
    if (heading.querySelector('.icon')) {
      return;
    }
    const text = heading.textContent.toLocaleLowerCase('vi');
    const name =
      [
        [/công việc|đề tài|báo cáo/, 'file'],
        [/thành viên|sinh viên|nhóm/, 'users'],
        [/lịch|thời gian/, 'calendar'],
        [/nhật ký/, 'history'],
        [/bảo vệ|hội đồng/, 'school'],
        [/đánh giá|điểm|thống kê|tiến độ/, 'chart'],
        [/thực tập/, 'briefcase'],
        [/thêm|tạo/, 'plus'],
        [/sửa/, 'edit'],
        [/mật khẩu|khôi phục/, 'lock'],
        [/excel|tải lên/, 'upload'],
      ].find(([pattern]) => pattern.test(text))?.[1] || 'layers';
    heading.insertAdjacentHTML('afterbegin', icon(name));
  });
  root.querySelectorAll('button').forEach((button) => {
    if (button.querySelector('.icon') || button.closest('#notice')) {
      return;
    }
    const text = button.textContent.toLocaleLowerCase('vi');
    const name = /đăng xuất/.test(text)
      ? 'logout'
      : /xóa|bỏ vai trò/.test(text)
        ? 'trash'
        : /tải xuống|tải file/.test(text)
          ? 'download'
          : /tải.*lên|nhập tài khoản/.test(text)
            ? 'upload'
            : /sửa/.test(text)
              ? 'edit'
              : /thêm/.test(text)
                ? 'plus'
                : /lưu|xác nhận|đặt lại/.test(text)
                  ? 'save'
                  : /đăng nhập/.test(text)
                    ? 'arrow'
                    : /tìm/.test(text)
                      ? 'search'
                      : null;
    if (name) {
      button.insertAdjacentHTML('afterbegin', icon(name));
    }
    if (/^xóa|bỏ vai trò/.test(text)) {
      button.classList.add('danger');
    }
  });
}

// Keep column headings with values when a wide table stacks on small screens.
// Only simple tables are eligible. Tables with grouped headers retain their layout.
function labelColumns(table) {
  if (!table.tHead || table.tHead.rows.length !== 1 || table.querySelector('[rowspan],[colspan]'))
    return;
  const headers = Array.from(table.tHead.rows[0].cells, (c) => c.textContent.trim());
  if (headers.length < 2 || headers.some((h) => !h)) return;
  table.classList.add('stackable');
  for (const heading of table.tHead.rows[0].cells) heading.scope = 'col';
  for (const section of table.tBodies) {
    for (const row of section.rows) {
      for (const cell of row.cells) cell.dataset.column = headers[cell.cellIndex] || '';
    }
  }
}

// Campaign changes replace the contents of the current view without changing routes.
export function watchWorkspace(area) {
  const observer = new MutationObserver((changes) => {
    const roots = new Set();
    for (const change of changes) {
      if (
        [...change.addedNodes].some(
          (node) => node instanceof HTMLElement && !node.matches('option'),
        )
      ) {
        roots.add(change.target);
      }
    }
    for (const root of roots) {
      if (!root.isConnected) continue;
      enhanceUI(root);
      root.querySelectorAll('table').forEach(labelColumns);
      const table = root.closest('table');
      if (table) labelColumns(table);
    }
  });
  observer.observe(area, { childList: true, subtree: true });
}

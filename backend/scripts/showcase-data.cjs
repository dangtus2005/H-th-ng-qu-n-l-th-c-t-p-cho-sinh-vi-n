// Public references and the boundary between public and simulated data: docs/DEMO-GIANG-VIEN.md.
const catalog = [
  [
    'SE',
    'Công nghệ phần mềm',
    'Phát triển phần mềm',
    '7480103',
    'Kỹ thuật phần mềm',
    'Phát triển ứng dụng web',
  ],
  [
    'IS',
    'Hệ thống thông tin',
    'Hệ thống thông tin quản lý',
    '7480104',
    'Hệ thống thông tin',
    'Phân tích nghiệp vụ',
  ],
  [
    'CS',
    'Khoa học máy tính',
    'Xử lý ngôn ngữ tự nhiên (mô phỏng)',
    '7480101',
    'Khoa học máy tính',
    'Học máy',
  ],
  [
    'NT',
    'Mạng máy tính và Truyền thông',
    'Mạng máy tính',
    '7480102',
    'Mạng máy tính và truyền thông dữ liệu',
    'Điện toán đám mây',
  ],
  [
    'CE',
    'Kỹ thuật máy tính',
    'Hệ thống nhúng và Robots',
    '7480106',
    'Kỹ thuật máy tính',
    'Internet vạn vật',
  ],
];

const companies = [
  [
    'FPT Software',
    'https://fptsoftware.com',
    'Phát triển API quản lý đơn hàng',
    'Java, Spring Boot, SQL',
  ],
  [
    'TMA Solutions',
    'https://www.tmasolutions.com',
    'Kiểm thử tự động ứng dụng web',
    'TypeScript, Playwright',
  ],
  ['VNG', 'https://vng.com.vn', 'Phát triển giao diện quản lý nội dung', 'React, CSS, TypeScript'],
  [
    'KMS Technology',
    'https://kms-technology.com',
    'Phân tích chất lượng dữ liệu',
    'Python, SQL, Power BI',
  ],
  [
    'Bosch Global Software Technologies',
    'https://www.bosch-softwaretechnologies.com',
    'Lập trình cảm biến và thiết bị nhúng',
    'C++, MQTT, Linux',
  ],
];

// Each row adapts one public research theme into four distinct classroom exercises.
const projects = [
  {
    ref: 'D1-2021-11',
    field: 'Xử lý ảnh',
    skills: ['Python', 'OpenCV'],
    group: 'Ống kính',
    titles: [
      'Nhận dạng số tiền trên ảnh hóa đơn',
      'Ứng dụng số hóa hóa đơn cho cửa hàng nhỏ',
      'Phát hiện dòng thuế bị thiếu khi đọc hóa đơn',
      'Đối soát hóa đơn điện tử từ ảnh chụp',
    ],
    task: 'Đối chiếu mã hóa đơn, ngày lập và số tiền với dữ liệu nhập tay.',
    metric: 'Tỉ lệ trường đọc đúng trên 100 ảnh thử nghiệm',
  },
  {
    ref: 'D1-2023-33',
    field: 'Internet vạn vật',
    skills: ['C++', 'MQTT'],
    group: 'Nhà xanh',
    titles: [
      'Giao tiếp giữa các cảm biến trong căn hộ',
      'Bảng điều khiển điện năng qua MQTT',
      'Mô phỏng đồng bộ thiết bị sau mất mạng',
      'Cổng thu thập dữ liệu cảm biến gia đình',
    ],
    task: 'Tách luồng dữ liệu nhiệt độ, độ ẩm và điện năng theo phòng.',
    metric: 'Độ trễ cập nhật và số bản tin thất lạc',
  },
  {
    ref: 'D1-2023-32',
    field: 'Hệ gợi ý',
    skills: ['Python', 'SQL'],
    group: 'Bếp nhỏ',
    titles: [
      'Lập thực đơn từ nguyên liệu sẵn có',
      'Gợi ý món ăn ưu tiên thực phẩm gần hết hạn',
      'Tối ưu danh sách mua sắm theo thực đơn',
      'Trợ lý quản lý nguyên liệu và bữa ăn',
    ],
    task: 'Xếp hạng công thức theo nguyên liệu sẵn có và khẩu phần.',
    metric: 'Tỉ lệ công thức khả thi trong năm gợi ý đầu',
  },
  {
    ref: 'D1-2023-28',
    field: 'Thị giác máy tính',
    skills: ['Python', 'OpenCV'],
    group: 'Giao lộ',
    titles: [
      'Đếm phương tiện theo làn đường',
      'Thống kê mật độ xe qua video mô phỏng',
      'Phân tích quỹ đạo chuyển làn trong video',
      'Bảng theo dõi lưu lượng tại nút giao',
    ],
    task: 'Dùng video mô phỏng và so sánh kết quả đếm với nhãn thủ công.',
    metric: 'Sai số đếm xe trên từng đoạn video',
  },
  {
    ref: 'D1-2023-47',
    field: 'Tối ưu tổ hợp',
    skills: ['TypeScript', 'SQL'],
    group: 'Lịch học',
    titles: [
      'Xếp lịch phòng thí nghiệm có ràng buộc',
      'Tối ưu lịch học phần tự chọn',
      'Phân bổ phòng theo sĩ số và thiết bị',
      'Hệ thống điều phối lịch bảo vệ đồ án',
    ],
    task: 'Mô hình hóa ca học, sức chứa và khoảng thời gian không khả dụng.',
    metric: 'Số xung đột lịch và hệ số sử dụng phòng',
  },
];

const rubrics = [
  [
    'THESIS_SUPERVISOR',
    'Tiến độ đồ án',
    ['Kế hoạch', 'Phân tích yêu cầu', 'Cài đặt', 'Kiểm thử', 'Chất lượng báo cáo'],
  ],
  [
    'THESIS_REVIEWER',
    'Phản biện',
    ['Mục tiêu', 'Cơ sở lý thuyết', 'Phương pháp', 'Thực nghiệm', 'Hạn chế'],
  ],
  [
    'THESIS_COUNCIL',
    'Hội đồng',
    ['Bố cục', 'Tính mới', 'Sản phẩm', 'Trả lời câu hỏi', 'Khả năng ứng dụng'],
  ],
  [
    'INTERNSHIP_MENTOR',
    'Doanh nghiệp',
    ['Kỷ luật', 'Phối hợp', 'Năng lực chuyên môn', 'Kết quả công việc', 'Chủ động'],
  ],
  [
    'INTERNSHIP_LECTURER',
    'Giảng viên thực tập',
    ['Kế hoạch', 'Nhật ký', 'Sản phẩm', 'Báo cáo', 'Tự đánh giá'],
  ],
];
const forms = [
  [
    'Đề cương đồ án',
    'Vấn đề cần giải quyết',
    'Phạm vi và phương pháp',
    'Kế hoạch theo tuần',
    'Sản phẩm dự kiến',
  ],
  [
    'Biên bản gặp giảng viên',
    'Thời gian và địa điểm',
    'Công việc đã hoàn thành',
    'Khó khăn cần hỗ trợ',
    'Việc cần làm trước buổi sau',
  ],
  ['Báo cáo tiến độ', 'Mốc kiểm tra', 'Kết quả đạt được', 'Minh chứng', 'Điều chỉnh kế hoạch'],
  [
    'Nhật ký thực tập',
    'Tuần và khoảng thời gian',
    'Công việc được giao',
    'Kết quả và khó khăn',
    'Ý kiến người hướng dẫn',
  ],
  [
    'Phiếu nhận xét phản biện',
    'Tên đề tài',
    'Đóng góp nổi bật',
    'Hạn chế và câu hỏi',
    'Kiến nghị của giảng viên',
  ],
];

const milestones = [
  ['CAMPAIGN_ENROLLMENT', 'Đăng ký tham gia'],
  ['DIRECTION_SELECTION', 'Chọn hướng và lập nhóm'],
  ['TOPIC_SUBMISSION', 'Đề xuất đề tài'],
  ['TOPIC_APPROVAL', 'Duyệt đề tài'],
  ['WISH_REGISTRATION', 'Đăng ký nguyện vọng'],
  ['MATCHING', 'Xếp hạng và ghép đề tài'],
  ['OUTLINE_SUBMISSION', 'Nộp đề cương'],
  ['MIDTERM_REPORT_1', 'Báo cáo tiến độ lần 1'],
  ['MIDTERM_REPORT_2', 'Báo cáo tiến độ lần 2'],
  ['FINAL_SUBMISSION', 'Báo cáo cuối kỳ'],
  ['GRADING_REVIEW', 'Đánh giá và phản biện'],
  ['DEFENSE_COUNCIL', 'Bảo vệ đồ án'],
  ['POST_DEFENSE_ARCHIVE', 'Lưu trữ sau bảo vệ'],
  ['CAMPAIGN_CLOSURE', 'Kết thúc đợt'],
];
module.exports = { catalog, companies, projects, rubrics, forms, milestones };

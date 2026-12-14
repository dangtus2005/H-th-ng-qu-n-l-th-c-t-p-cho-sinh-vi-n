# Kịch bản demo đồ án và thực tập

Mở [ứng dụng cục bộ](http://localhost:8000/) và dùng tài khoản **gv01@demo.test**. Danh sách mật khẩu riêng nằm trên máy tại `backend/.env.demo-accounts.md`. Không chiếu tệp này khi chia sẻ màn hình. Có thể dùng cửa sổ riêng tư cho vai trò thứ hai để tránh thay đổi phiên đăng nhập chính.

## Trình diễn với giảng viên

Chọn đúng mã TD trong danh sách đợt trên từng trang. Mỗi đợt minh họa một giai đoạn độc lập. Thao tác ở TD01 không tự chuyển dữ liệu sang TD02.

| Đợt | Màn hình | Việc có thể làm |
| --- | --- | --- |
| TD01 | [Đề tài đồ án](http://localhost:8000/#thesis-topics) | Xem 3 đề xuất của sinh viên cần xác nhận hướng dẫn. Có thể tự nhập đề tài mới. Bộ môn xem các đề tài chờ duyệt bằng tài khoản `bomon@demo.test`. |
| TD02 | [Nguyện vọng đề tài](http://localhost:8000/#wishes) | Đăng nhập `sv01@demo.test`, chọn đề tài cho nhóm Ống kính và gửi nguyện vọng. Có sẵn 5 đề tài đã duyệt. |
| TD03 | [Nguyện vọng đề tài](http://localhost:8000/#wishes) | Đăng nhập lại `gv01@demo.test`. Có 6 nguyện vọng thuộc 3 đề tài. Xếp hạng 1 và 2 riêng cho từng đề tài. Dùng `khoa@demo.test` ở [Điều phối ghép cặp](http://localhost:8000/#matching) để chạy thử. |
| TD04 | [Báo cáo đồ án](http://localhost:8000/#thesis-reports) | Mở nhóm Ống kính để tải báo cáo giữa kỳ, xem lịch gặp, nhận xét và chấm bài chưa có điểm. Nhóm Nhà xanh và Bếp nhỏ có điểm minh họa. |
| TD04 | [Hội đồng bảo vệ](http://localhost:8000/#defense) | Xem lịch và vai trò phản biện. Giảng viên chỉ chấm với tư cách thành viên hội đồng khi đến giờ của phiên bảo vệ. |
| TD04 | [Đơn và thông báo đợt](http://localhost:8000/#exceptions) | Giảng viên có 3 đơn chờ ý kiến. Khoa xử lý tiếp theo quy trình. |
| TD05 | [Thực tập](http://localhost:8000/#internships) | Xem nhật ký, khó khăn, báo cáo và phiếu chấm. Dùng `dn01@demo.test` để minh họa phía doanh nghiệp với hồ sơ sinh viên đầu tiên. |

## Trình diễn ghép nhóm

Vào [Nhóm đồ án](http://localhost:8000/#thesis-groups) và chọn đợt theo bảng. Trong TD01, hãy xem các trạng thái ban đầu trước khi công bố đề xuất mới.

| Email | Đợt | Trạng thái ban đầu |
| --- | --- | --- |
| `sv01@demo.test` | TD01 | Chưa có nhóm. Có thể lập nhóm, đăng ký ghép tự động hoặc xin vào 1 trong 5 nhóm đang tuyển. Chọn một cách khi thao tác. |
| `sv02@demo.test` | TD01 | Đang chờ ghép. Có thể cập nhật tiêu chí hoặc rút đăng ký. |
| `sv03@demo.test` | TD01 | Trưởng nhóm Ống kính, có yêu cầu tham gia của SV09. |
| `sv10@demo.test` | TD01 | Có lời mời thủ công vào nhóm Nhà xanh. |
| `sv04@demo.test` và `sv06@demo.test` | TD02 | Có đề xuất ghép sẵn. Cả hai xác nhận mới tạo nhóm. Nếu một người từ chối, đề xuất kết thúc. |
| `khoa@demo.test` | TD01 | Mở [Ghép nhóm sinh viên](http://localhost:8000/#team-matching) để chạy thử trên 4 sinh viên đã đăng ký. |

Các tài khoản còn lại gồm `admin@demo.test` (quản trị), `daotao@demo.test` (đào tạo), các giảng viên GV02–GV05, doanh nghiệp DN02–DN05 và các sinh viên khác trong dải SV01–SV10. Có 24 tài khoản, mỗi tài khoản có một vai trò và mật khẩu riêng.

## Thời gian và dữ liệu

Trên máy đã nạp ngày 14/12/2026, các mốc chính của TD01–TD05 mở đến **01:30 ngày 13/01/2027** theo giờ Việt Nam. Đề xuất mẫu của SV04 và SV06 ở TD02 hết hạn **01:30 ngày 21/12/2026**. Sau đó có thể chạy lượt ghép mới theo quy tắc của đợt. Các thao tác duyệt, nhận lời mời, xác nhận và chấm sẽ thay đổi dữ liệu cục bộ. Chỉ dùng chạy thử khi muốn giữ nguyên trạng thái thành viên.

Dữ liệu tham khảo công khai gồm tên khoa, ngành, mã ngành, doanh nghiệp và mã nghiên cứu. Khoa được dùng để trình diễn là Khoa Công nghệ phần mềm. Tiền tố `TD_` là mã nội bộ để tránh trùng dữ liệu đang có. Hệ đào tạo, chuyên ngành, liên kết quản lý và bộ môn ghi mô phỏng dùng để minh họa mô hình của ứng dụng. Hệ thống hiện quản lý từ cấp khoa, không có danh mục nhiều trường đại học.

- Xem [giới thiệu các khoa của UIT](https://www.uit.edu.vn/bai-viet/giai-ma-cac-khoa-tai-uit), [tài liệu tuyển sinh](https://tuyensinh.uit.edu.vn/sites/default/files/uploads/files/202603/phuongts2026_dieuching.pdf) và [ngành Kỹ thuật phần mềm](https://tuyensinh.uit.edu.vn/nganh-dao-tao/nganh-ky-thuat-phan-mem).
- Các bộ môn tham khảo từ [Công nghệ phần mềm](https://se.uit.edu.vn/vi/gi%E1%BB%9Bi-thi%E1%BB%87u/b%E1%BB%99-m%C3%B4n-ph%C3%A1t-tri%E1%BB%83n-ph%E1%BA%A7n-m%E1%BB%81m.html), [Hệ thống thông tin](https://httt.uit.edu.vn/gioi-thieu-khoa-httt/co-cau-to-chuc/), [Mạng máy tính](https://nc.uit.edu.vn/bo-mon-mang-may-tinh) và [Kỹ thuật máy tính](https://fce.uit.edu.vn/lecturer-info/doan-duy/).
- Các hướng bài tập được biên soạn từ [danh mục đề tài đã công bố của UIT](https://khcn.uit.edu.vn/cbkhcn/loaibai/detai/62). Tra mã D1-2021-11, D1-2023-33, D1-2023-32, D1-2023-28 và D1-2023-47 trong mô tả 20 đề tài để đối chiếu.
- Tên 5 doanh nghiệp tham khảo từ [khảo sát sinh viên tốt nghiệp của UIT, mục 3.3](https://dbcl.uit.edu.vn/sites/default/files/uploads/files/202401/bc_kqks_sv_tot_nghiep_nam_2023.pdf#page=7).

Tên người, địa chỉ đăng nhập, lịch, vị trí tuyển dụng, trạng thái xác minh, đề bài, báo cáo, biểu mẫu, phân công, điểm và đơn là giả lập. Các bản ghi này không xác nhận quan hệ hợp tác, việc tuyển dụng hay kết quả đào tạo thực tế.

## Nạp vào cơ sở dữ liệu phát triển mới

Chạy `npm run demo:seed` ở thư mục gốc sau khi khởi tạo cơ sở dữ liệu cục bộ và migration đến 015. Script tạo dữ liệu trong một giao dịch và không đặt lại mật khẩu, thay đổi lịch hay xóa tiến độ khi chạy lại. Tệp mật khẩu và biểu mẫu sinh ra được Git bỏ qua. Khi chuyển sang máy khác, cần bộ tệp tương ứng với cơ sở dữ liệu đó. Nếu tạo mới, hãy dùng thư mục dự án riêng chưa có tệp tài khoản cũ.

Khi có `PLAYWRIGHT_MODULE` trỏ tới Playwright và `CHROME_BIN` trỏ tới Chrome, script tạo báo cáo PDF tiếng Việt có nội dung. Nếu chưa cấu hình Playwright, báo cáo là bản PDF minh họa ngắn. Bộ dữ liệu hiện tại dùng bản tiếng Việt.

# ADR: Ưu tiên phân công đội đang về gara

Status: implementation pending Staging and Android field acceptance.

Đội rảnh xuất phát từ tọa độ gara cấu hình trong Rescue Settings. Đội vừa hoàn thành nhiệm vụ chuyển sang `returning`; vị trí GPS mới nhất theo ca được giữ trong `rescue_team_shifts`. Đội `off_duty` và đội có nhiệm vụ `pending`, `accepted` hoặc `active` không xuất hiện trong danh sách gợi ý. Đội đang về chỉ được gợi ý khi GPS mới trong 120 giây và sai số không quá 100 m. Khi thiếu tọa độ gara, tọa độ chờ hiện có của đội là nguồn dự phòng và được ghi rõ trên giao diện.

Danh sách xếp theo khoảng cách đường chim bay từ điểm xuất phát đến khách, vì định tuyến bên ngoài có thể không được cấu hình. Điều phối viên vẫn quyết định phân công; lệnh phân công kiểm tra lại điều kiện của đội trên server. Mỗi ca có một nhân viên gửi GPS được lưu trong bản ghi ca. Bảng chỉ giữ vị trí cuối, không tạo lịch sử hành trình ngoài nhiệm vụ.

Web Mobile có thể gửi GPS khi trang đang hoạt động. Ứng dụng Android độc lập trong `android/rescue-tracker` dùng foreground service để tiếp tục gửi khi khóa màn hình; nhân viên phải bắt đầu ca và chủ động bật dịch vụ. Khi hệ điều hành hoặc người dùng dừng dịch vụ, GPS cũ tự mất điều kiện ưu tiên. Việc phát hành Android cần thử trên thiết bị thật và kiểm tra phiên đăng nhập EmDash trong WebView.

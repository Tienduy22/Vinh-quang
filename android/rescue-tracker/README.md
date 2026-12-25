# Ứng dụng GPS ca cứu hộ Android

Mở thư mục này bằng Android Studio. Ứng dụng hiển thị trang nhân viên tại `BuildConfig.BASE_URL` để đăng nhập EmDash và quản lý ca. Bản mặc định trỏ tới Worker `https://vinhquang-motors.tienduy.workers.dev` theo `wrangler.jsonc`; đổi giá trị trong `app/build.gradle` nếu triển khai trên host khác, rồi build APK nội bộ. Route cứu hộ và migration phải được deploy trên đúng host đó trước khi thử nghiệm.

Quy trình sử dụng:

1. Đăng nhập trên màn hình ứng dụng và chọn **Bắt đầu ca / tại gara**.
2. Cấp quyền vị trí chính xác, bấm **Bật GPS trong ca**. Android hiển thị thông báo liên tục khi dịch vụ đang chạy.
3. Sau khi hoàn thành nhiệm vụ, đội chuyển sang **Đang về gara**. Khi tới gara, chọn **Đã về gara**; hết ca chọn **Kết thúc ca**. Dịch vụ tự dừng khi không còn ca hoạt động.

Dịch vụ gửi vị trí mới nhất mỗi khoảng 15 giây qua phiên đăng nhập của WebView đến `/api/staff/rescue/my-team/location`. Khi có nhiệm vụ đang hoạt động và GPS nhiệm vụ chưa tạm dừng, dịch vụ cũng gửi vị trí tới API nhiệm vụ. Server chỉ nhận vị trí ca của nhân viên phụ trách, có độ chính xác tối đa 100 m và mới trong 2 phút. Bảng `rescue_team_shifts` chỉ giữ vị trí gần nhất, không lưu hành trình ngoài nhiệm vụ.

Ứng dụng cần được mở để bắt đầu dịch vụ. Android có thể dừng dịch vụ nếu người dùng tắt định vị, thu hồi quyền, buộc đóng ứng dụng hoặc thiết bị áp dụng chính sách tiết kiệm pin; điều phối chỉ ưu tiên đội đang về khi GPS còn mới. Cần kiểm tra trên các mẫu điện thoại thực tế trước khi phát cho đội.

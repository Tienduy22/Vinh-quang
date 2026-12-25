# Smart Rescue — dữ liệu DEMO v0.3.1+

Chỉ dùng trên database local hoặc staging cách ly. Không chạy trên production đang nhận cứu hộ: dữ liệu giả ảnh hưởng thống kê, phân công, thông báo và cron.

1. Giải nén vào thư mục dự án.
2. `pnpm migrate:local` (nếu chưa chạy).
3. `pnpm exec wrangler d1 execute vinhquang-motors --local --file=seed-rescue-demo.sql`
4. Để xem dữ liệu local, tạm đổi `remote` của binding `DB` thành `false` trong cấu hình local, cấu hình auth CMS local và `RESCUE_SECRET` local, rồi `pnpm dev`. Không deploy cấu hình local.
5. Xóa demo nếu cần: `pnpm exec wrangler d1 execute vinhquang-motors --local --file=cleanup-rescue-demo.sql` (chỉ database demo chưa gắn dữ liệu thật hoặc ảnh tải lên).

Seed chạy một lần; nếu muốn nạp lại, cleanup trước. ID, điện thoại và biển số đều giả; nhân viên demo không phải tài khoản đăng nhập EmDash. Không tạo token tracking, ảnh R2 hoặc push subscription. GPS là ảnh chụp vị trí mẫu, không mô phỏng xe di chuyển liên tục. Không đổi cấu hình garage hay CMS.

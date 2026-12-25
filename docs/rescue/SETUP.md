# Smart Rescue — cấu hình và nghiệm thu

Bản tích hợp dành cho source Vinh Quang Motors hiện tại (Astro/EmDash/Cloudflare). Không deploy tự động. Smart Rescue mặc định tắt để website tiếp tục sử dụng nút hotline cũ. Smart Rescue dùng chung binding `DB` với CMS, nhưng chỉ đọc/ghi bảng `rescue_*`. `CHATBOT_DB` và `RESCUE_MEDIA` vẫn tách riêng.

## 1. Cài dependency và kiểm tra source

Sử dụng đúng Node/pnpm theo repository. Lockfile giữ nguyên từ bản v0.3.0 Lockfile Fixed. Cài đặt:

```powershell
pnpm install --frozen-lockfile
pnpm rescue:test
pnpm run typecheck
pnpm run build
```

Lockfile đã được đồng bộ với package.json và bao gồm MapLibre GL 5.6.0. Giữ nguyên lockfile khi cài đặt; chỉ cập nhật khi chủ động thay đổi dependency. Các lệnh test riêng dùng Node SQLite; cần Node >=22.13 hỗ trợ `node:sqlite`. Không phải test Cloudflare D1 thực tế.

## 2. Dùng chung D1 của website (Modular Monolith)

Không tạo D1 mới. Giữ nguyên binding `DB`, `CHATBOT_DB`, `MEDIA` hiện có. Chỉ tạo R2 private cho ảnh cứu hộ nếu chưa có. Ví dụ production:

```powershell
pnpm exec wrangler r2 bucket create vinhquang-rescue-media
pnpm rescue:configure --config wrangler.jsonc --bucket vinhquang-rescue-media --bootstrap-admin-id '<ID_USER_EMDASH>' --hotline '<HOTLINE>'
```

Script chỉ sửa config cục bộ, giữ nguyên DB hiện có, thêm `RESCUE_MEDIA` và cron riêng một phút. Không bật public URL/custom domain cho R2 cứu hộ. Không cần truyền database ID/name. Không tự deploy.

Migration 0001–0005 của website giữ nguyên. Bảy migration cứu hộ cũ được chuyển nguyên nội dung vào `migrations/0006-vq-rescue-*` đến `0012-vq-rescue-*`, dùng chung lịch sử migration của `DB`. Không chạy chúng trên `CHATBOT_DB`. Các alias `rescue:migrate:local/remote` nay áp dụng **toàn bộ migration chưa chạy của DB**, giống `migrate:local/production`.

```powershell
pnpm exec wrangler d1 migrations list DB --config wrangler.jsonc --local
pnpm migrate:local
# Chỉ chạy khi muốn thay đổi database production thực tế, sau backup:
pnpm exec wrangler d1 migrations list DB --config wrangler.jsonc --remote
pnpm migrate:production
```

Staging: dùng `wrangler.staging.jsonc` với DB, R2, secret riêng của staging; không dùng tài nguyên production. Tạo bucket private staging nếu chưa có, rồi:

```powershell
pnpm rescue:configure --config wrangler.staging.jsonc --bucket vinhquang-rescue-media-staging --bootstrap-admin-id '<ID_USER_EMDASH>' --hotline '<HOTLINE>'
pnpm exec wrangler d1 migrations apply DB --config wrangler.staging.jsonc --local
# Hoặc pnpm migrate:staging khi chủ động cập nhật D1 staging remote
```

Lưu ý `wrangler.jsonc` gốc có DB remote:true; trước `pnpm dev` nếu cần local hoàn toàn, dùng cấu hình local/staging riêng với remote:false cho DB, chatbot, R2 và các tài nguyên khác. Không chạy dev trực tiếp vào production ngoài ý muốn.

### Nếu đã tạo RESCUE_DB cũ

Để tránh chuyển nhầm dữ liệu, API/cron cứu hộ từ bản vá này sẽ không hoạt động khi config vẫn còn binding `RESCUE_DB` cũ. Cần hoàn tất bước dưới đây trước khi bật.

- Nếu chưa có dữ liệu nghiệp vụ: xác nhận không có yêu cầu, đội, tài khoản cứu hộ hoặc cấu hình cần giữ. Sao lưu DB cũ; áp dụng migration vào DB chính. Sau khi xác nhận có thể bỏ binding cũ, chạy configure với `--legacy-db-migrated` (đây là xác nhận của người vận hành, không tự sao chép dữ liệu).
- Nếu có dữ liệu: không bật bản mới trước khi chuyển dữ liệu. Tạm tắt tiếp nhận và dừng mọi ghi/cron của bản cũ; backup cả hai DB, giữ nguyên R2 private và RESCUE_SECRET. Áp dụng migration mới trên DB đích; dùng quy trình chuyển dữ liệu riêng đã kiểm thử ở staging, chỉ chuyển các bảng rescue_*, giữ nguyên ID/token hash/quan hệ, không nhập đè CMS/chatbot hoặc lịch sử migration. Trigger nghiệp vụ phải được kiểm soát trong quá trình nhập để tránh phát sinh thông báo/audit trùng. Xác minh số dòng, FK, trạng thái, ảnh và link theo dõi trước khi chuyển binding. Bản vá này **không tự động chuyển dữ liệu đang tồn tại**, không xóa DB cũ. Chỉ dùng `--legacy-db-migrated` sau khi xác minh. Nếu bảng rescue_* đã tồn tại trong DB đích, dừng và đối chiếu lịch sử migration trước khi chạy apply; không chạy lại DDL bằng tay.

## 3. Worker secrets và vars

Bắt buộc: `RESCUE_SECRET` là secret ngẫu nhiên mạnh, ít nhất 32 ký tự, được tạo mới; dùng để HMAC token và rate limit. Không sử dụng khóa trong file ví dụ gốc. Đổi khóa này sẽ làm mất khả năng retry bằng idempotency key cũ, nhưng token đã cấp vẫn được xác minh qua hash. Không đưa secret vào mã frontend hoặc commit.

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
pnpm exec wrangler secret put RESCUE_SECRET --config wrangler.staging.jsonc
pnpm exec wrangler secret put RESCUE_GEOAPIFY_KEY --config wrangler.staging.jsonc
```

Cấu hình `RESCUE_GEOAPIFY_KEY` để tìm địa chỉ, reverse geocoding và định tuyến ETA. Khi thiếu key, nhập tọa độ/địa chỉ thủ công và ETA thủ công vẫn hoạt động; bản đồ nền dùng OpenFreeMap. `RESCUE_MAP_DAILY_LIMIT` mặc định 1000 request/ngày (không đồng nghĩa 1000 credits, cần theo dõi quota thực tế).

Turnstile: đặt **cả hai** `RESCUE_TURNSTILE_SITE_KEY` (var công khai) và `RESCUE_TURNSTILE_SECRET` (secret). Nếu cả hai được cấu hình, API yêu cầu challenge khi có từ 3 lượt tạo trong cửa sổ IP 10 phút hoặc số điện thoại đã tạo từ 2 yêu cầu trong 10 phút. Client chỉ tải widget sau khi nhận mã CHALLENGE, xác minh hostname/action rescue_create; rate limit/idempotency vẫn hoạt động khi chưa cấu hình Turnstile. Nếu thiếu một trong hai khóa, API từ chối tạo yêu cầu. Đây là heuristic rủi ro, không phải ML hoặc bảo đảm ngăn mọi spam. Cấu hình đúng hostname của staging trong Turnstile.

Web Push: tạo cặp khóa bằng `pnpm rescue:vapid`, giữ private JWK là bí mật.

- `RESCUE_VAPID_PUBLIC_KEY`: public key base64url, runtime var.
- `RESCUE_VAPID_PRIVATE_JWK`: Worker secret, JWK JSON.
- `RESCUE_VAPID_SUBJECT`: email quản trị dạng `mailto:...` hoặc URL HTTPS thực tế.

Đối với local runtime, đưa secret vào `.dev.vars` riêng đã bị gitignore. Đối với staging, dùng secret của đúng Worker staging. Không chia sẻ output khóa riêng. Safari/iOS cần thêm PWA vào màn hình chính và cấp quyền thông báo từ thao tác người dùng; test cả hai portal và các trình duyệt mục tiêu.

## 4. Bật tính năng, cấu hình nghiệp vụ

Sau khi migration và secrets sẵn sàng, chạy lại lệnh `rescue:configure` với các tham số tương tự và thêm `--enable`. Hoặc đặt `vars.RESCUE_ENABLED` thành string `"true"` trong config staging đã xác minh. Sau đó người vận hành tự thực hiện build/deploy staging theo quy trình hiện tại. Không có lệnh deploy nào được thực hiện lúc bàn giao.

Đăng nhập EmDash bằng tài khoản có ID khớp `RESCUE_BOOTSTRAP_ADMIN_ID`, role >=40 (điều kiện tham chiếu từ module staff hiện có), mở `/staff/rescue`. Tài khoản đầu tiên được tạo role admin nếu chưa có admin cứu hộ. Sau đó:

1. Settings: thiết lập hotline đã xác minh, vị trí gara thực tế, vùng phục vụ (hình chữ nhật tọa độ hoặc đa giác nhập JSON; không tự tải ranh giới hành chính), danh mục và retention.
2. Cấp role dispatcher/staff theo **ID tài khoản EmDash đang tồn tại**. Không tạo tài khoản hoặc đổi quyền CMS tại Smart Rescue.
3. Tạo đội, nhập phương tiện và số điện thoại, thêm thành viên có role staff. Chỉ đội có thành viên staff và trạng thái khả dụng mới được gợi ý/phân công.
4. Nhân viên đăng nhập EmDash và mở `/staff/rescue-mobile/`, bật Web Push và âm thanh trên thiết bị nếu cần.
5. Khi đã bootstrap thành công, có thể bỏ biến `RESCUE_BOOTSTRAP_ADMIN_ID` khỏi config. Không xóa admin cuối cùng bằng thao tác trực tiếp DB.

### Routes

- Khách: nút cứu hộ cũ (đã bật) mở dialog chứa `/rescue/new`; theo dõi `/rescue/<uuid>#<token>`.
- Admin/điều phối: `/staff/rescue/`, `/staff/rescue/requests`, `/staff/rescue/map`, `/staff/rescue/teams`, `/staff/rescue/history`, `/staff/rescue/reports`.
- Admin: `/staff/rescue/settings`, `/staff/rescue/audit`.
- Nhân viên: `/staff/rescue-mobile/`.
- API: `/api/rescue/...` và `/api/staff/rescue/...`. Các route được xử lý bằng catch-all riêng theo namespace; các thao tác đòi hỏi same-origin và header `x-vq-rescue: 1`.

## 5. Kiểm tra thực tế cần thực hiện

- Xác nhận `pnpm install`, typecheck/build, architecture verifier, test chatbot/service hiện có. Không đánh dấu pass chỉ vì Node rescue tests pass.
- Kiểm tra auth EmDash thật: admin, dispatcher, staff, tài khoản chưa được cấp quyền; revoke role khi nhiệm vụ đang hoạt động. Kiểm tra session tracking cookie Secure trên HTTPS và mở link từ thiết bị khác.
- Kiểm tra form Desktop/Mobile, vị trí GPS, từ chối quyền, tìm địa chỉ/ghim thủ công, bản đồ nền, fallback hotline, nén và upload tối đa ba ảnh JPEG vào R2 private.
- Gửi yêu cầu, tiếp nhận, báo giá lần 1/2, từ chối, phân công, nhận/từ chối nhiệm vụ, xuất phát, cập nhật GPS, đổi đội, ghi nhận thanh toán, hoàn thành. Kiểm tra double-submit và concurrent assignment trên D1 thật.
- Kiểm tra ETA thủ công và định tuyến Geoapify, quota, network timeout. GPS chỉ gửi khi trang hoạt động, không hứa cập nhật khi khóa máy/chạy nền; UI phải báo vị trí cũ.
- Kiểm tra Web Push tới thiết bị thật, cron 3 phút/5 phút, không phát trùng thông báo, Service Worker chỉ kiểm soát scope cứu hộ, không intercept fetch của website.
- Kiểm tra retention trên dữ liệu test; đặc biệt legal hold, xóa ảnh private và GPS, số liệu báo cáo sau ẩn danh.
- Visual regression 1440/1024/768/390 tại trang chủ, bài viết, sản phẩm, dịch vụ, chatbot, liên hệ và dashboard cũ. So sánh tất cả trừ chính nút cứu hộ đã được phép nâng cấp.
- Kiểm tra log, giới hạn requests, latency, dung lượng ảnh và D1 rows read/write trước khi quyết định mở production.

## 6. Tạm tắt hoặc rollback

`pnpm rescue:configure --config wrangler.staging.jsonc --disable` chỉ đặt flag false, không xóa dữ liệu. Người vận hành tự redeploy nếu muốn áp dụng. Nút cứu hộ quay về `tel:` mặc định, API rescue trả 503. Không rollback bằng cách xóa DB/R2 khi chưa xác định chính sách lưu dữ liệu.

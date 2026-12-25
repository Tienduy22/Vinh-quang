# Chatbot Vinh Quang — cài đặt và vận hành

Bộ source triển khai theo `architecture-plan.md`. Đã có widget, API, D1/FTS5, MCP sync, Vectorize/BGE-M3, adapter Gemini qua Service Binding, classifier, cache exact/semantic, quản lý hội thoại, staff UI và kiểm thử. Chưa tạo tài nguyên Cloudflare, chưa nạp corpus thật vào D1 và chưa deploy trong lần bàn giao này.

## 1. Cài dependency

Dùng Node.js 24 LTS và pnpm 11. `pnpm-lock.yaml` đã đồng bộ với EmDash **1.6.0**. Không nâng phiên bản EmDash trong bước này.

```sh
pnpm install --frozen-lockfile
pnpm chatbot:test
pnpm typecheck
```

## 2. Tạo tài nguyên riêng cho chatbot

Đăng nhập Cloudflare của bạn; dùng tài nguyên staging riêng trước khi production.

```sh
pnpm exec wrangler login
pnpm exec wrangler d1 create vinhquang-chatbot-db
pnpm exec wrangler vectorize create vinhquang-chatbot-kb --dimensions=1024 --metric=cosine
pnpm chatbot:setup --db-id UUID_D1_VUA_TAO --index vinhquang-chatbot-kb
pnpm chatbot:config
pnpm chatbot:migrate:local
pnpm chatbot:migrate:remote
```

`chatbot:setup` sửa `wrangler.jsonc`, bổ sung `CHATBOT_DB`, `CHATBOT_VECTOR`, `AI`, không thay `DB` và `MEDIA` của CMS. Nếu bindings đã có, script dừng để tránh ghi đè. Không dùng ID database CMS cho CHATBOT_DB. Migration chatbot nằm trong `migrations/chatbot/`, độc lập với migration CMS.

Cloudflare Workers AI BGE-M3 trả vector 1024 chiều. Vectorize hiện không có local emulation tương đương production; dùng tài nguyên staging để kiểm thử semantic. Muốn local dev gọi remote binding, cấu hình `remote: true` theo Wrangler cho AI/Vectorize và hiểu rằng có thể phát sinh chi phí. D1 chatbot local vẫn tách biệt.

## 3. Gemini Service Binding

The website sends `POST /generate` with `{system, user}` through `GEMINI_GATEWAY` to `drbulja-gemini-gateway-staging` in the same Cloudflare account. The Gemini secret stays only in the gateway Worker. Copy the service binding in `wrangler.staging.example.jsonc` into the real `wrangler.staging.jsonc`. `scripts/check-staging-config.mjs --prepare-deploy` carries it into the built config.

Production is intentionally not connected: `wrangler.jsonc` has no Gemini binding, so Gemini requests return 503. Before enabling production, create a separate private gateway Worker without public routes, configure its own secret, and add `GEMINI_GATEWAY` in production Wrangler pointing to that production Worker. Never point production at the staging gateway.

The gateway limits system to 6,000 characters, user to 30,000, and total JSON to 36,000. The website bounds history and source text, then rejects oversized prompts without silently truncating the question or source IDs. Website timeout is 45 seconds; the gateway allows up to 40 seconds. Missing binding, gateway errors, region `FAILED_PRECONDITION`, and timeout return 503 with code-only diagnostics. There is no provider fallback or configuration error retry.

On a configured staging Worker, invoke `POST https://gemini-gateway.internal/probe` through an internal Service Binding test Worker or Wrangler invocation with that binding. This is not a public URL. `/probe` sends a fixed harmless prompt and reports `ok`, `model`, `placement`, or `error`; `/health` does not exercise Google. Then test actual chat on staging. This source handoff has no staging runtime evidence.

## 4. Secrets

Tạo **hai secret khác nhau** bằng `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Nhập từng giá trị qua Wrangler, không ghi vào source:

```sh
pnpm exec wrangler secret put CHATBOT_COOKIE_SECRET
pnpm exec wrangler secret put CHATBOT_ADMIN_TOKEN
pnpm exec wrangler secret put CHATBOT_MCP_URL
pnpm exec wrangler secret put CHATBOT_MCP_TOKEN
```

- `CHATBOT_COOKIE_SECRET`: ít nhất 32 ký tự; đổi secret sẽ làm cookie cũ mất hiệu lực.
- `CHATBOT_ADMIN_TOKEN`: token automation riêng, không đặt trong frontend/localStorage.
- `CHATBOT_MCP_URL`: endpoint HTTPS của EmDash, ví dụ `https://vinhquang-motors.tienduy.workers.dev/_emdash/api/mcp`.
- `CHATBOT_MCP_TOKEN`: token EmDash read-only, có `content:read`, `schema:read`, `settings:read`; tài khoản phải đủ role đọc schema/settings (Editor theo EmDash 1.6). Không cấp scope viết. Worker tự handshake JSON-RPC/SSE, không gọi plugin ChatGPT.

Mẫu local: `.dev.vars.chatbot.example`; **gộp** vào `.dev.vars`, giữ secrets EmDash đang có. `CHATBOT_ALLOW_LOCAL_HTTP=true` chỉ dành cho localhost để dùng cookie local; production dùng HTTPS `__Host-`, Secure, HttpOnly. Không đưa `.dev.vars` vào Git/ZIP.

## 5. Bật và build/deploy

Sau khi hoàn tất cấu hình, đổi `CHATBOT_ENABLED` thành `"true"` trong vars. Các flag khác ban đầu:

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| GEMINI_GATEWAY | Service Binding | Private Gemini Worker, staging first |
| CHAT_EMBEDDING_MODEL | @cf/baai/bge-m3 | Embedding 1024 chiều |
| CHAT_SEMANTIC_CACHE | false | Bật sau kiểm thử hard negatives và chi phí |
| CHAT_CLASSIFIER_EMBEDDING | false | Tầng classifier embedding tùy chọn |

Hybrid retrieval tự dùng FTS + Vectorize khi query cần ngữ nghĩa. Không phụ thuộc flag semantic cache.

```sh
pnpm exec wrangler types
pnpm typecheck
pnpm build
# Chạy khi bạn đã sẵn sàng deploy:
pnpm deploy:production
```

Với staging, giữ tên Worker, D1, Vectorize, KV/R2 và secrets staging riêng; bổ sung bindings chatbot tương tự trong cấu hình staging trước deploy. Script setup mặc định chỉ sửa `wrangler.jsonc`. Không trỏ staging vào D1 chatbot production.

## 6. Nạp toàn bộ kiến thức

Chạy từ terminal với biến môi trường (PowerShell):

```powershell
$env:CHATBOT_BASE_URL="https://TEN-WORKER.workers.dev"
$env:CHATBOT_ADMIN_TOKEN="TOKEN_ADMIN_RIENG"
pnpm chatbot:sync
```

Script start/step đến khi snapshot hoàn tất; có thể chạy lại để tiếp tục job. Khi có lỗi dữ liệu, xem trang staff và sửa nguyên nhân, rồi chạy `pnpm chatbot:sync --restart`. Không đưa token vào câu lệnh gửi cho khách hoặc commit vào Git.

Pipeline: metadata → scan theo cursor → index từng cụm tối đa 4 chunks → chờ Vectorize đọc thấy đủ IDs → đối soát lại corpus → chuyển active snapshot trong D1 batch. Snapshot cũ tiếp tục phục vụ khi job mới lỗi. Cron hiện có mỗi 5 phút chạy tiếp tối đa 20 bước; chỉ khởi tạo lượt mới khi lượt trước hoàn tất và đã qua 1 giờ. Với corpus lớn, dùng CLI cho full sync đầu tiên. Chu kỳ thực tế phụ thuộc thời gian hoàn thành, không cam kết hoàn thành 2.859 bài mỗi giờ.

Mỗi lượt liệt kê đầy đủ published content để phát hiện unpublish/xóa; embeddings không đổi được tái sử dụng theo hash/model. Snapshot dùng namespace riêng nên vẫn upsert vector sang namespace mới. Những trường hợp làm dừng activation: thiếu trang, tổng số thay đổi, revision cập nhật trong lúc index, vector chưa khả dụng, hoặc entry có draft đang chờ. Với draft chờ, publish/discard draft hợp lệ rồi restart; không đọc nhầm nội dung chưa public.

MCP đã khảo sát không có tool đọc assignment taxonomy theo từng entry. Code giữ assignments nếu response có `taxonomies`, thu đầy đủ term definitions riêng, không đoán/gắn tag theo từ khóa. URL nguồn dùng policy legacy của source hiện tại. Thông số sản phẩm dạng repeater và custom blocks được trích text; danh sách xe tương thích không được ingest khi `compatibility_verified` chưa bật. Metadata ảnh chỉ lấy alt, không binary.

## 7. Sử dụng và quản lý

- Widget nằm ở góc phải, phía trên nút liên hệ; mở lần đầu mới tạo session.
- API public: POST session/message/new, GET/DELETE history tại `/api/chat/`.
- Staff UI: `/staff/chatbot`; đăng nhập EmDash nhân viên role >= 40.
- Admin APIs: `/api/admin/chat/conversations`, `/metrics`, `/sync`.
- Staff dùng cookie EmDash có kiểm tra Origin khi sửa; CLI dùng Bearer riêng.
- Lịch sử chỉ thuộc signed cookie; request không được gửi `userId` tùy ý.
- Mỗi conversation có lease chống gửi đồng thời; requestId retry trả lại kết quả cũ.
- Form đặt lịch hiện có vẫn là nơi nhập tên/số điện thoại và xác nhận gửi; chatbot không tự tạo giao dịch.
- Lịch sử và thống kê giữ 90 ngày; có nút xóa lịch sử. Không dùng log chat để training/cache chung.
- Metrics ghi intent, cache/status, độ trễ trung bình, model/embedding calls và tokens nếu provider trả usage. Không phải báo cáo hóa đơn chính xác; xem dashboard provider để đối soát.

Cache exact chỉ nhận câu độc lập trong allowlist, không PII/chẩn đoán/tương thích/giá/đặt lịch, có nguồn hợp lệ, lặp ít nhất 2 lần trong 7 ngày. Semantic cache có cap 500 entries, 10 candidates, cosine >= .95 và guard entity/mã/số/phủ định/chủ đề. Các threshold chưa hiệu chuẩn production. Global knowledge version vô hiệu cache khi đổi snapshot. Cap toàn bộ cache 2.000 entries.

## 8. Kiểm thử trước production

Xem báo cáo QA riêng để phân biệt kiểm thử đã chạy và chưa chạy. Bắt buộc thử staging với hai trình duyệt, cookie giả, idempotency, xóa history, actual MCP pagination, propagation Vectorize, model output và source citations. Kiểm tra chuyên môn các câu về ô tô; tiêu chí accuracy/Recall/cache precision/p95 trong plan là mục tiêu chưa được đo.

Rollback: đặt `CHATBOT_ENABLED=false` và deploy; các trang web vẫn hoạt động, API chat trả thông báo liên hệ. Không xóa database CMS hoặc tài nguyên chatbot để rollback code.

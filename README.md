# ClearDesk FinQL

Trợ lý AI đa tác nhân cho đội vận hành Fintech: tra cứu chỉ-đọc bằng ngôn ngữ **FinQL**, đề xuất bằng AI,
và thực thi bằng **Saga có người duyệt** (Human-in-the-Loop). Sản phẩm dự thi **MoMo Tech Contest 2026**
(_Imagine the Future Workspace — Human Centered. AI Powered_).

- Bản chạy thật: <https://cleardesk-finql.duckdns.org>
- Toàn bộ dữ liệu trong ứng dụng, ảnh mẫu và kịch bản là **dữ liệu giả lập 100%** (sandbox). Không có dữ liệu thật của MoMo hay của khách hàng.

## Bốn Playbook

| Playbook | Tình huống | Điểm chính |
| :--- | :--- | :--- |
| **PB1** Gộp ví trùng | CMND/CCCD, SIM thu hồi, ví trả sau | Soft-Consolidation 2 pha, Customer Handoff bằng link, Rollback khi lỗi, leo thang sang PB3 khi nghi ATO (> 80) |
| **PB2** Đối soát 3 bên | Giao dịch kẹt `TIMEOUT_68`, bill giả | OCR ảnh bill, đối chiếu Sổ cái; bill không có trong Sổ cái (`NOT_FOUND_IN_LEDGER`) không ghi Core |
| **PB3** Lừa đảo | Tẩu tán qua nhiều ví | Money-Trail Graph, `EMERGENCY_FREEZE` do Tier 2 duyệt (không bao giờ khóa ví nạn nhân hay ví VIP) |
| **PB4** Thừa kế ví | Giấy chứng tử, rút tiền sau ngày mất | Pha 1 phong tỏa đảo ngược được + Transactional Outbox; Pha 2 tất toán theo BLDS 2015 và Luật Công chứng 2024 (niêm yết ≥ 15 ngày), Tier 1 trình rồi Tier 2 ký |

## Bảo mật theo thiết kế

- **Tiền kiểm Nghị định 13/2023/NĐ-CP:** truy vấn ngoài phạm vi ticket (ví dụ `ACC-VIP-999`) bị chặn trước khi đọc DB và ghi `SOC_INSIDER_THREAT_ALERT`.
- **FinQL chỉ đọc:** mọi câu lệnh ghi hoặc xóa bị từ chối (`ERR_FINQL_MUTATION_FORBIDDEN`).
- **Zero-PII-to-LLM:** CCCD, CMND và số điện thoại được che hoặc thay bằng ký hiệu trước khi gửi tới mô hình.
- **Mask-on-Read** theo vai trò; mỗi lần Tier 2 xem dữ liệu gốc được ghi `PII_UNMASKED_VIEW` (tối đa 1 dòng mỗi 5 phút cho mỗi đối tượng).
- **Audit hash-chain** (`audit_logs`), **idempotency key** cho mọi quyết định, **maker-checker** cho giải ngân Pha 2.
- **Không có khóa AWS tĩnh:** ứng dụng gọi Bedrock qua Lambda proxy bằng secret dùng chung (`deploy/lambda-bedrock-proxy`).

## Chạy trên máy

Yêu cầu Node.js `>= 22`.

```bash
npm install
cp .env.example .env     # tùy chọn; không có AI key thì ứng dụng dùng bộ trả lời xác định (fallback)
npm run dev              # API :3000 + giao diện Vite :5173
```

`npm run dev` không tự nạp `.env`; xem `LOCAL_DEV.md` để nạp khóa AI. Mở <http://localhost:5173>, bấm một kịch bản
trong "1-Click Scenario Simulator", rồi đổi persona (Tier 1 ↔ Tier 2) để xem Mask-on-Read và ma trận quyền.

| Lệnh | Việc |
| :--- | :--- |
| `npm run typecheck` | kiểm kiểu client và server |
| `npm run lint` | ESLint |
| `npm test` | Vitest (đơn vị + HTTP với supertest; luôn chạy ở chế độ `AI_PROVIDER=fallback`, không gọi mô hình thật) |
| `npm run build` | build giao diện vào `dist/client` |
| `npm start` | chạy server ở `NODE_ENV=production` (phục vụ cả `dist/client`) |

Kiểm tra bản sạch: giải nén `ClearDesk-FinQL-Source.zip` vào thư mục trống rồi chạy `npm install && npm run build && npm start`.

## Biến môi trường

Danh sách đầy đủ và chú thích nằm trong `.env.example`. Trên máy chủ Lightsail có **hai file** trong `/opt/cleardesk`:
`.env.prod` (container app đọc qua `env_file`: mọi biến của server và chuỗi AI) và `.env` (chính `docker compose` đọc để điền
`${...}` trong `docker-compose.yml`: `GITHUB_REPO_LOWER`, `APP_DOMAIN`). Biến chỉ đặt trong `.env.prod` thì compose không thấy.

| Biến | Mặc định | Ý nghĩa |
| :--- | :--- | :--- |
| `PORT` | `3000` | cổng API |
| `NODE_ENV` | `development` | `production` ẩn chi tiết lỗi 500 |
| `SQLITE_DB_PATH` | `./data/cleardesk.db` | file SQLite (WAL); khác phiên bản schema thì được sao lưu `*.bak-<thời điểm>` rồi tạo lại |
| `SESSION_TTL_HOURS` | `24` | thời gian giữ phiên demo |
| `APP_DOMAIN` | `localhost:3000` | tên miền Caddy phục vụ (máy chủ: đặt trong `/opt/cleardesk/.env`) |
| `AI_PROVIDER` | `bedrock` | `bedrock`, `gemini` hoặc `fallback` |
| `BEDROCK_PROXY_URL`, `BEDROCK_PROXY_SECRET` | trống | Function URL và secret của Lambda proxy |
| `BEDROCK_MODEL_ID` | `apac.amazon.nova-lite-v1:0` | model Nova Lite |
| `GEMINI_API_KEY`, `GEMINI_MODEL_ID` | trống, `gemini-2.5-flash` | provider dự phòng |
| `GITHUB_REPO_LOWER` | trống | tên image GHCR trong `deploy/docker-compose.yml` (máy chủ: đặt trong `/opt/cleardesk/.env`) |

## Chuỗi AI

`Amazon Bedrock Nova Lite` (qua Lambda proxy) → `Gemini` (nếu có khóa) → **bộ trả lời xác định bằng tiếng Việt**.
Mỗi provider có timeout 15 giây; mỗi lần chuyển bậc ghi một dòng log (không kèm prompt hay PII). `/api/health` cho biết
chuỗi đang dùng (`aiProviderChain`, `aiProviderConfigured`, `aiLastAnsweredBy`). Hệ thống vẫn chạy đủ luồng khi mô hình không khả dụng.

**OCR luôn cần người xác nhận:** ảnh mẫu 1-click trả giá trị ground truth khi ở chế độ fallback (`SAMPLE_CANNED`);
ảnh tải lên ở chế độ fallback trả form nhập tay (`MANUAL_ENTRY`). Kết quả OCR chỉ đi vào chính sách sau khi nhân viên xác nhận.

## Kiến trúc

```
React 19 + Tailwind v4 (src/client)  ──REST + SSE──▶  Express (src/server)
                                                      ├─ FinQL: lexer, parser, validator, scope guard, executor
                                                      ├─ Policy-as-Code + Saga Orchestrator + Worker (SQLite WAL)
                                                      ├─ IAiProvider router: Bedrock → Gemini → fallback
                                                      └─ IFintechCoreAdapter ──▶ Fintech Core Sandbox (dữ liệu giả)
```

- `src/shared`: hợp đồng dùng chung (kiểu API, ma trận quyền `permissions.ts`, persona `personas.ts`).
- `src/server/adapter`: `IFintechCoreAdapter` tách Read-Only và Governed Write. Khi tích hợp MoMo thật chỉ thay lớp này.
- Chi tiết: `docs/architecture.md`, `docs/vision-scope.md`, `docs/infrastructure.md`.

## Giới hạn của bản demo

- **Danh tính do client khai báo.** Persona/role gửi qua header `X-Actor-Persona` (SSE: `?persona=`); **không có bảng `users` và không có đăng nhập**.
  Mọi nơi đọc danh tính đi qua một điểm duy nhất `resolveActor` (`src/server/http/middleware/session-context.ts`), nên khi gắn vào MoMo chỉ cần thay hàm này bằng claims SSO/IAM của họ.
- **OTP `123456` và xác thực Face/NFC ở Customer Handoff là giả lập** (giao diện ghi rõ "GIẢ LẬP DEMO"); không tích hợp SDK sinh trắc học.
- Mỗi phiên trình duyệt là một sandbox riêng (header `X-Demo-Session`); giới hạn tốc độ `40` lượt AI mỗi `10` phút cho mỗi phiên và `250` cho mỗi IP,
  `60` truy vấn FinQL Console mỗi phiên, `30` thao tác mỗi link Handoff, `30` phiên mới mỗi IP. Khi đủ `500` phiên, phiên nghỉ lâu nhất (≥ 30 phút) nhường chỗ.

## Triển khai

GitHub Actions (`.github/workflows/ci-cd.yml`): typecheck, lint, test, build, rồi đẩy image lên GHCR và triển khai lên AWS Lightsail
qua SSH (Docker Compose + Caddy tự cấp TLS), kiểm `/api/health` và tự rollback khi lỗi. Job deploy **thất bại** nếu thiếu secret
`LIGHTSAIL_HOST` hoặc biến `LIVE_URL`. Biến `FREEZE_DEPLOY=true` chặn mọi lần deploy (đóng băng thi).
Container chạy `node --import tsx` trực tiếp với `init: true` để `SIGTERM` tới được Node và SQLite WAL được chốt sạch.
CI còn chạy `npm audit --omit=dev` (chặn mức critical, cảnh báo mức high), sao lưu SQLite trước khi kéo image mới, và sau deploy
chạy `scripts/smoke-live.mjs` trên `LIVE_URL`.

Vận hành:

| Lệnh | Việc |
| :--- | :--- |
| `node scripts/smoke-live.mjs <url> [--rate-limit]` | kiểm tra chức năng qua API công khai (FinQL chặn `DELETE` và `ACC-VIP-999`, Mask-on-Read, cô lập phiên, duyệt trùng khóa, rollback có lượt chạy lại, Handoff, OCR + maker-checker, SSE, hash-chain); in bảng PASS/FAIL, exit 1 khi có ca lỗi |
| `node scripts/backup-db.mjs` | sao lưu trực tuyến vào `data/backups/` (giữ 5 bản mới nhất); trong container: `docker compose exec -T app node scripts/backup-db.mjs` |
| `node scripts/backup-db.mjs --restore <file>` | khôi phục một bản sao lưu (**dừng app trước**); file cũ được giữ là `*.pre-restore-<thời điểm>` |

Khi khởi động, server xử lý các Saga bị ngắt giữa chừng trước khi nhận request (`SAGA_RECOVERED` trong audit), và Session Janitor
chốt WAL (`wal_checkpoint(TRUNCATE)`) mỗi 5 phút.
Lambda proxy: `deploy/lambda-bedrock-proxy/README.md`. Bằng chứng OCR thật: `docs/ocr-verification.md` (tạo bằng `scripts/verify-bedrock.mjs`).

## Công nghệ và ghi nhận

- **Công cụ phát triển:** Kiro IDE (AWS).
- **Hạ tầng và AI:** AWS Lightsail, AWS Lambda, Amazon Bedrock (Nova Lite), tài trợ bởi AWS và G-AsiaPacific Vietnam; Google Gemini (dự phòng); Caddy; Docker; GitHub Actions và GHCR; DuckDNS.
- **Thư viện mã nguồn mở:** React, Vite, Tailwind CSS, lucide-react, Express, better-sqlite3, Zod, tsx, `@google/genai`, `@fontsource/be-vietnam-pro` và `@fontsource/jetbrains-mono` (giấy phép OFL), Vitest, supertest, fast-check, ESLint, TypeScript.

Giấy phép: MIT (`LICENSE`).

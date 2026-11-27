# INFRASTRUCTURE & DEPLOYMENT ARCHITECTURE DOCUMENT
**Dự án:** ClearDesk FinQL — Nền tảng Trợ lý AI Đa tác nhân, `FinQL` Engine & Saga Orchestrator  
**Tham chiếu:** `vision-scope.md` (`BA-VS-2026-001`) · `architecture.md` (`ARCH-CLEARDESK-2026-001`)  
**Bối cảnh:** MoMo Tech Contest 2026 (Triển khai trực tuyến ổn định từ `03/12/2026` đến hết Chung kết `11/12/2026`)

---

## Thông tin Kiểm soát Tài liệu (Document Control)

| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã tài liệu** | `INFRA-CLEARDESK-2026-001` |
| **Phiên bản** | `1.2 (AWS Lightsail + Caddy + GHCR CI/CD, $20 Budget Guard & Bedrock/Gemini Hybrid)` |
| **Ngày lập** | `26/11/2026` *(Cập nhật: `27/11/2026`)* |
| **Mô hình Triển khai (Release 1.0)** | **Monorepo + Modular Monolith trên AWS Lightsail Ubuntu 24.04 (`ap-southeast-1`)** (Docker Compose: `app` Port `3000` + `caddy:2-alpine` Auto TLS 1.3 + `SQLite WAL` trên Persistent SSD) |
| **Định hướng Mở rộng (MoMo Prod)** | **Event-Driven Microservices trên Kubernetes (EKS/GKE)** + Kafka/Temporal + Internal gRPC Gateway |

---

## 1. Quyết định Kiến trúc Triển khai (ADR-001: Monorepo + Modular Monolith)

### 1.1. Bối cảnh & Ràng buộc Vận hành
* **Ràng buộc thời gian & nhân sự:** 2–3 thành viên phát triển trong 7 ngày (`26/11` → `03/12/2026`).
* **Ràng buộc đóng băng pháp lý (Điều 10.4, 10.5 & 31.4 Thể lệ):** Sau `23:59:59, 03/12/2026`, đội thi **tuyệt đối không được chỉnh sửa code hoặc deploy đè bản mới** lên đường link đã nộp, đồng thời phải đảm bảo sản phẩm vận hành ổn định 24/7 cho 7 Giám khảo tự dùng thử đến hết `11/12/2026`.
* **Ràng buộc đóng gói:** Nộp toàn bộ mã nguồn trong 01 tệp `.zip` kèm `README.md` hướng dẫn khởi chạy dễ dàng.

### 1.2. Quyết định & Đánh đổi (Trade-off Analysis)
* **Chọn Monorepo (Tổ chức mã nguồn):** Toàn bộ Frontend (`src/client`), Backend (`src/server`) và Hợp đồng kiểu dữ liệu (`src/shared`) nằm chung 1 repository, đảm bảo **0% sai lệch kiểu dữ liệu (Zero Type Drift)** và đóng gói `.zip` chỉ bằng 1 lệnh.
* **Chọn Modular Monolith (Kiến trúc Runtime Release 1.0):** Triển khai dưới dạng **01 tiến trình/container duy nhất** phục vụ cả Static SPA, REST/SSE API, `FinQL` Engine, In-Process Background Worker và Sandbox Adapter.
  * *Lợi ích tức thời:* Loại bỏ 100% lỗi mạng nội bộ giữa các container, lỗi CORS, lỗi đồng bộ phiên bản và rủi ro chết lẻ dịch vụ trong giai đoạn đóng băng 8 ngày (`04/12 – 11/12`).
  * *Khả năng mở rộng tương lai:* Vì mọi biên mô-đun bên trong đã tách cứng qua giao diện bất đồng bộ (bảng `tasks`) và `IFintechCoreAdapter`, việc tách thành Microservices khi đưa vào MoMo Production không cần viết lại logic nghiệp vụ.

---

## 2. Sơ đồ Hạ tầng Bản Thi (Release 1.0 Deployment Topology)

```text
                 [7 Ban Giám khảo / Trình duyệt Web Độc lập]
                 (Mỗi trình duyệt tự cấp `session_id` qua `X-Demo-Session`)
                                        │
                                 HTTPS (TLS 1.3 — Free `.id.vn` / DuckDNS)
                                        ▼
+------------------------------------------------------------------------------+
|        CADDY REVERSE PROXY (`caddy:2-alpine` trên AWS Lightsail)             |
|  • Auto Let's Encrypt TLS 1.3 • Security Headers • `flush_interval -1` (SSE) |
+---------------------------------------+--------------------------------------+
                                        │ HTTP (Port 3000)
                                        ▼
+==============================================================================+
|  AWS LIGHTSAIL CONTAINER: CLEARDESK FINQL (`ghcr.io` + `SIGTERM` WAL Flush)  |
|                                                                              |
|  [Express Server :3000]                                                      |
|   ├── Static Assets (/dist)         -> React 19 SPA + `/samples` + `/robots.txt`
|   ├── REST API (/api/*)             -> Session Isolation + 2-Tier Rate Limit |
|   │                                    (40/10m/session_id & 250/10m/IP NAT)  |
|   ├── Mask-on-Read Serializer       -> Che PII theo `req.actor.role` + Audit |
|   ├── SSE Stream (/api/runs/:id/stream?session=...&role=...) -> Heartbeat 20s|
|   ├── Health Endpoint (/api/health) -> Check DB, Worker Heartbeat (<5s), AI  |
|   └── Server-Side `IAiProvider`     -> Zero-PII-to-LLM + Bedrock/Gemini+Fall |
|                                                                              |
|  [In-Process Background Worker Loop (Always-On CPU, Try/Catch + Heartbeat)]  |
|   ├── Task Poll (300ms): Claim Lease -> AST Validator -> Federated Query(Raw)|
|   ├── Sequential Saga Chainer: Step k SUCCEEDED -> Enqueue Step k+1 / Rollback|
|   ├── TTL Reaper (5–10s): Quét `customer_handoffs` hết hạn -> Auto Rollback  |
|   └── Session Janitor (5m): Dọn `session_id` không hoạt động > 24 giờ        |
+====================+====================================+====================+
                     │                                    │
                     ▼ (Transactional SQL — < 1ms)        ▼ (Outbound HTTPS, 15s timeout)
      +------------------------------+       +------------------------------+
      | LIGHTSAIL PERSISTENT SSD     |       | AI INFERENCE (`IAiProvider`) |
      | (`./data:/app/data`)         |       | • Primary: Amazon Bedrock    |
      | • SQLite WAL (`better-sqlite3`)|     |   (`ConverseCommand` Nova/   |
      |   `journal_mode=WAL`         |       |    Haiku — $20 AWS Credit)   |
      |   `busy_timeout=5000`        |       | • Alt: Google Gemini API     |
      | • Khóa ngoại phức hợp        |       | • Universal Rule-Based       |
      |   `(session_id, id)`         |       |   Fallback (`aiMode:fallback`)|
      +------------------------------+       +------------------------------+

    [GitHub Actions CI/CD] ---> Build GHCR ($0) ---> SSH Pull + Auto-Rollback
    (Có biến `FREEZE_DEPLOY=true` khóa cứng deploy từ 20:00, 03/12 → 11/12/2026)

    [UptimeRobot / Health Monitor] ---> Ping GET /api/health mỗi 5 phút
```

---

## 3. Lựa chọn Thành phần Hạ tầng Chi tiết & Dự toán $20 AWS (Infrastructure Stack)

### 3.1. Chốt Dứt Khoát Hạ tầng Compute & Hosting ngay từ Ngày 1 (ADR-002)

> [!IMPORTANT]
> **Nguyên tắc sống còn:** Tuyệt đối **KHÔNG** thay đổi DB driver (từ `better-sqlite3` đồng bộ sang `pg` bất đồng bộ) vào sát hạn chót Ngày 6, và **KHÔNG** chạy SQLite cục bộ hoặc Background Worker trên Container stateless bị bóp CPU hoặc autoscale nhiều instance.

| Phương án | Hạ tầng đề xuất | Lý do & Dự toán Chi phí (`26/11 – 15/12`) | Cấu hình & Ràng buộc Bắt buộc |
| :--- | :--- | :--- | :--- |
| **Phương án ĐÃ CHỐT *(Số 1 — Tối ưu $20 AWS Credits)*** | **AWS Lightsail Linux Instance (Ubuntu 24.04, Region `ap-southeast-1` Singapore)**<br>• Gói `2GB RAM / 2 vCPU / 60GB SSD` (`$12/tháng` theo giờ) hoặc `1GB RAM` (`$7/tháng`) + Docker Compose (`app` + `caddy:2-alpine`) + `ghcr.io` | • **Always-On CPU (< 40ms về VN):** Không bị CPU throttling làm đứng Worker 300ms hay TTL Reaper.<br>• **Chi phí 20 ngày cực an toàn:** Lightsail `~$4.70–$8.00` + Amazon Bedrock `~$1.00–$3.00` + GHCR/Caddy `$0` = **`~$9–$11 / $20` AWS** (dư `$9–$11` đệm an toàn!).<br>• **0% Split-Brain SSE/DB:** 1 VPS duy nhất, mount `./data:/app/data` cho SQLite WAL. | • **Bắt buộc đặt 2 AWS Billing Budget Alerts ở `$12` và `$16`** ngay Ngày 1.<br>• Mở port `80`/`443` + Static IP + tên miền miễn phí `.id.vn`/DuckDNS.<br>• `Caddyfile` đặt `flush_interval -1` cho SSE; `stop_grace_period: 15s` + `SIGTERM` chốt SQLite WAL.<br>• **CẤM dùng dịch vụ đốt tiền:** Lightsail Container Service (mất SQLite), ALB (`~$18`), NAT Gateway (`~$32`), Amazon RDS (`~$18`), ECR (dùng GHCR `$0`). |
| **Phương án Dự phòng A** | **Railway / Render Persistent Volume** + Deploy Hook | Setup 15 phút không cần SSH/Caddy nếu chưa kịp trỏ DNS. | Mount Persistent Disk `/app/data`; tắt auto-deploy để CI/CD điều khiển qua `FREEZE_DEPLOY`. |
| **Phương án Dự phòng B *(Chỉ nếu bắt buộc dùng Cloud Run)*** | **Google Cloud Run + Managed PostgreSQL (Neon / Supabase)** | Tự động HTTPS nhưng mặc định **bóp CPU ngoài request** và **scale > 1 container**. | • **BẮT BUỘC đủ 4 cờ:** `--min-instances=1 --max-instances=1 --no-cpu-throttling --timeout=3600`.<br>• **BẮT BUỘC dùng Managed Postgres (`pg`/Drizzle) từ Ngày 1** — **CẤM** dùng SQLite cục bộ trên Cloud Run stateless. |

*Lưu ý tránh lỗi:* **Không sử dụng** các gói Free Tier có cơ chế "ngủ đông" (sleep sau 15 phút không truy cập, khởi động lại mất 40–60 giây) hoặc Cloud Run thiếu `--no-cpu-throttling` / `--max-instances=1`.

### 3.2. Chiến lược Lưu trữ, ACID, Khóa ngoại Phức hợp & Cô lập Phiên Giám khảo (`session_id`)
* **Driver, ACID & Khóa ngoại Phức hợp SQLite:** Chốt dùng **`better-sqlite3`** ở chế độ **`WAL`** (`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;`).
  * **Lưu ý kỹ thuật bắt buộc:** Do các bảng Sandbox dùng khóa chính phức hợp `PRIMARY KEY (session_id, id)`, mọi khóa ngoại trong `CREATE TABLE` SQLite **bắt buộc khai báo dạng phức hợp** (VD: `FOREIGN KEY (session_id, cif_id) REFERENCES master_cifs(session_id, cif_id) ON DELETE CASCADE`) để tránh lỗi runtime `foreign key mismatch`.
  * Mọi hàm ghi `appendAuditLog()` (Hash-chain) và Claim Lease Worker bọc trong `db.transaction()` (`BEGIN IMMEDIATE`) để triệt tiêu race condition rẽ nhánh `prev_hash`.
  * **Graceful Shutdown (`SIGTERM`/`SIGINT`):** Khi CI/CD restart container, `server.ts` dừng Background Worker intervals, đóng HTTP server, chạy `db.pragma('wal_checkpoint(TRUNCATE)')` và `db.close()` trong `stop_grace_period: 15s` để bảo toàn tuyệt đối file SQLite WAL.
* **Multi-Judge Session Isolation (`session_id`):**
  * Client tự sinh `session_id = crypto.randomUUID()` lưu `localStorage` và gửi kèm qua `X-Demo-Session` (hoặc `?session=` cho SSE). Riêng nhóm route `/api/handoff/:token/*` tự phân giải `session_id` từ bảng `customer_handoffs` theo `token_hash` để hỗ trợ mở link Handoff trên tab mới hoặc điện thoại mà không cần header `X-Demo-Session`.
  * Nếu `session_id` mới chưa có dữ liệu, Backend tự động auto-seed 7 kịch bản sạch; `POST /api/sandbox/reset` chỉ reset đúng `session_id` của người bấm; **Session Janitor** (chu kỳ 5 phút) tự xóa phiên không hoạt động `> 24 giờ`.

### 3.3. Cấu hình Mạng, SSE, Rate Limit 2 Tầng & AI Provider (`Bedrock` / `Gemini` + Fallback)
* **Server-Sent Events (SSE):**
  * Caddy đặt `flush_interval -1`, backend dùng `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`, `X-Accel-Buffering: no`.
  * Endpoint `GET /api/runs/:runId/stream?session=<sessionId>&role=<actorRole>` áp dụng **Mask-on-Read** trên từng sự kiện trước khi đẩy xuống trình duyệt, gửi `: ping\n\n` mỗi **20 giây**, và Frontend tự fallback sang polling `1.5s` nếu mạng chặn SSE.
* **Rate Limiting 2 Tầng (Tránh bóp nhầm Corporate NAT Wi-Fi khi 7 Giám khảo chấm cùng chỗ):**
  * **Tầng 1 (Theo `session_id` — Chống spam từng phiên):** Tối đa **`40 requests AI / 10 phút / session_id`**.
  * **Tầng 2 (Theo IP — Chống bot nhưng an toàn cho Wi-Fi chung tại văn phòng MoMo & The Adora):** Nới trần IP lên **`250 requests AI / 10 phút / IP`**, kết hợp `/robots.txt` (`User-agent: *\nDisallow: /`) chặn crawler.
* **Chiến lược `IAiProvider` (Amazon Bedrock Primary + Gemini Alt + Universal Fallback):**
  * **Primary (`AI_PROVIDER=bedrock`):** Dùng `@aws-sdk/client-bedrock-runtime` (`ConverseCommand` với `Amazon Nova Lite/Pro` hoặc `Claude 3.5 Haiku`) hưởng trọn quỹ **$20 AWS** và cam kết **không dùng prompt để train mô hình**. Kiểm tra gọi thử 1 lệnh `ConverseCommand` trong 10 phút đầu Ngày 1 (`us-east-1` hoặc `ap-southeast-1`); nếu tài khoản bị giới hạn Bedrock thì chuyển ngay sang `AI_PROVIDER=gemini` (dùng key Gemini Tier 1 có budget cap).
  * **Zero-PII-to-LLM:** Bắt buộc chạy `applyRbacPiiMask(raw, 'CSKH_TIER1')` trước khi gửi dữ liệu lên `IAiProvider` để AI không bao giờ đưa CCCD/SĐT thật vào đoạn văn `Decision Brief` hay `Copilot Chat`.
  * **Universal Graceful AI Fallback:** Bất kể dùng Bedrock hay Gemini, nếu timeout `> 15s`, lỗi `429` hoặc `500` trên BẤT KỲ route AI nào (kể cả Copilot Chat tự do & Vision mẫu), hệ thống tự động chuyển sang **Rule-Based Spec Generator + Grounded Template / Pre-computed Sample Vision** kèm cờ `aiMode: "fallback"` — **100% không bao giờ crash**.

---

## 4. Quản lý Bí mật, CI/CD Freeze Kill-Switch & Quy chế Nộp bài

| Hạng mục | Quy chuẩn Bắt buộc |
| :--- | :--- |
| **Biến môi trường & Secret** | `.env.example` chỉ khai báo khung mẫu (để giá trị rỗng cho các secret: `AI_PROVIDER=bedrock\|gemini`, `AWS_REGION`, `BEDROCK_REGION`, `BEDROCK_MODEL_ID`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `GEMINI_API_KEY`, `APP_DOMAIN`, `PORT=3000`, `SQLITE_DB_PATH=/app/data/cleardesk.db`, `SESSION_TTL_HOURS=24`). **Lưu ý Lightsail IAM:** Vì Lightsail không tự gắn IAM Instance Profile như EC2 và có thể gọi Bedrock chéo region (`us-east-1` hoặc inference profile `apac.amazon.nova-lite-v1:0`), cần tạo **1 IAM User riêng chỉ cấp đúng quyền tối thiểu `bedrock:InvokeModel` (Least Privilege)** đặt vào `.env.prod` trên Lightsail — **tuyệt đối không dùng AWS Root Key hoặc Administrator Key**. CI GitHub Actions chặn mọi commit chứa `.env`, `.env.prod`, key `AIza...` hoặc `AKIA...`. |
| **CI/CD & Freeze Kill-Switch** | Workflow `.github/workflows/ci-cd.yml` kiểm tra biến **`vars.FREEZE_DEPLOY == 'true'`**: kể từ **20:00 ngày 03/12/2026** bật `FREEZE_DEPLOY=true` để tự động **chặn tuyệt đối mọi lượt deploy mới** đến hết `11/12/2026` (tuân thủ Điều 31.4 Thể lệ). Trước khi đóng băng, mỗi lần deploy đều tự chạy Smoke Test `/api/health` và **Auto-Rollback** về tag `:rollback` nếu lỗi. |
| **Đóng gói `.zip` sạch (`T7.4`)** | Đóng gói bằng `git archive --format=zip HEAD` (hoặc workflow `build-submission-zip.yml`), **loại trừ hoàn toàn** `node_modules`, `dist`, `.env`, `.env.*`, `*.db`, `*.db-wal`, `*.db-shm`, `.git`. |
| **Bảo vệ Đầu vào & Upload** | Giới hạn payload ảnh (Fake Bill / KYB OCR) tối đa **5MB/ảnh** (`image/jpeg`, `image/png`, `image/webp`); cung cấp sẵn bộ **ảnh mẫu tĩnh** (`public/samples/*`) để BGK test 1-click. |
| **Dữ liệu Giả lập & Khai báo AI** | 100% dữ liệu Sandbox là synthetic data; `README.md` khai báo minh bạch công cụ hỗ trợ **`Kiro IDE (AWS)`** và hạ tầng tài trợ **`AWS Lightsail / Amazon Bedrock` (AWS & G-AsiaPacific Vietnam)**. |

---

## 5. Vận hành Giám sát & Quy trình Đóng băng Sau Hạn chót (Freeze Runbook: 03/12 – 11/12/2026)

### 5.1. Endpoint Kiểm tra Sức khỏe Thực (`GET /api/health` + Worker Heartbeat)
* **Chống False-Positive Healthcheck:** Vòng lặp Background Worker (và TTL Reaper) được bọc `try/catch` chặt chẽ và cập nhật `lastWorkerHeartbeatAt = Date.now()` sau mỗi chu kỳ.
* `GET /api/health` kiểm tra `Date.now() - lastWorkerHeartbeatAt < 5000`; nếu quá **5 giây** → trả HTTP **`503 Service Unavailable`** (`"backgroundWorker": "stalled"`) để CI/CD Auto-Rollback hoặc UptimeRobot cảnh báo tức thì.
```json
{
  "status": "ok",
  "service": "cleardesk-finql",
  "version": "1.0.0-frozen",
  "uptimeSeconds": 84210,
  "checks": {
    "database": "connected",
    "backgroundWorker": "running",
    "workerHeartbeatAgeMs": 180,
    "aiProvider": "bedrock",
    "aiProviderConfigured": true
  }
}
```
*(Lưu ý: Không hiển thị thông tin hệ thống hay debug logs nhạy cảm ra giao diện người dùng cuối).*

### 5.2. Checklist Đóng băng Hạ tầng (Bắt buộc trước `23:59:59, 03/12/2026`)
1. **Kiểm tra Build & CI/CD sạch:** `npx tsc --noEmit && npm run lint && npm test && npm run build` xanh 100%; xác nhận GHCR + Lightsail auto-rollback hoạt động tốt.
2. **Kiểm tra Multi-Session, NAT Wi-Fi & Fallback:** Mở **2 tab trình duyệt ẩn danh song song** xác nhận `Reset Sandbox` ở Tab 1 không ảnh hưởng Tab 2; kiểm tra Rate Limit 2 tầng (`40/10m/session_id`, `250/10m/IP`); tạm tắt key AI để xác nhận **Graceful AI Fallback (`aiMode: "fallback"`)** hoạt động trơn tru.
3. **Kiểm tra Ngân sách AWS & Bot Guard:** Xác nhận AWS Billing Budget Alert (`$12` / `$16`) đang bật, chi phí dự kiến nằm gọn trong `$20` đến `15/12`, `/robots.txt` trả `Disallow: /`.
4. **Bật Giám sát Uptime:** Thiết lập UptimeRobot ping `GET https://<live-url>/api/health` chu kỳ 5 phút.
5. **Bật Khóa Đóng băng (`FREEZE_DEPLOY = true`):** Từ **20:00, 03/12/2026** đến hết **11/12/2026**, bật biến `FREEZE_DEPLOY = true` trên GitHub Actions và **CẤM** SSH/deploy đè lên Live URL đã nộp (Điều 31.4 Thể lệ).

---

## 6. Lộ trình Chuyển đổi lên Hạ tầng MoMo Production (Enterprise Scaling Map)

Bảng ánh xạ dưới đây chứng minh thiết kế Modular Monolith ở Release 1.0 có thể nâng cấp mượt mà lên quy mô hàng chục triệu người dùng tại MoMo mà **không phải viết lại lớp nghiệp vụ**:

| Lớp Hạ tầng | Bản Thi Release 1.0 (AWS Lightsail Modular Monolith) | MoMo Production Scale (Phase 2+) | Điểm kết nối không đổi (Stable Contract) |
| :--- | :--- | :--- | :--- |
| **Compute & Proxy** | 1 AWS Lightsail Container (`Port 3000`, Caddy Auto TLS) | Kubernetes (EKS / GKE) tách 3 Deployment độc lập: `cleardesk-api`, `finql-worker-pool`, `saga-orchestrator` | HTTP/gRPC Contracts & `src/shared` |
| **Task Queue & Saga** | SQLite WAL (`tasks`, `saga_steps`, `SIGTERM` checkpoint) + Worker & TTL Reaper | **Apache Kafka** (Event Ingestion) + **Temporal / Cadence** (Durable Saga & Wait-State TTL) | Schema bảng `tasks`, `saga_steps`, `run_id`, `idempotency_key` |
| **AI Inference** | `IAiProvider` (Amazon Bedrock `ConverseCommand` / Gemini + Fallback) | MoMo Internal LLM Gateway / Private Bedrock VPC Endpoint (Zero-PII-to-LLM) | Giao diện **`IAiProvider`** & `applyRbacPiiMask()` |
| **Core Integration** | Session-Scoped `SandboxFintechAdapter` (5 Mock Services) | `MoMoInternalGatewayAdapter` (Internal gRPC/REST tới Core Ledger, NAPAS Switch, Risk Graph, KYB) | Giao diện **`IFintechCoreAdapter`** |
| **Realtime Push** | In-Process SSE Broadcaster (có Mask-on-Read theo Role) | Redis Pub/Sub + API Gateway SSE Fan-out | Event schema theo `run_id` |
| **Auth & Audit** | Demo Role Switcher (Mask-on-Read) + Hash-chained SQL `audit_logs` | MoMo Corporate SSO (OIDC/SAML) + IAM RBAC + Append-only WORM Storage (S3 Object Lock / BigQuery) | Ma trận quyền RBAC & `applyRbacPiiMask()` |

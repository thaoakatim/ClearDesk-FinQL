# Bàn giao BE → FE (03/12/2026): lượt thử lại, bước chi trả thừa kế, chạy lại tra cứu, xác minh Audit log
**Người gửi:** `[BE]` · **Người nhận:** `[FE]` · **Nhánh:** `fix/fe-develop-merge` (PR vào `develop`)
**Tham chiếu:** `docs/task_list.md` mục `H21`–`H29`, `docs/request-flow.md`, `docs/ui-design-system.md`

## 1. Tóm tắt
- Nhánh `fe` sau lần merge với `develop` (`f6b7b38`) bị gộp sai: `db/client.ts`, `copilot-agent.ts`, `PolicyErrorCode` không biên dịch được, backend mới chưa nối vào UI.
  Nhánh này sửa lại và nối 4 tính năng backend vào **giao diện wizard** (không dùng nhánh cũ `fe-sync/backend-h21-h28`, vì UI đã được dựng lại).
- Quy tắc gộp: backend lấy từ `develop`, `src/client` lấy từ `fe`, phần cả hai cùng thêm thì giữ cả hai.
- Giữ theo nhánh `fe`: `db/migrate.ts` (nâng `SCHEMA_VERSION` lên 3; DB phiên bản mới hơn bản build thì **giữ nguyên**, không từ chối khởi động),
  Decision Brief 3 phần (`summary`, `explanation`, `reassurance`, mỗi phần có `aiMode` và mẫu dự phòng riêng), `ai/plain-terms.ts`.
- Giữ theo `develop`: system prompt, bộ lọc ngoài phạm vi (`OUT_OF_SCOPE`), hạn chót AI, retry run, recovery, rate limit, hash chain v3.

## 2. Bốn tính năng đã nối vào UI
| # | Tính năng | Chỗ trên UI | File chính |
| :-: | :--- | :--- | :--- |
| 1 | Mở bước chi trả thừa kế (Open Estate Phase 2) | Wizard thừa kế, bước "Tạm khóa ví": khi đã tạm khóa xong nút chính thành **Mở bước chi trả thừa kế**; nếu đã mở rồi thì **Đi tới bước chi trả thừa kế**. Run con (`trigger_source = ESTATE_PHASE2`) mở thẳng ở bước "Văn bản công chứng" | `wizard/steps/pb4/pb4-step-state.ts` (`OPEN_PHASE2`, `GO_PHASE2_CHILD`), `HoldStep.tsx`, `lib/run-rules.ts` (`isEstatePhase2`, `estatePhase2Child`), `workspace-context.tsx` (`openEstatePhase2`) |
| 2 | Lượt thử lại sau `ROLLED_BACK` | Thẻ nổi góc trên bên phải của wizard: run đã hoàn lại có nút **Mở lần thử mới**; lần thử mới có nút **Xem lần trước** | `lib/run-notices.ts` (`retryNotice`), `wizard/RunNotices.tsx` |
| 3 | Chạy lại tra cứu (`evidenceRerunAvailable`) | Cùng thẻ nổi: **Chạy lại tra cứu**, toast theo trạng thái task mới | `lib/run-notices.ts` (`evidenceRerunNotice`, `rerunResultMessage`), `RunNotices.tsx`, `workspace-context.tsx` (`rerunEvidence`) |
| 4 | Xác minh Audit log ở server + nhãn hành động/mã lỗi mới | Chip trên khối Audit log lấy kết quả `GET /api/audit/verify` (server thắng kiểm tra cục bộ); thêm trạng thái "Audit log bị sửa". 13 hành động audit mới và các mã lỗi mới có câu tiếng Việt | `lib/use-audit-verdict.ts`, `case/activity-log-logic.ts` (`describeIntegrity(logs, serverVerdict)`), `lib/copy/audit-sentences.ts`, `lib/copy/error-explainer.ts`, `lib/api-error.ts` |

Quyền: `OPEN_ESTATE_PHASE2` (cả hai tầng) được kiểm bằng `permissionLock()` giống server; lý do từ chối lấy từ `PERMISSION_MATRIX`.
Lỗi từ server (`ERR_ESTATE_PHASE1_NOT_COMPLETED`, `ERR_EVIDENCE_PRESENT`, `ERR_RATE_LIMIT_*`, ...) hiện qua toast với câu tiếng Việt trong `CODE_MESSAGES`.

## 3. Kiểm tra
- Tự động (đã chạy): `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` xanh; `node scripts/smoke-live.mjs http://localhost:3000` 12/12
  trên bản production chạy local (`AI_PROVIDER=fallback`).
- **UI chưa được thử trên trình duyệt.** Chỉ có test cho phần logic thuần (`tests/client-*.test.ts`). FE cần bấm thử theo mục 4.
- `npm audit` và gọi Gemini thật chưa chạy được trên máy này (proxy TLS chặn). Chạy ở CI hoặc máy khác.

## 4. Bấm thử trên trình duyệt
`npm run dev`, mở `http://localhost:5173`:
| # | Làm | Kỳ vọng |
| :-: | :--- | :--- |
| 1 | Kịch bản thừa kế #7 (`estate-phase1-postmortem-fraud`) → ký duyệt tạm khóa ví | Khi ví đã tạm khóa xong, nút chính là **Mở bước chi trả thừa kế**. Bấm → chuyển sang ticket con, mở ở bước "Văn bản công chứng". Đọc ảnh mẫu → xác nhận → HTKH trình → đổi sang Hội sở ký → xong. Quay lại ticket cha: nút thành **Đi tới bước chi trả thừa kế** |
| 2 | Kịch bản #4 (`saga-rollback-fault`) → ký duyệt | Run `ROLLED_BACK`; thẻ vàng "Lần xử lý này đã dừng" có nút **Mở lần thử mới**. Bấm → lần thử mới có nút **Xem lần trước** |
| 3 | Kịch bản #1 (`duplicate-clean`) → ký duyệt → mở link của khách → nhập OTP sai 3 lần | Trang khách báo bị khóa. Trang nhân viên: run `ROLLED_BACK` + lần thử mới; Audit log có câu "Khóa liên kết của khách vì nghi gian lận" |
| 4 | Khối Audit log của bất kỳ ticket | Chip "Audit log toàn vẹn", câu giải thích nêu số dòng do server kiểm tra |
| 5 | (khó gặp) thẻ đỏ "Tra cứu dữ liệu bị lỗi" + **Chạy lại tra cứu** | Chỉ hiện khi truy vấn bằng chứng lỗi hết số lần thử. Server đã có test tự động |

## 5. Việc FE còn lại (nhỏ, không chặn demo)
- [ ] Thẻ nổi của `RunNotices` đặt ở góc trên bên phải, có thể che một phần nội dung bước ở màn hình hẹp; chỉnh vị trí theo thiết kế nếu cần.
- [ ] Fixture mock cho `retryRun` / `evidenceRerunAvailable` (`src/shared/mocks/ui-fixtures.ts` do BE giữ, nhờ BE thêm nếu cần chạy `USE_MOCK`).
- [ ] Cập nhật hướng dẫn sử dụng nếu muốn nhắc nút "Mở bước chi trả thừa kế" và "Mở lần thử mới".

## 6. Liên hệ khi có vấn đề
- Typecheck lỗi ở `src/shared/*` sau khi rebase: báo BE, đừng sửa file shared.
- Server trả mã lỗi lạ: tra `docs/request-flow.md` hoặc chạy `node scripts/smoke-live.mjs http://localhost:3000` (12 ca PASS/FAIL).

## Phụ lục. Hợp đồng API đã có trong `src/shared`
### Hợp đồng API (trên `develop`, đã có trong `src/shared`)

**Endpoint mới**

| Method + path | Quyền | Body | Trả về | Lỗi |
| :--- | :--- | :--- | :--- | :--- |
| `POST /api/runs/:runId/estate-phase2` (đã có từ trước, nay đổi quyền) | `OPEN_ESTATE_PHASE2` | không | `201`/`200` `OpenEstatePhase2Response {parentRunId, childRunId, auditTaskId, deduplicated}` | `409 ERR_ESTATE_PHASE1_NOT_COMPLETED`, `409 ERR_ESTATE_PHASE2_NOT_APPLICABLE` |
| `POST /api/runs/:runId/rerun-evidence` | `RERUN_EVIDENCE_QUERY` | không | `201` `RerunEvidenceResponse {runId, taskId, taskStatus}` | `409 ERR_EVIDENCE_PRESENT`, `ERR_EVIDENCE_QUERY_NOT_FAILED`, `ERR_RUN_NOT_RERUNNABLE`, `404` |
| `GET /api/audit/verify` | phiên bất kỳ | — | `AuditVerifyResponse {valid, count}` | — |

**Trường mới (đều tùy chọn trừ `Run.retry_of_run_id`)**

| Kiểu | Trường | Ý nghĩa |
| :--- | :--- | :--- |
| `Run` | `retry_of_run_id: string \| null` | lượt chạy lại: id run `ROLLED_BACK` mà nó thay thế |
| `RunDetailResponse` | `retryRun?: ChildRunSummary \| null` | trên run `ROLLED_BACK`: lượt chạy lại đã mở |
| `RunDetailResponse` | `evidenceRerunAvailable?: boolean` | `true` thì hiện nút "Chạy lại tra cứu" |
| `Task` | `next_attempt_at?: string \| null` | worker chưa thử lại trước thời điểm này |

**Quyền mới trong `PERMISSION_MATRIX`** (cả Tier 1 và Tier 2 đều có): `OPEN_ESTATE_PHASE2`, `INJECT_SCENARIO`, `CREATE_TICKET`, `USE_COPILOT`,
`RERUN_EVIDENCE_QUERY`. Panel "Vai trò này làm được gì" tự hiện thêm 5 dòng vì đọc từ `PERMISSION_ACTIONS`.

**Hành vi mới FE sẽ thấy**

- **Rollback không còn là ngõ cụt.** Khi Saga hoàn nguyên (kịch bản #4, Handoff hết hạn, sai OTP 3 lần, Pha 2 của khách lỗi), server mở một
  **run mới** cùng ticket (`retry_of_run_id` = run cũ). Run cũ ở `ROLLED_BACK`; run mới `INVESTIGATING` → `WAITING_HUMAN`.
  `latest_run_id` của ticket trỏ sang **run mới**, nên bấm ticket trong danh sách sẽ mở lượt chạy lại.
- **Sai OTP lần 3** ở trang khách: vẫn `401 ERR_LOCKED_FRAUD`, message mới có thêm "Yêu cầu hợp nhất đã được hoàn nguyên…".
  Trang nhân viên thấy run `ROLLED_BACK` + lượt chạy lại.
- **Pha 2 của khách lỗi sau OTP đúng:** `409 ERR_HANDOFF_PHASE2_FAILED`, link chuyển `CANCELLED`.
- **"Hết hạn ngay"** trên link không còn `PENDING`: `409 ERR_HANDOFF_INACTIVE` (trước đây vẫn `200`).
- **Ticket của PB1 chuyển cấp PB3:** khi run con PB3 phong tỏa xong, ticket thành `RESOLVED` (trước đây kẹt `ESCALATED`).
- **Task retry:** task lỗi về thẳng `QUEUED` (kèm `next_attempt_at`), không còn trạng thái `RETRYING` xuất hiện trên UI.
- **SSE:** mỗi task FinQL kết thúc giờ phát `task.updated` và `audit.appended` (`FINQL_EXECUTED`), nên UI cập nhật không cần chờ poll.
- **Rate limit mới (429):**

  | Mã | Khi nào | Message server trả (tiếng Việt) |
  | :--- | :--- | :--- |
  | `ERR_RATE_LIMIT_FINQL` | > 60 truy vấn FinQL Console / 10 phút / phiên | có |
  | `ERR_RATE_LIMIT_HANDOFF` | > 30 thao tác / 10 phút / (IP, link) ở trang khách | có |
  | `ERR_RATE_LIMIT_NEW_SESSION` | 1 IP tạo > 30 phiên mới / 10 phút (vd. mở rất nhiều tab ẩn danh) | có |

- **Recovery khi khởi động:** run kẹt `EXECUTING_SAGA` sau khi server restart được tự đưa về trạng thái cuối (audit `SAGA_RECOVERED`).
- **Audit action mới** (hiện trong tab Tasks & Audit, chưa có nhãn tiếng Việt, xem mục 7): `RUN_RETRY_OPENED`, `RETRY_RUN_OPENED`,
  `OCR_EVIDENCE_CARRIED_OVER`, `HANDOFF_VERIFICATION_FAILED`, `HANDOFF_LOCKED_FRAUD`, `HANDOFF_PHASE2_FAILED`, `HANDOFF_COMPENSATION_FAILED`,
  `SAGA_RECOVERED`, `SAGA_RECOVERY_FAILED`, `EVIDENCE_QUERY_RERUN`. `PII_UNMASKED_VIEW` có thêm `detail.source = 'SSE'`.
- **Deploy kế tiếp reset dữ liệu demo trên Live** (schema SQLite lên v3, DB cũ được sao lưu rồi tạo lại). Phiên đang mở trên trình duyệt
  sẽ nhận phiên mới trống, giống bấm Reset Sandbox.

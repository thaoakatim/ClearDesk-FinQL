# Bàn giao BE → FE (03/12/2026): luồng kẹt, lượt chạy lại, recovery, quyền mới

**Người gửi:** `[BE]` · **Người nhận:** `[FE-DOC]` · **Nhánh:** `develop` (backend) và `fe-sync/backend-h21-h28` (phần client, chờ FE review)
**Tham chiếu:** `docs/task_list.md` mục `H21`–`H29`, `docs/request-flow.md`

## 1. Tóm tắt trong 30 giây

- Backend sửa 3 luồng kẹt (PB4 không sang được Pha 2 trên UI, run `ROLLED_BACK` không làm gì tiếp được, Handoff sai OTP 3 lần giữ khóa ví mãi)
  và thêm recovery khi khởi động, quyền mới, rate limit mới, hạn chót AI, audit SSE. Chi tiết ở `docs/request-flow.md`.
- **Mọi thay đổi hợp đồng API chỉ thêm, không đổi tên hay xóa.** Client hiện tại của bạn vẫn build và chạy được với backend mới mà không cần sửa gì.
- Để dùng được các tính năng mới trên UI, BE đã viết sẵn **10 file client** (3 file mới, 7 file sửa vài dòng). Phần này **không** nằm trên
  `develop` mà ở nhánh riêng `fe-sync/backend-h21-h28` để bạn review, sửa theo style của bạn, rồi merge. BE không push thẳng vào `src/client`.
- Việc FE cần làm: (1) rebase/merge `develop` vào nhánh của bạn; (2) merge nhánh `fe-sync/backend-h21-h28` (hoặc tự làm lại theo mục 4);
  (3) bấm thử 4 luồng ở mục 6; (4) mấy việc nhỏ còn lại ở mục 7.

## 2. Quy ước để hai bên không conflict nữa

Theo bảng phân công trong `docs/task_list.md` mục 1:

| Vùng | Chủ sở hữu | Bên kia muốn sửa thì |
| :--- | :--- | :--- |
| `src/client/*`, `index.html`, `public/samples/*` | FE | mở nhánh `fe-sync/<chủ đề>` từ `develop`, chỉ chứa thay đổi client, gửi FE review |
| `src/server/*`, `src/shared/*`, `tests/*`, `scripts/*`, `deploy/*`, `.github/*`, `Dockerfile` | BE | mở nhánh `be-sync/<chủ đề>`, gửi BE review |
| `docs/*` | cả hai, mỗi file một người viết | sửa nhỏ thì trao đổi trước |

- `src/shared/types/*` và `src/shared/permissions.ts` là **hợp đồng chung**: BE chỉ thêm trường tùy chọn hoặc giá trị mới, không xóa/đổi tên
  trừ khi đã báo FE. FE cần trường mới thì nhờ BE thêm.
- Mỗi người làm việc trên nhánh của mình, `git pull --rebase origin develop` **trước khi bắt đầu mỗi buổi và trước khi push**.
- Không ai push thẳng vào `main`; `main` chỉ nhận merge từ `develop` (CI deploy lên Live khi push `main`).

## 3. Cách đồng bộ (FE làm theo thứ tự)

```bash
# 0. Cất việc đang làm dở (nếu chưa commit)
git status
git add -A && git commit -m "wip(ui): <mô tả>"      # hoặc: git stash

# 1. Lấy code mới
git fetch origin

# 2. Đưa nhánh của bạn lên trên develop mới
git switch <nhánh-FE-của-bạn>
git rebase origin/develop          # conflict ở bước này chỉ có thể nằm ở src/shared hoặc docs (BE không sửa src/client trên develop)

# 3. Lấy phần client BE viết sẵn
git merge origin/fe-sync/backend-h21-h28
#    Conflict (nếu có) chỉ ở 7 file liệt kê ở mục 4.2. Mỗi file BE chỉ THÊM vài khối, xem cách gộp ở mục 5.

# 4. Kiểm tra
npm ci
npm run typecheck && npm run lint && npm test && npm run build
npm run dev                         # bấm thử theo mục 6

# 5. Push nhánh của bạn và mở PR vào develop
git push -u origin <nhánh-FE-của-bạn>
```

Nếu bạn thích tự viết lại theo style của mình: bỏ qua bước 3, đọc mục 4 rồi làm tương đương. Hợp đồng API ở mục 4.1 là đủ.

## 4. Những gì thay đổi

### 4.1. Hợp đồng API (trên `develop`, đã có trong `src/shared`)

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
| `RunDetailResponse` | `evidenceRerunAvailable?: boolean` | `true` thì hiện nút "Chạy lại truy vấn" |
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

### 4.2. Phần client BE viết sẵn (nhánh `fe-sync/backend-h21-h28`)

**File mới** (không thể conflict):

| File | Làm gì | Hiện khi nào |
| :--- | :--- | :--- |
| `components/case/estate/EstatePhase2Card.tsx` | nút "Mở Pha 2 (Tất toán di sản)" hoặc "Mở Run Pha 2 RUN-xxx" | run PB4 gốc `COMPLETED` sau khi Saga Pha 1 phong tỏa xong (`canOpenEstatePhase2`) |
| `components/case/EvidenceRerunCard.tsx` | cảnh báo amber + nút "Chạy lại truy vấn" | `detail.evidenceRerunAvailable === true` |
| `components/copilot/AuditChainBadge.tsx` | nhãn "Chuỗi audit hợp lệ (n dòng)" / "Chuỗi audit bị thay đổi" | tab Tasks & Audit, gọi lại `GET /api/audit/verify` mỗi khi số dòng audit đổi; ẩn khi `USE_MOCK` |

**File sửa** (có thể conflict nếu bạn cũng đang sửa):

| File | Khối BE thêm | Số dòng |
| :--- | :--- | :-: |
| `lib/api-client.ts` | 3 method: `openEstatePhase2(runId, personaId)`, `rerunEvidence(runId, personaId)`, `verifyAudit(personaId)` + import 3 kiểu | +15 |
| `lib/run-rules.ts` | `isEstatePhase2` nay cũng `true` khi `run.trigger_source === ESTATE_PHASE2_TRIGGER` (khớp server); thêm `canOpenEstatePhase2(detail)`, `estatePhase2Child(detail)` | +26 / −7 |
| `context/workspace-context.tsx` | 2 hàm mới trong context: `openEstatePhase2(runId)` (gọi API → `loadTickets` → `selectRun(childRunId)`, giống `escalateToPb3`) và `rerunEvidence(runId)` (gọi API → `refreshRun` → `loadTickets`); thêm vào interface, object `value` và mảng deps của `useMemo` | +32 |
| `components/case/RunHeaderCard.tsx` | 2 khối mới phía trên "Run cha": banner amber khi `run.status === 'ROLLED_BACK'` (nút mở `detail.retryRun`) và nút "Lượt trước (đã hoàn nguyên)" khi `run.retry_of_run_id`; thêm icon `ArrowUpRight`, `History`, `RotateCcw` | +35 / −1 |
| `components/case/playbooks/EstateSettlementView.tsx` | render `<EstatePhase2Card>` dưới banner pha; tab mặc định là Văn bản công chứng khi đang ở Pha 2; câu mô tả Pha 2 khác đi khi run con chưa xác nhận văn bản | +12 / −3 |
| `components/case/CaseDetailPane.tsx` | `<EvidenceRerunCard detail={detail} />` ngay sau `PolicyCard` | +2 |
| `components/copilot/TasksAuditTab.tsx` | tiêu đề "Audit Hash-Chain" thành hàng flex có `<AuditChainBadge>`; lấy thêm `persona` từ `useWorkspace()` | +8 / −2 |

Tất cả dùng lại component, màu và pattern có sẵn (`ErrorNotice`, `pushToast`, `permissionLock`, `isTransportError`/`notifyApiError`,
giao diện tối hiện tại). Khi chuyển sang MoMo 2.0 Light-Mode (Batch 5A/5B), chỉ cần đổi class Tailwind của 3 file mới.

## 5. Gộp conflict ở 7 file sửa

BE chỉ **thêm** khối, không xóa logic của FE. Khi git báo conflict:

1. Giữ toàn bộ phần của bạn.
2. Chép thêm khối của BE theo bảng 4.2 (xem đúng nội dung bằng `git show origin/fe-sync/backend-h21-h28 -- <file>`).
3. Riêng `workspace-context.tsx`: nhớ thêm `openEstatePhase2`, `rerunEvidence` ở **cả ba chỗ** (interface `WorkspaceContextValue`,
   object trong `useMemo`, mảng deps), nếu không `npm run typecheck` sẽ báo.
4. Riêng `run-rules.ts`: giữ thay đổi của `isEstatePhase2`. Nếu thiếu, run con Pha 2 chưa xác nhận văn bản sẽ hiện giao diện và nút
   duyệt của Pha 1 trong khi server đánh giá là Pha 2 (bấm sẽ bị `409`).
5. Chạy `npm run typecheck && npm run lint && npm run build`.

## 6. Bấm thử trên trình duyệt (BE chưa làm được bước này)

`npm run dev`, mở `http://localhost:5173`:

| # | Làm | Kỳ vọng |
| :-: | :--- | :--- |
| 1 | Kịch bản #7 (`estate-phase1-postmortem-fraud`) → Duyệt Pha 1 | Run `COMPLETED`; thẻ cyan "Pha 1 đã hoàn tất…" có nút **Mở Pha 2**. Bấm → chuyển sang run con, banner "Run Pha 2: tải Văn bản thỏa thuận…", tab Văn bản công chứng đang mở. Đọc ảnh mẫu → Xác nhận → Tier 1 "Trình Hội sở" → đổi persona Tier 2 → "Ký duyệt" → ticket `RESOLVED`. Quay lại run cha: nút đổi thành "Mở Run Pha 2 RUN-xxx" |
| 2 | Kịch bản #4 (`saga-rollback-fault`) → Duyệt | Run `ROLLED_BACK`; banner amber "Saga đã hoàn nguyên…" có nút **Lượt chạy lại RUN-xxx (WAITING_HUMAN)**. Bấm → run mới có nút "Lượt trước (đã hoàn nguyên)". Duyệt lượt mới → `WAITING_CUSTOMER` + link Handoff |
| 3 | Kịch bản #1 (`duplicate-clean`) → Duyệt → mở link Handoff → nhập OTP sai 3 lần | Trang khách: "Liên kết đã bị khóa…". Trang nhân viên: run `ROLLED_BACK` + lượt chạy lại; audit có `HANDOFF_LOCKED_FRAUD`, `SAGA_ROLLED_BACK` |
| 4 | Tab Tasks & Audit của bất kỳ run | Nhãn xanh "Chuỗi audit hợp lệ (n dòng)", n tăng khi có audit mới |
| 5 | (tùy chọn) nút "Chạy lại truy vấn" | Khó gặp tự nhiên: chỉ hiện khi truy vấn bằng chứng lỗi hết 3 lần. Test tự động đã phủ phía server |

## 7. Việc FE còn lại (nhỏ, không chặn demo)

- [ ] Thêm nhãn tiếng Việt cho 10 audit action mới ở mục 4.1 vào `ACTION_LABELS` (`components/copilot/audit-format.ts`); tô màu `soc`
      cho `HANDOFF_LOCKED_FRAUD` nếu muốn.
- [ ] Thêm `ERR_RATE_LIMIT_FINQL`, `ERR_RATE_LIMIT_HANDOFF`, `ERR_RATE_LIMIT_NEW_SESSION`, `ERR_HANDOFF_PHASE2_FAILED` vào `CODE_MESSAGES`
      (`lib/api-error.ts`). Hiện tại UI hiển thị message tiếng Việt do server trả nên vẫn đọc được.
- [ ] `TasksAuditTab.taskStatusClass`: có thể bỏ nhánh `RETRYING` (server không còn đặt trạng thái này).
- [ ] Nếu cần fixture mock cho `retryRun` / `evidenceRerunAvailable` (`src/shared/mocks/ui-fixtures.ts` là file BE, nhờ BE thêm).
- [ ] Cập nhật HDSD / Guided Tour nếu muốn nhắc tới nút "Mở Pha 2" và "Lượt chạy lại".

## 8. Liên hệ khi có vấn đề

- Typecheck lỗi ở `src/shared/*` sau khi rebase: báo BE, đừng sửa file shared.
- Server trả mã lỗi lạ: tra `docs/request-flow.md` (mục 3.4, 5.2, 5.3) hoặc chạy `node scripts/smoke-live.mjs http://localhost:3000` để xem
  backend có chạy đúng không (12 ca PASS/FAIL).

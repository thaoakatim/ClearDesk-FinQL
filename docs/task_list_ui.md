# Danh sách task: làm lại giao diện nhân viên (một màn hình, ngôn ngữ dễ hiểu, sơ đồ truy vết)

> Nguồn đặc tả đầy đủ và nhật ký chi tiết từng task: `.kiro/specs/05-ops-ui-overhaul/plan.md`.
> File này là bản theo dõi tiến độ cho người đọc. Cập nhật lần cuối sau Task 6 và đợt kiểm tra lỗi.

**Ký hiệu:** `[x]` xong và đã kiểm tra · `[~]` đang dở · `[ ]` chưa làm

## 1. Tóm tắt tiến độ

| Chỉ số | Giá trị |
|---|---|
| Task xong | 6 / 16 (Task 1 đến 6) |
| Task đang dở | 0 |
| Task chưa làm | 10 (Task 7 đến 16). Task 7 đã giao nhưng bị hủy trước khi sửa file nào |
| `npm run typecheck` | Xanh |
| `npm run lint` | Xanh |
| `npx vitest run` | Xanh: 55 file (1192 test theo lần chạy Task 6, chạy lại sau bản sửa lỗi vẫn 55/55 file) |
| `npm run build` | Chưa chạy lại ở cấp dự án (Task 16). Các task đã build thử vào thư mục tạm, xanh |
| Đo bố cục bằng Edge headless | Mọi màn hiện có vừa một khung nhìn ở 1366×650, 1920×950, 1024×640. Không tràn ngang ở 390px và 768px. Không có lỗi console |

Phạm vi đã bàn giao: Trang chủ một màn hình, khung quy trình rộng kèm hộp Tóm tắt ticket, nhãn tiếng Việt thường cho trạng thái, bước thực hiện và Audit log, sơ đồ truy vết Tasks & Audit log, hai tab Trợ lý và Tôi, văn bản do server sinh (kèm phần giải thích và trấn an của AI).

Phạm vi chưa làm: thiết kế lại bố cục từng màn của PB1 đến PB4 (6:4, vừa một màn hình), PB3 thêm màn tiếp nhận, PB3 hiện tên ví, PB4 xác thực từng thông tin giấy chứng tử, dọn dẹp và cập nhật tài liệu.

## 2. Task đã xong

### [x] Task 1: Trang chủ vừa một màn hình
- Trang chủ dùng toàn bề rộng (tối đa 1600px), không cuộn từ 1024px rộng và 560px cao. Dưới ngưỡng này cuộn như cũ.
- Thanh tác vụ nhanh dọc bên trái; lưới 4×2 chức năng chỉ có biểu tượng và tên, không mô tả.
- Bỏ "Tổng quan vận hành" và "Ticket xử lý gần đây"; ticket gần đây thành popup khi bấm chuông (dưới 1024px là bottom sheet). Ô tìm kiếm hiện thêm danh sách "Ticket khớp".
- Mới: `lib/copy/terms.ts`, `ui/Popover.tsx`, `hub/HubHeader`, `QuickActionsRail`, `NotificationPopover`, `tests/client-copy-guard.test.ts`.
- Đo bằng trình duyệt: không cuộn ở 1366×650, 1920×950, 1024×640; popup đúng vị trí.

### [x] Task 2: Khung quy trình dùng chung và Tóm tắt ticket
- Khung wizard rộng 1440px, thân cao đúng bằng khoảng giữa thanh trên (61px) và thanh dưới (76px).
- Công cụ bố cục: utility `desk-fit`, `StepGrid` (6:4, 3:2, 1:1, single) và `StepPane` (cuộn riêng từng ô).
- Tên quy trình, màn và vai trò thuần Việt ("HTKH tuyến dưới", "Risk Ops Hội sở"); bỏ nhãn PB1 đến PB4.
- Hộp "Tóm tắt ticket" tự mở khi vào quy trình, "Thu nhỏ" thì thành thẻ ở góc dưới phải, bấm để mở lại.
- Dòng lý do bị khóa của thanh hành động thành nhãn nổi, thanh không đổi chiều cao.

### [x] Task 3: Ngôn ngữ cho tiến độ và Audit log
- Một nguồn nhãn tiếng Việt: `lib/copy/status-labels.ts`, `saga-labels.ts`, `audit-sentences.ts`, `error-explainer.ts`.
- "Tiến độ thực hiện" thay thẻ Saga; `ActivityLog` ("Audit log") thay các khối hash-chain ở cả 4 quy trình. Các dòng là câu đọc hiểu được; mã kiểm toán ẩn mặc định.
- Nhãn quyền (`permissions.ts`) và huy hiệu AI ("Nova Lite", "Gemini", "Soạn theo mẫu") viết lại.
- Test mới `client-plain-language` quét mã nguồn server để bảo đảm mọi mã hành động audit, tên bước Saga và mã lỗi `ERR_*` đều có nhãn.

### [x] Task 4: Tasks & Audit log (sơ đồ truy vết)
- Sơ đồ SVG tự vẽ: mỗi nút có nhãn, ID, giờ bắt đầu, thời lượng; mũi tên trái sang phải kèm thời gian chờ; nút "Đang ở đây"; làn theo người thực hiện (Hệ thống, AI, Nhân viên, Khách); ticket cha/con hiện thành thẻ liên kết.
- Có "Cách đọc sơ đồ này" (bản mô tả bằng câu), chi tiết nút, nguyên nhân lỗi và "Việc nên làm", nút "Mở bước liên quan".
- Ba tab: "Sơ đồ truy vết", "Tasks", "Audit log". Ngăn mở từ Trang chủ rộng 920px (1180px từ 1600px).
- Không có nút "Thử lại" (theo lựa chọn 3a): run đã hoàn nguyên là trạng thái cuối nên lời khuyên là kiểm tra nguyên nhân, mở ticket mới hoặc báo kỹ thuật.
- Test: `client-trace-model` (45), `client-trace-narrative` (45), `client-trace-remedy` (128), `client-trace-detail` (14).

### [x] Task 5: Trợ lý và Tôi
- Hai tab dùng khung rộng, vừa một màn hình từ 1024px; Tôi là lưới 2 cột.
- Trợ lý có 3 tab "Hỏi trợ lý", "FinQL Console", "Tasks & Audit log" (gắn thẳng sơ đồ). Nút thử và lỗi bằng lời thường.
- "Hướng dẫn chấm thi" viết lại 5 bước; thẻ "Tình trạng hệ thống" mới; "Reset Sandbox" thành "Đặt lại dữ liệu thử nghiệm".
- Copy guard quét thêm `copilot/`, `profile/`, `finql-chat/`, `views/`, `hub/` và không còn ngoại lệ nào.

### [x] Task 6: Văn bản do server sinh
- Hợp đồng dùng chung: `DecisionBrief.explanation?` và `reassurance?` (mỗi phần có `aiMode` riêng); `PolicyErrorCode`.
- `copilot-agent.ts`: viết lại bản mẫu cố định của 4 playbook; PB3 có giải thích và lời trấn an khách do AI soạn (có mẫu dự phòng); PB1 có lời nhắn khách. Lời nhắc chỉ chứa dữ kiện đã che (Zero-PII-to-LLM giữ nguyên).
- `policy-engine.ts`: khuyến nghị, lý do chặn, cảnh báo thành câu thường; mã lỗi đứng riêng ở `errorCodes`.
- `scenarios.ts`: tiêu đề và mô tả ngắn thuần Việt, vẫn sinh đúng loại truy vấn.
- Client: `DecisionBriefCard` ("Tóm tắt", "Giải thích", "Gợi ý lời trấn an khách"), `PolicyCard` ("Kết quả kiểm tra điều kiện"), `EscalationCard`.
- Test mới: `brief-plain-language` (44), `client-policy-card` (11). `pii-and-zero-llm`, `finql-security`, `saga-rollback-ttl` đều pass.

## 3. Task đang dở

Không có task nào đang dở. Task 7 đã giao cho sub-agent nhưng bị hủy trước khi có file nào được sửa (đã kiểm tra: không có `pb1-summary.ts`, không có thay đổi dở ở `CaseSummaryStep`, `PolicyApprovalStep`, `ConsolidationView`).

## 4. Task chưa làm

- [ ] **Task 7: PB1 màn 1 và 2** (Cỡ L). Màn 1 chia 6:4 (độ khớp trên cùng cộng hai thẻ ví bên dưới; bên phải tóm tắt, việc cần kiểm tra, liên hệ khách), thêm thông tin khách (CMND cũ, Túi Thần Tài, thiết bị, ngân hàng liên kết...). Màn 2 vừa một màn hình, khuyến nghị dễ hiểu, không lặp tóm tắt, hướng dẫn chi tiết cho khách. Sửa luôn lý do khóa dạng `ERR_POLICY_BLOCKED: …` ở `ApprovalBar.tsx`.
- [ ] **Task 8: PB1 màn 3 và 4** (Cỡ M). Tiến độ thực hiện, khối hoàn nguyên bằng lời thường, "Khách xác thực SĐT mới"; màn kết quả với Audit log. Chữ phía khách (`handoff/*`) bỏ "Face/NFC GIẢ LẬP DEMO", "TTL", "Expire Now".
- [ ] **Task 9: PB2 ba màn** (Cỡ L). Bố cục 6:4, đối chiếu 3 bên bằng lời thường, bỏ TIMEOUT_68, RETRY_SETTLEMENT, Idempotency-Key.
- [ ] **Task 10: PB3 tên ví** (Cỡ M). `MoneyTrailGraph.wallets`, che `holder_name` theo vai trò (server và shared), đồ thị hiện tên thay mã.
- [ ] **Task 11: PB3 màn 1 và 2, thành 4 màn** (Cỡ L). Biểu mẫu tiếp nhận (tạo ticket qua API có sẵn), danh sách ví của phiên, xác nhận ví trước khi hiện đồ thị (endpoint `trace-confirm`), bản mô tả dòng tiền.
- [ ] **Task 12: PB3 màn 3 và 4** (Cỡ M). Mục nguy hiểm đánh dấu đỏ, giải thích và trấn an của AI, nút "Từ chối" màu đỏ, màn kết quả.
- [ ] **Task 13: PB4 dữ liệu giấy chứng tử** (Cỡ L). Thêm họ tên, ngày sinh, CCCD, quê quán, nơi mất; `estateSubject`; đối chiếu khớp danh tính ở server; vẽ lại ảnh mẫu bằng `generate-sample-images.ps1` (giữ UTF-8 có BOM).
- [ ] **Task 14: PB4 màn 1** (Cỡ M). Quét hoặc nhập, xác thực từng trường trong 7 trường, đối chiếu họ tên và CCCD với hồ sơ.
- [ ] **Task 15: PB4 màn 2, 3, 4** (Cỡ L). Tạm khóa ví và thông báo gia đình, thẩm định văn bản thừa kế, duyệt chi trả và đóng ví; bỏ chữ "Pha", mã kỹ thuật.
- [ ] **Task 16: Rà soát cuối và tài liệu** (Cỡ M). Mở copy guard cho toàn bộ `src/client`, xóa code thừa, cập nhật `docs/ui-design-system.md`, chạy đủ typecheck, lint, test, build, đo tay ma trận cuối.

Thứ tự khuyến nghị: 7 → 8 → 9 → 10 → 11 → 12 → 13 → 14 → 15 → 16. Task 10 và 13 (dữ liệu phía server) độc lập với các task giao diện PB1, PB2 nên có thể làm song song nếu cần.

## 5. Lỗi

### Đã sửa

| Lỗi | Nguyên nhân | Cách sửa | Đã xác minh |
|---|---|---|---|
| PB3 màn "Xác nhận phong tỏa" làm cả trang cuộn ở 1366×650 (trang cao 843px so với 650px) | Các `span.sr-only` (position absolute) trong vùng cuộn của wizard lấy cả trang làm khối chứa nên đẩy chiều cao trang lên 193px | Thêm `desk:relative` vào vùng cuộn trong `src/client/components/wizard/StepWizardShell.tsx` | Quét lại toàn bộ 4 quy trình, Trợ lý và Tôi ở 1366×650 và 1920×950: không còn màn nào làm trang cuộn |
| Tràn ngang ở 390px (PB4 màn 1, ghi nhận ở Task 2) | Không còn tái hiện | Không cần sửa | Quét 390×844 và 768×900: không có tràn ngang, không có lỗi console |

### Còn mở (đã biết, chưa sửa)

| # | Lỗi hoặc rủi ro | Mức | Xử lý ở |
|---|---|---|---|
| 1 | Màn quy trình cũ (PB1 đến PB4) vẫn còn chữ kỹ thuật: `RollbackCard`, "Pha 2" ở `FinalResultStep`, `FROZEN_OUTBOUND` ở `FreezeOutcomeCard`, "Ký duyệt & Chạy Saga", "Kích hoạt Phong tỏa Khẩn cấp (Tier 2)", "Ký duyệt Phong tỏa Pha 1" ở nút chính | Cao (yêu cầu cốt lõi) | Task 7 đến 15 |
| 2 | Các màn quy trình cũ chưa dùng `StepGrid`: vừa một màn hình chỉ nhờ cuộn bên trong thân, chưa gọn theo tỷ lệ 6:4 | Cao | Task 7 đến 15 |
| 3 | `ApprovalBar.tsx` còn lý do khóa dạng `ERR_POLICY_BLOCKED: …` | Trung bình | Task 7 (rồi 9, 12, 15) |
| 4 | `lib/api-error.ts` còn chữ cũ ("run", "Sandbox") trong thông báo lỗi | Thấp | Task 16 |
| 5 | `fallback.provider.ts` còn ghi chú OCR cũ trong dữ liệu mẫu | Thấp | Task 9 và 13 |
| 6 | Thẻ "Tóm tắt ticket" thu nhỏ che khoảng 165×40px góc dưới phải ô phải; các task sau không được đặt nút sát đáy ô đó | Thấp | Ghi nhớ khi làm Task 7 đến 15 |
| 7 | `useNow` bị trùng ở `ConsolidationView.tsx` và `lib/use-now.ts` | Thấp | Task 16 |
| 8 | Sơ đồ truy vết: PB4 giai đoạn chi trả chưa tách nhóm riêng; sơ đồ dài phải cuộn ngang (đã có gợi ý và nút "Về đầu") | Thấp | Tùy chọn |
| 9 | Ticket cũ trong DB giữ bản tóm tắt cũ (chữ kỹ thuật) tới khi tổng hợp lại | Thấp | Không cần sửa (đặt lại dữ liệu thử nghiệm) |
| 10 | Chưa thử với mô hình thật (Nova Lite): mỗi ticket PB1 gọi AI 2 lần, PB3 gọi 3 lần song song (trước là 1 lần); huy hiệu AI từng phần mới được kiểm bằng test dữ liệu | Trung bình | Thử một lần khi có khóa AI trước khi nộp |
| 11 | `tests/http/copilot-finql.test.ts` (đòi trả 202 dưới 200ms) thỉnh thoảng đỏ khi máy bận hoặc chạy song song; chạy riêng thì xanh | Thấp | Không sửa vì là bất biến hợp đồng (AGENTS.md); chạy lại khi đỏ |
| 12 | `tests/http/rate-limit.test.ts` từng hết 5 giây khi chạy cả bộ; Task 3 đã nâng thời gian chờ riêng test này lên 30 giây | Thấp | Đã giảm thiểu |
| 13 | Câu trả lời của Trợ lý lấy từ server có thể còn chữ kỹ thuật ở vài nhánh (Task 6 đã sửa phần mẫu và tiến trình) | Thấp | Kiểm lại ở Task 16 |

## 6. Việc dọn dẹp và vận hành

- File tạm `vite.shot.config.ts` (gốc repo) và các tiến trình đo bố cục (Vite cổng 5199, API cổng 3100, DB tạm ngoài repo) chỉ phục vụ đo bố cục; đã gỡ khi lập file này. Server dev của bạn ở cổng 3000 và 5173 không bị đụng.
- Cây git có nhiều thay đổi chưa commit từ trước (khoảng 136 mục theo `git status`). Chưa có commit nào cho phần việc của kế hoạch này.
- Bộ đo bố cục nằm ngoài repo tại `C:\Users\Admin\AppData\Local\Temp\cd-shot` (Edge headless cộng `puppeteer-core`); xem `plan.md` mục 0.1 để dựng lại.

## 7. Cách kiểm tra nhanh

```powershell
npm run typecheck
npm run lint
npx vitest run
npm run build   # chưa chạy ở cấp dự án, sẽ chạy ở Task 16
```

Kiểm tra tay: mở `npm run dev`, thu cửa sổ về 1366×650 và 1920×950, đi qua Trang chủ, Trợ lý, Tôi và từng quy trình; trang không được cuộn dọc (chỉ cuộn bên trong từng ô).

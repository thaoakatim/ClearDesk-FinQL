# Danh sách task: làm lại giao diện nhân viên (một màn hình, ngôn ngữ dễ hiểu, sơ đồ truy vết)

> Nguồn đặc tả đầy đủ và nhật ký chi tiết từng task: `.kiro/specs/05-ops-ui-overhaul/plan.md`.
> File này là bản theo dõi tiến độ cho người đọc. Cập nhật lần cuối: hoàn thành Giờ 1 (Task 17 đến 20: màn hình Tasks & Audit log 3 chế độ, dọn ngăn cũ, Trang chủ 3:7 với "Ticket gần đây" và bỏ chuông).

**Ký hiệu:** `[x]` xong và đã kiểm tra · `[~]` đang dở · `[ ]` chưa làm

## 1. Tóm tắt tiến độ

| Chỉ số                       | Giá trị                                                                                                                                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Task xong                    | 11 / 21 (Task 1 đến 6, 17 đến 21)                                                                                                                                                                               |
| Task đang dở                 | 0                                                                                                                                                                                                                      |
| Task chưa làm                | 10 (Task 7 đến 16)                                                                                                                                                                                                     |
| `npm run typecheck`          | Xanh                                                                                                                                                                                                                   |
| `npm run lint`               | Xanh                                                                                                                                                                                                                   |
| `npx vitest run`             | Đang chạy lại toàn bộ bộ test sau Giờ 1                                                                                                                                                                                |
| `npm run build`              | Xanh ở cấp dự án                                                                                                                                                                                                       |
| Đo bố cục bằng Edge headless | Trang chủ 3:7 và toàn bộ màn `Tasks & Audit log` (3 chế độ + Tasks + Audit log) đều `fits` ở `1366×650`, `1920×950`, `1024×640` (`switchOffset=0px`, `leftRatioPct=30`); `390×844` không tràn ngang, không lỗi console |

Phạm vi đã bàn giao: Trang chủ một màn hình 3:7 (`Ticket gần đây` bên trái + lưới 4×2 bên phải, bỏ chuông), màn hình `Tasks & Audit log` toàn màn hình với cột tab dọc và công tắc 3 chế độ ở giữa (**Sơ đồ**, **Tra cứu**, **Cách đọc và diễn biến**), khung quy trình rộng kèm hộp Tóm tắt ticket, nhãn tiếng Việt thường cho trạng thái, bước thực hiện và Audit log, hai tab Trợ lý và Tôi, văn bản do server sinh.

Phạm vi chưa làm: thiết kế lại bố cục từng màn của PB1 đến PB4 (6:4, vừa một màn hình), PB3 thêm màn tiếp nhận, PB3 hiện tên ví, PB4 xác thực từng thông tin giấy chứng tử, rà soát cuối và cập nhật tài liệu (Task 7 đến 16).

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

### [x] Task 21: FinQL Console giải thích kết quả bằng Nova Lite
Ưu tiên thấp nhất (xếp cuối bảng mục 8), đã làm sớm theo yêu cầu. Task 20 đã dùng cho Trang chủ nên số 21 không bỏ trống.
- Bấm "Chạy lệnh" thì bên dưới hiện dòng trạng thái và mã `TSK-…`, lời giải thích của Nova Lite (chọn ý chính từ kết quả: số dư, nợ, điểm rủi ro, dấu hiệu bất thường) kèm nhãn nguồn, và nút "Xem trong Tasks & Audit log". Khi không có AI thì hiện câu tự động kèm nhãn "Bản tóm tắt tự động (không dùng AI)". Lệnh bị từ chối vẫn hiện lời giải thích cũ, không gọi AI.
- Luồng hai bước: `POST /api/finql/execute` giữ nguyên; `POST /api/finql/explain` (mới, `{ runId, taskId }`) lấy `result_payload` của task trong session từ bảng `tasks` (worker đã lưu), che dữ liệu (Zero-PII-to-LLM), gọi Nova Lite hạn 15 giây, có đường dự phòng. Client không gửi dữ liệu nào lên. Lời giải thích không lưu ở đâu (tải lại thì mất); không thêm mã hành động audit.
- Server: `FINQL_CONSOLE_EXPLAIN` trong `ai/system-prompts.ts`, `explainFinqlResult` trong `ai/copilot-agent.ts`, route trong `copilot.routes.ts`, kiểu `FinqlExplainResponse` (chỉ thêm), mã lỗi mới `ERR_TASK_NOT_FOUND` có nhãn ở `lib/copy/error-explainer.ts`. Dùng `aiRateLimiter` (40 lượt mỗi 10 phút mỗi session, 250 mỗi IP).
- Client: `explainFinqlConsole` trong `workspace-context.tsx`, `apiClient.explainFinql`, hàm thuần `describeConsolePanel` và `shouldExplain` trong `copilot/console-result.ts`, `copilot/ConsoleExplanation.tsx` mới, `lib/copy/finql-console.ts`. Màn rộng: soạn lệnh và bài thử ở trên, hàng "Kết quả" chạy suốt chiều ngang bên dưới (cuộn riêng); màn hẹp xếp dọc.
- Test mới: `ai-finql-explain` (10), `http/finql-explain` (9), `client-console-panel` (16). `pii-and-zero-llm`, `finql-security`, `shared-contract`, `client-copy-guard`, `client-plain-language` đều pass. Đo Edge headless ở 1366×650, 1920×950, 1024×640: trang không cuộn; thử thêm lời giải thích dài, chậm 6 giây và lỗi 502 (có "Giải thích lại").

## 3. Task đang dở

Không có task nào đang dở. Task 7 đã giao cho sub-agent nhưng bị hủy trước khi có file nào được sửa (đã kiểm tra: không có `pb1-summary.ts`, không có thay đổi dở ở `CaseSummaryStep`, `PolicyApprovalStep`, `ConsolidationView`).

## 4. Task chưa làm

- [ ] **Task 7: PB1 màn 1 và 2** (Cỡ L). Làm lại hai màn đầu của quy trình "Hợp nhất ví".
  - **Mục tiêu:** màn 1 chia 6:4 với nhiều thông tin khách hơn; màn 2 vừa một màn hình, khuyến nghị dễ hiểu, không lặp tóm tắt, có hướng dẫn chi tiết cho khách. Từ `desk` (≥1024px rộng, ≥560px cao) mỗi màn không làm trang cuộn (thân cao khoảng 513px ở 1366×650 và 813px ở 1920×950); ô nào dài thì cuộn trong ô.
  - **Cách làm, màn 1 (`wizard/steps/pb1/CaseSummaryStep.tsx`, `StepGrid cols="6:4"`):**
    - Bỏ `RunHeaderCard` khỏi màn (chiếm chỗ và lặp tóm tắt; tiêu đề ticket đã có ở hộp "Tóm tắt ticket").
    - Ô trái (6 phần): thẻ "Độ khớp" nằm ngang ở trên cùng gồm số % lớn, chip kết luận ("Rất có thể cùng một người" khi trên 75%, ngược lại "Chưa đủ chắc chắn"), thanh tiến độ, các tín hiệu khớp hoặc không khớp bằng chữ thường dạng chip ngang (Cùng mã khách, Cùng số CCCD/CMND, Cùng họ tên, Cùng thiết bị, Cùng số điện thoại), và một chú thích "?" gọn thay cho đoạn giải thích công thức dài (công thức lấy từ `computeMatchScore` trong `case/playbooks/match-score.ts`). Bên dưới là hai thẻ ví đặt cạnh nhau (Ví A, Ví B); khi cụm không đúng 2 ví thì dùng lưới 2 cột và cuộn trong ô.
    - Mỗi thẻ ví (`WalletComparePanel`, `WalletCard`, `MatchSummary` trong `case/playbooks/ConsolidationView.tsx`) hiển thị: nhãn Ví A hoặc Ví B kèm trạng thái ví bằng nhãn thuần Việt (`lib/copy/status-labels.ts`); chủ ví; SĐT (đã che); CCCD/CMND (đã che) và CMND cũ nếu có (`legacy_cmnd_9`); mã khách (`cif_id`); số dư khả dụng; Túi Thần Tài đang chờ rút (`savings_pending_withdrawal_vnd`); dư nợ Ví Trả Sau; giao dịch đang treo; ngân hàng liên kết (mã ngân hàng và 4 số cuối, ví dụ "VCB \*\*\*\*1234 (đang dùng)"); thiết bị ("Bình thường" hoặc "Thiết bị lạ", suy từ chuỗi đã che `NEW_DEVICE: true`); SIM thu hồi nếu có; điểm nguy cơ chiếm đoạt tài khoản x/100 (chip màu). Dùng hai cột chữ nhỏ 12px trong thẻ để vừa chiều cao. Không hiện mã trạng thái thô.
    - Ô phải (4 phần), ba thẻ xếp dọc và cuộn trong ô: (1) "Tóm tắt ticket": mô tả ngắn cộng tóm tắt AI ở chế độ `compact`, không hiện "Giải thích" và "Lời trấn an" ở màn này; (2) "Việc cần kiểm tra": danh sách rút từ dữ liệu bằng hàm thuần `buildCheckItems(accounts, policy)`, ví dụ "Hỏi khách 4 số cuối CCCD và số điện thoại đang dùng", "Xác nhận khách còn dùng thiết bị ghi trên ví", "Ví B có dư nợ Ví Trả Sau cần tất toán trước", "SIM của Ví A đã bị thu hồi: khách cần số điện thoại mới", mỗi mục có mức bình thường, cần chú ý hoặc chặn; (3) "Liên hệ khách": SĐT đã che của chủ ví, tin nhắn gợi ý gửi khách (`reassurance.text`, nếu không có thì `customerDraftMessage`) kèm nút sao chép, ghi chú "Chỉ gửi qua kênh MoMo chính thức".
    - Thông báo cụm ví bất thường (không đúng 2 ví, bị chặn bởi kiểm tra điều kiện) rút thành một dòng `StepNotice` ở đầu ô trái. Giữ nút hành động của wizard là "Tiếp tục".
  - **Cách làm, màn 2 (`wizard/steps/pb1/PolicyApprovalStep.tsx`, `StepGrid` 3:2 hoặc 6:4):**
    - Ô trái: "Kết quả kiểm tra điều kiện" (`PolicyCard`, thêm prop `compact` nếu cần), "Khuyến nghị" 1 đến 2 câu thường lấy từ `policy.recommendedAction` và hiển thị nổi bật, `EscalationCard` nếu có, các thông báo chặn bằng câu thường.
    - Ô phải: "Hướng dẫn gửi khách" chi tiết từng bước (hàm thuần `buildCustomerGuidance({ ttlMinutes: 30 })`): 1) mở liên kết bảo mật MoMo gửi riêng cho khách (hiệu lực 30 phút); 2) nhập số điện thoại chính chủ mới; 3) nhập mã OTP nhận qua SMS; 4) xác thực khuôn mặt; 5) hoàn tất, ví mới hoạt động với số điện thoại mới. Kèm lưu ý: không chia sẻ OTP cho bất kỳ ai kể cả người xưng nhân viên; quá 30 phút hệ thống hoàn lại như ban đầu và khách cần liên hệ lại; có nút sao chép toàn bộ hướng dẫn. Bên dưới là "Tóm tắt" ngắn (`compact`, không lặp lại khối ở màn 1) và thẻ quyết định gọn gồm vai trò hiện tại (`RoleBadge`), nút "Từ chối" (outline đỏ nhạt, modal xác nhận bằng chữ thuần Việt), lịch sử quyết định, lý do khóa.
    - Bỏ `DecisionBriefCard` đầy đủ, dòng "Quyền cần có" thô, dòng Idempotency-Key và chữ "Human-in-the-Loop Approval Gate" (đổi thành "Ký duyệt của nhân viên").
    - `pb1/pb1-rules.ts`: nhãn "Ký duyệt và thực hiện hợp nhất", "Chuyển sang chặn lừa đảo", giữ "Tiếp tục"; lý do khóa bằng lời thường. `case/ApprovalBar.tsx` (`buildOptions`) còn lý do dạng `ERR_POLICY_BLOCKED: …`: sửa để lý do hiển thị là câu thường (mã để ở trường riêng nếu cần) và cập nhật mọi nơi dùng ở PB2, PB3, PB4 cùng test.
    - Không đặt nút sát đáy ô phải (thẻ "Tóm tắt ticket" thu nhỏ che khoảng 165×40px góc dưới phải).
  - **File chính:** `wizard/steps/pb1/CaseSummaryStep.tsx`, `PolicyApprovalStep.tsx`, `pb1-rules.ts`, `StepNotice.tsx`, `RejectConfirmModal.tsx`; mới `pb1/pb1-summary.ts` (thuần: `buildMatchVerdict`, `buildCheckItems`, `buildCustomerGuidance`, `bankTokenLabel`, `describeDevice`); `case/playbooks/ConsolidationView.tsx` (phần `WalletComparePanel`), `case/PolicyCard.tsx`, `case/DecisionBriefCard.tsx` (chế độ `compact`), `case/ApprovalBar.tsx`.
  - **Test:** sửa `tests/client-pb1-steps.test.ts` cho khớp chữ mới; thêm test thuần cho `buildMatchVerdict`, `buildCheckItems`, `buildCustomerGuidance`, `bankTokenLabel`; mở rộng `tests/client-copy-guard.test.ts` sang các file vừa sửa (phần `HandoffLauncherPanel` để Task 8). Chạy typecheck, lint, vitest.
  - **Demo:** vào "Hợp nhất ví" với `duplicate-clean`, `duplicate-paylater-blocker`, `duplicate-ato-scam`: ở 1366×650 và 1920×950 cả hai màn không làm trang cuộn; màn 1 có độ khớp ở trên, hai ví bên dưới, cột phải có tin nhắn cho khách; màn 2 có khuyến nghị dễ hiểu và hướng dẫn gửi khách chi tiết; xem ảnh chụp bằng bộ đo Edge headless.
- [ ] **Task 8: PB1 màn 3 và 4** (Cỡ M). Gom hai màn còn lại của "Hợp nhất ví" về một khung nhìn, chữ thuần Việt, Audit log đọc được bởi nhân viên hành chính.
  - **Mục tiêu:** màn 3 (thực hiện và khách xác thực) và màn 4 (kết quả) dùng `StepGrid 6:4`, không làm trang cuộn từ `desk`; không còn chữ kỹ thuật (Pha 2, TTL, Expire Now, Face/NFC GIẢ LẬP DEMO, mã trạng thái thô).
  - **Cách làm, màn 3 (`wizard/steps/pb1/SagaHandoffStep.tsx`, 6:4):**
    - Ô trái: "Tiến độ thực hiện" (`SagaProgressCard`), thông báo trạng thái (chưa chạy, đang chạy tuần tự, chờ khách, hết hạn, hoàn tất, bị từ chối) viết lại bằng lời thường, và khối hoàn nguyên `RollbackCard` bằng lời thường: nguyên nhân (qua `explainFailure` hoặc `explainErrorCode`), đã hoàn lại những gì, việc nên làm, có liên kết sang "Tasks & Audit log".
    - Ô phải: "Khách xác thực SĐT mới" (`HandoffLauncherPanel` trong `case/playbooks/ConsolidationView.tsx`, rút gọn): đếm ngược hiệu lực, trạng thái xác thực (OTP, khuôn mặt), nút mở màn hình khách, sao chép liên kết, nút "Mô phỏng hết hạn" kèm một câu giải thích. Bỏ các chữ "Face/NFC GIẢ LẬP DEMO", "Expire Now", "TTL", "Customer Handoff Portal".
    - Giữ guard thoát khi Saga đang chạy và cổng nút "Tiếp tục" (`resolveSagaGate`, `pb1-rules.ts`).
  - **Cách làm, màn 4 (`wizard/steps/pb1/FinalResultStep.tsx`, 6:4):**
    - Ô trái: kết quả hợp nhất (ví nguồn và ví đích với trạng thái bằng nhãn thuần Việt, số tiền chuyển, liên kết ngân hàng đã hủy, bút toán, trạng thái khách xác thực); bỏ chữ "Pha 2" và mã trạng thái thô.
    - Ô phải: `ActivityLog` ("Audit log") cuộn trong khung kèm một câu về tính toàn vẹn. Giữ nút "Hoàn tất & Về Trang chủ".
  - **Cách làm, chữ phía khách:** `handoff/CustomerHandoffModal.tsx`, `CustomerHandoffPage.tsx`, `HandoffVerificationPanel.tsx`: bỏ "Face/NFC GIẢ LẬP DEMO", "TTL", "Expire Now" thành lời thường; chỉ đổi chữ, không đổi bố cục. `lib/api-error.ts`: các thông báo lỗi liên quan khách xác thực bằng lời thường.
  - **File chính:** `pb1/SagaHandoffStep.tsx`, `pb1/FinalResultStep.tsx`, `pb1/pb1-rules.ts`, `case/playbooks/ConsolidationView.tsx` (`HandoffLauncherPanel`), `handoff/*`.
  - **Test:** sửa `tests/client-pb1-steps.test.ts` (cổng bước, tóm tắt hoàn nguyên); mở rộng copy guard sang `wizard/steps/pb1` (toàn thư mục) và `handoff/`; chạy typecheck, lint, vitest.
  - **Demo:** kịch bản `saga-rollback-fault` hiện giải thích hoàn nguyên dễ hiểu ở màn 3; kịch bản gộp ví sạch đi qua bước khách xác thực rồi tới màn kết quả với Audit log bằng câu; cả hai màn không làm trang cuộn ở 1366×650 và 1920×950.
- [ ] **Task 9: PB2 ba màn** (Cỡ L). Làm lại ba màn của "Tra soát giao dịch": bỏ thuật ngữ, bố cục gọn.
  - **Mục tiêu:** mỗi màn dùng `StepGrid 6:4`, không làm trang cuộn từ `desk`; không còn TIMEOUT_68, RETRY_SETTLEMENT, Idempotency-Key, NOT_FOUND_IN_LEDGER trong chữ hiển thị.
  - **Cách làm, màn 1 "Quét ảnh bill (OCR)" (`wizard/steps/pb2/BillVisionStep.tsx`, 6:4):** trái là ảnh (chọn ảnh mẫu, tải lên, phóng to) và nút "Quét OCR"; phải là các ô cần xác nhận (mã giao dịch, số tiền) cùng ghi chú. `case/ocr/*` (`VisionOcrPanel`, `OcrConfirmForm`, `VisionResultCard`, `VisionHistoryList`, `ImageDropzone`, `SampleThumb`): chữ thuần Việt, giữ chữ "OCR", nhãn chế độ đọc (`OCR_MODE_LABELS`) bằng lời thường. Các file này dùng chung với PB4 nên sửa cẩn thận, không đổi hành vi.
  - **Cách làm, màn 2 "Đối chiếu 3 bên và duyệt" (`wizard/steps/pb2/ReconcileApprovalStep.tsx`, 6:4):** trái là ba ô đối chiếu (Ví, Ngân hàng NAPAS, Cửa hàng) với trạng thái bằng lời thường ("Đã trừ tiền ví", "Ngân hàng chưa phản hồi", "Cửa hàng chưa nhận được thông báo") và kết luận lớn ("Giao dịch không có thật" khi không có trong sổ cái); điểm bất thường hình ảnh chỉ là gợi ý phụ (`case/playbooks/ReconcileFakeBillView.tsx`). Phải là kết quả kiểm tra điều kiện, khuyến nghị, thẻ ký duyệt (`ApprovalPanel.tsx`). Không lặp lại tóm tắt.
  - **Cách làm, màn 3 "Kết quả" (`wizard/steps/pb2/SagaAuditStep.tsx`, 6:4):** trái là Tiến độ thực hiện và `OutcomeCard.tsx`; phải là `ActivityLog` ("Audit log").
  - **Cách làm, chữ:** `pb2/pb2-logic.ts`: `APPROVE_LABELS`, `CASE_TITLES`, `CASE_EFFECTS` bằng lời thường (bỏ TIMEOUT_68, RETRY_SETTLEMENT, Idempotency-Key); `ai/providers/fallback.provider.ts` ghi chú OCR cũ của bill đổi sang lời thường.
  - **File chính:** `wizard/steps/pb2/*`, `case/ocr/*`, `case/playbooks/ReconcileFakeBillView.tsx`, `lib/copy/*` nếu cần nhãn mới.
  - **Test:** sửa `tests/client-pb2-steps.test.ts`; copy guard mở rộng sang `wizard/steps/pb2` và `case/ocr`; chạy `tests/vision-ocr.test.ts`, `tests/http/vision-analyze.test.ts`, `tests/http/vision-confirm-pb2.test.ts` để chắc OCR không vỡ.
  - **Demo:** cả hai kịch bản (`fake-bill-napas-timeout` với bill giả và kẹt NAPAS) đi hết 3 màn không cuộn trang ở 1366×650, chữ không còn thuật ngữ.
- [ ] **Task 10: PB3 tên ví (dữ liệu)** (Cỡ M). Kết quả truy vết có tên chủ ví, che theo vai trò; đồ thị hiện tên thay mã.
  - **Mục tiêu:** nhân viên đọc được "Ví của Trần T\*\* B" thay vì `ACC-MULE-F1`; HTKH (Tier 1) thấy tên đã che, Risk Ops (Tier 2) thấy đủ và việc xem được ghi `PII_UNMASKED_VIEW` như hiện nay. Tên không được đưa vào dữ kiện gửi AI (Zero-PII-to-LLM).
  - **Cách làm, hợp đồng dùng chung:** `shared/types/fintech.ts` thêm `MoneyTrailWallet { account_id, holder_name, phone }` và `MoneyTrailGraph.wallets?` (tùy chọn). `shared/types/rbac.ts` thêm `PiiMaskConfig.maskHolderName` (Tier 1 và khách: che; Tier 2: không). Cập nhật `shared/mocks/ui-fixtures.ts`.
  - **Cách làm, server:** `server/finql/pii-masker.ts` thêm `maskHolderName` (giữ họ, các tên còn lại chỉ giữ chữ cái đầu cộng `**`, ví dụ "Nguyễn V** A**"); `applyRbacPiiMask` xử lý khóa `holder_name`. `server/finql/scope-guard.ts` kiểm hậu đọc cả `wallets`. `server/adapter/sandbox/sandbox-adapter.ts` `traceMoneyTrail` nối `wallet_accounts` với `master_cifs` theo `session_id` (qua adapter, đúng quy tắc Zero-Invasion) và bỏ tài khoản nhạy cảm. Lưu tên gốc, che ở serializer (Mask-on-Read). Không thêm `holder_name` vào `briefFactsForLlm` trong `copilot-agent.ts`.
  - **Cách làm, client:** `case/playbooks/money-trail-model.ts` và `MoneyTrailGraphView.tsx`: nhãn nút là tên ví (đã che theo vai trò) cộng vai trò rút gọn ("Ví nạn nhân", "Ví nhận tầng 1") cộng 3 số cuối SĐT; mã ví chỉ nằm trong chi tiết.
  - **File chính:** `shared/types/fintech.ts`, `shared/types/rbac.ts`, `server/finql/pii-masker.ts`, `server/finql/scope-guard.ts`, `server/adapter/sandbox/sandbox-adapter.ts`, `case/playbooks/money-trail-model.ts`, `case/playbooks/MoneyTrailGraphView.tsx`, `shared/mocks/ui-fixtures.ts`.
  - **Test (bắt buộc):** `tests/finql-security.test.ts`, `tests/pii-and-zero-llm.test.ts`, `tests/sqlite-isolation-audit.test.ts`; thêm `tests/http/mask-on-read.test.ts` (Tier 1 che, Tier 2 đủ và có dòng `PII_UNMASKED_VIEW`), cập nhật `tests/shared-contract.test.ts`, unit test cho `maskHolderName`.
  - **Demo:** đồ thị PB3 hiện "Trần T\*\* B" ở Tier 1; chuyển sang Risk Ops thì hiện đủ tên và Audit log có dòng "xem thông tin không che".
- [ ] **Task 11: PB3 màn 1 và 2, và PB3 thành 4 màn** (Cỡ L). Biểu mẫu tiếp nhận do HTKH nhập, xác nhận ví trước khi hiện đồ thị, đồ thị thuần Việt kèm bản mô tả.
  - **Mục tiêu:** PB3 có 4 màn (Tiếp nhận báo lừa đảo, Truy vết dòng tiền, Xác nhận phong tỏa, Kết quả và Audit log). Màn 1 do HTKH nhập mô tả từ cuộc gọi hoặc yêu cầu khách gửi; màn 2 có mô tả chi tiết, bước xác nhận ví rồi mới hiện đồ thị kèm giải thích chi tiết.
  - **Cách làm, server:**
    - `GET /api/sandbox/wallets` (adapter `listWalletDirectory`): ví không nhạy cảm của phiên, luôn che tên và SĐT ở mức Tier 1 nên không cần `PII_UNMASKED_VIEW`; ví có chuyển tiền đi gần đây xếp trước; theo `session_id`.
    - `POST /api/runs/:runId/trace-confirm`: quyền mới `CONFIRM_TRACE_TARGET` cho cả hai vai trò trong `shared/permissions.ts`; chỉ nhận run PB3; ghi audit `TRACE_TARGET_CONFIRMED` một lần, gọi lại trả `deduplicated`; thêm `hasAuditActionForRun` ở `db/repositories/audit.repo.ts`; thêm nhãn câu cho mã audit mới ở `lib/copy/audit-sentences.ts`.
    - `POST /api/tickets`: che chuỗi từ 9 chữ số trở lên bằng `redactLongDigitRuns` trước khi gửi AI sinh truy vấn.
  - **Cách làm, client:**
    - `apiClient.createTicket`, `listWallets`, `confirmTraceTarget` (kèm mock). `workspace-context` thêm `createCase`, `confirmTraceTarget`, `clearActiveRun`. `navigation-context` thêm `startNewCase` (PHẢI bỏ chọn run đang mở, nếu không hiệu ứng "đi theo run đang mở" kéo wizard về ticket cũ). Shell cho PB3 hiện biểu mẫu khi chưa có ticket (thay vì "Chưa có hồ sơ để xử lý").
    - Bước PB3 (`navigation/playbook-steps.ts`): `scam-intake` (mới), `money-trail`, `freeze-scope`, `saga-incident` (giữ id cũ). `navigation/derive-initial-step.ts`: chưa xác nhận ví thì vào bước 0, đã xác nhận thì bước 1, chờ quyết định thì bước 2, đã thực hiện thì bước 3.
    - Màn 1 (`pb3/IntakeStep.tsx` và `pb3-intake.ts` thuần): chưa có ticket thì hiện biểu mẫu (kênh tiếp nhận, ví nạn nhân chọn từ danh sách ví của phiên, số tiền khách báo mất, thời điểm, hình thức bị lừa, mô tả; `composeScamIntake` ghép tiêu đề và mô tả; cảnh báo nếu mô tả có từ 9 chữ số trở lên). Gửi xong thành bản tiếp nhận khóa ("Đã tiếp nhận lúc ..."), nút chính thành "Tiếp tục". Có ticket (từ kịch bản) thì điền sẵn và khóa; có nút "Tiếp nhận ticket mới". Thanh khẩn cấp một dòng thay `RunHeaderCard`: "Khẩn cấp: truy vết dòng tiền và chặn ví nhận tiền lừa đảo".
    - Màn 2 (`pb3/MoneyTrailStep.tsx`, 6:4): trái là "Mô tả sự việc" (nguyên văn HTKH nhập) và thẻ "Xác nhận ví cần truy vết" (tên đã che, 3 số cuối SĐT, mã ví, số tiền khách báo, khoảng thời gian) với nút "Xác nhận và hiện đồ thị"; sau khi xác nhận hiện đồ thị (`MoneyTrailGraphView.tsx`) với chú giải và nhãn thuần Việt. Phải là "Bản mô tả" do hàm thuần `describeMoneyTrail(model)` sinh và khối "Vì sao ví này bị đánh dấu nguy cơ cao".
  - **File chính:** `server/http/routes/sandbox.routes.ts`, `tickets.routes.ts`, `server/adapter/interface.ts`, `sandbox-adapter.ts`, `server/db/repositories/audit.repo.ts`, `shared/permissions.ts`, `lib/api-client.ts`, `context/workspace-context.tsx`, `navigation/*`, `wizard/StepWizardShell.tsx`, `wizard/steps/pb3/*`, `case/playbooks/money-trail-model.ts`, `MoneyTrailGraphView.tsx`.
  - **Test:** `tests/http/wallet-directory.test.ts` (không có ví nhạy cảm, tên che, đúng phiên), `tests/http/trace-confirm.test.ts` (quyền, sai playbook trả 409, idempotent, dòng audit), `tests/http/permission-matrix.test.ts`, `tests/client-pb3-intake.test.ts`, test `describeMoneyTrail`; sửa `tests/client-pb3-steps.test.ts` và `tests/client-navigation.test.ts` (4 bước, chọn bước mở đầu); chạy `tests/sqlite-isolation-audit.test.ts`.
  - **Demo:** từ ô "Chặn tiền lừa đảo" khi chưa có ticket: điền biểu mẫu, gửi, xác nhận ví, thấy đồ thị có tên ví kèm bản mô tả; mở từ kịch bản mẫu thì màn 1 điền sẵn và khóa; cả hai màn không làm trang cuộn ở 1366×650 và 1920×950.
- [ ] **Task 12: PB3 màn 3 và 4** (Cỡ M). Màn xác nhận phong tỏa và màn kết quả.
  - **Mục tiêu:** mục nguy hiểm đánh dấu đỏ; Tóm tắt và gợi ý của AI gồm giải thích và lời trấn an khách; nút "Từ chối" của Risk Ops màu đỏ; Audit log đọc được; cả hai màn không làm trang cuộn từ `desk`.
  - **Cách làm, màn 3 "Xác nhận phong tỏa" (`wizard/steps/pb3/FreezeScopeStep.tsx`, 6:4):**
    - Trái: "Ví sẽ bị khóa chiều tiền ra", mỗi ví một thẻ viền đỏ với cờ nguy hiểm màu đỏ (điểm nguy cơ cao, dùng chung thiết bị, nhận rồi chuyển tiếp rất nhanh; hàm thuần `buildDangerFlags`); bên dưới "Ví được bảo vệ" màu xanh (ví nạn nhân, tài khoản nhạy cảm).
    - Phải: "Tóm tắt và gợi ý của AI" (giải thích, lời trấn an khách, nút sao chép, huy hiệu AI từng phần) và thẻ xác nhận của Risk Ops với nút "Từ chối" dùng `Button variant="danger"` (đỏ đặc); nút chính ở thanh dưới giữ đỏ.
    - `FreezeGateCards.tsx` (`Tier2Prompt`, `RejectFreezeModal`, `NotFrozenCard`) đổi lời thường; HTKH thấy lời nhắc chuyển sang Risk Ops.
  - **Cách làm, màn 4 "Kết quả và Audit log" (`wizard/steps/pb3/SagaIncidentStep.tsx`, 6:4):** trái là kết quả (ví đã khóa theo tên, mã biên bản sự cố, ví nạn nhân không bị ảnh hưởng, nêu rõ có thể mở lại) và nút về ticket gốc nếu là ticket chuyển cấp; phải là Tiến độ thực hiện và `ActivityLog`. `FreezeOutcomeCard` bỏ `FROZEN_OUTBOUND` khỏi chữ.
  - **Cách làm, chữ:** `pb3/pb3-logic.ts`: nhãn như "Xác nhận khóa các ví này" thay "Kích hoạt Phong tỏa Khẩn cấp (Tier 2)".
  - **File chính:** `wizard/steps/pb3/FreezeScopeStep.tsx`, `FreezeGateCards.tsx`, `SagaIncidentStep.tsx`, `pb3-logic.ts`, `case/DecisionBriefCard.tsx`.
  - **Test:** sửa `tests/client-pb3-steps.test.ts`; thêm test `buildDangerFlags`; copy guard mở rộng `wizard/steps/pb3`.
  - **Demo:** màn 3 hiện ví nguy hiểm viền đỏ, nút "Từ chối" đỏ, khối AI có giải thích và lời trấn an khách; ký duyệt xong sang màn 4 thấy kết quả và Audit log bằng câu; xem ảnh chụp ở 1366×650 và 1920×950.
- [ ] **Task 13: PB4 dữ liệu giấy chứng tử** (Cỡ L). OCR giấy chứng tử đọc thêm họ tên, ngày sinh, CCCD, quê quán, nơi mất; server đối chiếu họ tên và CCCD với hồ sơ khách.
  - **Mục tiêu:** dữ liệu cho màn xác thực từng thông tin ở Task 14, đúng các bất biến (Mask-on-Read, Zero-PII-to-LLM, idempotency).
  - **Cách làm, hợp đồng dùng chung:** `shared/types/api.ts`: `DeathCertificateOcrFields` thêm tùy chọn `fullName`, `dateOfBirth`, `nationalId`, `hometown`, `placeOfDeath`; `RunDetailResponse.estateSubject?: { cifId, fullName, nationalId }`. Cập nhật `shared/mocks/ui-fixtures.ts`.
  - **Cách làm, server:**
    - `engine/vision-ocr.ts` (chuẩn hóa đầu ra mô hình, xác nhận, so khớp mẫu; mở rộng cơ chế "giữ nguyên giá trị che" của CCCD người thừa kế cho CCCD người mất), `engine/vision-payload.ts` (schema lưu), `engine/vision-service.ts` (lúc xác nhận so họ tên và CCCD với hồ sơ khách; sai lệch trả 409 `ERR_OCR_IDENTITY_MISMATCH` kèm tên trường).
    - Lời nhắc đọc giấy tờ và dữ liệu cố định của `ai/providers/fallback.provider.ts`, `ai/sample-registry.ts` (ground truth mới).
    - Adapter `getEstateSubject` và route chi tiết ticket trả `estateSubject` (CCCD che qua serializer).
  - **Cách làm, ảnh mẫu:** sửa `scripts/generate-sample-images.ps1` (thêm dòng "Ngày sinh" và "Quê quán"; GIỮ file UTF-8 có BOM), chạy `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generate-sample-images.ps1`, mở ảnh kiểm tra bằng mắt. Giá trị trên ảnh khớp từng ký tự với `sample-registry.ts`.
  - **Cách làm, giao diện tạm:** hiện các trường mới trong `case/ocr/OcrConfirmForm.tsx` (nhánh giấy chứng tử) để chạy thử đầu cuối; Task 14 làm lại. `lib/api-error.ts`: thông báo thường cho `ERR_OCR_IDENTITY_MISMATCH`.
  - **File chính:** `shared/types/api.ts`, `server/engine/vision-ocr.ts`, `vision-payload.ts`, `vision-service.ts`, `server/ai/providers/fallback.provider.ts`, `server/ai/sample-registry.ts`, `server/adapter/*`, `server/http/routes/tickets.routes.ts`, `scripts/generate-sample-images.ps1`, `public/samples/death-certificate-sample.png`, `case/ocr/OcrConfirmForm.tsx`, `lib/api-error.ts`.
  - **Test:** `tests/vision-ocr.test.ts`, `tests/sample-registry.test.ts`, `tests/sample-images.test.ts`, `tests/http/vision-analyze.test.ts`, `tests/http/vision-confirm-pb4.test.ts` (không khớp trả 409), `tests/shared-contract.test.ts`, `tests/pii-and-zero-llm.test.ts`, `tests/sqlite-isolation-audit.test.ts`.
  - **Demo:** chọn ảnh mẫu giấy chứng tử thì form hiện họ tên, ngày sinh, CCCD (che), quê quán, nơi mất; sửa họ tên sai rồi xác nhận thì bị từ chối kèm thông báo thường.
- [ ] **Task 14: PB4 màn 1, xác thực từng thông tin** (Cỡ M). Màn "Tiếp nhận và xác minh giấy chứng tử" cho nhập và quét, xác thực từng trường trong 7 trường.
  - **Mục tiêu:** nhân viên kiểm từng thông tin một (kể cả tên, quê quán) rồi mới xác nhận; họ tên và CCCD được đối chiếu với hồ sơ khách.
  - **Cách làm (`wizard/steps/pb4/IntakeStep.tsx`, 6:4):**
    - Trái: ảnh giấy chứng tử (phóng to được), chọn ảnh mẫu hoặc tải lên, nút "Quét OCR".
    - Phải: `pb4/DeathCertVerifyForm.tsx` (mới) gồm 7 dòng (họ tên, ngày sinh, CCCD, quê quán, ngày mất, nơi mất, mã hồ sơ), mỗi dòng có ô nhập hoặc sửa và nút "Đã kiểm tra"; họ tên và CCCD có thêm cột "Hồ sơ khách" với chip Khớp hoặc Không khớp. Hiện tiến độ "x/7". Nút "Xác nhận thông tin giấy chứng tử" chỉ bật khi đủ 7 dấu và không còn sai lệch. Sửa giá trị thì dấu "Đã kiểm tra" của dòng đó bị bỏ. OCR lỗi thì ô để trống để nhập tay.
    - Thuần `pb4/pb4-verify.ts`: `compareFullName` (bỏ dấu, hoa thường, khoảng trắng), `compareNationalId` (so được với dạng che `079******001`), `buildVerificationRows`, `allVerified`. Mở rộng `case/ocr/ocr-draft.ts` cho CCCD người mất.
    - `estate/EstateAlertBanner.tsx` rút thành một dòng ở đầu màn. Bảng nghĩa vụ và thông báo gia đình chuyển sang màn 2 (Task 15).
    - `pb4/pb4-step-state.ts` (`deriveIntakeState`): điều kiện tiếp tục là giấy chứng tử đã xác nhận và kết quả kiểm kê sẵn sàng.
  - **File chính:** `wizard/steps/pb4/IntakeStep.tsx`, `DeathCertVerifyForm.tsx`, `pb4-verify.ts`, `pb4-step-state.ts`, `case/ocr/ocr-draft.ts`, `case/ocr/VisionOcrPanel.tsx`, `case/estate/EstateAlertBanner.tsx`.
  - **Test:** thêm `tests/client-pb4-verify.test.ts`; sửa `tests/client-pb4-steps.test.ts`; copy guard mở rộng `wizard/steps/pb4/IntakeStep.tsx` và file mới.
  - **Demo:** quét ảnh mẫu, tích từng trường, họ tên và CCCD hiện "Khớp hồ sơ khách", nút xác nhận mở khi đủ 7; sửa họ tên sai thì hiện "Không khớp" và nút bị khóa; màn không làm trang cuộn ở 1366×650 và 1920×950.
- [ ] **Task 15: PB4 màn 2, 3, 4** (Cỡ L). Ba màn còn lại của "Thừa kế ví" gọn trong một khung nhìn, dùng tên giai đoạn nghiệp vụ và chữ thường.
  - **Mục tiêu:** "Tạm khóa ví để bảo vệ di sản" (màn 1 đến 2) và "Chi trả thừa kế" (màn 3 đến 4) không còn chữ "Pha", mã kỹ thuật (FROZEN_ESTATE_HOLD, SUSPENDED_ESTATE, CLOSED_ESTATE_SETTLED...) trong chữ hiển thị.
  - **Cách làm, màn 2 "Tạm khóa ví và thông báo gia đình" (`wizard/steps/pb4/HoldStep.tsx`, 6:4):** trái là "Kiểm kê tài sản và nghĩa vụ" (bảng 4 nhóm cộng Di sản ròng dự kiến: `estate/EstateObligationsTable.tsx`, `EstateAdvisoryCard.tsx`); phải là thẻ ký duyệt "Tạm khóa ví (có thể mở lại)", Tiến độ thực hiện, danh sách văn bản gửi gia đình (`OutboxList`, `OutboxCopyBar`, trạng thái "Đã gửi" hoặc "Chưa gửi").
  - **Cách làm, màn 3 "Thẩm định văn bản thừa kế" (`wizard/steps/pb4/NotaryStep.tsx`, 6:4):** trái là quét OCR và xác nhận văn bản công chứng (`NotarySamplePicker`, nhánh văn bản công chứng của `OcrConfirmForm`); phải là "Kiểm tra pháp lý" (`estate/EstateLegalPolicyCard.tsx`: niêm yết đủ 15 ngày theo Điều 59, tỷ lệ chia đủ 100% theo Điều 650–651, khấu trừ nợ không vượt di sản theo Điều 615, khoản tranh chấp giữ lại) hiện đạt hoặc không đạt; hộp chặn bằng lời thường.
  - **Cách làm, màn 4 "Duyệt chi trả và đóng ví" (`wizard/steps/pb4/SettleStep.tsx`, 6:4):** trái là quy trình duyệt hai người (HTKH trình, Hội sở ký; `estate/EstateApprovalFlow.tsx`) và tóm tắt chi trả (`EstateSettlementSummary.tsx`: Di sản ròng, khấu trừ, giữ lại, số tiền chi trả); phải là Tiến độ thực hiện và `ActivityLog`. Lời nhắc đổi vai trò bằng lời thường.
  - **Cách làm, chữ:** `pb4/pb4-step-state.ts`: nhãn (`SUBMIT_LABEL`, `SIGN_LABEL`, ...) và lý do bị khóa bằng lời thường; `RejectControl`, `DecisionFeedback` đổi chữ.
  - **File chính:** `wizard/steps/pb4/HoldStep.tsx`, `NotaryStep.tsx`, `SettleStep.tsx`, `pb4-step-state.ts`, `RejectControl.tsx`, `DecisionFeedback.tsx`, `case/estate/*`, `case/playbooks/EstateSettlementView.tsx`.
  - **Test:** sửa `tests/client-pb4-steps.test.ts`, `tests/policy-engine-estate.test.ts` nếu chữ đổi; copy guard mở rộng `case/estate/`, `wizard/steps/pb4/`.
  - **Demo:** đi hết 4 màn bằng hai kịch bản `estate-phase1-postmortem-fraud` và `estate-phase2-notarized-settle`; mỗi màn vừa một khung nhìn ở 1366×650 và 1920×950; không còn chữ "Pha" hay mã kỹ thuật.
- [ ] **Task 16: Rà soát cuối và tài liệu** (Cỡ M). Chốt chất lượng toàn bộ, dọn code thừa, đồng bộ tài liệu.
  - **Mục tiêu:** toàn bộ `src/client` qua copy guard; không còn code chết; tài liệu thiết kế khớp thực tế; toàn bộ kiểm tra xanh.
  - **Cách làm:**
    - Mở `tests/client-copy-guard.test.ts` quét toàn bộ `src/client`; xử lý hết ngoại lệ không có lý do.
    - Xóa thành phần và hàm không còn dùng (`RecentTicketsCard`, `OpsSummaryStrip`, các thẻ audit cũ, `PLAYBOOK_LABELS.tag` nếu không còn ai dùng); gộp `useNow` trùng ở `ConsolidationView.tsx` với `lib/use-now.ts`.
    - Đóng các lỗi còn mở ở mục 5: `lib/api-error.ts` còn chữ "run", "Sandbox"; câu trả lời của Trợ lý lấy từ server còn chữ kỹ thuật ở vài nhánh; `fallback.provider.ts` còn ghi chú OCR cũ.
    - Cập nhật `docs/ui-design-system.md`: độ rộng khung, bố cục từng màn, thành phần mới (Trang chủ 3:7 với "Ticket gần đây" và bỏ chuông thông báo, khung Tóm tắt ticket, màn Tasks & Audit log), bảng thuật ngữ; sửa quy tắc "không viết lại thẻ con".
    - Chạy `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
    - Đo tay ma trận cuối: Trang chủ và 4 quy trình, mọi màn, ở 1366×650 và 1920×950 không cuộn trang; hai vai trò (HTKH tuyến dưới và Risk Ops Hội sở); AI chế độ dự phòng (không có khóa); smoke 390×844 không tràn ngang; thử một lần với mô hình thật (Nova Lite) nếu có khóa.
    - Gỡ mọi file và tiến trình đo tạm (`vite.shot.config.ts`, Vite cổng 5199, API cổng 3100) nếu còn.
  - **File chính:** `tests/client-copy-guard.test.ts`, `docs/ui-design-system.md`, `docs/task_list_ui.md`, các file dọn dẹp nêu trên.
  - **Test:** toàn bộ bộ test xanh, trong đó có `tests/finql-security.test.ts`, `tests/pii-and-zero-llm.test.ts`, `tests/sqlite-isolation-audit.test.ts`, `tests/saga-rollback-ttl.test.ts`.
  - **Demo:** đi hết ma trận kiểm tra tay ở trên, không còn lỗi mở ở mục 5.
- [x] **Task 17: Màn hình Tasks & Audit log và cột tab dọc** (Cỡ M). Mở nguyên một màn hình riêng thay cho ngăn bên (`ProgressDrawer` 920px) khó nhìn.
  - **Mục tiêu:** bấm "Tasks & Audit log" từ ô chức năng, thao tác nhanh, Trợ lý hoặc quy trình thì ra một màn hình riêng, có cột tab dọc cố định như "Thao tác nhanh", có nút "Quay lại" về đúng chỗ cũ (nếu mở từ quy trình thì về đúng bước đang làm, dữ liệu đang nhập không mất).
  - **Cách làm:** dựng màn hình thành một lớp toàn màn hình (`fixed inset-0`) phủ lên màn hiện tại, màn bên dưới vẫn mount nguyên và đặt `inert`. Thêm `traceScreenOpen`, `openTraceScreen()`, `closeTraceScreen()` vào `navigation/navigation-context.tsx`; `App.tsx` vẽ lớp này. Mới `components/trace/TraceScreen.tsx` (đầu màn: nút "Quay lại", tiêu đề "Tasks & Audit log", chọn ticket đang xem, nút "Tải lại") và `trace/TraceSideTabs.tsx` (ba tab dọc "Sơ đồ truy vết", "Tasks (n)", "Audit log (n)", cùng kiểu thẻ với `hub/QuickActionsRail.tsx`, phím mũi tên lên/xuống, `aria-orientation="vertical"`). Tab "Tasks" và "Audit log" dùng lại `TraceTaskList` và `ActivityLog` ở khung rộng. "Mở bước liên quan" đóng màn rồi gọi `openRun(runId, stepId)`. Escape và "Quay lại" đóng màn và trả focus về nút đã mở. Chọn ticket ngay đầu màn thay cho nút "Chọn ticket" của trạng thái trống. Từ `desk` (≥1024px rộng, ≥560px cao) trang không cuộn, chỉ cuộn trong khung; dưới `desk` cột dọc thành hàng tab ngang và trang cuộn.
  - **File chính:** `trace/TraceScreen.tsx`, `trace/TraceSideTabs.tsx`, `trace/trace-screen-state.ts` (thuần), `navigation/navigation-context.tsx`, `App.tsx`, `views/HomeHubView.tsx`.
  - **Test:** `tests/client-trace-screen.test.ts` cho `trace-screen-state.ts` (nhãn tab kèm số, điều hướng phím lên/xuống, chọn nút theo thứ tự: nút đã chọn, rồi nút gặp sự cố, rồi nút "Đang ở đây"); mở rộng `tests/client-copy-guard.test.ts` sang file mới.
  - **Demo:** bấm "Tasks & Audit log" thì ra màn mới với tab dọc bên trái; quay lại thì về đúng Trang chủ hoặc đúng bước quy trình; đo Edge headless ở 1366×650, 1920×950, 1024×640 không cuộn trang.
- [x] **Task 18: Công tắc 3 chế độ trong "Sơ đồ truy vết"** (Cỡ M). Tách sơ đồ, tra cứu và cách đọc cộng diễn biến thành 3 chế độ riêng.
  - **Mục tiêu:** trong tab "Sơ đồ truy vết" có nhóm 3 nút (công tắc) ở giữa vùng nội dung: **Sơ đồ**, **Tra cứu**, **Cách đọc và diễn biến**. Mỗi lần chỉ hiện một chế độ.
  - **Cách làm:** mới `trace/TraceViewSwitch.tsx` (3 nút `role="tablist"`, phím ←/→, nút đang chọn nền `momo-pink-plus2` chữ trắng) và `trace/TraceLookup.tsx`. Tách `ProgressTracePanel` thành hook dữ liệu cộng các phần hiển thị riêng. Chế độ **Sơ đồ**: chip trạng thái và thời gian, ticket liên quan, sơ đồ lấp đầy chiều cao, chú giải; bấm nút chỉ chọn nút và hiện dải "Xem chi tiết ở Tra cứu". Chế độ **Tra cứu**: trái là danh sách nút (tìm theo tên hoặc ID, nút gặp sự cố xếp đầu), phải là chi tiết nút (`TraceNodeDetail`, kèm "Mở bước liên quan"). Chế độ **Cách đọc và diễn biến**: `TraceNarrative` thành hai cột từ `desk` ("Cách đọc sơ đồ này" và "Diễn biến"). Chọn nút dùng chung giữa 3 chế độ. "Chính giữa" là giữa vùng nội dung bên phải cột tab dọc.
  - **File chính:** `trace/TraceViewSwitch.tsx`, `trace/TraceLookup.tsx`, `trace/trace-lookup.ts` (thuần: lọc và sắp xếp danh sách), `trace/ProgressTracePanel.tsx`, `trace/TraceNarrative.tsx`.
  - **Test:** `tests/client-trace-lookup.test.ts` (lọc theo tên và ID không dấu, thứ tự nút lỗi trước, danh sách rỗng); test chọn nút dùng chung.
  - **Demo:** chuyển qua lại 3 chế độ bằng công tắc ở giữa; chụp ảnh ở 1366×650 và 1920×950, xem công tắc ở giữa và sơ đồ cuộn ngang trong khung, trang không cuộn.
- [x] **Task 19: Dọn ngăn cũ và tài liệu** (Cỡ S).
  - **Cách làm:** xóa `hub/ProgressDrawer.tsx`, các hằng độ rộng ngăn và prop `width` của `ui/Drawer.tsx` nếu không còn ai dùng, state `auditOpen` ở `HomeHubView.tsx`. Tab thứ ba "Tasks & Audit log" của Trợ lý (`copilot/CopilotFinqlPane.tsx`) và ngăn Trợ lý trong quy trình (`wizard/CopilotDrawer.tsx`) đổi thành thẻ nhỏ có nút "Mở màn hình Tasks & Audit log" (mở từ quy trình thì đóng ngăn, mở màn, quay lại về đúng bước). Cập nhật `docs/ui-design-system.md` §6 (Tasks & Audit log từ ngăn bên thành màn hình riêng) và file này (đánh dấu xong Task 17 đến 19).
  - **Test:** typecheck, lint, vitest, `npm run build` xanh; copy guard không còn ngoại lệ liên quan.
  - **Demo:** không còn ngăn bên nào cho Tasks & Audit log; mọi lối vào đều ra màn hình riêng.
- [x] **Task 20: Trang chủ đổi "Thao tác nhanh" thành "Ticket gần đây" (3:7) và bỏ chuông thông báo** (Cỡ S). Hiện thẳng danh sách ticket gần đây ở cột trái Trang chủ và gỡ nút chuông trên góc phải.
  - **Mục tiêu:** cột trái Trang chủ đổi từ "Thao tác nhanh" sang **"Ticket gần đây"**; nới tỷ lệ hai cột trên desktop từ `2:8` (`240px` / `1fr`) sang **`3:7`** (`minmax(0,3fr)` / `minmax(0,7fr)`); bỏ nút chuông thông báo và popover của chuông ở góc trên cùng bên phải (`HubHeader` chỉ giữ `AiStatusPill`).
  - **Cách làm:**
    - `views/HomeHubView.tsx`: đổi lưới `lg:grid-cols-[240px_minmax(0,1fr)]` thành `lg:grid-cols-[minmax(0,3fr)_minmax(0,7fr)]` (giữ `flex flex-col gap-3 lg:gap-4 desk:min-h-0 desk:flex-1 desk:grid-rows-[minmax(0,1fr)]`); thay `<QuickActionsRail />` bằng `<RecentTicketsPanel />` và bỏ state/ref chuông (`notificationsOpen`, `bellRef`, `<NotificationPopover />`).
    - Mới `hub/RecentTicketsPanel.tsx`: chuyển phần nội dung `NotificationContent` từ `NotificationPopover.tsx` vào thẻ `Card` có `flex flex-col desk:h-full desk:min-h-0` (tiêu đề `"Ticket gần đây"`, bộ đếm `N chờ duyệt` với `num-tabular`, nút tải lại, skeleton, `ErrorNotice`, cảnh báo dữ liệu cũ, trạng thái trống kèm nút `"Nạp ticket mẫu"`, danh sách `TicketRow` cuộn bên trong `min-h-0 flex-1 overflow-y-auto`, và nút `"Xem tất cả N ticket"`).
    - `hub/HubHeader.tsx`: bỏ `BellButton`, biểu tượng `Bell`, và các prop `waitingCount`, `bellRef`, `bellExpanded`, `onBellClick`; góc trên phải chỉ giữ chip trạng thái AI (`AiStatusPill`).
    - Xóa `hub/QuickActionsRail.tsx` và `hub/NotificationPopover.tsx`. Giữ nguyên `ui/Popover.tsx`, `ui/popover-position.ts` (không sửa `ui/` theo Khóa giao diện) và giữ export `QUICK_ACTION_LABELS` trong `lib/copy/terms.ts` (vẫn được `ScanChooserSheet.tsx`, `tour-steps.ts`, `tests/client-hub-search.test.ts` sử dụng). Giữ `ScanChooserSheet` / kiểm tra `hub/tour-steps.ts` nếu có tham chiếu tới nút hoặc cột cũ.
  - **File chính:** `views/HomeHubView.tsx`, `hub/HubHeader.tsx`, mới `hub/RecentTicketsPanel.tsx`; xóa `hub/QuickActionsRail.tsx`, `hub/NotificationPopover.tsx`; cập nhật `SCAN_TARGETS` trong `tests/client-copy-guard.test.ts` (và `hub/tour-steps.ts` nếu cần).
  - **Test:** `npx vitest run tests/client-hub-search.test.ts tests/client-copy-guard.test.ts tests/client-navigation.test.ts tests/client-plain-language.test.ts`, `npm run typecheck`, `npm run lint`.
  - **Demo:** Trang chủ từ `desk` hiển thị 2 cột tỷ lệ `3:7` ("Ticket gần đây" bên trái cuộn trong khung, lưới `4×2` bên phải), không còn chuông ở góc trên phải, trang không cuộn ở `1366×650`, `1920×950`, `1024×640`, và không tràn ngang ở `390×844`.

Thứ tự thực hiện đầy đủ (kèm lý do và điều kiện chạy song song) nằm ở mục 8.

## 5. Lỗi

### Đã sửa

| Lỗi                                                                                      | Nguyên nhân                                                                                                                    | Cách sửa                                                                                    | Đã xác minh                                                                                          |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| PB3 màn "Xác nhận phong tỏa" làm cả trang cuộn ở 1366×650 (trang cao 843px so với 650px) | Các `span.sr-only` (position absolute) trong vùng cuộn của wizard lấy cả trang làm khối chứa nên đẩy chiều cao trang lên 193px | Thêm `desk:relative` vào vùng cuộn trong `src/client/components/wizard/StepWizardShell.tsx` | Quét lại toàn bộ 4 quy trình, Trợ lý và Tôi ở 1366×650 và 1920×950: không còn màn nào làm trang cuộn |
| Tràn ngang ở 390px (PB4 màn 1, ghi nhận ở Task 2)                                        | Không còn tái hiện                                                                                                             | Không cần sửa                                                                               | Quét 390×844 và 768×900: không có tràn ngang, không có lỗi console                                   |

### Còn mở (đã biết, chưa sửa)

| #   | Lỗi hoặc rủi ro                                                                                                                                                                                                                                    | Mức                   | Xử lý ở                                                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------------------- |
| 1   | Màn quy trình cũ (PB1 đến PB4) vẫn còn chữ kỹ thuật: `RollbackCard`, "Pha 2" ở `FinalResultStep`, `FROZEN_OUTBOUND` ở `FreezeOutcomeCard`, "Ký duyệt & Chạy Saga", "Kích hoạt Phong tỏa Khẩn cấp (Tier 2)", "Ký duyệt Phong tỏa Pha 1" ở nút chính | Cao (yêu cầu cốt lõi) | Task 7 đến 15                                                  |
| 2   | Các màn quy trình cũ chưa dùng `StepGrid`: vừa một màn hình chỉ nhờ cuộn bên trong thân, chưa gọn theo tỷ lệ 6:4                                                                                                                                   | Cao                   | Task 7 đến 15                                                  |
| 3   | `ApprovalBar.tsx` còn lý do khóa dạng `ERR_POLICY_BLOCKED: …`                                                                                                                                                                                      | Trung bình            | Task 7 (rồi 9, 12, 15)                                         |
| 4   | `lib/api-error.ts` còn chữ cũ ("run", "Sandbox") trong thông báo lỗi                                                                                                                                                                               | Thấp                  | Task 16                                                        |
| 5   | `fallback.provider.ts` còn ghi chú OCR cũ trong dữ liệu mẫu                                                                                                                                                                                        | Thấp                  | Task 9 và 13                                                   |
| 6   | Thẻ "Tóm tắt ticket" thu nhỏ che khoảng 165×40px góc dưới phải ô phải; các task sau không được đặt nút sát đáy ô đó                                                                                                                                | Thấp                  | Ghi nhớ khi làm Task 7 đến 15                                  |
| 7   | `useNow` bị trùng ở `ConsolidationView.tsx` và `lib/use-now.ts`                                                                                                                                                                                    | Thấp                  | Task 16                                                        |
| 8   | Sơ đồ truy vết: PB4 giai đoạn chi trả chưa tách nhóm riêng; sơ đồ dài phải cuộn ngang (đã có gợi ý và nút "Về đầu")                                                                                                                                | Thấp                  | Tùy chọn                                                       |
| 9   | Ticket cũ trong DB giữ bản tóm tắt cũ (chữ kỹ thuật) tới khi tổng hợp lại                                                                                                                                                                          | Thấp                  | Không cần sửa (đặt lại dữ liệu thử nghiệm)                     |
| 10  | Chưa thử với mô hình thật (Nova Lite): mỗi ticket PB1 gọi AI 2 lần, PB3 gọi 3 lần song song (trước là 1 lần); huy hiệu AI từng phần mới được kiểm bằng test dữ liệu                                                                                | Trung bình            | Thử một lần khi có khóa AI trước khi nộp                       |
| 11  | `tests/http/copilot-finql.test.ts` (đòi trả 202 dưới 200ms) thỉnh thoảng đỏ khi máy bận hoặc chạy song song; chạy riêng thì xanh                                                                                                                   | Thấp                  | Không sửa vì là bất biến hợp đồng (AGENTS.md); chạy lại khi đỏ |
| 12  | `tests/http/rate-limit.test.ts` từng hết 5 giây khi chạy cả bộ; Task 3 đã nâng thời gian chờ riêng test này lên 30 giây                                                                                                                            | Thấp                  | Đã giảm thiểu                                                  |
| 13  | Câu trả lời của Trợ lý lấy từ server có thể còn chữ kỹ thuật ở vài nhánh (Task 6 đã sửa phần mẫu và tiến trình)                                                                                                                                    | Thấp                  | Kiểm lại ở Task 16                                             |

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

## 8. Thứ tự thực hiện

Chạy tuần tự, mỗi lần một task, vì các task cùng sửa nhiều file dùng chung (`navigation-context.tsx`, `ui-fixtures.ts`, `lib/copy/*`, `case/ocr/*`, `tests/client-copy-guard.test.ts`).

| Thứ tự | Task                                                                 | Vì sao ở vị trí này                                                                                            | Cần xong trước |
| ------ | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------- |
| 1      | Task 17: Màn hình Tasks & Audit log (`[x]` đã xong)                  | Sửa `navigation-context.tsx`, phải xong trước Task 11 (cùng file); không phụ thuộc quy trình                   | Không          |
| 2      | Task 18: Công tắc 3 chế độ (`[x]` đã xong)                           | Dựng trên khung màn hình của Task 17                                                                           | 17             |
| 3      | Task 19: Dọn ngăn cũ và tài liệu (`[x]` đã xong)                     | Chỉ xóa `ProgressDrawer` và đổi tab Trợ lý khi màn mới đã chạy                                                 | 17, 18         |
| 4      | Task 20: Trang chủ 3:7 ("Ticket gần đây", bỏ chuông) (`[x]` đã xong) | Cùng đụng `HomeHubView.tsx` như Task 19, làm liền sau để đo Edge cả Trang chủ mới + `TraceScreen` ở cuối Giờ 1 | 19             |
| 5      | Task 7: PB1 màn 1 và 2                                               | Sửa `ApprovalBar.tsx` dùng chung cho PB2 đến PB4 nên làm sớm                                                   | 2, 3, 6        |
| 6      | Task 8: PB1 màn 3 và 4                                               | Cùng quy trình, dùng lại khối vừa làm                                                                          | 7              |
| 7      | Task 9: PB2 ba màn                                                   | Làm lại `case/ocr/*` (dùng chung với PB4) trước khi PB4 chạm vào                                               | 7              |
| 8      | Task 10: PB3 tên ví (dữ liệu)                                        | Phần server và shared, cần cho Task 11                                                                         | 6              |
| 9      | Task 11: PB3 màn 1 và 2                                              | Thêm bước thứ tư cho PB3, `startNewCase`; cùng file điều hướng với Task 17                                     | 10, 17         |
| 10     | Task 12: PB3 màn 3 và 4                                              | Dùng khối AI và thẻ nguy hiểm sau khi có màn truy vết                                                          | 11             |
| 11     | Task 13: PB4 dữ liệu giấy chứng tử                                   | Server, shared, ảnh mẫu; dùng chung `case/ocr/*` với Task 9                                                    | 9              |
| 12     | Task 14: PB4 màn 1                                                   | Giao diện xác thực từng trường                                                                                 | 13             |
| 13     | Task 15: PB4 màn 2 đến 4                                             | Ba màn còn lại của PB4                                                                                         | 14             |
| 14     | Task 16: Rà soát cuối                                                | Quét toàn bộ, dọn dẹp, tài liệu, build                                                                         | Tất cả         |
| 15     | Task 21: FinQL Console giải thích kết quả (`[x]` đã xong)            | Độc lập, ưu tiên thấp nhất nên đặt cuối bảng; đã làm sớm theo yêu cầu, Task 16 rà lại                          | 17             |

Chạy song song (chỉ khi cần nhanh): Task 10 và 13 thuần server và shared, có thể chạy cùng các task giao diện PB1, PB2 miễn là không task nào khác đang sửa `ui-fixtures.ts`, `tests/shared-contract.test.ts` hoặc `lib/api-error.ts` cùng lúc.

Sau mỗi task:

1. `npm run typecheck`, `npm run lint`, `npx vitest run` xanh.
2. Đo bố cục (mục 9.7): từ 1024px rộng và 560px cao trang không cuộn.
3. Đánh dấu `[x]` ở mục 2 hoặc 4, cập nhật bảng mục 1, ghi lỗi mới vào mục 5.
4. Ghi Progress log trong `.kiro/specs/05-ops-ui-overhaul/plan.md`.
5. Nên commit riêng từng task để quay lại được khi mô hình làm lệch giao diện.

## 9. Hướng dẫn prompt giữ giao diện đẹp (dùng khi giao việc cho mô hình khác)

Mục tiêu: mô hình nào cũng làm ra giao diện cùng phong cách MoMo hiện có, không tự phát minh màu, bo góc, cỡ chữ hay bố cục. Cách làm là đưa cho mô hình đúng ngữ cảnh, một khối luật cố định, một file mẫu để bắt chước và một vòng kiểm tra đo được.

### 9.1 Nguyên tắc

- Một prompt một task, không gộp. Task càng nhỏ, mô hình càng ít sáng tạo lệch.
- Luôn đính kèm file mẫu để bắt chước (mục 9.3). Mô hình bắt chước file có sẵn tốt hơn là làm theo mô tả chữ.
- Luôn đo bằng trình duyệt và xem ảnh chụp trước khi nhận kết quả. Test không bắt được lỗi bố cục.
- Luật giao diện nằm ở khối "Khóa giao diện" (mục 9.2). Dán nguyên văn vào đầu mọi prompt, không rút gọn.
- Cấm "làm đẹp thêm". Chỉ làm đúng task.

### 9.2 Khối "Khóa giao diện" (dán nguyên văn vào đầu mọi prompt)

```
KHÓA GIAO DIỆN (bắt buộc, không thương lượng)
1. Màu: chỉ dùng token Tailwind của dự án (bg-canvas, bg-surface, bg-subtle, border-line, border-line-strong,
   text-ink, text-ink-secondary, text-ink-muted, momo-pink-plus2/hover/plus1/minus1/minus2,
   success-*, warning-*, danger-*, info-* với hậu tố -text/-solid/-bg/-border). Cấm mã màu thô (#xxxxxx) trong className.
   Ngoại lệ duy nhất: màu trong thuộc tính SVG, lấy từ hằng đã có sẵn trong file.
2. Thành phần: chỉ dùng thứ có sẵn trong src/client/components/ui (Card, Button, Pill, IconTile, InteractiveCard,
   Modal, BottomSheet, Drawer, Popover) và biểu tượng lucide-react. Không thêm thư viện, không thêm file CSS,
   không style={{...}} (trừ hình học SVG). Không sửa thành phần trong ui/.
3. Bo góc: rounded-squircle (12), rounded-tile (14), rounded-card (16), rounded-modal (20), rounded-full cho chip và công tắc.
   Đổ bóng: shadow-card cho thẻ, shadow-cta cho nút chính. Không tự đặt giá trị mới.
4. Chữ: type-h2, type-card-label, type-body, type-caption, type-micro. Số tiền và bộ đếm dùng num-tabular.
   ID và mã dùng font-mono. Trong thẻ gọn dùng chữ 12 đến 13px. Tối đa hai độ đậm trong một thẻ.
5. Khoảng cách: gap-2 hoặc gap-3, padding thẻ p-3 hoặc p-4. Không dùng giá trị lạ (ví dụ p-7, gap-5) khi chưa nơi nào trong repo dùng.
6. Bố cục: từ biến thể desk (>=1024px rộng, >=560px cao) trang KHÔNG cuộn. Dùng desk-fit, StepGrid/StepPane
   (components/layout/StepLayout.tsx) hoặc grid kèm min-h-0 và overflow-y-auto trong từng ô. Dùng dvh, cấm h-screen và 100vh.
   Dưới desk xếp dọc và trang cuộn bình thường. Không đặt nút sát góc dưới phải ô phải (thẻ "Tóm tắt ticket" thu nhỏ che chỗ đó).
7. Chữ hiển thị: tiếng Việt thường theo bảng thuật ngữ trong .kiro/specs/05-ops-ui-overhaul/plan.md mục 2. GIỮ NGUYÊN các chữ
   ticket, Tasks, Audit log, OCR, FinQL Console, Nova Lite. Không dùng từ cấm (tests/helpers/banned-terms.ts). Không emoji.
   Chữ mới đặt trong src/client/lib/copy/, không rải chuỗi.
8. Trạng thái: mọi màn có đủ đang tải (Skeleton), trống, lỗi (ErrorNotice), bị khóa quyền (nêu lý do), chữ dài
   (truncate, hoặc break-all cho ID), nút bị vô hiệu.
9. Trợ năng: aria-label tiếng Việt, role tab/tablist đúng kèm phím mũi tên, giữ vòng focus có sẵn, tôn trọng prefers-reduced-motion.
10. Phạm vi: chỉ sửa đúng file trong danh sách được giao. Không format lại file khác, không đổi tên hay di chuyển file ngoài danh sách.
```

### 9.3 File mẫu để bắt chước (đính kèm theo nhu cầu)

| Cần làm                                                            | Bắt chước file                                                                  |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Thẻ nội dung, tiêu đề thẻ                                          | `components/case/DecisionBriefCard.tsx`, `components/ui/Card.tsx`               |
| Cột tab dọc bên trái                                               | `components/trace/TraceSideTabs.tsx` (`hub/QuickActionsRail.tsx` bỏ ở Task 20)  |
| Tab dạng viên thuốc                                                | `components/copilot/CopilotFinqlPane.tsx`                                       |
| Thanh đầu trang                                                    | `components/hub/HubHeader.tsx`                                                  |
| Popup neo dưới nút                                                 | `components/ui/Popover.tsx` (`hub/NotificationPopover.tsx` bỏ ở Task 20)        |
| Hộp thoại giữa màn                                                 | `components/wizard/CaseBriefDock.tsx`, `components/ui/Modal.tsx`                |
| Chia ô 6:4, ô cuộn riêng                                           | `components/layout/StepLayout.tsx`                                              |
| Chip trạng thái                                                    | `components/ui/Pill.tsx` (tone: brand, success, warning, danger, info, neutral) |
| Biểu tượng trong ô                                                 | `components/ui/IconTile.tsx`                                                    |
| Sơ đồ SVG                                                          | `components/trace/TraceDiagram.tsx`                                             |
| Danh sách câu (Audit log)                                          | `components/case/ActivityLog.tsx`                                               |
| Nút (primary, danger, secondary-brand, outline, back, ghost, exit) | `components/ui/Button.tsx`                                                      |

### 9.4 Công thức nhanh (sao chép, đừng sáng tạo)

- Tab viên thuốc: cao `h-8`, `rounded-full px-3.5 text-[13px]`; đang chọn `bg-momo-pink-minus2 font-semibold text-momo-pink-plus2`; chưa chọn `font-medium text-ink-muted hover:bg-subtle hover:text-ink`.
- Công tắc 3 nút ở giữa (Task 18): khung `inline-flex items-center gap-1 rounded-full border border-line bg-surface p-1 shadow-card`; mỗi nút `h-9 rounded-full px-4 text-[13px] transition-momo`; đang chọn `bg-momo-pink-plus2 font-bold text-white shadow-cta`; chưa chọn `font-semibold text-ink-secondary hover:bg-momo-pink-minus2 hover:text-momo-pink-plus2`.
- Hàng danh sách trong thẻ: `rounded-xl border border-line bg-subtle px-3 py-2`.
- Tiêu đề thẻ: `type-card-label text-ink`; chú thích: `type-caption text-ink-muted`.
- Nút từ chối của Risk Ops (PB3): `Button variant="danger"`. Nút chính trên thanh dưới: `variant="primary"` (đỏ chỉ khi `tone: 'danger'`).
- Màn có hai ô: `StepGrid cols="6:4"` với `StepPane` cho mỗi ô; ô nào dài thì cuộn trong ô.

### 9.5 Điều cấm (hay gặp ở mô hình khác)

- Đổi màu chủ đạo, thêm gradient hoặc màu mới; dùng `bg-white`, `text-gray-*`, `text-black` thay cho token.
- Thêm thư viện sơ đồ, UI, animation; thêm CSS rời; dùng `style={{...}}` cho bố cục.
- Dùng `h-screen`, `min-h-screen` mới, `100vh`; làm trang cuộn dọc ở desktop.
- Bọc thêm lớp div làm mất `min-h-0` nên ô không cuộn riêng được.
- Viết lại thành phần dùng chung trong `ui/` hoặc file ngoài danh sách.
- Dùng `any`, `catch {}` rỗng, chuỗi chữ rải rác thay vì `lib/copy`.
- Thêm từ cấm (PB1, Playbook, Saga, Hash-chain, Policy-as-Code, Tier 1/2, TTL, ATO, Rollback...) hoặc dịch lại các chữ phải giữ nguyên (ticket, Tasks, Audit log, OCR, FinQL Console, Nova Lite).

### 9.6 Mẫu prompt cho một task

```
[Dán nguyên văn khối "KHÓA GIAO DIỆN" ở mục 9.2]

MỤC TIÊU: <một hai câu, ví dụ: Task 18, tách tab "Sơ đồ truy vết" thành 3 chế độ chuyển bằng công tắc ở giữa>
ĐỌC TRƯỚC (bắt buộc): AGENTS.md; .kiro/specs/05-ops-ui-overhaul/plan.md (mục 0, 1, 2 và phần Task <N>);
  docs/task_list_ui.md mục 9; docs/ui-design-system.md mục 0 (token).
FILE MẪU ĐỂ BẮT CHƯỚC (làm theo file có sẵn): <chọn từ bảng 9.3>
ẢNH CHUẨN: <đính kèm ảnh chụp màn hiện tại hoặc ảnh phác bố cục>
PHẠM VI FILE: chỉ sửa <danh sách>. Tạo mới: <danh sách>. Không sửa file khác.
BỐ CỤC: <phác ASCII và kích thước, ví dụ cột tab 240px, vùng nội dung còn lại, công tắc căn giữa vùng nội dung>
TIÊU CHÍ NGHIỆM THU (đo được):
  - Từ desk (>=1024x560) trang không cuộn, ô dài cuộn trong ô; đo ở 1366x650, 1920x950, 1024x640.
  - Dưới desk xếp dọc, không tràn ngang ở 390x844.
  - Không mã màu thô, không từ cấm; tests/client-copy-guard.test.ts xanh.
  - Đủ trạng thái đang tải, trống, lỗi, bị khóa.
KIỂM TRA BẮT BUỘC: npm run typecheck; npm run lint; npx vitest run; đo bố cục bằng trình duyệt headless và xem ảnh chụp.
TRẢ VỀ: danh sách file đã đổi, kết quả từng lệnh, đường dẫn ảnh chụp, điều chưa làm hoặc không chắc.
```

### 9.7 Vòng kiểm tra sau khi mô hình trả kết quả

1. Phạm vi: `git diff --stat`. Chỉ được có file trong danh sách; thấy file lạ thì yêu cầu hoàn lại.
2. Lệnh: `npm run typecheck; npm run lint; npx vitest run`.
3. Quét luật giao diện (so số lượng trước và sau khi giao việc, số không được tăng; một số chỗ hiện có là ngoại lệ hợp lệ như hằng màu SVG):

```powershell
$f = (Get-ChildItem src\client -Recurse -Include *.tsx).FullName
Select-String -Path $f -Pattern '(bg|text|border|ring|from|to)-\[#'      # màu thô
Select-String -Path $f -Pattern 'style=\{\{'                             # style nội tuyến
Select-String -Path $f -Pattern 'h-screen|min-h-screen|100vh'            # chiều cao theo vh
Select-String -Path $f -Pattern ':\s*any\b|as any'                       # any
```

4. Đo bố cục và xem ảnh. Màn tĩnh, không cần cài thêm gì (Edge có sẵn trên Windows; chạy `npm run dev` trước):

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new --disable-gpu --hide-scrollbars `
  --window-size=1366,650 --virtual-time-budget=6000 --screenshot="$env:TEMP\home-1366.png" http://localhost:5173
```

Màn cần thao tác (mở quy trình, bấm tab): dùng bộ đo bằng `puppeteer-core` ở `C:\Users\Admin\AppData\Local\Temp\cd-shot` (mô tả ở `.kiro/specs/05-ops-ui-overhaul/plan.md` mục 0.1). Bộ này cần Vite cổng 5199 và API cổng 3100 chạy riêng để không đụng server dev của bạn; file `vite.shot.config.ts` tạm ở gốc repo (xóa sau khi đo) gồm:

```ts
import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config";
export default mergeConfig(
  base,
  defineConfig({
    server: {
      port: 5199,
      strictPort: true,
      proxy: {
        "/api": { target: "http://localhost:3100", changeOrigin: true },
      },
    },
  }),
);
```

Chạy API: `$env:PORT='3100'; $env:SQLITE_DB_PATH="$env:TEMP\cd-shot\test.db"; $env:AI_PROVIDER='fallback'; npx tsx watch src/server/index.ts`; chạy Vite: `npx vite --config vite.shot.config.ts`. 5. So ảnh kết quả với ảnh chuẩn: cùng màu, bo góc, cỡ chữ, khoảng cách; không có thanh cuộn của trang; không chữ cắt cụt vô nghĩa; công tắc ở giữa vùng nội dung. 6. Lưu ảnh chuẩn: sau mỗi task đạt, lưu ảnh 1366×650 và 1920×950 của màn vừa làm vào một thư mục ngoài Git (ví dụ `%USERPROFILE%\Pictures\ui-baseline\task-<N>\`) hoặc `docs/ui-baseline/` nếu muốn theo dõi bằng Git. Dùng làm "ẢNH CHUẨN" cho prompt sau.

### 9.8 Khi giao diện bị lệch: prompt sửa

```
[Dán nguyên văn khối "KHÓA GIAO DIỆN"]
Ảnh 1 là chuẩn. Ảnh 2 là kết quả hiện tại. Các khác biệt cần sửa (chỉ sửa đúng các điểm này, giữ nguyên mọi phần khác):
 1) <ví dụ: công tắc bị lệch trái, phải nằm giữa vùng nội dung bên phải cột tab>
 2) <ví dụ: thẻ dùng p-6 và bg-white, phải dùng p-4 và bg-surface>
 3) <ví dụ: trang cuộn dọc ở 1366x650, phải cuộn trong ô>
Chỉ sửa trong: <danh sách file>. Chạy lại typecheck, lint, vitest và đo bố cục; trả về ảnh mới.
```

Nếu mô hình yếu hoặc làm lệch nhiều lần: chia task thành 5 lượt nhỏ theo thứ tự khung bố cục, rồi nội dung, rồi chữ hiển thị, rồi các trạng thái (đang tải, trống, lỗi, bị khóa), rồi trợ năng. Mỗi lượt đo lại trước khi sang lượt sau.

### 9.9 Ví dụ prompt cho Task 18 (điền sẵn)

```
[Dán nguyên văn khối "KHÓA GIAO DIỆN"]
MỤC TIÊU: Task 18, trong màn hình Tasks & Audit log, tab "Sơ đồ truy vết" tách thành 3 chế độ chuyển bằng công tắc 3 nút ở giữa vùng nội dung: Sơ đồ, Tra cứu, Cách đọc và diễn biến.
ĐỌC TRƯỚC: AGENTS.md; .kiro/specs/05-ops-ui-overhaul/plan.md (mục 0, 1, 2, Task 18); docs/task_list_ui.md mục 9.
FILE MẪU: components/copilot/CopilotFinqlPane.tsx (tab), components/hub/QuickActionsRail.tsx (cột dọc), components/trace/TraceDiagram.tsx (sơ đồ).
PHẠM VI FILE: sửa trace/ProgressTracePanel.tsx, trace/TraceNarrative.tsx, tests/client-copy-guard.test.ts; tạo trace/TraceViewSwitch.tsx, trace/TraceLookup.tsx, trace/trace-lookup.ts, tests/client-trace-lookup.test.ts.
BỐ CỤC: cột tab dọc 240px bên trái (đã có từ Task 17); vùng nội dung bên phải: hàng trên cùng là công tắc căn giữa vùng nội dung, bên dưới là chế độ đang chọn lấp hết chiều cao còn lại.
  Sơ đồ: chip trạng thái, ticket liên quan, sơ đồ, chú giải. Tra cứu: danh sách nút bên trái (tìm theo tên hoặc ID), chi tiết nút bên phải. Cách đọc và diễn biến: hai cột.
CÔNG THỨC CÔNG TẮC: dùng đúng mục 9.4.
NGHIỆM THU: trang không cuộn từ desk ở 1366x650, 1920x950, 1024x640; công tắc nằm giữa vùng nội dung; chọn nút ở Sơ đồ thì Tra cứu hiện đúng nút đó; phím ←/→ đổi chế độ; copy guard xanh.
KIỂM TRA: typecheck, lint, vitest, đo bố cục, trả ảnh chụp 3 chế độ.
```

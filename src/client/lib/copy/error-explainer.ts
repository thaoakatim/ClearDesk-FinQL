/**
 * Plain-Vietnamese explanation of the `ERR_*` codes a task, a step of "Tiến độ thực hiện" or a decision can end with
 * (plan 05, section 2). `cause` says what went wrong, `nextStep` says what the staff member should do. The code
 * itself stays available next to the text, so a person can quote it when they report a problem.
 *
 * tests/client-plain-language.test.ts scans src/server for every `'ERR_...'` code and fails when a code has no entry
 * here, so a new code is explained the day it is added. Pure strings: no React, no DOM.
 */

export interface ErrorExplanation {
  cause: string;
  nextStep: string;
}

/**
 * A run that rolled back is final: the approval is recorded, so signing again only replays it, and a run that is not
 * waiting for a decision refuses a new one (ERR_RUN_NOT_APPROVABLE). The way forward is to check the cause, open a
 * new ticket or report it.
 */
const AFTER_ROLLBACK =
  'Lượt xử lý này đã dừng và không ký duyệt lại được. Nếu cần làm lại, hãy mở ticket mới; nếu lỗi lặp lại, báo bộ phận kỹ thuật kèm mã lỗi.';

const REPORT = 'Báo bộ phận kỹ thuật kèm mã lỗi.';

export const DEFAULT_ERROR_EXPLANATION: ErrorExplanation = {
  cause: 'Hệ thống gặp một lỗi chưa có mô tả riêng.',
  nextStep: 'Thử lại sau ít phút. Nếu vẫn lỗi, báo bộ phận kỹ thuật kèm mã lỗi.',
};

const EXPLANATIONS: Readonly<Record<string, ErrorExplanation>> = {
  /* ---------------------------------------------------------------- a step of "Tiến độ thực hiện" fails */
  ERR_BANK_TOKEN_REVOKE_TIMEOUT: {
    cause: 'Ngân hàng liên kết không phản hồi kịp khi hủy liên kết cũ của ví.',
    nextStep: `Kiểm tra kết nối với ngân hàng đối tác. ${AFTER_ROLLBACK}`,
  },
  ERR_ESTATE_HOLD_TIMEOUT: {
    cause: 'Việc tạm khóa ví của người đã mất không xong kịp thời gian.',
    nextStep: `Kiểm tra kết nối hệ thống ví và ngân hàng. ${AFTER_ROLLBACK}`,
  },
  ERR_SAGA_STEP_FAILED: {
    cause: 'Một bước thực hiện gặp lỗi không rõ nguyên nhân.',
    nextStep: `Chưa rõ nguyên nhân. ${AFTER_ROLLBACK}`,
  },
  ERR_SAGA_STEP_MISSING: {
    cause: 'Hệ thống không tìm thấy bước cần ghi nhận kết quả.',
    nextStep: `Đây là lỗi hệ thống. ${AFTER_ROLLBACK}`,
  },
  ERR_OUTBOX_GUARD: {
    cause: 'Văn bản gửi gia đình bị giữ lại vì các bước trước chưa xong hết.',
    nextStep: `Chưa có văn bản nào được gửi. Kiểm tra các bước trước. ${AFTER_ROLLBACK}`,
  },
  ERR_RECONCILE_NOTHING_TO_EXECUTE: {
    cause: 'Giao dịch này đã được đối soát từ trước nên không còn gì để hoàn tiền hay gạch nợ bù.',
    nextStep: `Không có thay đổi nào trên ví. Kiểm tra lại kết quả đối chiếu 3 bên. ${AFTER_ROLLBACK}`,
  },
  ERR_ACCOUNT_NOT_FOUND: {
    cause: 'Không tìm thấy ví cần xử lý.',
    nextStep: `Kiểm tra lại ví đã chọn có đúng không. ${AFTER_ROLLBACK}`,
  },
  ERR_INSUFFICIENT_BALANCE: {
    cause: 'Số dư của ví cũ không đủ để chuyển sang ví mới.',
    nextStep: `Kiểm tra số dư hiện tại của ví. ${AFTER_ROLLBACK}`,
  },
  ERR_ESTATE_ACCOUNT_CLOSED: {
    cause: 'Ví của người đã mất đã đóng nên không xử lý thêm được.',
    nextStep: `Kiểm tra trạng thái của ví. ${AFTER_ROLLBACK}`,
  },
  ERR_ESTATE_ALREADY_SETTLED: {
    cause: 'Di sản của ví này đã được chi trả trước đó.',
    nextStep:
      'Không cần chi trả lần nữa: xem lần chi trả trước trong Audit log. Lượt xử lý này đã dừng và không ký duyệt lại được.',
  },
  ERR_ESTATE_SUBJECT_NOT_FOUND: {
    cause: 'Không tìm thấy hồ sơ người đã mất theo mã khách hoặc số CCCD đã nhập.',
    nextStep: 'Kiểm tra lại mã khách hoặc số CCCD trên giấy chứng tử rồi quét lại.',
  },
  ERR_ESTATE_INVALID_EFFECTIVE_DATE: {
    cause: 'Ngày mất không đúng định dạng ngày.',
    nextStep: 'Nhập lại ngày mất theo dạng năm-tháng-ngày, ví dụ 2026-11-18.',
  },

  /* ---------------------------------------------------------------- a decision (ký duyệt) is refused */
  ERR_ROLE_FORBIDDEN: {
    cause: 'Vai trò hiện tại không có quyền thao tác này.',
    nextStep: 'Đổi sang vai trò có quyền (ở tab Tôi) rồi thử lại.',
  },
  ERR_RUN_NOT_APPROVABLE: {
    cause: 'Ticket không ở trạng thái chờ ký duyệt (đang xử lý, đã xong hoặc đã dừng).',
    nextStep:
      'Xem trạng thái trong Tasks & Audit log. Lượt xử lý đã hoàn lại hoặc đã dừng thì không ký duyệt lại được: hãy mở ticket mới nếu cần.',
  },
  ERR_RUN_NOT_CLOSABLE: {
    cause: 'Hệ thống đang thực hiện các bước xử lý tự động nên chưa thể đóng phiên làm việc.',
    nextStep: 'Đợi vài giây cho các bước tự động hoàn tất rồi thử đóng lại.',
  },
  ERR_POLICY_BLOCKED: {
    cause: 'Có điều kiện bắt buộc chưa đạt nên chưa thể ký duyệt.',
    nextStep: 'Xem mục kiểm tra điều kiện để biết điều kiện nào chưa đạt, xử lý xong rồi ký lại.',
  },
  ERR_POLICY_NOT_READY: {
    cause: 'Hệ thống chưa tra cứu xong dữ liệu để kiểm tra điều kiện.',
    nextStep: 'Đợi vài giây rồi thử lại.',
  },
  ERR_MAKER_CHECKER: {
    cause: 'Hồ sơ cần hai người khác nhau: một người trình và một người ký duyệt.',
    nextStep: 'Để HTKH tuyến dưới trình hồ sơ trước, rồi đổi sang một nhân viên Hội sở khác để ký duyệt.',
  },
  ERR_IDEMPOTENCY_KEY_REUSED: {
    cause: 'Yêu cầu này trùng với một quyết định khác đã được ghi.',
    nextStep: 'Tải lại màn hình để xem quyết định đã ghi, rồi làm lại nếu cần.',
  },
  ERR_DECISION_NOT_APPLICABLE: {
    cause: 'Quyết định này không áp dụng cho loại ticket đang mở.',
    nextStep: 'Chọn quyết định khác trong màn ký duyệt.',
  },
  ERR_OCR_NOT_CONFIRMED: {
    cause: 'Văn bản công chứng chưa được nhân viên xác nhận sau khi quét OCR.',
    nextStep: 'Quay lại bước quét OCR, kiểm tra các ô rồi bấm xác nhận.',
  },
  ERR_ESTATE_ACCOUNT_UNRESOLVED: {
    cause: 'Chưa xác định được đúng một ví của người đã mất để xử lý.',
    nextStep: 'Kiểm tra hồ sơ khách. Nếu người đã mất có nhiều ví, báo bộ phận kỹ thuật kèm mã lỗi.',
  },
  ERR_CONSOLIDATION_PLAN_UNRESOLVED: {
    cause: 'Chưa xác định được ví cũ và ví mới (cần đúng hai ví cùng một chủ).',
    nextStep: 'Kiểm tra lại kết quả tìm ví cùng một chủ. Không hợp nhất khi chưa chắc chắn.',
  },
  ERR_RUN_NOT_FOUND: {
    cause: 'Không tìm thấy lượt xử lý trong phiên làm việc này.',
    nextStep: 'Chọn lại ticket trong danh sách rồi thử lại.',
  },
  ERR_RUN_BUSY: {
    cause: 'Ticket đang thực hiện các bước nên chưa quét thêm OCR được.',
    nextStep: 'Đợi các bước chạy xong rồi thử lại.',
  },
  ERR_ESCALATION_NOT_APPLICABLE: {
    cause:
      'Chỉ ticket hợp nhất ví nghi bị chiếm đoạt tài khoản, hoặc ticket thừa kế có tiền bị rút sau ngày mất, mới chuyển cấp được.',
    nextStep: 'Dùng quy trình phù hợp với ticket này.',
  },
  ERR_ESCALATION_SOURCE_UNKNOWN: {
    cause: 'Chưa có kết quả tra cứu nên chưa biết bắt đầu truy vết dòng tiền từ ví nào.',
    nextStep: 'Đợi hệ thống tra cứu xong rồi chuyển cấp lại.',
  },

  /* ---------------------------------------------------------------- a task (FinQL) is refused or fails */
  ERR_FINQL_MUTATION_FORBIDDEN: {
    cause: 'Câu lệnh có thao tác ghi hoặc xóa dữ liệu (như INSERT, UPDATE, DELETE hoặc dấu chấm phẩy). FinQL chỉ cho phép đọc.',
    nextStep: 'Chỉ dùng 4 lệnh đọc: tìm ví cùng một chủ, đối chiếu giao dịch, truy vết dòng tiền, kiểm kê thừa kế.',
  },
  ERR_FINQL_OUT_OF_TICKET_SCOPE: {
    cause: 'Lệnh tìm dữ liệu ngoài phạm vi của ticket đang mở nên hệ thống chặn trước khi trả dữ liệu.',
    nextStep:
      'Chỉ tra cứu khách và ví thuộc ticket này. Lần chặn đã được ghi vào Audit log để bộ phận bảo mật xem lại.',
  },
  ERR_FINQL_SYNTAX: {
    cause: 'Câu lệnh FinQL viết sai cú pháp.',
    nextStep: 'Kiểm tra lại dấu nháy kép, từ khóa và các điều kiện nối bằng AND, hoặc chọn một lệnh mẫu.',
  },
  ERR_FINQL_AST_REJECTED: {
    cause: 'Câu lệnh vượt giới hạn cho phép (chỉ có 4 lệnh đọc, tối đa 6 điều kiện, truy vết tối đa 4 bước).',
    nextStep: 'Rút gọn câu lệnh rồi chạy lại.',
  },
  ERR_FINQL_EMPTY_IDENTIFIER: {
    cause: 'Câu lệnh có một giá trị bị bỏ trống.',
    nextStep: 'Nhập đủ mã giao dịch, mã ví hoặc mã khách rồi chạy lại.',
  },
  ERR_FINQL_EMPTY_QUERY: {
    cause: 'Tác vụ chưa có câu lệnh nào để chạy.',
    nextStep: 'Nhập câu lệnh hoặc chọn một lệnh mẫu.',
  },
  ERR_WORKER_EXECUTION: {
    cause: 'Hệ thống gặp lỗi khi chạy tác vụ và đang tự thử lại.',
    nextStep: 'Đợi vài giây. Nếu vẫn lỗi, báo bộ phận kỹ thuật kèm mã lỗi.',
  },
  ERR_TASK_TYPE_UNSUPPORTED: {
    cause: 'Hệ thống chưa hỗ trợ loại tác vụ này.',
    nextStep: REPORT,
  },
  ERR_SYNTHESIS_EVIDENCE_MISSING: {
    cause: 'AI chưa có kết quả tra cứu để soạn tóm tắt.',
    nextStep: 'Đợi tra cứu xong rồi soạn lại tóm tắt. Nếu vẫn lỗi, báo bộ phận kỹ thuật kèm mã lỗi.',
  },

  /* ---------------------------------------------------------------- reading a document (OCR) */
  ERR_OCR_INVALID_FIELDS: {
    cause: 'Một số ô OCR chưa hợp lệ (thiếu hoặc sai định dạng).',
    nextStep: 'Sửa các ô được đánh dấu rồi xác nhận lại.',
  },
  ERR_OCR_SUBJECT_MISMATCH: {
    cause: 'Mã khách trên giấy tờ không khớp với ticket đang mở.',
    nextStep: 'Kiểm tra lại ảnh hoặc ticket. Không xác nhận khi giấy tờ thuộc người khác.',
  },
  ERR_VISION_BAD_IMAGE: {
    cause: 'Ảnh không đọc được hoặc không đúng định dạng.',
    nextStep: 'Chọn một ảnh PNG, JPEG hoặc WEBP khác.',
  },
  ERR_VISION_IMAGE_TOO_LARGE: {
    cause: 'Ảnh lớn hơn 3 MB.',
    nextStep: 'Chụp lại hoặc nén ảnh nhỏ hơn 3 MB.',
  },
  ERR_VISION_UNSUPPORTED_MIME: {
    cause: 'Định dạng ảnh không được hỗ trợ.',
    nextStep: 'Dùng ảnh PNG, JPEG hoặc WEBP.',
  },
  ERR_VISION_SOURCE: {
    cause: 'Cần chọn đúng một nguồn ảnh: ảnh mẫu hoặc ảnh tải lên.',
    nextStep: 'Chọn lại ảnh rồi quét OCR.',
  },
  ERR_VISION_UNKNOWN_SAMPLE: {
    cause: 'Không có ảnh mẫu này.',
    nextStep: 'Chọn một ảnh mẫu trong danh sách.',
  },
  ERR_VISION_SAMPLE_TARGET_MISMATCH: {
    cause: 'Ảnh mẫu này không dùng cho loại giấy tờ đang chọn.',
    nextStep: 'Chọn ảnh mẫu đúng loại giấy tờ.',
  },
  ERR_VISION_PLAYBOOK_MISMATCH: {
    cause: 'Loại giấy tờ này không áp dụng cho ticket đang mở.',
    nextStep: 'Mở ticket phù hợp (tra soát giao dịch hoặc thừa kế ví) rồi quét lại.',
  },
  ERR_VISION_TARGET_MISMATCH: {
    cause: 'Loại giấy tờ gửi lên không khớp với lần quét OCR.',
    nextStep: 'Quét lại giấy tờ đúng loại.',
  },
  ERR_VISION_TASK_NOT_FOUND: {
    cause: 'Không tìm thấy lần quét OCR này.',
    nextStep: 'Quét lại bằng nút Quét OCR.',
  },
  ERR_VISION_ALREADY_CONFIRMED: {
    cause: 'Lần quét OCR này đã được xác nhận trước đó.',
    nextStep: 'Không cần xác nhận lại. Muốn đổi dữ liệu thì quét một lần mới.',
  },
  ERR_VISION_FAILED: {
    cause: 'Hệ thống không đọc được ảnh bằng OCR.',
    nextStep: 'Thử quét lại hoặc nhập tay các ô.',
  },

  /* ---------------------------------------------------------------- the customer link */
  ERR_HANDOFF_NOT_FOUND: {
    cause: 'Liên kết dành cho khách không đúng hoặc không còn.',
    nextStep: 'Mở lại liên kết từ màn "Khách xác thực SĐT mới" của ticket.',
  },
  ERR_HANDOFF_EXPIRED: {
    cause: 'Liên kết đã hết hạn (hiệu lực 30 phút).',
    nextStep: 'Các bước đã làm được hoàn lại. Mở ticket mới nếu khách vẫn muốn hợp nhất ví.',
  },
  ERR_HANDOFF_INACTIVE: {
    cause: 'Liên kết này không còn dùng được (khách đã xác thực, đã hủy hoặc đã hết hạn).',
    nextStep: 'Xem trạng thái của liên kết trong ticket.',
  },
  ERR_VERIFICATION_FAILED: {
    cause: 'Mã OTP hoặc xác thực khuôn mặt chưa đúng.',
    nextStep: 'Nhập lại. Sai 3 lần thì liên kết bị khóa.',
  },
  ERR_LOCKED_FRAUD: {
    cause: 'Khách nhập sai quá nhiều lần nên liên kết bị khóa vì nghi gian lận.',
    nextStep: 'Nhân viên rà soát danh tính khách trước khi làm tiếp.',
  },

  ERR_HANDOFF_PHASE2_FAILED: {
    cause: 'Khách đã xác thực nhưng các bước hoàn tất gặp sự cố, nên liên kết bị hủy và các bước đã làm được hoàn lại.',
    nextStep: 'Mở lần thử mới của ticket. Nếu lỗi lặp lại, báo bộ phận kỹ thuật kèm mã lỗi.',
  },
  /* ---------------------------------------------------------------- retry, re-run, second step of the estate */
  ERR_RUN_NOT_RERUNNABLE: {
    cause: 'Ticket này không ở trạng thái cho phép chạy lại việc tra cứu.',
    nextStep: 'Tải lại màn hình để xem trạng thái mới nhất của ticket.',
  },
  ERR_EVIDENCE_PRESENT: {
    cause: 'Ticket đã có kết quả tra cứu hợp lệ nên không cần chạy lại.',
    nextStep: 'Tải lại màn hình để xem kết quả tra cứu.',
  },
  ERR_EVIDENCE_QUERY_NOT_FAILED: {
    cause: 'Lần tra cứu gần nhất của ticket không bị lỗi nên không cần chạy lại.',
    nextStep: 'Tải lại màn hình để xem trạng thái mới nhất.',
  },
  ERR_EVIDENCE_QUERY_MISSING: {
    cause: 'Ticket chưa có lần tra cứu nào để chạy lại.',
    nextStep: 'Mở ticket mới từ danh sách tình huống, hoặc báo bộ phận kỹ thuật kèm mã lỗi.',
  },
  ERR_ESTATE_PHASE1_NOT_COMPLETED: {
    cause: 'Việc tạm khóa ví của người đã mất chưa hoàn tất nên chưa mở được bước chi trả thừa kế.',
    nextStep: 'Ký duyệt tạm khóa ví và đợi các bước chạy xong, rồi mở bước chi trả thừa kế.',
  },
  ERR_ESTATE_PHASE2_NOT_APPLICABLE: {
    cause: 'Chỉ ticket thừa kế mới có bước chi trả thừa kế.',
    nextStep: 'Mở ticket thừa kế phù hợp rồi thử lại.',
  },
  /* ---------------------------------------------------------------- the system recovers by itself */
  ERR_RECOVERY: {
    cause: 'Hệ thống khởi động lại giữa chừng và chưa khôi phục xong ticket này.',
    nextStep: 'Hệ thống sẽ thử lại khi khởi động lần sau. Nếu ticket vẫn bị kẹt, báo bộ phận kỹ thuật kèm mã lỗi.',
  },
  ERR_VISION_INTERRUPTED: {
    cause: 'Lần quét OCR bị gián đoạn vì hệ thống khởi động lại.',
    nextStep: 'Quét lại giấy tờ.',
  },
  ERR_TASK_NOT_FINISHED: {
    cause: 'Việc tra cứu chưa xong trong thời gian chờ.',
    nextStep: 'Đợi vài giây rồi hỏi lại.',
  },
  ERR_TASK_NOT_FOUND: {
    cause: 'Không tìm thấy kết quả tra cứu cần giải thích trong ticket này.',
    nextStep: 'Chạy lại lệnh FinQL rồi bấm giải thích.',
  },
  ERR_INVALID_PLAYBOOK: {
    cause: 'Thao tác này không áp dụng cho quy trình của ticket đang mở.',
    nextStep: 'Mở đúng quy trình tương ứng hoặc quay lại Trang chủ.',
  },
  ERR_OCR_IDENTITY_MISMATCH: {
    cause: 'Họ tên hoặc số CCCD trên giấy chứng tử không khớp với hồ sơ khách hàng.',
    nextStep: 'Kiểm tra lại thông tin giấy tờ gốc hoặc yêu cầu gia đình bổ sung đúng giấy tờ.',
  },
  ERR_IDENTITY_MATCH_BELOW_75: {
    cause: 'Thông tin cá nhân giữa các ví của khách chưa khớp đủ để chắc chắn là cùng một người.',
    nextStep: 'Xác minh lại danh tính chủ ví (giấy tờ, sinh trắc học) trước khi trình hợp nhất.',
  },
  /* ---------------------------------------------------------------- inheritance checks */
  ERR_LEGAL_NOTICE_UNDER_15D: {
    cause: 'Thời gian niêm yết văn bản thừa kế chưa đủ 15 ngày (Điều 59 Luật Công chứng 2024).',
    nextStep: 'Yêu cầu gia đình bổ sung hoặc sửa văn bản công chứng rồi quét lại.',
  },
  ERR_LEGAL_SHARE_MISMATCH: {
    cause: 'Tổng tỷ lệ hưởng của những người thừa kế chưa đúng 100% (Điều 650–651 Bộ luật Dân sự 2015).',
    nextStep: 'Yêu cầu gia đình bổ sung hoặc sửa văn bản công chứng rồi quét lại.',
  },
  ERR_PENDING_DISPUTE_HOLD: {
    cause: 'Còn khoản tranh chấp chưa đối soát nên hệ thống giữ lại số tiền của khoản đó.',
    nextStep: 'Phần di sản không tranh chấp vẫn được chi trả. Theo dõi khoản tranh chấp ở bộ phận xử lý khiếu nại.',
  },

  /* ---------------------------------------------------------------- the connection and the session */
  ERR_UNKNOWN_PERSONA: {
    cause: 'Người thao tác không có trong danh sách nhân viên.',
    nextStep: 'Chọn lại người thao tác ở tab Tôi.',
  },
  ERR_ACTOR_MISMATCH: {
    cause: 'Vai trò đang chọn không khớp với người thao tác.',
    nextStep: 'Chọn lại người thao tác ở tab Tôi.',
  },
  ERR_VALIDATION: {
    cause: 'Thông tin gửi lên chưa hợp lệ.',
    nextStep: 'Kiểm tra lại các ô đã nhập rồi thử lại.',
  },
  ERR_BAD_REQUEST: {
    cause: 'Yêu cầu bị thiếu hoặc sai thông tin.',
    nextStep: 'Tải lại màn hình rồi thử lại.',
  },
  ERR_PAYLOAD_TOO_LARGE: {
    cause: 'Dữ liệu gửi lên quá lớn.',
    nextStep: 'Giảm kích thước (ví dụ ảnh nhỏ hơn 3 MB) rồi thử lại.',
  },
  ERR_INTERNAL: {
    cause: 'Hệ thống gặp lỗi nội bộ.',
    nextStep: 'Thử lại sau ít phút. Nếu vẫn lỗi, báo bộ phận kỹ thuật kèm mã lỗi.',
  },
  ERR_RATE_LIMIT_SESSION: {
    cause: 'Phiên làm việc này đã gửi quá nhiều yêu cầu AI trong 10 phút.',
    nextStep: 'Đợi vài phút rồi thử lại.',
  },
  ERR_RATE_LIMIT_FINQL: {
    cause: 'Bạn chạy quá nhiều lệnh tra cứu trong thời gian ngắn.',
    nextStep: 'Đợi một phút rồi chạy lại.',
  },
  ERR_RATE_LIMIT_HANDOFF: {
    cause: 'Liên kết của khách bị thử quá nhiều lần trong thời gian ngắn.',
    nextStep: 'Đợi một phút rồi thử lại.',
  },
  ERR_RATE_LIMIT_NEW_SESSION: {
    cause: 'Mạng này đã tạo quá nhiều phiên làm việc mới trong thời gian ngắn.',
    nextStep: 'Đợi một lúc rồi mở lại, hoặc dùng lại phiên cũ.',
  },
  ERR_RATE_LIMIT_IP: {
    cause: 'Mạng này đã gửi quá nhiều yêu cầu AI trong 10 phút.',
    nextStep: 'Đợi vài phút rồi thử lại.',
  },
  ERR_UNKNOWN_SCENARIO: {
    cause: 'Không có ticket mẫu này.',
    nextStep: 'Chọn lại trong mục "Nạp ticket mẫu".',
  },
};

/** The first `ERR_...` code inside a text (a reason such as "ERR_X at step 3"), or null. */
export function findErrorCode(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = /\bERR_[A-Z0-9_]+\b/.exec(text);
  return match ? match[0] : null;
}

/** True when the code has its own entry (the test uses it to tell a real explanation from the default). */
export function isKnownErrorCode(code: string | null | undefined): boolean {
  return code !== null && code !== undefined && Object.hasOwn(EXPLANATIONS, code);
}

/** Cause and next step of an error code in plain words. An unknown or empty code gets the general text. */
export function explainErrorCode(code: string | null | undefined): ErrorExplanation {
  return code !== null && code !== undefined && Object.hasOwn(EXPLANATIONS, code) ? EXPLANATIONS[code] : DEFAULT_ERROR_EXPLANATION;
}

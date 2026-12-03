import type { PlaybookType, ScenarioId, TicketChannel, TicketSeverity } from '@shared/types';

export interface ScenarioDefinition {
  id: ScenarioId;
  label: string;
  playbook: PlaybookType;
  channel: TicketChannel;
  severity: TicketSeverity;
  subjectRefId: string;
  title: string;
  description: string;
  simulateFaultAtStep?: number;
  sampleAssetRef?: string;
}

/**
 * The sample tickets the Home page loads. `label`, `title` and `description` are plain Vietnamese a clerk reads: no
 * workflow code, no technical word. Careful with the descriptions: the offline query writer
 * (ai/providers/fallback.provider.ts) reads the prompt `${playbook} ${subjectRefId} ${description}` for the words
 * "bill", "napas", "lừa", "trace", "hop", "thừa kế", "chứng tử" and ids to pick the right query, so a PB1 or PB4
 * description must never contain "bill", "napas", "lừa" or "hop", and the PB2 and PB3 ones keep their own cue
 * ("bill" with the TXN id, "lừa đảo" with the ACC id). tests/brief-plain-language.test.ts checks every scenario.
 */
export const SCENARIO_DEFINITIONS: Record<ScenarioId, ScenarioDefinition> = {
  'duplicate-clean': {
    id: 'duplicate-clean',
    label: 'Hợp nhất ví: đủ điều kiện',
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    subjectRefId: 'CIF-1001',
    title: 'Khách có hai ví cùng chủ, cần hợp nhất và gắn số điện thoại mới',
    description:
      'Ví cũ đăng ký bằng CMND 9 số, SIM đã bị thu hồi. Ví mới đăng ký bằng CCCD 12 số, đang dùng số điện thoại tạm. Hai ví cùng thuộc một khách và không còn dư nợ Ví Trả Sau.',
  },
  'duplicate-paylater-blocker': {
    id: 'duplicate-paylater-blocker',
    label: 'Hợp nhất ví: còn nợ Ví Trả Sau',
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    subjectRefId: 'CIF-1002',
    title: 'Khách xin hợp nhất ví nhưng còn dư nợ Ví Trả Sau 1.250.000đ',
    description: 'Khách yêu cầu hợp nhất hai ví, nhưng ví cũ đang có hợp đồng Ví Trả Sau còn dư nợ.',
  },
  'duplicate-ato-scam': {
    id: 'duplicate-ato-scam',
    label: 'Hợp nhất ví: nghi chiếm đoạt tài khoản',
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    channel: 'SYSTEM_EVENT',
    severity: 'P0_SCAM_FREEZE',
    subjectRefId: 'CIF-1003',
    title: 'Nghi chiếm đoạt tài khoản: thiết bị lạ đòi gộp ví và đổi số điện thoại',
    description:
      'Yêu cầu gộp ví đến từ một thiết bị lạ, bất thường. Điểm nguy cơ chiếm đoạt tài khoản rất cao (trên 90/100) nên hệ thống tự mở ticket chuyển cấp để truy vết dòng tiền.',
  },
  'saga-rollback-fault': {
    id: 'saga-rollback-fault',
    label: 'Hợp nhất ví: giả lập lỗi để hoàn lại',
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    subjectRefId: 'CIF-1001',
    title: 'Thử lỗi ở bước 3: hệ thống tự hoàn lại các bước đã làm',
    description:
      'Giả lập ngân hàng không phản hồi ở bước hủy liên kết ngân hàng (bước 3), sau khi đã chuyển 2.450.000đ, để kiểm tra việc tự hoàn lại như ban đầu.',
    simulateFaultAtStep: 3,
  },
  'fake-bill-napas-timeout': {
    id: 'fake-bill-napas-timeout',
    label: 'Tra soát giao dịch: ảnh bill nghi giả',
    playbook: 'PLAYBOOK_2_RECONCILE',
    channel: 'MERCHANT_PORTAL',
    severity: 'P1_MONEY_STUCK',
    subjectRefId: 'TXN-FAKE-999999',
    title: 'Chủ quán nghi ảnh chuyển khoản 500.000đ là giả',
    description:
      'Chủ quán Phở 24 báo đã nhận ảnh chuyển khoản 500.000đ nhưng chưa thấy tiền về; cần đối chiếu ảnh bill (OCR) với sổ cái.',
    sampleAssetRef: '/samples/fake-bill-edited.png',
  },
  'scam-3hop': {
    id: 'scam-3hop',
    label: 'Chặn tiền lừa đảo: mất 45.000.000đ qua 3 ví',
    playbook: 'PLAYBOOK_3_SCAM_FREEZE',
    channel: 'HOTLINE',
    severity: 'P0_SCAM_FREEZE',
    subjectRefId: 'ACC-VICTIM-301',
    title: 'Khách báo mất 45.000.000đ qua 3 ví',
    description: 'Khách gọi tổng đài báo bị lừa lộ OTP, cần truy vết dòng tiền trong 15 phút gần nhất.',
  },
  // PB4 Estate: both scenarios target the seeded CIF-ESTATE-001 / ACC-ESTATE-001 (seed-data.ts).
  'estate-phase1-postmortem-fraud': {
    id: 'estate-phase1-postmortem-fraud',
    label: 'Thừa kế ví: tạm khóa ví để bảo vệ di sản',
    playbook: 'PLAYBOOK_4_ESTATE',
    channel: 'COUNTER_ESTATE',
    severity: 'P2_ESTATE_SETTLEMENT',
    subjectRefId: 'CIF-ESTATE-001',
    title: 'Gia đình nộp giấy chứng tử, cần tạm khóa ví để bảo vệ di sản',
    description:
      'Gia đình nộp giấy chứng tử (ngày mất 18/11/2026). Có giao dịch rút 15.000.000đ vào ngày 20/11, sau ngày mất. Cần kiểm kê ví, Túi Thần Tài và 4 nhóm nghĩa vụ MoMo trước khi tạm khóa ví.',
  },
  'estate-phase2-notarized-settle': {
    id: 'estate-phase2-notarized-settle',
    label: 'Thừa kế ví: chi trả cho người thừa kế',
    playbook: 'PLAYBOOK_4_ESTATE',
    channel: 'COUNTER_ESTATE',
    severity: 'P2_ESTATE_SETTLEMENT',
    subjectRefId: 'CIF-ESTATE-001',
    title: 'Gia đình nộp văn bản công chứng, cần thẩm định để chi trả thừa kế',
    description:
      'Đối chiếu văn bản thỏa thuận phân chia di sản đã công chứng (niêm yết đủ 15 ngày) trước khi trình Risk Ops Hội sở duyệt chi trả. Khoản vay đối tác được trừ trong phạm vi di sản theo Điều 615 Bộ luật Dân sự 2015.',
  },
};

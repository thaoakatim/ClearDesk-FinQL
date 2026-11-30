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

export const SCENARIO_DEFINITIONS: Record<ScenarioId, ScenarioDefinition> = {
  'duplicate-clean': {
    id: 'duplicate-clean',
    label: 'PB1: Gộp ví sạch + Handoff',
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    subjectRefId: 'CIF-1001',
    title: 'Trùng định danh CMND 9 số ↔ CCCD 12 số & Đổi SĐT mất SIM',
    description:
      'Ví A (CMND 9 số, SĐT cũ đã thu hồi SIM) trùng chủ thể CIF-1001 với Ví B (CCCD 12 số, SĐT tạm). Không dư nợ Ví Trả Sau.',
  },
  'duplicate-paylater-blocker': {
    id: 'duplicate-paylater-blocker',
    label: 'PB1: Chặn Ví Trả Sau',
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    subjectRefId: 'CIF-1002',
    title: 'Yêu cầu gộp ví đang còn dư nợ Ví Trả Sau 1.250.000đ',
    description: 'Khách CIF-1002 yêu cầu hợp nhất nhưng Ví A đang có hợp đồng Ví Trả Sau còn dư nợ.',
  },
  'duplicate-ato-scam': {
    id: 'duplicate-ato-scam',
    label: 'PB1→PB3: ATO Escalation',
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    channel: 'SYSTEM_EVENT',
    severity: 'P0_SCAM_FREEZE',
    subjectRefId: 'CIF-1003',
    title: 'Cảnh báo ATO (94%): Thiết bị lạ đòi gộp ví & đổi SĐT',
    description:
      'Yêu cầu gộp ví phát sinh từ thiết bị giả lập bất thường, điểm ATO 94/100 → Tự động chuyển cấp sang Playbook 3.',
  },
  'saga-rollback-fault': {
    id: 'saga-rollback-fault',
    label: 'PB1: Lỗi Step 3 → Rollback',
    playbook: 'PLAYBOOK_1_CONSOLIDATION',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    subjectRefId: 'CIF-1001',
    title: 'Kiểm thử Saga Fault Step 3 → Auto Compensating Rollback',
    description:
      'Giả lập timeout ở bước hủy Bank Token (Step 3) sau khi đã chuyển 2.450.000đ để kiểm chứng hoàn nguyên tự động.',
    simulateFaultAtStep: 3,
  },
  'fake-bill-napas-timeout': {
    id: 'fake-bill-napas-timeout',
    label: 'PB2: Fake Bill & NAPAS 68',
    playbook: 'PLAYBOOK_2_RECONCILE',
    channel: 'MERCHANT_PORTAL',
    severity: 'P1_MONEY_STUCK',
    subjectRefId: 'TXN-FAKE-999999',
    title: 'Tra soát ảnh Bill nghi giả mạo (TXN-FAKE-999999)',
    description:
      'Chủ quán Phở 24 khiếu nại ảnh chuyển khoản 500.000đ chưa gạch nợ; đối chiếu Vision OCR + Sổ cái FinQL.',
    sampleAssetRef: '/samples/fake-bill-edited.png',
  },
  'scam-3hop': {
    id: 'scam-3hop',
    label: 'PB3: Lừa đảo 3-Hop',
    playbook: 'PLAYBOOK_3_SCAM_FREEZE',
    channel: 'HOTLINE',
    severity: 'P0_SCAM_FREEZE',
    subjectRefId: 'ACC-VICTIM-301',
    title: 'Khẩn cấp: Báo mất 45.000.000đ tẩu tán qua 3 tầng ví',
    description: 'Khách gọi hotline báo bị lừa lộ OTP; truy vết Money-Trail 3 hops trong 15 phút gần nhất.',
  },
  // PB4 Estate: both scenarios target the seeded CIF-ESTATE-001 / ACC-ESTATE-001 (seed-data.ts).
  'estate-phase1-postmortem-fraud': {
    id: 'estate-phase1-postmortem-fraud',
    label: 'PB4: Thừa kế Phase 1',
    playbook: 'PLAYBOOK_4_ESTATE',
    channel: 'COUNTER_ESTATE',
    severity: 'P2_ESTATE_SETTLEMENT',
    subjectRefId: 'CIF-ESTATE-001',
    title: 'Thừa kế Tài sản Ví — Phase 1: Giấy chứng tử & phong tỏa tạm thời',
    description:
      'Tiếp nhận giấy chứng tử (ngày mất 18/11/2026); phát hiện giao dịch rút 15.000.000đ ngày 20/11 sau ngày mất. Kiểm kê Ví, Túi Thần Tài và 4 nhóm nghĩa vụ MoMo trước khi phong tỏa tạm thời.',
  },
  'estate-phase2-notarized-settle': {
    id: 'estate-phase2-notarized-settle',
    label: 'PB4: Thừa kế Phase 2',
    playbook: 'PLAYBOOK_4_ESTATE',
    channel: 'COUNTER_ESTATE',
    severity: 'P2_ESTATE_SETTLEMENT',
    subjectRefId: 'CIF-ESTATE-001',
    title: 'Thừa kế Tài sản Ví — Phase 2: Văn bản công chứng & tất toán',
    description:
      'Đối chiếu văn bản thỏa thuận phân chia di sản đã công chứng (đủ 15 ngày niêm yết) trước khi trình Hội sở tất toán; cấn trừ khoản vay đối tác trong phạm vi di sản theo Điều 615 BLDS 2015.',
  },
};

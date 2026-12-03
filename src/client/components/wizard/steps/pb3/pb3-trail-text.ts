import { walletDisplayName, walletPhoneSuffix, type TrailModel } from '../../../case/playbooks/money-trail-model';

export interface MoneyTrailNarrative {
  headline: string;
  paragraphs: string[];
  riskReasons: string[];
}

function vndLabel(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

/**
 * Pure plain-Vietnamese narrative derived from the PB3 money-trail model.
 */
export function describeMoneyTrail(model: TrailModel | null): MoneyTrailNarrative {
  if (!model || model.nodes.length === 0) {
    return {
      headline: 'Chưa có dữ liệu dòng tiền để mô tả.',
      paragraphs: [],
      riskReasons: [],
    };
  }

  const root = model.nodes.find((n) => n.isRoot) ?? model.nodes[0];
  const rootName = walletDisplayName(root);
  const rootSuffix = walletPhoneSuffix(root.phone);
  const receivers = model.nodes.filter((n) => !n.isRoot);
  const highRiskNodes = receivers.filter((n) => n.highRisk);
  const totalOut = root.outgoing.reduce((sum, e) => sum + e.amount_vnd, 0);

  const headline =
    highRiskNodes.length > 0
      ? `Phát hiện ${highRiskNodes.length} ví nhận có dấu hiệu nguy cơ cao trong luồng tiền ${receivers.length} ví.`
      : `Đã truy vết luồng tiền qua ${receivers.length} ví liên quan từ ví gốc.`;

  const paragraphs: string[] = [
    `Từ ví nạn nhân (${rootName}${rootSuffix ? ` ${rootSuffix}` : ''}), hệ thống ghi nhận ${root.outgoing.length} giao dịch chuyển đi với tổng số tiền ${vndLabel(totalOut)}.`,
  ];

  const maxDepth = Math.max(0, ...receivers.map((n) => n.depth));
  if (maxDepth > 1) {
    paragraphs.push(
      `Dòng tiền được chia nhỏ và chuyển tiếp qua tối đa ${maxDepth} tầng ví nhận nhằm phân tán dấu vết.`,
    );
  }

  if (highRiskNodes.length > 0) {
    const names = highRiskNodes
      .slice(0, 3)
      .map((n) => {
        const sfx = walletPhoneSuffix(n.phone);
        return sfx ? `${walletDisplayName(n)} (${sfx})` : walletDisplayName(n);
      })
      .join(', ');
    paragraphs.push(`Các ví nhận nổi bật cần ưu tiên khóa chiều tiền ra: ${names}.`);
  }

  const riskReasons: string[] = [];
  if (highRiskNodes.some((n) => (n.riskScore ?? 0) >= 75)) {
    riskReasons.push('Điểm rủi ro giao dịch từ 75/100 trở lên hoặc đã bị hệ thống gắn cờ cảnh báo.');
  }
  const hasSharedDevice = model.nodes.some((n) => n.incoming.some((e) => e.device_shared));
  if (hasSharedDevice) {
    riskReasons.push('Có dấu hiệu dùng chung thiết bị đăng nhập giữa các ví nhận tiền.');
  }
  if (highRiskNodes.some((n) => n.incoming.length > 0 && n.outgoing.length > 0)) {
    riskReasons.push('Ví nhận tiền rồi chuyển tiếp sang tầng sau trong thời gian ngắn.');
  }
  if (riskReasons.length === 0 && highRiskNodes.length > 0) {
    riskReasons.push('Ví nằm trong chuỗi nhận tiền trực tiếp từ giao dịch khách hàng báo lừa đảo.');
  }

  return { headline, paragraphs, riskReasons };
}

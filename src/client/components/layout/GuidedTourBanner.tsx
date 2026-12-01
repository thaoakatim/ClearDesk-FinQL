import { useState } from 'react';
import { Compass, X } from 'lucide-react';

const STEPS = [
  '1. Chặn DELETE trên FinQL Console (Tab 2 cột phải)',
  '2. Đổi persona Tier 1 ↔ Tier 2 (góc phải) xem Mask-on-Read tức thì',
  '3. Bơm PB1 → Duyệt Saga → Customer Handoff / Simulate TTL Expiry & PB1→PB3 ATO',
  '4. Bơm PB2 → Chọn ảnh Fake Bill mẫu 1-click → Xem NOT_FOUND_IN_LEDGER',
  '5. Theo vai trò: Tier 1 trình hồ sơ → đổi sang Tier 2 ký duyệt → xem tên người thao tác trong Audit',
];

export function GuidedTourBanner() {
  const [collapsed, setCollapsed] = useState(false);

  if (collapsed) {
    return (
      <div className="px-4 py-1.5 bg-slate-900 border-b border-slate-800 flex justify-end">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="flex items-center gap-1.5 text-xs text-amber-300 hover:text-amber-200"
        >
          <Compass className="h-3.5 w-3.5" />
          Mở Hướng dẫn Demo nhanh (2 Phút cho BGK)
        </button>
      </div>
    );
  }

  return (
    <div className="bg-amber-950/30 border-b border-amber-700/40 px-4 py-2 flex items-center justify-between gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-amber-100">
        <span className="font-semibold flex items-center gap-1 text-amber-300">
          <Compass className="h-3.5 w-3.5" />
          Judge 2-Min Tour:
        </span>
        {STEPS.map((step) => (
          <span key={step} className="text-amber-100/90">
            {step}
          </span>
        ))}
      </div>
      <button
        type="button"
        aria-label="Thu gọn hướng dẫn"
        onClick={() => setCollapsed(true)}
        className="text-amber-300 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

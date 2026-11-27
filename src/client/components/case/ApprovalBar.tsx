import { useState } from 'react';
import { CheckCircle2, Lock } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';

export function ApprovalBar() {
  const { activeRunDetail, approveActiveRun } = useWorkspace();
  const [submitting, setSubmitting] = useState(false);

  if (!activeRunDetail) return null;
  const policy = activeRunDetail.policyEvaluation;
  const blocked = policy ? !policy.allowedToExecute : false;
  const alreadyCompleted = activeRunDetail.run.status === 'COMPLETED';

  const handleApprove = async () => {
    if (submitting || blocked || alreadyCompleted) return;
    setSubmitting(true);
    try {
      await approveActiveRun();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 flex items-center justify-between gap-3">
      <div className="text-xs">
        <div className="font-semibold text-slate-100">Human-in-the-Loop Approval Gate</div>
        <div className="text-slate-400">
          {blocked
            ? 'Bị khóa bởi Policy-as-Code Tầng 1 (Hard Blocker / ATO).'
            : policy?.recommendedAction ?? 'Ký duyệt để Agent 2 chạy Saga với Idempotency-Key.'}
        </div>
      </div>

      <button
        type="button"
        disabled={submitting || blocked || alreadyCompleted}
        onClick={() => void handleApprove()}
        className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
          blocked || alreadyCompleted
            ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
            : 'bg-emerald-600 hover:bg-emerald-500 text-white'
        }`}
      >
        {blocked ? <Lock className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
        {alreadyCompleted ? 'Đã hoàn tất' : submitting ? 'Đang thực thi...' : 'Ký Duyệt & Chạy Saga'}
      </button>
    </div>
  );
}

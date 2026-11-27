import { useState } from 'react';
import { apiClient } from '@client/lib/api-client';
import { useWorkspace } from '@client/context/workspace-context';
import { Clock, ShieldAlert, X } from 'lucide-react';

export function CustomerHandoffModal() {
  const { handoffTokenOpen, setHandoffTokenOpen, refreshActiveRun } = useWorkspace();
  const [phone, setPhone] = useState('0977888999');
  const [otpCode, setOtpCode] = useState('123456');
  const [biometricMatch, setBiometricMatch] = useState(true);
  const [phoneCheckMsg, setPhoneCheckMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!handoffTokenOpen) return null;

  const handleCheckPhone = async () => {
    const res = await apiClient.checkHandoffPhone(handoffTokenOpen, phone);
    setPhoneCheckMsg(res.message);
  };

  const handleVerify = async () => {
    setErrorMsg(null);
    try {
      await apiClient.verifyHandoff(handoffTokenOpen, { phone, otpCode, biometricMatch });
      await refreshActiveRun();
      setHandoffTokenOpen(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Xác thực thất bại');
    }
  };

  const handleSimulateExpiry = async () => {
    await apiClient.simulateTtlExpiry(handoffTokenOpen);
    await refreshActiveRun();
    setHandoffTokenOpen(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Customer Handoff Portal (1-Time)</h3>
            <p className="text-xs text-slate-400">Gắn SĐT chính chủ mới + OTP + Face/NFC (TTL 30m)</p>
          </div>
          <button
            type="button"
            onClick={() => setHandoffTokenOpen(null)}
            className="text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 text-xs">
          <label className="block text-slate-300">Số điện thoại chính chủ mới</label>
          <div className="flex gap-2">
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-white"
            />
            <button
              type="button"
              onClick={() => void handleCheckPhone()}
              className="rounded-lg border border-slate-600 px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
            >
              Check trùng
            </button>
          </div>
          {phoneCheckMsg && <div className="text-cyan-300">{phoneCheckMsg}</div>}
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">SMS OTP (Demo: 123456)</label>
            <input
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-white"
            />
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 text-slate-200 cursor-pointer pb-1.5">
              <input
                type="checkbox"
                checked={biometricMatch}
                onChange={(e) => setBiometricMatch(e.target.checked)}
              />
              Face / NFC Khớp
            </label>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-center gap-1.5 rounded bg-rose-950/70 border border-rose-700 p-2 text-xs text-rose-200">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            {errorMsg}
          </div>
        )}

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleVerify()}
            className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 py-2 text-xs font-semibold text-white"
          >
            Xác thực Kép &amp; Kích hoạt Ví (Resume Saga Pha 2)
          </button>

          <button
            type="button"
            onClick={() => void handleSimulateExpiry()}
            className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-amber-600/60 bg-amber-950/30 hover:bg-amber-900/40 py-2 text-xs text-amber-200"
          >
            <Clock className="h-3.5 w-3.5" />
            Mô phỏng hết hạn TTL (Expire Now → Rollback)
          </button>
        </div>
      </div>
    </div>
  );
}

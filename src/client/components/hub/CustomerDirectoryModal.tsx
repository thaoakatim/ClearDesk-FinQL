import { useEffect, useMemo, useState } from 'react';
import { GitMerge, Search, Users } from 'lucide-react';
import type { CustomerDirectoryItem } from '@shared/types';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { SkeletonCard } from '@client/components/common/Skeleton';
import { Button, Modal, Pill, type PillTone } from '@client/components/ui';
import { useWorkspace } from '@client/context/workspace-context';
import { apiClient } from '@client/lib/api-client';
import { notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatVnd } from '@client/lib/format';
import { useNavigation } from '@client/navigation/navigation-context';

export interface CustomerDirectoryModalProps {
  open: boolean;
  onClose: () => void;
}

const TITLE_ID = 'customer-directory-title';

function pb1StatusBadge(customer: CustomerDirectoryItem): { label: string; tone: PillTone } {
  const hasPayLater = customer.wallets.some((w) => w.paylater_debt_vnd > 0);
  if (hasPayLater) return { label: 'Chặn: Dư nợ Ví Trả Sau', tone: 'danger' };
  const hasPendingSavings = customer.wallets.some((w) => w.savings_pending_withdrawal_vnd > 0);
  if (hasPendingSavings) return { label: 'Chặn: Túi Thần Tài đang rút', tone: 'danger' };
  const highAto = customer.wallets.some((w) => w.ato_risk_score > 80);
  if (highAto) return { label: 'Cảnh báo: Nguy cơ chiếm đoạt', tone: 'warning' };
  if (customer.wallets.length >= 2) return { label: 'Đủ điều kiện hợp nhất', tone: 'success' };
  return { label: '1 ví · kiểm tra trùng thiết bị', tone: 'info' };
}

/**
 * Customer & wallet directory (GET /api/sandbox/customers) so staff can inspect all seeded customers
 * and launch a 1-click wallet consolidation check for any customer.
 */
export function CustomerDirectoryModal({ open, onClose }: CustomerDirectoryModalProps) {
  const { persona, reloadTickets } = useWorkspace();
  const { openRun } = useNavigation();

  const [customers, setCustomers] = useState<CustomerDirectoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [query, setQuery] = useState('');
  const [launchingCif, setLaunchingCif] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void apiClient
      .listCustomers(persona.id)
      .then((rows) => {
        if (!cancelled) setCustomers(rows);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(toApiError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, persona.id]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.cif_id.toLowerCase().includes(q) ||
        c.full_name.toLowerCase().includes(q) ||
        c.national_id_12.toLowerCase().includes(q) ||
        c.wallets.some((w) => w.account_id.toLowerCase().includes(q) || w.phone.toLowerCase().includes(q)),
    );
  }, [customers, query]);

  const handleCheckPb1 = async (customer: CustomerDirectoryItem) => {
    const subjectRef = customer.wallets[0]?.account_id ?? customer.cif_id;
    setLaunchingCif(customer.cif_id);
    try {
      const created = await apiClient.createTicket(
        {
          playbook_type: 'PLAYBOOK_1_CONSOLIDATION',
          channel: 'HOTLINE',
          severity: 'P1_CONSOLIDATION',
          subject_ref_id: subjectRef,
          title: `Kiểm tra hợp nhất ví cho ${customer.full_name} (${customer.cif_id})`,
          description: `Kiểm tra cụm ví và điều kiện hợp nhất cho hồ sơ ${customer.cif_id} (${customer.wallets.length} ví trực thuộc).`,
        },
        persona.id,
      );
      void reloadTickets();
      onClose();
      openRun(created.runId);
    } catch (err) {
      notifyApiError(toApiError(err), 'Không tạo được phiên kiểm tra Hợp nhất ví');
    } finally {
      setLaunchingCif(null);
    }
  };

  return (
    <Modal open={open} onClose={onClose} width={760} labelledBy={TITLE_ID} className="flex max-h-[86dvh] flex-col p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="flex items-center gap-2">
          <Users className="size-5 text-momo-pink-plus2" aria-hidden="true" />
          <h2 id={TITLE_ID} className="type-h2 text-ink">
            Dữ liệu khách hàng &amp; ví (kiểm tra Hợp nhất ví)
          </h2>
        </div>
        <Pill tone="neutral" className="num-tabular">
          {filtered.length} khách hàng
        </Pill>
      </div>

      <div className="relative mt-3">
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm theo tên, mã khách (CIF-…), mã ví hoặc SĐT…"
          className="h-10 w-full rounded-full border border-line bg-subtle pl-9 pr-4 text-sm text-ink placeholder:text-ink-muted focus:border-momo-pink-plus2 focus:bg-surface focus:outline-none focus:ring-3 focus:ring-momo-pink-minus2"
        />
      </div>

      <div className="mt-3 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1 [scrollbar-width:thin]">
        {loading && (
          <div className="space-y-2">
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </div>
        )}
        {!loading && error && <ErrorNotice error={error} />}
        {!loading && !error && filtered.length === 0 && (
          <p className="type-body py-8 text-center text-ink-muted">Không tìm thấy khách hàng phù hợp.</p>
        )}
        {!loading &&
          !error &&
          filtered.map((customer) => {
            const badge = pb1StatusBadge(customer);
            return (
              <div
                key={customer.cif_id}
                className="space-y-2 rounded-card border border-momo-pink-minus1/85 bg-surface p-3.5 shadow-card"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-bold text-ink">{customer.full_name}</span>
                      <span className="font-mono text-xs text-ink-muted">{customer.cif_id}</span>
                      <span className="font-mono text-xs text-ink-muted">CCCD: {customer.national_id_12}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={badge.tone}>{badge.label}</Pill>
                    <Button
                      variant="secondary-brand"
                      size="sm"
                      loading={launchingCif === customer.cif_id}
                      disabled={launchingCif !== null}
                      onClick={() => void handleCheckPb1(customer)}
                      leftIcon={<GitMerge className="size-3.5" aria-hidden="true" />}
                    >
                      Kiểm tra Hợp nhất ví
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {customer.wallets.map((w) => (
                    <div key={w.account_id} className="rounded-tile border border-line bg-subtle px-3 py-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-ink">{w.account_id}</span>
                        <span className="font-mono text-ink-secondary">{w.phone}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-ink-muted">
                        <span className="num-tabular">Số dư: {formatVnd(w.available_vnd)}</span>
                        {w.paylater_debt_vnd > 0 && (
                          <span className="num-tabular font-semibold text-danger-text">
                            Ví Trả Sau: {formatVnd(w.paylater_debt_vnd)}
                          </span>
                        )}
                        {w.savings_pending_withdrawal_vnd > 0 && (
                          <span className="num-tabular font-semibold text-danger-text">
                            Túi Thần Tài chờ rút: {formatVnd(w.savings_pending_withdrawal_vnd)}
                          </span>
                        )}
                        {w.ato_risk_score > 80 && (
                          <span className="num-tabular font-semibold text-warning-text">
                            Nguy cơ chiếm đoạt: {w.ato_risk_score}/100
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-ink-disabled">
                        Thiết bị: {w.device_fingerprint}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
      </div>
    </Modal>
  );
}

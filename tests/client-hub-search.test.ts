import { describe, expect, it } from 'vitest';
import type { PlaybookType, TicketListItem, TicketSeverity, TicketStatus } from '../src/shared/types';
// Client unit tests (design.md: `tests/client-*.test.ts`) test pure client modules on purpose, so the
// server/test import restriction is lifted for these imports. Relative paths because the
// server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import {
  FEATURE_TILES,
  TICKET_PREVIEW_LIMIT,
  aiPillLabel,
  countOpenTickets,
  countWaitingHuman,
  filterFeatureTiles,
  filterTickets,
  findPendingHandoffToken,
  foldText,
  looksLikeSensitiveNumber,
  personaInitials,
  previewTickets,
  roleLabel,
  severityBadge,
  ticketStatusMeta,
} from '../src/client/components/hub/hub-logic';
// eslint-disable-next-line no-restricted-imports
import { SCENARIO_OPTIONS } from '../src/client/components/hub/scenario-catalog';
// eslint-disable-next-line no-restricted-imports
import {
  AI_LABELS,
  FEATURE_TITLES,
  PLAYBOOK_NAMES,
  QUICK_ACTION_LABELS,
  ROLE_HINTS,
  TAB_LABELS,
} from '../src/client/lib/copy/terms';

function ticket(
  id: string,
  overrides: Partial<TicketListItem> & { status?: TicketStatus; severity?: TicketSeverity; playbook_type?: PlaybookType } = {},
): TicketListItem {
  return {
    ticket_id: id,
    session_id: 's1',
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    playbook_type: 'PLAYBOOK_1_CONSOLIDATION',
    status: 'OPEN',
    subject_ref_id: 'CIF-1001',
    title: 'Hai ví trùng danh tính',
    description: '',
    decision_brief_json: null,
    created_at: '2026-01-01T00:00:00.000Z',
    latest_run_id: `RUN-${id}`,
    ...overrides,
  };
}

describe('hub search matching', () => {
  it('folds case and Vietnamese diacritics', () => {
    expect(foldText('  Phong TỎA  Đột xuất ')).toBe('phong toa dot xuat');
  });

  it('shows every tile for an empty query and matches accent-insensitively', () => {
    expect(filterFeatureTiles(FEATURE_TILES, '  ')).toHaveLength(8);
    expect(filterFeatureTiles(FEATURE_TILES, 'thua ke').map((t) => t.id)).toEqual(['pb4']);
    expect(filterFeatureTiles(FEATURE_TILES, 'hợp nhất').map((t) => t.id)).toEqual(['pb1']);
    expect(filterFeatureTiles(FEATURE_TILES, 'NHẬT KÝ').map((t) => t.id)).toEqual(['audit']);
    expect(filterFeatureTiles(FEATURE_TILES, 'audit log').map((t) => t.id)).toEqual(['audit']);
    expect(filterFeatureTiles(FEATURE_TILES, 'zzz-nothing')).toEqual([]);
  });

  it('keeps the 8 tile ids, shows only the approved names and has no description line', () => {
    expect(FEATURE_TILES.map((t) => t.id)).toEqual(['pb1', 'pb2', 'pb3', 'pb4', 'handoff', 'insider', 'scenarios', 'audit']);
    expect(FEATURE_TILES.map((t) => t.title)).toEqual([
      'Hợp nhất ví',
      'Tra soát giao dịch',
      'Chặn tiền lừa đảo',
      'Thừa kế ví',
      'Khách xác thực SĐT mới',
      'Bảo vệ dữ liệu khách',
      'Nạp ticket mẫu',
      'Tasks & Audit log',
    ]);
    expect(FEATURE_TILES.filter((t) => t.isNew).map((t) => t.id)).toEqual(['pb4']);
    for (const tile of FEATURE_TILES) expect(tile).not.toHaveProperty('subtitle');
  });

  it('search keywords are plain Vietnamese words: no PB codes and no "playbook"', () => {
    for (const tile of FEATURE_TILES) expect(foldText(tile.keywords)).not.toMatch(/\bpb\d\b|playbook/);
    expect(filterFeatureTiles(FEATURE_TILES, 'pb1')).toEqual([]);
    expect(filterFeatureTiles(FEATURE_TILES, 'playbook')).toEqual([]);
  });

  it('treats 9 to 12 digits as a CCCD/phone: no tile matches and tickets match only by subject id', () => {
    expect(looksLikeSensitiveNumber('079 123 456 789')).toBe(true);
    expect(looksLikeSensitiveNumber('0901234567')).toBe(true);
    expect(looksLikeSensitiveNumber('12345678')).toBe(false);
    expect(looksLikeSensitiveNumber('TXN-123456789')).toBe(false);
    expect(filterFeatureTiles(FEATURE_TILES, '079123456789')).toEqual([]);

    const tickets = [
      ticket('T-1', { subject_ref_id: '079123456789' }),
      ticket('T-2', { title: 'Khách báo 079123456789 bị khóa', subject_ref_id: 'CIF-2002' }),
    ];
    expect(filterTickets(tickets, '079123456789').map((t) => t.ticket_id)).toEqual(['T-1']);
  });

  it('matches tickets by id, title, subject, plain workflow name and priority label', () => {
    const tickets = [
      ticket('TCK-100', { title: 'Gộp ví khách A', subject_ref_id: 'CIF-1001' }),
      ticket('TCK-200', {
        title: 'Hồ sơ di sản',
        subject_ref_id: 'CIF-ESTATE-7',
        playbook_type: 'PLAYBOOK_4_ESTATE',
        severity: 'P2_ESTATE_SETTLEMENT',
      }),
    ];
    expect(filterTickets(tickets, 'tck-200').map((t) => t.ticket_id)).toEqual(['TCK-200']);
    expect(filterTickets(tickets, 'GOP VI').map((t) => t.ticket_id)).toEqual(['TCK-100']);
    expect(filterTickets(tickets, 'estate-7').map((t) => t.ticket_id)).toEqual(['TCK-200']);
    // The workflow name is not in either title, so these hits come from the plain workflow name.
    expect(filterTickets(tickets, 'thua ke vi').map((t) => t.ticket_id)).toEqual(['TCK-200']);
    expect(filterTickets(tickets, 'hop nhat').map((t) => t.ticket_id)).toEqual(['TCK-100']);
    expect(filterTickets(tickets, 'thuong').map((t) => t.ticket_id)).toEqual(['TCK-200']);
    expect(filterTickets(tickets, '')).toHaveLength(2);
  });

  it('no longer finds tickets by PB codes or "playbook"', () => {
    const tickets = [ticket('TCK-200', { playbook_type: 'PLAYBOOK_4_ESTATE', severity: 'P2_ESTATE_SETTLEMENT' })];
    expect(filterTickets(tickets, 'pb4')).toEqual([]);
    expect(filterTickets(tickets, 'playbook')).toEqual([]);
  });
});

describe('hub ticket presentation', () => {
  it('maps severities to the plain priority labels', () => {
    expect(severityBadge('P0_SCAM_FREEZE')).toEqual({ label: 'Khẩn cấp', tone: 'danger' });
    expect(severityBadge('P1_CONSOLIDATION')).toEqual({ label: 'Cao', tone: 'warning' });
    expect(severityBadge('P1_MONEY_STUCK')).toEqual({ label: 'Cao', tone: 'warning' });
    expect(severityBadge('P2_ESTATE_SETTLEMENT')).toEqual({ label: 'Thường', tone: 'info' });
  });

  it('labels every ticket status in plain Vietnamese', () => {
    const expected: Record<TicketStatus, string> = {
      OPEN: 'Mới tạo',
      INVESTIGATING: 'Đang kiểm tra',
      WAITING_HUMAN: 'Chờ duyệt',
      WAITING_CUSTOMER: 'Chờ khách',
      RESOLVED: 'Đã xử lý',
      ESCALATED: 'Đã chuyển cấp',
    };
    for (const [status, label] of Object.entries(expected)) {
      expect(ticketStatusMeta(status as TicketStatus).label).toBe(label);
    }
    expect(ticketStatusMeta('WAITING_HUMAN').tone).toBe('warning');
    expect(ticketStatusMeta('ESCALATED').tone).toBe('danger');
  });

  it('counts open (not RESOLVED) and waiting-for-decision tickets', () => {
    const tickets = [
      ticket('A', { status: 'WAITING_HUMAN' }),
      ticket('B', { status: 'RESOLVED' }),
      ticket('C', { status: 'ESCALATED' }),
      ticket('D', { status: 'WAITING_HUMAN' }),
    ];
    expect(countOpenTickets(tickets)).toBe(3);
    expect(countWaitingHuman(tickets)).toBe(2);
  });

  it('previews the newest 6 tickets and counts the ones left out', () => {
    const many = Array.from({ length: 8 }, (_, i) => ticket(`T-${i}`, { created_at: `2026-01-0${i + 1}T00:00:00.000Z` }));
    const preview = previewTickets(many);
    expect(TICKET_PREVIEW_LIMIT).toBe(6);
    expect(preview.items.map((t) => t.ticket_id)).toEqual(['T-7', 'T-6', 'T-5', 'T-4', 'T-3', 'T-2']);
    expect(preview.total).toBe(8);
    expect(preview.hidden).toBe(2);
    expect(previewTickets(many, 20).hidden).toBe(0);
    expect(previewTickets([])).toEqual({ items: [], total: 0, hidden: 0 });
  });

  it('builds initials from the last two words of the name', () => {
    expect(personaInitials('Nguyễn Thu Trang')).toBe('TT');
    expect(personaInitials('Hoàng Đức Minh')).toBe('ĐM');
    expect(personaInitials('Linh')).toBe('L');
  });

  it('names the staff roles and says in one line what each may see', () => {
    expect(roleLabel('CSKH_TIER1')).toBe('HTKH tuyến dưới');
    expect(roleLabel('RISK_OPS_TIER2')).toBe('Risk Ops Hội sở');
    expect(ROLE_HINTS.CSKH_TIER1).toBe('Xem thông tin đã che');
    expect(ROLE_HINTS.RISK_OPS_TIER2).toBe('Xem đầy đủ, có ghi Audit log');
  });
});

describe('live AI pill label', () => {
  const base = {
    status: 'ok' as const,
    service: 'x',
    version: '1',
    uptimeSeconds: 1,
    checks: {
      database: 'connected' as const,
      backgroundWorker: 'running' as const,
      workerHeartbeatAgeMs: 10,
      aiProvider: 'bedrock' as const,
      aiProviderConfigured: true,
    },
  };

  it('prefers the provider that answered last, then the configured one', () => {
    expect(aiPillLabel(base, 'online')).toBe('Nova Lite');
    expect(aiPillLabel({ ...base, checks: { ...base.checks, aiLastAnsweredBy: 'gemini' } }, 'online')).toBe('Gemini');
    expect(aiPillLabel({ ...base, checks: { ...base.checks, aiLastAnsweredBy: 'fallback' } }, 'online')).toBe('AI dự phòng');
    expect(aiPillLabel({ ...base, checks: { ...base.checks, aiLastAnsweredBy: null, aiProvider: 'gemini' } }, 'online')).toBe('Gemini');
    expect(aiPillLabel({ ...base, checks: { ...base.checks, aiProvider: 'fallback' } }, 'online')).toBe(AI_LABELS.fallback);
  });

  it('shows "Mất kết nối" when the poll failed and "Đang kiểm tra" while there is no answer yet', () => {
    expect(aiPillLabel(base, 'offline')).toBe('Mất kết nối');
    expect(aiPillLabel(null, 'offline')).toBe('Mất kết nối');
    expect(aiPillLabel(null, 'loading')).toBe('Đang kiểm tra');
  });
});

describe('pending handoff token lookup', () => {
  const pb1Old = ticket('OLD', { created_at: '2026-01-01T00:00:00.000Z', latest_run_id: 'RUN-OLD' });
  const pb1New = ticket('NEW', { created_at: '2026-01-02T00:00:00.000Z', latest_run_id: 'RUN-NEW' });
  const pb3 = ticket('PB3', { playbook_type: 'PLAYBOOK_3_SCAM_FREEZE', created_at: '2026-01-03T00:00:00.000Z', latest_run_id: 'RUN-PB3' });

  it('returns null when no PB1 run has a token', () => {
    expect(findPendingHandoffToken([pb1Old, pb1New], {}, null)).toBeNull();
    expect(findPendingHandoffToken([pb3], { 'RUN-PB3': 'tok-pb3' }, null)).toBeNull();
  });

  it('prefers the newest PB1 run with a remembered token', () => {
    const tokens = { 'RUN-OLD': 'tok-old', 'RUN-NEW': 'tok-new' };
    expect(findPendingHandoffToken([pb1Old, pb1New, pb3], tokens, null)).toBe('tok-new');
  });

  it('uses the pending handoff of the open PB1 run first', () => {
    const active = {
      run: { run_id: 'RUN-OLD', playbook_type: 'PLAYBOOK_1_CONSOLIDATION' as const },
      customerHandoff: { status: 'PENDING' as const, demo_handoff_token: 'tok-active' },
    };
    expect(findPendingHandoffToken([pb1Old, pb1New], { 'RUN-NEW': 'tok-new' }, active)).toBe('tok-active');
  });

  it('skips a run whose loaded handoff is no longer pending', () => {
    const active = {
      run: { run_id: 'RUN-NEW', playbook_type: 'PLAYBOOK_1_CONSOLIDATION' as const },
      customerHandoff: { status: 'VERIFIED' as const, demo_handoff_token: 'tok-new' },
    };
    const tokens = { 'RUN-NEW': 'tok-new', 'RUN-OLD': 'tok-old' };
    expect(findPendingHandoffToken([pb1Old, pb1New], tokens, active)).toBe('tok-old');
  });
});

describe('scenario catalog', () => {
  it('lists all 8 scenarios once, grouped under the plain workflow names (no PB tag)', () => {
    const ids = SCENARIO_OPTIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(8);
    expect(ids).toContain('estate-phase2-notarized-settle');
    expect(SCENARIO_OPTIONS.map((s) => s.group)).toEqual([
      'Hợp nhất ví',
      'Hợp nhất ví',
      'Hợp nhất ví',
      'Hợp nhất ví',
      'Tra soát giao dịch',
      'Chặn tiền lừa đảo',
      'Thừa kế ví',
      'Thừa kế ví',
    ]);
    for (const option of SCENARIO_OPTIONS) {
      expect(option).not.toHaveProperty('tag');
      expect(option.label.length).toBeGreaterThan(0);
      expect(option.description.length).toBeGreaterThan(0);
    }
  });
});

describe('plain-language terms', () => {
  it('names the bottom tabs; the ids stay HOME, FINQL_CHAT and PROFILE', () => {
    expect(TAB_LABELS).toEqual({ HOME: 'Trang chủ', FINQL_CHAT: 'Trợ lý', PROFILE: 'Tôi' });
  });

  it('names the quick actions', () => {
    expect(QUICK_ACTION_LABELS).toEqual({
      scenarios: 'Nạp ticket mẫu',
      scan: 'Quét giấy tờ (OCR)',
      finql: 'FinQL Console',
      audit: 'Tasks & Audit log',
    });
  });

  it('names the four workflows and reuses them for the first four tiles', () => {
    expect(PLAYBOOK_NAMES).toEqual({
      PLAYBOOK_1_CONSOLIDATION: 'Hợp nhất ví',
      PLAYBOOK_2_RECONCILE: 'Tra soát giao dịch',
      PLAYBOOK_3_SCAM_FREEZE: 'Chặn tiền lừa đảo',
      PLAYBOOK_4_ESTATE: 'Thừa kế ví',
    });
    expect([FEATURE_TITLES.pb1, FEATURE_TITLES.pb2, FEATURE_TITLES.pb3, FEATURE_TITLES.pb4]).toEqual(Object.values(PLAYBOOK_NAMES));
  });
});

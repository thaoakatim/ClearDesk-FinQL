import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { BANNED_TERMS, type BannedTerm } from './helpers/banned-terms';

/**
 * Copy guard (plan 05, section 2): the staff UI must show plain Vietnamese, not the technical words the plan
 * replaced (Playbook, Saga, Hash-chain, Tier 1, ...). The words the plan keeps on purpose (ticket, Tasks,
 * Audit log, OCR, FinQL Console, Nova Lite) are not banned.
 *
 * What is scanned: the text a person can read, found with the TypeScript parser, so identifiers, imports,
 * comments, type literals, object keys and `console.*` calls are never looked at. That means string literals
 * (quotes and template text), JSX text and JSX attribute strings.
 *
 * HOW A TASK WIDENS THE GUARD: add the files or folders it has rewritten to `SCAN_TARGETS`. Nothing else is
 * needed. If a file cannot be cleaned yet, list it in `EXEMPT_FILES` (or one string in `EXEMPT_TEXTS`) with a
 * reason. Task 16 scans all of `src/client` and removes the exemptions that have no good reason.
 */

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** ADD NEW PATHS HERE: files or folders relative to the repo root. Folders are scanned for .ts and .tsx files. */
const SCAN_TARGETS: readonly string[] = [
  // Task 1: the Home page.
  'src/client/components/hub',
  'src/client/components/shell',
  // All three tab views (Trang chủ, Trợ lý, Tôi): the last two are the work of task 5.
  'src/client/components/views',
  'src/client/lib/copy',
  // Task 2: the workflow frame, navigation and layout. The step bodies in components/wizard/steps are rewritten
  // by later tasks, so each of those tasks adds its own folder; the frame files are listed one by one on purpose.
  'src/client/components/wizard/action-bar-state.ts',
  'src/client/components/wizard/brief-dock-state.ts',
  'src/client/components/wizard/CaseBriefDock.tsx',
  'src/client/components/wizard/CopilotDrawer.tsx',
  'src/client/components/wizard/step-registry.tsx',
  'src/client/components/wizard/StepWizardShell.tsx',
  'src/client/components/wizard/UnsavedExitModal.tsx',
  'src/client/components/wizard/WizardActionBar.tsx',
  'src/client/components/wizard/WizardProgressBar.tsx',
  'src/client/components/wizard/WizardSubHeader.tsx',
  'src/client/navigation',
  'src/client/components/layout',
  // The staff role names live in the shared contract (ROLE_LABELS) but only the staff UI shows them.
  'src/shared/types/rbac.ts',
  // Task 3: "Tiến độ thực hiện", the Audit log, the shared badges and labels, and the permission names. The permission
  // labels and refusal reasons live in the shared contract but only the staff UI and its 403 messages show them.
  'src/client/components/case/ActivityLog.tsx',
  'src/client/components/case/activity-log-logic.ts',
  'src/client/components/case/SagaProgressCard.tsx',
  'src/client/components/case/saga-progress.ts',
  'src/client/components/common',
  'src/client/lib/run-rules.ts',
  'src/shared/permissions.ts',
  // Task 4 & Task 17–19: "Tasks & Audit log" full-screen view and trace diagram modules.
  // `lib/copy` above also holds the new task labels.
  'src/client/components/trace',
  'src/client/components/ui/Drawer.tsx',
  'src/client/lib/use-now.ts',
  // Task 5: the "Trợ lý" tab (ticket picker and the assistant pane with "Hỏi trợ lý", FinQL Console and Tasks & Audit
  // log, also used by the assistant drawer of the workflow) and the "Tôi" tab. The guide of the exam judges
  // (hub/GuidedTourSheet.tsx and hub/tour-steps.ts) is covered by the `hub` folder at the top.
  'src/client/components/copilot',
  'src/client/components/finql-chat',
  'src/client/components/profile',
  // Task 6: the cards that show text the server writes: "Tóm tắt và gợi ý của AI", "Kết quả kiểm tra điều kiện" and the
  // escalation notice. They are listed one by one on purpose: the other files of `case/` (RunHeaderCard, ApprovalBar,
  // and the folders playbooks/, estate/, ocr/) belong to the step tasks that rewrite them (7, 9, 12, 14 and 15).
  'src/client/components/case/DecisionBriefCard.tsx',
  'src/client/components/case/brief-parts.ts',
  'src/client/components/case/PolicyCard.tsx',
  'src/client/components/case/policy-check-items.ts',
  'src/client/components/case/EscalationCard.tsx',
  // Task 7 & Task 8: PB1 (all 4 steps), ApprovalBar, ConsolidationView, and customer handoff.
  'src/client/components/case/ApprovalBar.tsx',
  'src/client/components/case/playbooks/ConsolidationView.tsx',
  'src/client/components/case/playbooks/match-score.ts',
  'src/client/components/wizard/steps/pb1',
  'src/client/components/handoff',
  // Task 9: PB2 (all 3 steps), ReconcileFakeBillView, and shared OCR components.
  'src/client/components/wizard/steps/pb2',
  'src/client/components/case/ocr',
  'src/client/components/case/playbooks/ReconcileFakeBillView.tsx',
];

interface FileExemption {
  /** Path relative to the repo root, with forward slashes. */
  file: string;
  reason: string;
}

/**
 * Whole files that are not cleaned yet. Each one needs a reason, must exist, must be in scope and must still break the guard.
 * None is left in the areas scanned so far (task 5 rewrote the exam walkthrough, the last one).
 */
const EXEMPT_FILES: readonly FileExemption[] = [];

interface TextExemption {
  file: string;
  /** Name of the banned term as listed in `BANNED_TERMS`. */
  term: string;
  /** Part of the offending string, enough to identify it. */
  text: string;
  reason: string;
}

/** Single strings that may keep a banned word. Each one needs a reason and must still match something. */
const EXEMPT_TEXTS: readonly TextExemption[] = [];

/* ------------------------------------------------------------------------------------------------ rules */

// The banned list of plan 05, section 2 lives in tests/helpers/banned-terms.ts, shared with tests/client-plain-language.test.ts.

/** Attributes whose value a person reads (a screen reader or a tooltip). */
const DISPLAY_ATTRIBUTES: ReadonlySet<string> = new Set([
  'title',
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'aria-placeholder',
  'placeholder',
  'alt',
  'label',
]);

/* ---------------------------------------------------------------------------------------------- scanner */

interface Finding {
  file: string;
  line: number;
  term: string;
  /** The whole offending string. */
  text: string;
  /** A short piece of it around the match, for the failure message. */
  excerpt: string;
}

function readsLikeSentence(text: string): boolean {
  return /\s|[^\u0020-\u007e]/.test(text);
}

function matchTerm(rule: BannedTerm, text: string, displayContext: boolean): RegExpExecArray | null {
  const exact = rule.pattern.exec(text);
  if (exact || !rule.loose) return exact;
  if (!displayContext && !readsLikeSentence(text)) return null;
  return new RegExp(rule.pattern.source, 'i').exec(text);
}

function excerptAround(text: string, index: number): string {
  return text
    .slice(Math.max(0, index - 24), index + 48)
    .replace(/\s+/g, ' ')
    .trim();
}

function isConsoleCall(node: ts.Node): boolean {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === 'console'
  );
}

/** Strings that are code, not copy: object keys, `obj['key']` and `import('./file')`. */
function isCodeString(node: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral): boolean {
  const parent = node.parent;
  if (
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isEnumMember(parent)) &&
    (parent.name as ts.Node) === node
  ) {
    return true;
  }
  if (ts.isElementAccessExpression(parent) && parent.argumentExpression === node) return true;
  return ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword;
}

/** Name of the JSX attribute this string is the value of (`title="x"` or `title={'x'}`), else null. */
function jsxAttributeName(node: ts.Node): string | null {
  let holder: ts.Node | undefined = node.parent;
  if (holder && ts.isJsxExpression(holder)) holder = holder.parent;
  return holder && ts.isJsxAttribute(holder) ? holder.name.getText() : null;
}

/** Banned words found in the readable text of one source file. */
function scanSource(file: string, source: string): Finding[] {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true, kind);
  const findings: Finding[] = [];

  const report = (text: string, displayContext: boolean, positionOf: (matchIndex: number) => number) => {
    for (const rule of BANNED_TERMS) {
      const match = matchTerm(rule, text, displayContext);
      if (!match) continue;
      findings.push({
        file,
        line: sourceFile.getLineAndCharacterOfPosition(positionOf(match.index)).line + 1,
        term: rule.term,
        text,
        excerpt: excerptAround(text, match.index),
      });
    }
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isImportEqualsDeclaration(node)) return;
    if (ts.isLiteralTypeNode(node) || isConsoleCall(node)) return;

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (isCodeString(node)) return;
      const attribute = jsxAttributeName(node);
      const start = node.getStart(sourceFile);
      report(node.text, attribute !== null && DISPLAY_ATTRIBUTES.has(attribute), () => start);
      return;
    }
    if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const start = node.getStart(sourceFile);
      report(node.text, false, () => start);
      return;
    }
    if (ts.isJsxText(node)) {
      // JsxText.text is the exact source slice from `pos`, so the offset of a match is a source offset.
      report(node.text, true, (index) => node.pos + index);
      return;
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return findings;
}

/* ---------------------------------------------------------------------------------------------- files */

function toRepoPath(absolute: string): string {
  return relative(REPO_ROOT, absolute).split(sep).join('/');
}

function collectFiles(target: string): string[] {
  const absolute = join(REPO_ROOT, target);
  if (!existsSync(absolute)) return [];
  if (statSync(absolute).isDirectory()) {
    return readdirSync(absolute)
      .sort()
      .flatMap((name) => collectFiles(join(target, name)));
  }
  return /\.tsx?$/.test(absolute) && !absolute.endsWith('.d.ts') ? [toRepoPath(absolute)] : [];
}

const scannedFiles: string[] = [...new Set(SCAN_TARGETS.flatMap(collectFiles))].sort();
const exemptFileSet: ReadonlySet<string> = new Set(EXEMPT_FILES.map((e) => e.file));

function scanFile(file: string): Finding[] {
  return scanSource(file, readFileSync(join(REPO_ROOT, file), 'utf8'));
}

function isExemptText(finding: Finding): boolean {
  return EXEMPT_TEXTS.some((e) => e.file === finding.file && e.term === finding.term && finding.text.includes(e.text));
}

function describeFinding(f: Finding): string {
  return `${f.file}:${f.line} has banned word "${f.term}" in "${f.excerpt}"`;
}

/* ----------------------------------------------------------------------------------------------- tests */

describe('copy guard: configuration', () => {
  it('every scan target exists', () => {
    const missing = SCAN_TARGETS.filter((target) => !existsSync(join(REPO_ROOT, target)));
    expect(missing).toEqual([]);
  });

  it('scans the Home area for real (a mistyped path cannot make the guard pass by scanning nothing)', () => {
    expect(scannedFiles.length).toBeGreaterThanOrEqual(15);
    for (const known of [
      'src/client/components/hub/hub-logic.ts',
      'src/client/components/hub/HubHeader.tsx',
      'src/client/components/hub/RecentTicketsPanel.tsx',
      'src/client/components/shell/AppShell.tsx',
      'src/client/components/views/HomeHubView.tsx',
      'src/client/lib/copy/terms.ts',
    ]) {
      expect(scannedFiles).toContain(known);
    }
  });

  it('scans the workflow frame, navigation, layout and role names for real', () => {
    for (const known of [
      'src/client/components/wizard/StepWizardShell.tsx',
      'src/client/components/wizard/WizardSubHeader.tsx',
      'src/client/components/wizard/WizardActionBar.tsx',
      'src/client/components/wizard/WizardProgressBar.tsx',
      'src/client/components/wizard/UnsavedExitModal.tsx',
      'src/client/components/wizard/CaseBriefDock.tsx',
      'src/client/components/wizard/CopilotDrawer.tsx',
      'src/client/navigation/playbook-steps.ts',
      'src/client/navigation/navigation-context.tsx',
      'src/client/components/layout/StepLayout.tsx',
      'src/shared/types/rbac.ts',
    ]) {
      expect(scannedFiles).toContain(known);
    }
  });

  it('scans the progress card, the Audit log, the labels and the permission names for real', () => {
    for (const known of [
      'src/client/components/case/ActivityLog.tsx',
      'src/client/components/case/SagaProgressCard.tsx',
      'src/client/components/common/AiModeBadge.tsx',
      'src/client/components/common/ErrorNotice.tsx',
      'src/client/lib/copy/status-labels.ts',
      'src/client/lib/copy/saga-labels.ts',
      'src/client/lib/copy/audit-sentences.ts',
      'src/client/lib/copy/error-explainer.ts',
      'src/client/lib/run-rules.ts',
      'src/shared/permissions.ts',
    ]) {
      expect(scannedFiles).toContain(known);
    }
  });

  it('scans the trace diagram, screen views and the new task labels for real', () => {
    for (const known of [
      'src/client/components/trace/ProgressTracePanel.tsx',
      'src/client/components/trace/TraceScreen.tsx',
      'src/client/components/trace/TraceSideTabs.tsx',
      'src/client/components/trace/TraceViewSwitch.tsx',
      'src/client/components/trace/TraceLookup.tsx',
      'src/client/components/trace/TraceDiagram.tsx',
      'src/client/components/trace/TraceNodeDetail.tsx',
      'src/client/components/trace/TraceNarrative.tsx',
      'src/client/components/trace/TraceTaskList.tsx',
      'src/client/components/trace/trace-model.ts',
      'src/client/components/trace/trace-narrative.ts',
      'src/client/components/trace/trace-remedy.ts',
      'src/client/components/trace/trace-facts.ts',
      'src/client/components/trace/trace-screen-state.ts',
      'src/client/components/trace/trace-lookup.ts',
      'src/client/lib/copy/task-labels.ts',
    ]) {
      expect(scannedFiles).toContain(known);
    }
  });

  it('scans the three tab views, the assistant pane, the Tôi tab and the exam walkthrough for real', () => {
    for (const known of [
      'src/client/components/views/HomeHubView.tsx',
      'src/client/components/views/FinqlChatHubView.tsx',
      'src/client/components/views/ProfileAccountView.tsx',
      'src/client/components/copilot/CopilotFinqlPane.tsx',
      'src/client/components/copilot/CopilotChatTab.tsx',
      'src/client/components/copilot/FinqlConsoleTab.tsx',
      'src/client/components/copilot/ConsoleExplanation.tsx',
      'src/client/lib/copy/finql-console.ts',
      'src/client/components/copilot/finql-quick-tests.ts',
      'src/client/components/copilot/chat-messages.ts',
      'src/client/components/copilot/console-result.ts',
      'src/client/components/finql-chat/TicketScopeBar.tsx',
      'src/client/components/profile/StaffIdentityCard.tsx',
      'src/client/components/profile/RoleSwitcherCard.tsx',
      'src/client/components/profile/RolePermissionsSection.tsx',
      'src/client/components/profile/SandboxSessionCard.tsx',
      'src/client/components/profile/SystemHealthCard.tsx',
      'src/client/components/profile/GuidedTourShortcut.tsx',
      'src/client/components/profile/persona-info.ts',
      'src/client/components/profile/health-summary.ts',
      'src/client/components/profile/use-profile-health.ts',
      'src/client/components/hub/GuidedTourSheet.tsx',
      'src/client/components/hub/tour-steps.ts',
    ]) {
      expect(scannedFiles).toContain(known);
    }
  });

  it('scans the brief, policy and escalation cards for real', () => {
    for (const known of [
      'src/client/components/case/DecisionBriefCard.tsx',
      'src/client/components/case/brief-parts.ts',
      'src/client/components/case/PolicyCard.tsx',
      'src/client/components/case/policy-check-items.ts',
      'src/client/components/case/EscalationCard.tsx',
    ]) {
      expect(scannedFiles).toContain(known);
    }
  });

  it('every banned term has a rule that catches an example', () => {
    const examples: Record<string, string> = {
      'PB1–PB4': 'Mở PB3 để xử lý',
      Playbook: 'Chọn Playbook phù hợp',
      Saga: 'Chạy Saga',
      'Hash-chain': 'Kiểm tra Hash-Chain',
      'Policy-as-Code': 'Policy-as-Code 3 tầng',
      Idempotency: 'Idempotency-Key bị trùng',
      Outbox: 'Gửi qua Outbox',
      Handoff: 'Mở Handoff',
      'Money-Trail': 'Đồ thị Money-Trail',
      'Hard Blocker': 'Gặp Hard Blocker',
      'Human-in-the-Loop': 'Human-in-the-Loop bắt buộc',
      'Mask-on-Read': 'Mask-on-Read đang bật',
      'Tier 1 / Tier 2': 'Duyệt cấp Tier 2',
      TTL: 'TTL 30 phút',
      ATO: 'Nghi ATO',
      'Fake Bill': 'Soi Fake Bill',
      Rollback: 'Rollback bước 2',
      'FinQL Chat': 'Mở FinQL Chat',
      Sandbox: 'Đặt lại Sandbox',
      Realtime: 'Cập nhật Realtime',
      'Decision Brief': 'Xem Decision Brief',
      'Pha 1 / Pha 2': 'Xong Pha 1',
      'Face/NFC': 'Face/NFC giả lập',
      'Expire Now': 'Bấm Expire Now',
    };
    expect(Object.keys(examples).sort()).toEqual(BANNED_TERMS.map((rule) => rule.term).sort());
    for (const [term, text] of Object.entries(examples)) {
      const terms = scanSource('example.ts', `const a = ${JSON.stringify(text)};`).map((f) => f.term);
      expect(terms, `example for ${term}`).toContain(term);
    }
  });

  it('every exemption has a real reason and points at a scanned file', () => {
    for (const entry of [...EXEMPT_FILES, ...EXEMPT_TEXTS]) {
      expect(entry.reason.trim().length, `reason of ${entry.file}`).toBeGreaterThanOrEqual(30);
      expect(scannedFiles, `${entry.file} must be inside SCAN_TARGETS`).toContain(entry.file);
    }
    for (const entry of EXEMPT_TEXTS) {
      expect(BANNED_TERMS.map((rule) => rule.term), `term of ${entry.file}`).toContain(entry.term);
    }
  });

  it('no exemption is stale: an exempt file or string must still contain the banned word', () => {
    for (const entry of EXEMPT_FILES) {
      expect(scanFile(entry.file).length, `${entry.file} is clean now: remove it from EXEMPT_FILES`).toBeGreaterThan(0);
    }
    for (const entry of EXEMPT_TEXTS) {
      const hit = scanFile(entry.file).some((f) => f.term === entry.term && f.text.includes(entry.text));
      expect(hit, `"${entry.text}" in ${entry.file} no longer matches: remove it from EXEMPT_TEXTS`).toBe(true);
    }
  });
});

describe('copy guard: scanner', () => {
  const flagged = (source: string, file = 'fixture.tsx') => scanSource(file, source).map((f) => f.term);

  it('flags banned words in JSX text, JSX attributes, string literals and template text', () => {
    expect(flagged('const a = <p>Chạy Saga ngay</p>;')).toEqual(['Saga']);
    expect(flagged('const a = <button aria-label="Mở Playbook 1" />;')).toEqual(['Playbook']);
    expect(flagged("const a = 'Tier 1 duyệt';")).toEqual(['Tier 1 / Tier 2']);
    expect(flagged('const a = `Ghi ${x} vào Outbox`;')).toEqual(['Outbox']);
    expect(flagged('const a = `Outbox ${x}`;')).toEqual(['Outbox']);
    expect(flagged("const a = <button title={'Xem Rollback'} />;")).toEqual(['Rollback']);
  });

  it('flags any letter case when the text reads like a sentence', () => {
    expect(flagged("const a = 'xem hash-chain của ticket';")).toEqual(['Hash-chain']);
    expect(flagged("const a = 'đang chạy saga';")).toEqual(['Saga']);
    expect(flagged('const a = <b>handoff</b>;')).toEqual(['Handoff']);
  });

  it('does not flag ids, enum values and file names written as one token', () => {
    const source = `const ids = [
      'pb1', 'handoff', 'saga-rollback-fault', 'hash-chain', 'PLAYBOOK_1_CONSOLIDATION',
      'FROZEN_OUTBOUND', 'CSKH_TIER1', 'money-trail', 'fake-bill-edited.png', 'outbox',
    ];`;
    expect(flagged(source)).toEqual([]);
  });

  it('ignores comments, imports, identifiers, type literals, object keys and console calls', () => {
    const source = [
      "import { SagaProgressCard } from './Saga/Playbook';",
      "export { Handoff } from './Handoff';",
      '// Saga and Playbook in a comment',
      '/* Outbox */',
      '/** Handoff */',
      'const sagaHandoff = 1;',
      'function Playbook() { return null; }',
      "type Kind = 'Saga' | 'Outbox';",
      "const table = { 'Saga': 1, Handoff: 2 };",
      "console.warn('Saga bị lỗi', 'Outbox');",
      "const key = table['Playbook'];",
    ].join('\n');
    expect(flagged(source, 'fixture.ts')).toEqual([]);
  });

  it('keeps the words the plan keeps: ticket, Tasks, Audit log, OCR, FinQL Console, Nova Lite', () => {
    expect(flagged("const a = 'ticket, Tasks, Audit log, OCR, FinQL Console, Nova Lite, Gemini';")).toEqual([]);
    expect(flagged('const a = <p>Tasks &amp; Audit log: quét OCR, FinQL Console, Nova Lite</p>;')).toEqual([]);
  });

  it('reports the line of the offending text, also inside multi-line JSX text', () => {
    const source = ['const a = 1;', 'const b = (', '  <p>', '    Chạy Saga', '  </p>', ');'].join('\n');
    expect(scanSource('fixture.tsx', source).map((f) => f.line)).toEqual([4]);
  });
});

describe('copy guard: staff UI copy', () => {
  const filesToCheck = scannedFiles.filter((file) => !exemptFileSet.has(file));

  it.each(filesToCheck.map((file) => [file]))('%s shows no banned technical word', (file) => {
    const found = scanFile(file).filter((finding) => !isExemptText(finding));
    expect(found.map(describeFinding)).toEqual([]);
  });
});

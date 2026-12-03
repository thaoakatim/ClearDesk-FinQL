# Implementation Plan: MoMo 2.0 Hub & Step-by-Step Wizard UI (Batch 5A + 5B)

## Overview

Each task leaves the client compiling. Order: tokens and primitives, navigation contract, inner-card restyle with the new step panels, outer shell, hub views, wizard frame, per-playbook step content, then cleanup and the full gate. Read `design.md` (binding rules, contracts, file layout) and `docs/ui-design-system.md` (all pixel values) before every task. Until task 6 replaces them, the old workspace files stay in place and keep working.

## Tasks

- [x] 1. Foundation: MoMo 2.0 tokens and UI primitives
  - [x] 1.1 Define design tokens in `src/client/styles/index.css` and `index.html`
    - Implement all of `docs/ui-design-system.md` §0 and §7 as Tailwind v4 theme tokens (`@theme`) and CSS variables: pink scale, neutrals, semantic sets, font stacks, type scale utilities, `tabular-nums` utility, `.bg-guilloche-momo` (inline SVG or CSS pattern at opacity 0.04), safe-area helpers, 150ms `cubic-bezier(0.4,0,0.2,1)` transition, focus ring (3px `#FEC8DC`), overlay backdrop (`rgba(16,24,40,0.5)` + blur 4px), 180ms scale/slide keyframes, `prefers-reduced-motion` override
    - Keep the existing `@fontsource` imports in `main.tsx` and the favicon link; set body to `bg-[#F4F5F7] text-[#101828]`, add `<meta name="theme-color" content="#A50064">`, remove every dark class from `index.html`
    - Document the token names in a comment block at the top of the CSS
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 6.4_
  - [x] 1.2 Build shared UI primitives in `src/client/components/ui/`
    - `Card` (static, no hover lift) and `InteractiveCard` (lift per spec §7), `Pill` (micro badge, tones: brand, success, warning, danger, info, neutral), `Button` (variants: primary, danger, secondary-brand, outline, back, ghost, exit; sizes; `loading`; exact states of §7), `IconTile` (squircle with tint)
    - `Modal` (centered, radius 20, backdrop, 180ms animation, Escape to close, backdrop click option, `role="dialog"`, `aria-modal`, focus the first safe control, restore focus on close), `BottomSheet` (mobile) and `Drawer` (right slide-over: 520px desktop, 100vw mobile), all sharing one overlay implementation
    - Pure presentational, props in English, strings supplied by callers; add a tiny `cx` class-join helper if none exists
    - _Requirements: 1.1, 1.2, 5.4, 5.5, 6.4_

- [x] 2. Navigation and wizard contracts
  - [x] 2.1 Navigation context, step lists and `deriveInitialStep`
    - Create `src/client/navigation/playbook-steps.ts` (step lists with the exact counts and Vietnamese titles/subtitles of design.md and requirements 4) and `src/client/navigation/navigation-context.tsx` per the contract in design.md; read `context/workspace-context.tsx` to reuse `activeRunId`, `activeRunDetail`, `selectRunById`, `injectScenario`, `tickets` and persona fields; do not duplicate fetching
    - Implement and export the pure `deriveInitialStep(playbook, detail)`; add `tests/client-navigation.test.ts` covering each playbook (fresh run, approved, saga running or done, PB4 with a confirmed notarized result) and the step counts; add the `@client` alias to `vitest.config.ts` if missing
    - _Requirements: 3.1, 4.1, 4.2, 4.3, 4.4_
  - [x] 2.2 Wizard guard and action hooks
    - Create `src/client/components/wizard/wizard-controls.tsx` with `WizardControlsProvider`, `useWizardGuard(flag)` and `useWizardAction(config)` per the design contract, plus `hasUnsavedChanges` derivation consumed by the navigation `requestExit`
    - Create `src/client/components/wizard/step-registry.tsx` exporting `renderStepBody(playbook, stepId, detail)`, which dispatches to four stub modules created now: `steps/Pb1Steps.tsx`, `Pb2Steps.tsx`, `Pb3Steps.tsx`, `Pb4Steps.tsx`, each exporting a `renderPbNStep(stepId, detail)` function that returns a clearly marked placeholder. Tasks 6.1 to 6.4 then edit only their own file and never touch the registry; add a unit test for the guard OR-logic if it is implemented as pure functions
    - _Requirements: 3.5, 3.6_

- [x] 3. Restyle inner cards and add step panels (keep exports, props and data flow)
  - [x] 3.1 Restyle shared and static case cards
    - Files: `components/common/*` (Skeleton, ErrorNotice, CopyButton, RoleBadge, AiModeBadge; Lightbox: max-width 720px / 92vw, radius 20, image `max-h-[70vh] object-contain`), `case/{RunHeaderCard,PolicyCard,DecisionBriefCard,EscalationCard,SagaProgressCard,ApprovalBar}.tsx`
    - Use the `ui/` primitives where they fit; static cards never lift; Saga step states use the semantic palette and make `FROZEN_OUTBOUND`, `FROZEN_ESTATE_HOLD` and `CLOSED_ESTATE_SETTLED` readable; export any private pure helper of `ApprovalBar` that decides buttons/labels per persona and phase (do not change it)
    - Remove slate and neon classes; ids, hashes, FinQL text and masked values use the mono font; VND uses `tabular-nums`
    - _Requirements: 1.1, 1.2, 1.4, 4.5, 5.4_
  - [x] 3.2 Restyle OCR and estate sub-cards
    - Files: `case/ocr/*` and `case/estate/*` (existing). Interactive sample tiles and history rows lift on hover; confirm forms, danger/warning/success boxes use the semantic palette; keep the rules about masked CCCD and the `OcrConfirmForm` logic untouched
    - _Requirements: 1.1, 1.2, 4.5_
  - [x] 3.3 Restyle the Copilot / FinQL / Tasks & Audit pane and add the quick buttons
    - Files: `copilot/*`. `CopilotFinqlPane` becomes 3 pill tabs (`Copilot AI`, `FinQL Console`, `Tasks & Audit`) on a white 16px card; only the DSL textarea and code blocks stay dark (`#1D2939` / `#FFEFF4`)
    - `FinqlConsoleTab`: both quick buttons `Test chặn DELETE` (loads `DELETE FROM wallet_accounts`, expects `ERR_FINQL_MUTATION_FORBIDDEN`) and `Test NĐ 13 (ACC-VIP-999)` (use a query shape that the scope guard rejects with `ERR_FINQL_OUT_OF_TICKET_SCOPE`; check `src/server/finql/scope-guard.ts` and `tests/finql-security.test.ts`); show `errorCode` and message on `FAILED_VALIDATION` in a danger box with the hint that `SOC_INSIDER_THREAT_ALERT` was logged
    - `TasksAuditTab`: `SOC_INSIDER_THREAT_ALERT` rows danger, `PII_UNMASKED_VIEW` rows pink (`#FFEFF4` / `#A50064`), `ROLE_SWITCHED` and `OCR_CONFIRMED_BY_HUMAN` readable, hashes and ids mono
    - _Requirements: 5.1, 5.2, 1.4_
  - [x] 3.4 Restyle the Customer Handoff modal, panel and public page
    - Files: `handoff/*`. `CustomerHandoffModal`: 440px centered on desktop and a bottom sheet on mobile (top radius 20), header gradient `linear-gradient(135deg,#A50064 0%,#F95396 100%)`, TTL countdown (`tabular-nums`), amber `Expire Now`, Escape and backdrop close, shared overlay animation (reuse `ui/Modal` and `ui/BottomSheet`); keep all logic and the `Face/NFC — GIẢ LẬP DEMO` label (as an info pill)
    - `CustomerHandoffPage` and `HandoffVerificationPanel`: MoMo light, 440px mobile layout, no `X-Demo-Session` dependency (unchanged)
    - _Requirements: 5.3, 5.6_
  - [x] 3.5 Add PB1, PB2 and PB3 step panels
    - In `playbooks/ConsolidationView.tsx`: `WalletComparePanel` (Ví A ↔ Ví B, ids mono, balances `tabular-nums`, ATO score, match summary `Độ khớp > 75%` computed from the cluster data) and `HandoffLauncherPanel` (opens `CustomerHandoffModal`, shows TTL and the expire-now explanation); keep `ConsolidationView` as their composition
    - In `playbooks/ReconcileFakeBillView.tsx`: `BillVisionPanel` (sample picker + upload + OCR + confirm, using the existing `ocr/*`) and `ReconcileMatrixPanel` (3-way matrix: wallet / NAPAS / merchant, `NOT_FOUND_IN_LEDGER` and `TIMEOUT_68` states, amount-mismatch warning)
    - In `playbooks/MoneyTrailGraphView.tsx`: `MoneyTrailGraphPanel` (interactive SVG on a white card, danger nodes `#D92D20`, edges and selection `#A50064`) and `FreezeScopePanel` (freeze targets from the graph and `policyEvaluation`, excluding the traced root/victim and `is_sensitive_flagged` accounts, with the explanation)
    - Each panel takes `{ detail: RunDetailResponse }`; the existing components keep their exports
    - _Requirements: 4.1, 4.2, 4.3, 4.5_
  - [x] 3.6 Complete PB4 panels (Batch 5B)
    - New `estate/EstateApprovalFlow.tsx`: vertical timeline `HTKH Tier 1 trình (SUBMIT_TO_HQ_LEGAL)` → `Hội sở Tier 2 ký duyệt (APPROVED)` → `Tất toán (CLOSED_ESTATE_SETTLED)`; shows who (`personaDisplayName`) and when from `detail.approvals`, states locked/active/done, and why the current role cannot act (`can()` + `PERMISSION_MATRIX`)
    - In `playbooks/EstateSettlementView.tsx`: export `EstateIntakePanel` (death certificate sample/upload + OCR + `POST_MORTEM_DRAINING_ALERT` danger banner with link to the PB3 child run + 4-category obligations table + 3-block HTKH advisory), `EstateHoldPanel` (Outbox list with the Copy button that shows `ĐÃ PHÁT HÀNH` only for a RELEASED row + Phase 1 status), `EstateNotaryPanel` (notarized sample/upload + the `< 15 ngày (Điều 59)` toggle that selects `notarized-estate-short-notice` + OCR confirm + legal policy card for Điều 59 ≥ 15 ngày, Điều 650–651 = 100%, Điều 615 debt cap, Nhóm 4 partial hold, rendered from `policyEvaluation`), `EstateSettlePanel` (`EstateApprovalFlow` + settlement summary with net payout in `tabular-nums`, e.g. `36.250.000đ`); `EstateSettlementView` composes all four
    - Lightbox opens from any sample thumbnail
    - _Requirements: 4.4, 4.5, 5.4_

- [x] 4. Outer shell and wizard frame
  - [x] 4.1 App shell, bottom navigation and layout restyle
    - Create `components/shell/BottomNav.tsx` exactly per spec §2 (68px + safe area, 3 equal tabs, elevated center `FinQL Chat` squircle, states, desktop inner container max-width 560px, `aria-current="page"`) and `components/shell/AppShell.tsx` (container: 100% mobile, max-width 960 centered with 24px padding on desktop; Hub views get `padding-bottom: 92px`)
    - Rewrite `App.tsx` to: keep the public `/handoff/:token` branch, `ErrorBoundary`, `ToastViewport`, `ConnectionBanner` (restyle these three in MoMo light under `components/layout/`), wrap in `WorkspaceProvider`, `NavigationProvider`, `WizardControlsProvider`; render Hub (3 tabs with placeholders for tabs not yet built) or Wizard
    - _Requirements: 2.1, 2.2, 5.6, 6.4_
  - [x] 4.2 Wizard frame
    - Create `components/wizard/StepWizardShell.tsx` with: fixed top-edge segmented progress bar (5px, 3px gaps, unnumbered, `role="progressbar"` with `aria-valuenow`/`aria-valuemax`), 56px sub-header (Exit, playbook title + step subtitle truncated, role chip, 36px Copilot/FinQL drawer button using `ui/Drawer` and `CopilotFinqlPane`), step body container (max-width 840, `20px 16px 104px`, desktop `24px 24px 104px`), and the fixed bottom action bar with the exact 2:8 grid (`grid-cols-10`, Back `col-span-2`, primary `col-span-8`), heights, hovers and disabled states of spec §4.4 and §7, `danger` tone, loading spinner, bottom safe-area padding
    - Create `components/wizard/UnsavedExitModal.tsx` with the exact copy, 400px/r20/p24 dimensions, squircle warning icon and two buttons of spec §6.1; Escape = stay; `beforeunload` guard while a guard flag is true; Back on step 1 triggers the exit guard
    - _Requirements: 3.2, 3.3, 3.4, 3.5, 3.6, 6.4_

- [x] 5. Hub tabs
  - [x] 5.1 Home hub (`Trang chủ`)
    - Create `components/views/HomeHubView.tsx` and parts in `components/hub/`: hero band with greeting, avatar initials from the active persona, role pill, live AI pill (a small hook polling `/api/health` every 30s: `checks.aiLastAnsweredBy ?? checks.aiProvider` → `Nova Lite` / `Gemini` / `Fallback`), bell with open-ticket count; pill search (filters features and tickets live); 4 quick actions; ops summary strip; the 8 feature tiles with the exact icons, tints, subtitles and the `MỚI` pill (verify each lucide icon exists in the installed version, substitute the closest and report it); recent tickets card with P0/P1/P2 badge, mono subject id, status pill, chevron
    - `ScenarioPickerSheet` listing all 8 scenarios (labels from the existing simulator list, including `estate-phase2-notarized-settle`); choosing one injects it and opens the wizard on the new run
    - `Quét Bill / Giấy tờ` chooser (PB2 bill or PB4 documents → open that wizard at its vision step); `FinQL NĐ 13` → FinQL Chat tab with the console focused; `Tasks & Audit` → 520px `Drawer` with `TasksAuditTab`; tiles PB1–PB4 → `openPlaybook`; tile `Cổng Bàn giao Khách hàng` → opens the handoff modal for a pending handoff token if one exists, otherwise explains how to create one; tile `Kiểm soát Nội gián NĐ 13` → FinQL Chat with the NĐ 13 test; tiles 7 and 8 → scenario picker and audit drawer
    - `GuidedTourSheet` with exactly the 5 steps of requirement 2.8
    - _Requirements: 2.3, 2.4, 2.7, 2.8, 5.5_
  - [x] 5.2 FinQL Chat and profile tabs
    - `components/views/FinqlChatHubView.tsx`: 52px ticket context bar (dropdown of the session's tickets selects the active run through `selectRunById(latest_run_id)`, pill `Scope: <ticket_id>`) above `CopilotFinqlPane`
    - `components/views/ProfileAccountView.tsx` (max-width 720, 16px gap): staff identity card (gradient strip, 52px avatar, name, persona id, title, RBAC PII badge); role switcher card with the 4 personas grouped under the 2 roles as selectable cards (active border 1.5px `#A50064` + `#FFEFF4`), using the existing persona switching and the `actor-switch` audit call exactly as the current `layout/PersonaPicker.tsx` does, plus the "Vai trò này làm được gì" panel from `layout/RolePermissionsPanel.tsx` restyled; session card with `session_id`, live health badges (DB, worker heartbeat ms, `aiProviderChain`) and the `Reset Sandbox phiên này` outline button via `resetSandbox`
    - _Requirements: 2.5, 2.6_

- [x] 6. Wizard content per playbook
  - [x] 6.1 Playbook 1 steps (4)
    - `components/wizard/steps/Pb1Steps.tsx` registered in `step-registry.tsx`: (1) scenario/ticket header + `RunHeaderCard` + `WalletComparePanel`; (2) `PolicyCard` + `DecisionBriefCard` + approval (primary `Ký duyệt & Chạy Saga` posting `APPROVED` through the existing approval logic, blocked with reason on Hard Blocker or missing permission; ATO case shows the escalate-to-PB3 action); (3) `SagaProgressCard` + `HandoffLauncherPanel` (auto-offer the modal when the approve response carries `demoHandoffToken`); (4) final result and audit hash-chain summary, primary `Hoàn tất & Về Trang chủ`
    - Wire `useWizardAction` labels/disabled/loading per step and `useWizardGuard` for in-flight decisions and running Saga
    - _Requirements: 3.4, 3.6, 3.7, 4.1_
  - [x] 6.2 Playbook 2 steps (3)
    - `Pb2Steps.tsx`: (1) `BillVisionPanel`, guard while OCR is pending confirmation, primary `Xác nhận OCR & Tiếp tục` disabled until confirmed; (2) `ReconcileMatrixPanel` + `DecisionBriefCard` + approval; (3) `SagaProgressCard` + audit summary
    - _Requirements: 3.6, 4.2_
  - [x] 6.3 Playbook 3 steps (3)
    - `Pb3Steps.tsx`: (1) `MoneyTrailGraphPanel`; (2) `FreezeScopePanel` + Tier 2 confirmation, primary action in the `danger` tone (`#D92D20`) and disabled with the reason for Tier 1 (`APPROVE_PB3_EMERGENCY_FREEZE`); (3) `SagaProgressCard` (`FROZEN_OUTBOUND`) + incident audit trace
    - _Requirements: 3.4, 4.3_
  - [x] 6.4 Playbook 4 steps (4)
    - `Pb4Steps.tsx` following requirement 4.4 exactly: (1) `EstateIntakePanel`; (2) Phase 1 approval then `SagaProgressCard` and `EstateHoldPanel`, advancing to step 3 locally when Phase 1 is complete (no new endpoint); (3) `EstateNotaryPanel`, primary action disabled until the notarized OCR is confirmed and shows the policy blockers (e.g. `ERR_LEGAL_NOTICE_UNDER_15D`) when blocked; (4) `EstateSettlePanel` with Tier 1 `SUBMIT_TO_HQ_LEGAL` then Tier 2 `APPROVED` (buttons per persona via `can()`; maker-checker error `ERR_MAKER_CHECKER` shown), `SagaProgressCard` and the final audit trace
    - Guards: unconfirmed OCR, decision in flight, Saga running
    - _Requirements: 3.7, 3.8, 4.4_

- [x] 7. Cleanup, verification and documentation
  - [x] 7.1 Remove the superseded UI
    - Delete the dark-theme files that nothing imports any more (`layout/WorkspaceShell.tsx`, `layout/GuidedTourBanner.tsx`, `queue/*`, the old `case/CaseDetailPane.tsx` and `layout/PersonaPicker.tsx` or `RolePermissionsPanel.tsx` if fully replaced); keep anything still imported
    - Sweep `src/client` and `index.html` for `slate-`, `bg-black`, neon accents and unintended `text-white`; only intentional uses remain (white text on `#A50064` / `#D92D20`, the `#1D2939` code block); fix leftovers
    - _Requirements: 1.2, 6.1_
  - [x] 7.2 Full gate and smoke test
    - Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and fix client-side failures; if a failing test is a latency or timeout flake under load, re-run it alone before judging (the dev machine can be slow)
    - Smoke test with the production server on a throwaway SQLite file and a free port (set `PORT`, `SQLITE_DB_PATH`, `AI_PROVIDER=fallback`, `NODE_ENV=production` only for that child process, then remove those variables from the shell; never leave them exported): `/` serves the built app, `/handoff/abc` serves the app shell, `/favicon.svg` is 200, `GET /api/tickets` is 200, inject scenario 8 then analyze/confirm OCR, submit and sign through the API as the UI would. Stop the server and delete the temp files
    - _Requirements: 6.2, 6.3_
  - [x] 7.3 Update `docs/task_list.md`
    - Mark `B5.0`, `Batch 5A`, `Batch 5B` and the `F*` items they cover as code-complete with a short dated note of what was built, the lucide icon substitutions, deviations (no `estate-phase2` endpoint; real personas), and the manual browser acceptance checklist that still needs the owner
    - _Requirements: 6.1_

## Task Dependency Graph
Each wave lists sub-tasks that can run in parallel once all earlier waves are done. Tasks in one wave edit disjoint files.
```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1", "3.1", "3.2", "3.3", "3.4"] },
    { "id": 3, "tasks": ["2.2", "3.5", "3.6"] },
    { "id": 4, "tasks": ["4.1", "4.2"] },
    { "id": 5, "tasks": ["5.1", "5.2"] },
    { "id": 6, "tasks": ["6.1", "6.2", "6.3", "6.4"] },
    { "id": 7, "tasks": ["7.1"] },
    { "id": 8, "tasks": ["7.2"] },
    { "id": 9, "tasks": ["7.3"] }
  ]
}
```

## Notes
- Source of truth for visuals: `docs/ui-design-system.md`. Source of truth for contracts and file ownership: `design.md`.
- Parallel tasks run at the same time on the same working tree. A client typecheck error in a file owned by a task of the same wave is not yours: report it, do not fix it.
- The old workspace UI keeps compiling until task 4.1 swaps `App.tsx`; task 7.1 deletes what nothing imports any more.
- The spec text mentions `POST /api/runs/:parentRunId/estate-phase2`; that endpoint does not exist on the server and must not be called.
- The dev machine can be slow: a test that fails only on a latency or timeout assertion under load should be re-run alone before it is treated as a regression.
- Manual acceptance in a real browser is done by the product owner; implementation tasks verify with typecheck, lint, build, unit tests and the HTTP smoke run only.
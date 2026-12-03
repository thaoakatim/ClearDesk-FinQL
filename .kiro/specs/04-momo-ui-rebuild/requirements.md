# Requirements: MoMo 2.0 Hub & Step-by-Step Wizard UI (Batch 5A + 5B)

## Introduction

The current ClearDesk FinQL client is a dark-slate 3-pane workspace. The product owner wants it discarded and rebuilt to the standard in `docs/ui-design-system.md` (v2.0, MoMo 2.0 Light Mode, Hub + Wizard). The same rebuild completes Batch 5A and 5B of `docs/task_list.md`. `docs/ui-design-system.md` is the binding source for every pixel value, color, label and interaction state; this document only lists what must be true when the work is done.

## Glossary

- **Hub Mode**: top-level shell with 3 tabs (`Trang chủ`, `FinQL Chat`, `Tôi`) and a fixed bottom navigation bar.
- **Wizard Mode**: `StepWizardShell`, a focused one-step-per-screen flow for a playbook (PB1–PB4), with top segmented progress bar, exit sub-header and a fixed 2:8 action bar. The bottom navigation bar is hidden.
- **Inner cards**: the existing domain components (`ConsolidationView`, `ReconcileFakeBillView`, `MoneyTrailGraphView`, `EstateSettlementView`, `SagaProgressCard`, `ApprovalBar`, `CopilotChatTab`, `FinqlConsoleTab`, `TasksAuditTab`, `CustomerHandoffModal`, OCR and estate sub-cards).
- **Frozen layer**: `src/client/lib/api-client.ts`, `use-run-stream.ts`, `session.ts` and the state logic of `src/client/context/workspace-context.tsx`.

## Requirements

### Requirement 1: Light-mode design tokens

**User Story:** As a judge, I want the app to look like a MoMo 2.0 product, so that it feels native to the platform.

#### Acceptance Criteria

1. THE client SHALL define the full MoMo 2.0 palette, neutrals, semantic sets, type scale, mono/UI fonts, `tabular-nums` rule, `.bg-guilloche-momo` pattern, focus ring, overlay backdrop and 150ms transition as specified in `docs/ui-design-system.md` §0 and §7.
2. THE client SHALL NOT use any dark slate shell class (`bg-slate-*`, `text-slate-*`, `border-slate-*`); the only dark surface allowed is the FinQL DSL code block (`#1D2939`, text `#FFEFF4`).
3. THE client SHALL never place white text on `#FF9DBE`.
4. VND values, counters and timers SHALL render with `font-variant-numeric: tabular-nums`; FinQL text, `run_id`, `task_id`, `entry_hash` and masked CCCD/phone SHALL render in the mono font.

### Requirement 2: Hub mode and bottom navigation

**User Story:** As a staff member, I want a home hub and three clear tabs, so that I can start any task in one tap.

#### Acceptance Criteria

1. WHILE in Hub Mode, THE client SHALL show a fixed bottom navigation bar (68px plus safe-area inset) with 3 equal tabs `Trang chủ`, `FinQL Chat` (elevated 44×44 squircle) and `Tôi`, with the active, inactive and hover states of §2.
2. WHILE in Hub Mode, every view SHALL keep `padding-bottom: 92px` so content is never covered.
3. THE `Trang chủ` tab SHALL render the hero band (greeting, avatar, role pill, live AI pill, bell with open-ticket count), the live search bar, the 4 quick actions, the 3-card ops summary strip, the 8-tile feature hub with its exact icons, tints and subtitles, and the recent tickets card (§3).
4. WHEN the user types in the search bar, THE client SHALL filter the feature grid and the recent tickets in real time.
5. THE `FinQL Chat` tab SHALL show a ticket context bar (NĐ 13/2023 scope selector) above the existing Copilot / FinQL Console / Tasks & Audit pane (§5).
6. THE `Tôi` tab SHALL show the staff identity card, the persona and role switcher, and the session and system card with live `/api/health` badges and the Reset Sandbox button (§5).
7. THE `Bơm Kịch bản` quick action SHALL offer all 8 scenarios, including `estate-phase2-notarized-settle`, and open the wizard on the created run.
8. THE 5-step guided tour SHALL be reachable from the ops summary strip and SHALL match the demo flow (inject and approve PB1 with handoff; FinQL `DELETE` and `ACC-VIP-999` blocks; persona switch with Mask-on-Read and `PII_UNMASKED_VIEW`; PB4 Phase 1 then Phase 2; PB2 fake bill OCR and PB3 freeze).

### Requirement 3: Wizard mode

**User Story:** As a staff member, I want each playbook as a guided flow with one task per screen, so that I cannot skip a compliance step.

#### Acceptance Criteria

1. WHEN the user opens a playbook, ticket or scenario, THE client SHALL enter Wizard Mode with the step counts of §4.3: PB1 4 steps, PB2 3, PB3 3, PB4 4, and hide the bottom navigation bar.
2. THE wizard SHALL show a flush top-edge segmented progress bar (5px, 3px gaps, no numbers or labels; completed `#A50064`, active gradient `#A50064→#F95396`, upcoming `#E4E7EC`).
3. THE wizard SHALL show a 56px sub-header with the Exit button, the playbook name with step subtitle, the role chip and a Copilot/FinQL drawer button.
4. THE wizard SHALL show a fixed bottom action bar with an exact 2:8 grid: a gray Back button (20%) and a primary action (80%), with the states of §4.4 and §7; the primary action is `#D92D20` only on the PB3 emergency-freeze approval step.
5. WHEN the user presses Exit or Back on step 1 AND the workflow has unsaved input, an unconfirmed OCR result, or an incomplete approval or Saga, THE client SHALL open `UnsavedExitModal` with the exact copy and dimensions of §6.1; otherwise it SHALL return to `Trang chủ`.
6. WHILE the primary action is blocked (Hard Blocker policy, missing OCR confirmation, role lacking permission, request in flight), THE client SHALL render it disabled and show the reason.
7. WHEN a step needs a server decision, THE client SHALL call the existing approve, escalate, vision and confirm endpoints through `api-client.ts`; it SHALL NOT call any endpoint that does not exist, in particular `POST /api/runs/:id/estate-phase2`.
8. THE PB4 flow SHALL run both phases on the same run: Phase 2 starts when a notarized agreement OCR is confirmed.

### Requirement 4: Playbook step content

**User Story:** As a staff member, I want each step to show exactly the cards I need, so that I can decide with the right evidence.

#### Acceptance Criteria

1. THE PB1 steps SHALL be: (1) case summary and Ví A ↔ Ví B comparison with match percentage; (2) policy card and approval; (3) Saga progress with the Customer Handoff launcher; (4) final result and audit chain summary.
2. THE PB2 steps SHALL be: (1) bill sample or upload, Vision OCR and OCR confirmation; (2) 3-way reconciliation matrix, AI decision brief and approval; (3) Saga progress and audit summary.
3. THE PB3 steps SHALL be: (1) money-trail graph; (2) freeze scope (excluding the victim and `is_sensitive_flagged` accounts) and Tier 2 confirmation; (3) Saga progress (`FROZEN_OUTBOUND`) and incident audit trace.
4. THE PB4 steps SHALL be: (1) death certificate OCR, `POST_MORTEM_DRAINING_ALERT` banner, 4-category obligations table and 3-block HTKH advisory; (2) Phase 1 approval, Saga progress and Outbox with the Copy button switching to `ĐÃ PHÁT HÀNH` only for a RELEASED row; (3) notarized agreement sample or upload with the `< 15 ngày (Điều 59)` toggle (sample `notarized-estate-short-notice`), OCR confirmation and the legal policy card (Điều 59, Điều 650–651, Điều 615, Nhóm 4 partial hold); (4) vertical approval Tier 1 `SUBMIT_TO_HQ_LEGAL` then Tier 2 `APPROVED`, Saga progress (`CLOSED_ESTATE_SETTLED`) and final audit trace.
5. THE inner cards SHALL keep their exported names, props, data flow and API calls; only presentation changes, plus the additive step panels listed in the design.

### Requirement 5: Batch 5A / 5B completion items

#### Acceptance Criteria

1. THE FinQL Console SHALL offer both quick buttons `Test chặn DELETE` and `Test NĐ 13 (ACC-VIP-999)` and show the `errorCode` and message on `FAILED_VALIDATION`.
2. THE Tasks & Audit view SHALL highlight `SOC_INSIDER_THREAT_ALERT` (danger) and `PII_UNMASKED_VIEW` (pink) rows.
3. THE `CustomerHandoffModal` SHALL be 440px centered on desktop and a bottom sheet on mobile, with the MoMo gradient header, TTL countdown, `Expire Now` button, phone check, OTP and the `Face/NFC — GIẢ LẬP DEMO` label.
4. THE document Lightbox SHALL be max 720px wide (92vw), radius 20px, image `max-height: 70vh`.
5. THE Tasks & Audit slide-over SHALL be 520px on desktop and 100vw on mobile.
6. THE public route `/handoff/:token` SHALL keep working without `X-Demo-Session`, restyled in MoMo light.

### Requirement 6: Preservation and quality

#### Acceptance Criteria

1. THE rebuild SHALL NOT change `src/server`, `src/shared` or any test other than adding new tests, and SHALL NOT change the behaviour of the Frozen layer (additive code in new files or additive fields only).
2. `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` SHALL pass.
3. THE client SHALL import only from `@client/*` and `@shared/*`, use no `any` and no silent `catch {}`, and use Vietnamese for user-facing copy.
4. THE UI SHALL work from 375px to 960px+ width, with visible keyboard focus, Vietnamese `aria-label`s, `aria-current` on the active tab, a `progressbar` role on the wizard bar, and respect `prefers-reduced-motion`.
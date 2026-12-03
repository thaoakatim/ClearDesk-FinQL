# Design: MoMo 2.0 Hub & Step-by-Step Wizard UI

## Overview

Replace the outer UI (shell, navigation, hub, wizard frame) and restyle the inner cards to MoMo 2.0 Light Mode. Visual values come from `docs/ui-design-system.md`; read it before every task. This document fixes the architecture, file ownership and the contracts between tasks, because tasks run one after another and each one must leave the app compiling.

## Binding rules for every task

- Read `AGENTS.md` and `docs/ui-design-system.md` first. `src/client` imports only `@client/*` and `@shared/*`; no `any`; no silent `catch {}`; Vietnamese user-facing copy, English identifiers.
- Frozen layer (do not change behaviour): `src/client/lib/api-client.ts`, `use-run-stream.ts`, `session.ts`, and the existing logic of `context/workspace-context.tsx`. Additive fields or new files only. New helpers go in new files.
- Do not touch `src/server`, `src/shared`, or existing tests. New tests are allowed (`tests/client-*.test.ts`); if a test imports `@client/*`, add `'@client': path.resolve(__dirname, 'src/client')` to `resolve.alias` in `vitest.config.ts` once.
- No `git` commands that change state. No `npm install` (lucide-react and the fontsource packages are installed).
- Colors: components use exact hex values from the spec through Tailwind arbitrary values (`bg-[#A50064]`), or the shared primitives from task 1.2. Never a dark slate class. Fonts are already loaded in `main.tsx`.
- Every task ends with: `npx tsc -p tsconfig.client.json --noEmit` and `npx eslint src/client` clean, and `npm run build` for UI tasks. Fix what you broke; if a failure is clearly owned by a later task, say so in the report.
- Known server facts: there is NO `POST /api/runs/:id/estate-phase2`. PB4 Phase 2 happens on the same run once a `PB4_NOTARIZED` vision result is CONFIRMED (`RunDetailResponse.visionResults`). Personas come from `@shared/personas`. Permissions come from `@shared/permissions` (`can`, `PERMISSION_MATRIX`).

## Architecture

```text
src/client/
  styles/index.css            tokens, utilities, keyframes            (task 1.1)
  components/ui/              Card, Pill, Button, Modal, Sheet, Drawer (task 1.2)
  navigation/                 navigation-context, playbook-steps      (task 2)
  components/wizard/          StepWizardShell, progress bar, action bar, UnsavedExitModal, step-registry, steps/*
  components/shell/           AppShell, BottomNav
  components/hub/             hero, search, quick actions, summary, feature grid, tickets, sheets
  components/views/           HomeHubView, FinqlChatHubView, ProfileAccountView
  components/case|copilot|handoff|common/   inner cards, restyled in place (task 3)
```

### Navigation contract (task 2.1)

`navigation/navigation-context.tsx` exports `NavigationProvider` and `useNavigation()`:

- state: `mode: 'HUB' | 'WIZARD'`, `hubTab: 'HOME' | 'FINQL_CHAT' | 'PROFILE'`, `wizard: { playbook: PlaybookType; runId: string | null; stepIndex: number } | null`, plus exit-modal state.
- actions: `setHubTab`, `openPlaybook(playbook)`, `openRun(runId)`, `openTicket(ticketId)` (uses the ticket's `latest_run_id`), `goNext`, `goBack`, `setStepIndex`, `requestExit`, `confirmExit`, `cancelExit`.
- `deriveInitialStep(playbook, detail)` is a pure exported function with unit tests: it maps a run's state (policy, approvals, saga steps, vision results, run status) to the step the user should land on.
- `navigation/playbook-steps.ts` holds the step lists as data: `{ id, title, subtitle }[]` per `PlaybookType`, with the exact step counts of requirement 4.

### Wizard step contract (tasks 2.2, 4.2, 6.x)

- `useWizardGuard(flag: boolean)` registers "unsaved changes" for the active step (OCR pending confirmation, edited but unsent form, decision in flight, Saga executing). Exit uses the OR of all flags.
- `useWizardAction(config)` lets the active step define the bar: `{ label, onClick, disabled, disabledReason, loading, tone: 'primary' | 'danger', canGoBack?, hideBack? }`.
- `components/wizard/step-registry.tsx` exports `renderStepBody(playbook, stepId, detail)`; each playbook has `steps/Pb1Steps.tsx`, `Pb2Steps.tsx`, `Pb3Steps.tsx`, `Pb4Steps.tsx` that compose the inner panels below.

### Inner step panels (tasks 3.5, 3.6)

Existing files keep their current exports and add these named exports; each takes `{ detail: RunDetailResponse }` (plus the props the component already takes):

- `playbooks/ConsolidationView.tsx`: `WalletComparePanel`, `HandoffLauncherPanel`
- `playbooks/ReconcileFakeBillView.tsx`: `BillVisionPanel`, `ReconcileMatrixPanel`
- `playbooks/MoneyTrailGraphView.tsx`: `MoneyTrailGraphPanel`, `FreezeScopePanel`
- `playbooks/EstateSettlementView.tsx`: `EstateIntakePanel`, `EstateHoldPanel`, `EstateNotaryPanel`, `EstateSettlePanel` (and `EstateSettlementView` composes all four, unchanged behaviour)
- `estate/EstateApprovalFlow.tsx` (new): vertical Tier 1 submit then Tier 2 sign then settle timeline.

## Interaction rules (from spec §7)

Static info cards (ledger, policy, HTKH brief, outbox) never lift on hover. Interactive cards (feature tiles, ticket rows, sample tiles, history rows) lift: border `#FEC8DC`, shadow `0 6px 16px rgba(165,0,100,0.08)`, `translateY(-2px)`. Buttons follow the matrix: primary `#A50064` / hover `#870052` / active `#6E0042` / disabled `#F2F4F7` + `#98A2B3`; Back `#EBECEF` / `#DCE0E5` / `#D0D5DD`; secondary brand `#FFEFF4` text `#A50064` border `#FEC8DC`; Exit `#F4F5F7` hover `#FEF3F2`.

## Testing Strategy

- Unit tests (Vitest, no DOM) for pure logic: `deriveInitialStep`, the step lists, and any pure helper added to decide primary action state per step.
- Gate after every task: client typecheck and eslint. Final task: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, plus a smoke run of the production server against a throwaway SQLite file to confirm `/`, `/handoff/<token>` and the main API calls still work.
- Manual acceptance (owner, in a browser) is listed in the final report, not automated.
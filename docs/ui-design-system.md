# CLEARDESK FINQL — MOMO 2.0 HUB & STEP-BY-STEP WIZARD UI PROMPT (v2.0)

> **Role:** Act as a Senior Product Designer & Frontend Architect specializing in the **MoMo 2.0 Fintech Ecosystem**.
> **Stack:** React 19 + TypeScript (`strict: true`) + Tailwind CSS v4 (`@tailwindcss/vite`) + `lucide-react` inside `src/client/`.
> **CRITICAL PRESERVATION RULE:** Do **NOT** rewrite or break existing API calls (`src/client/lib/api-client.ts`), SSE hooks (`use-run-stream.ts`), `workspace-context.tsx` state logic, or the internal layout of existing inner domain sub-cards (`ConsolidationView`, `ReconcileFakeBillView`, `MoneyTrailGraphView`, `EstateSettlementView`, `SagaProgressCard`, `ApprovalBar`, `CopilotChatTab`, `FinqlConsoleTab`, `TasksAuditTab`, `CustomerHandoffModal`). **Restructure ONLY the outer Navigation Shell, Home Hub, Bottom Nav, Step-by-Step Wizard wrapper, and MoMo 2.0 Light-Mode styling tokens.**

---

## 0. GLOBAL DESIGN TOKENS (`index.html` & `src/client/styles/index.css`)

### 0.1. Fixed Official MoMo 2.0 Color Palette (STRICT — NO DARK SLATE SHELL)
- **MoMo Pink Brand Scale (Exact Hex from Brand Guide):**
  - `--momo-pink-plus2` (**MoMo Pink Primary**): `#A50064` — Primary CTAs, active progress segments, active bottom-nav icon/label, brand mark.
  - `--momo-pink-hover`: `#870052` — Hover state on `#A50064` solid CTAs (preserves > 9:1 contrast with `#FFFFFF`).
  - `--momo-pink-plus1` (Vibrant Accent): `#F95396` — Hero gradient end-stop (`linear-gradient(135deg, #A50064 0%, #F95396 100%)`), live AI pulse dot, active progress highlight.
  - `--momo-pink` (Mid Pink): `#FF9DBE` — Decorative hero accents (NEVER place white text on `#FF9DBE`).
  - `--momo-pink-minus1` (Soft Pink Border): `#FEC8DC` — Active card border, focus ring, highlight pill stroke.
  - `--momo-pink-minus2` (Pastel Blush Surface): `#FFEFF4` — Hero soft background gradient (`#FFEFF4` → `#FFFFFF`), squircle icon tile background, active tab pill tint.
- **Core Neutrals:**
  - `--bg-canvas`: `#F4F5F7` — Outer page background (`<body class="bg-[#F4F5F7] text-[#101828]">`).
  - `--bg-surface`: `#FFFFFF` — Cards, search bar, bottom nav bar, bottom action bar, modals.
  - `--bg-subtle`: `#F9FAFB` — Inset boxes, table headers, secondary surfaces.
  - `--bg-back-btn`: `#EBECEF` (Hover `#DCE0E5`) — 2-part Back button fill & inactive progress segment fill.
  - `--border-default`: `#EBECEF` — `1px solid` crisp hairline divider.
  - `--border-strong`: `#D0D5DD` — Form input & outline button borders.
  - `--text-black`: `#000000` — Hero greeting, H1 titles, KPI VND metrics.
  - `--text-primary`: `#101828` — Section titles (H2), card titles, primary body text.
  - `--text-secondary`: `#475467` — Labels, descriptions, inactive bottom-nav labels.
  - `--text-muted`: `#667085` — Captions, timestamps, helper text, search placeholder.
- **Semantic Status Palette:**
  - **Success:** Text `#067647` | Solid `#12B76A` | Bg `#E6F7ED` | Border `#ABEFC6`.
  - **Warning:** Text `#B54708` | Solid `#F79009` | Bg `#FFFAEB` | Border `#FEDF89`.
  - **Danger (PB3 Freeze / Blocker / NĐ 13 SOC):** Text `#B42318` | Solid `#D92D20` | Hover `#B42318` | Bg `#FEF3F2` | Border `#FECDCA`.
  - **Info:** Text `#175CD3` | Solid `#2E90FA` | Bg `#E6F2FF` | Border `#B2DDFF`.

### 0.2. Typography & Localization (`index.html`: Load `Be Vietnam Pro` + `JetBrains Mono`)
- **UI Font:** `'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
- **Mono Font:** `'JetBrains Mono', ui-monospace, monospace` (for `FinQL`, `run_id`, `task_id`, `entry_hash`, masked CCCD `079******512`, phone `090****456`).
- **Numeric Style:** `font-variant-numeric: tabular-nums` on ALL VND values (`36.250.000đ`), counters, and timers.
- **Type Scale:**
  - **Hero Greeting / H1:** Desktop `24px` / Mobile `20px` | `700 Bold` | Line-height `1.3` | Tracking `-0.02em` | `#000000`.
  - **KPI Hero Metric:** Desktop `26px–28px` / Mobile `22px` | `700 Bold` | Line-height `1.2` | Tracking `-0.02em` | `#000000`.
  - **Section Title (H2):** Desktop `17px–18px` / Mobile `15px–16px` | `600 SemiBold` | Line-height `1.35` | Tracking `-0.01em` | `#101828`.
  - **Card / Grid Label:** `13px–14px` | `500 Medium` or `600 SemiBold` | Line-height `1.35` | `#101828`.
  - **Body Text:** `14px` | `400 Regular` | Line-height `1.5` (`21px`) | `#101828`.
  - **Caption / Helper:** `12px` | `400 Regular` | Line-height `1.4` (`17px`) | `#667085`.
  - **Micro Badge / Pill:** `11px` | `600 SemiBold` | Line-height `1.2` | Tracking `0.02em`.

---

## 1. OUTER NAVIGATION ARCHITECTURE (2 VIEW MODES)

The app operates in exactly **2 clean top-level shell modes** (centered responsive container: Mobile `100%` width `375px+`; Tablet/Desktop `max-width: 960px` centered on `#F4F5F7` canvas with `24px` horizontal padding, or full-bleed soft pink hero header band on top):

1. **Hub Mode (3 Top-Level Tabs with Fixed Bottom Nav Bar):**
   - Tab 1: **`Trang chủ`** (`HomeHubView.tsx`) — MoMo-style Fintech Ops Hub (Reference Image 1).
   - Tab 2: **`FinQL Chat`** (`FinqlChatHubView.tsx`) — Dedicated workspace hosting existing `CopilotChatTab`, `FinqlConsoleTab` (with `DELETE` + `ACC-VIP-999` quick buttons), and `TasksAuditTab`.
   - Tab 3: **`Tôi`** (`ProfileAccountView.tsx`) — Active staff persona, Role Switcher (`CSKH_TIER1` ↔ `RISK_OPS_TIER2`), Session Isolation info, Reset Sandbox, System Health (`/api/health`), and Guided Tour.
2. **Step-by-Step Workflow Mode (`StepWizardShell.tsx`):**
   - Entered whenever the user clicks a main feature / playbook / ticket from **Trang chủ**.
   - **Hides** the 3-tab Bottom Nav Bar and **replaces** it with:
     - **Top Edge Flush Segmented Progress Bar** (at very top edge, no numbers, tiny gaps).
     - **Wizard Exit Sub-Header** immediately underneath (with Exit button triggering **Unsaved Changes Confirmation Modal**).
     - **Focused Single-Step Content Container** (reusing existing inner sub-components cleanly!).
     - **Fixed Bottom 2:8 Action Bar** (2-part Gray Back button + 8-part MoMo Pink Continue/Confirm CTA).

---

## 2. ZONE A — FIXED BOTTOM NAVIGATION BAR (HUB MODE ONLY)

- **Position & Dimensions:** `position: fixed; bottom: 0; left: 0; right: 0; z-index: 40;`.
  - Mobile (`< 768px`): Full width `100%`, height **`68px`** (+ `env(safe-area-inset-bottom)`), bg `#FFFFFF`, top border `1px solid #EBECEF`, shadow `0 -4px 16px rgba(16, 24, 40, 0.06)`.
  - Desktop (`>= 768px`): Full-width sticky footer bar (`height: 68px`, bg `#FFFFFF`, border-top `1px solid #EBECEF`) with inner centered flex container (`max-width: 560px`, `margin: 0 auto`) so the 3 tabs stay balanced and crisp.
- **3 Equal Tabs (`grid-cols-3`, centered alignment):**
  1. **`Trang chủ`** — Icon `Home` (`22px`), label `11px` SemiBold (`margin-top: 3px`).
  2. **`FinQL Chat`** (Center Hero Tab — inspired by MoMo center action!) — Elevated rounded squircle pill (`44px × 44px`, radius `14px`, bg `#A50064` when active / `#FFEFF4` when inactive, icon `Sparkles` or `MessageSquareCode` `22px` `#FFFFFF` / `#A50064`, subtle shadow `0 4px 12px rgba(165, 0, 100, 0.28)`), label `11px` SemiBold.
  3. **`Tôi`** — Icon `UserCircle` (`22px`), label `11px` SemiBold.
- **Active vs. Inactive States:**
  - Active Tab: Icon & text `#A50064` (`700 Bold`), subtle top/pill tint `#FFEFF4`.
  - Inactive Tab: Icon & text `#667085` (`500 Medium`); Hover: text & icon `#A50064`, bg `#FFEFF4/60`, radius `12px`.
- **Main Content Bottom Clearance:** Add `padding-bottom: 92px` to all Hub Mode views so content is never covered by the Fixed Bottom Nav Bar.

---

## 3. ZONE B — TAB 1: "TRANG CHỦ" (`HomeHubView.tsx` — INSPIRED BY IMAGE 1)

### 3.1. Hero Greeting & Quick Search Header (Top Pastel MoMo Band)
- **Container:** Full width of shell, background `linear-gradient(180deg, #FFEFF4 0%, #FFF7FA 70%, #F4F5F7 100%)`, padding **`20px 20px 16px`** (Desktop: `28px 32px 20px`), subtle `.bg-guilloche-momo` (`opacity: 0.04`).
- **Top Row (Greeting + Quick Status Icons, flex `justify-between items-start`):**
  - Left:
    - Avatar Squircle (`44px × 44px`, radius `12px`, bg `#A50064`, text `#FFFFFF` Bold initials) + Text stack (`margin-left: 12px`):
      - Greeting caption: `"Xin chào,"` (`12px` Medium `#475467`, line-height `1.3`).
      - Staff Name (H1): `"Nguyễn Minh Anh"` or `"Trần Hoàng Nam"` (`20px–24px` Bold `#000000`, tracking `-0.02em`) + Role Pill (`11px` SemiBold, bg `#FFFFFF`, border `1px solid #FEC8DC`, text `#A50064`, padding `2px 8px`, radius `999px`: `"HTKH Tuyến dưới"` / `"Hội sở Risk & Pháp chế"`).
  - Right (`gap: 8px`):
    - Live AI Status Pill (`height: 32px`, bg `#FFFFFF`, border `1px solid #FEC8DC`, radius `999px`, `8px` pulsing dot `#F95396`, `11px` SemiBold `#A50064`: `"Nova Lite"` or `"Fallback"`).
    - Notification / Open Tickets Bell Button (`40px × 40px`, radius `12px`, bg `#FFFFFF`, border `1px solid #EBECEF`, icon `Bell` `18px` `#101828`, red badge dot `#D92D20` with open ticket count).
- **Quick Task Search Bar (`margin-top: 16px`):**
  - Pill Input: Width `100%`, height **`46px`**, bg `#FFFFFF`, border `1px solid #EBECEF`, radius **`999px`**, padding `0 16px 0 44px`, shadow `0 2px 8px rgba(16, 24, 40, 0.05)`.
  - Left `Search` icon (`18px` `#667085` at `left: 16px`), placeholder `"Tìm tác vụ nhanh, mã Ticket, CCCD, mã TXN..."` (`14px` `#667085`).
  - Focus state: border `#A50064`, ring `3px #FFEFF4`. Typing filters both the Feature Grid and Recent Tickets in real time!

### 3.2. Quick Actions Row (4 Highlight Tiles — Like MoMo Top 4 Row)
- **Placement:** `margin-top: 16px`, 4-column grid (`grid-cols-4`, `gap: 12px`), bg `#FFFFFF`, radius `16px`, padding `14px 12px`, border `1px solid #EBECEF`, shadow `0 2px 8px rgba(16, 24, 40, 0.04)`.
- **Each Tile (vertical flex `items-center`, `gap: 8px`, clickable):**
  - Icon Squircle: **`44px × 44px`**, radius **`12px`**, bg `#FFEFF4`, icon `22px` `#A50064`.
  - Label: `12px–13px` SemiBold `#101828`, text-align center, line-height `1.3`:
    1. **`Bơm Kịch bản`** (opens Quick 8-Scenario Picker Sheet/Section)
    2. **`Quét Bill / Giấy tờ`** (jumps straight into PB2/PB4 Vision step)
    3. **`FinQL NĐ 13`** (jumps to FinQL Console tab with `ACC-VIP-999` & `DELETE` tests)
    4. **`Tasks & Audit`** (opens live Task/Saga/Hash-Chain Drawer)

### 3.3. Horizontal Live Ops Summary Strip (Like MoMo Balance / Túi Thần Tài Row)
- **Layout:** `grid-cols-1 sm:grid-cols-3` (`gap: 12px`, `margin-top: 16px`).
- **3 Compact Metric Cards (`bg: #FFFFFF`, `border: 1px solid #EBECEF`, `radius: 14px`, `padding: 14px 16px`):**
  1. **Hồ sơ chờ duyệt:** Squircle `32px` `#FFEFF4`/`#A50064` + Count (`22px` Bold `#000000` `tabular-nums`) + caption `"Đang chờ HITL"`.
  2. **Tiền kiểm NĐ 13/2023:** Squircle `32px` `#E6F7ED`/`#067647` + `"Đang bật"` (`16px` Bold `#067647`) + caption `"Zero-PII + Scope Guard"`.
  3. **Hướng dẫn Chấm thi 2 Phút:** Squircle `32px` `#FFEFF4`/`#A50064` + `"5 bước Demo"` (`15px` Bold `#A50064`) — clickable card opening Guided Tour checklist.

### 3.4. Main Body — ClearDesk Core Feature Hub (All `vision-scope.md` v1.3 Features)
- **Container Card:** `margin-top: 20px`, bg `#FFFFFF`, radius **`16px`**, padding **`20px`** (Mobile: `16px`), border `1px solid #EBECEF`, shadow `0 2px 8px rgba(16, 24, 40, 0.04)`.
- **Section Header:** `"Chức năng Vận hành ClearDesk FinQL"` (`16px–18px` SemiBold `#101828`) + right micro badge `"4 Playbooks • 8 Kịch bản"` (`11px` SemiBold `#A50064`, bg `#FFEFF4`, radius `999px`, padding `3px 10px`).
- **Feature Grid (`grid-cols-2 sm:grid-cols-4`, `gap: 14px`, `margin-top: 16px`):**
  Each Feature Tile: bg `#F9FAFB` (hover `#FFFFFF`), border `1px solid #EBECEF`, radius **`14px`**, padding **`16px 12px`**, flex-col `items-center text-center`, `gap: 10px`, cursor pointer.
  - **Icon Squircle:** **`48px × 48px`**, radius **`14px`** (pastel tint matching category), icon **`24px`**:
    1. **PB1: Hợp nhất Ví & Đổi SĐT** — Squircle `#FFEFF4` / `#A50064` (`GitMerge`), subtitle `11px` `#667085`: `"Độ khớp >75% • Saga 2 Pha"`.
    2. **PB2: Tra soát & Soi Bill Giả** — Squircle `#E6F2FF` / `#175CD3` (`ScanSearch`), subtitle: `"Vision OCR • NAPAS 3 bên"`.
    3. **PB3: Phong tỏa Lừa đảo <15s** — Squircle `#FEF3F2` / `#D92D20` (`ShieldAlert`), subtitle: `"Money-Trail • Freeze 1 chạm"`.
    4. **PB4: Thừa kế Tài sản Ví** — Squircle `#FFEFF4` / `#A50064` (`FileCheck2`) + top-right micro pill `"MỚI"` (`10px` Bold `#FFFFFF` on `#F95396`), subtitle: `"BLDS 2015 • 4 nhóm nghĩa vụ"`.
    5. **Cổng Bàn giao Khách hàng** — Squircle `#E6F7ED` / `#067647` (`Smartphone`), subtitle: `"Gắn SĐT mới • OTP • TTL"`.
    6. **Kiểm soát Nội gián NĐ 13** — Squircle `#FFFAEB` / `#B54708` (`LockKeyhole`), subtitle: `"Chặn DELETE & ACC-VIP-999"`.
    7. **Bộ Bơm 8 Kịch bản Demo** — Squircle `#FFEFF4` / `#A50064` (`FlaskConical`), subtitle: `"Test Rollback, ATO, <15 ngày"`.
    8. **Hàng đợi & Giám sát Audit** — Squircle `#E6F2FF` / `#175CD3` (`Activity`), subtitle: `"Tasks • Saga • Hash-Chain"`.
  - **Clicking any Playbook Tile (PB1–PB4):** Enters **Step-by-Step Workflow Mode (`StepWizardShell`)** (auto-selecting/injecting its active run or letting the user pick one of its scenarios in Step 1!).

### 3.5. Recent Active Tickets Card (Below Feature Grid, `margin-top: 20px`)
- White `16px`-radius card listing active tickets in the current `session_id` (priority badge `P0/P1/P2`, title `14px` SemiBold, `subject_ref_id` mono `12px`, status pill, right chevron `16px`). Clicking any ticket opens its **Step-by-Step Workflow** at the exact current step!

---

## 4. ZONE C — STEP-BY-STEP WORKFLOW SHELL (`StepWizardShell.tsx`)

Entered whenever the user starts or opens a Playbook / Feature workflow. **Replaces Hub Mode + hides the 3-tab Bottom Nav.**

### 4.1. Flush Top-Edge Segmented Progress Bar (STRICT SPECIFICATION)
- **Position:** `position: fixed` (or sticky `top: 0`, `z-index: 50`) flush against the **exact top edge (`top: 0`, `left: 0`, `right: 0`, `margin: 0`, `padding: 0`)** of the viewport!
- **Geometry:**
  - Flex row spanning `100%` width, **`gap: 3px`** (very tight separation between segments — NEVER wide gaps!), **`height: 5px`**, background track transparent/white.
  - **NO NUMBERS, NO LABELS, NO CIRCLES** on the progress bar! Pure clean segmented strips.
  - Each segment (`flex: 1`, `height: 100%`, `border-radius: 1px`):
    - **Completed Step (`index < currentStep`):** Solid MoMo Pink **`#A50064`**.
    - **Active Current Step (`index === currentStep`):** Vibrant MoMo gradient **`linear-gradient(90deg, #A50064 0%, #F95396 100%)`** with smooth `transition: background-color 250ms ease`.
    - **Upcoming Step (`index > currentStep`):** Soft neutral **`#E4E7EC`** (or `#FEC8DC/50`).

### 4.2. Sub-Header Right Below Progress Bar (`height: 56px`)
- **Placement:** Immediately beneath the `5px` progress bar (`top: 5px`, sticky `z-index: 40`), bg `#FFFFFF`, border-bottom `1px solid #EBECEF`, padding `0 16px` (Desktop: `0 24px`).
- **3-Column Flex (`items-center justify-between`):**
  - **Left — Exit Button (Mandatory Unsaved Guard):**
    - Button height `36px`, padding `0 12px`, radius `10px`, bg `#F4F5F7`, border `1px solid #EBECEF`, text `13px` SemiBold `#344054`, icon `X` (`16px`) + `"Thoát"`.
    - Hover: bg `#FEF3F2`, border `#FECDCA`, text `#B42318`.
    - **Click Behavior:** If the current workflow has unsaved inputs, unconfirmed OCR, or incomplete saga/approval (`hasUnsavedChanges === true`), **MUST open `UnsavedExitModal`** warning that unsaved progress will not be saved!
  - **Center — Playbook & Step Title:**
    - Playbook Name (`15px` Bold `#000000`, truncate) + subtle step subtitle below (`11px` Medium `#667085`, e.g., `"Kiểm tra Chính sách & Phê duyệt"` — NO cluttered progress numbers on the bar itself).
  - **Right — Compact Context Pills:**
    - Active Role chip (`CSKH_TIER1` / `RISK_OPS_TIER2`, `11px` SemiBold `#A50064` on `#FFEFF4`) + quick icon button (`MessageSquareCode` `36px × 36px`) to peek Copilot/FinQL drawer if needed mid-step.

### 4.3. Step Body Container (Preserving Existing Inner Cards!)
- **Container:** Centered `max-width: 840px`, `margin: 0 auto`, padding **`20px 16px 104px`** (Desktop: `24px 24px 104px`, generous bottom clearance for the fixed 2:8 action bar).
- **Rule:** Mount the **existing inner domain cards unchanged** inside each focused step (1 clear task per screen):
  - **Playbook 1 (4 Steps):**
    - *Step 1:* Scenario/Ticket selector + Hero Case Summary + 2-Wallet Comparison (Ví A ↔ Ví B) + Độ khớp `> 75%`.
    - *Step 2:* Policy-as-Code 3-Tier Card + Human-in-the-Loop Approval Confirmation.
    - *Step 3:* `SagaProgressCard` (Phase 1 / Rollback) + Launch **`CustomerHandoffModal`** (New Phone, OTP, Face/NFC, `Expire Now`).
    - *Step 4:* Final Result (`ACTIVE` / `CLOSED_CONSOLIDATED`) + Audit Hash-Chain summary.
  - **Playbook 2 (3 Steps):**
    - *Step 1:* Bill Upload / 1-Click Sample Picker (`fake-bill-edited` / `napas-timeout-bill`) + Vision OCR + Confirm OCR.
    - *Step 2:* 3-Way Reconciliation Matrix (`NOT_FOUND_IN_LEDGER` / `TIMEOUT_68`) + AI Decision Brief + Approval.
    - *Step 3:* `SagaProgressCard` + Audit Hash-Chain summary.
  - **Playbook 3 (3 Steps):**
    - *Step 1:* Interactive SVG `MoneyTrailGraphView` (Multi-hop F1/F2/F3 high-risk nodes).
    - *Step 2:* Target Freeze Scope & `RISK_OPS_TIER2` Confirmation (excluding victim & sensitive accounts).
    - *Step 3:* `SagaProgressCard` (`FROZEN_OUTBOUND`) + Incident Audit Trace.
  - **Playbook 4 — Digital Estate (4 Steps):**
    - *Step 1 (Pha 1 Intake & Quét 4 Nhóm):* Death Certificate Sample/Upload + Confirm OCR + `POST_MORTEM_DRAINING_ALERT` banner (link to PB3) + **4-Category MoMo Obligations Table** + **3-Block HTKH Advisory & Family Brief Card**.
    - *Step 2 (Pha 1 Bảo vệ Di sản & Outbox):* 1-Click Approval → `SagaProgressCard` (`FROZEN_ESTATE_HOLD` + `SUSPENDED_ESTATE` → Step 4 unlocks Copy button `"ĐÃ PHÁT HÀNH"`) → Trigger `POST /api/runs/:parentRunId/estate-phase2` to advance to Step 3!
    - *Step 3 (Pha 2 Công chứng & Kiểm chứng Luật VN):* Notarized Doc Sample/Upload + `"< 15 ngày (Điều 59)"` toggle (`notarized-estate-short-notice`) + Confirm OCR + Legal Policy Card (Điều 59 `≥ 15 ngày`, Điều 650–651 `100%`, Điều 615 trần nợ, Nhóm 4 Partial Hold).
    - *Step 4 (Pha 2 Duyệt Dọc Tier 1 → Tier 2 & Tất toán):* Vertical Approval Flow (`CSKH_TIER1` trình `SUBMIT_TO_HQ_LEGAL` → `RISK_OPS_TIER2` ký `APPROVED`) + `SagaProgressCard` (`CLOSED_ESTATE_SETTLED`, net payout `36.250.000đ`) + Final Audit Trace.

### 4.4. Fixed Bottom 2:8 Action Bar (STRICT 2-PART GRAY / 8-PART COLOR RATIO)
- **Position & Surface:** `position: fixed; bottom: 0; left: 0; right: 0; z-index: 40;`, bg `#FFFFFF`, border-top `1px solid #EBECEF`, shadow `0 -4px 16px rgba(16, 24, 40, 0.06)`, padding `12px 16px calc(12px + env(safe-area-inset-bottom))`.
- **Inner Bar Container:** Centered `max-width: 840px`, `margin: 0 auto`, **`display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 10px;`** (exact 2:8 ratio!).
  - **Left Button — Back (`col-span-2`, exact 20% width):**
    - Height **`48px`** (Desktop: `46px`), radius **`12px`**, bg **`#EBECEF`**, text **`#344054`**, font `14px` SemiBold, flex `items-center justify-center gap-1.5` (Icon `ArrowLeft` `18px` + `"Quay lại"` on `>= 640px`, icon-only or compact `"Lùi"` on `< 640px`).
    - Hover: bg `#DCE0E5`, text `#101828`.
    - Active: bg `#D0D5DD`.
    - Disabled (on Step 1 when no previous step): bg `#F4F5F7`, text `#98A2B3`, `cursor: not-allowed` (or triggers Exit Guard).
  - **Right Button — Continue / Primary Action (`col-span-8`, exact 80% width):**
    - Height **`48px`** (Desktop: `46px`), radius **`12px`**, bg **`#A50064`** (or `#D92D20` ONLY on PB3 Emergency Freeze approval step!), text **`#FFFFFF`**, font `15px` Bold, letter-spacing `0.01em`, shadow `0 4px 12px rgba(165, 0, 100, 0.24)`.
    - Dynamic Contextual Label per Step (e.g., `"Tiếp tục"`, `"Xác nhận OCR & Tiếp tục"`, `"Ký duyệt & Chạy Saga"`, `"Mở Pha 2 (Công chứng & Tất toán)"`, `"Hoàn tất & Về Trang chủ"`).
    - Hover: bg **`#870052`**, shadow `0 6px 16px rgba(165, 0, 100, 0.32)`, `translateY(-1px)`.
    - Active: bg `#6E0042`, `translateY(0)`.
    - Disabled (when blocked by Hard Blocker / missing OCR / wrong RBAC role / loading): bg `#F2F4F7`, text `#98A2B3`, border `1px solid #EBECEF`, shadow none, `cursor: not-allowed`.

---

## 5. ZONE D — TAB 2 ("FINQL CHAT") & TAB 3 ("TÔI")

- **Tab 2 — `FinqlChatHubView.tsx`:**
  - Top Compact Ticket Context Bar (`height: 52px`, bg `#FFFFFF`, border `1px solid #EBECEF`, radius `14px`, padding `0 14px`): Dropdown to pick which active Ticket supplies the **NĐ 13/2023 Ticket-Bound Scope** + quick pill `"Scope: <ticket_id>"`.
  - Below: Reuses existing **`CopilotFinqlPane.tsx`** (3 tabs: `Copilot AI`, `FinQL Console` with `"Test chặn DELETE"` & `"Test NĐ 13 (ACC-VIP-999)"` buttons + `errorCode` display on `FAILED`, and `Tasks & Audit` highlighting `SOC_INSIDER_THREAT_ALERT` & `PII_UNMASKED_VIEW`) styled in MoMo 2.0 Light-Mode (`#FFFFFF` card, `16px` radius; keep only the FinQL DSL textarea dark `#1D2939` with `#FFEFF4` text for crisp code readability).
- **Tab 3 — `ProfileAccountView.tsx` ("Tôi"):**
  - Centered `max-width: 720px` stack of `#FFFFFF` `16px`-radius cards (`gap: 16px`):
    1. **Staff Identity Card:** MoMo gradient top strip, `52px × 52px` avatar squircle, Staff Name, ID (`STAFF-HTKH-01` / `STAFF-HQ-02`), Department, RBAC PII level badge.
    2. **Chuyển đổi Vai trò (Role Switcher Card):** 2 selectable MoMo cards (`CSKH_TIER1 — HTKH Tuyến dưới` vs `RISK_OPS_TIER2 — Hội sở Risk & Pháp chế`), active card border `1.5px solid #A50064` + bg `#FFEFF4`, clearly showing Mask-on-Read permissions.
    3. **Phiên Sandbox & Hệ thống Card:** Shows isolated `session_id`, live `/api/health` badges (DB SQLite WAL, Worker Heartbeat ms, AI Provider `Bedrock Nova Lite`), and prominent **`[Reset Sandbox phiên này]`** outline button.

---

## 6. ZONE E — POPUPS, MODALS & DRAWERS (EXACT DIMENSIONS)

All overlays: Backdrop `rgba(16, 24, 40, 0.50)` + `backdrop-filter: blur(4px)`, `z-index: 60`, `180ms` ease-out scale/slide animation.

1. **`UnsavedExitModal.tsx` (Triggered by Wizard Exit Button):**
   - **Size:** Desktop centered **`width: 400px`**, `max-width: 92vw`, `border-radius: 20px`, padding `24px`, bg `#FFFFFF`, shadow `0 20px 48px rgba(16, 24, 40, 0.18)`.
   - **Content:** Centered `48px × 48px` squircle icon (`bg: #FFFAEB`, border `#FEDF89`, icon `AlertTriangle` `24px` `#B54708`) → Title `"Thoát khỏi bước đang xử lý?"` (`18px` Bold `#000000`, `mt-4`) → Body `"Dữ liệu bạn đang nhập hoặc bước chưa xác nhận sẽ chưa được lưu. Bạn có chắc chắn muốn quay về Trang chủ không?"` (`14px` `#475467`, line-height `1.5`, `mt-2`).
   - **Footer Buttons (`grid-cols-2`, `gap: 10px`, `mt-6`):**
     - Left: `"Thoát không lưu"` (`height: 44px`, radius `12px`, bg `#FEF3F2`, border `1px solid #FECDCA`, text `#B42318` SemiBold; hover bg `#FEE4E2`).
     - Right: `"Ở lại tiếp tục"` (`height: 44px`, radius `12px`, bg `#A50064`, text `#FFFFFF` Bold; hover bg `#870052`).
2. **`CustomerHandoffModal.tsx`:** Desktop centered `440px` (`radius: 20px`) / Mobile Bottom Sheet (`top radius: 20px`), MoMo gradient header `#A50064 → #F95396`, TTL countdown, `Expire Now` amber button, new phone check, OTP + Face/NFC.
3. **Document Lightbox Modal:** Desktop `max-width: 720px` (`92vw`), `radius: 20px`, image `max-height: 70vh` `object-fit: contain`.
4. **Assistant Slide-over Drawer (`CopilotDrawer.tsx`):** Desktop right drawer `520px` (`height: 100dvh`) / Mobile `100vw` containing `Hỏi trợ lý`, `FinQL Console`, and an entry card with button `"Mở màn hình Tasks & Audit log"` (closes drawer and opens `TraceScreen`, preserving the active workflow step on return).
5. **Tasks & Audit log Full-Screen View (`TraceScreen.tsx`, replaces legacy `ProgressDrawer`):** Full-screen overlay (`fixed inset-0 z-50`) while the underlying Hub or Wizard stays mounted (`inert`). Top header has `"Quay lại"`, ticket selector, and `"Tải lại"`; left `240px` vertical tab rail (`TraceSideTabs.tsx`: Sơ đồ truy vết, Tasks, Audit log); right content pane has centered 3-mode switch (**Sơ đồ**, **Tra cứu**, **Cách đọc và diễn biến**).

---

## 7. HOVER, FOCUS & INTERACTION MATRIX (CARDS & BUTTONS)

All transitions: `transition: all 150ms cubic-bezier(0.4, 0, 0.2, 1)`. Keyboard focus: `focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#FEC8DC]`.

| Component | Default | Hover | Active / Pressed | Disabled |
| :--- | :--- | :--- | :--- | :--- |
| **Feature Hub Tile / Ticket Row (Interactive Card)** | Bg `#FFFFFF` (or `#F9FAFB`), border `1px solid #EBECEF`, shadow `0 2px 8px rgba(16,24,40,0.04)` | Bg `#FFFFFF`, border **`1px solid #FEC8DC`**, shadow **`0 6px 16px rgba(165,0,100,0.08)`**, `translateY(-2px)` | Border `#A50064`, bg `#FFEFF4/60`, `translateY(0)` | Opacity `55%` |
| **Static Info Card** *(Ledger, Policy, HTKH Brief)* | Bg `#FFFFFF`, border `1px solid #EBECEF`, shadow `0 2px 8px rgba(16,24,40,0.04)` | **No lift / no shift** (keep reading surface calm) | N/A | N/A |
| **8-Part Continue CTA (`#A50064`)** | Bg `#A50064`, text `#FFFFFF` Bold, `48px` H, radius `12px` | Bg **`#870052`**, shadow `0 6px 16px rgba(165,0,100,0.30)`, `translateY(-1px)` | Bg `#6E0042`, `translateY(0)` | Bg `#F2F4F7`, text `#98A2B3`, border `#EBECEF` |
| **2-Part Back Button (`#EBECEF`)** | Bg `#EBECEF`, text `#344054` SemiBold, `48px` H, radius `12px` | Bg **`#DCE0E5`**, text `#101828` | Bg `#D0D5DD` | Bg `#F4F5F7`, text `#98A2B3` |
| **Secondary Brand Button** | Bg `#FFEFF4`, text `#A50064`, border `1px solid #FEC8DC`, `40px` H, radius `10px` | Bg `#FEC8DC/60`, border `#F95396`, text `#870052` | Bg `#FEC8DC` | Opacity `50%` |
| **Wizard Exit Button** | Bg `#F4F5F7`, text `#344054`, border `1px solid #EBECEF`, `36px` H, radius `10px` | Bg `#FEF3F2`, border `#FECDCA`, text `#B42318` | Bg `#FEE4E2` | N/A |

---
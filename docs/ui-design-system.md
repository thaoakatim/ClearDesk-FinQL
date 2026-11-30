# CLEARDESK FINQL — MOMO 2.0 FRONTEND DESIGN SYSTEM & UI ARCHITECTURE PROMPT

> **Role:** Act as a Senior Product Designer & Frontend Architect specializing in the **MoMo 2.0 Fintech Ecosystem**.
> **Stack:** React 19 + TypeScript (`strict: true`) + Tailwind CSS v4 (`@tailwindcss/vite`) + `lucide-react` inside `src/client/`.
> **Mandate:** Build a **Light-Mode, Web-First, Fully Responsive (`1440px` Desktop → `375px` Mobile)** enterprise fintech ops workspace for **ClearDesk FinQL** strictly enforcing every hex color, spacing, typography, radius, elevation, image size, modal dimension, and hover state below. NEVER use dark-mode slate backgrounds for the main workspace; ALWAYS use crisp `#FFFFFF` layered cards over `#F4F5F7` canvas with official MoMo Pink `#A50064` accents.

---

## 0. GLOBAL DESIGN TOKENS (`src/client/styles/index.css` — Tailwind v4 `@theme`)

### 0.1. Fixed MoMo 2.0 Brand & Semantic Color Palette (STRICT — NO UNAPPROVED COLORS)

Define these exact CSS custom properties / Tailwind `@theme` tokens:

- **Primary MoMo Brand Scale (Official Palette):**
  - `--momo-pink-plus2` (**MoMo Pink Primary**): `#A50064` — Primary CTAs, brand logo, active tab indicator, active text on `#FFEFF4`, primary links.
  - `--momo-pink-hover` (Deep Press/Hover): `#870052` — Hover state for `#A50064` solid buttons (maintains > 9:1 contrast with `#FFFFFF` text).
  - `--momo-pink-plus1` (Vibrant Accent): `#F95396` — Secondary live indicators, AI pulse dot, gradient end-stop on hero badge, focus ring accent.
  - `--momo-pink` (Mid Pink): `#FF9DBE` — Soft decorative dividers, chart secondary accent (NEVER put white text on `#FF9DBE`).
  - `--momo-pink-minus1` (Soft Pink Border): `#FEC8DC` — Active card border, Guided Tour border, focus outline (`ring-[#FEC8DC]`), badge stroke.
  - `--momo-pink-minus2` (Pastel Blush Surface): `#FFEFF4` — Active sidebar item fill, squircle icon container fill, AI/MoMo tint banner background.
- **Core Neutrals:**
  - `--bg-canvas`: `#F4F5F7` — Main workspace outer background.
  - `--bg-surface`: `#FFFFFF` — All cards, sidebar, top header, modals, inputs.
  - `--bg-subtle`: `#F9FAFB` — Table header rows, code/FinQL preview inset blocks, inactive tab track.
  - `--border-default`: `#EBECEF` — `1px solid` hairline separator on all cards, header, sidebar, tables.
  - `--border-strong`: `#D0D5DD` — Input default border & secondary button border.
  - `--text-black`: `#000000` — H1 page titles, KPI hero VND amounts, primary brand wordmark.
  - `--text-primary`: `#101828` — Card titles (H2), primary body text, table primary cells.
  - `--text-secondary`: `#475467` — Subheadings, field labels, secondary descriptions.
  - `--text-muted`: `#667085` — Captions, timestamps, helper text, placeholder text.
- **Semantic Fintech Risk & Status Colors (Pastel-Harmonized):**
  - **Success / Approved / Safe:** Text `#067647` | Solid `#12B76A` | Pastel Bg `#E6F7ED` | Border `#ABEFC6`.
  - **Warning / Waiting Human / Hold:** Text `#B54708` | Solid `#F79009` | Pastel Bg `#FFFAEB` | Border `#FEDF89`.
  - **Danger / Fraud / Hard Blocker / NĐ 13 SOC Alert:** Text `#B42318` | Solid `#D92D20` | Hover `#B42318` | Pastel Bg `#FEF3F2` | Border `#FECDCA`.
  - **Info / Investigating / Read-Only FinQL:** Text `#175CD3` | Solid `#2E90FA` | Pastel Bg `#E6F2FF` | Border `#B2DDFF`.

### 0.2. Typography System (Vietnamese-First)

Load **`Be Vietnam Pro`** (weights `400, 500, 600, 700`) and **`JetBrains Mono`** (weights `400, 500, 600`) in `index.html`.

- **Primary UI Font:** `'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
- **Technical / Code / Currency Font:** `'JetBrains Mono', ui-monospace, monospace` (for `FinQL` statements, `run_id`, `task_id`, `entry_hash`, masked CCCD `079******512`, phone `090****456`).
- **Numeric Rule:** Apply `font-variant-numeric: tabular-nums` (`tabular-nums`) to ALL VND amounts (`20.500.000đ`), percentages, risk scores, and countdown timers.
- **Exact Type Scale:**
  - **H1 (Page Title):** Desktop `24px` / Mobile `20px` | `700 Bold` | Line-height `1.3` | Tracking `-0.02em` | Color `#000000`.
  - **KPI / Hero Metric (VND / Score):** Desktop `28px–32px` / Mobile `24px` | `700 Bold` | Line-height `1.2` | Tracking `-0.02em` | Color `#000000` (or `#A50064` for net highlight).
  - **H2 (Card / Section Title):** Desktop `18px` / Mobile `16px` | `600 SemiBold` | Line-height `1.35` | Tracking `-0.01em` | Color `#101828`.
  - **Subheading / Table Header:** `13px–14px` | `600 SemiBold` | Line-height `1.4` | Tracking `0em` | Color `#475467` (uppercase `12px` `tracking-[0.04em]` for table columns).
  - **Body Text & Table Cells:** `14px` | `400 Regular` / `500 Medium` | Line-height `1.5` (`21px`) | Tracking `0em` | Color `#101828`.
  - **Caption / Helper Text:** `12px` | `400 Regular` | Line-height `1.4` (`17px`) | Tracking `0.01em` | Color `#667085`.
  - **Status Pill / Micro Tag:** `11px` | `600 SemiBold` | Line-height `1.2` | Tracking `0.02em`.

### 0.3. Elevation & Subtle Guilloche Pattern

- **Default Card Shadow:** `0 2px 8px rgba(16, 24, 40, 0.04)` + `1px solid #EBECEF`.
- **Interactive Card Hover Shadow:** `0 6px 16px rgba(165, 0, 100, 0.08)` + `1px solid #FEC8DC`.
- **Modal / Drawer Shadow:** `0 20px 48px rgba(16, 24, 40, 0.16)`.
- **Banknote Guilloche Pattern:** Define `.bg-guilloche-momo` using a minimal inline SVG geometric wave pattern in `#A50064` at `opacity: 0.04` — apply **ONLY** on the Case Hero Summary Card (top of Center Pane).

---

## 1. ZONE 1 — STICKY TOP HEADER BAR (`WorkspaceShell.tsx`)

- **Dimensions & Placement:** Sticky top (`top: 0`, `z-index: 30`), width `100%` of main shell (`calc(100% - 260px)` on Desktop `>= 1024px`, `100%` on Mobile), fixed height **`64px`**, padding **`0 24px`** (Mobile: `0 16px`).
- **Surface & Border:** Background `#FFFFFF`, bottom border `1px solid #EBECEF`.
- **Alignment:** Flex row, `items-center`, `justify-between`, `gap: 16px`.
- **Left Section:**
  - Mobile (`< 1024px`): Hamburger menu button (`40px × 40px`, radius `10px`, icon `20px` `#101828`) to open Left Sidebar Drawer.
  - Breadcrumb / Active Context: `"ClearDesk FinQL"` (`12px`, `500`, `#667085`) `/` Active Playbook Title (`16px` SemiBold `#000000`, line-height `1.3`) + inline `run_id` monospace chip (`11px`, `JetBrains Mono`, bg `#F4F5F7`, text `#475467`, padding `2px 8px`, radius `6px`).
- **Right Section (Controls Cluster, `gap: 12px`):**
  1. **Role Switcher Segmented Control (Critical RBAC Demo):**
     - Container: Height `40px`, padding `3px`, bg `#F4F5F7`, border `1px solid #EBECEF`, radius `12px`.
     - Active Segment (`CSKH_TIER1` or `RISK_OPS_TIER2`): Bg `#A50064`, text `#FFFFFF`, font `12px` SemiBold, radius `9px`, padding `0 12px`, shadow `0 1px 3px rgba(165,0,100,0.25)`.
     - Inactive Segment: Bg `transparent`, text `#475467`, hover bg `#FFEFF4` + text `#A50064`.
     - Displays Persona Subtitle tooltip/micro-label: `"Nguyễn Minh Anh (STAFF-HTKH-01)"` vs `"Trần Hoàng Nam (STAFF-HQ-02)"`.
  2. **Live AI Status Pill:** Height `32px`, padding `0 10px`, radius `999px`, `11px` SemiBold:
     - Live Bedrock Nova Lite: Bg `#FFEFF4`, border `1px solid #FEC8DC`, text `#A50064`, pulsing `8px` dot `#F95396` (`"Amazon Nova Lite"`).
     - Fallback Mode: Bg `#FFFAEB`, border `1px solid #FEDF89`, text `#B54708` (`"Fallback Mode"`).
  3. **Task Monitor Button:** `40px` height secondary button (icon `16px` + `"Tasks"` + unread/running count pill in `#A50064` `#FFFFFF`).
  4. **Reset Sandbox Button:** `40px` height ghost/outline button (`border: 1px solid #D0D5DD`, text `#475467`, icon `RotateCcw` `16px`), hover border `#FEC8DC`, bg `#FFEFF4`, text `#A50064`.

---

## 2. ZONE 2 — COLLAPSIBLE "JUDGE 2-MINUTE GUIDED TOUR" STRIP (`GuidedTourBanner.tsx`)

- **Placement:** Inside Main Content top (above the 12-col grid), full width, margin-bottom `20px`.
- **Dimensions & Surface:** Min-height `52px`, padding `12px 16px`, radius `14px`, bg `#FFEFF4`, border `1px solid #FEC8DC`.
- **Typography & Content:**
  - Left squircle icon (`32px × 32px`, radius `10px`, bg `#A50064`, icon `Sparkles` `16px` `#FFFFFF`).
  - Title: `"Hướng dẫn Chấm thi 2 Phút:"` (`13px` Bold `#A50064`, line-height `1.4`).
  - 5 clickable micro-step pills (`height: 28px`, padding `0 10px`, radius `999px`, bg `#FFFFFF`, border `1px solid #FEC8DC`, text `12px` Medium `#101828`; active/completed pill bg `#A50064` text `#FFFFFF`):
    1. `Chặn DELETE & NĐ 13 (ACC-VIP-999)`
    2. `Đổi Role che PII`
    3. `PB1 Handoff / Rollback → PB3 ATO`
    4. `PB2 Fake Bill 2 lớp`
    5. `PB4 Thừa kế 4 nhóm nghĩa vụ`
  - Right collapse `×` icon button (`28px × 28px`, text `#A50064`, hover bg `#FEC8DC/50`).

---

## 3. ZONE 3 — LEFT SIDEBAR NAVIGATION & TICKET QUEUE (`WorkspaceShell` + `TicketQueuePane.tsx`)

- **Desktop (`>= 1024px`):** Fixed width **`260px`**, height `100vh`, sticky `top: 0`, bg `#FFFFFF`, right border `1px solid #EBECEF`, flex-col layout.
- **Mobile/Tablet (`< 1024px`):** Slide-over Drawer from left (`width: 280px`, `z-index: 50`, backdrop `rgba(16, 24, 40, 0.45)` + `backdrop-blur-[2px]`).
- **3 Vertical Sub-Sections inside Sidebar:**
  1. **Brand Header (`64px` height, padding `0 16px`, border-bottom `1px solid #EBECEF`):**
     - Squircle Logo (`36px × 36px`, radius `10px`, bg `#A50064`, white geometric `FinQL` mark) + `"ClearDesk"` (`16px` Bold `#000000`) + `"FinQL"` (`16px` Bold `#A50064`) + micro caption `"MoMo 2.0 Ops AI"` (`11px` `#667085`).
  2. **Scrollable Middle Area (`padding: 16px 12px`, `overflow-y: auto`):**
     - **Group A — 1-Click Scenario Simulator (8 Kịch bản):**
       - Section header: `"KỊCH BẢN DEMO (1-CLICK)"` (`11px` SemiBold `#667085`, uppercase, tracking `0.05em`, padding `0 8px 8px`).
       - 8 compact trigger rows: Height **`40px`**, padding `0 10px`, radius **`10px`**, `gap: 10px`, icon `16px` `#A50064` inside `26px × 26px` radius-`8px` `#FFEFF4` tile, label `13px` Medium `#101828` (truncate ellipsis).
       - Hover state: bg `#FFEFF4`, text `#A50064`, subtle translateX(`2px`), `transition: all 150ms ease`.
     - **Group B — Active Ticket Queue (`margin-top: 20px`):**
       - Section header: `"HÀNG ĐỢI HỒ SƠ"` (`11px` SemiBold `#667085`) + count pill (`11px`, bg `#FFEFF4`, text `#A50064`).
       - Ticket Item Card: Padding `10px 12px`, radius **`12px`**, margin-bottom `8px`, border `1px solid transparent`:
         - Default: bg `#F9FAFB`, border `1px solid #EBECEF`.
         - Hover: bg `#FFFFFF`, border `1px solid #FEC8DC`, shadow `0 2px 6px rgba(165,0,100,0.06)`.
         - Active/Selected: bg `#FFEFF4`, border `1px solid #A50064` (or `border-left: 3px solid #A50064`), title text `#A50064` SemiBold.
         - Contains: Severity Pill (`P0` Danger `#FEF3F2/#B42318`, `P1` Pink `#FFEFF4/#A50064`, `P2` Info `#E6F2FF/#175CD3`), Ticket Title (`13px` SemiBold, 1 line), Subject Ref (`11px` `JetBrains Mono` `#667085`) + Status badge (`11px`).
  3. **Bottom Staff Persona & Session Footer (`padding: 12px 16px`, border-top `1px solid #EBECEF`, bg `#FFFFFF`):**
     - Avatar squircle (`36px × 36px`, radius `10px`, bg `#FFEFF4`, text `#A50064` Bold initials) + Staff Name (`13px` SemiBold `#101828`) + Role & Session ID (`11px` `#667085`, `JetBrains Mono` first 8 chars of `session_id`).

---

## 4. ZONE 4 — MAIN CONTENT WORKSPACE & RESPONSIVE 12-COLUMN GRID

- **Outer Canvas:** Background `#F4F5F7`, min-height `calc(100vh - 64px)`, padding **`24px 28px`** on Desktop (`16px` on Mobile).
- **Centered Container:** `max-width: 1360px`, `margin: 0 auto`.
- **12-Column CSS Grid (`gap: 20px` Desktop / `16px` Mobile):**
  - **Center Case Detail Column:** `col-span-12 xl:col-span-7` (`~58%` width on `>= 1280px`) — vertical stack of cards with `gap: 20px`.
  - **Right Copilot & FinQL Column:** `col-span-12 xl:col-span-5` (`~42%` width on `>= 1280px`) — sticky tall panel (`height: calc(100vh - 112px)` on `>= 1280px`, `min-height: 540px` on Mobile/Tablet).

---

## 5. ZONE 5 — COMPONENT CARD SPECIFICATIONS (CENTER & RIGHT PANES)

Every main card strictly uses: `background: #FFFFFF`, `border: 1px solid #EBECEF`, `border-radius: 16px`, `padding: 20px 24px` (Mobile: `16px`), `box-shadow: 0 2px 8px rgba(16, 24, 40, 0.04)`.

### 5.1. Hero Case Summary & AI Decision Brief Card (Top of Center Pane)

- **Surface:** `#FFFFFF` + subtle `.bg-guilloche-momo` (`opacity: 0.04`) overlay + top `3px` accent bar in `#A50064`.
- **Header Row:** Squircle Playbook Icon (`44px × 44px`, radius `12px`, bg `#FFEFF4`, icon `22px` `#A50064`) + H1 Case Title (`20px–24px` Bold `#000000`) + Status Pill (`radius: 999px`) + `run_id` monospace tag.
- **KPI Metric Strip (2–3 mini boxes, `grid-cols-2 sm:grid-cols-3`, `gap: 12px`, `margin-top: 16px`):**
  - Each box: bg `#F9FAFB`, border `1px solid #EBECEF`, radius `12px`, padding `12px 14px`.
  - Label `12px` Medium `#667085`; Hero Value `22px–28px` Bold `#000000` (`tabular-nums`); VND values formatted `20.500.000đ`.
- **AI Decision Brief Box (`margin-top: 16px`):**
  - Bg `#FFEFF4/60`, border `1px solid #FEC8DC`, radius `12px`, padding `14px 16px`.
  - Header badge: `"Trợ lý AI Amazon Nova • Zero-PII-to-LLM"` (`11px` SemiBold `#A50064`).
  - Body: `14px` Regular `#101828`, line-height `1.55`.

### 5.2. Playbook-Specific Cards (Center Pane)

- **Playbook 1 (`ConsolidationView.tsx` — 2-Wallet Comparison & Policy Card):**
  - 2-column comparison grid (`grid-cols-1 md:grid-cols-2`, `gap: 16px`): Ví A (Cũ — CMND 9 số) vs Ví B (Đích — CCCD 12 số). Each wallet sub-card: radius `12px`, padding `16px`, border `1px solid #EBECEF`, bg `#F9FAFB`; masked fields (`079******512`, `090****456`) highlighted in `JetBrains Mono` with lock icon (`#667085` when masked in Tier 1; `#067647` green eye icon + `"Audited Unmasked"` badge when Tier 2).
  - Policy-as-Code 3-Tier Checklist rows: height `>= 40px`, radius `10px`, status icon `18px` + rule explanation `13px`.
  - When status is `WAITING_CUSTOMER`: Prominent `#FFEFF4` action banner with MoMo Pink CTA **`[Mở Cổng Khách hàng (Customer Handoff)]`**.
- **Playbook 2 (`ReconcileFakeBillView.tsx` — Hybrid Fake Bill & 3-Way Table):**
  - **Image Upload & 1-Click Sample Picker Zone:** Dashed border `1.5px dashed #FEC8DC`, bg `#FFEFF4/40`, radius `14px`, padding `16px`. Preview image container: **`max-height: 220px`**, `object-fit: contain`, radius `10px`, border `1px solid #EBECEF`, clickable to open `720px` Lightbox Modal. Two 1-click sample buttons below (`40px` height, radius `10px`, thumbnail `28px × 28px` radius `6px`).
  - **3-Way Reconciliation Matrix Table:** Clean white table (`1px solid #EBECEF`, radius `12px`, header bg `#F9FAFB`, `12px` SemiBold uppercase `#475467`, cells `14px` `#101828`, padding `12px 14px`). Highlight `NOT_FOUND_IN_LEDGER` in Danger Pill (`#FEF3F2`/`#B42318`) and `TIMEOUT_68` in Warning Pill (`#FFFAEB`/`#B54708`).
- **Playbook 3 (`MoneyTrailGraphView.tsx` — Interactive Multi-Hop SVG Graph):**
  - Graph Container: Width `100%`, height **`280px`** (Mobile: `240px`), bg `#F9FAFB`, border `1px solid #EBECEF`, radius `14px`, subtle dot-grid background.
  - SVG Nodes (`150px × 64px`, rx `12`): Safe/Victim node fill `#FFFFFF` stroke `#A50064` (`2px`); High-Risk Mule nodes (`risk_score > 75`) fill `#FEF3F2` stroke `#D92D20` (`2px`) with risk pill badge (`#D92D20` text `#FFFFFF`); Edges `2px` animated dashed arrows with VND amount pill (`11px` Bold `#101828` on `#FFFFFF` pill).
  - Emergency Action: Danger Solid CTA **`[KÍCH HOẠT PHONG TỎA KHẨN CẤP]`** (`44px` height, bg `#D92D20`, hover `#B42318`, text `#FFFFFF`).
- **Playbook 4 (`EstateSettlementView.tsx` — Digital Estate 2-Phase + 4-Group MoMo Table + HTKH Advisory Card):**
  - **Top Phase Switcher / Sample Picker:** 2 sample document buttons (`Giấy chứng tử giả lập` — Pha 1 & `Văn bản Công chứng giả lập` — Pha 2) + Preview thumbnail (`max-height: 200px`, clickable lightbox) + Toggle switch `"Thử lỗi niêm yết < 15 ngày (Điều 59 Luật Công chứng 2024)"` (`height: 36px`, bg `#FFFAEB`, border `#FEDF89`).
  - **Post-Mortem Alert Banner (if `POST_MORTEM_DRAINING_ALERT`):** Bg `#FEF3F2`, border `1px solid #FECDCA`, radius `12px`, padding `14px 16px`, text `#B42318` + CTA button `"Truy vết dòng tiền (Playbook 3)"`.
  - **4-Category MoMo Obligations Table:** Grouped clearly with color-coded category chips:
    1. `PARTNER_LOAN` (`#FFEFF4` / `#A50064`) — Ví Trả Sau, Vay Nhanh, Trả góp (hiển thị trần cấn trừ theo Điều 615 BLDS 2015).
    2. `AUTO_DEBIT_BANK` (`#E6F2FF` / `#175CD3`) — Auto-Debit thẻ ngân hàng (hiển thị trạng thái `ACTIVE` → `SUSPENDED_ESTATE` → `CANCELLED`).
    3. `RECURRING_SUBSCRIPTION` (`#FFFAEB` / `#B54708`) — Thu hộ điện/nước/iCloud/Netflix.
    4. `PENDING_DISPUTE_FEE` (`#FEF3F2` / `#B42318`) — Giao dịch treo & phí dịch vụ.
  - **HTKH Advisory & Family Brief Card (3-Block Dedicated Card):**
    - Outer card: `border: 1.5px solid #FEC8DC`, bg `#FFFFFF`, radius `16px`, padding `20px`.
    - **Block A (Cảnh báo Tác nghiệp Khẩn cho HTKH):** Bg `#FFFAEB`, border `#FEDF89`, radius `12px`, padding `12px 14px`, bullet list `13px` `#B54708`.
    - **Block B (Bảng kê Tài sản – Khấu trừ – Di sản Ròng):** Crisp accounting ledger rows, right-aligned `tabular-nums`, bottom summary row bg `#FFEFF4` text `#A50064` Bold `16px`.
    - **Block C (Bản nháp Thông báo Chia buồn & Hướng dẫn Gia đình):** Bg `#F9FAFB`, border `1px solid #EBECEF`, radius `12px`, padding `14px 16px`, `13.5px` line-height `1.6` `#101828`. Top-right status pill: `"BẢN NHÁP (Chờ duyệt Saga)"` (`#FFFAEB`/`#B54708`) → turns `"ĐÃ PHÁT HÀNH (Saga Step 4 OK)"` (`#E6F7ED`/`#067647`) + **`[Sao chép thông báo]`** button!

### 5.3. Saga Progress Timeline Card & Human-in-the-Loop Approval Bar

- **Saga Progress Card (`SagaProgressCard.tsx`):** Vertical stepper (`24px` circle icons connected by `2px` vertical line `#EBECEF`):
  - `SUCCEEDED`: Circle `#12B76A` white check; `RUNNING`: Circle `#A50064` spinning loader; `FAILED`: Circle `#D92D20` X; `COMPENSATED`: Circle `#F79009` undo icon + amber badge `"Đã Rollback hoàn nguyên"`.
- **Approval Bar (`ApprovalBar.tsx`):** Sticky bottom card (`background: #FFFFFF`, `border: 1.5px solid #FEC8DC`, `border-radius: 16px`, `padding: 16px 20px`, shadow `0 4px 16px rgba(165, 0, 100, 0.08)`).
  - Left: Required RBAC Role badge + Idempotency notice (`12px` `#667085`).
  - Right: Primary CTA button (`44px` height, min-width `180px`, disabled with lock reason if Hard Blocker or wrong RBAC role; shows spinner on submit to block double-clicks). For PB4 Phase 2: `CSKH_TIER1` sees **`[Xác nhận chứng từ & Trình Hội sở]`**; `RISK_OPS_TIER2` sees **`[Ký duyệt Giải ngân]`**.

### 5.4. Right Pane — 3-Tab Copilot, FinQL Console & Trace (`CopilotFinqlPane.tsx`)

- **Card Container:** `#FFFFFF`, `border: 1px solid #EBECEF`, radius `16px`, `display: flex`, `flex-direction: column`, overflow hidden.
- **Segmented Tab Header (`52px` height, padding `8px 12px`, border-bottom `1px solid #EBECEF`, bg `#F9FAFB`):**
  - 3 equal tabs (`height: 36px`, radius `10px`, `13px` SemiBold): `Copilot AI`, `FinQL Console`, `Tasks & Audit`.
  - Active Tab: bg `#FFFFFF`, text `#A50064`, shadow `0 1px 3px rgba(16,24,40,0.08)`, border `1px solid #FEC8DC`.
  - Inactive Tab: bg `transparent`, text `#475467`, hover text `#A50064`.
- **Tab 1 — `CopilotChatTab.tsx`:**
  - User bubbles: align-right, max-width `85%`, bg `#A50064`, text `#FFFFFF`, radius `14px 14px 4px 14px`, padding `10px 14px`, `14px` line-height `1.5`.
  - AI bubbles: align-left, max-width `92%`, bg `#F9FAFB`, border `1px solid #EBECEF`, text `#101828`, radius `14px 14px 14px 4px`, padding `12px 14px`, includes live SSE step indicator pills (`12px` `#A50064`) + `task_id` citation chip (`11px` `JetBrains Mono`) + `Fallback` tag if active.
  - Bottom Input Bar (`padding: 12px`, border-top `1px solid #EBECEF`): Text input (`42px` height, radius `12px`, border `1px solid #D0D5DD`, focus border `#A50064` + ring `3px #FFEFF4`) + Send button (`42px × 42px`, radius `12px`, bg `#A50064`, icon `Send` `18px` `#FFFFFF`).
- **Tab 2 — `FinqlConsoleTab.tsx`:**
  - Quick Security Test Chips row (`gap: 8px`, `margin-bottom: 10px`):
    - Chip 1: `"Test chặn DELETE"` (fills `DELETE FROM wallet_accounts;`, border `#FECDCA`, bg `#FEF3F2`, text `#B42318`).
    - Chip 2: `"Test NĐ 13 (ACC-VIP-999)"` (fills `FIND IDENTITY_CLUSTER MATCHING (cif_id = "ACC-VIP-999")`, border `#FEC8DC`, bg `#FFEFF4`, text `#A50064`).
  - Code Editor Textarea: `min-height: 120px`, font `'JetBrains Mono'` `13px`, line-height `1.6`, bg `#1D2939` (crisp high-contrast code box ONLY for the DSL editor!), text `#FFEFF4`, radius `12px`, padding `14px`.
  - Run Button (`40px` height, `#A50064`) + Validation Result Box (Green `#E6F7ED` for Read-Only OK; Red `#FEF3F2` displaying exact `ERR_FINQL_MUTATION_FORBIDDEN` or `ERR_FINQL_OUT_OF_TICKET_SCOPE` + `SOC_INSIDER_THREAT_ALERT`).
- **Tab 3 — `TasksAuditTab.tsx`:**
  - Compact live task list (status pill + `task_type` + `latency_ms` + `compiled_finql` preview) + Immutable Audit Hash-Chain feed (`entry_hash` truncated `12` chars in `JetBrains Mono`; `SOC_INSIDER_THREAT_ALERT` highlighted with `#FEF3F2` bg + `#D92D20` left border; `PII_UNMASKED_VIEW` highlighted with `#FFEFF4` bg + `#A50064` left border).

---

## 6. ZONE 6 — POPUPS, MODALS & DRAWERS (EXACT SIZING & LAYOUT)

All overlays use backdrop `rgba(16, 24, 40, 0.50)` + `backdrop-filter: blur(4px)`, `z-index: 60`, smooth `180ms` fade/scale-up animation.

1. **`CustomerHandoffModal.tsx` (Mobile Simulation Frame):**
   - **Desktop (`>= 640px`):** Centered modal, **`width: 440px`**, `max-height: 90vh`, `border-radius: 20px`, bg `#FFFFFF`, shadow `0 20px 48px rgba(16,24,40,0.16)`, overflow-y auto.
   - **Mobile (`< 640px`):** Full-width Bottom Sheet (`width: 100%`, top `border-radius: 20px 20px 0 0`, bottom `0`, `max-height: 92vh`).
   - **Top Header Band:** Solid MoMo gradient `linear-gradient(135deg, #A50064 0%, #F95396 100%)`, padding `20px 24px`, text `#FFFFFF`, displays MoMo Handoff shield icon (`40px × 40px` frosted squircle), `"Cổng Xác Thực Khách Hàng"`, and live **TTL Countdown Pill** (`tabular-nums`, bg `rgba(255,255,255,0.2)`).
   - **Body (`padding: 20px 24px`, `gap: 16px`):** Masked account card (`#F9FAFB`, radius `12px`), New Phone input (`44px` height, radius `12px`) + Instant Duplicate/Recycled SIM status pill, SMS OTP 6-digit input (`44px` height), Face/NFC Biometric Verification card (with `"Giả lập sai khuôn mặt"` demo toggle), and a clearly separated amber demo button **`[Mô phỏng hết hạn TTL (Expire Now)]`** (`38px` height, bg `#FFFAEB`, border `#FEDF89`, text `#B54708`).
   - **Footer CTA:** Full-width `46px` height MoMo Pink button (`#A50064`, radius `12px`, `15px` Bold `#FFFFFF`).

2. **Global Task & Run Trace Drawer (Optional Header Toggle):**
   - **Desktop:** Right slide-over drawer, **`width: 520px`**, `height: 100vh`, bg `#FFFFFF`, left border `1px solid #EBECEF`, header `64px`, padding `20px 24px`.
   - **Mobile:** `width: 100vw`, `height: 100vh`.

3. **Sample Document Lightbox Modal (Clicking PB2 Bill or PB4 Death Cert/Notarized Doc):**
   - **Desktop:** Centered modal, **`max-width: 720px`**, `width: 92vw`, `border-radius: 20px`, padding `20px`, bg `#FFFFFF`.
   - **Image sizing:** `max-height: 70vh`, `width: 100%`, `object-fit: contain`, radius `12px`, border `1px solid #EBECEF`.

---

## 7. ZONE 7 — BUTTON SYSTEM, INPUTS & EXACT HOVER / INTERACTION STATES

All interactive elements use `transition: all 150ms cubic-bezier(0.4, 0, 0.2, 1)` and accessible keyboard focus ring (`focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#FEC8DC]`).

| Element / Variant                                             | Default Style                                                                                                                 | Hover State                                                                                      | Active / Pressed                                           | Disabled State                                                                  |
| :------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- | :--------------------------------------------------------- | :------------------------------------------------------------------------------ |
| **Primary CTA Button** _(Approve, Send, Confirm)_             | Bg `#A50064`, Text `#FFFFFF`, `14px` SemiBold, H `40px` (Mobile `44px`), radius `10px–12px`, px `16px`                        | Bg **`#870052`**, shadow `0 4px 12px rgba(165,0,100,0.28)`, `translateY(-1px)`                   | Bg `#6E0042`, `translateY(0px)`, shadow none               | Bg `#F2F4F7`, Text `#98A2B3`, border `1px solid #EBECEF`, `cursor: not-allowed` |
| **Secondary Brand Button** _(Open Handoff, Sample Pick)_      | Bg `#FFEFF4`, Text `#A50064`, border `1px solid #FEC8DC`, H `40px`, radius `10px–12px`                                        | Bg **`#FEC8DC/60`**, border **`#F95396`**, text `#870052`                                        | Bg `#FEC8DC`, text `#A50064`                               | Opacity `50%`, `cursor: not-allowed`                                            |
| **Outline Neutral Button** _(Reset, Cancel, Copy)_            | Bg `#FFFFFF`, Text `#344054`, border `1px solid #D0D5DD`, H `40px`, radius `10px`                                             | Bg `#F9FAFB`, border `#A50064`, text `#A50064`                                                   | Bg `#FFEFF4`, border `#A50064`                             | Opacity `50%`, `cursor: not-allowed`                                            |
| **Danger CTA Button** _(Emergency Freeze PB3)_                | Bg `#D92D20`, Text `#FFFFFF`, H `44px`, radius `12px`, `14px` Bold                                                            | Bg **`#B42318`**, shadow `0 4px 12px rgba(217,45,32,0.28)`, `translateY(-1px)`                   | Bg `#912018`, `translateY(0)`                              | Bg `#FEF3F2`, Text `#FDA29B`                                                    |
| **Interactive Cards** _(Ticket Row, Sample Card, Graph Node)_ | Bg `#FFFFFF`, border `1px solid #EBECEF`, shadow `0 2px 8px rgba(16,24,40,0.04)`                                              | Border **`1px solid #FEC8DC`**, shadow **`0 6px 16px rgba(165,0,100,0.08)`**, `translateY(-1px)` | Border `#A50064`, bg `#FFEFF4/40`                          | Opacity `60%`                                                                   |
| **Static Info Cards** _(Brief, Ledger Table, Saga Card)_      | Bg `#FFFFFF`, border `1px solid #EBECEF`, shadow `0 2px 8px rgba(16,24,40,0.04)`                                              | **NO lift / NO movement** (keep layout calm and readable; subtle border `#D0D5DD` optional)      | N/A                                                        | N/A                                                                             |
| **Text Inputs & Selects**                                     | Bg `#FFFFFF`, Text `#101828`, Placeholder `#98A2B3`, border `1px solid #D0D5DD`, H `40px–44px`, radius `10px–12px`, px `12px` | Border `#98A2B3`                                                                                 | Focus: Border **`#A50064`** + Ring **`0 0 0 3px #FFEFF4`** | Bg `#F9FAFB`, Text `#667085`                                                    |

---

## 8. RESPONSIVE & LOCALIZATION CHECKLIST

- **Desktop (`1440px`):** `260px` Sidebar + `64px` Header + 12-col Grid (`7` Center + `5` Right Copilot) — zero horizontal scroll.
- **Laptop (`1024px–1279px`):** `240px` Sidebar + stacked Center (`col-span-12`) & Right Copilot (`col-span-12`) so tables never squish.
- **Mobile (`375px`):** Sidebar collapses to slide-over drawer; Header keeps Hamburger + compact Role Toggle + Reset icon; H1 `20px`, KPI `24px`, card padding `16px`, buttons `44px` touch targets, `CustomerHandoffModal` renders as bottom sheet.
- **Vietnamese Localization:** 100% natural Vietnamese Fintech copy with proper diacritics (`15.350.000đ`, `Ví Trả Sau`, `Túi Thần Tài`, `Vay Nhanh`, `Điều 59 Luật Công chứng 2024`, `Điều 615 BLDS 2015`, `Nghị định 13/2023/NĐ-CP`).

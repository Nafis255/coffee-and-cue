# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Cashier (`cashier`):** Outlet staff on a 10" landscape tablet or POS PC handling fast dine-in/takeaway orders, billiard table sessions, payments, and thermal receipt printing during busy shifts, including when WiFi drops.
- **Outlet Manager (`manager`):** Store supervisor on laptop or tablet managing menu items, recipes, billiard rate plans, ingredient purchases, waste, stock opname, and shift cash reconciliation.
- **Business Owner (`owner`):** Café-billiard owner on mobile phone or laptop checking daily revenue, F&B vs. table revenue split, low-margin menus, low-stock alerts, shift cash discrepancies, and immutable activity logs.
- **Prospective Freelance Clients (Demo Evaluators):** Decision-makers on laptop or phone trying the self-guided public demo without assistance to evaluate product reliability and engineering quality.
- **Customers (Public, No Account):** Guests viewing digital receipts via QR code on their own phones (MVP); self-service menu browsing, QR ordering, and reservations are planned for Phase 2.
- **Kitchen & Bar Team (`kitchen`):** Planned for Phase 3 (Kitchen Display System on kitchen tablet).

## Product Purpose

Coffee & Cue is an offline-first POS, recipe-based COGS (HPP) and inventory ledger, and time-based billiard table billing system for small-to-medium cafés, restaurants, and entertainment venues. It is built as a flagship freelance portfolio project using a fictional demo outlet (**Coffee & Cue Makassar**).

Success is measured by demonstrable, trustworthy quality rather than feature volume:
- Unaided demo completion by prospective clients (5/5 evaluators completing the core order-to-report flow without guidance).
- Zero lost or duplicate transactions after up to 8 hours offline (500+ queued local transactions) and zero Rupiah billing error on cross-rate billiard sessions.
- Fast cashier flow (<= 30 seconds for a 3-item transaction; <= 100 ms tap response on mid-range Android tablets) and <= 2 second load time for 90-day dashboard reports.
- Public page Lighthouse scores >= 90 for performance and accessibility, >= 90% test coverage on shared business logic, and 6 passing Playwright E2E flows in CI.

## Positioning

General-purpose SMB POS apps rarely combine F&B cashiering, recipe-driven automated COGS and stock ledger tracking, and server-verified time-based billiard table billing in a single offline-first web/PWA product. Coffee & Cue unifies all three (including automatic day/night/weekend rate splitting across operational days and an immutable audit log for voids, discounts, and cash variance), with a Phase 3 roadmap for IoT table-light relay control.

## Operating Context

- **Venue environment:** Indonesian SMB café-billiard outlets operating in WITA (UTC+8), IDR (Rupiah), and Bahasa Indonesia, with peak traffic on weekend nights and unreliable WiFi.
- **Operational day:** Runs from 06:00 to 06:00 the next morning so late-night sessions (e.g. Friday 23:00 to Saturday 01:00) stay on Friday's rate and sales day.
- **Billing & tax rules:** Menu and table prices are displayed tax-exclusive. Default service charge is 5% and PBJT regional tax is 10%, calculated per tax category (`fnb` vs. `hiburan`) and itemized on receipts. Table sessions round up to 15-minute increments with a 60-minute minimum.
- **Hardware & receipts:** 58/80 mm thermal printers (QZ Tray on Windows PC, LAN/WiFi bridge on Android tablet) with mandatory on-screen receipt preview fallback and public QR digital receipts (P2).
- **Controls:** Cashiers log in via 4-6 digit PIN (including offline), can discount up to 10% (higher discounts require manager PIN), must give a reason for voids/discounts, and must log a note when shift cash variance exceeds Rp10.000.

## Capabilities and Constraints

- **Active workspace scope:** Current work focuses on refining and expanding `ui-prototype/` (React 19, Vite 6, Tailwind CSS v4, Motion, TypeScript) covering the 7 priority demo screens (P1 Landing, P2 Digital Receipt, K3 POS Home, K4 Table Map, K6 Payment, A2 Dashboard, A4 Recipe Editor). The full Turborepo monorepo (`apps/web` Next.js, `apps/pos` React+Vite PWA, `apps/api` Hono, PostgreSQL 16 + Drizzle) is specified in the TDD for later implementation.
- **Locked MVP scope (Modules A-F):** Offline-first POS (A), recipe-based stock & HPP ledger (B), billiard table time-billing (C), basic owner/manager dashboard & reports (D), 4-role RBAC (E), and append-only activity logs (F).
- **Explicitly out of scope:** Full accounting (journal/balance sheet/income tax filing), payroll/attendance, native iOS/Android apps, third-party food delivery marketplace integrations (GoFood, GrabFood, ShopeeFood), and multi-tenant SaaS subscriptions.
- **Portfolio privacy rule:** A real client café-billiard stock/HPP project informed the domain requirements, but it is strictly internal reference and must never appear in the portfolio, case study, or demo data.
- **Open decisions (undecided):**
  - Public domain name (to be decided before M4).
  - Product owner / freelancer personal branding name and contact CTA details for the portfolio case study.
  - Physical test hardware (Android tablet and thermal printer) not yet acquired; screen receipt preview is used in the meantime.

## Brand Commitments

- **Product & demo outlet name:** Coffee & Cue (fictional demo outlet: **Coffee & Cue Makassar**).
- **Language & formatting:** Bahasa Indonesia interface copy; Rupiah formatting with dot thousand separators (`Rp1.234.567`), Indonesian dates (`28 Nov 2026`), and WITA timestamps.
- **Binding logo asset:** Forest-green Coffee & Cue logo (`Elegant Forest-Green Coffee Logo.png` and `ui-prototype/public/logo.png`).
- **UX copy tone:** Plain, direct Indonesian; error messages explain what happened and what action to take next.

## Evidence on Hand

- **Product & technical specifications:**
  - `PRD Coffee & Cue — Sistem Kafe, Resto & Hiburan.md` (v1.5, full functional, NFR, tax, RBAC, and demo spec).
  - `TDD Coffee & Cue — Technical Design Document.md` (v0.5, offline sync mutation log, state machines, API contracts, DB schema).
- **Interactive UI prototype:** `ui-prototype/` with working mock screens (`P1Landing`, `P2DigitalReceipt`, `K3PosHome`, `K4TableMap`, `K6Payment`, `A2Dashboard`, `A4RecipeEditor`), shared billing engine (`ui-prototype/src/lib/engine.ts`), and fictional Makassar demo data (`ui-prototype/src/data/demoData.ts`).
- **Brand & visual assets:**
  - Binding logo: `Elegant Forest-Green Coffee Logo.png` (also at `ui-prototype/public/logo.png`).
  - Placeholder/demo imagery: `ui-prototype/public/images/` (10 food, drink, barista, and billiard lounge photos) and root `.webp` files. Treat these as replaceable demo placeholders, not binding photography.
- **Absences not to fabricate:** No real customer testimonials, no real-venue revenue claims, no real client logos or case studies, and no live production deployment metrics yet. All demo data must remain clearly framed as the fictional Coffee & Cue Makassar outlet.

## Product Principles

1. **Cashier never stops for the internet:** Every core POS and table-session flow must work offline and sync idempotently without losing or duplicating transactions.
2. **Every Rupiah and every gram is traceable:** Sales, voids, discounts, recipes, purchases, waste, stock opname, and cash shifts leave an immutable ledger and audit trail.
3. **Server is the final source of truth:** Client calculations are instant previews; the server recalculates money, COGS, stock movements, and table session duration/rates.
4. **One perfected flow beats many half-finished modules:** Protect the locked MVP scope and prioritize end-to-end reliability on the core demo journeys.
5. **Speed and clarity under pressure:** POS interactions optimize for 1-2 taps and clear connection/sync/shift visibility in dimly lit, fast-paced service environments.

## Accessibility & Inclusion

- **Admin web:** WCAG 2.1 AA contrast and full keyboard navigation (NFR-13).
- **POS cashier:** Touch targets >= 44 px for 10" landscape tablets; dark mode support for night shifts and kitchen screens.
- **Information clarity:** Semantic status indicators (available/success, warning, error) must always pair color with text or an icon, never color alone; monetary figures use right-aligned tabular numerals.

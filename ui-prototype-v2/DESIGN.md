# DESIGN.md: Coffee & Cue Makassar (v2 Editorial Edition)

## Design Read
Reading this as: Specialty coffee house and billiard lounge landing page (with live POS, table-billing, and recipe-COGS demo entry) for Makassar cafe guests and prospective venue owners, in a luxury dark-roast editorial and warm-parchment style, dial ENERGY 3 / RHYTHM 3 / MOTION 2.

## Dial Settings
- **ENERGY: 3 (Bold editorial presence)**: Full-bleed dark-roast hero stage with oversized background serif watermark, studio chiaroscuro drink photography, and dramatic tonal shift into warm parchment.
- **RHYTHM: 3 (Mixed asymmetric compositions)**: Deliberate alternation between dark-roast full-bleed stage, torn-edge parchment craft strip, 12-column asymmetric editorial story spread, filterable dark signature menu with featured spotlight, split billiard floor live preview, and compact 3-column footer.
- **MOTION: 2 (Scroll-reveal, shared-layout transitions, interactive drink choreography)**: Hardware-accelerated `motion/react` transitions (`AnimatePresence` crossfade for the hero tasting switcher, `layoutId` tab indicator for menu categories, purposeful viewport reveals with `viewport={{ once: true }}`, and global `<MotionConfig reducedMotion="user">`). Zero endless decorative loops or floating bounces.

## Brand Identity & Motif
- **Product**: Coffee & Cue Makassar (Jl. Penghibur No. 48, Losari, Makassar).
- **Identity Motif**: The pairing of dark-roast espresso crema and deep emerald billiard felt, anchored by hairline warm-gold editorial rules and italic serif accents (`Cormorant Garamond` italic for craft phrases paired with crisp `Plus Jakarta Sans` UI text).
- **Language**: Natural, direct Bahasa Indonesia. Zero em dashes (R-02), zero buzzwords (R-16), zero fabricated testimonials or fake customer counts (R-17, R-18, R-36).

## Color System (Verified WCAG AA via contrast-check.py)
Maximum 3 core colors + 1 accent (R-29):
1. **Core 1 (Dark Roast Espresso Ground)**:
   - `#120C09` (Primary dark canvas): Warm roasted coffee undertone rather than cold tech slate, matching luxury specialty coffee house photography.
   - `#1E140F` (Elevated dark surface / cards): Subtle tonal lift for menu items and table cards without heavy drop shadows.
2. **Core 2 (Warm Parchment Editorial Ground)**:
   - `#EFE5D8` (Warm oat-parchment section ground): High-contrast editorial relief inspired by roasted paper bags and oat milk crema, creating clear narrative rhythm between hero and menu.
   - `#F8F2EA` (Light paper card surface on parchment): Clean resting surface for craft notes.
3. **Core 3 (Ink Neutrals)**:
   - `#F5ECE2` (Cream primary ink on `#120C09` = **16.61:1**, on `#1E140F` = **15.47:1**).
   - `#C4B2A2` (Warm muted ink on `#120C09` = **9.46:1**, on `#1E140F` = **8.81:1**).
   - `#1E130D` (Deep espresso ink on `#EFE5D8` = **14.62:1**).
   - `#594336` (Warm umber muted ink on `#EFE5D8` = **7.40:1**).
4. **Deliberate Accent (Burnished Crema Caramel)**:
   - `#D9A66C` (Primary CTA fill and active state on dark, `#1A100A` ink = **8.57:1**, accent text on `#120C09` = **8.89:1**).
   - `#7C4A1D` (Roasted caramel accent on `#EFE5D8` parchment = **5.91:1**).
   - Used sparingly at key interaction moments (primary CTA, active drink selector ring, active menu tab, key prices), never plastered over every border or background.
- **Billiard Status Accent (Semantic only)**:
  - Emerald `#5EB585` (paired with text label `Tersedia`) and Amber `#E2A857` (paired with text label `Berjalan`) strictly for live billiard table states.

## Typography
- **Display Serif**: `Cormorant Garamond` (weights 500, 600, 700 + italic 500/600). Chosen for its high-contrast editorial strokes that evoke artisanal roasteries and classic hospitality menus, never monospace or AI-default sans.
- **Body & UI Sans**: `Plus Jakarta Sans` (weights 400, 500, 600, 700). Chosen for crisp legibility in Bahasa Indonesia across mobile and desktop, with `tabular-nums` on all Rupiah prices and table timers.
- **Fluid Scale**: Hero H1 uses `clamp(2.75rem, 5.5vw, 5.25rem)` with tight leading (`1.02`) so it commands desktop screens and reflows cleanly at 375px and 200% zoom.

## Elevation, Glass, Radius & Icon Rules (Purpose-Gate Compliance)
- **Glassmorphism (R-10, dose cap max 2)**: Applied ONLY to the sticky top navigation bar once scrolled (`backdrop-blur-md bg-[#120C09]/82`) and the active toast notification. All cards remain solid matte surfaces.
- **Glow (R-13, dose cap max 1)**: One subtle warm radial vignette (`rgba(217,166,108,0.12)`) directly behind the hero drink studio photograph to separate dark glass edges from `#120C09`. Zero neon glows on buttons, cards, or icons.
- **Shadows (R-12)**: Cards sit flat with crisp `1px` warm hairline borders (`rgba(217,166,108,0.16)`). Elevation shadow used only on the scrolled sticky header and active interactive modal/toast.
- **Border Radius (R-11)**: Varied by component hierarchy: sharp editorial corners (`rounded-sm` / `4px`) for story gallery photographs, structured `rounded-xl` (`12px`) for menu and billiard cards, and `rounded-full` reserved strictly for primary pill CTAs and category filter tabs.
- **Icons (R-04)**: Custom purpose-drawn thin-line SVG craft marks for the 4 parchment pillars (coffee bean, billiard cue/ball, clock-rate meter, offline pulse) instead of decorative sparkles or generic template icons.

## Page Architecture (Content-Driven Composition, R-05 & C-3)
1. **Top Navigation Bar**: Minimalist editorial header with Coffee & Cue brand mark, 4 real in-page section anchors (`#racikan`, `#cerita`, `#menu`, `#biliar`), live POS cart counter button, and primary CTA (`Buka Kasir POS`). Collapses into a labelled mobile menu drawer (`Menu`) with 44px+ tap targets and Escape key support.
2. **Hero Stage (`#racikan`, Dark Roast `#120C09`)**:
   - Oversized low-opacity serif background watermark (`COFFEE & CUE`) inspired by luxury beverage editorial layout.
   - Left column: Strong serif H1 (no pill eyebrow badge above H1), grounded 2-sentence description of Coffee & Cue Makassar, primary CTA (`Pesan di Kasir POS`) and secondary anchor (`Cek Meja Biliar`).
   - Center: High-priority (`fetchpriority="high"`, explicit dimensions) studio-lit drink photograph with smooth `AnimatePresence` crossfade when switching drinks.
   - Right column: Interactive 4-Drink Tasting Switcher (`Velvet Palm Latte`, `Artisan Rosetta`, `Cold Brew Tonic`, `Matcha Oat Cloud`) displaying tasting notes, brew method, Rupiah price, and thumbnail selector buttons.
3. **Tactile Parchment Craft Strip (`#EFE5D8` with sculpted organic top edge)**:
   - 4 grounded operational pillars specific to Coffee & Cue (Sangrai Harian Toraja, Meja Slate 9-Feet, Tarif Lintas Jam Otomatis, Kasir Tetap Jalan Offline).
4. **Editorial Story & Craft Gallery (`#cerita`, Warm Parchment `#EFE5D8`)**:
   - Asymmetric 12-column editorial layout: left 7 columns with Coffee & Cue Makassar narrative + 2-up studio photographs (roasted Toraja beans in burlap sacks + emerald billiard lounge table); right 5 columns with tall espresso extraction pull photograph and a structured roastery tasting note card.
5. **Signature Menu & Patisserie (`#menu`, Dark Roast `#120C09`)**:
   - Category tabs with `layoutId` active pill, live search input, and interactive state controls (including real empty state when no items match, loading transition state, and simulated offline queue preview banner for R-27).
   - Asymmetric hierarchy: 1 full-width featured "Pilihan Barista Hari Ini" spotlight card above a responsive 3-column curated menu grid. Every `+` button adds the real item to the prototype's live K3 POS cart with instant toast feedback and a button to open K3 Kasir.
6. **Billiard Lounge & Live Floor (`#biliar`, Deep Walnut `#18100C`)**:
   - Asymmetric split: left side displays the moody billiard lounge photograph and transparent rate schedule (`Reguler Siang Rp45.000/jam`, `Reguler Malam Rp60.000/jam`, `VIP Rp85.000/jam`); right side renders live table status from `tables` state (showing `Tersedia` / `Berjalan` with text + icon) and direct action to open `K4 Peta Meja`.
7. **Live Prototype Modules Band (For Prospective Evaluators)**:
   - Compact 3-track operational strip linking directly to the working prototype screens (`K3 Kasir Offline`, `A2 Dashboard Pemilik`, `A4 Resep & HPP`) without fabricated statistics or testimonials.
8. **Closing Invitation Banner & 3-Column Content Footer**:
   - Warm espresso banner with ceramic latte photograph and working CTAs (`Mulai Demo Kasir`, `Lihat Contoh Struk QR`), followed by a grounded 3-column footer (Brand & Jam Operasional Makassar, Navigasi Halaman, Layar Prototipe Aktif).

## Photography Direction (Custom Realistic Assets)
All 8 custom photographs live in `public/images/v2/` and are art-directed for seamless tonal integration:
- 4 Hero Drinks: shot against deep `#120C09` dark roasted studio backdrop with warm key light and subtle rim light so drinks sit naturally on the dark stage.
- 3 Editorial Story Frames: warm chiaroscuro cafe lighting (espresso extraction, burlap coffee beans, emerald billiard lounge).
- 1 Patisserie Signature: moody dark walnut tabletop tiramisu photography.

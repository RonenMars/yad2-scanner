# Redesign Prompt — yad2-scanner Dashboard

> **How to use:** Open this file as context in a new Claude Code session and say "Execute the redesign workflow in REDESIGN.md". The Stitch MCP and Impeccable plugin must be active (both are already configured in this environment).

---

## App Context

**yad2-scanner** is a Hebrew RTL read-only rental-listing dashboard for the Israeli Modiin market. The Node.js/Playwright scraper owns all DB writes; this Next.js app only reads.

**Stack:**
- Next.js (App Router, RSC, TypeScript) — read `node_modules/next/dist/docs/` before writing any Next.js code; this version has breaking changes
- Tailwind CSS v4 — zero-config, no `tailwind.config.ts`, custom tokens via `@theme inline {}` in `globals.css`
- TanStack Query v5, React Table v8, React Virtual v3
- Recharts v3 for charts
- Neon Postgres + Drizzle ORM (read-only)
- No external component library (no shadcn, no Radix) — all UI is hand-rolled

**Hard constraints — never violate these:**
- `lang="he" dir="rtl"` stays on the root `<html>` element
- All user-visible strings come from `src/locales/he.ts` — never hardcode Hebrew in TSX
- Do not touch `src/db/` or any data-fetching logic
- Do not install UI libraries; keep components hand-rolled
- Tailwind v4 only — no `tailwind.config.ts`, no `theme.extend`, use `@theme inline {}` for new tokens

---

## Redesign Goal

<!-- FILL THIS IN before executing — describe the visual direction you want.
     Examples:
     - "Modern dark SaaS dashboard, deep navy background, accent color electric blue"
     - "Clean minimal light UI, lots of whitespace, Inter font, muted slate palette"
     - "Warm neutrals, card-heavy layout, real-estate-app feel like Airbnb"
-->

**Target aesthetic:** _[describe the look and feel you want here]_

**Reference Stitch project / URL:** _[paste the Stitch project URL or ID here]_

---

## Execution Workflow

Follow these steps in order. Do not skip ahead.

### Step 1 — Pull design from Stitch

Use the `stitch` MCP to fetch the design from the project URL above.

Extract and document:
- Color palette (background, surface, border, text primary/muted, accent, success, danger)
- Typography (font family, size scale, weights)
- Spacing/radius tokens (border-radius, padding scale, shadow)
- Any component-level patterns (card style, button style, badge style)

### Step 2 — Map tokens into `globals.css`

File: `src/app/globals.css`

Replace or extend the existing `:root` and `@theme inline {}` blocks with the Stitch-derived tokens. Keep `scrollbar-gutter: stable` on `html`. Pattern:

```css
@import "tailwindcss";

:root {
  --background: /* from Stitch */;
  --surface:    /* from Stitch */;
  --border:     /* from Stitch */;
  --foreground: /* from Stitch */;
  --muted:      /* from Stitch */;
  --accent:     /* from Stitch */;
  /* ... */
}

@theme inline {
  --color-background: var(--background);
  --color-surface:    var(--surface);
  --color-border:     var(--border);
  --color-foreground: var(--foreground);
  --color-muted:      var(--muted);
  --color-accent:     var(--accent);
  --font-sans:        var(--font-geist-sans);
  --font-mono:        var(--font-geist-mono);
}
```

### Step 3 — Update the shell and nav

File: `src/app/layout.tsx`

Apply the new background, nav bar style, and typography. Keep `dir="rtl"` and `lang="he"`.

### Step 4 — Update pages

Apply the new token-based Tailwind classes to:
- `src/app/listings/page.tsx` — main table view
- `src/app/dashboard/page.tsx` — KPI cards + trend chart
- `src/app/listings/[id]/page.tsx` — full-page detail

### Step 5 — Update UI components

Touch these files in order, replacing hardcoded `zinc-*` colors with token-based equivalents:

| File | What to update |
|------|---------------|
| `src/components/ui/drawer.tsx` | Overlay bg, panel bg, border |
| `src/components/kpi-card.tsx` | Card bg, border, label/value colors, tone colors |
| `src/components/trend-chart.tsx` | Chart line colors, axis text, tooltip style |
| `src/components/virtual-table.tsx` | Row bg, hover state, header, border |
| `src/components/filter-bar.tsx` | Input/select bg, chip style, button style |
| `src/components/listing-detail.tsx` | Section bg, fact grid, action buttons |
| `src/components/feature-chips.tsx` | ✅/❌ chip colors |

### Step 6 — RTL integrity check

After all changes, verify:
- No `text-left` / `text-right` / `ml-` / `mr-` that should be `text-start` / `text-end` / `ms-` / `me-`
- No flex/grid that assumes LTR visual order for Hebrew content
- Drawer slides in from the correct side

### Step 7 — Impeccable refinement

Run these Impeccable commands in sequence and apply the suggested changes:

1. `/audit` — identify design inconsistencies across components
2. `/polish` — clean up rough visual edges
3. `/critique` — get an overall design review and address findings

### Step 8 — Verify

Start the dev server (`npm run dev`) and visually check:
- `/listings` — table renders correctly, filter bar looks intentional, row hover works
- `/dashboard` — KPI cards and chart use the new palette
- `/listings/[any-id]` — detail drawer and full-page view are consistent
- Resize to mobile — nothing breaks catastrophically
- Toggle OS dark mode if dark mode was part of the design

---

## File Reference

```
src/
├── app/
│   ├── globals.css          ← token entry point
│   ├── layout.tsx           ← shell + nav
│   ├── listings/
│   │   ├── page.tsx         ← main table page
│   │   └── [id]/page.tsx    ← full-page detail
│   └── dashboard/page.tsx   ← dashboard
├── components/
│   ├── ui/drawer.tsx
│   ├── kpi-card.tsx
│   ├── trend-chart.tsx
│   ├── virtual-table.tsx
│   ├── filter-bar.tsx
│   ├── listing-detail.tsx
│   └── feature-chips.tsx
└── locales/he.ts            ← strings — read-only
```

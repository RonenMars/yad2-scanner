# Tailwind Color Reference

All colors used in the project, organized by design category. Custom tokens are defined in `src/app/globals.css` via `@theme inline`.

---

## Design Tokens (Custom)

### Backgrounds

| Class | CSS Variable | Hex | Usage |
|---|---|---|---|
| `bg-background` | `--background` | `#080c14` | Page / root background |
| `bg-surface` | `--surface` | `#0f1623` | Cards, panels |
| `bg-surface-raised` | `--surface-raised` | `#162032` | Elevated cards, hover surfaces |

### Text

| Class | CSS Variable | Hex | Usage |
|---|---|---|---|
| `text-foreground` | `--foreground` | `#e2e8f0` | Primary body text |
| `text-muted` | `--muted` | `#7f92ab` | Secondary / supporting text |
| `text-faint` | `--faint` | `#3d5268` | Placeholder, disabled text |

### Borders

| Class | CSS Variable | Hex | Usage |
|---|---|---|---|
| `border-border` / `divide-border` | `--border` | `#1e2d40` | Default border, dividers |
| `border-border-strong` / `ring-border-strong` | `--border-strong` | `#253550` | Focus rings, emphasized borders |

### Accent (Interactive)

| Class | CSS Variable | Hex | Usage |
|---|---|---|---|
| `bg-accent` / `text-accent` / `border-accent` / `ring-accent` | `--accent` | `#3b82f6` | Primary action color (blue-500) |
| `hover:bg-accent-hover` | `--accent-hover` | `#2563eb` | Accent on hover (blue-600) |
| `text-accent-fg` | `--accent-fg` | `#ffffff` | Text on accent backgrounds |

### Semantic / Status (Design Tokens)

| Class | CSS Variable | Hex | Usage |
|---|---|---|---|
| `text-success` | `--success` | `#22c55e` | Success state, positive values |
| `text-danger` | `--danger` | `#ef4444` | Error state, destructive actions |
| *(unused token)* | `--warning` | `#f59e0b` | Warning state |

---

## Listing Status Colors (Tailwind Palette)

Used in `src/utils/listing-status.ts` to badge listing states. All combos are `bg + text + border`.

| Status | Background | Text | Border |
|---|---|---|---|
| Default / Unknown | `bg-zinc-800` | `text-zinc-300` | `border-zinc-700` |
| Removed / Error | `bg-red-950` | `text-red-400` | `border-red-900` |
| Pending / Warning | `bg-amber-950` | `text-amber-400` | `border-amber-900` |
| Info / Active | `bg-blue-950` | `text-blue-400` | `border-blue-900` |
| Special | `bg-violet-950` | `text-violet-400` | `border-violet-900` |
| Success / Available | `bg-emerald-950` | `text-emerald-400` | `border-emerald-900` |
| Success (alt) | `bg-emerald-800/50` | — | `border-emerald-800` |

---

## One-off / Utility Colors

| Class | Context |
|---|---|
| `bg-black` | Full overlays |
| `bg-black/60` | Skeleton / loading overlay |
| `bg-cyan-300` | Boubik bait logo accent |
| `text-red-500` | Inline error text (one-off) |

---

## Opacity Modifiers in Use

| Modifier | Applied to |
|---|---|
| `/50` | `bg-emerald-950` (status badge variant) |
| `/60` | `bg-black` (overlay), `bg-surface-raised` |
| `/70` | `bg-surface-raised` (drawer backdrop) |
| `/85` | `bg-surface` (glass effect) |
| `/90` | `bg-surface` (glass effect) |

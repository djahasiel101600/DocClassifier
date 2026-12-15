---
kind: frontend_style
name: Tailwind CSS v4 + React SPA Styling System
category: frontend_style
scope:
    - '**'
source_files:
    - src/index.css
    - package.json
    - vite.config.ts
    - src/components/Sidebar.tsx
---

## What system/approach is used

The frontend is a React 19 single-page application built with Vite and styled entirely with **Tailwind CSS v4** (via `@tailwindcss/vite` plugin). There is no separate CSS framework, component library, or design-token file beyond Tailwind's own theme configuration. Icons come from `lucide-react`; animations use `motion` (Framer Motion) for component-level transitions and a small hand-written `@keyframes` block in the global stylesheet.

## Key files and packages

- `src/index.css` — the single global stylesheet. It imports Tailwind via `@import "tailwindcss"`, declares font families through Tailwind's `@theme` block, sets base typography/backgrounds, defines one custom animation (`pool-pulse`) and print styles.
- `package.json` — declares `tailwindcss ^4.3.3`, `@tailwindcss/vite ^4.3.3`, `vite ^8.3.0`, `@vitejs/plugin-react ^6.1.1`, `lucide-react`, `motion`, `react`/`react-dom`.
- `vite.config.ts` — wires `@tailwindcss/vite` into the Vite pipeline alongside `@vitejs/plugin-react`, adds an `@` path alias pointing at the repo root, and copies `src/assets` into `dist/src/assets` so root-relative URLs resolve in production builds.
- `src/components/Sidebar.tsx` — representative of how every view composes layout: inline Tailwind utility classes on JSX elements, `lucide-react` icons, and responsive breakpoints (`lg:`).

## Architecture and conventions

**CSS methodology.** The project uses Tailwind's modern v4 approach:
- Styles are imported once in `src/index.css` with `@import "tailwindcss"` (no `tailwind.config.js`).
- Design tokens live in the `@theme` block as CSS custom properties: `--font-display`, `--font-sans`, `--font-mono`. These map to Google Fonts (`Plus Jakarta Sans`, `Public Sans`, `JetBrains Mono`) and are consumed via `var(--font-*)` in the `@layer base` rules.
- Base layer sets `body` background `#f8fafc` and text color `#0f172a`; headings use the display font.
- Custom utilities are added directly in the same file: `.tabular-nums` and `.pool-pulse` (with a `prefers-reduced-motion` guard).

**Component styling convention.** Every React component under `src/components/*.tsx` is styled by composing Tailwind utility classes directly in `className` attributes rather than importing per-component CSS modules. Examples observed across components include:
- Layout via Flexbox/Grid utilities (`flex`, `grid`, `grid-cols-*`, `gap-*`, `items-start`, `space-y-*`).
- Color palette drawn from Tailwind's slate/orange palettes (`bg-white`, `border-slate-200`, `text-slate-900`, `text-slate-500`, `bg-orange-600`, `hover:bg-orange-700`).
- Typography using Tailwind's type scale (`text-xs`, `text-[11px]`, `text-sm`, `font-medium`, `font-semibold`, `tracking-tight`).
- Responsive behavior via `lg:` breakpoint prefixes (e.g., `hidden lg:block`, `lg:hidden`, `lg:col-span-4`, `lg:col-span-8`).
- Focus states expressed with `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600`.
- Print-only visibility toggled with the `no-print` class and a `@media print` block in `index.css` that hides non-print areas, forces white backgrounds, and applies `break-inside: avoid` to QR label cards.

**Icons and motion.** Icons are imported from `lucide-react` and rendered as `<Icon className="w-4 h-4 ..." />` inside buttons and labels. Component-level motion/animations use the `motion` package; the only global keyframe animation is the green pulse for pool-count changes.

**Build-time asset handling.** `vite.config.ts` registers a custom plugin that copies `src/assets` into `dist/src/assets` after bundling, documented in a comment explaining that root-relative URLs like `/src/assets/images/...` must still resolve in production.

## Conventions and constraints

- All visual styling goes through Tailwind utility classes in JSX `className` strings; there are no additional `.css` files per component.
- Font families are centralized in the `@theme` block of `src/index.css` and referenced via `var(--font-*)` in `@layer base`.
- The color scheme is derived from Tailwind's default palette (slate neutrals, orange accents); custom hex values appear only in the base body background (`#f8fafc`) and the `pool-pulse` animation.
- Responsive layouts consistently use the `lg:` breakpoint prefix rather than smaller breakpoints.
- Print output is handled by a dedicated `@media print` block in `src/index.css` plus the `no-print` / `print-only-area` / `qr-label-card` utility classes.
- Accessibility basics are applied where present: `aria-label` on navigation close button, `aria-hidden="true"` on overlay backdrops, and `focus-visible` ring styles on interactive elements.
- HMR can be disabled locally via `DISABLE_HMR=true` (see `vite.config.ts`), which also disables file watching to reduce CPU usage during agent edits.
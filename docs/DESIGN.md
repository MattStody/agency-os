# Boldly OS design tokens

Source of truth: `app/globals.css` (CSS variables) and `tailwind.config.ts` (theme). Use the Tailwind names;
never hard-code a colour.

## Font
Instrument Sans (400/500/600/700) via `next/font`, exposed as `--font-sans`. `font-serif` and `font-mono`
also resolve to it. IDs and timecodes use `tabular-nums`.

## Colours
| Token | Tailwind | Hex | Use |
|---|---|---|---|
| ink | `text-ink`, `text-foreground` | #1d2125 | primary text |
| ink-2 | `text-ink-2` | #3b4247 | secondary text, outlined tags |
| muted | `text-muted-foreground` | #5f676d | labels, meta, timestamps |
| bg | `bg-background` | #f5f6f7 | app background |
| surface | `bg-surface`, `bg-card` | #ffffff | cards, sidebar, tables |
| surface-2 | `bg-surface-2` | #fafbfb | table header row |
| neutral-chip | `bg-chip` | #eef0f1 | "Soon" chips, avatar fill |
| hover | `bg-hover` | #f2f4f3 | nav and row hover |
| tile | `bg-tile`, `bg-muted` | #f0f2f3 | icon tiles, media placeholders |
| border | `border` (default) | #e3e6e8 | card and table outlines |
| divider | `border-divider` | #eceeef | rows inside cards and tables |
| control-border | `border-control`, `border-input` | #dfe3e5 | secondary buttons, outlined tags, inputs |
| brand | `bg-brand`, `text-brand`, `primary` | #14524a | primary action, links, active nav text |
| brand-hover | `bg-brand-hover` | #0c3a34 | primary hover |
| brand-tint | `bg-brand-tint` | #e4f1ec | status pills |
| brand-tint-nav | `bg-brand-nav`, `bg-accent` | #e8f2ef | active nav item |
| banner | `bg-banner` | #e9f2ef | summary banners |
| success | `bg-success` | #1f8a5b | approved dots |
| warn | `bg-warn-bg`, `text-warn-ink` | #fbeee2 / #8a4a12 | warnings, ageing items |
| danger | `text-danger-ink`, `bg-danger-dot` | #a33a1c / #d9622b | errors, notification dot |
| violet | `bg-violet-bg`, `text-violet-ink` | #efebfa / #5b3fb0 | "Approver" pill |

## Type scale
Page title 34/700, -0.02em · section heading 18/600 · body, nav, table cells 15 (`text-sm`) · card title 17/600 ·
eyebrow/subtitle 14–16 muted · meta, timestamps, table headers 13 (`text-xs`) · sidebar group labels 12/600
uppercase 0.04em · chips 12–13.

## Shape and spacing
Cards, tables, panels `rounded-xl` (12px), 1px border, no shadow · buttons, nav items, inputs `rounded-lg` (8px) ·
pills `rounded-full` · icon tiles 36px, 8px radius, `bg-tile` · icons 1.8px stroke · main padding 40px ·
28px between sections, 12px heading to content · card padding 18–20px.

## Badges
`status` (Active, Primary, Approved) · `pending` (awaiting, published) · `tag` (service tags, outlined neutral) ·
`violet` (Approver, Prospect) · `warn` · `muted`.

## Exception
Meta ad previews (`components/meta-ads/ad-previews.tsx`, `components/approvals/meta-ad-preview.tsx`) keep
Facebook/Instagram's own font and colours so clients see the ad as it will appear.

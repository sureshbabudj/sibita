---
version: alpha
name: Sibita
description: A cool gray shadcn/ui theme with a harbor-blue primary and a pale mist accent.
colors:
  background: "#f7f7f8"
  foreground: "#1a2530"
  card: "#ffffff"
  primary: "#1a6289"
  primary-foreground: "#ffffff"
  secondary: "#ebeef2"
  secondary-foreground: "#1a2530"
  muted: "#ebeef2"
  muted-foreground: "#5a6573"
  accent: "#d9e6ee"
  accent-foreground: "#0f4866"
  destructive: "#b8413c"
  border: "#dbe0e6"
  input: "#dbe0e6"
  ring: "#1d6c96"
  sidebar: "#f1f3f6"
  sidebar-foreground: "#1a2530"
  sidebar-primary: "#1a6289"
  chart-1: "#1d6c96"
  chart-2: "#83c4e7"
  chart-3: "#144a67"
  chart-4: "#2f7a5c"
  chart-5: "#d9a24c"
  dark-background: "#0f1419"
  dark-foreground: "#e5e9ee"
  dark-card: "#161c24"
  dark-primary: "#7ab0d0"
  dark-secondary: "#1e2630"
  dark-muted: "#1e2630"
  dark-muted-foreground: "#8590a0"
  dark-accent: "#1e2630"
  dark-border: "#28313d"
  dark-sidebar: "#0b0f14"
  dark-destructive: "#dc6e69"
typography:
  display:
    fontFamily: Geist
    fontSize: 48px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Geist
    fontSize: 36px
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Geist
    fontSize: 24px
    fontWeight: 600
    lineHeight: 1.25
  body-lg:
    fontFamily: Instrument Serif
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.65
  body-md:
    fontFamily: Instrument Serif
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.65
  body-sm:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  label-md:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.4
  sans-ui:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: JetBrains Mono
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
rounded:
  xs: 4px
  sm: 5px
  md: 6px
  lg: 8px
  xl: 10px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  "2xl": 48px
  section: 64px
  gutter: 32px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.md}"
    padding: 12px
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.secondary-foreground}"
    rounded: "{rounded.md}"
    padding: 12px
  button-outline:
    backgroundColor: transparent
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    padding: 12px
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    padding: 24px
  input:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    padding: 12px
  sidebar:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sidebar-foreground}"
---

# Stillwater

Install tokens with `npx shadcn@latest add @shadcnblocks/theme/stillwater`, then keep this DESIGN.md in the project root (or `.agents/`) so coding agents stay on-brand.

## Overview

Stillwater is a harbor theme: cool gray paper (`#f7f7f8`), ink (`#1a2530`), and a harbor-blue primary (`#1a6289`). Dark mode lifts that blue to `#7ab0d0` on a deep water stage (`#0f1419`).

It is **still, cool, and readable**. It suits long-form tools and products that want blue without glare.

**Geist** leads display and UI. **Instrument Serif** is the reading face. **JetBrains Mono** is for code.

Emotional targets: calm, tidal, clear — never electric cyan, never a green wash.

## Colors

- **Primary (`#1a6289`):** Harbor blue — primary buttons and brand marks. Pair with white text (`#ffffff`). In dark mode the primary is `#7ab0d0` with dark labels (`#0f1419`).
- **Accent (`#d9e6ee`):** Quiet highlight (`#d9e6ee`) with text `#0f4866` for selected chips.
- **Secondary (`#ebeef2`):** Supporting actions and quiet structure. Text `#1a2530`.
- **Foreground (`#1a2530`):** Body text. Do not swap it for a random gray.
- **Background (`#f7f7f8`):** Page stage.
- **Card (`#ffffff`):** Content surfaces.
- **Muted (`#ebeef2`):** Quiet chrome. Muted text is `#5a6573`.
- **Border (`#dbe0e6`):** Structural lines. Prefer these over heavy shadows.
- **Destructive (`#b8413c` / dark `#dc6e69`):** Errors only. Keep them distinct from the brand color when the hues differ.
- **Ring (`#1d6c96`):** Focus ring.

Dark mode stage is `#0f1419`, cards `#161c24`, foreground `#e5e9ee`.

## Typography

**Geist** leads display and UI. **Instrument Serif** is the reading face. **JetBrains Mono** is for code.

- **Display / headlines:** Geist SemiBold, tight tracking.
- **Body / reading:** Instrument Serif Regular at 16–18px, line-height about 1.65.
- **UI chrome / labels:** Geist Medium or Regular. Sentence case.
- **Mono:** JetBrains Mono for code, tokens, and IDs.

Do not replace Instrument Serif in long-form text with the UI sans, and do not set dense tables or nav entirely in the serif.

## Layout

Use the semantic stage, then cards, then one primary action.

- Base spacing is an 8px scale. Section rhythm is about 64px.
- Prefer a readable prose column (~65–75ch) and a wider shell (~1200px) for app chrome.
- One primary action per view.

## Elevation & Depth

Depth is **soft and short**. Let borders and a single filled button carry emphasis.

- Prefer semantic surfaces: background, then card, then the primary action.
- Dark mode elevates with the dark card color, not bright white borders.

## Shapes

Radius is **soft** — base `--radius` is `0.625rem` (10px). Controls stay rounded, not pills.

- Controls: about 8px.
- Cards: about 10px.
- Full pills only for chips and avatars.

## Components

Built for the shadcn/ui token contract. Prefer semantic tokens (`bg-primary`, `text-muted-foreground`) over raw hex in component code.

- **Primary button:** `#1a6289` fill, `#ffffff` label.
- **Secondary button:** `#ebeef2` fill, `#1a2530` label.
- **Cards:** `#ffffff` surface, `#dbe0e6` border, padding about 24px.
- **Inputs:** stage or card fill, border `#dbe0e6`, focus ring `#1d6c96`.
- **Sidebar:** `#f1f3f6` with `#1a2530` labels. Do not paint the whole nav in primary.
- **Charts:** `#1d6c96`, `#83c4e7`, `#144a67`, `#2f7a5c`, `#d9a24c` in that order.

## Do's and Don'ts

**Do**

- Do keep the stage cool gray and spend harbor blue on one primary action.
- Do use the mist accent for quiet highlights.
- Do keep Geist for UI and Instrument Serif for longer reading.
- Do support light and dark with the same water story.
- Do use shadcn semantic tokens instead of one-off hex in components.

**Don't**

- Don't flood backgrounds with harbor blue.
- Don't shift the blue toward neon cyan.
- Don't put dark text on the light-mode primary.
- Don't invent extra brand colors when a token already exists.

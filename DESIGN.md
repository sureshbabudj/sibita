---
name: "Sibita — Signal Desk"
description: "A warm graphite signal desk for triaging inbound waitlists, bugs, and feedback."
colors:
  ink-950: "oklch(0.18 0.008 65)"
  ink-900: "oklch(0.225 0.009 65)"
  ink-850: "oklch(0.255 0.01 65)"
  ink-800: "oklch(0.285 0.011 65)"
  ink-700: "oklch(0.345 0.012 65)"
  ink-600: "oklch(0.42 0.012 65)"
  ink-500: "oklch(0.5 0.011 65)"
  ink-400: "oklch(0.66 0.012 65)"
  ink-300: "oklch(0.71 0.012 65)"
  ink-200: "oklch(0.76 0.011 65)"
  ink-100: "oklch(0.91 0.008 65)"
  ink-50: "oklch(0.965 0.005 65)"
  signal-300: "oklch(0.855 0.156 78)"
  signal-400: "oklch(0.8 0.167 78)"
  signal-500: "oklch(0.735 0.17 75)"
  signal-600: "oklch(0.665 0.16 70)"
  alert-400: "oklch(0.702 0.172 25)"
  alert-500: "oklch(0.637 0.197 26)"
  steady-500: "oklch(0.685 0.169 259)"
typography:
  title:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: "1.4"
    letterSpacing: "-0.025em"
  wordmark:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: "1.25"
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: "1.5556"
    letterSpacing: "0em"
  body:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.4286"
    letterSpacing: "0em"
  control:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: "1.4286"
    letterSpacing: "0em"
  label:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: "1.3333"
    letterSpacing: "0.025em"
  mono:
    fontFamily: "IBM Plex Mono, ui-monospace, SF Mono, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: "1.3333"
    letterSpacing: "0em"
  mono-label:
    fontFamily: "IBM Plex Mono, ui-monospace, SF Mono, monospace"
    fontSize: "0.625rem"
    fontWeight: 600
    lineHeight: "1.5"
    letterSpacing: "0.18em"
rounded:
  xs: "4px"
  control: "6px"
  row: "8px"
  dialog: "12px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.signal-500}"
    textColor: "{colors.ink-950}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.signal-400}"
  button-primary-active:
    backgroundColor: "{colors.signal-600}"
  button-primary-disabled:
    backgroundColor: "{colors.ink-800}"
    textColor: "{colors.ink-400}"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ink-100}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "36px"
  button-outline-hover:
    backgroundColor: "{colors.ink-800}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-200}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "36px"
  button-ghost-hover:
    backgroundColor: "{colors.ink-800}"
    textColor: "{colors.ink-50}"
  button-destructive:
    backgroundColor: "{colors.alert-500}"
    textColor: "{colors.ink-950}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "36px"
  button-destructive-hover:
    backgroundColor: "{colors.alert-400}"
  button-sm:
    padding: "0 12px"
    height: "32px"
  input:
    backgroundColor: "{colors.ink-900}"
    textColor: "{colors.ink-50}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "36px"
  input-search:
    backgroundColor: "{colors.ink-900}"
    textColor: "{colors.ink-50}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 12px 0 32px"
    height: "36px"
    width: "256px"
  textarea:
    backgroundColor: "{colors.ink-900}"
    textColor: "{colors.ink-50}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
  select-trigger:
    backgroundColor: "{colors.ink-900}"
    textColor: "{colors.ink-100}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "36px"
  badge-default:
    backgroundColor: "{colors.ink-700}"
    textColor: "{colors.ink-100}"
    typography: "{typography.label}"
    rounded: "{rounded.xs}"
    padding: "2px 6px"
  badge-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ink-300}"
    typography: "{typography.label}"
    rounded: "{rounded.xs}"
    padding: "2px 6px"
  status-segment:
    backgroundColor: "transparent"
    textColor: "{colors.ink-300}"
    typography: "{typography.label}"
    rounded: "{rounded.xs}"
    padding: "0 12px"
    height: "32px"
  status-segment-active:
    backgroundColor: "{colors.signal-500}"
    textColor: "{colors.ink-950}"
    typography: "{typography.label}"
    rounded: "{rounded.xs}"
    padding: "0 12px"
    height: "32px"
  rail-item:
    backgroundColor: "transparent"
    textColor: "{colors.ink-300}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "8px 10px"
  rail-item-active:
    backgroundColor: "{colors.ink-800}"
    textColor: "{colors.ink-50}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "8px 10px"
  ticket-row:
    backgroundColor: "{colors.ink-900}"
    textColor: "{colors.ink-100}"
    typography: "{typography.body}"
    rounded: "{rounded.row}"
    padding: "12px 16px"
  dialog:
    backgroundColor: "{colors.ink-850}"
    textColor: "{colors.ink-50}"
    rounded: "{rounded.dialog}"
    padding: "24px"
    width: "32rem"
  dialog-title:
    textColor: "{colors.ink-50}"
    typography: "{typography.headline}"
  popover:
    backgroundColor: "{colors.ink-850}"
    textColor: "{colors.ink-100}"
    rounded: "{rounded.row}"
    padding: "16px"
    width: "20rem"
---

# Design System: Sibita — Signal Desk

## Overview

**Creative North Star: "The Warm Graphite Signal Desk"**

Sibita's board is a warm graphite signal desk: a radio operator's instrument surface where waitlist signups, bugs, and feedback arrive as live signals to be scoped, sorted, and cleared. The ground is never pure black — every neutral is cut from a single warm hue-65 ink ramp (`ink-950` at the bottom, `ink-50` at the top) — and one high-visibility amber (`signal-500`) carries the only interactive accent. Priority is read at a glance from three small severity lamps: red (`alert-500`) for high, amber (`signal-400`) for normal, and blue (`steady-500`) for low.

Density and precision set the tone. Archivo, self-hosted as a variable face (100–900), sets every human word, heading, field, and button; self-hosted IBM Plex Mono (400/700) is limited to telemetry — ticket ids, timestamps, counts, secret keys, app-slug badges, and two 10px uppercase micro-labels. Hierarchy is carried by weight and ink tone rather than size: nothing on the board is larger than 1.25rem (20px), the access-gate wordmark. Rows are a single dense vertical stack of 8px-radius ink panels separated by 1px hairline borders and 10px gaps — never a card grid.

Motion is deliberately scarce: one authored pair, both one-shot and both suppressed under `prefers-reduced-motion` — an amber inset sweep across freshly arrived rows (1.6s, applied to rows created within the last 20 seconds) and a single expanding ring on a rail lamp when its open count changes (1.1s). Browser surfaces are themed from the same palette: amber text selection, amber caret, a 2px amber `:focus-visible` outline, and a thin graphite scrollbar. The product has no logo, imagery, or illustration system; the only brand marks are the 20px amber broadcast icon in the header and the matching broadcast favicon.

**Key Characteristics:**
- Warm graphite ink ground (`ink-950`), never pure black; every neutral sits on hue 65.
- One signal-amber accent (`signal-500`); red and blue exist only as severity and danger signals.
- Archivo variable (100–900) for UI and copy, IBM Plex Mono (400/700) for telemetry; type tops out at 1.25rem (20px).
- Single-column stack of dense ticket rows: 8px radius, 1px hairline border, 10px gap.
- Layered-ink depth with 1px hairline borders; shadows appear only on floating overlays.
- Two one-shot authored animations only: fresh-row amber sweep (1.6s) and rail lamp ring pulse (1.1s); both reduced-motion suppressed.
- Themed browser surfaces: amber selection, caret, and focus ring; thin graphite scrollbar.

## Colors

A dark, warm instrument palette: graphite ink built entirely on hue 65, one amber signal, and two small severity hues kept on a short leash.

### Primary
- **Signal Amber** (`signal-500`, `oklch(0.735 0.17 75)`): the single interactive accent. Fills primary buttons (New ticket, Create ticket, Save changes, Unlock board, Save keys), the selected status segment, the text-selection background, and the access-gate key tile. It never fills a panel, header, or row.
- **Beacon Amber** (`signal-400`, `oklch(0.8 0.167 78)`): primary-button hover, lamp-on state for the rail, global focus rings and outline, text caret, broadcast/lock icons, and the 8px "normal" priority lamp.
- **Pale Amber** (`signal-300`, `oklch(0.855 0.156 78)`): text of the active app-scope chip on narrow screens (on a 15% amber tint).
- **Pressed Amber** (`signal-600`, `oklch(0.665 0.16 70)`): primary-button active (pressed) fill.

### Status Signals
- **Alert Red** (`alert-500`, `oklch(0.637 0.197 26)`): high-priority lamp, destructive confirmation button fill (Delete ticket), and error panel border/tint base (30% border, 5% fill).
- **Warning Coral** (`alert-400`, `oklch(0.702 0.172 25)`): destructive-button hover, error text, the row-level Delete action label, and rejected-secret notices.
- **Steady Blue** (`steady-500`, `oklch(0.685 0.169 259)`): low-priority lamp only.

### Neutral
- **Night Graphite** (`ink-950`, `oklch(0.18 0.008 65)`): page ground, top bar base at 85% opacity (with blur), dialog/alert-dialog scrim at 70%, primary and destructive button text, text-selection foreground, and focus-ring offset color.
- **Working Graphite** (`ink-900`, `oklch(0.225 0.009 65)`): fill for ticket rows, inputs, textareas, select triggers, the search field, the segmented-control shell, and app chips; done rows drop to 40% of this fill.
- **Overlay Graphite** (`ink-850`, `oklch(0.255 0.01 65)`): surfaces that float above the desk — dialogs, alert dialogs, popovers, select menus, and toasts; also the rail item hover fill.
- **Raised Graphite** (`ink-800`, `oklch(0.285 0.011 65)`): active rail item, hover fill for outline/ghost buttons and icon buttons, segmented unselected hover, disabled primary fill, and the default ticket-row hairline (70% opacity on done rows).
- **Bound Graphite** (`ink-700`, `oklch(0.345 0.012 65)`): default badge fill, highlighted select item, dialog close hover, overlay borders (dialog, popover), and scrollbar thumb.
- **Hairline Graphite** (`ink-600`, `oklch(0.42 0.012 65)`): 1px borders for inputs, textareas, select triggers, select menus, outline buttons, app chips, and the segmented shell; empty-state search icon; Firefox scrollbar color.
- **Off-Lamp Graphite** (`ink-500`, `oklch(0.5 0.011 65)`): off-state rail lamp and the fallback priority lamp only — a non-text step, never used for copy.
- **Telemetry Ash** (`ink-400`, `oklch(0.66 0.012 65)`): the faintest text step — placeholders, ticket ids, timestamps, counts, emails, rail heading, form hint copy, icons, and disabled primary-button text.
- **Soft Ash** (`ink-300`, `oklch(0.71 0.012 65)`): inactive rail labels, unselected status segments, ticket message excerpts, dialog descriptions, badge-outline text, and field labels.
- **Warm Mist** (`ink-200`, `oklch(0.76 0.011 65)`): ghost-button text, empty-state titles, select item text, and inactive app-chip labels.
- **Bone Ink** (`ink-100`, `oklch(0.91 0.008 65)`): default body text, ticket names, outline-button text, toast copy, and the base text color of the page.
- **Paper White (Warm)** (`ink-50`, `oklch(0.965 0.005 65)`): highest-emphasis text — active rail items, input/textarea/select values, dialog titles, ghost hover text, and app-chip hover text.

### Named Rules
**The One Accent Rule.** Amber is the only accent in the system. Primary buttons, active status segments, selected chips, focus rings, caret, selection, the primary header and lock icons, the access-gate key tile, the broadcast favicon, rail lamps, and the normal-priority lamp all ride the signal ramp; no second brand or decorative hue is introduced. Red and blue exist solely as severity and danger signals.

**The Warm Graphite Rule.** Every neutral sits on the hue-65 ink ramp. There is no pure black and no cool or neutral gray surface: the page ground is `ink-950`, modal scrims tint `ink-950` at 70% rather than black, and text color starts at `ink-400` and goes lighter on working surfaces. `ink-500` is a non-text step reserved for off lamps and the fallback priority dot.

**The Severity-Only Rule.** Red and blue never decorate. Alert red marks high priority, destructive confirmation, and failure; steady blue marks low priority. Neither is used for selection, general emphasis, branding, or hover states outside destructive controls.

## Typography

**Display Font:** Archivo (self-hosted variable, 100–900; fallback `ui-sans-serif, system-ui, sans-serif`)
**Body Font:** Archivo (same family)
**Label/Mono Font:** IBM Plex Mono (self-hosted 400/700; fallback `ui-monospace, "SF Mono", monospace`)

**Character:** A compact grotesque does all the talking while a narrow monospace handles the instrument readouts. Archivo is set tight and modest in size, relying on weight (500/600/700) and ink tone for hierarchy; IBM Plex Mono appears only where the desk is reporting machine data, giving ids, timestamps, and counts an unromantic telemetry cadence.

### Hierarchy
- **Title** (700, 1.25rem / 1.4, -0.025em): the access-gate product name "Sibita"; the largest type in the product.
- **Wordmark** (700, 0.875rem / 1.25, -0.025em): the top-bar "Sibita" brand, stacked over a mono sub-label reading "signal desk" (600, 0.625rem, uppercase, 0.18em, `ink-400`).
- **Headline** (700, 1.125rem / 1.5556): dialog and alert-dialog titles ("New ticket", "Edit ticket #1003", "Delete ticket #1003?"), set in `ink-50`.
- **Body** (400, 0.875rem / 1.4286; ticket message at 1.625 leading): ticket messages (`ink-300`, capped at 48rem), dialog descriptions, input values, and ordinary UI copy. Long-form measure is capped at 48rem (`max-w-3xl`) inside the ticket row.
- **Control** (500, 0.875rem / 1.4286; small buttons and status segments at 0.75rem): button labels, rail items, app chips, and select values. No uppercase transform on buttons.
- **Label** (600, 0.75rem / 1.3333, 0.025em): field labels, badges, and status segment labels.
- **Mono** (400, 0.75rem / 1.3333; timestamps and app badges at 0.6875rem; secret inputs at 0.875rem): zero-padded ticket ids, counts (`open/total`, ticket total), timestamps, app-slug badges, and password-style key fields.
- **Mono Label** (600, 0.625rem / 1.5, 0.18em, uppercase): exactly two labels on the desk — the wordmark sub-label "signal desk" and the rail section heading "APPS", both in `ink-400`.

### Named Rules
**The Two-Voice Rule.** Archivo carries every human sentence, heading, button, field label, and ticket excerpt. IBM Plex Mono carries only machine or measurement data: ids, timestamps, counts, keys, app-slug badges, and the two uppercase micro-labels. Never set prose, ticket messages, or action button labels in mono.

**The Console Scale Rule.** Type stays inside six sizes: 0.625, 0.6875, 0.75, 0.875, 1.125, and 1.25rem (10 / 11 / 12 / 14 / 18 / 20px). The largest text on the desk is the 20px access-gate name; hierarchy comes from weight (500, 600, 700) and ink tone, not from a display headline.

## Layout

The board is a single centered desk, 72rem wide (`max-w-6xl`, 1152px), with 16px side gutters (`px-4`). A sticky 56px top bar (`h-14`, `z-30`) spans the viewport with a 1px `ink-800` bottom border, an `ink-950` fill at 85% opacity, and an 8px backdrop blur; its inner row holds the wordmark, ticket total, refresh button, and access button. Below it, the body row is a flex pair with a 24px gap (`gap-6`) and 24px vertical padding (`py-6`).

From 64rem (1024px, `lg`) upward, a 208px sticky signal rail (`w-52`, offset 80px from the top) sits on the left and the board takes the remaining width. Below 64rem the rail is removed and app scoping moves above the toolbar as a horizontally scrolling strip of 36px-tall app chips (`h-9`, 8px gap) with "All apps" first. The toolbar is a wrapping flex row with 12px gap: a search field that is full width below 40rem (640px) and 256px wide at `sm` and up, the status segmented control, a flexible spacer, and the primary New ticket button.

The ticket list is a single flex column with a 10px gap (`gap-2.5`). Each row is full width with 16px horizontal and 12px vertical padding (`px-4 py-3`); its metadata strip wraps with 12px column and 6px row gaps, the message is capped at 48rem (`max-w-3xl`), and the action line wraps with 8px gaps. On viewports below 40rem, row selects and the Edit/Delete controls grow to 36px height for touch, and the timestamp wraps onto its own line; from 40rem up, row selects are 28px tall (`h-7`). Dialog form grids switch from one column to two at 40rem; alert-dialog footers stack column-reverse below 40rem and right-align in a row at `sm` and up.

The access gate is a standalone centered column capped at 24rem (`max-w-sm`) with 24px page padding. Dialogs are capped at 32rem (`max-w-lg`), the create dialog at 36rem (`max-w-xl`), and the delete confirmation at 28rem (`max-w-md`); the access popover is 320px wide. Spacing follows a 4px base unit with a recurring rhythm of 4, 6, 8, 10, 12, 16, 24, and 40px: tight groups (label to field, metadata chips) sit at 6–12px, major zones at 24px, and empty states breathe with 48px vertical padding (`py-12`, error `py-10`).

### Named Rules
**The Single-Stack Triage Rule.** Tickets are one full-width vertical list spaced 10px apart. There are no multi-column card grids, masonry layouts, or side-by-side ticket tiles; scanning moves down the list, scoping moves through the rail or chip strip.

**The Rail-Reflects-the-Whole-Desk Rule.** Rail lamps and open/total counts are always computed from the unscoped roster, never the filtered list. Scoping by app or status may empty the board, but it must never rewrite the counts or extinguish lamps in the rail.

**The 64rem Rail Rule.** The left signal rail exists only at 64rem (1024px) and wider. Below that, app scope collapses to the horizontal chip strip above the toolbar; no drawer or overlay rail is substituted.

## Elevation & Depth

Depth is a hybrid of tonal ink layering and overlay-only shadows. The desk itself is flat: one surface tone steps behind another (ground `ink-950` → working surface `ink-900` → overlay `ink-850` → raised/active `ink-800`), each new plane marked by a 1px hairline border in `ink-800`, `ink-700`, or `ink-600`. Rows, buttons, inputs, chips, and panels never lift on hover and carry no shadow; hover is a tone change only. Real shadows appear only on surfaces that leave the desk plane: dialogs, alert dialogs, and the access popover use a wide 50% black shadow, select menus use a tighter 40% black shadow, and modal dialogs place an `ink-950` scrim at 70% opacity with a 2px backdrop blur beneath them. Row state is also depth-like: a done ticket recedes to 40% fill and a softer 70%-opacity border instead of changing hue.

### Shadow Vocabulary
- **Overlay Lift** (`box-shadow: 0 25px 50px -12px rgb(0 0 0 / 0.5)`; Tailwind `shadow-2xl shadow-black/50`): dialogs, alert dialogs, and the access popover.
- **Menu Lift** (`box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.4), 0 4px 6px -4px rgb(0 0 0 / 0.4)`; Tailwind `shadow-lg shadow-black/40`): select menu content.

### Named Rules
**The Overlay-Only Shadow Rule.** Shadows mark surfaces detached from the desk plane — dialogs, alert dialogs, popovers, and select menus — and nothing else. Ticket rows, buttons, inputs, chips, and empty-state panels never carry box-shadow; the only non-elevation shadows are the two one-shot signal animations.

**The Layered-Ink Rule.** Depth is built from four ink planes in order: ground `ink-950`, working surface `ink-900`, overlay `ink-850`, raised/active `ink-800`. Do not introduce a new surface tone between them; separate adjacent planes with a 1px hairline border rather than a darker fill or a shadow.

## Shapes

Corners rise in a strict ladder tied to surface size: 4px on badges, status segments, select items, and the dialog close button; 6px on every control (buttons, inputs, textareas, select triggers, search, rail items, app chips, the segmented shell, and icon buttons); 8px on rows, empty/error panels, the popover, and the gate's key tile (`rounded-lg`, 0.5rem); 12px on dialogs and alert dialogs (`rounded-xl`, 0.75rem). The only circles are the 8px signal/priority lamps and the 5px scrollbar thumb. Nothing on the desk uses a rectangular radius above 12px.

Borders are always complete 1px outlines around the full perimeter, colored from the ink ramp or a translucent state tint (signal 60% on the active app chip; alert 30–40% on error and rejected-secret panels). There are no heavier borders, no double rules, and no clipping masks beyond dialog overflow scrolling. Icons are Lucide strokes in one consistent weight: 14px inline beside row actions and the top-bar ticket count, 16px inside buttons, fields, selects, and icon buttons, 20px for the header broadcast icon and gate tile, and 24px in empty states. The favicon is the same broadcast motif in amber on dark ink.

### Named Rules
**The Radius Ladder Rule.** Rectangular radii are drawn from four steps only: 4px badges and segments, 6px controls, 8px rows/panels/popovers, 12px dialogs. If a new surface needs rounding, inherit the step of its size class; only the 8px status lamps are fully round.

**The Hairline Rule.** Every bounded surface declares a single 1px border in `ink-600`, `ink-700`, or `ink-800` (or a translucent signal/alert tint for state), drawn around the full perimeter. Border width never exceeds 1px.

## Components

### Buttons
Compact, quiet rectangles that only light up amber when they are the primary action.
- **Shape:** 6px corners, 1px border only on outline; inline-flex with 8px icon gap; SVG icons fixed 16px and never shrink.
- **Sizes:** default is 36px tall with 16px horizontal padding at 0.875rem/500; small (`sm`) is 32px tall with 12px padding at 0.75rem/500 — used for row Edit/Delete, the access popover's Save keys button, and empty/error actions.
- **Primary:** `signal-500` fill, `ink-950` text, 500 weight. Hover `signal-400`, active `signal-600`; disabled drops to `ink-800` fill with `ink-400` text. Used for New ticket, Create ticket, Save changes, Unlock board, and Save keys.
- **Outline:** transparent fill, 1px `ink-600` border, `ink-100` text; hover `ink-800` fill; disabled at 50% opacity. Used for Cancel, Retry, and Clear filters.
- **Ghost:** transparent fill, `ink-200` text; hover `ink-800` fill with `ink-50` text; disabled at 50% opacity. Row Edit uses the small ghost variant (0.75rem, 6px icon gap). Row Delete uses the same ghost with `alert-400` text and a 10% `alert-500` hover fill.
- **Destructive:** `alert-500` fill, `ink-950` text, 600 weight; hover `alert-400`. Reserved for the confirm action inside the delete alert dialog.
- **Hover / Focus:** color transitions run on Tailwind's default `transition-colors` (150ms, `cubic-bezier(0.4, 0, 0.2, 1)`); keyboard focus draws a 2px `signal-400` ring with a 2px `ink-950` offset (global fallback: 2px `signal-400` outline at 2px offset).

### Inputs / Fields
Instrument-grade fields: recessed one ink step below the row, with amber reserved for focus.
- **Style:** 36px tall, full width, 6px corners, 1px `ink-600` border, `ink-900` fill, 12px horizontal padding, 0.875rem `ink-50` text, and `ink-400` placeholders. Textareas share the border, fill, radius, and focus treatment at a 64px minimum height with 8px/12px padding. Secret and ingest-key inputs switch to IBM Plex Mono.
- **Search:** same field with 32px left padding for a 16px `ink-400` Search icon; full width below 40rem and 256px wide from 40rem up.
- **Focus:** border shifts to `signal-500` with a 2px `signal-500` ring at 30% opacity (`ring-signal-500/30`) and no browser outline. Disabled fields drop to 50% opacity with `cursor: not-allowed`.
- **Selects:** trigger matches the input shell at 36px, `ink-100` text, and a 16px `ink-400` chevron; focus ring matches inputs; open state switches the border to `signal-500`. In ticket rows the trigger is 36px tall below 40rem and 28px tall (`h-7`) at 40rem and up, at 0.75rem text, 152px wide for status and 136px for priority. Menu content sits 4px off the trigger with 6px corners, 1px `ink-600` border, `ink-850` fill, Menu Lift shadow, and a 4px-padded viewport; items have 4px corners, 32px left and 12px right padding with 8px top/bottom padding below 40rem (6px from 40rem up), `ink-200` text, `ink-700` fill + `ink-50` text when highlighted, and `signal-400` text with a 16px check when selected.
- **Labels:** 0.75rem semibold `ink-300` with 0.025em tracking, stacked 6px above the field (`space-y-1.5`); the access gate repeats the same style inline.

### Badges & Chips
Small, squared-off tags that carry identity and scope; amber tint appears only on the selected app chip.
- **Badges:** 4px corners, 6px by 2px padding, 0.75rem/600 text with 0.025em tracking. Default badges fill `ink-700` with `ink-100` text and label ticket kinds (iOS Waitlist, Android Waitlist, Bug, Feedback). Outline badges are transparent with a 1px `ink-600` border and `ink-300` text; in ticket rows the outline badge renders the app slug in IBM Plex Mono at 11px. Badges are non-interactive.
- **App-scope chips (below 64rem):** 36px tall, 6px corners, 1px border, 12px horizontal padding, 0.875rem/500 label with an 8px gap and a mono 0.75rem count in `ink-400`. Selected: 60% amber border, 15% amber fill, `signal-300` text. Unselected: `ink-700` border, `ink-900` fill, `ink-200` text; hover `ink-800` fill with `ink-50` text. `aria-pressed` carries state.
- **Status segmented control:** a 36px shell with 6px corners, 1px `ink-600` border, `ink-900` fill, and 2px padding holds four 32px segments ("All", "New", "In Progress", "Done") with 4px corners, 12px horizontal padding, and 0.75rem/500 labels. Selected segments fill `signal-500` with `ink-950` text; unselected segments read `ink-300` and hover to `ink-800` fill with `ink-100` text. State is exposed with `aria-pressed`.

### Cards / Containers (Ticket Rows & States)
The ticket row is the desk's only repeated container: a flat, full-width instrument strip, never a floating card.
- **Corner Style:** 8px radius (`rounded-lg`, 0.5rem) with a 1px border and no shadow.
- **Background:** `ink-900` fill with a 1px `ink-800` border. Done tickets recede to 40% `ink-900` fill and a 70% `ink-800` border. Fresh tickets (created within the last 20 seconds) play the amber sweep described below without changing fill.
- **Row anatomy:** metadata line (flex wrap, 12px column gap, 6px row gap) holds the zero-padded 4-digit mono id in `ink-400`, the 8px priority lamp, the mono outline app badge, the default kind badge, the contact name (0.875rem/500 `ink-100`, "Anonymous" fallback), and an optional email (0.75rem `ink-400`, truncated). The message sits 6px below at 0.875rem, 1.625 leading, `ink-300`, capped at 48rem. The action line sits 10px below with 8px gaps: status and priority selects, flexible spacer, mono 11px `ink-400` timestamp, small ghost Edit, and small alert-toned ghost Delete.
- **Internal Padding:** 16px horizontal and 12px vertical (`px-4 py-3`), with 10px between rows.
- **State panels:** empty and filter-empty panels share the 8px radius, 1px `ink-800` border, `ink-900` fill, and 48px vertical padding, with a centered 24px icon (`signal-400` broadcast for "All quiet on the desk.", `ink-600` search for no matches), a 0.875rem/500 `ink-200` line, a 0.75rem `ink-400` hint, and an optional outline small action. Error panels use a 30% `alert-500` border, 5% `alert-500` fill, 40px vertical padding, `alert-400` message text, and an outline small Retry. Loading shows five 96px skeleton rows (`rounded-lg`, `ink-800` border, `ink-900` fill) with the 2s `animate-pulse` loop and `aria-busy`.

### Navigation
Two navigation surfaces share one item shape: the sticky top bar and the left app rail.
- **Top bar:** 56px tall, sticky at the top with 85% `ink-950` fill, 8px backdrop blur, and a 1px `ink-800` bottom border. Left: 20px `signal-400` broadcast icon beside the stacked wordmark. Right: 14px `ink-400` activity icon with mono 11px "{n} tickets", a 32px square refresh button (6px corners, `ink-400`, hover `ink-800` fill + `ink-100` text, icon spins while fetching), and a matching 32px square access-settings button.
- **Signal rail (≥64rem):** 208px wide, sticky 80px from the top, with a mono 10px/600 uppercase 0.18em `ink-400` heading "APPS" (8px bottom margin, 10px inset). Items are 6px-corner rows with 10px horizontal and 8px vertical padding, 10px gaps, and 0.875rem text. Active item fills `ink-800` with `ink-50` text; inactive items read `ink-300` and hover to `ink-850` fill with `ink-100` text. Each item holds an 8px lamp, a medium-weight truncated app name, and a mono 0.75rem `ink-400` count in "open/total" form; "All apps" is always first.
- **Access popover:** anchored to the settings button, aligned to the end, offset 8px; 320px wide with 8px corners, 1px `ink-700` border, `ink-850` fill, 16px padding, and the Overlay Lift shadow. It repeats the top-bar lock icon in `signal-400` beside a 0.875rem semibold `ink-100` "Access keys" heading, stacks two labelled mono password inputs at 16px rhythm, and closes with a full-width small primary "Save keys" button.

### Dialogs & Alert Dialogs
Centered overlays that carry the only elevation shadows in the dense board context.
- **Overlay:** fixed scrim in `ink-950` at 70% opacity with a 2px backdrop blur at `z-40`.
- **Surface:** centered at `z-50`, width `calc(100% - 2rem)` capped at 32rem (create dialog 36rem, delete confirmation 28rem), max height `calc(100dvh - 2rem)` with internal scroll, 12px corners (`rounded-xl`), 1px `ink-700` border, `ink-850` fill, 24px padding, Overlay Lift shadow, and `overscroll-contain`.
- **Content:** title at 1.125rem/700 in `ink-50`; description 6px below at 0.875rem `ink-300`; header has 16px bottom margin. A 16px close icon sits 16px from the top-right in an `ink-400` 4px-corner button that hovers to `ink-700` fill with `ink-100` text. Forms stack fields with 16px gaps and switch to a two-column grid at 40rem. Footers right-align buttons with 8px gaps; alert-dialog footers stack column-reverse below 40rem and become a right-aligned row from 40rem up, pairing an outline Cancel with the destructive confirm.
- **Toasts:** sonner, bottom-right, dark theme, 1px `ink-700` border, `ink-850` background, and `ink-100` text for success and error confirmations ("Ticket created.", "Ticket updated.", "Change rejected — reverted.", "Delete failed — ticket restored.").

### Signature Components
- **Priority lamp:** an 8px circle placed beside the ticket id. Fill encodes priority: high `alert-500`, normal `signal-400`, low `steady-500`, fallback `ink-500`. The label is exposed through `title` and `aria-label` ("Priority: High").
- **Fresh-row amber sweep:** any row created within the last 20 seconds receives a one-shot `signal-sweep` animation over 1.6s with `cubic-bezier(0.16, 1, 0.3, 1)` and `forwards` fill. A 100px inset box-shadow washes the row's interior with `signal-500` at 20% (in OKLab) and fades to transparent, leaving the `ink-900` fill unchanged so the amber reads inside the 1px border.
- **Rail lamp ring pulse:** whenever an app's open count changes, its lamp remounts (keyed on the count) and plays one `lamp-pulse`: a ring expanding from 0 to 9px in 1.1s with `cubic-bezier(0.16, 1, 0.3, 1)`, starting at 70% `signal-400` and reaching transparent by 70% of the timeline. Off lamps (count 0) are static `ink-500`. Lamps never breathe or loop.
- **Reduced motion:** under `prefers-reduced-motion: reduce`, every animation and transition is cut to 0.01ms with a single iteration.
- **Access gate:** a centered 24rem column with an amber 40px key tile (8px corners, `ink-950` key icon), 1.25rem/700 "Sibita" title, 0.75rem `ink-400` subtitle, optional `alert-400` rejection notice on a 10% alert tint with a 40% alert border, a mono password field, 0.75rem `ink-400` hint, and a full-width primary "Unlock board" button disabled until text is entered. The `ADMIN_SECRET` entry and its browser `localStorage` persistence (plus the stored `APP_INGEST_KEY` in the access popover) are an existing interim product constraint, not a pattern to extend or decorate.

### Named Rules
**The One-Shot Signal Rule.** Rail lamps and fresh rows animate once per event. Never add looping, breathing, or ambient motion to data rows or lamps; the only looping animations on the desk are the loading skeleton pulse (2s) and the refresh-icon spin while a request is in flight, both state indicators rather than signals.

## Do's and Don'ts

### Do:
- **Do** start every surface from `ink-950` and build depth with the four ink planes `ink-950` → `ink-900` → `ink-850` → `ink-800`, separated by 1px hairline borders (The Layered-Ink Rule).
- **Do** keep signal amber as the only interactive accent and keep red and blue confined to severity, destructive confirmation, and failure signals (The One Accent Rule, The Severity-Only Rule).
- **Do** keep every neutral on the hue-65 ink ramp and keep text at `ink-400` or lighter on `ink-900`/`ink-950` (The Warm Graphite Rule).
- **Do** set human copy, headings, fields, and buttons in Archivo and reserve IBM Plex Mono for ids, timestamps, counts, keys, app-slug badges, and the two uppercase micro-labels (The Two-Voice Rule).
- **Do** keep type inside 10–20px and build hierarchy with 500/600/700 weight and ink tone (The Console Scale Rule).
- **Do** keep ticket rows in one vertical stack spaced 10px apart, each with 8px corners, a 1px `ink-800` border, an `ink-900` fill, and 16px/12px padding (The Single-Stack Triage Rule).
- **Do** compute rail lamps and open/total counts from the unscoped roster so scoping never rewrites the rail (The Rail-Reflects-the-Whole-Desk Rule).
- **Do** use only the two one-shot signal animations: the 1.6s amber sweep on rows created within the last 20 seconds and the 1.1s lamp ring pulse on open-count change, both suppressed under `prefers-reduced-motion` (The One-Shot Signal Rule).
- **Do** keep the corner ladder to 4px badges/segments, 6px controls, 8px rows/panels/popovers, and 12px dialogs (The Radius Ladder Rule).
- **Do** reserve shadows for floating overlays — dialogs, alert dialogs, popovers, and select menus — with the two documented black-alpha values (The Overlay-Only Shadow Rule).
- **Do** keep the interim `ADMIN_SECRET` / `APP_INGEST_KEY` access flow and the access gate working as-is while auth awaits its planned redesign.

### Don't:
- **Don't** introduce a second accent hue or use alert red or steady blue for selection, general emphasis, hover states, or branding (The Severity-Only Rule).
- **Don't** use pure black or cool/neutral gray for any surface fill; scrims tint `ink-950`, never black.
- **Don't** set text in `ink-500`; it is a non-text step for the off lamp and fallback priority dot only.
- **Don't** set prose, ticket messages, or action button labels in IBM Plex Mono, and don't add a type size above 1.25rem (20px) (The Two-Voice Rule, The Console Scale Rule).
- **Don't** turn ticket rows into a multi-column card grid, add shadows or hover lift to rows/buttons/inputs/chips, or invent a fifth surface tone between the four ink planes (The Single-Stack Triage Rule, The Overlay-Only Shadow Rule).
- **Don't** add rectangular radii above 12px or turn controls into pills; full circles belong only to the 8px lamps and the 5px scrollbar thumb (The Radius Ladder Rule).
- **Don't** use border widths above 1px; every bound surface gets a complete 1px outline (The Hairline Rule).
- **Don't** add ambient or looping motion to data rows or lamps; the loading skeleton pulse and refresh-icon spin are state indicators, not signals (The One-Shot Signal Rule).
- **Don't** use amber as a panel, header, or row fill, or take its tint above 15% on chips and 20% in the fresh-row sweep (The One Accent Rule).
- **Don't** fabricate a logo, illustration, or imagery system; none exists yet — the broadcast icon and favicon are the only brand marks.
- **Don't** use backdrop blur as decorative glass; it belongs only to the sticky top bar (8px) and the modal scrim (2px).





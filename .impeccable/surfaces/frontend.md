---
version: 1
slug: "frontend"
primary_target: "frontend"
related_targets: []
---

Scope: frontend admin board (single surface). Visitor mode: Operate.
Audience: portfolio owner triaging intake for their apps; the board is also shown to clients.
Job: scan inbound tickets by app and status, set status/priority, edit, delete, create tickets by hand.
Constraints: keep the ADMIN_SECRET / APP_INGEST_KEY mechanism exactly as-is (interim, owner redesigning auth); tiny embedded bundle served by the Rust binary; fixed API contract (list capped at 500).
Memorable moment: per-app signal lamps in the left rail; new rows enter with an amber signal sweep.
Open decisions: per-client scoping; auth redesign (owner's plan).

## Direction contract

THESIS: Sibita reads as a signal desk — inbound waitlists, bugs, and feedback arrive as a live signal stream the operator scopes and clears, refusing the form-inbox default of the category.

OWN-WORLD: warm graphite ink ground (no pure black), one signal-amber accent, severity lamps (red high / amber normal / blue low) carrying priority; Archivo (variable) for UI, IBM Plex Mono for ids, timestamps, and counts; hairline borders, dense rows, one authored pulse and sweep for motion.

STORY: the operator unlocks the board, reads per-app lamps in the left rail, scopes by app, triages rows with optimistic controls, and never loses a signal — toasts and state colors confirm every action.

FIRST VIEWPORT: top bar with wordmark, live dot, access popover; left signal rail of apps with lamps and open counts; main board: toolbar (status segmented control, search, new ticket, refresh) over dense ticket rows — lamp, mono id, app badge, kind tag, contact, excerpt, time, status/priority selects, edit, delete; a locked gate when no secret is set.

FORM: seed: none (pinned) — pinned by the owner's choice of "Signal Desk": "Mission-control triage board: deep graphite ink, one high-visibility amber accent, severity-coded priorities (red/amber/blue), tabular data typography. Dense, precise, feels like an ops console." Signature interaction: newly arriving rows enter with an amber signal sweep; per-app lamps pulse on change.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

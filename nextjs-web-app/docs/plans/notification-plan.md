# Notification System Plan

## Context

Users need to schedule reminders linked to listing statuses. When a status changes to `"no-answer"` or `"call-again-later"`, the app should propose creating a timed reminder (pre-filled +1 day, editable message with address + link). Users should also be able to manually manage reminders from the listings table via a new column — identical UX to the existing comments column. At the scheduled time, a Python dispatcher script sends the reminder via Telegram + Gmail using the existing `notifier.py`.

---

## Data Model

Add a `notifications` JSONB column to `listing_user_meta` (same pattern as `comments`):

```ts
// TypeScript shape (stored as JSONB array)
interface Notification {
  id: string;        // UUID
  message: string;   // final text to send (link baked in if includeLink was true)
  scheduledAt: string; // ISO timestamp
  sentAt?: string;   // ISO timestamp when dispatched; undefined = pending
}
```

---

## Step-by-step Implementation

### 1. DB schema — `src/db/schema.app.ts`
Add a `notifications` JSONB column with default `'[]'::jsonb`, mirroring the `comments` column. Add a local `NotificationRow` type (same file pattern as `CommentRow`).

### 2. DB migration — `scripts/init-meta.mjs`
Append one idempotent `ALTER TABLE … ADD COLUMN IF NOT EXISTS notifications JSONB NOT NULL DEFAULT '[]'::jsonb` block. No backfill needed (no legacy data).

### 3. Types — `src/lib/types.ts`
- Add exported `Notification` interface (id, message, scheduledAt, sentAt?)
- Add `notifications: Notification[]` to `ListingMeta`

### 4. DB query helpers — `src/db/queries/listing-meta.ts`
Add three helpers mirroring the comment helpers:
- `addListingNotification(listingId, notification)` — reads current array, appends, writes back
- `updateListingNotification(listingId, id, patch)` — reads, maps, writes back
- `removeListingNotification(listingId, id)` — reads, filters, writes back

Also update `toMeta()` (or equivalent) to map the `notifications` column.

### 5. Listings query — `src/db/queries/listings.ts`
Add `hydrateNotifications(m)` → `(m?.notifications as Notification[]) ?? []` and map it in `toListing`, same as `hydrateComments`.

### 6. Server actions — `src/app/actions/listing-meta.ts`
Add three server actions (same auth/revalidate pattern as `addComment`):
- `addNotification(listingId, { message, scheduledAt, includeLink }, listing)` — if `includeLink`, append `\n${listing.listingUrl}` to message before saving; calls `addListingNotification`
- `updateNotification(listingId, id, patch)` — calls `updateListingNotification`
- `removeNotification(listingId, id)` — calls `removeListingNotification`

### 7. Meta-saver hook — `src/components/listings/use-meta-saver.ts`
Expose `addNotification`, `updateNotification`, `removeNotification` that call the server actions and patch the TanStack Query cache (same `patchCache` pattern as `addComment`/`removeComment`).

### 8. `NotificationThread` — `src/components/listings/notification-thread.tsx` (new file)
Mirrors `comment-thread.tsx`. Renders:
- List of all notifications, newest-first
  - Future (pending): normal weight, shows scheduled date + time
  - Past/sent: muted gray, shows "נשלח" + sent date
  - Per-item: edit (inline form toggle) + delete (confirm before action)
- "Add reminder" form at bottom: `<input type="datetime-local">` (pre-fillable via props), message `<textarea>`, "include link" checkbox (default true), Save button
- Edit reuses the same inline form with current values

### 9. `NotificationPopover` — `src/components/listings/notification-popover.tsx` (new file)
Mirrors `meta-popover.tsx` exactly — copy the portal/positioning/mobile-sheet logic, swap `CommentThread` for `NotificationThread`. No generic abstraction needed.

Table cell trigger label:
- No notifications: `"+ הוסף תזכורת"`
- Has pending: `"🔔 {count} תזכורות"` (or just the next upcoming one's date)
- All past: `"🔔 {count} נשלחו"` (muted)

### 10. `ReminderProposalDialog` — `src/components/listings/reminder-proposal-dialog.tsx` (new file)
A full-screen portaled modal (fixed inset-0, z-60) triggered after a status change. Props:
- `listing: Listing`
- `onSubmit(data: { message: string; scheduledAt: string; includeLink: boolean }): void`
- `onSkip(): void`

Pre-fills:
- `scheduledAt`: now + 24 hours, formatted via `toDateTimeLocal`
- `message`: `"להתקשר ל${listing.address}${listing.neighborhood ? ', ' + listing.neighborhood : ''}"` (user-editable)
- `includeLink`: `true`

Two buttons: "צור תזכורת" (submits) and "דלג" (calls `onSkip`).

### 11. `StatusCell` — `src/components/listings/status-cell.tsx`
After `save(...)` on a proposal-triggering status (`"no-answer"` | `"call-again-later"`), set `showProposal = true`. Render `<ReminderProposalDialog>` when true. On submit → call `addNotification` server action → `setShowProposal(false)`. On skip → `setShowProposal(false)`.

Add `REMINDER_PROPOSAL_STATUSES = new Set<ListingStatus>(["no-answer", "call-again-later"])` to `src/lib/listing-status.ts`.

### 12. `virtual-table.tsx` — add notifications column
Add a `notifications` column next to the `comments` column (same responsive breakpoint logic). Cell renders `<NotificationPopover>` with a label showing pending reminder count or next upcoming date. Column width ~110px.

### 13. `listing-meta-editor.tsx` (drawer)
Add a `<NotificationThread>` section below the comments section with the same heading style. When status changes to a proposal-triggering value and user clicks Save, show the `ReminderProposalDialog`.

---

## Python Dispatcher — `remind.py` (new file in `../`)

Location: `C:\Users\PC\Desktop\dev\yad2-scanner\remind.py`

```
Purpose: check listing_user_meta.notifications for due, unsent entries and
dispatch them via notifier.tg_send_message + notifier.gmail_send.
```

Key logic:
1. Load `.env` from same directory (manual key=value parse, no new deps)
2. Connect to Neon via `psycopg2` (already in requirements.txt)
3. Query:
   ```sql
   SELECT lum.listing_id, lum.notifications
   FROM listing_user_meta lum
   WHERE EXISTS (
     SELECT 1 FROM jsonb_array_elements(lum.notifications) n
     WHERE n->>'sentAt' IS NULL
       AND (n->>'scheduledAt')::timestamptz <= now()
   )
   ```
4. For each due notification: call `tg_send_message(message)` + `gmail_send(subject, html)`
5. Set `sentAt = utcnow().isoformat() + "Z"` on the notification object
6. Write updated JSONB array back: `UPDATE listing_user_meta SET notifications = %s::jsonb WHERE listing_id = %s`

Subject line: `"🔔 תזכורת — {listing_id}"`

**Windows Task Scheduler**: New task, trigger = every 5 minutes, action = `python C:\Users\PC\Desktop\dev\yad2-scanner\remind.py`, working dir = `C:\Users\PC\Desktop\dev\yad2-scanner`. No new `.xml` task file required unless the user wants it — manual setup via Task Scheduler GUI is fine.

No new Python dependencies needed (`psycopg2` already in `requirements.txt`).

---

## Files Changed

| File | Action |
|---|---|
| `src/lib/types.ts` | Add `Notification` interface; add `notifications` to `ListingMeta` |
| `src/lib/listing-status.ts` | Add `REMINDER_PROPOSAL_STATUSES` set |
| `src/db/schema.app.ts` | Add `notifications` JSONB column |
| `scripts/init-meta.mjs` | Add `ADD COLUMN IF NOT EXISTS notifications` DDL block |
| `src/db/queries/listing-meta.ts` | Add `hydrateNotifications`, notification CRUD helpers, update `toMeta` |
| `src/db/queries/listings.ts` | Map `notifications` in `toListing` |
| `src/app/actions/listing-meta.ts` | Add `addNotification`, `updateNotification`, `removeNotification` |
| `src/components/listings/use-meta-saver.ts` | Expose notification mutations + cache patch |
| `src/components/listings/notification-thread.tsx` | **New** — thread list + inline edit/delete + add form |
| `src/components/listings/notification-popover.tsx` | **New** — portal popover wrapping NotificationThread |
| `src/components/listings/reminder-proposal-dialog.tsx` | **New** — status-change triggered modal |
| `src/components/listings/status-cell.tsx` | Trigger proposal dialog on relevant status change |
| `src/components/listings/virtual-table.tsx` | Add notifications column |
| `src/components/listing-detail/listing-meta-editor.tsx` | Add NotificationThread section + proposal trigger |
| `../remind.py` | **New** — Python dispatcher |

---

## Verification

1. Run `npm run db:init-meta` — should complete without errors; confirm `notifications` column exists in `listing_user_meta`.
2. Change a listing status to "אין מענה" — proposal dialog should appear, pre-filled with +1d date and address. Click "צור תזכורת" — notification appears in the new table column.
3. Click the notification column cell — popover opens with the reminder; edit it, delete it, add another manually.
4. Manually update a notification's `scheduledAt` in the DB to a past time, then run `python remind.py` — should send Telegram message + email and set `sentAt`.
5. Check the drawer view (click a listing row) — notifications section visible and functional.

---

## Design decision: JSONB array, not a separate table (2026-06-12)

Notifications are stored as a JSONB array on `listing_user_meta` (same pattern as
`comments`) rather than as a normalized `notifications` table. Decided deliberately:

**Why JSONB here:**
- Single-user scale: a handful of reminders across a few hundred listings — the
  dispatcher's `jsonb_array_elements` scan is negligible, and an indexed due-query
  buys nothing yet.
- Fits the app's schema machinery: web-owned schema is managed by idempotent DDL in
  `scripts/init-meta.mjs` (no migration runner); adding a column suits that far
  better than owning a table's lifecycle.
- One hydrated meta row per listing keeps queries, cache patching, and the
  dispatcher simple — no joins, no extra round trips.

**Known limitation (accepted):** both the web app and `remind.py` rewrite the whole
array (read-modify-write). If a reminder is edited in the browser in the same
instant the dispatcher stamps `sentAt` on another reminder of the same listing, one
write can clobber the other. Window is seconds wide every 5 minutes, single user —
theoretical for now.

**Promote to a real `notifications` table when any of these happens:**
- a second user starts writing reminders concurrently;
- dispatch moves off the local Task Scheduler to cloud cron (Vercel) where the
  indexed `WHERE sent_at IS NULL AND scheduled_at <= now()` query matters;
- a cross-listing view is needed ("all upcoming reminders") — that query wants rows.

The migration is cheap whenever it happens (the JSON is already row-shaped).
`comments` stays JSONB regardless — it's pure display data, never queried server-side.

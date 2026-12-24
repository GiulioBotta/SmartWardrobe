# Swipe to choose today's outfit + unslop polish

Approved by Giulio on 2026-12-24. Branch `feat/swipe-unslop`.

## Why
Personal use, on the phone, in the morning: decide what to wear in a few seconds, and have the choice logged.

## Approaches
- Swipe as a mode of `/dashboard/suggest`: rejected, that page is a form for filters and pinned pieces.
- **Separate screen `/dashboard/swipe`** (chosen), opened from "Proponimi un outfit" on Oggi.
- Gesture library: rejected, three directions on one card do not need one. Pointer events.

## Behaviour
- Starts at once with the default occasion (`prefs.default_occasion ?? 'casual'`); the occasion can be changed at the top.
- One card at a time (photos, names, title = `reasoning`, one short reason = first highlight); the next one shows behind.
- Right = worn today, then "today's outfit" with "Ho cambiato idea". Left = skip the combination (never `reject`).
  Down = pick a piece, swap it with the existing `SwapItemDialog`, back to the updated card; nothing is logged.
  Undo = the last discarded card returns. Every gesture has a visible button and an arrow key (undo: Backspace or Ctrl/Cmd+Z).
- The card follows the finger and names the action; a short drag springs back without bounce.
  `touch-action: none` on the card, no pull-to-refresh on this screen, `prefers-reduced-motion` respected.
  Touches starting within 24 px of the left screen edge are ignored (Safari's back gesture).
- Deck: `POST /outfits/suggest-options` gives 3 and stores them as `pending`. Resume today's own unanswered ones
  (`source=on_demand`, `scheduled_for` = today, same occasion, no `worn_at`) before asking for more. Prefetch 3 more when
  one card is left. A combination already seen (set of item ids) is dropped and skipped on the server; one more try, then "finished".
- Undo of a skip is client side: approving later overwrites the skip (`accept` works on a skipped outfit).
- After a swap the reason is hidden: it may name the piece that left.
- Approving skips the cards left over. A failed save says so and keeps the card.
- States: loading, finished, too few pieces, failed request, failed save.
- After approving, "Ho cambiato idea" undoes the wear and brings the card back on top. Oggi's logged box offers it too.

## Contracts
- `DELETE /api/v1/outfits/{outfit_id}/wear` → 200 `OutfitResponse`. Only a wear dated today (user timezone); an older one → 409
  `{"error_code": "WEAR_NOT_TODAY"}`; unknown or someone else's → 404 `{"error_code": "OUTFIT_NOT_FOUND"}`; not worn → 200,
  unchanged (safe to retry). Restores counters, `last_worn_at`, wash tracking and learning, and leaves status `skipped`
  (`pending` for a look the user built and named, which would otherwise be hidden from the lists).
- `lib/quick-log.ts`: `undoWearToday(outfitId: string): Promise<void>`.
- `SwapItemDialog` keeps its props: `{ outfit, item, onClose, onSwapped }`.
- `OccasionChips` keeps its props: `{ selected, onSelect, extraOccasions }`.
- Skipped outfits are hidden from Outfit and Cronologia unless the status filter asks for them. `GET /outfits?status=` already
  takes a comma-separated list, so this is frontend only.

## Unslop (method by Damir Sokolovsky, @heydamir, CC BY 4.0): polish mode
Direction: the wardrobe's morning decision; calm, tactile, direct; the open wardrobe door, laid-out clothes, coffee; the moment is
the clothes' photos; the signature is the card sliding away like a hanger on a rail, on the swipe screen only.
Kept: Caffè e crema palette, Gelasio and Inter, page layout and section order.
- No Sparkles icons; no colours outside the palette tokens (destructive stays for errors).
- `label-caps` becomes sentence case, normal tracking, at least 12 px. No text under 12 px. No italic. Weights 400 to 600.
- No greeting headlines or generic phrases: the title is the date or the page name. No exclamation marks.
- No `transition-all`, no `hover:scale`: named transitions on colour, opacity, transform.
- 4 px spacing grid; touch targets at least 44 px for main actions; nothing off-screen at 375 px.
- Scope: Oggi, Suggerisci, Outfit + Cronologia, Analisi, the shared components they use, and the swipe screen.

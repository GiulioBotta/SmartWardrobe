# Il colore di oggi Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Oggi and the swipe screen show a real outfit made of cutouts on a colour taken from its clothes.

**Architecture:** A cron job on the image worker keeps one transparent cutout per item in a new table, served as one map per user. The frontend derives colour and layout from an outfit with pure functions, and a `--field` CSS variable paints the whole shell. Oggi reads today's open proposals and asks the server for three only when the day has none.

**Tech Stack:** FastAPI, SQLAlchemy, arq, rembg (installed), Next.js 14, Tailwind, React Query, next-intl. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-24-color-of-the-day-design.md`

**Scope:** steps 1-3 of the spec, up to the agreed pause. Armadio, Outfit and the other pages get their own plan afterwards.

## Global Constraints

- New modules, minimal hooks in upstream files. `GARMENT_CUTOUTS_ENABLED` is off by default; off or missing cutout → the photo with rounded corners.
- Original photos are never written.
- Neutral page `#F2F1F0`, ink `#1B1416`, no-colour field `#CFCBC6`. Ink on every field colour ≥ 4.5:1, in both themes.
- Bricolage Grotesque only; CJK falls back to system fonts.
- At most one automatic suggestion request per day; never one because a window regained focus or a page was reopened.
- New texts in 8 languages; touch targets ≥ 44 px; `prefers-reduced-motion` respected.
- Work on `feat/color-of-the-day`. No commit, merge or push without the user's request.
- E2E must answer `suggest-options` itself: every spec lands on Oggi after login.

## Review Focus

- An item whose photo is rotated or re-cut keeps its path → a new cutout, not the old one (Task 1).
- An unreadable photo → skipped without blocking the items behind it (Task 1).
- Outfits with two tops, a dress, accessories, or more pieces than there are places → every piece visible (Task 3).
- Quota used up or no network → Oggi usable, no automatic retry loop (Task 5).
- All proposals discarded, then back to Oggi → no second automatic request (Task 5).

---

### Task 1: Cutouts in the backend

**Files:** Create `app/models/cutout.py`, `app/services/cutout_service.py`, `app/workers/cutouts.py`, `app/api/item_cutouts.py`, `migrations/versions/a4c8e2f6b1d3_add_item_cutouts.py`, `tests/test_item_cutouts.py`. Modify `config.py`, `image_worker.py`, `health.py`, router and model registration, `docker-compose.yml`, `.env.example`, `conftest.py`.

**Produces:**
- `item_cutouts(item_id PK → clothing_items ON DELETE CASCADE, path, source, use_photo bool default false, checked_at)`. `source` = `"{image_path}:{mtime_ns}:{size}"`.
- `GET /item-cutouts` → `{"cutouts": {"<item_id>": {"url": str, "use_photo": bool}}}`, the caller's items only.
- `PATCH /item-cutouts/{item_id}` `{"use_photo": bool}` → 204; 404 for someone else's item or no cutout.
- `/health/features` → `garment_cutouts: bool`.
- `make_cutout(image: Image) -> Image | None`: provider output cropped to alpha > 40, longest side 800; `None` when nothing is left.
- `cut_pending_items_job(ctx, limit=8)`: cron on odd minutes, one image at a time. Candidates: ready, not archived, and no row or `updated_at > checked_at`; same `source` → only `checked_at` moves. File `<user>/<image stem>_cut<8 hex>.webp`, a new name per cut; the previous file is deleted after the commit. Files whose item is gone are removed by the same job.

- [ ] Failing tests: disabled job does nothing; cuts, crops and stores; unchanged file is not cut again after a wear; rewritten file is cut again, keeps `use_photo`, old file gone; unreadable photo does not block others; empty cutout is remembered and not served; list shows only own items; PATCH own / other's / missing; deleted item leaves no file.
- [ ] Run `pytest tests/test_item_cutouts.py`: fails on import.
- [ ] Implement. Run again plus `test_image_worker.py`: pass.

### Task 2: The 83 real cutouts

- [ ] Migrate, set `GARMENT_CUTOUTS_ENABLED=true` in `.env`, recreate backend and image worker, let the job run; check `docker stats` stays within the known range.
- [ ] Contact sheet of all cutouts on a mid-tone; list the bad ones for the user.

### Task 3: Colour, layout and composition

**Files:** Create `lib/outfit-color.ts`, `lib/outfit-layout.ts`, `lib/hooks/use-cutouts.ts`, `components/outfits/outfit-composition.tsx`, `tests/outfit-color.test.ts`, `tests/outfit-composition.test.tsx`.

**Produces:**
- `fieldColor(items): FieldColor` (`{light: string; dark: string}`), `NO_COLOR_FIELD`.
- Colour strength is three fixed levels: strong (red, burgundy, pink, green, olive, yellow, orange, purple, gold), medium (navy, blue, light-blue), quiet (brown, tan, beige, cream). Black, white, gray, silver and unknown names do not count. Ties: outerwear, tops, bottoms, shoes, accessories.
- `layoutOutfit(items): Placed[] | null` (`{item, x, y, w, h, z, tilt}` in % of the stage); `null` → `PieceGrid`.
- `useCutouts(): {urlFor(itemId): string | null; settled: boolean}`.
- `<OutfitComposition items />`.
- `<CutoutToggle itemId />` in the item dialog: "use the whole photo", shown only when the item has a cutout.

- [ ] Failing tests: every vocabulary colour has a field or is neutral; ink contrast ≥ 4.5 in both themes; navy coat + cream + blue jeans → navy's; black jacket + burgundy + khaki → burgundy's; all black → `NO_COLOR_FIELD`; layout keeps every piece for 1-6 pieces, two tops, dress, accessories; too many → `null`; cutout, `use_photo`, missing cutout and failed request each show the right image; alt text present.
- [ ] Implement, tests pass.

### Task 4: Theme and shell

**Files:** Modify `globals.css`, `tailwind.config.js`, `layout.tsx` (both), `header.tsx`, `mobile-nav.tsx`, `sidebar.tsx`, `navigation.ts`, `legacy-routes.ts`, `page-header.tsx`; create `components/profile-menu.tsx`, `lib/hooks/use-field.ts`; delete `app/dashboard/more/page.tsx`. Tests: `wearly-theme`, `wearly-navigation`, `header-logout`, `profile-menu`.

**Produces:** `useField(color: FieldColor | null)`: sets `--field-light`/`--field-dark` and `data-field` on `<html>`, clears them on unmount. `[data-field] .on-field` redefines the tokens to ink on the field. `.font-display` replaces `font-serif`.

- [ ] Failing tests: new palette and contrast; phone bar has three entries; menu holds inbox, analytics, settings, theme, languages, sign out; `/dashboard/more` redirects; field set and cleared.
- [ ] Implement, tests pass.

### Task 5: Oggi

**Files:** Create `lib/week.ts`, `lib/hooks/use-today-proposal.ts`, `components/today/today-stage.tsx`, `components/today/week-strip.tsx`, `tests/today-home.test.tsx`. Modify `app/dashboard/page.tsx`, messages. Replace `today-box.tsx`.

**Produces:**
- `weekOf(outfits, today): {day: string; outfit: Outfit | null}[]`, seven days ending today.
- `useTodayProposal({day, occasion, enabled}): {outfit: Outfit | null; open: Outfit[]; phase: 'loading' | 'ready' | 'answered' | 'tooFew' | 'failed'; message: string | null; retry(): void}`. The POST is a query with `retry: false`, `staleTime: Infinity`, no refetch on focus, reconnect or mount, enabled only when today's `on_demand` list for the occasion is loaded and empty.
- Wearing the proposal skips the other open ones, as the swipe screen does.

- [ ] Failing tests: open proposal → no POST; empty day → one POST, still one after remount and focus; answered day → no POST; 503 → message, retry, picking still works; 400 → invitation to add clothes; already worn → no list request and no POST; wear skips the rest; week strip colours, empty days, opening a day.
- [ ] Implement, tests pass.

### Task 6: Swipe and headlines

**Files:** Modify `swipe-screen.tsx`, `swipe-card.tsx`, `outfit-face.tsx`, `worn-today.tsx`, `deck-message.tsx`, `outfit_language.py`; tests `swipe.test.tsx`, `test_outfit_language.py`.

- [ ] Failing tests: page field follows the top card; the card behind has its own colour; editing shows the grid; headline instruction asks for the two main pieces in at most five words, in every language, English included when `SUGGESTION_COMBOS_ENABLED` is on.
- [ ] Implement, tests pass.

### Task 7: Checks and pause

- [ ] E2E specs answer `suggest-options`; new flow in `today.spec.ts`.
- [ ] Backend suite, vitest, tsc, lint, `i18n:check`, ruff, Playwright.
- [ ] Screenshots at 390×844, 390×664 and desktop, light and dark, with 2 to 6 pieces; fix what looks wrong.
- [ ] `/code-review` on the branch, then stop: the user tries it on the phone.

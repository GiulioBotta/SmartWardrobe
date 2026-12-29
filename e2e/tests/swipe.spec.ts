import { expect, test, type Page, type Route } from '../fixtures';

// The swipe screen on a phone with Safari's bars showing (375x660). Every /outfits call is
// answered here, so nothing is generated, worn or skipped in the dev data.

const EMAIL = process.env.E2E_EMAIL ?? 'giulio@wardrobe.test';
const SHOTS = process.env.E2E_SHOTS;
const PHONE = { width: 375, height: 660 };

test.use({ viewport: PHONE, hasTouch: true });

async function login(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('dev@example.com').fill(EMAIL);
  await page.getByRole('button', { name: /^(accedi|sign in)$/i }).click();
  await page.waitForURL(/\/dashboard/);
}

type Piece = { id: string; type: string; name: string | null; thumbnail_url: string | null };

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const drawnPiece = (n: number): Piece => ({ id: uuid(n), type: 'shirt', name: `E2E capo ${n}`, thumbnail_url: null });

function look(n: number, title: string, pieces: Piece[], extra: Record<string, unknown> = {}) {
  return {
    id: uuid(900 + n),
    occasion: 'casual',
    scheduled_for: new Date().toISOString().slice(0, 10),
    status: 'pending',
    source: 'on_demand',
    name: null,
    reasoning: title,
    highlights: ['Il grigio del maglione riprende le scarpe e lascia al cappotto il ruolo di protagonista'],
    items: pieces.map((piece, position) => ({ subtype: null, primary_color: null, colors: [], layer_type: null, position, ...piece })),
    feedback: null,
    created_at: new Date().toISOString(),
    ...extra,
  };
}
type Look = ReturnType<typeof look>;

/** Answers every /outfits call, keeping what was proposed; returns the writes, in order. */
async function fakeOutfits(page: Page, batches: (Look[] | { status: number; detail: string })[]) {
  const writes: string[] = [];
  let worn: Look | null = null;
  let served = 0;
  const all = () => batches.flatMap((b) => (Array.isArray(b) ? b : []));
  const status = new Map<string, string>();
  const proposed = () =>
    batches
      .slice(0, served)
      .flatMap((b) => (Array.isArray(b) ? b : []))
      .map((o) => ({ ...o, status: status.get(o.id) ?? 'pending' }));
  await page.route(/\/api\/v1\/outfits(\/|\?|$)/, async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1/outfits', '');
    if (request.method() === 'GET' && path === '') {
      const today = new URL(request.url()).searchParams.get('source') ? proposed() : worn ? [worn] : [];
      return route.fulfill({ json: { outfits: today, total: today.length, page: 1, page_size: 100, has_more: false } });
    }
    if (request.method() === 'GET' && path.endsWith('/swap-options')) {
      return route.fulfill({ json: [{ ...all()[0].items[0], ...drawnPiece(77), name: 'E2E ricambio' }] });
    }
    writes.push(`${request.method()} ${path}`);
    if (path === '/suggest-options') {
      const next = served < batches.length ? batches[served++] : [];
      return Array.isArray(next)
        ? route.fulfill({ json: next })
        : route.fulfill({ status: next.status, json: { detail: next.detail } });
    }
    const target = all().find((o) => path.startsWith(`/${o.id}`));
    if (path.endsWith('/feedback') && target) {
      worn = { ...target, feedback: { worn_at: target.scheduled_for, actually_worn: true } as never };
    }
    if (request.method() === 'DELETE') worn = null;
    if (target && (path.endsWith('/skip') || request.method() === 'DELETE')) status.set(target.id, 'skipped');
    if (target && path.endsWith('/accept')) status.set(target.id, 'accepted');
    if (request.method() === 'PATCH' && target) {
      const ids: string[] = request.postDataJSON().items;
      const items = ids.map((id) => target.items.find((i) => i.id === id) ?? { ...target.items[0], ...drawnPiece(77), name: 'E2E ricambio' });
      return route.fulfill({ json: { ...target, items } });
    }
    return route.fulfill({ json: target ?? {} });
  });
  return writes;
}

/** A real touch drag, through the browser's own input pipeline. */
async function swipe(page: Page, dx: number, dy: number, { release = true } = {}) {
  // A card coming back after an undo is still sliding in.
  await page.getByTestId('swipe-card').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = (await page.getByTestId('swipe-card').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 3;
  const client = await page.context().newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 8; step++) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + (dx * step) / 8, y: y + (dy * step) / 8 }],
    });
    await page.waitForTimeout(16);
  }
  const end = () => client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  if (release) await end();
  return end;
}

const card = (page: Page) => page.getByTestId('swipe-card');

test('Oggi leads to the pile: discard, undo, change a piece, wear, change of mind', async ({ page }) => {
  const [a, b, c] = [1, 2, 3].map((n) => look(n, `E2E look ${n}`, [drawnPiece(n * 10), drawnPiece(n * 10 + 1), drawnPiece(n * 10 + 2)]));
  const writes = await fakeOutfits(page, [[a, b, c]]);
  await login(page);
  await expect(page.getByRole('heading', { name: 'E2E look 1' })).toBeVisible();
  // The pieces take the height the page has left, and what to do stays above the bottom bar.
  const pieces = (await page.getByTestId('outfit-composition').boundingBox())!;
  expect(pieces.height).toBeGreaterThan(200);
  const bar = (await page.locator('nav.fixed').boundingBox())!;
  const byHand = (await page.getByRole('button', { name: 'Scelgo io' }).boundingBox())!;
  expect(byHand.y + byHand.height).toBeLessThanOrEqual(bar.y);
  await page.getByRole('link', { name: 'Vedi altri' }).click();
  await expect(card(page).getByText('E2E look 1')).toBeVisible();
  // The pile is the one Oggi asked for: a second request would cost quota.
  expect(writes).toEqual(['POST /suggest-options']);

  // A short drag springs back.
  await swipe(page, 40, 0);
  await page.waitForTimeout(300);
  await expect(card(page).getByText('E2E look 1')).toBeVisible();

  await swipe(page, -160, 0);
  await expect(card(page).getByText('E2E look 2')).toBeVisible();
  await expect.poll(() => writes).toContain(`POST /${a.id}/skip`);
  await page.getByRole('button', { name: 'Annulla' }).click();
  await expect(card(page).getByText('E2E look 1')).toBeVisible();

  await swipe(page, 0, 150);
  await expect(page).toHaveURL(/\/dashboard\/swipe$/);
  await card(page).getByRole('button', { name: 'E2E capo 10' }).click();
  await page.getByTestId('swap-option').click();
  await expect(card(page).getByText('E2E ricambio')).toBeVisible();
  expect(writes.some((w) => /accept|feedback/.test(w))).toBe(false);

  await swipe(page, 160, 0);
  await expect(page.getByRole('heading', { name: 'Oggi indossi' })).toBeVisible();
  const saved = writes.filter((w) => w.includes(a.id)).slice(-2);
  expect(saved).toEqual([`POST /${a.id}/accept`, `POST /${a.id}/feedback`]);
  await expect.poll(() => writes).toContain(`POST /${c.id}/skip`);

  await page.getByRole('button', { name: 'Ho cambiato idea' }).click();
  await expect(card(page).getByText('E2E ricambio')).toBeVisible();
  expect(writes).toContain(`DELETE /${a.id}/wear`);
  expect(writes.some((w) => w.includes('reject'))).toBe(false);
});

test('works from the keyboard and leaves the keys to an open dialog', async ({ page }) => {
  const looks = [1, 2, 3].map((n) => look(n, `E2E look ${n}`, [drawnPiece(n * 10), drawnPiece(n * 10 + 1)]));
  const writes = await fakeOutfits(page, [looks]);
  await login(page);
  await page.goto('/dashboard/swipe');
  await expect(card(page).getByText('E2E look 1')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(card(page).getByText('E2E look 2')).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(card(page).getByText('E2E look 1')).toBeVisible();

  await page.getByRole('button', { name: 'Casual', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes.some((w) => w.includes('accept'))).toBe(false);

  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { name: 'Oggi indossi' })).toBeVisible();
});

test('says why there is nothing to show', async ({ page }) => {
  await login(page);
  await fakeOutfits(page, [
    { status: 503, detail: 'Daily quota used up' },
    { status: 400, detail: 'Not enough items in wardrobe' },
  ]);
  await page.goto('/dashboard/swipe');
  await expect(page.getByTestId('swipe-failed')).toContainText('Daily quota used up');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/failed.png` });
  await page.getByRole('button', { name: 'Riprova' }).click();
  await expect(page.getByTestId('swipe-tooFew')).toContainText('Servono più capi disponibili');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/too-few.png` });
});

test('Oggi takes back an outfit logged today', async ({ page }) => {
  const worn = look(1, 'E2E look 1', [drawnPiece(1), drawnPiece(2)]);
  const writes = await fakeOutfits(page, [[worn, look(2, 'E2E look 2', [drawnPiece(3)])]]);
  await login(page);
  await page.goto('/dashboard/swipe');
  await page.getByRole('button', { name: 'Lo indosso' }).click();
  await expect(page.getByRole('heading', { name: 'Oggi indossi' })).toBeVisible();
  await page.getByRole('link', { name: 'Oggi', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/oggi-logged.png` });
  await page.getByRole('button', { name: 'Ho cambiato idea' }).click();
  await expect(page.getByRole('link', { name: 'Proponimi un outfit' })).toBeVisible();
  expect(writes).toContain(`DELETE /${worn.id}/wear`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/oggi.png` });
});

test('fits a short phone screen without scrolling, with 3 to 6 whole photos', async ({ page }) => {
  await login(page);
  // Real photos make the layout honest; reading the wardrobe changes nothing.
  const reply = await page.waitForResponse((r) => /\/api\/v1\/users\/me$/.test(new URL(r.url()).pathname));
  const token = reply.request().headers()['authorization'];
  const found = await page.request.get('/api/v1/items?page=1&page_size=100', {
    headers: token ? { Authorization: token } : {},
  });
  const items: Piece[] = found.ok() ? (await found.json()).items : [];
  const photos = items.filter((i) => i.thumbnail_url);
  const pieces = (from: number, count: number): Piece[] =>
    Array.from({ length: count }, (_, i) => photos[(from + i * 3) % Math.max(1, photos.length)] ?? drawnPiece(from + i));
  const title = 'Eleganza serale con maglione nero, cappotto e scarpe in pelle';
  const looks = [3, 4, 5, 6].map((count) => look(count, title, pieces(count, count)));
  await fakeOutfits(page, [looks]);

  // Laid out, or in a grid when there is no place for every piece. The ids are the real ones, so
  // the garments are the real cutouts.
  const shown = card(page).locator('[data-testid="outfit-composition"] > div, [data-testid="swipe-piece"]');

  await page.goto('/dashboard/swipe');
  for (const count of [3, 4, 5, 6]) {
    await expect(shown).toHaveCount(count);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(350);
    for (const [name, size] of [['375x660', PHONE], ['1280x800', { width: 1280, height: 800 }]] as const) {
      await page.setViewportSize(size);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/card-${count}-${name}-${colorScheme}.png` });
      }
    }
    await page.setViewportSize(PHONE);
    await page.emulateMedia({ colorScheme: 'light' });

    const report = await page.evaluate(() => {
      const nav = document.querySelector('nav.fixed')!.getBoundingClientRect();
      const wear = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Lo indosso')!.getBoundingClientRect();
      const cardBox = document.querySelector('[data-testid="swipe-card"]')!;
      const frame = cardBox.getBoundingClientRect();
      const outside = [...cardBox.querySelectorAll('img, li, h2, p')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.bottom > frame.bottom + 0.5 || r.right > frame.right + 0.5 || r.top < frame.top || r.width === 0;
      }).length;
      const images = [...cardBox.querySelectorAll('img')].map((img) => {
        const r = img.getBoundingClientRect();
        // object-fit: contain never stretches or crops; without it the box must have the photo's shape.
        const contained = getComputedStyle(img).objectFit === 'contain';
        const skew = contained ? 0 : Math.abs(r.width / r.height - img.naturalWidth / img.naturalHeight);
        return { side: Math.min(r.width, r.height), skew, loaded: img.naturalWidth > 0 };
      });
      return {
        scrolls: document.documentElement.scrollHeight > window.innerHeight,
        buttonsVisible: wear.bottom <= nav.top,
        buttonHeight: wear.height,
        outside,
        images,
      };
    });
    expect(report).toMatchObject({ scrolls: false, buttonsVisible: true, outside: 0 });
    expect(report.buttonHeight).toBeGreaterThanOrEqual(44);
    for (const image of report.images) {
      expect(image.loaded).toBe(true);
      expect(image.skew).toBeLessThan(0.05);
      expect(image.side).toBeGreaterThan(80);
    }
    if (count === 4 && SHOTS) {
      const release = await swipe(page, 130, 10, { release: false });
      await page.screenshot({ path: `${SHOTS}/dragging-right.png` });
      await release();
      await expect(page.getByTestId('swipe-worn')).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/worn.png` });
      await page.getByRole('button', { name: 'Ho cambiato idea' }).click();
      await expect(shown).toHaveCount(4);
      await page.getByRole('button', { name: 'Modifica' }).click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/editing.png` });
      await page.getByRole('button', { name: "Lascia com'è" }).click();
      await page.getByRole('button', { name: 'Casual', exact: true }).click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/occasion.png` });
      await page.keyboard.press('Escape');
    }
    if (count < 6) await page.getByRole('button', { name: 'Scarta' }).click();
  }
});

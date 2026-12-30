import { test, expect } from '@playwright/test';

// The game hands its state to window.claude.hot.snapshot, which lets the tests
// lay out an exact town without any test-only code in the page.
async function open(page, stored) {
  await page.addInitScript((stored) => {
    window.claude = { hot: { snapshot: (fn) => { window.gameState = fn; } } };
    if (stored && !localStorage.getItem('sprawl:help')) {
      localStorage.setItem('sprawl:help', '1');
      localStorage.setItem('sprawl:help:seen', JSON.stringify(stored));
    }
  }, stored);
  await page.goto('/');
}
const play = (page) => page.getByRole('button', { name: "Play today's map" }).click();
const help = (page) => page.getByRole('button', { name: 'Help tips' });
const tip = (page) => page.locator('#tip');
const HOWTOS_SEEN = { select: 1, place: 1, upgrade: 1 };

// A frozen town: one street along row 3, with homes and tiles where the test says.
async function town(page, { homes = [], tiles = [], inv = {}, week = 1 }) {
  await page.evaluate(({ homes, tiles, inv, week }) => {
    const S = window.gameState().S;
    S.grid.fill(0); S.heads.length = S.houses.length = S.services.length = 0;
    S.growT = S.spawnT = S.stockT = 1e9;
    S.unlocked = 4; S.week = week;
    Object.assign(S.inv, { shop: 0, bus: 0, park: 0, school: 0 }, inv);
    for (let x = 0; x < S.cols; x++) S.grid[3 * S.cols + x] = 1;
    for (const [x, y, need] of homes) {
      const i = y * S.cols + x;
      S.grid[i] = 2;
      S.houses.push({ i, needs: [need], by: [-1], lvl: 1, happyT: 0, wait: 20, angry: false });
    }
    for (const [x, y, type] of tiles) {
      const i = y * S.cols + x;
      S.grid[i] = 3;
      S.services.push({ i, type, lvl: 1 });
    }
  }, { homes, tiles, inv, week });
}

async function tapCell(page, x, y, isMobile) {
  const box = await page.locator('#cv').boundingBox();
  const { cols, rows } = await page.evaluate(() => window.gameState().S);
  const cs = Math.floor(Math.min((box.width - 8) / cols, (box.height - 8) / rows));
  const px = box.x + (box.width - cs * cols) / 2 + (x + 0.5) * cs;
  const py = box.y + (box.height - cs * rows) / 2 + (y + 0.5) * cs;
  if (!isMobile) return page.mouse.click(px, py);
  await page.touchscreen.tap(px, py);
  await page.touchscreen.tap(px, py);
}

test('help is off by default and shows nothing', async ({ page }) => {
  await open(page);
  await expect(help(page)).toHaveAttribute('aria-pressed', 'false');
  await play(page);
  await page.waitForTimeout(700);
  await expect(tip(page)).toBeHidden();
});

test('the toggle is remembered and turning it off clears the tip', async ({ page }) => {
  await open(page);
  await help(page).click();
  await page.reload();
  await expect(help(page)).toHaveAttribute('aria-pressed', 'true');
  await play(page);
  await expect(tip(page)).toBeVisible();
  await help(page).click();
  await expect(tip(page)).toBeHidden();
  await expect(page.locator('.tool.nudge')).toHaveCount(0);
});

test('walks through picking and placing a shop', async ({ page, isMobile }) => {
  await open(page);
  await help(page).click();
  await play(page);
  await town(page, { inv: { shop: 2 } });
  await expect(tip(page)).toContainText('Pick a shop');
  await expect(page.locator('#tool-shop')).toHaveClass(/nudge/);
  await page.locator('#tool-shop').click();
  await expect(tip(page)).toContainText('Place it');
  await expect(tip(page)).toContainText(isMobile ? 'tap again' : 'Click');
  await tapCell(page, 5, 4, isMobile);
  await expect(tip(page)).toBeHidden();
});

test('says which tile is needed and where, and rings it on the map', async ({ page }) => {
  await open(page, { select: 1, upgrade: 1 });
  await play(page);
  await town(page, { homes: [[1, 2, 'park'], [2, 2, 'park'], [1, 4, 'park']], inv: { park: 1 } });
  await expect(tip(page)).toContainText('More parks needed');
  await expect(tip(page)).toContainText('3 homes in the top left are waiting');
  await expect(tip(page)).toContainText('Pick Park below');
  await expect(page.locator('#tool-park')).toHaveClass(/nudge/);
  // picking the tile keeps the notice (and its ring) up while you act on it
  await page.locator('#tool-park').click();
  await page.waitForTimeout(500);
  await expect(tip(page)).toContainText('More parks needed');
  await expect(tip(page)).toContainText('Place one by the ring');
  await expect(tip(page)).not.toContainText('Pick Park below');
});

test('says the nearby tile is full when that is why homes wait', async ({ page, isMobile }) => {
  await open(page, HOWTOS_SEEN);
  await play(page);
  const homes = [];
  for (let x = 1; x <= 8; x++) homes.push([x, 2, 'shop']);
  await town(page, { homes, inv: { shop: 1 } });
  // placing through the game makes it work out who is served
  await page.locator('#tool-shop').click();
  await tapCell(page, 4, 4, isMobile);
  await expect(tip(page)).toContainText('More shops needed');
  await expect(tip(page)).toContainText('The shop nearby is full');
  await expect(tip(page)).toContainText('none left');
});

test('a dismissed notice stays away for a while', async ({ page }) => {
  await open(page, HOWTOS_SEEN);
  await play(page);
  await town(page, { homes: [[1, 2, 'park'], [2, 2, 'park']] });
  await expect(tip(page)).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss tip' }).click();
  await expect(tip(page)).toBeHidden();
  await page.waitForTimeout(4000);
  await expect(tip(page)).toBeHidden();
});

test('explains making a tile bigger, only once', async ({ page, isMobile }) => {
  await open(page, { select: 1 });
  await play(page);
  await town(page, { tiles: [[5, 4, 'shop']], inv: { shop: 1 }, week: 2 });
  await expect(tip(page)).toContainText('Make a shop bigger');
  await expect(tip(page)).toContainText('Upgrading to Supermarket lets it serve 10 homes instead of 5');
  await page.locator('#tool-shop').click();
  await page.waitForTimeout(500);
  await expect(tip(page)).toContainText('Make a shop bigger');
  await tapCell(page, 5, 4, isMobile);
  await expect(tip(page)).toBeHidden();
  expect(await page.evaluate(() => window.gameState().S.services[0].lvl)).toBe(2);

  await page.reload();
  await play(page);
  await town(page, { tiles: [[5, 4, 'shop']], inv: { shop: 1 }, week: 2 });
  await page.waitForTimeout(700);
  await expect(tip(page)).toBeHidden();
});

test('tips hide while paused and let taps through to the map', async ({ page }) => {
  await open(page, HOWTOS_SEEN);
  await play(page);
  await town(page, { homes: [[1, 2, 'park'], [2, 2, 'park']] });
  await expect(tip(page)).toBeVisible();
  const box = await tip(page).boundingBox();
  const under = await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, [box.x + 30, box.y + box.height / 2]);
  expect(under).toBe('cv');
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(tip(page)).toBeHidden();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(tip(page)).toBeVisible();
});

test('the header fits narrow phones', async ({ page }) => {
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 740 });
    await open(page);
    await page.evaluate(() => { window.gameState().S.score = 99999; });
    await page.waitForTimeout(100);
    for (const name of ['Help tips', 'Pause']) {
      const box = await page.getByRole('button', { name }).boundingBox();
      expect(box.width, `${name} button at ${width}px`).toBeGreaterThanOrEqual(29);
    }
    const right = await page.locator('#pause').evaluate((b) => b.getBoundingClientRect().right);
    expect(right, `pause button at ${width}px`).toBeLessThanOrEqual(width - 15);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

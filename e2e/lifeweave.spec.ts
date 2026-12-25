import { expect, test, type Page } from "@playwright/test";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const __lifeweave: any;
declare const engine: any;

async function open(page: Page, hash = "") {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/?debug&tier=minimum${hash}`);
  await page.waitForFunction(() => "__lifeweave" in window, null, { timeout: 90_000 });
  return errors;
}
const landed = (page: Page) => page.waitForFunction(() => !__lifeweave.engine.controller.flying && __lifeweave.engine.still > 300, null, { timeout: 90_000 });

for (const [name, query] of [["whole countries", "y=1300&span=2400"], ["single generations", "y=1960&span=160"]]) {
  test(`picking agrees with the pixels: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 900 });
    await page.goto(`/lab.html?webgl&tier=minimum&${query}`);
    await page.waitForFunction(() => document.title.startsWith("ready"), null, { timeout: 90_000 });
    const r = await page.evaluate(async () => {
      const pts = Array.from({ length: 400 }, (_, i) => ({ x: 40 + ((i * 7919) % 620), y: 20 + ((i * 104729) % 860) }));
      const around = Array.from({ length: 25 }, (_, i) => [(i % 5) - 2, Math.floor(i / 5) - 2]);
      const drawn = await engine.drawnAt(pts.flatMap((p) => around.map(([a, b]) => ({ x: p.x + a, y: p.y + b }))));
      let both = 0;
      let same = 0;
      pts.forEach((p, i) => {
        const h = engine.pick(p.x, p.y);
        const near = drawn.slice(i * 25, i * 25 + 25);
        if (!h || !near[12]) return;
        both++;
        const slot = h.window === null ? 0 : ((h.window % 5) + 5) % 5;
        if (near.some((d: number[] | null) => d && d[0] === h.region && d[1] === slot)) same++;
      });
      return { both, same };
    });
    expect(r.both).toBeGreaterThan(50);
    expect(r.same / r.both).toBeGreaterThan(0.97); // within two pixels
  });
}

test("finds a visitor's strand and puts it in the address", async ({ page }) => {
  const errors = await open(page);
  await page.getByLabel("Born in").fill("1999");
  await page.getByRole("combobox", { name: "Country" }).fill("ind");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Find my strand" }).click();
  await expect(page.getByText("577 million")).toBeVisible();
  await landed(page);
  await expect(page).toHaveURL(/#v1-me-2-1999-IND$/);
  const at = await page.evaluate(() => {
    const e = __lifeweave.engine;
    return { ...e.locate(e.table.index("IND"), 79, 1999), focus: e.controller.view.focus };
  });
  expect(at.focus).toBeCloseTo(1999, 3);
  expect(at.z).toBeGreaterThan(0); // turned to face the visitor
  expect(errors).toEqual([]);
});

test("day mode turns the ground pale, redraws strands and is remembered", async ({ page }) => {
  const errors = await open(page, "#v1-at-2-1500-800");
  const sky = async () => {
    const png = (await page.screenshot({ clip: { x: 1180, y: 200, width: 60, height: 60 } })).toString("base64");
    return page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(60, 60).getContext("2d")!;
      c.drawImage(bmp, 0, 0);
      const d = c.getImageData(0, 0, 60, 60).data;
      return { mean: d.reduce((s, v, i) => (i % 4 < 3 ? s + v : s), 0) / (60 * 60 * 3) };
    }, png);
  };
  await landed(page);
  expect((await sky()).mean).toBeLessThan(60);
  const toggle = page.getByRole("button", { name: "Day mode" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.waitForFunction(() => __lifeweave.engine.gpu.window.mode === "day" && __lifeweave.engine.gpu.day.value === 1 && __lifeweave.engine.still > 300, null, { timeout: 60_000 });
  expect((await sky()).mean).toBeGreaterThan(225);
  await page.reload();
  await page.waitForFunction(() => "__lifeweave" in window, null, { timeout: 90_000 });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("the time rail travels by drag, tap and keyboard, without waiting for data", async ({ page }) => {
  const errors = await open(page, "#v1-at-2-1960-160");
  await landed(page);
  const rail = page.getByRole("slider", { name: "Travel through time" });
  const year = async () => Number(await rail.getAttribute("aria-valuenow"));
  const box = (await rail.boundingBox())!;
  await page.evaluate(() => {
    const d = __lifeweave.engine.o.data;
    const window_ = d.window.bind(d);
    (globalThis as any).asked = 0;
    d.window = (...a: any[]) => ((globalThis as any).asked++, window_(...a));
  });

  const thumb = (await rail.locator(".thumb").boundingBox())!;
  const x = thumb.x + 10;
  const y = thumb.y + thumb.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const d of [30, 90, 160, 230]) await page.mouse.move(x, y + d);
  await expect(rail.locator(".bubble strong")).toHaveText(/\d/);
  await expect.poll(year, { timeout: 60_000 }).toBeLessThan(1500);
  expect(await page.evaluate(() => (globalThis as any).asked)).toBeLessThanOrEqual(1);
  await page.mouse.up();
  await landed(page);
  const there = await year();
  expect(there).toBeLessThan(1500);
  await expect(page).toHaveURL(/#v1-at-2-(?!1960)/);

  await page.mouse.click(x, box.y + box.height * 0.9);
  await landed(page);
  expect(await year()).toBeLessThan(-3000);

  await rail.focus();
  await page.keyboard.press("End");
  await landed(page);
  expect(await year()).toBeGreaterThan(1980);
  expect(errors).toEqual([]);
});

test("refuses a year it has no data for, kindly", async ({ page }) => {
  await open(page);
  await page.getByLabel("Born in").fill("1850");
  await page.getByRole("button", { name: "Find my strand" }).click();
  await expect(page.getByRole("alert")).toContainText("1900");
});

test("a shared family link reopens on a phone and makes a card", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  const errors = await open(page, "#v1-me-2-1999-IND-family-6-grandfather-1938-GBR-mother-1968-IND");
  await expect(page.getByText("Born 1938 in the United Kingdom")).toBeVisible();
  await landed(page);
  await page.getByRole("button", { name: "Share your weave" }).click();
  const card = page.locator("img.lw-preview");
  await expect(card).toBeVisible({ timeout: 60_000 });
  expect(await card.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1080, 1350]);
  expect(errors).toEqual([]);
});

test("a journey plays, steps and ends", async ({ page }) => {
  await open(page, "#v1-at-2-1500-800");
  await page.getByRole("navigation").getByText("Journeys").click();
  await page.locator("strong", { hasText: "First farms" }).click();
  await expect(page.getByText("First farms, 1 of 5")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText(/First farms, [23] of 5/)).toBeVisible();
  await page.getByRole("button", { name: "End journey" }).click();
  await expect(page.getByRole("heading", { name: "Journeys" })).toBeVisible();
});

test("the same data is there as a list, by keyboard alone", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { name: "Every strand is a generation of people" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Read the cable as a list" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "The cable as a list" })).toBeVisible();
  const first = page.locator(".lw-table tbody tr").first();
  await expect(first).toContainText("India");
  await expect(first).toContainText("1.44 billion");
});

test("the A3 poster is full size and has no seams between its tiles", async ({ page }) => {
  await open(page, "#v1-me-2-1999-IND");
  await landed(page);
  await page.getByRole("navigation").getByText("Share").click();
  await expect(page.locator("img.lw-preview")).toBeVisible({ timeout: 60_000 });
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByRole("button", { name: "Make the poster" }).click()]);
  const png = await import("node:fs").then(async (fs) => fs.readFileSync(await file.path()).toString("base64"));
  const r = await page.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height).getContext("2d")!;
    c.drawImage(bmp, 0, 0);
    // Average brightness of the empty sky just above and below the first tile edge.
    const row = (y: number) => c.getImageData(0, y, 500, 6).data.reduce((s, v, i) => (i % 4 < 3 ? s + v : s), 0) / (500 * 6 * 3);
    return { size: [bmp.width, bmp.height], step: Math.abs(row(1528) - row(1537)) };
  }, png);
  expect(r.size).toEqual([3508, 4961]);
  expect(r.step).toBeLessThan(1.5);
});

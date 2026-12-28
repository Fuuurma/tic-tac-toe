import { expect, test } from "./fixtures";

/**
 * The PWA promise: after one online visit the app shell is precached, so a
 * local game keeps working with the network gone. This spec goes dark after
 * the service worker takes control and proves the lobby and a vs-Computer
 * move still run — the two surfaces the offline cache exists for.
 */
test("app shell and a local game work offline", async ({ page, context }) => {
  await page.goto("/");

  // Wait until the worker is active and controlling, so the precache is
  // complete before the network disappears.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  await context.setOffline(true);
  await page.reload();

  // The lobby renders from the precached shell.
  const start = page.getByRole("button", { name: "Start Game" });
  await expect(start).toBeVisible();

  // vs Computer is the default mode and needs no network at all.
  await start.click();

  const firstCell = page.getByRole("button", { name: /Row 1 column 1/ });
  await expect(firstCell).toBeVisible();
  await firstCell.click();

  // The move landed: the cell now reports an occupant instead of "empty".
  await expect(
    page.getByRole("button", { name: /Row 1 column 1, occupied/ }),
  ).toBeVisible();
});

test("Settings opens the privacy page online and offline", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Data and privacy" }).click();
  const opened = context.waitForEvent("page");
  await page.getByRole("link", { name: "Privacy" }).click();
  const policy = await opened;
  const title = policy.getByRole("heading", { name: "Privacy Policy", exact: true });
  await expect(title).toBeVisible();
  const cachedPages = await policy.evaluate(async () => {
    return Promise.all(["/", "/privacy/"].map(async path => {
      const response = await caches.match(path);
      return response?.ok && !response.redirected;
    }));
  });
  expect(cachedPages).toEqual([true, true]);
  await context.setOffline(true);
  await policy.reload();
  await expect(title).toBeVisible();
});

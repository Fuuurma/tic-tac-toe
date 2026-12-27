import { expect, test } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 } });

test("phone lobby fits one screen: daily puzzle, More modes and Start are all in the viewport", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("radio", { name: "vs Computer", exact: true })).toBeVisible();

  const viewportHeight = 844;
  const pinned = [
    ["daily puzzle", page.getByRole("button", { name: "Daily puzzle" })],
    ["more modes", page.getByRole("button", { name: "More modes" })],
    ["start", page.getByRole("button", { name: "Start Game" })],
  ] as const;
  for (const [name, locator] of pinned) {
    await expect(locator).toBeVisible();
    const box = await locator.boundingBox();
    expect(box, `${name} has a layout box`).not.toBeNull();
    expect(box!.height, `${name} keeps a 44px touch target`).toBeGreaterThanOrEqual(44);
    expect(box!.y, `${name} top edge is inside the viewport`).toBeGreaterThanOrEqual(0);
    expect(
      box!.y + box!.height,
      `${name} bottom edge is inside the viewport without scrolling`,
    ).toBeLessThanOrEqual(viewportHeight);
  }

  await page.getByRole("button", { name: "More modes" }).click();
  await expect(page.getByRole("button", { name: /gauntlet/i })).toBeVisible();
  await expect(page.getByRole("button", { name: "Opening Compass" })).toBeVisible();
  const challenge = page.getByRole("button", { name: /Master Challenge/ });
  await expect(challenge).toBeVisible();
  const challengeBox = await challenge.boundingBox();
  expect(challengeBox, "Master Challenge has a layout box").not.toBeNull();
  expect(
    challengeBox!.height,
    "Master Challenge keeps a 44px touch target",
  ).toBeGreaterThanOrEqual(44);
});

test("phone lobby fits one screen for vs Friend too", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "vs Friend", exact: true }).click();
  const start = page.getByRole("button", { name: "Start Game" });
  await expect(start).toBeVisible();
  const box = await start.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
});

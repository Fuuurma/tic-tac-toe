import { expect, test } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 } });

test("phone lobby fits one screen: Master Challenge row and Start are both in the viewport", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("radio", { name: "vs Computer", exact: true })).toBeVisible();

  const challenge = page.getByRole("button", { name: /Master Challenge/ });
  const start = page.getByRole("button", { name: "Start Game" });
  await expect(challenge).toBeVisible();
  await expect(start).toBeVisible();

  const viewportHeight = 844;
  for (const [name, locator] of [["challenge", challenge], ["start", start]] as const) {
    const box = await locator.boundingBox();
    expect(box, `${name} has a layout box`).not.toBeNull();
    expect(box!.height, `${name} keeps a 44px touch target`).toBeGreaterThanOrEqual(44);
    expect(box!.y, `${name} top edge is inside the viewport`).toBeGreaterThanOrEqual(0);
    expect(
      box!.y + box!.height,
      `${name} bottom edge is inside the viewport without scrolling`,
    ).toBeLessThanOrEqual(viewportHeight);
  }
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

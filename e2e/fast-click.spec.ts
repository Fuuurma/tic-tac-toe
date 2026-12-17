import { expect, test } from "./fixtures";

test("a fast click on a freshly hovered cell places the mark in one click", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Game options" }).click();
  await page.getByRole("radio", { name: "No clock", exact: true }).click();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Start Game" }).click();
  await expect(page.getByRole("group", { name: "Tic Tac Toe game board" })).toBeVisible();

  const unlockedEmpties = () =>
    page.locator('button[aria-label*="Row"][aria-label*="empty"]:not([aria-label*="waiting"])');
  const waitForUnlockedEmpty = async () => {
    await expect(async () => {
      expect(await unlockedEmpties().count()).toBeGreaterThan(0);
    }).toPass({ timeout: 6_000 });
  };

  await waitForUnlockedEmpty();
  for (let attempt = 0; attempt < 3; attempt++) {
    const seed = unlockedEmpties().first();
    const seedKey = ((await seed.getAttribute("aria-label")) ?? "").split(",")[0];
    await seed.click({ force: true });
    const label = await page.locator(`button[aria-label^="${seedKey}"]`).first().getAttribute("aria-label");
    if (!label?.includes("empty")) break;
    await waitForUnlockedEmpty();
  }

  await waitForUnlockedEmpty();
  const target = unlockedEmpties().first();
  const targetKey = ((await target.getAttribute("aria-label")) ?? "").split(",")[0];
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  await page.mouse.move(cx - 180, cy - 140, { steps: 3 });
  await page.mouse.move(cx, cy, { steps: 6 });
  await page.waitForTimeout(250);
  await page.mouse.down();
  await page.waitForTimeout(70);
  await page.mouse.up();

  await expect
    .poll(async () => (await page.locator(`button[aria-label^="${targetKey}"]`).first().getAttribute("aria-label")) ?? "")
    .not.toContain("empty");
});

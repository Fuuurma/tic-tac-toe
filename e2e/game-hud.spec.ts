import { expect, test } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("phone game actions keep visible labels during play", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start Game" }).click();

  await expect(page.getByRole("button", { name: "Settings", exact: true })).toContainText("Settings");
  await expect(page.getByRole("button", { name: "Edit player settings" })).toContainText("Edit");
  await expect(page.getByRole("button", { name: "Start a new game" })).toContainText("Restart");
  await expect(page.getByRole("button", { name: "Exit game" })).toContainText("Exit");
  await expect(page.getByRole("button", { name: "Start a new game" })).not.toContainText("Play again");

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const close = page.getByRole("button", { name: "Close" });
  await expect(close).toBeVisible();
  const closeBox = await close.boundingBox();
  const sheetBox = await page.getByRole("dialog").boundingBox();
  expect(closeBox).not.toBeNull();
  expect(sheetBox).not.toBeNull();
  expect(closeBox!.width).toBeGreaterThanOrEqual(44);
  expect(closeBox!.height).toBeGreaterThanOrEqual(44);
  expect(closeBox!.x + closeBox!.width / 2).toBeGreaterThan(sheetBox!.x + sheetBox!.width / 2);
});

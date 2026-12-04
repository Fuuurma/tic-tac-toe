import { expect, test } from "./fixtures";

test("local vs Friend with the timer Off shows no countdown", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "vs Friend", exact: true }).click();
  await page.getByRole("button", { name: "Game options" }).click();
  await page.getByRole("radio", { name: "No clock", exact: true }).click();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Start Game" }).click();
  await expect(
    page.getByRole("group", { name: "Tic Tac Toe game board" }),
  ).toBeVisible();

  await expect(page.getByRole("timer")).toHaveCount(0);

  await page.getByRole("button", { name: /Row 1 column 1/ }).first().click();
  await page.getByRole("button", { name: /Row 2 column 1/ }).first().click();
  await expect(page.getByRole("timer")).toHaveCount(0);
  await page.waitForTimeout(2_500);
  await expect(page.getByRole("timer")).toHaveCount(0);
});

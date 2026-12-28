import { expect, test } from "./fixtures";

test("master challenge: plays on the normal board without suggestions", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "vs Computer", exact: true }).click();
  await page.getByRole("button", { name: "More modes" }).click();
  await page.getByRole("button", { name: /Master Challenge/ }).click();
  await expect(
    page.getByRole("group", { name: "Tic Tac Toe game board" }),
  ).toBeVisible();

  await expect(page.getByRole("button", { name: "Hint" })).toHaveCount(0);
  await page.getByRole("button", { name: /Row 1 column 1, empty/ }).click();
  await expect(page.getByRole("button", { name: /suggested move/ })).toHaveCount(0);
});

import { expect, test } from "./fixtures";

test("master challenge: following the hint each turn solves the puzzle assisted", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "vs Computer", exact: true }).click();
  await page.getByRole("button", { name: "More modes" }).click();
  await page.getByRole("button", { name: /Master Challenge/ }).click();
  await expect(
    page.getByRole("group", { name: "Tic Tac Toe game board" }),
  ).toBeVisible();

  const hint = page.getByRole("button", { name: "Hint" });
  const solved = page.getByText("Solved with hints");
  for (let turn = 0; turn < 20; turn += 1) {
    if (await solved.isVisible()) break;
    await hint.click();
    const suggested = page.getByRole("button", { name: /suggested move/ });
    await expect(suggested).toHaveCount(1);
    await suggested.click();
    await page.waitForTimeout(200);
  }

  await expect(solved).toBeVisible({ timeout: 10_000 });
});

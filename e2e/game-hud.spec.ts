import { expect, test } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("phone game actions keep visible labels during play", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Play now" }).click();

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

test.describe("finished game on a short phone", () => {
  test.use({
    viewport: { width: 375, height: 667 },
    hasTouch: true,
    reducedMotion: "reduce",
  });

  test("keeps Play again in view without analysis", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Play a friend" }).click();
    await page.getByRole("button", { name: "Same device" }).click();

    const cell = (row: number, col: number) =>
      page.getByRole("button", { name: new RegExp(`Row ${row} column ${col}`) });
    for (const [row, col] of [
      [1, 1],
      [2, 1],
      [1, 2],
      [2, 2],
      [1, 3],
    ] as const) {
      await cell(row, col).click();
    }

    const board = page.getByRole("group", { name: "Tic Tac Toe game board" });
    await expect(
      board.getByRole("button", { name: /Row \d column \d/ }),
    ).toHaveCount(9);
    await expect(
      board.getByRole("button", { name: /occupied by/ }),
    ).toHaveCount(5);
    await expect(
      page.getByRole("status").filter({ hasText: /wins!/ }),
    ).toHaveCount(1);

    const review = page.getByRole("region", { name: "Solver review" });
    await expect(review).toHaveCount(0);

    const again = page.getByRole("button", { name: "Play again", exact: true });
    await expect(again).toBeVisible();
    const againBox = await again.boundingBox();
    expect(againBox, "Play again has a layout box").not.toBeNull();
    expect(againBox!.y, "Play again top edge is inside the viewport").toBeGreaterThanOrEqual(0);
    expect(
      againBox!.y + againBox!.height,
      "Play again bottom edge is inside the viewport without scrolling",
    ).toBeLessThanOrEqual(667);

    await again.click();
    await expect(review).toHaveCount(0);
    await expect(cell(1, 1)).toHaveAccessibleName(/empty/);
  });
});

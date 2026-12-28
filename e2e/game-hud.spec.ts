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

  test("keeps Play again in view with the solver review collapsed", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Play a friend" }).click();
    const stripChunk = page.waitForResponse(
      (response) => response.url().includes("solverReview") && response.ok(),
    );
    await page.getByRole("button", { name: "Same device" }).click();
    await stripChunk;
    await page.waitForFunction(() => {
      try {
        const raw = window.sessionStorage.getItem(
          "tic-tac-toe:solver-review-log",
        );
        if (!raw) return false;
        const saved = JSON.parse(raw) as { x?: unknown[]; o?: unknown[] };
        return saved.x?.length === 0 && saved.o?.length === 0;
      } catch {
        return false;
      }
    });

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
    await expect(review).toBeVisible();
    const toggle = review.getByRole("button", {
      name: "Solver review",
      exact: true,
    });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(
      review.getByRole("button", { name: /Try that move again/ }),
    ).toHaveCount(0);

    const again = page.getByRole("button", { name: "Play again", exact: true });
    await expect(again).toBeVisible();
    const againBox = await again.boundingBox();
    expect(againBox, "Play again has a layout box").not.toBeNull();
    expect(againBox!.y, "Play again top edge is inside the viewport").toBeGreaterThanOrEqual(0);
    expect(
      againBox!.y + againBox!.height,
      "Play again bottom edge is inside the viewport without scrolling",
    ).toBeLessThanOrEqual(667);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const panel = page.locator(
      `[id="${await toggle.getAttribute("aria-controls")}"]`,
    );
    const retry = panel.getByRole("button", { name: /Try that move again/ });
    const challengeShare = panel.getByRole("button", {
      name: "Share this puzzle",
      exact: true,
    });
    const boardShare = panel.getByRole("button", {
      name: /Share board|Download board/,
    });
    await retry.scrollIntoViewIfNeeded();
    await expect(retry).toBeVisible();
    await expect(challengeShare).toBeVisible();
    await expect(boardShare).toBeVisible();

    await again.click();
    await expect(review).toHaveCount(0);
    await expect(cell(1, 1)).toHaveAccessibleName(/empty/);
  });
});

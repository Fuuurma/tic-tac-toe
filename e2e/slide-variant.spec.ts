import { expect, test } from "./fixtures";

const cellRe = (row: number, col: number) =>
  new RegExp(`Row ${row} column ${col}`);

const occupiedCount = (page: import("@playwright/test").Page) =>
  page.locator('button[aria-label*="occupied by"]').count();

const place = async (
  page: import("@playwright/test").Page,
  row: number,
  col: number,
) => {
  const before = await occupiedCount(page);
  await page.getByRole("button", { name: cellRe(row, col) }).first().click();
  await expect
    .poll(() => occupiedCount(page), { timeout: 2_000 })
    .toBe(before + 1);
};

test("local vs Friend Slide game: both place three, a diagonal slide completes the line", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "vs Friend", exact: true }).click();
  await page.getByRole("button", { name: "Game options" }).click();
  await page.getByRole("radio", { name: "Slide", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Slide" })).toContainText("After 3 marks");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: "Game options" })).toContainText("Slide");
  await page.getByRole("button", { name: "Start Game" }).click();
  await expect(
    page.getByRole("group", { name: "Tic Tac Toe game board" }),
  ).toBeVisible();

  await place(page, 1, 1);
  await place(page, 2, 1);
  await place(page, 1, 2);
  await place(page, 3, 1);
  await place(page, 2, 2);
  await place(page, 3, 3);

  await page
    .getByRole("button", { name: /Row 2 column 2, occupied by [XO], pick up/ })
    .click();
  await expect(
    page.getByRole("button", {
      name: /Row 2 column 2, occupied by [XO], picked up/,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Row 1 column 3, empty, slide here/ }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: /Row 1 column 3, empty, slide here/ })
    .click();
  await expect(page.getByText(/wins!/)).toBeVisible({ timeout: 5_000 });
});

test("a non-adjacent empty cell never places while a mark is picked up", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "vs Friend", exact: true }).click();
  await page.getByRole("button", { name: "Game options" }).click();
  await page.getByRole("radio", { name: "Slide", exact: true }).click();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Start Game" }).click();
  await expect(
    page.getByRole("group", { name: "Tic Tac Toe game board" }),
  ).toBeVisible();

  await place(page, 1, 1);
  await place(page, 2, 1);
  await place(page, 1, 2);
  await place(page, 3, 1);
  await place(page, 2, 3);
  await place(page, 3, 3);

  const before = await occupiedCount(page);
  await page
    .getByRole("button", { name: /Row 1 column 2, occupied by [XO], pick up/ })
    .click();
  await expect(
    page.getByRole("button", {
      name: /Row 1 column 2, occupied by [XO], picked up/,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Row 3 column 2, empty/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: /Row 3 column 2, empty/ }).first().click();
  expect(await occupiedCount(page)).toBe(before);
  await expect(
    page.getByRole("button", { name: /Row 3 column 2, empty/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Row 1 column 2, occupied by [XO], pick up/ }),
  ).toBeVisible();
});

import { expect, test } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 } });

test("phone lobby is a three-journey screen: Play now, Play a friend, Daily puzzle", async ({
  page,
}) => {
  await page.goto("/");

  const journeys = [
    ["play now", page.getByRole("button", { name: "Play now" })],
    ["play a friend", page.getByRole("button", { name: "Play a friend" })],
    ["daily puzzle", page.getByRole("button", { name: "Daily puzzle" })],
  ] as const;

  let previousBottom = 0;
  for (const [name, locator] of journeys) {
    await expect(locator).toBeVisible();
    const box = await locator.boundingBox();
    expect(box, `${name} has a layout box`).not.toBeNull();
    expect(box!.height, `${name} keeps a 44px touch target`).toBeGreaterThanOrEqual(44);
    expect(box!.y, `${name} top edge is inside the viewport`).toBeGreaterThanOrEqual(0);
    expect(
      box!.y + box!.height,
      `${name} bottom edge is inside the viewport without scrolling`,
    ).toBeLessThanOrEqual(844);
    expect(box!.y, `${name} follows the previous journey`).toBeGreaterThanOrEqual(
      previousBottom,
    );
    previousBottom = box!.y + box!.height;
  }

  await expect(page.getByRole("button", { name: "Share today's puzzle" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Custom setup" })).toBeVisible();

  await expect(
    page.getByRole("radio", { name: "vs Computer", exact: true }),
  ).toBeHidden();
  await expect(page.getByRole("button", { name: "Game options" })).toBeHidden();
  await expect(page.getByRole("button", { name: "More modes" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Start Game" })).toBeHidden();

  await page.getByRole("button", { name: "Play a friend" }).click();
  await expect(page.getByRole("button", { name: "Same device" })).toBeVisible();
  await expect(
    page
      .getByRole("button", { name: "Create invite" })
      .or(page.getByText(/isn't available|offline/)),
  ).toBeVisible();

  await page.getByRole("button", { name: "Custom setup" }).click();
  await expect(
    page.getByRole("radio", { name: "vs Computer", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "More modes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Game" })).toBeVisible();

  await page.getByRole("button", { name: "More modes" }).click();
  await expect(page.getByRole("button", { name: /gauntlet/i })).toBeVisible();
  await expect(page.getByRole("button", { name: "Opening Compass" })).toBeHidden();
  const challenge = page.getByRole("button", { name: /Master Challenge/ });
  await expect(challenge).toBeVisible();
  const challengeBox = await challenge.boundingBox();
  expect(challengeBox, "Master Challenge has a layout box").not.toBeNull();
  expect(
    challengeBox!.height,
    "Master Challenge keeps a 44px touch target",
  ).toBeGreaterThanOrEqual(44);
});

test("phone custom setup keeps the vs Friend start flow working", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Custom setup" }).click();
  await page.getByRole("radio", { name: "vs Friend", exact: true }).click();
  const start = page.getByRole("button", { name: "Start Game" });
  await expect(start).toBeVisible();
  const box = await start.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
});

test("phone Play now starts the saved computer game in one tap", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Play now" }).click();
  await expect(page.getByRole("group", { name: "Tic Tac Toe game board" })).toBeVisible();
});

test("custom setup replaces quick actions and returns to a computer matchup", async ({ page }) => {
  await page.goto("/");
  const setup = page.getByRole("button", { name: "Custom setup" });
  await setup.click();
  await expect(page.getByRole("button", { name: "Play now" })).toBeHidden();
  await page.getByRole("radio", { name: "vs Friend" }).click();
  await setup.click();
  await expect(page.getByRole("button", { name: "Daily puzzle" })).toBeVisible();
  await page.getByRole("button", { name: "Play now" }).click();
  await expect(page.getByRole("heading", { name: "vs Computer" })).toBeVisible();
});

test("short phone settings and rules follow the chosen game", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await click("Custom setup");
  await click("Game options");
  await page.getByRole("radio", { name: /^Move/ }).click();
  await page.getByRole("radio", { name: "No clock" }).click();
  await page.keyboard.press("Escape");
  await click("Start Game");
  await click("Settings");
  const modal = page.getByRole("dialog", { name: "Settings" });
  await expect(modal.getByRole("heading", { name: "Settings" })).toBeInViewport({ ratio: 1 });
  await expect(modal.getByRole("button", { name: "Data and privacy" })).toBeInViewport({ ratio: 1 });
  await click("How to play");
  await expect(page.getByText("Move rules")).toBeVisible();
  await expect(page.getByText("Slide rules")).toHaveCount(0);
  await expect(page.getByText(/no time limit/i)).toBeVisible();
  await click("Close help");
  await expect(page.getByRole("group", { name: "Tic Tac Toe game board" })).toBeVisible();
});

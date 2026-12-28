// Deliberately NOT the `./fixtures` test: these specs need a browser that has
// never seen the app, which is who onboarding is for.
import { expect, test, type Page } from "@playwright/test";

const WIN = "Three in a row. You win!";

const enabledEmptyCell = (page: Page) =>
  page.locator('button[aria-label*=", empty"]:not([aria-disabled="true"])').first();

/** Waits out the AI's reply: either the player may move again, or they have won. */
async function untilPlayersTurn(page: Page) {
  await page.getByText(WIN).or(enabledEmptyCell(page)).first().waitFor();
}

async function placeMark(page: Page) {
  await untilPlayersTurn(page);
  await enabledEmptyCell(page).click();
}

async function playToTheWin(page: Page) {
  for (let turn = 0; turn < 30; turn += 1) {
    await untilPlayersTurn(page);
    if (await page.getByText(WIN).isVisible()) return;
    const suggested = page.getByRole("button", { name: /suggested move/ });
    await expect(suggested).toHaveCount(0);
    await enabledEmptyCell(page).click();
  }
  throw new Error("the practice round never reached a win");
}

async function setUpPlayer(page: Page, name: string, color: string, symbol: string) {
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Your color" }).click();
  await page.getByRole("radio", { name: color, exact: true }).click();
  await page.getByRole("button", { name: "Your symbol" }).click();
  await page.getByRole("radio", { name: symbol, exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
}

test("language is a quiet flag toggle in the top corner", async ({ page }) => {
  await page.goto("/");

  const control = page.getByRole("group", { name: "Language" });
  await expect(control).toBeVisible();
  for (const name of ["English", "Español"]) {
    const option = page.getByRole("button", { name, exact: true });
    await expect(option).toHaveText(/^$/);
    await expect(option.locator("svg")).toBeVisible();
  }

  const controlBox = await control.boundingBox();
  const headingBox = await page
    .getByRole("heading", { name: "Your oldest mark vanishes." })
    .boundingBox();
  expect(controlBox).not.toBeNull();
  expect(headingBox).not.toBeNull();
  const controlCenterX = controlBox!.x + controlBox!.width / 2;
  const headingCenterX = headingBox!.x + headingBox!.width / 2;
  expect(controlCenterX).toBeGreaterThan(headingCenterX + 80);
  expect(controlBox!.y + controlBox!.height).toBeLessThanOrEqual(headingBox!.y);
});

test("a new visitor builds their player, learns the vanish by playing, and lands ready", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your oldest mark vanishes." })).toBeVisible();

  await setUpPlayer(page, "Maria", "Pink", "Heart");
  await expect(page.getByRole("heading", { name: "Practice round" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Place your first mark");

  await placeMark(page);
  await placeMark(page);
  await placeMark(page);
  await untilPlayersTurn(page);
  await expect(page.getByRole("status")).toContainText("Your oldest mark is blinking");
  await expect(page.getByRole("button", { name: /occupied by Heart, next to be removed/ })).toHaveCount(1);

  await placeMark(page);
  await expect(page.getByRole("status")).toContainText("It vanished");
  // The player's own marks stay at three: the fourth cost them the oldest.
  await expect(page.getByRole("button", { name: /occupied by Heart/ })).toHaveCount(3);

  await playToTheWin(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "You're all set, Maria" })).toBeVisible();
  await page.getByRole("button", { name: "Start playing" }).click();

  // The lobby opens already wearing what they built.
  await expect(page.getByRole("button", { name: "Edit your player settings" })).toContainText("Maria");

  // And it never comes back.
  await page.reload();
  await expect(page.getByRole("button", { name: "Edit your player settings" })).toContainText("Maria");
  await expect(page.getByRole("button", { name: "Get started" })).toHaveCount(0);
});

test("profile actions keep touch targets at least 44px", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Get started" }).click();

  const box = await page
    .getByRole("button", { name: "Suggest another name" })
    .boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

test("skipping is respected straight away and remembered", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "I know how to play", exact: true }).click();
  await expect(page.getByRole("radio", { name: "vs Computer", exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("radio", { name: "vs Computer", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Get started" })).toHaveCount(0);
});

test("leaving mid-tour keeps what was already chosen", async ({ page }) => {
  await page.goto("/");
  await setUpPlayer(page, "Maria", "Green", "Star");
  await placeMark(page);
  await page.getByRole("button", { name: "Skip" }).click();

  await expect(page.getByRole("button", { name: "Edit your player settings" })).toContainText("Maria");
});

test("a returning player never sees it", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("tic-tac-toe:guestId", "guest:returning");
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Edit your player settings" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Get started" })).toHaveCount(0);
});

const MATCHMAKING_API = "**/api/matchmaking/**";
const ROOM_RELAY = "**/room/**";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "GET,POST,OPTIONS",
};

async function stubMatchmaking(page: Page, healthy: boolean) {
  let matchmakingCalls = 0;
  await page.route(MATCHMAKING_API, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    matchmakingCalls += 1;
    if (!healthy) {
      await route.abort();
      return;
    }
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/health")) {
      await route.fulfill({
        status: 200,
        headers: { ...CORS, "content-type": "application/json" },
        body: JSON.stringify({ ok: true, game: "tictactoe", waiting: 1, matches: 0 }),
      });
      return;
    }
    await route.fulfill({ status: 404, headers: CORS });
  });
  return () => matchmakingCalls;
}

test("an invited friend goes straight to their room", async ({ page }) => {
  await stubMatchmaking(page, true);
  let roomDialed: string | null = null;
  await page.routeWebSocket(ROOM_RELAY, (ws) => {
    roomDialed = ws.url();
  });
  await page.goto("/?room=friday-game");

  await expect(page.getByLabel(/^Room code/)).toHaveValue("friday-game");
  await expect(
    page.getByRole("radio", { name: "Join", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  const joinRoom = page.getByRole("button", { name: "Join Room" });
  await expect(joinRoom).toBeEnabled();
  await expect(page.getByRole("button", { name: "Get started" })).toHaveCount(0);

  await joinRoom.click();
  await expect.poll(() => roomDialed).toContain("/room/friday-game");
});

test("an invited friend keeps the room recoverable while matchmaking is offline", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const matchmakingCalls = await stubMatchmaking(page, false);
  await page.goto("/?room=friday-game");

  await expect(page.getByLabel(/^Room code/)).toHaveValue("friday-game");
  await expect(page.getByRole("button", { name: "Join Room" })).toBeDisabled();
  await expect(
    page.getByText("Online mode isn't available. Try again later."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Get started" })).toHaveCount(0);

  const callsBefore = matchmakingCalls();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => matchmakingCalls()).toBeGreaterThan(callsBefore);

  await page.getByRole("button", { name: "Copy invite link" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "room=friday-game",
  );
});

test("the practice round can be replayed from Settings without touching the setup", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("tic-tac-toe:guestId", "guest:returning");
    window.localStorage.setItem("tic-tac-toe:displayName", "Maria");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "How to play" }).click();
  await page.getByRole("button", { name: "Replay tutorial" }).click();
  await expect(page.getByRole("heading", { name: "Practice round" })).toBeVisible();

  await playToTheWin(page);
  await page.getByRole("button", { name: "Back to lobby" }).click();
  await expect(page.getByRole("button", { name: "Edit your player settings" })).toContainText("Maria");
});

test.describe("on a small phone", () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test("every step keeps its action and the whole board within reach", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Get started" })).toBeInViewport({ ratio: 1 });

    await page.getByRole("button", { name: "Get started" }).click();
    await expect(page.getByRole("button", { name: "Continue" })).toBeInViewport({ ratio: 1 });

    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("button", { name: "Row 1 column 1" })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Row 3 column 3" })).toBeInViewport({ ratio: 1 });
  });
});

test("name validation keeps the appearance controls in place", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Get started" }).click();
  const name = page.getByLabel("Your name");
  const color = page.getByRole("button", { name: "Your color" });
  await name.fill("Alex");
  await expect(color).toBeVisible();
  const before = await color.boundingBox();
  await name.fill("A");
  await expect(name).toHaveAccessibleDescription("Use at least 2 characters.");
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(await color.boundingBox()).toEqual(before);
  await name.fill("Alex");
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  expect(await color.boundingBox()).toEqual(before);
});

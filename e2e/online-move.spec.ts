import { expect, test } from "./fixtures";
import { skipOnboarding } from "./skipOnboarding";
import { onlineSmokeEnabled } from "./matchmaking";

const cellRe = (row: number, col: number) =>
  new RegExp(`Row ${row} column ${col}`);

type Page = import("@playwright/test").Page;

const place = async (
  page: Page,
  row: number,
  col: number,
  symbol: "X" | "O",
) => {
  const marker = new RegExp(`Row ${row} column ${col}, occupied by [XO]`);
  const deadline = Date.now() + 15_000;
  for (;;) {
    const landed = await page
      .getByRole("button", { name: marker })
      .first()
      .isVisible()
      .catch(() => false);
    if (landed) return;
    await page
      .getByRole("button", { name: cellRe(row, col) })
      .first()
      .click()
      .catch(() => {});
    await page.waitForTimeout(400);
    if (Date.now() > deadline) {
      const labels = await page.locator('button[aria-label*="Row"]').evaluateAll(
        (els) => els.map((e) => e.getAttribute("aria-label")),
      );
      throw new Error(
        `placement r${row}c${col} as ${symbol} never landed: ` + JSON.stringify(labels),
      );
    }
  }
};


const clickUntil = async (
  page: Page,
  clickTarget: RegExp,
  waitTarget: RegExp,
  timeoutMs = 10_000,
) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const visible = await page.getByRole("button", { name: waitTarget }).first().isVisible().catch(() => false);
    if (visible) return;
    await page.getByRole("button", { name: clickTarget }).first().click().catch(() => {});
    await page.waitForTimeout(400);
    if (Date.now() > deadline) {
      const labels = await page.locator('button[aria-label*="Row"]').evaluateAll(
        (els) => els.map((e) => e.getAttribute("aria-label")),
      );
      console.log("BOARD AT PICKUP FAILURE:", JSON.stringify(labels));
      const statusText = await page.locator("[role=status]").evaluateAll(
        (els) => els.map((e) => e.textContent),
      );
      console.log("STATUS AT PICKUP FAILURE:", JSON.stringify(statusText));
      throw new Error("pickup never activated: " + JSON.stringify(labels));
    }
  }
};

test("a created Move room lets both sides relocate and wins on the completing move", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  test.skip(!(await onlineSmokeEnabled()), "Matchmaking Worker unreachable in this environment");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  await skipOnboarding(hostCtx);
  await skipOnboarding(guestCtx);
  const hostPage = await hostCtx.newPage();
  const guestPage = await guestCtx.newPage();
  await hostPage.goto("/");
  await hostPage.getByRole("radio", { name: "Online", exact: true }).click();
  await hostPage.getByRole("radio", { name: "Create", exact: true }).click();
  await hostPage.getByRole("radio", { name: "Move", exact: true }).click();
  await hostPage.getByRole("radio", { name: "20 seconds", exact: true }).click();
  await hostPage.getByRole("button", { name: "Edit your player settings" }).click();
  await hostPage.getByLabel("Your name", { exact: true }).fill("Host");
  await hostPage.getByRole("button", { name: "Close" }).click();
  await hostPage.screenshot({ path: "/tmp/move-shots/lobby-online-create-pickers.png" });
  await hostPage.getByRole("button", { name: "Create Room" }).click();

  await expect(hostPage.getByText("Room ready")).toBeVisible({ timeout: 30_000 });
  const roomId = ((await hostPage.getByText(/^Room code \S+/).textContent()) ?? "")
    .replace(/^Room code\s+/, "")
    .trim();
  expect(roomId.length).toBeGreaterThanOrEqual(4);
  await guestPage.goto(`/?room=${roomId}`);
  await guestPage.getByRole("radio", { name: "Online", exact: true }).click();
  await guestPage.getByRole("radio", { name: "Join", exact: true }).click();
  await expect(guestPage.getByRole("radiogroup", { name: "Rules" })).toHaveCount(0);
  await guestPage.getByLabel("Room code").fill(roomId);
  await guestPage.getByRole("button", { name: "Edit your player settings" }).click();
  await guestPage.getByLabel("Your name", { exact: true }).fill("Guest");
  await guestPage.getByRole("button", { name: "Close" }).click();
  await guestPage.getByRole("button", { name: "Join Room" }).click();

  for (const page of [hostPage, guestPage]) {
    await expect(
      page.getByRole("group", { name: "Tic Tac Toe game board" }),
    ).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText("Move", { exact: true }).first()).toBeVisible();
  }
  await guestPage.setViewportSize({ width: 390, height: 844 });
  const firstMark = /Row 1 column 1, occupied by [XO]/;
  let hostIsX = false;
  for (let i = 0; i < 8 && !hostIsX; i += 1) {
    await hostPage.getByRole("button", { name: cellRe(1, 1) }).first().click().catch(() => {});
    await hostPage.waitForTimeout(500);
    hostIsX = await hostPage.getByRole("button", { name: firstMark }).first().isVisible();
  }
  const xPage = hostIsX ? hostPage : guestPage;
  const oPage = hostIsX ? guestPage : hostPage;
  await place(xPage, 1, 1, "X");
  await place(oPage, 2, 2, "O");
  await place(xPage, 1, 2, "X");
  await place(oPage, 2, 3, "O");
  await place(xPage, 3, 1, "X");
  await place(oPage, 3, 2, "O");
  await clickUntil(
    xPage,
    /Row 3 column 1, occupied by X, pick up/,
    /Row 3 column 1, occupied by X, picked up/,
  );
  if (xPage === guestPage) {
    await guestPage.screenshot({ path: "/tmp/move-shots/guest-mid-relocation-phone.png" });
  }
  await xPage
    .getByRole("button", { name: /Row 3 column 3, empty, move here/ })
    .click();
  await expect(
    oPage.getByRole("button", { name: /Row 3 column 3, occupied by X/ }),
  ).toBeVisible({ timeout: 10_000 });
  await clickUntil(
    oPage,
    /Row 3 column 2, occupied by O, pick up/,
    /Row 3 column 2, occupied by O, picked up/,
  );
  if (oPage === guestPage) {
    await guestPage.screenshot({ path: "/tmp/move-shots/guest-mid-relocation-phone.png" });
  }
  await oPage
    .getByRole("button", { name: /Row 2 column 1, empty, move here/ })
    .click();
  await expect(
    xPage.getByRole("button", { name: /Row 2 column 1, occupied by O/ }),
  ).toBeVisible({ timeout: 10_000 });
  for (const page of [hostPage, guestPage]) {
    await expect(page.getByText(/wins!/)).toBeVisible({ timeout: 10_000 });
  }

  await hostCtx.close();
  await guestCtx.close();
});

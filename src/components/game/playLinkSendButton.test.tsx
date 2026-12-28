"@vitest-environment jsdom";

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Color, GameModes, GameVariants, type GameMode } from "@/game/constants";
import { useLocalGame } from "@/hooks/useLocalGame";
import { decodeMoveLink, encodeMoveLink, replayLinkState } from "@/lib/moveLink";
import { recordUsage } from "@/lib/usageCounter";
import { LocalBoard } from "./localBoard";
import { PlayersPanel } from "./playersPanel";

vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));
vi.mock("@/lib/usageCounter", () => ({ recordUsage: vi.fn() }));

const moves = [
  ...[0, 3, 1, 6, 5, 8].map((to) => ({ from: null, to })),
  { from: 0, to: 4 },
];
const variant = GameVariants.SLIDE;
const writeText = vi.fn<(url: string) => Promise<void>>();

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  window.history.replaceState({}, "", "/game/?room=old#ignore");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(document, "execCommand");
  window.history.replaceState({}, "", "/");
});

function panel(mode: GameMode, history = moves) {
  const state = replayLinkState(variant, history);
  if (!state) throw new Error("Invalid opening");
  return (
    <PlayersPanel
      gameMode={mode}
      gameState={{ ...state, gameMode: mode }}
      moves={history}
      message=""
      onExit={vi.fn()}
    />
  );
}

const action = () => within(screen.getByRole("toolbar")).queryByRole("button", {
  name: "Copy game link",
});

it("offers a link only after a same-device move", () => {
  const view = render(panel(GameModes.VS_FRIEND, []));
  expect(action()).toBeNull();
  for (const mode of [GameModes.ONLINE, GameModes.VS_COMPUTER]) {
    view.rerender(panel(mode));
    expect(action()).toBeNull();
  }
  view.rerender(panel(GameModes.VS_FRIEND));
  expect(action()).toBeTruthy();
});

it("copies the current path and full slide history once, then clears feedback on play", async () => {
  const view = render(panel(GameModes.VS_FRIEND));
  fireEvent.click(screen.getByRole("button", { name: "Copy game link" }));
  await screen.findByText("Link copied");
  expect(writeText).toHaveBeenCalledExactlyOnceWith(
    `${location.origin}/game/?play=${encodeMoveLink(variant, moves)}`,
  );
  const code = new URL(writeText.mock.calls[0][0]).searchParams.get("play");
  expect(decodeMoveLink(code ?? "")).toMatchObject({ variant, moves });
  expect(recordUsage).toHaveBeenCalledExactlyOnceWith("play_link_sent");
  view.rerender(panel(GameModes.VS_FRIEND, [...moves, { from: null, to: 2 }]));
  expect(screen.queryByText("Link copied")).toBeNull();
});

it.each([true, false])("handles clipboard refusal when textarea copy returns %s", async (ok) => {
  writeText.mockRejectedValue(new Error("denied"));
  let selected = "";
  document.execCommand = vi.fn(() => {
    selected = (document.activeElement as HTMLTextAreaElement).value;
    return ok;
  });
  render(panel(GameModes.VS_FRIEND));
  fireEvent.click(screen.getByRole("button", { name: "Copy game link" }));
  await screen.findByText(ok ? "Link copied" : "Couldn’t copy link");
  expect(selected).toBe(writeText.mock.calls[0][0]);
  expect(document.querySelector("textarea")).toBeNull();
  expect(recordUsage).toHaveBeenCalledTimes(ok ? 1 : 0);
  if (!ok) expect(screen.queryByText("Link copied")).toBeNull();
});

function ConfirmGame() {
  const game = useLocalGame({
    gameMode: GameModes.VS_FRIEND,
    playerName: "Ada",
    opponentName: "Bob",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    turnDurationMs: null,
  });
  return (
    <>
      <PlayersPanel gameState={game.gameState} moves={game.moves} message="" onExit={game.exit} />
      <LocalBoard gameState={game.gameState} paused={false} onCellClick={game.handleCellClick} confirmMoves />
    </>
  );
}

it("shares only confirmed moves, excluding pending and cancelled cells", async () => {
  render(<ConfirmGame />);
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  click(/Row 1 column 1/);
  expect(action()).toBeNull();
  click("Cancel");
  expect(action()).toBeNull();
  click(/Row 1 column 2/);
  click("Play move");
  click(/Row 1 column 3/);
  click("Copy game link");
  await screen.findByText("Link copied");
  const code = new URL(writeText.mock.calls[0][0]).searchParams.get("play");
  expect(decodeMoveLink(code ?? "")?.moves).toEqual([{ from: null, to: 1 }]);
});

it("allows retry after both clipboard paths throw and leaves no hidden field", async () => {
  writeText.mockRejectedValueOnce(new Error("denied"));
  document.execCommand = () => { throw new Error("blocked"); };
  render(panel(GameModes.VS_FRIEND));
  const button = screen.getByRole("button", { name: "Copy game link" });
  button.focus();
  fireEvent.click(button);
  await screen.findByText("Couldn’t copy link");
  expect(document.querySelector("textarea")).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(recordUsage).not.toHaveBeenCalled();
  fireEvent.click(button);
  await screen.findByText("Link copied");
  expect(recordUsage).toHaveBeenCalledExactlyOnceWith("play_link_sent");
});

import { describe, expect, it } from "vitest";
import { Color, GameModes } from "@/game/constants";
import { createInitialGameState } from "@/game/logic";
import { isPeerMessage, PEER_MAX_NAME_LENGTH } from "./peer.wire";

const onlineState = () =>
  createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "Host",
    playerOName: "Guest",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
  });

describe("isPeerMessage gameUpdate timeoutName", () => {
  it("accepts a bounded timeoutName and an absent one", () => {
    expect(
      isPeerMessage({
        type: "gameUpdate",
        gameState: onlineState(),
        timeoutName: "Ada",
      }),
    ).toBe(true);
    expect(
      isPeerMessage({
        type: "gameUpdate",
        gameState: onlineState(),
        timeoutName: "x".repeat(PEER_MAX_NAME_LENGTH),
      }),
    ).toBe(true);
    expect(
      isPeerMessage({ type: "gameUpdate", gameState: onlineState() }),
    ).toBe(true);
  });

  it("rejects an over-long timeoutName", () => {
    expect(
      isPeerMessage({
        type: "gameUpdate",
        gameState: onlineState(),
        timeoutName: "x".repeat(PEER_MAX_NAME_LENGTH + 1),
      }),
    ).toBe(false);
  });

  it("rejects a non-string or empty timeoutName", () => {
    for (const timeoutName of [42, null, true, {}, "", []]) {
      expect(
        isPeerMessage({
          type: "gameUpdate",
          gameState: onlineState(),
          timeoutName,
        }),
      ).toBe(false);
    }
  });
});

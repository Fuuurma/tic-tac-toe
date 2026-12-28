import { describe, expect, it } from "vitest";
import { GameVariants } from "@/game/constants";
import { freshGameState } from "@/game/logic";
import { classifyBootRoute } from "@/lib/bootRoute";
import { NO_CHALLENGE_LINK } from "@/lib/challengeLink";
import { NO_PLAY_LINK } from "@/lib/moveLink";
import { readReplayLink } from "@/lib/replayLink";
import { NO_ROOM_INVITE } from "@/lib/roomId";
import { encodeReplayCode } from "@/lib/replayCode";

const finishedCode = () =>
  encodeReplayCode({
    variant: GameVariants.VANISH,
    moves: [
      { from: null, to: 0 },
      { from: null, to: 3 },
      { from: null, to: 1 },
      { from: null, to: 4 },
      { from: null, to: 2 },
    ],
  });

describe("replay link routing", () => {
  it("routes a ready replay link to the replay view payload", () => {
    const replayLink = readReplayLink(`?replay=${finishedCode()}`);
    const route = classifyBootRoute({
      search: `?replay=${finishedCode()}`,
      solverReady: false,
      onlineAvailable: true,
      readRoomInvite: () => NO_ROOM_INVITE,
      readChallengeLink: () => NO_CHALLENGE_LINK,
      readPlayLink: () => NO_PLAY_LINK,
      readReplayLink,
      readOnlineSession: () => null,
      loadHostSnapshot: () => null,
      loadLocalGameSnapshot: () => null,
      shouldShowOnboarding: () => false,
    });

    expect(replayLink.kind).toBe("ready");
    expect(route).toMatchObject({ kind: "replay-link", replayLink: { kind: "ready" } });
  });

  it("routes an invalid replay link to lobby notice state", () => {
    const replayLink = readReplayLink("?replay=not-a-real-code");
    const route = classifyBootRoute({
      search: "?replay=not-a-real-code",
      solverReady: false,
      onlineAvailable: true,
      readRoomInvite: () => NO_ROOM_INVITE,
      readChallengeLink: () => NO_CHALLENGE_LINK,
      readPlayLink: () => NO_PLAY_LINK,
      readReplayLink,
      readOnlineSession: () => null,
      loadHostSnapshot: () => null,
      loadLocalGameSnapshot: () => null,
      shouldShowOnboarding: () => false,
    });

    expect(replayLink).toEqual({ kind: "invalid" });
    expect(route).toMatchObject({ kind: "replay-link", replayLink: { kind: "invalid" } });
  });

  it("gives a ready replay link precedence over resume and onboarding", () => {
    const route = classifyBootRoute({
      search: `?replay=${finishedCode()}`,
      solverReady: false,
      onlineAvailable: true,
      readRoomInvite: () => NO_ROOM_INVITE,
      readChallengeLink: () => NO_CHALLENGE_LINK,
      readPlayLink: () => NO_PLAY_LINK,
      readReplayLink,
      readOnlineSession: () => ({
        version: 1,
        roomId: "ROOM42",
        role: "guest",
        onlineAction: "join",
        displayName: "Ada",
        color: "blue",
        playerShape: "X",
        resultRecorded: false,
      }) as never,
      loadHostSnapshot: () => ({ version: 1, roomId: "ROOM42", hostSymbol: "X", gameState: freshGameState() }),
      loadLocalGameSnapshot: () => ({
        version: 1,
        savedAtIso: "2026-12-28",
        setup: {} as never,
        humanSymbol: "X",
        gameState: freshGameState(),
      }),
      shouldShowOnboarding: () => true,
    });

    expect(route.kind).toBe("replay-link");
  });
});

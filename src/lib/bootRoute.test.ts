import { describe, expect, it, vi } from "vitest";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PLAYER_CONFIG,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  oppositeColor,
} from "@/game/constants";
import { freshGameState } from "@/game/logic";
import {
  classifyBootRoute,
  preferencesIdentity,
  type BootRouteInputs,
} from "@/lib/bootRoute";
import { NO_CHALLENGE_LINK, type ChallengeLink } from "@/lib/challengeLink";
import type { HostSnapshot } from "@/lib/hostSnapshot";
import type { LocalGameSnapshot } from "@/lib/localGameSnapshot";
import { NO_PLAY_LINK, type PlayLink } from "@/lib/moveLink";
import { NO_REPLAY_LINK, type ReplayLink } from "@/lib/replayLink";
import { ONLINE_SESSION_VERSION, type OnlineSession } from "@/lib/onlineSession";
import { NO_ROOM_INVITE, roomInvite } from "@/lib/roomId";

const guestSession: OnlineSession = {
  version: ONLINE_SESSION_VERSION,
  roomId: "ROOM42",
  role: "guest",
  onlineAction: "join",
  displayName: "Ada",
  color: Color.BLUE,
  playerShape: SymbolShape.X,
  resultRecorded: false,
};

const hostSnapshot = (gameStatus: GameStatus = GameStatus.ACTIVE): HostSnapshot => ({
  version: 1,
  roomId: "ROOM42",
  hostSymbol: PlayerSymbol.X,
  gameState: {
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
    gameStatus,
    moveCount: 3,
  },
});

const localSnapshot: LocalGameSnapshot = {
  version: 1,
  savedAtIso: "2026-12-28",
  setup: {
    displayName: "Ada",
    color: Color.BLUE,
    opponentColor: Color.RED,
    playerShape: SymbolShape.X,
    opponentShape: SymbolShape.O,
    gameMode: GameModes.VS_COMPUTER,
    variant: GameVariants.VANISH,
    aiDifficulty: AI_Difficulty.NORMAL,
    opponentName: "Master",
    opponentType: PlayerTypes.COMPUTER,
    onlineRoomId: "",
    onlineAction: "create",
  },
  humanSymbol: PlayerSymbol.X,
  gameState: freshGameState(),
};

const readyChallenge: ChallengeLink = {
  kind: "ready",
  state: freshGameState(),
};

const readyPlay: PlayLink = {
  kind: "ready",
  link: { variant: GameVariants.VANISH, moves: [], state: freshGameState() },
};

const readyReplay: ReplayLink = {
  kind: "ready",
  variant: GameVariants.VANISH,
  moves: [],
  states: [freshGameState()],
};

const inputs = (overrides: Partial<BootRouteInputs> = {}): BootRouteInputs => ({
  search: "",
  solverReady: true,
  onlineAvailable: true,
  readRoomInvite: () => NO_ROOM_INVITE,
  readChallengeLink: () => NO_CHALLENGE_LINK,
  readPlayLink: () => NO_PLAY_LINK,
  readReplayLink: () => NO_REPLAY_LINK,
  readOnlineSession: () => null,
  loadHostSnapshot: () => null,
  loadLocalGameSnapshot: () => null,
  shouldShowOnboarding: () => false,
  ...overrides,
});

describe("classifyBootRoute arrivals suppress resume", () => {
  it("lets a room invite win over a stored guest session without reading resume state", () => {
    const readOnlineSession = vi.fn(() => guestSession);
    const loadHostSnapshot = vi.fn(() => hostSnapshot());
    const loadLocalGameSnapshot = vi.fn(() => localSnapshot);
    const shouldShowOnboarding = vi.fn(() => true);

    const route = classifyBootRoute(
      inputs({
        search: "?room=invite-room",
        readRoomInvite: () => roomInvite("invite-room"),
        readOnlineSession,
        loadHostSnapshot,
        loadLocalGameSnapshot,
        shouldShowOnboarding,
      }),
    );

    expect(route).toEqual({
      kind: "room-invite",
      roomInvite: roomInvite("invite-room"),
      challengeLink: NO_CHALLENGE_LINK,
      playLink: NO_PLAY_LINK,
      replayLink: NO_REPLAY_LINK,
    });
    expect(readOnlineSession).not.toHaveBeenCalled();
    expect(loadHostSnapshot).not.toHaveBeenCalled();
    expect(loadLocalGameSnapshot).not.toHaveBeenCalled();
    expect(shouldShowOnboarding).not.toHaveBeenCalled();
  });

  it("lets a challenge link win over a stored guest session", () => {
    const readOnlineSession = vi.fn(() => guestSession);

    const route = classifyBootRoute(
      inputs({
        search: "?puzzle=code",
        readChallengeLink: () => readyChallenge,
        readOnlineSession,
      }),
    );

    expect(route.kind).toBe("challenge");
    expect(readOnlineSession).not.toHaveBeenCalled();
  });

  it("treats an invalid challenge link as an arrival while the solver is not ready", () => {
    const readChallengeLink = vi.fn(
      (_search: string, solverReady: boolean): ChallengeLink =>
        solverReady ? readyChallenge : { kind: "invalid" },
    );
    const readOnlineSession = vi.fn(() => guestSession);

    const route = classifyBootRoute(
      inputs({
        search: "?puzzle=code",
        solverReady: false,
        readChallengeLink,
        readOnlineSession,
      }),
    );

    expect(route).toEqual({
      kind: "challenge",
      roomInvite: NO_ROOM_INVITE,
      challengeLink: { kind: "invalid" },
      playLink: NO_PLAY_LINK,
      replayLink: NO_REPLAY_LINK,
    });
    expect(readChallengeLink).toHaveBeenCalledWith("?puzzle=code", false);
    expect(readOnlineSession).not.toHaveBeenCalled();
  });

  it("lets a play link win over a host snapshot", () => {
    const loadHostSnapshot = vi.fn(() => hostSnapshot());

    const route = classifyBootRoute(
      inputs({
        search: "?play=code",
        readPlayLink: () => readyPlay,
        loadHostSnapshot,
      }),
    );

    expect(route).toEqual({
      kind: "play-link",
      roomInvite: NO_ROOM_INVITE,
      challengeLink: NO_CHALLENGE_LINK,
      playLink: readyPlay,
      replayLink: NO_REPLAY_LINK,
    });
    expect(loadHostSnapshot).not.toHaveBeenCalled();
  });

  it("carries every arrival payload on an arrival route", () => {
    const route = classifyBootRoute(
      inputs({
        search: "?room=invite-room&puzzle=code&play=code",
        readRoomInvite: () => roomInvite("invite-room"),
        readChallengeLink: () => readyChallenge,
        readPlayLink: () => readyPlay,
      }),
    );

    expect(route).toEqual({
      kind: "room-invite",
      roomInvite: roomInvite("invite-room"),
      challengeLink: readyChallenge,
      playLink: readyPlay,
      replayLink: NO_REPLAY_LINK,
    });
  });

  it("lets a replay link win over resume and onboarding without reading them", () => {
    const readOnlineSession = vi.fn(() => guestSession);
    const loadHostSnapshot = vi.fn(() => hostSnapshot());
    const loadLocalGameSnapshot = vi.fn(() => localSnapshot);
    const shouldShowOnboarding = vi.fn(() => true);

    const route = classifyBootRoute(
      inputs({
        search: "?replay=code",
        readReplayLink: () => readyReplay,
        readOnlineSession,
        loadHostSnapshot,
        loadLocalGameSnapshot,
        shouldShowOnboarding,
      }),
    );

    expect(route).toEqual({
      kind: "replay-link",
      roomInvite: NO_ROOM_INVITE,
      challengeLink: NO_CHALLENGE_LINK,
      playLink: NO_PLAY_LINK,
      replayLink: readyReplay,
    });
    expect(readOnlineSession).not.toHaveBeenCalled();
    expect(loadHostSnapshot).not.toHaveBeenCalled();
    expect(loadLocalGameSnapshot).not.toHaveBeenCalled();
    expect(shouldShowOnboarding).not.toHaveBeenCalled();
  });

  it("lets room, puzzle and play links win over a replay link", () => {
    const readReplayLink = vi.fn(() => readyReplay);

    const room = classifyBootRoute(
      inputs({
        readRoomInvite: () => roomInvite("invite-room"),
        readReplayLink,
      }),
    );
    const challenge = classifyBootRoute(
      inputs({
        readChallengeLink: () => readyChallenge,
        readReplayLink,
      }),
    );
    const play = classifyBootRoute(
      inputs({
        readPlayLink: () => readyPlay,
        readReplayLink,
      }),
    );

    expect(room).toMatchObject({ kind: "room-invite", replayLink: readyReplay });
    expect(challenge).toMatchObject({ kind: "challenge", replayLink: readyReplay });
    expect(play).toMatchObject({ kind: "play-link", replayLink: readyReplay });
  });

  it("treats an invalid replay link as an arrival", () => {
    const route = classifyBootRoute(
      inputs({
        search: "?replay=bad",
        readReplayLink: () => ({ kind: "invalid" }),
        loadLocalGameSnapshot: () => localSnapshot,
      }),
    );

    expect(route).toEqual({
      kind: "replay-link",
      roomInvite: NO_ROOM_INVITE,
      challengeLink: NO_CHALLENGE_LINK,
      playLink: NO_PLAY_LINK,
      replayLink: { kind: "invalid" },
    });
  });
});

describe("classifyBootRoute resume precedence", () => {
  it("resumes a guest session over host and local snapshots without reading them", () => {
    const loadHostSnapshot = vi.fn(() => hostSnapshot());
    const loadLocalGameSnapshot = vi.fn(() => localSnapshot);

    const route = classifyBootRoute(
      inputs({
        readOnlineSession: () => guestSession,
        loadHostSnapshot,
        loadLocalGameSnapshot,
      }),
    );

    expect(route).toEqual({ kind: "resume-guest", session: guestSession });
    expect(loadHostSnapshot).not.toHaveBeenCalled();
    expect(loadLocalGameSnapshot).not.toHaveBeenCalled();
  });

  it("falls through a stored host session to the host snapshot", () => {
    const route = classifyBootRoute(
      inputs({
        readOnlineSession: () => ({ ...guestSession, role: "host" }),
        loadHostSnapshot: () => hostSnapshot(),
        loadLocalGameSnapshot: () => localSnapshot,
      }),
    );

    expect(route).toEqual({
      kind: "resume-host",
      hostSnapshot: hostSnapshot(),
      onlineAction: "create",
    });
  });

  it("ignores a stored host session when no host snapshot exists", () => {
    const route = classifyBootRoute(
      inputs({ readOnlineSession: () => ({ ...guestSession, role: "host" }) }),
    );

    expect(route).toEqual({ kind: "lobby" });
  });

  it("resumes a quick-match host when the stored host session matches the snapshot room", () => {
    const route = classifyBootRoute(
      inputs({
        readOnlineSession: () => ({
          ...guestSession,
          role: "host",
          onlineAction: "quick",
          roomId: "ROOM42",
        }),
        loadHostSnapshot: () => hostSnapshot(),
      }),
    );

    expect(route).toEqual({
      kind: "resume-host",
      hostSnapshot: hostSnapshot(),
      onlineAction: "quick",
    });
  });

  it("keeps a mismatched or missing host session from turning a private snapshot into quick match", () => {
    const mismatchedRoom = classifyBootRoute(
      inputs({
        readOnlineSession: () => ({
          ...guestSession,
          role: "host",
          onlineAction: "quick",
          roomId: "OTHER1",
        }),
        loadHostSnapshot: () => hostSnapshot(),
      }),
    );
    const missingSession = classifyBootRoute(
      inputs({
        readOnlineSession: () => null,
        loadHostSnapshot: () => hostSnapshot(),
      }),
    );

    expect(mismatchedRoom).toMatchObject({
      kind: "resume-host",
      onlineAction: "create",
    });
    expect(missingSession).toMatchObject({
      kind: "resume-host",
      onlineAction: "create",
    });
  });

  it("keeps a matching create host session from turning into quick match", () => {
    const route = classifyBootRoute(
      inputs({
        readOnlineSession: () => ({
          ...guestSession,
          role: "host",
          onlineAction: "create",
          roomId: "ROOM42",
        }),
        loadHostSnapshot: () => hostSnapshot(),
      }),
    );

    expect(route).toMatchObject({
      kind: "resume-host",
      onlineAction: "create",
    });
  });

  it("resumes a host snapshot over a local snapshot without reading it", () => {
    const loadLocalGameSnapshot = vi.fn(() => localSnapshot);

    const route = classifyBootRoute(
      inputs({
        loadHostSnapshot: () => hostSnapshot(),
        loadLocalGameSnapshot,
      }),
    );

    expect(route).toEqual({
      kind: "resume-host",
      hostSnapshot: hostSnapshot(),
      onlineAction: "create",
    });
    expect(loadLocalGameSnapshot).not.toHaveBeenCalled();
  });

  it("does not resume a completed host snapshot and falls through to local", () => {
    const route = classifyBootRoute(
      inputs({
        loadHostSnapshot: () => hostSnapshot(GameStatus.COMPLETED),
        loadLocalGameSnapshot: () => localSnapshot,
      }),
    );

    expect(route).toEqual({ kind: "resume-local", localSnapshot });
  });

  it("does not resume a completed host snapshot on its own", () => {
    const route = classifyBootRoute(
      inputs({ loadHostSnapshot: () => hostSnapshot(GameStatus.COMPLETED) }),
    );

    expect(route).toEqual({ kind: "lobby" });
  });

  it("resumes a local snapshot when nothing online is stored", () => {
    const route = classifyBootRoute(
      inputs({ loadLocalGameSnapshot: () => localSnapshot }),
    );

    expect(route).toEqual({ kind: "resume-local", localSnapshot });
  });

  it("suppresses guest and host resume when online is unavailable but still resumes local", () => {
    const readOnlineSession = vi.fn(() => guestSession);
    const loadHostSnapshot = vi.fn(() => hostSnapshot());

    const route = classifyBootRoute(
      inputs({
        onlineAvailable: false,
        readOnlineSession,
        loadHostSnapshot,
        loadLocalGameSnapshot: () => localSnapshot,
      }),
    );

    expect(route).toEqual({ kind: "resume-local", localSnapshot });
    expect(readOnlineSession).not.toHaveBeenCalled();
    expect(loadHostSnapshot).not.toHaveBeenCalled();
  });
});

describe("classifyBootRoute expired online resume", () => {
  it("marks the lobby when an expired online resume was reported and nothing resumed", () => {
    const route = classifyBootRoute(inputs({ hasExpiredOnlineResume: true }));

    expect(route).toEqual({ kind: "lobby", expiredOnlineResume: true });
  });

  it("leaves the lobby unmarked when no expired resume was reported", () => {
    expect(classifyBootRoute(inputs())).toEqual({ kind: "lobby" });
    expect(
      classifyBootRoute(inputs({ hasExpiredOnlineResume: false })),
    ).toEqual({ kind: "lobby" });
  });

  it("does not mark the lobby when the online resume branch was not considered", () => {
    const route = classifyBootRoute(
      inputs({ hasExpiredOnlineResume: true, onlineAvailable: false }),
    );

    expect(route).toEqual({ kind: "lobby" });
  });

  it("keeps guest, host and local resume ahead of the expired-resume mark", () => {
    expect(
      classifyBootRoute(
        inputs({
          hasExpiredOnlineResume: true,
          readOnlineSession: () => guestSession,
        }),
      ),
    ).toEqual({ kind: "resume-guest", session: guestSession });
    expect(
      classifyBootRoute(
        inputs({
          hasExpiredOnlineResume: true,
          loadHostSnapshot: () => hostSnapshot(),
        }),
      ),
    ).toEqual({
      kind: "resume-host",
      hostSnapshot: hostSnapshot(),
      onlineAction: "create",
    });
  });

  it("routes an expired online resume to the lobby notice before a local restore", () => {
    const route = classifyBootRoute(
      inputs({
        hasExpiredOnlineResume: true,
        loadLocalGameSnapshot: () => localSnapshot,
      }),
    );

    expect(route).toEqual({ kind: "lobby", expiredOnlineResume: true });
  });

  it("keeps arrivals and onboarding ahead of the expired-resume mark", () => {
    expect(
      classifyBootRoute(
        inputs({
          hasExpiredOnlineResume: true,
          search: "?room=invite-room",
          readRoomInvite: () => roomInvite("invite-room"),
        }),
      ).kind,
    ).toBe("room-invite");
    expect(
      classifyBootRoute(
        inputs({
          hasExpiredOnlineResume: true,
          shouldShowOnboarding: () => true,
        }),
      ),
    ).toEqual({ kind: "onboarding" });
  });
});

describe("classifyBootRoute onboarding gate", () => {
  it("routes to onboarding when nothing arrived or resumed and onboarding is due", () => {
    const route = classifyBootRoute(inputs({ shouldShowOnboarding: () => true }));

    expect(route).toEqual({ kind: "onboarding" });
  });

  it("routes to the lobby when onboarding is not due", () => {
    const route = classifyBootRoute(inputs({ shouldShowOnboarding: () => false }));

    expect(route).toEqual({ kind: "lobby" });
  });

  it("does not consult the onboarding gate after a resume", () => {
    const shouldShowOnboarding = vi.fn(() => true);

    const route = classifyBootRoute(
      inputs({
        loadLocalGameSnapshot: () => localSnapshot,
        shouldShowOnboarding,
      }),
    );

    expect(route).toEqual({ kind: "resume-local", localSnapshot });
    expect(shouldShowOnboarding).not.toHaveBeenCalled();
  });
});

describe("preferencesIdentity", () => {
  it("defaults colour, shapes, opponent name and difficulty", () => {
    expect(
      preferencesIdentity({ displayName: "Ada", defaultOpponentName: "Master" }),
    ).toEqual({
      displayName: "Ada",
      color: PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
      opponentColor: oppositeColor(PLAYER_CONFIG[PlayerSymbol.X].defaultColor),
      playerShape: PLAYER_CONFIG[PlayerSymbol.X].defaultShape,
      opponentShape: PLAYER_CONFIG[PlayerSymbol.O].defaultShape,
      opponentName: "Master",
      aiDifficulty: AI_Difficulty.NORMAL,
    });
  });

  it("falls back to the opposite colour when the opponent colour conflicts", () => {
    const identity = preferencesIdentity({
      displayName: "Ada",
      defaultOpponentName: "Master",
      color: Color.GREEN,
      opponentColor: Color.GREEN,
    });

    expect(identity.color).toBe(Color.GREEN);
    expect(identity.opponentColor).toBe(oppositeColor(Color.GREEN));
  });

  it("keeps explicit colours, shapes, names and difficulty", () => {
    expect(
      preferencesIdentity({
        displayName: "Ada",
        defaultOpponentName: "Master",
        color: Color.GREEN,
        opponentColor: Color.YELLOW,
        playerShape: SymbolShape.STAR,
        opponentShape: SymbolShape.HEART,
        opponentName: "Rival",
        aiDifficulty: AI_Difficulty.HARD,
      }),
    ).toEqual({
      displayName: "Ada",
      color: Color.GREEN,
      opponentColor: Color.YELLOW,
      playerShape: SymbolShape.STAR,
      opponentShape: SymbolShape.HEART,
      opponentName: "Rival",
      aiDifficulty: AI_Difficulty.HARD,
    });
  });
});

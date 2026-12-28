import {
  AI_Difficulty,
  GameStatus,
  PLAYER_CONFIG,
  PlayerSymbol,
  oppositeColor,
  type AI_Difficulty as AI_DifficultyType,
  type Color,
  type SymbolShape,
} from "@/game/constants";
import type { ChallengeLink } from "@/lib/challengeLink";
import type { HostSnapshot } from "@/lib/hostSnapshot";
import type { LocalGameSnapshot } from "@/lib/localGameSnapshot";
import type { PlayLink } from "@/lib/moveLink";
import type { OnlineSession } from "@/lib/onlineSession";
import type { RoomInvite } from "@/lib/roomId";

export interface BootRouteInputs {
  search: string;
  solverReady: boolean;
  onlineAvailable: boolean;
  readRoomInvite: (search: string) => RoomInvite;
  readChallengeLink: (search: string, solverReady: boolean) => ChallengeLink;
  readPlayLink: (search: string) => PlayLink;
  readOnlineSession: () => OnlineSession | null;
  loadHostSnapshot: () => HostSnapshot | null;
  loadLocalGameSnapshot: () => LocalGameSnapshot | null;
  shouldShowOnboarding: () => boolean;
}

export type BootRoute =
  | {
      kind: "room-invite";
      roomInvite: RoomInvite;
      challengeLink: ChallengeLink;
      playLink: PlayLink;
    }
  | {
      kind: "challenge";
      roomInvite: RoomInvite;
      challengeLink: ChallengeLink;
      playLink: PlayLink;
    }
  | {
      kind: "play-link";
      roomInvite: RoomInvite;
      challengeLink: ChallengeLink;
      playLink: PlayLink;
    }
  | { kind: "resume-guest"; session: OnlineSession }
  | { kind: "resume-host"; hostSnapshot: HostSnapshot; onlineAction: "create" | "quick" }
  | { kind: "resume-local"; localSnapshot: LocalGameSnapshot }
  | { kind: "onboarding" }
  | { kind: "lobby" };

export function classifyBootRoute(inputs: BootRouteInputs): BootRoute {
  const roomInvite = inputs.readRoomInvite(inputs.search);
  const challengeLink = inputs.readChallengeLink(inputs.search, inputs.solverReady);
  const playLink = inputs.readPlayLink(inputs.search);
  if (roomInvite.present) {
    return { kind: "room-invite", roomInvite, challengeLink, playLink };
  }
  if (challengeLink.kind !== "absent") {
    return { kind: "challenge", roomInvite, challengeLink, playLink };
  }
  if (playLink.kind !== "absent") {
    return { kind: "play-link", roomInvite, challengeLink, playLink };
  }
  if (inputs.onlineAvailable) {
    const session = inputs.readOnlineSession();
    if (session?.role === "guest") {
      return { kind: "resume-guest", session };
    }
    const hostSnapshot = inputs.loadHostSnapshot();
    if (hostSnapshot && hostSnapshot.gameState.gameStatus !== GameStatus.COMPLETED) {
      const onlineAction =
        session?.role === "host" &&
        session.roomId === hostSnapshot.roomId &&
        session.onlineAction === "quick"
          ? "quick"
          : "create";
      return { kind: "resume-host", hostSnapshot, onlineAction };
    }
  }
  const localSnapshot = inputs.loadLocalGameSnapshot();
  if (localSnapshot) {
    return { kind: "resume-local", localSnapshot };
  }
  if (inputs.shouldShowOnboarding()) {
    return { kind: "onboarding" };
  }
  return { kind: "lobby" };
}

export interface PreferencesIdentityInput {
  displayName: string;
  defaultOpponentName: string;
  color?: Color;
  opponentColor?: Color;
  playerShape?: SymbolShape;
  opponentShape?: SymbolShape;
  opponentName?: string;
  aiDifficulty?: AI_DifficultyType;
}

export interface PreferencesIdentity {
  displayName: string;
  color: Color;
  opponentColor: Color;
  playerShape: SymbolShape;
  opponentShape: SymbolShape;
  opponentName: string;
  aiDifficulty: AI_DifficultyType;
}

export function preferencesIdentity(
  input: PreferencesIdentityInput,
): PreferencesIdentity {
  const color = input.color ?? PLAYER_CONFIG[PlayerSymbol.X].defaultColor;
  return {
    displayName: input.displayName,
    color,
    opponentColor:
      input.opponentColor && input.opponentColor !== color
        ? input.opponentColor
        : oppositeColor(color),
    playerShape: input.playerShape ?? PLAYER_CONFIG[PlayerSymbol.X].defaultShape,
    opponentShape: input.opponentShape ?? PLAYER_CONFIG[PlayerSymbol.O].defaultShape,
    opponentName: input.opponentName ?? input.defaultOpponentName,
    aiDifficulty: input.aiDifficulty ?? AI_Difficulty.NORMAL,
  };
}

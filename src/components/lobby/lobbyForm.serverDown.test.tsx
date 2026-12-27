// @vitest-environment jsdom

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { GameModes } from "@/game/constants";
import { fetchMatchmakingHealth } from "@/lib/matchmaking";
import { usePlayerCount } from "@/hooks/usePlayerCount";
import { roomInvite } from "@/lib/roomId";
import { LobbyForm } from "./lobbyForm";

// A configured build whose relay never answers: no poll has ever
// succeeded, so the Online tile disables with the reason instead of
// offering dead Quick/Create/Join actions.
vi.mock("@/lib/matchmaking", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/matchmaking")>()),
  MATCHMAKING_CONFIGURED: true,
  ONLINE_UNAVAILABLE: false,
  fetchMatchmakingHealth: vi.fn(),
}));

let browserOnline = true;
Object.defineProperty(navigator, "onLine", {
  configurable: true,
  get: () => browserOnline,
});

const setBrowserOnline = (next: boolean) => {
  browserOnline = next;
  window.dispatchEvent(new Event(next ? "online" : "offline"));
};

afterEach(cleanup);

beforeEach(() => {
  browserOnline = true;
  vi.mocked(fetchMatchmakingHealth).mockReset();
  vi.mocked(fetchMatchmakingHealth).mockRejectedValue(
    new Error("connect ECONNREFUSED 127.0.0.1:8787"),
  );
});

const DOWN_REASON =
"Online mode isn't available. Try again later.";
const OFFLINE_REASON =
"You're offline. Online play is paused until you reconnect.";

describe("LobbyForm opened while the device is offline", () => {
  it("keeps an invite's Join setup visible and paused with its code", async () => {
    browserOnline = false;
    render(<LobbyForm roomInvite={roomInvite("friday-game")} onStart={vi.fn()} />);

    const online = screen.getByRole("radio", { name: "Online" });
    await waitFor(() => expect(online.getAttribute("aria-disabled")).toBe("true"));

    expect(fetchMatchmakingHealth).not.toHaveBeenCalled();
    expect(screen.queryByText(DOWN_REASON)).toBeNull();
    expect(screen.getAllByText(OFFLINE_REASON).length).toBeGreaterThan(0);
    expect(
      (screen.getByRole("textbox", { name: /Room code/ }) as HTMLInputElement)
        .value,
    ).toBe("friday-game");
    expect(
      (screen.getByRole("button", { name: "Join Room" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    for (const name of ["vs Computer", "vs Friend"]) {
      expect(
        screen.getByRole("radio", { name }).getAttribute("aria-disabled"),
      ).toBeNull();
    }
  });
});

describe("LobbyForm phone friend choice while the relay is down", () => {
  it("explains why Create invite is unavailable instead of offering it", async () => {
    render(<LobbyForm onStart={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Online" }).getAttribute("aria-disabled")).toBe("true"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Play a friend" }));

    expect(screen.getByRole("button", { name: "Same device" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create invite" })).toBeNull();
    expect(screen.getByText(DOWN_REASON)).toBeTruthy();
  });

  it("keeps the generic journeys hidden behind an invite", async () => {
    render(<LobbyForm roomInvite={roomInvite("friday-game")} onStart={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Online" }).getAttribute("aria-disabled")).toBe("true"),
    );

    expect(screen.queryByRole("button", { name: "Play now" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Play a friend" })).toBeNull();
  });
});

describe("LobbyForm with an unreachable relay", () => {
  it("starts enabled while reachability is unknown", () => {
    render(<LobbyForm onStart={vi.fn()} />);

    // The first poll is still in flight: unknown reads as enabled, never
    // flickering. The failure below flips it.
    expect(
      (screen.getByRole("radio", { name: "Online" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("marks the Online tile unavailable once the relay proves unreachable", async () => {
    render(<LobbyForm onStart={vi.fn()} />);

    const online = screen.getByRole("radio", { name: "Online" });
    await waitFor(() => expect(online.getAttribute("aria-disabled")).toBe("true"));
    // Nothing nags until tapped, even after the failure lands.
    expect(screen.queryByText(DOWN_REASON)).toBeNull();

    fireEvent.click(online);
    expect(screen.getByText(DOWN_REASON)).toBeTruthy();
  });

  it("keeps an invite's Join setup paused with its code once down is proven", async () => {
    render(<LobbyForm roomInvite={roomInvite("friday-game")} onStart={vi.fn()} />);

    const online = screen.getByRole("radio", { name: "Online" });
    await waitFor(() => expect(online.getAttribute("aria-disabled")).toBe("true"));

    expect(
      (screen.getByRole("textbox", { name: /Room code/ }) as HTMLInputElement)
        .value,
    ).toBe("friday-game");
    expect(
      (screen.getByRole("button", { name: "Join Room" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.getAllByText(DOWN_REASON).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy invite link" }),
    ).toBeTruthy();
  });

  it("copies the invite link so the room stays recoverable", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<LobbyForm roomInvite={roomInvite("friday-game")} onStart={vi.fn()} />);

    await waitFor(() =>
      expect(
        screen.getByRole("radio", { name: "Online" }).getAttribute("aria-disabled"),
      ).toBe("true"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy invite link" }));

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        expect.stringContaining("room=friday-game"),
      ),
    );
    expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("re-enables the invite's Join once a retry reaches the relay", async () => {
    render(<LobbyForm roomInvite={roomInvite("friday-game")} onStart={vi.fn()} />);

    await waitFor(() =>
      expect(
        screen.getByRole("radio", { name: "Online" }).getAttribute("aria-disabled"),
      ).toBe("true"),
    );

    vi.mocked(fetchMatchmakingHealth).mockResolvedValue({
      game: "ttt",
      waiting: 1,
      matches: 0,
    });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Join Room" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    expect(
      (screen.getByRole("textbox", { name: /Room code/ }) as HTMLInputElement)
        .value,
    ).toBe("friday-game");
  });
});

describe("LobbyForm online population readout", () => {
  it("shows Quick Match demand and hides it for Create or Join", async () => {
    vi.mocked(fetchMatchmakingHealth).mockResolvedValue({
      game: "ttt",
      waiting: 2,
      matches: 1,
    });
    render(
      <LobbyForm
        onStart={vi.fn()}
        initialOnlineSetup={{ gameMode: GameModes.ONLINE, onlineAction: "quick", onlineRoomId: "" }}
      />,
    );

    expect(
      await screen.findByText("2 players are looking for a quick match"),
    ).toBeTruthy();
    expect(screen.queryByText(/players online/i)).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Create" }));
    expect(screen.queryByText(/looking for a quick match/i)).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Join" }));
    expect(screen.queryByText(/looking for a quick match/i)).toBeNull();
  });

  it("describes empty and singular Quick Match demand", async () => {
    vi.mocked(fetchMatchmakingHealth).mockResolvedValue({
      game: "ttt",
      waiting: 0,
      matches: 0,
    });
    const view = render(
      <LobbyForm
        onStart={vi.fn()}
        initialOnlineSetup={{ gameMode: GameModes.ONLINE, onlineAction: "quick", onlineRoomId: "" }}
      />,
    );
    expect(
      await screen.findByText("No one is looking for a quick match right now"),
    ).toBeTruthy();
    view.unmount();

    vi.mocked(fetchMatchmakingHealth).mockResolvedValue({
      game: "ttt",
      waiting: 1,
      matches: 0,
    });
    render(
      <LobbyForm
        onStart={vi.fn()}
        initialOnlineSetup={{ gameMode: GameModes.ONLINE, onlineAction: "quick", onlineRoomId: "" }}
      />,
    );
    expect(
      await screen.findByText("1 player is looking for a quick match"),
    ).toBeTruthy();
  });
});

describe("LobbyForm when the device goes offline", () => {
  beforeAll(async () => {
    vi.mocked(fetchMatchmakingHealth).mockResolvedValue({
      game: "ttt",
      waiting: 3,
      matches: 0,
    });
    const { unmount } = renderHook(() => usePlayerCount(true, undefined, true));
    await waitFor(() =>
      expect(vi.mocked(fetchMatchmakingHealth)).toHaveBeenCalled(),
    );
    await act(async () => {});
    unmount();
  });

  it("keeps an invite's Join setup paused without a population readout", async () => {
    vi.mocked(fetchMatchmakingHealth).mockResolvedValue({
      game: "ttt",
      waiting: 3,
      matches: 0,
    });
    render(<LobbyForm roomInvite={roomInvite("friday-game")} onStart={vi.fn()} />);

    await waitFor(() => expect(fetchMatchmakingHealth).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByText(/looking for a quick match/i)).toBeNull();
    expect(screen.queryByText(/players online/i)).toBeNull();

    act(() => setBrowserOnline(false));

    await waitFor(() =>
      expect(screen.getAllByText(OFFLINE_REASON).length).toBeGreaterThan(0),
    );
    expect(screen.queryByText(/looking for a quick match/i)).toBeNull();
    expect(screen.queryByText(/players online/i)).toBeNull();
    const online = screen.getByRole("radio", { name: "Online" });
    expect(online.getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByText(DOWN_REASON)).toBeNull();
    expect(
      (screen.getByRole("textbox", { name: /Room code/ }) as HTMLInputElement)
        .value,
    ).toBe("friday-game");
    expect(
      (screen.getByRole("button", { name: "Join Room" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("hides stale Quick Match demand when the device goes offline", async () => {
    vi.mocked(fetchMatchmakingHealth).mockResolvedValue({
      game: "ttt",
      waiting: 3,
      matches: 0,
    });
    render(
      <LobbyForm
        onStart={vi.fn()}
        initialOnlineSetup={{ gameMode: GameModes.ONLINE, onlineAction: "quick", onlineRoomId: "" }}
      />,
    );

    expect(
      await screen.findByText("3 players are looking for a quick match"),
    ).toBeTruthy();

    act(() => setBrowserOnline(false));

    await waitFor(() =>
      expect(screen.queryByText(/looking for a quick match/i)).toBeNull(),
    );
  });

  it("blocks a dispatched submit while offline", async () => {
    browserOnline = false;
    const onStart = vi.fn();
    const { container } = render(
      <LobbyForm roomInvite={roomInvite("friday-game")} onStart={onStart} />,
    );

    await waitFor(() =>
      expect(screen.getAllByText(OFFLINE_REASON).length).toBeGreaterThan(0),
    );
    const form = container.querySelector("form");
    if (!form) throw new Error("lobby form not rendered");
    fireEvent.submit(form);
    expect(onStart).not.toHaveBeenCalled();
  });

  it("submits the original Join payload once the device is back online", async () => {
    vi.mocked(fetchMatchmakingHealth).mockResolvedValue({
      game: "ttt",
      waiting: 2,
      matches: 0,
    });
    browserOnline = false;
    const onStart = vi.fn();
    const { container } = render(
      <LobbyForm roomInvite={roomInvite("friday-game")} onStart={onStart} />,
    );

    await waitFor(() =>
      expect(screen.getAllByText(OFFLINE_REASON).length).toBeGreaterThan(0),
    );
    const form = container.querySelector("form");
    if (!form) throw new Error("lobby form not rendered");
    fireEvent.submit(form);
    expect(onStart).not.toHaveBeenCalled();

    act(() => setBrowserOnline(true));

    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Join Room" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    expect(screen.queryByText(/looking for a quick match/i)).toBeNull();
    expect(screen.queryByText(/players online/i)).toBeNull();
    fireEvent.submit(form);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.ONLINE,
        onlineAction: "join",
        onlineRoomId: "friday-game",
      }),
    );
  });
});

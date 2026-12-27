"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PlayLinkOffer } from "./playLinkOffer";
import { encodeMoveLink, type MoveLink } from "@/lib/moveLink";
import { GameVariants, PlayerSymbol } from "@/game/constants";
import type { Move } from "@/game/logic";
import { setLocale } from "@/i18n/language";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const place = (to: number): Move => ({ from: null, to });

const SHARED_MOVES: Move[] = [
  place(0),
  place(4),
  place(8),
  place(2),
  place(6),
];

const SHARED_CODE = encodeMoveLink(GameVariants.VANISH, SHARED_MOVES);

const openAt = (search: string) => {
  window.history.replaceState({}, "", `/${search}`);
};

const lastPlayLink = (onPlay: ReturnType<typeof vi.fn>): MoveLink =>
  onPlay.mock.calls[0][0] as MoveLink;

describe("PlayLinkOffer", () => {
  afterEach(() => {
    cleanup();
    setLocale("en");
    window.history.replaceState({}, "", "/");
  });

  it("renders nothing when no play param is present", () => {
    openAt("?room=abc&puzzle=ignored");
    const { container } = render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });

  it("offers the shared game with one clear action", () => {
    openAt(`?play=${SHARED_CODE}`);
    render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText("Shared game")).toBeTruthy();
    expect(screen.getByText(/Vanish/)).toBeTruthy();
    expect(screen.getByText(/O is to move/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Continue this game" }),
    ).toBeTruthy();
  });

  it("names the side to move for either parity of the move list", () => {
    openAt(`?play=${encodeMoveLink(GameVariants.VANISH, SHARED_MOVES.slice(0, 4))}`);
    render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText(/X is to move/)).toBeTruthy();
  });

  it("hands the decoded link to onPlay so the game starts from the shared moves", () => {
    const onPlay = vi.fn();
    openAt(`?play=${SHARED_CODE}`);
    render(<PlayLinkOffer onPlay={onPlay} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Continue this game" }),
    );

    expect(onPlay).toHaveBeenCalledTimes(1);
    const link = lastPlayLink(onPlay);
    expect(link.variant).toBe(GameVariants.VANISH);
    expect(link.moves).toEqual(SHARED_MOVES);
    expect(link.state.currentPlayer).toBe(PlayerSymbol.O);
    expect(link.state.moveCount).toBe(SHARED_MOVES.length);
    expect(link.state.board[0]).toBe(PlayerSymbol.X);
    expect(link.state.board[4]).toBe(PlayerSymbol.O);
    expect(link.state.board[6]).toBe(PlayerSymbol.X);
  });

  it("keeps other params working next to a valid play link", () => {
    const onPlay = vi.fn();
    openAt(`?room=roomcode123&play=${SHARED_CODE}&x=1`);
    render(<PlayLinkOffer onPlay={onPlay} />);
    expect(screen.getByText("Shared game")).toBeTruthy();
  });

  it("shows a calm note and no action for an invalid code", () => {
    const onPlay = vi.fn();
    openAt("?play=not-a-real-code");
    render(<PlayLinkOffer onPlay={onPlay} />);

    expect(screen.getByText(/game link isn't valid/i)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Continue this game" }),
    ).toBeNull();
    expect(onPlay).not.toHaveBeenCalled();
  });

  it("treats a truncated code as invalid without throwing", () => {
    openAt(`?play=${SHARED_CODE.slice(0, -1)}`);
    render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText(/game link isn't valid/i)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Continue this game" }),
    ).toBeNull();
  });

  it("follows the active locale for the offer and the invalid-code note", () => {
    setLocale("es");
    openAt(`?play=${SHARED_CODE}`);
    const { unmount } = render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText("Partida compartida")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Continuar la partida" }),
    ).toBeTruthy();
    unmount();

    openAt("?play=not-a-real-code");
    render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText(/enlace de partida no es válido/i)).toBeTruthy();
    expect(screen.getByText(/funciona con normalidad/)).toBeTruthy();
  });
});

import { describe, expect, it } from "vitest";
import {
  MAX_TOURNAMENT_SEATS,
  MIN_TOURNAMENT_SEATS,
  TOURNAMENT_MATCH_IDS,
  bracketMatches,
  champion,
  createTournament,
  isTournamentComplete,
  nextMatch,
  playableMatches,
  recordMatchResult,
  resetTournament,
  type Tournament,
  type TournamentMatch,
  type TournamentSeat,
} from "./tournament";

const make = (...names: string[]): Tournament => {
  const tournament = createTournament(names);
  if (!tournament) throw new Error(`expected ${names.join(", ")} to form a tournament`);
  return tournament;
};

const seat = (tournament: Tournament, index: number): TournamentSeat => {
  const found = tournament.seats[index];
  if (!found) throw new Error(`missing seat ${index}`);
  return found;
};

const match = (tournament: Tournament, id: string): TournamentMatch => {
  const found = bracketMatches(tournament).find((candidate) => candidate.id === id);
  if (!found) throw new Error(`missing match ${id}`);
  return found;
};

const record = (tournament: Tournament, matchId: string, seatIndex: number): Tournament => {
  const next = recordMatchResult(tournament, matchId, seat(tournament, seatIndex).id);
  if (!next) throw new Error(`expected ${matchId} to accept seat ${seatIndex}`);
  return next;
};

const { semifinal1, semifinal2, final } = TOURNAMENT_MATCH_IDS;

describe("tournament", () => {
  it("builds a four-seat bracket in fixed seat order", () => {
    const tournament = make(" Ana ", "Ben", "Cyd", "Dee");
    expect(tournament.seats.map((entry) => entry.name)).toEqual([
      "Ana",
      "Ben",
      "Cyd",
      "Dee",
    ]);
    expect(tournament.seats.map((entry) => entry.id)).toEqual([
      "seat-1",
      "seat-2",
      "seat-3",
      "seat-4",
    ]);
    expect(bracketMatches(tournament).map((entry) => entry.id)).toEqual([
      semifinal1,
      semifinal2,
      final,
    ]);
    expect(match(tournament, semifinal1).seatIds).toEqual(["seat-1", "seat-2"]);
    expect(match(tournament, semifinal2).seatIds).toEqual(["seat-3", "seat-4"]);
    expect(match(tournament, final).seatIds).toEqual([null, null]);
    expect(playableMatches(tournament).map((entry) => entry.id)).toEqual([
      semifinal1,
      semifinal2,
    ]);
    expect(nextMatch(tournament)?.id).toBe(semifinal1);
    expect(champion(tournament)).toBeNull();
    expect(isTournamentComplete(tournament)).toBe(false);
  });

  it("accepts two to four unique non-blank seats and nothing else", () => {
    expect([MIN_TOURNAMENT_SEATS, MAX_TOURNAMENT_SEATS]).toEqual([2, 4]);
    expect(createTournament([])).toBeNull();
    expect(createTournament(["Ana"])).toBeNull();
    expect(createTournament(["Ana", "Ben", "Cyd", "Dee", "Eve"])).toBeNull();
    expect(createTournament(["Ana", "   "])).toBeNull();
    expect(createTournament(["Ana", "Ana"])).toBeNull();
    expect(createTournament(["Ana", " Ana "])).toBeNull();
    expect(createTournament(["Ana", "Ben"])).not.toBeNull();
    expect(createTournament(["Ana", "Ben", "Cyd"])).not.toBeNull();
    expect(createTournament(["Ana", "Ben", "Cyd", "Dee"])).not.toBeNull();
  });

  it("plays a two-seat tournament as a single final", () => {
    const tournament = make("Ana", "Ben");
    expect(bracketMatches(tournament).map((entry) => entry.id)).toEqual([final]);
    expect(match(tournament, final).seatIds).toEqual(["seat-1", "seat-2"]);
    expect(playableMatches(tournament).map((entry) => entry.id)).toEqual([final]);
    const done = record(tournament, final, 1);
    expect(champion(done)).toEqual({ id: "seat-2", name: "Ben" });
    expect(isTournamentComplete(done)).toBe(true);
  });

  it("gives a third seat a bye straight into the final", () => {
    const tournament = make("Ana", "Ben", "Cyd");
    expect(bracketMatches(tournament).map((entry) => entry.id)).toEqual([
      semifinal1,
      final,
    ]);
    expect(match(tournament, semifinal1).seatIds).toEqual(["seat-1", "seat-2"]);
    expect(match(tournament, final).seatIds).toEqual([null, "seat-3"]);
    expect(playableMatches(tournament).map((entry) => entry.id)).toEqual([semifinal1]);
    expect(recordMatchResult(tournament, final, "seat-3")).toBeNull();
    expect(recordMatchResult(tournament, semifinal2, "seat-3")).toBeNull();
    const afterSemifinal = record(tournament, semifinal1, 1);
    expect(match(afterSemifinal, final).seatIds).toEqual(["seat-2", "seat-3"]);
    expect(playableMatches(afterSemifinal).map((entry) => entry.id)).toEqual([final]);
    expect(champion(afterSemifinal)).toBeNull();
    const done = record(afterSemifinal, final, 2);
    expect(champion(done)).toEqual({ id: "seat-3", name: "Cyd" });
  });

  it("advances semifinal winners into the final", () => {
    const tournament = make("Ana", "Ben", "Cyd", "Dee");
    const afterFirst = record(tournament, semifinal1, 0);
    expect(match(afterFirst, final).seatIds).toEqual(["seat-1", null]);
    expect(playableMatches(afterFirst).map((entry) => entry.id)).toEqual([semifinal2]);
    const afterSecond = record(afterFirst, semifinal2, 3);
    expect(match(afterSecond, final).seatIds).toEqual(["seat-1", "seat-4"]);
    expect(playableMatches(afterSecond).map((entry) => entry.id)).toEqual([final]);
    expect(champion(afterSecond)).toBeNull();
    const done = record(afterSecond, final, 3);
    expect(champion(done)).toEqual({ id: "seat-4", name: "Dee" });
    expect(isTournamentComplete(done)).toBe(true);
  });

  it("keeps semifinals ahead of the final they feed", () => {
    const tournament = make("Ana", "Ben", "Cyd", "Dee");
    const afterSecond = record(tournament, semifinal2, 2);
    expect(playableMatches(afterSecond).map((entry) => entry.id)).toEqual([
      semifinal1,
    ]);
    expect(nextMatch(afterSecond)?.id).toBe(semifinal1);
    const afterFirst = record(afterSecond, semifinal1, 1);
    expect(playableMatches(afterFirst).map((entry) => entry.id)).toEqual([final]);
    expect(nextMatch(afterFirst)?.id).toBe(final);
  });

  it("rejects unknown matches, non-participants and repeated results", () => {
    const tournament = make("Ana", "Ben", "Cyd", "Dee");
    expect(recordMatchResult(tournament, "quarterfinal", "seat-1")).toBeNull();
    expect(recordMatchResult(tournament, semifinal1, "seat-3")).toBeNull();
    expect(recordMatchResult(tournament, semifinal1, "seat-99")).toBeNull();
    const afterFirst = record(tournament, semifinal1, 0);
    expect(recordMatchResult(afterFirst, semifinal1, "seat-2")).toBeNull();
    expect(recordMatchResult(afterFirst, final, "seat-1")).toBeNull();
  });

  it("returns a new bracket instead of mutating the recorded one", () => {
    const tournament = make("Ana", "Ben", "Cyd", "Dee");
    const snapshot = JSON.stringify(tournament);
    record(tournament, semifinal1, 0);
    expect(JSON.stringify(tournament)).toBe(snapshot);
    expect(tournament.results).toEqual({});
  });

  it("resets to a fresh bracket with the same seats", () => {
    const tournament = make("Ana", "Ben", "Cyd", "Dee");
    const done = record(
      record(record(tournament, semifinal1, 0), semifinal2, 2),
      final,
      0,
    );
    expect(champion(done)).not.toBeNull();
    const fresh = resetTournament(done);
    expect(fresh.seats).toEqual(done.seats);
    expect(fresh.results).toEqual({});
    expect(champion(fresh)).toBeNull();
    expect(isTournamentComplete(fresh)).toBe(false);
    expect(playableMatches(fresh).map((entry) => entry.id)).toEqual([
      semifinal1,
      semifinal2,
    ]);
  });

  it("lets every seat reach the champion spot through legal play", () => {
    for (const index of [0, 1, 2, 3]) {
      const seeded = make("Ana", "Ben", "Cyd", "Dee");
      const afterFirst = record(
        seeded,
        semifinal1,
        index === 0 || index === 1 ? index : 0,
      );
      const afterSecond = record(
        afterFirst,
        semifinal2,
        index === 2 || index === 3 ? index : 2,
      );
      const done = record(afterSecond, final, index);
      expect(champion(done)?.id).toBe(`seat-${index + 1}`);
    }
  });
});

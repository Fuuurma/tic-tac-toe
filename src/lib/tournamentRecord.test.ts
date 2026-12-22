import { describe, expect, it } from "vitest";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import {
  loadTournamentRecord,
  recordTournamentResult,
  resetTournamentRecord,
  startTournament,
  type TournamentRecord,
} from "./tournamentRecord";

const memoryStorage = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
};

const GUEST = "guest:tournament-test";
const KEY = `tic-tac-toe:tournament:${GUEST}`;
const empty: TournamentRecord = { tournament: null, lastChampion: null };

const guestStorage = (guestId = GUEST): Storage => {
  const storage = memoryStorage();
  storage.setItem(IDENTITY_STORAGE_KEYS.guestId, guestId);
  return storage;
};

describe("tournamentRecord", () => {
  it("reads as no tournament when nothing is stored", () => {
    expect(loadTournamentRecord(guestStorage())).toEqual(empty);
  });

  it("round-trips a bracket in progress", () => {
    const storage = guestStorage();
    expect(
      startTournament([" Ana ", "Ben", "Cyd", "Dee"], storage),
    ).not.toBeNull();
    recordTournamentResult("semifinal-2", "seat-4", storage);
    const last = recordTournamentResult("semifinal-1", "seat-1", storage);
    const loaded = loadTournamentRecord(storage);
    expect(loaded).toEqual(last);
    expect(loaded.lastChampion).toBeNull();
    expect(loaded.tournament?.seats.map((seat) => seat.name)).toEqual([
      "Ana",
      "Ben",
      "Cyd",
      "Dee",
    ]);
    expect(loaded.tournament?.results).toEqual({
      "semifinal-1": "seat-1",
      "semifinal-2": "seat-4",
    });
  });

  it("keeps a completed tournament's champion across reloads until reset", () => {
    const storage = guestStorage();
    startTournament(["Ana", "Ben"], storage);
    const done = recordTournamentResult("final", "seat-2", storage);
    expect(done.lastChampion).toEqual({ id: "seat-2", name: "Ben" });
    expect(loadTournamentRecord(storage).lastChampion).toEqual({
      id: "seat-2",
      name: "Ben",
    });
    expect(loadTournamentRecord(storage).lastChampion).toEqual({
      id: "seat-2",
      name: "Ben",
    });
    const reset = resetTournamentRecord(storage);
    expect(reset.lastChampion).toBeNull();
    expect(reset.tournament?.seats.map((seat) => seat.name)).toEqual([
      "Ana",
      "Ben",
    ]);
    const loaded = loadTournamentRecord(storage);
    expect(loaded.lastChampion).toBeNull();
    expect(loaded.tournament?.results).toEqual({});
    expect(loaded.tournament?.seats.map((seat) => seat.name)).toEqual([
      "Ana",
      "Ben",
    ]);
  });

  it("clears the last champion when a new tournament starts", () => {
    const storage = guestStorage();
    startTournament(["Ana", "Ben"], storage);
    recordTournamentResult("final", "seat-1", storage);
    startTournament(["Cyd", "Dee", "Eve"], storage);
    const loaded = loadTournamentRecord(storage);
    expect(loaded.lastChampion).toBeNull();
    expect(loaded.tournament?.seats.map((seat) => seat.name)).toEqual([
      "Cyd",
      "Dee",
      "Eve",
    ]);
  });

  it("reads corrupt or inconsistent storage as no tournament", () => {
    const storage = guestStorage();
    const completed = (lastChampion: unknown) =>
      JSON.stringify({
        seats: ["Ana", "Ben"],
        results: { final: "seat-1" },
        lastChampion,
      });
    const corrupt = [
      "not json",
      "[]",
      "42",
      "null",
      "{}",
      JSON.stringify({ seats: ["Ana"], results: {}, lastChampion: null }),
      JSON.stringify({ seats: ["Ana", "Ana"], results: {}, lastChampion: null }),
      JSON.stringify({ seats: ["Ana", 7], results: {}, lastChampion: null }),
      JSON.stringify({ seats: ["Ana", "Ben"], results: [], lastChampion: null }),
      JSON.stringify({
        seats: ["Ana", "Ben"],
        results: { "semifinal-1": "seat-1" },
        lastChampion: null,
      }),
      JSON.stringify({
        seats: ["Ana", "Ben"],
        results: { final: "seat-9" },
        lastChampion: null,
      }),
      completed({ id: "seat-2", name: "Ben" }),
      completed("seat-1"),
      completed({ id: "", name: "Ana" }),
      JSON.stringify({
        seats: ["Ana", "Ben"],
        results: {},
        lastChampion: { id: "seat-1", name: "Ana" },
      }),
    ];
    for (const raw of corrupt) {
      storage.setItem(KEY, raw);
      expect(loadTournamentRecord(storage)).toEqual(empty);
    }
  });

  it("re-derives a missing champion from a completed bracket", () => {
    const storage = guestStorage();
    storage.setItem(
      KEY,
      JSON.stringify({ seats: ["Ana", "Ben"], results: { final: "seat-2" } }),
    );
    const loaded = loadTournamentRecord(storage);
    expect(loaded.lastChampion).toEqual({ id: "seat-2", name: "Ben" });
    expect(loaded.tournament?.results).toEqual({ final: "seat-2" });
  });

  it("keeps each guest's tournament separate", () => {
    const storage = guestStorage();
    startTournament(["Ana", "Ben"], storage);
    recordTournamentResult("final", "seat-2", storage);
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:other");
    expect(loadTournamentRecord(storage)).toEqual(empty);
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
    expect(loadTournamentRecord(storage).lastChampion).toEqual({
      id: "seat-2",
      name: "Ben",
    });
  });

  it("works without storage", () => {
    expect(loadTournamentRecord(null)).toEqual(empty);
    expect(startTournament(["Ana", "Ben"], null)?.tournament?.seats).toHaveLength(
      2,
    );
    expect(recordTournamentResult("final", "seat-1", null)).toEqual(empty);
    expect(resetTournamentRecord(null)).toEqual(empty);
  });

  it("ignores results the bracket cannot accept", () => {
    const storage = guestStorage();
    const started = startTournament(["Ana", "Ben", "Cyd", "Dee"], storage);
    expect(recordTournamentResult("final", "seat-1", storage)).toEqual(started);
    expect(loadTournamentRecord(storage)).toEqual(started);
    recordTournamentResult("semifinal-1", "seat-2", storage);
    expect(loadTournamentRecord(storage).tournament?.results).toEqual({
      "semifinal-1": "seat-2",
    });
  });

  it("does not start a tournament with invalid seats", () => {
    const storage = guestStorage();
    expect(startTournament(["Ana", "Ana"], storage)).toBeNull();
    expect(startTournament(["Ana"], storage)).toBeNull();
    expect(loadTournamentRecord(storage)).toEqual(empty);
  });

  it("survives a storage that throws", () => {
    const storage: Storage = {
      ...memoryStorage(),
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(loadTournamentRecord(storage)).toEqual(empty);
    expect(() => startTournament(["Ana", "Ben"], storage)).not.toThrow();
    expect(() => recordTournamentResult("final", "seat-1", storage)).not.toThrow();
    expect(() => resetTournamentRecord(storage)).not.toThrow();
  });
});

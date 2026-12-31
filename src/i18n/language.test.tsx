// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WelcomeStep } from "@/components/onboarding/welcomeStep";
import { en, type StringKey } from "./en";
import { es } from "./es";
import { getLocale, initLocale, loadLanguage, setLocale, t } from "./language";
import { shouldShowOnboarding } from "@/lib/onboarding";

afterEach(() => {
  setLocale("en");
  vi.unstubAllGlobals();
});

describe("dictionaries", () => {
  it("covers every English key in Spanish", () => {
    const missing = (Object.keys(en) as StringKey[]).filter((k) => !(k in es));
    expect(missing).toEqual([]);
  });

  it("keeps every placeholder the English source declares", () => {
    const varsOf = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const mismatched = (Object.keys(en) as StringKey[]).filter(
      (k) => varsOf(en[k]).join(",") !== varsOf(es[k]).join(","),
    );
    expect(mismatched).toEqual([]);
  });
});

describe("translator", () => {
  it("renders English by default", () => {
    expect(t("lobby.start")).toBe("Start Game");
  });

  it("renders Spanish after switching", () => {
    setLocale("es");
    expect(t("lobby.start")).toBe("Empezar");
  });

  it("interpolates named variables", () => {
    setLocale("es");
    expect(t("game.winsHeadline", { name: "Luz" })).toBe("¡Luz gana!");
  });
});

describe("locale state", () => {
  it("reports the switch", () => {
    expect(getLocale()).toBe("en");
    setLocale("es");
    expect(getLocale()).toBe("es");
  });

  it("persists the choice under its own key", () => {
    window.localStorage.clear();
    setLocale("es");
    expect(loadLanguage()).toBe("es");
  });

  it("does not end a first run by itself", () => {
    window.localStorage.clear();
    setLocale("es");
    expect(shouldShowOnboarding()).toBe(true);
  });

  it("sets the document language", () => {
    setLocale("es");
    expect(document.documentElement.lang).toBe("es");
  });

  it("detects a Spanish browser when nothing is saved", () => {
    window.localStorage.clear();
    vi.stubGlobal("navigator", { language: "es-ES" });
    expect(initLocale()).toBe("es");
    expect(getLocale()).toBe("es");
  });

  it("keeps English for other browsers when nothing is saved", () => {
    window.localStorage.clear();
    vi.stubGlobal("navigator", { language: "en-US" });
    expect(initLocale()).toBe("en");
  });
});

describe("live switch", () => {
  it("re-renders the welcome step in Spanish and back", () => {
    window.localStorage.clear();
    setLocale("en");
    render(<WelcomeStep onStart={() => {}} onSkip={() => {}} />);
    expect(screen.getByText("Your oldest mark vanishes.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Español" }));
    expect(screen.getByText("Tu marca más antigua desaparece.")).toBeTruthy();
    expect(screen.queryByText("Your oldest mark vanishes.")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByText("Your oldest mark vanishes.")).toBeTruthy();
  });
});

describe("deferred dictionaries", () => {
  const freshLocaleModules = async () => {
    vi.resetModules();
    const language = await import("./language");
    const dictionary = await import("./dictionary");
    return { language, dictionary };
  };

  it("boots Spanish on English templates, then publishes Spanish strings", async () => {
    const { language, dictionary } = await freshLocaleModules();
    window.localStorage.clear();
    window.localStorage.setItem(language.LANGUAGE_STORAGE_KEY, "es");
    let notifications = 0;
    dictionary.subscribeLocale(() => {
      notifications += 1;
    });

    expect(language.initLocale()).toBe("es");
    expect(language.t("lobby.start")).toBe("Start Game");
    expect(language.t("game.winsHeadline", { name: "Luz" })).toBe("Luz wins!");

    await dictionary.loadDictionary("es");
    expect(language.t("lobby.start")).toBe("Empezar");
    expect(language.t("game.winsHeadline", { name: "Luz" })).toBe("¡Luz gana!");
    expect(notifications).toBe(2);
  });

  it("never loads Spanish for an English boot", async () => {
    const { language, dictionary } = await freshLocaleModules();
    const esLoader = vi.spyOn(dictionary.dictionaryLoaders, "es");
    window.localStorage.clear();
    vi.stubGlobal("navigator", { language: "en-US" });

    expect(language.initLocale()).toBe("en");
    await dictionary.loadDictionary("en");
    expect(esLoader).not.toHaveBeenCalled();
    expect(dictionary.translate("es", "lobby.start")).toBe("Start Game");
  });

  it("loads the target dictionary when the language is switched", async () => {
    const { language, dictionary } = await freshLocaleModules();
    window.localStorage.clear();

    language.setLocale("es");
    expect(language.getLocale()).toBe("es");
    expect(language.t("lobby.start")).toBe("Start Game");

    await dictionary.loadDictionary("es");
    expect(language.t("lobby.start")).toBe("Empezar");

    language.setLocale("en");
    expect(language.t("lobby.start")).toBe("Start Game");
  });
});

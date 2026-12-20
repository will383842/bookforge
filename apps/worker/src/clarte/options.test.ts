/** L'option `chaine` traverse la base : relue par `optionsFromBook`, absente sinon (4a.4-B). */
import { describe, expect, it } from "vitest";
import { optionsFromBook } from "../run";

const livre = (launchBrief?: unknown) => ({
  title: "Livre",
  subtitle: null,
  targetWords: 20_000,
  audience: "grand-public",
  sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
  brand: "aucune",
  brandMentions: null,
  locales: ["fr"],
  formats: ["ebook"],
  forcedChapters: 3,
  checkpointToc: false,
  coverMode: null,
  mold: { key: "essai" },
  ...(launchBrief === undefined ? {} : { launchBrief }),
});

describe("optionsFromBook et la chaîne", () => {
  it("lit launchBrief.chaine", () => {
    expect(optionsFromBook(livre({ version: 1, chaine: "clarte-1" })).chaine).toBe("clarte-1");
  });

  it("launchBrief nul, absent ou sans la clé : la clé n'existe pas dans l'objet", () => {
    for (const brief of [undefined, null, { version: 1 }, "n'importe quoi", { chaine: "autre" }]) {
      const options = optionsFromBook(livre(brief));
      expect("chaine" in options).toBe(false);
    }
  });
});

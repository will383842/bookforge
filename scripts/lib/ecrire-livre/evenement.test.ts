/**
 * Lecture du fichier d'événement GitHub et contrôle du passage par l'exécution EN COURS
 * (PR 48, second passage, points 4 et 6). Aucun réseau, aucune base.
 */
import { describe, expect, it } from "vitest";
import { controlerExecution, lireDebutMs, lireEvenement, lireReprise } from "./index";

const BOT = "github-actions[bot]";
const lire = (contenu: string) => () => contenu;
const evenement = (inputs: unknown) => JSON.stringify({ inputs });

describe("lireEvenement", () => {
  it("lit commande et passage dans le fichier d'événement", () => {
    const r = lireEvenement(
      { GITHUB_EVENT_PATH: "/x" },
      lire(evenement({ commande: "{}", passage: "2" })),
    );
    expect(r).toEqual({ commande: "{}", passage: "2" });
  });

  it("passage absent ou pas un texte : vide ; commande pas un texte : vide", () => {
    expect(lireEvenement({ GITHUB_EVENT_PATH: "/x" }, lire(evenement({ commande: 3 })))).toEqual({
      commande: "",
      passage: "",
    });
  });

  it("fichier illisible, absent ou invalide : tout est vide, sans lever d'erreur", () => {
    expect(lireEvenement({ GITHUB_EVENT_PATH: "/x" }, lire("pas du json"))).toEqual({
      commande: "",
      passage: "",
    });
    expect(
      lireEvenement({ GITHUB_EVENT_PATH: "/x" }, () => {
        throw new Error("ENOENT");
      }),
    ).toEqual({ commande: "", passage: "" });
    expect(lireEvenement({}, lire(evenement({ commande: "{}" })))).toEqual({
      commande: "",
      passage: "",
    });
  });

  it("n'utilise JAMAIS une sortie de la première tâche (variable PASSAGE) pour le numéro du passage", () => {
    const r = lireEvenement(
      { GITHUB_EVENT_PATH: "/x", PASSAGE: "5" },
      lire(evenement({ commande: "{}", passage: "" })),
    );
    expect(r.passage).toBe("");
  });
});

describe("controlerExecution : l'acteur et la tentative de l'exécution EN COURS", () => {
  it("premier passage : libre, même en relance", () => {
    expect(
      controlerExecution(1, { GITHUB_ACTOR: "une-personne", GITHUB_RUN_ATTEMPT: "2" }),
    ).toEqual({
      ok: true,
    });
  });

  it("relais accepté seulement par le bot à la première tentative", () => {
    expect(controlerExecution(2, { GITHUB_ACTOR: BOT, GITHUB_RUN_ATTEMPT: "1" })).toEqual({
      ok: true,
    });
  });

  it("relance partielle (tentative 2) d'un relais : refusée, même si la première tâche a réussi", () => {
    expect(controlerExecution(2, { GITHUB_ACTOR: BOT, GITHUB_RUN_ATTEMPT: "2" }).ok).toBe(false);
    expect(
      controlerExecution(3, { GITHUB_ACTOR: "une-personne", GITHUB_RUN_ATTEMPT: "1" }).ok,
    ).toBe(false);
    expect(controlerExecution(2, {}).ok).toBe(false);
  });
});

describe("lireDebutMs : l'heure de départ vient de GitHub, sans repli muet", () => {
  it("lit un nombre de millisecondes", () => {
    expect(lireDebutMs({ DEBUT_MS: "1766200000000" })).toEqual({
      ok: true,
      debutMs: 1766200000000,
    });
  });

  it("absent, vide ou illisible : une ERREUR, jamais l'heure actuelle", () => {
    for (const v of [undefined, "", "abc", "12abc", "-5", "0", "1e12", "1.5"]) {
      const r = lireDebutMs({ DEBUT_MS: v });
      expect(r.ok, `valeur ${String(v)}`).toBe(false);
    }
  });
});

describe("ce que « reprendre » transmet à l'écriture (3.2-b)", () => {
  it("absent : livre tout neuf ; présent et conforme : repris tel quel", () => {
    expect(lireReprise({})).toEqual({ ok: true, derniere: null, commitLivre: null });
    const nom = "sauvegarde-livre-essai-2026-12-19T100000-p1.tar.gz";
    expect(lireReprise({ REPRISE: nom, COMMIT_LIVRE: "a".repeat(40) })).toEqual({
      ok: true,
      derniere: nom,
      commitLivre: "a".repeat(40),
    });
    expect(lireReprise({ REPRISE: "finale-x.tar.gz" }).ok).toBe(true);
  });

  it("une valeur piégée est refusée, jamais corrigée", () => {
    for (const nom of ["$(id).tar.gz", "../sauvegarde-x.tar.gz", "sauvegarde-x.tar.gz; ls", "x"]) {
      expect(lireReprise({ REPRISE: nom }).ok).toBe(false);
    }
    expect(lireReprise({ COMMIT_LIVRE: "abc" }).ok).toBe(false);
    expect(lireReprise({ COMMIT_LIVRE: `${"a".repeat(39)}$` }).ok).toBe(false);
  });
});

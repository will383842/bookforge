/**
 * `bookforge corbeille` — la surface de la suppression douce (docs/18 §4).
 *
 * La mécanique vit dans `@bookforge/db` et y est testée contre une vraie base. Ce fichier
 * ne teste que ce qui appartient au CLI, et qui est exactement ce dont dépend la sécurité
 * de l'opération : **la confirmation ne s'invente pas**.
 *
 * La purge efface définitivement des livres, des verdicts et des fichiers. Elle est ici et
 * non dans le Studio pour une raison assumée : l'irréversible se tape, il ne se clique pas.
 */

import { describe, expect, it } from "vitest";
import { runCorbeilleList, runPurge } from "./corbeille";

const LIVRES = [
  { id: "livre-a", title: "Un essai abandonné", deletedAt: new Date("2026-08-01T09:00:00.000Z") },
  { id: "livre-b", title: "Un doublon", deletedAt: new Date("2026-08-05T09:00:00.000Z") },
];

function deps(
  overrides: Partial<Parameters<typeof runPurge>[0]> = {},
): Parameters<typeof runPurge>[0] {
  return {
    lister: async () => LIVRES,
    purger: async () => ({
      livres: LIVRES.map((livre) => ({ id: livre.id, title: livre.title })),
      sauvegardeId: "2026-08-07T120000",
      dossiers: [],
    }),
    ...overrides,
  } as Parameters<typeof runPurge>[0];
}

describe("bookforge corbeille — inventaire", () => {
  it("liste ce qui est à la corbeille, sans rien détruire", async () => {
    const rapport = await runCorbeilleList({ lister: async () => LIVRES });
    expect(rapport.livres).toHaveLength(2);
    expect(rapport.livres[0]?.title).toBe("Un essai abandonné");
  });

  it("une corbeille vide le DIT au lieu de rendre une liste muette", async () => {
    const rapport = await runCorbeilleList({ lister: async () => [] });
    expect(rapport.livres).toEqual([]);
    expect(rapport.vide).toBe(true);
  });
});

describe("bookforge corbeille --vider — la confirmation", () => {
  it("REFUSE sans --yes, et n'appelle même pas la purge", async () => {
    let appels = 0;
    const rapport = await runPurge(
      deps({
        purger: async () => {
          appels += 1;
          return { livres: [], dossiers: [] };
        },
      }),
      { confirmed: false },
    );

    expect(rapport.ok).toBe(false);
    expect(rapport.detail).toMatch(/--yes|confirm/i);
    // Le drapeau absent doit arrêter la commande AVANT le moindre effet — y compris avant
    // la sauvegarde préalable, qui dure des minutes.
    expect(appels).toBe(0);
  });

  it("annonce ce qui VA être détruit avant de le détruire", async () => {
    // Un « Purge effectuée » sans dire quoi laisse l'utilisateur sans recours : c'est
    // précisément le moment où il doit pouvoir constater qu'il s'est trompé de livre.
    const rapport = await runPurge(deps(), { confirmed: true });
    expect(rapport.ok).toBe(true);
    expect(rapport.livres.map((livre) => livre.title)).toEqual([
      "Un essai abandonné",
      "Un doublon",
    ]);
    expect(rapport.sauvegardeId).toBe("2026-08-07T120000");
  });

  it("une corbeille vide n'est pas un échec", async () => {
    const rapport = await runPurge(
      deps({ lister: async () => [], purger: async () => ({ livres: [], dossiers: [] }) }),
      { confirmed: true },
    );
    expect(rapport.ok).toBe(true);
    expect(rapport.livres).toEqual([]);
  });

  it("l'échec de la sauvegarde préalable fait ÉCHOUER la commande, sans ambiguïté", async () => {
    const rapport = await runPurge(
      deps({
        purger: async () => {
          throw new Error("Purge annulée : la sauvegarde préalable a échoué");
        },
      }),
      { confirmed: true },
    );
    expect(rapport.ok).toBe(false);
    expect(rapport.detail).toMatch(/sauvegarde/i);
  });
});

/**
 * 3.8k (D-178) — les trois seuls gestes encore permis sur un ancien livre : arrêter, mettre en
 * pause, restaurer. « Reprendre » relance une dépense : il reste refusé.
 */
import { describe, expect, it, vi } from "vitest";
import { MESSAGE_LECTURE_SEULE } from "./local";
import { commanderUnRunAncien, restaurerUnAncienLivre, type DepotGestes } from "./gestes-anciens";

function depot(statut: string | null, extra: Partial<DepotGestes> = {}): DepotGestes {
  return {
    lireRun: vi.fn(async () =>
      statut === null ? null : { id: "r1", bookId: "b1", status: statut },
    ),
    poserCommande: vi.fn(async () => "c1"),
    restaurer: vi.fn(async () => undefined),
    ...extra,
  };
}

describe("commanderUnRunAncien", () => {
  it("arrête une écriture en cours : pose cancel-run", async () => {
    const d = depot("running");
    const r = await commanderUnRunAncien(d, { runId: "r1", geste: "arret" });
    expect(r.erreur).toBeUndefined();
    expect(r.message).toMatch(/arrêt/i);
    expect(d.poserCommande).toHaveBeenCalledWith({
      command: "cancel-run",
      bookId: "b1",
      runId: "r1",
    });
  });

  it("met en pause une écriture en cours : pose pause-run", async () => {
    const d = depot("running");
    const r = await commanderUnRunAncien(d, { runId: "r1", geste: "pause" });
    expect(r.erreur).toBeUndefined();
    expect(d.poserCommande).toHaveBeenCalledWith({
      command: "pause-run",
      bookId: "b1",
      runId: "r1",
    });
  });

  it.each(["paused_user", "paused_quota"])(
    "quand le run est « %s » : l'arrêt passe, la pause est refusée",
    async (statut) => {
      const d = depot(statut);
      expect((await commanderUnRunAncien(d, { runId: "r1", geste: "pause" })).erreur).toBeDefined();
      expect(d.poserCommande).not.toHaveBeenCalled();
      const r = await commanderUnRunAncien(d, { runId: "r1", geste: "arret" });
      expect(r.erreur).toBeUndefined();
      expect(d.poserCommande).toHaveBeenCalledWith({
        command: "cancel-run",
        bookId: "b1",
        runId: "r1",
      });
    },
  );

  it.each(["failed", "completed", "cancelled"])(
    "refuse arrêt et pause quand le run est « %s » (terminé)",
    async (statut) => {
      for (const geste of ["arret", "pause"] as const) {
        const d = depot(statut);
        const r = await commanderUnRunAncien(d, { runId: "r1", geste });
        expect(r.erreur).toBeDefined();
        expect(d.poserCommande).not.toHaveBeenCalled();
      }
    },
  );

  it("refuse la reprise, quel que soit l'état, sans rien poser", async () => {
    for (const statut of ["running", "paused_user", "paused_quota", "failed"]) {
      const d = depot(statut);
      const r = await commanderUnRunAncien(d, { runId: "r1", geste: "reprise" });
      expect(r.erreur).toBe(MESSAGE_LECTURE_SEULE);
      expect(d.poserCommande).not.toHaveBeenCalled();
    }
  });

  it("refuse un geste inconnu ou une demande mal formée", async () => {
    const d = depot("running");
    expect((await commanderUnRunAncien(d, { runId: "r1", geste: "lancer" })).erreur).toBeDefined();
    expect((await commanderUnRunAncien(d, { runId: "", geste: "pause" })).erreur).toBeDefined();
    expect(d.poserCommande).not.toHaveBeenCalled();
  });

  it("dit que la génération n'existe pas", async () => {
    const d = depot(null);
    const r = await commanderUnRunAncien(d, { runId: "zz", geste: "arret" });
    expect(r.erreur).toMatch(/n'existe pas/);
    expect(d.poserCommande).not.toHaveBeenCalled();
  });

  it("rend l'erreur de la file sans la laisser fuir brute", async () => {
    const d = depot("running", {
      poserCommande: vi.fn(async () => {
        throw new Error("boom");
      }),
    });
    const r = await commanderUnRunAncien(d, { runId: "r1", geste: "pause" });
    expect(r.erreur).toBeDefined();
    expect(r.message).toBeUndefined();
  });
});

describe("restaurerUnAncienLivre", () => {
  it("restaure un livre", async () => {
    const d = depot(null);
    const r = await restaurerUnAncienLivre(d, { bookId: "b1" });
    expect(r).toEqual({ message: "Livre restauré." });
    expect(d.restaurer).toHaveBeenCalledWith("b1");
  });

  it("refuse une demande sans identifiant", async () => {
    const d = depot(null);
    const r = await restaurerUnAncienLivre(d, { bookId: "" });
    expect(r.erreur).toBeDefined();
    expect(d.restaurer).not.toHaveBeenCalled();
  });

  it("rend une erreur simple si la base échoue", async () => {
    const d = depot(null, {
      restaurer: vi.fn(async () => {
        throw new Error("connexion refusée");
      }),
    });
    const r = await restaurerUnAncienLivre(d, { bookId: "b1" });
    expect(r.erreur).toBeDefined();
  });
});

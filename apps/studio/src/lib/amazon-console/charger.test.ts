import { describe, expect, it } from "vitest";
import type { EtatLivre } from "@bookforge/shared";
import {
  ancien,
  brouillon,
  enCours,
  termine,
} from "../../../../../packages/shared/src/console/exemples";
import type { Resultat } from "../source/types";
import { chargerAmazon, estAncienLivre, type SourceAmazon } from "./charger";

const FICHE = "## Titre\nLe titre\n\n## Auteur\nA. Auteur\n";
const ok = <T>(
  valeur: T,
  plus: Partial<{ depuisCache: boolean; lueLe: string }> = {},
): Resultat<T> => ({
  ok: true,
  valeur,
  lueLe: plus.lueLe ?? "2026-01-12T16:00:00Z",
  depuisCache: plus.depuisCache ?? false,
});
const ko = (code: "hors_ligne" | "jeton_absent" | "introuvable"): Resultat<never> => ({
  ok: false,
  code,
  message: "Message français fixe.",
});

function source(etat: EtatLivre | null, fiche: Resultat<{ texte: string; empreinte: string }>) {
  const appels: string[] = [];
  const s: SourceAmazon = {
    lireLivre: async () => (etat === null ? ko("hors_ligne") : ok(etat)),
    lireTexte: async (_l, ref) => {
      appels.push(`${ref.nature}:${ref.cle}`);
      return fiche;
    },
  };
  return { s, appels };
}

describe("estAncienLivre", () => {
  it("reconnaît un identifiant de base locale (cuid) et jamais un livre GitHub", () => {
    expect(estAncienLivre("cmabc123def456ghi789jkl012")).toBe(true);
    expect(estAncienLivre("ex-termine")).toBe(false);
    expect(estAncienLivre("mon-livre")).toBe(false);
  });
});

describe("chargerAmazon", () => {
  it("ancien livre : renvoie « ancien » sans rien lire", async () => {
    const { s, appels } = source(termine, ok({ texte: FICHE, empreinte: "e" }));
    const r = await chargerAmazon(s, "cmabc123def456ghi789jkl012", undefined);
    expect(r.type).toBe("ancien");
    expect(appels).toEqual([]);
  });

  it("livre terminé : lit la fiche française et la découpe", async () => {
    const { s, appels } = source(termine, ok({ texte: FICHE, empreinte: "e" }));
    const r = await chargerAmazon(s, "ex-termine", undefined);
    if (r.type !== "pret") throw new Error(r.type);
    expect(appels).toEqual(["fiche:amazon"]);
    expect(r.langue).toBe("fr");
    expect(r.fiche.champs.map((c) => c.cle)).toEqual(["titre", "auteur"]);
    expect(r.langues.map((l) => l.code)).toContain("en");
  });

  it("langue demandée : lit la fiche de cette langue ; une langue sans fiche est refusée", async () => {
    const { s, appels } = source(termine, ok({ texte: FICHE, empreinte: "e" }));
    const en = await chargerAmazon(s, "ex-termine", "en");
    if (en.type !== "pret") throw new Error(en.type);
    expect(en.langue).toBe("en");
    expect(appels).toEqual(["fiche:en"]);
    const inconnue = await chargerAmazon(s, "ex-termine", "xx");
    if (inconnue.type !== "pret") throw new Error(inconnue.type);
    expect(inconnue.langue).toBe("fr");
  });

  it("livre pas terminé ou sans fiche : état vide", async () => {
    for (const e of [brouillon, enCours]) {
      const r = await chargerAmazon(
        source(e, ok({ texte: FICHE, empreinte: "e" })).s,
        e.id,
        undefined,
      );
      expect(r.type).toBe("pas_termine");
    }
    const sans = { ...termine, ficheAmazon: null } as EtatLivre;
    const r = await chargerAmazon(
      source(sans, ok({ texte: FICHE, empreinte: "e" })).s,
      "ex-termine",
      undefined,
    );
    expect(r.type).toBe("sans_fiche");
  });

  it("livre « ancien » du contrat : lecture seule, pas de commande", async () => {
    const r = await chargerAmazon(
      source(ancien, ok({ texte: FICHE, empreinte: "e" })).s,
      "ex-ancien",
      undefined,
    );
    expect(["pas_termine", "pret"]).toContain(r.type);
  });

  it("livre illisible : renvoie la cause en français, jamais le détail", async () => {
    const r = await chargerAmazon(source(null, ko("hors_ligne")).s, "ex-termine", undefined);
    expect(r).toEqual({ type: "illisible", code: "hors_ligne", message: "Message français fixe." });
  });

  it("fiche illisible alors que le livre se lit : le livre reste affiché avec le message", async () => {
    const r = await chargerAmazon(source(termine, ko("introuvable")).s, "ex-termine", undefined);
    expect(r.type).toBe("fiche_illisible");
  });

  it("donnée ancienne : garde sa date et le drapeau « depuis le cache »", async () => {
    const r = await chargerAmazon(
      source(
        termine,
        ok({ texte: FICHE, empreinte: "e" }, { depuisCache: true, lueLe: "2026-01-10T08:00:00Z" }),
      ).s,
      "ex-termine",
      undefined,
    );
    if (r.type !== "pret") throw new Error(r.type);
    expect(r.depuisCache).toBe(true);
    expect(r.lueLe).toBe("2026-01-10T08:00:00Z");
  });

  it("fiche vide (aucune section) : sans fiche exploitable", async () => {
    const r = await chargerAmazon(
      source(termine, ok({ texte: "rien", empreinte: "e" })).s,
      "ex-termine",
      undefined,
    );
    expect(r.type).toBe("sans_fiche");
  });

  it("livre lu depuis le cache : même sans fiche, la donnée ancienne est signalée avec sa date", async () => {
    const s: SourceAmazon = {
      lireLivre: async () =>
        ok(termine, { depuisCache: true, lueLe: "2026-01-09T08:00:00Z" }),
      lireTexte: async () => ko("introuvable"),
    };
    const r = await chargerAmazon(s, "ex-termine", undefined);
    if (r.type !== "fiche_illisible") throw new Error(r.type);
    expect(r.depuisCache).toBe(true);
    expect(r.lueLe).toBe("2026-01-09T08:00:00Z");
  });

  it("livre frais mais fiche du cache : c'est la plus ancienne date qui compte", async () => {
    const s: SourceAmazon = {
      lireLivre: async () => ok(termine, { lueLe: "2026-01-12T08:00:00Z" }),
      lireTexte: async () =>
        ok({ texte: FICHE, empreinte: "e" }, { depuisCache: true, lueLe: "2026-01-10T08:00:00Z" }),
    };
    const r = await chargerAmazon(s, "ex-termine", undefined);
    if (r.type !== "pret") throw new Error(r.type);
    expect(r.depuisCache).toBe(true);
    expect(r.lueLe).toBe("2026-01-10T08:00:00Z");
  });

  it("sans fiche (livre du cache) : signalé aussi", async () => {
    const s: SourceAmazon = {
      lireLivre: async () => ok({ ...termine, ficheAmazon: null }, { depuisCache: true }),
      lireTexte: async () => ko("introuvable"),
    };
    const r = await chargerAmazon(s, "ex-termine", undefined);
    if (r.type !== "sans_fiche") throw new Error(r.type);
    expect(r.depuisCache).toBe(true);
  });
});

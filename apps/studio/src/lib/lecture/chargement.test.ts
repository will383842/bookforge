import { describe, expect, it } from "vitest";
import type { EtatLivre } from "@bookforge/shared";
import { enCours, termine } from "../../../../../packages/shared/src/console/exemples";
import type { RefContenu, Resultat, SourceLivres } from "../source/types";
import { chargerChapitre, lireIssueDepuis } from "./chargement";

const LUE = "2026-01-12T16:30:00.000Z";

function fausse(
  etat: Resultat<EtatLivre>,
  texte: Resultat<{ texte: string; empreinte: string }>,
  appels: RefContenu[] = [],
): SourceLivres {
  const non = async () => {
    throw new Error("non utilisé");
  };
  return {
    listerLivres: non,
    lireLivre: async () => etat,
    lireTexte: async (_l, ref) => {
      appels.push(ref);
      return texte;
    },
    ouvrirFichier: non,
    envoyer: non,
    verifierEnvoi: non,
    renvoyer: non,
    testerConnexion: non,
  };
}
const ok = <T>(valeur: T, depuisCache = false): Resultat<T> => ({
  ok: true,
  valeur,
  lueLe: LUE,
  depuisCache,
});

describe("chargerChapitre", () => {
  it("rend le texte, son empreinte et la navigation", async () => {
    const appels: RefContenu[] = [];
    const r = await chargerChapitre(
      fausse(ok(termine), ok({ texte: "## Titre\n\nTexte.", empreinte: "b".repeat(64) }), appels),
      "ex-termine",
      1,
    );
    expect(r.statut).toBe("ok");
    if (r.statut !== "ok") return;
    expect(r.empreinte).toBe("b".repeat(64));
    expect(r.navigation.courant?.numero).toBe(1);
    expect(appels).toEqual([{ nature: "chapitre", cle: "1" }]);
  });
  it("chapitre non écrit : état vide, sans lire de texte", async () => {
    const appels: RefContenu[] = [];
    const nonEcrit = enCours.chapitres.find((c) => c.chemin === null)?.numero ?? 0;
    const r = await chargerChapitre(
      fausse(ok(enCours), ok({ texte: "x", empreinte: "b".repeat(64) }), appels),
      enCours.id,
      nonEcrit,
    );
    expect(r.statut).toBe("non_ecrit");
    expect(appels).toEqual([]);
  });
  it("livre illisible : message français de la source, jamais brut", async () => {
    const r = await chargerChapitre(
      fausse(
        {
          ok: false,
          code: "reponse_invalide",
          message: "Réponse de GitHub illisible ou inattendue.",
        },
        ok({ texte: "", empreinte: "b".repeat(64) }),
      ),
      "ex-termine",
      1,
    );
    expect(r).toMatchObject({
      statut: "illisible",
      message: "Réponse de GitHub illisible ou inattendue.",
    });
  });
  it("hors ligne sans copie : état hors ligne", async () => {
    const r = await chargerChapitre(
      fausse(
        { ok: false, code: "hors_ligne", message: "GitHub est injoignable." },
        ok({ texte: "", empreinte: "b".repeat(64) }),
      ),
      "ex-termine",
      1,
    );
    expect(r.statut).toBe("hors_ligne");
  });
  it("donnée ancienne : garde la date de lecture", async () => {
    const r = await chargerChapitre(
      fausse(ok(termine, true), ok({ texte: "T", empreinte: "b".repeat(64) }, true)),
      "ex-termine",
      1,
    );
    expect(r).toMatchObject({ statut: "ok", depuisCache: true, lueLe: LUE });
  });
  it("texte illisible : état illisible, chapitre nommé", async () => {
    const r = await chargerChapitre(
      fausse(ok(termine), { ok: false, code: "introuvable", message: "Introuvable sur GitHub." }),
      "ex-termine",
      1,
    );
    expect(r.statut).toBe("illisible");
  });
});

describe("texte source et correspondance", () => {
  it("garde le texte SOURCE (gras compris) et l'analyse du rendu", async () => {
    const r = await chargerChapitre(
      fausse(ok(termine), ok({ texte: "Un **mot** gras.", empreinte: "b".repeat(64) })),
      "ex-termine",
      1,
    );
    expect(r.statut).toBe("ok");
    if (r.statut !== "ok") return;
    expect(r.texte).toBe("Un **mot** gras.");
    expect(r.analyse.rendu).toBe("Un mot gras.");
    expect(r.analyse.paragraphes).toEqual([{ source: "Un **mot** gras.", rendu: "Un mot gras." }]);
  });
});

describe("cas limites du chargement", () => {
  it("livre sans chapitre : état dédié", async () => {
    const r = await chargerChapitre(
      fausse(ok({ ...termine, chapitres: [] }), ok({ texte: "x", empreinte: "b".repeat(64) })),
      "ex-termine",
      null,
    );
    expect(r.statut).toBe("sans_chapitre");
  });
  it("texte hors ligne : état hors ligne", async () => {
    const r = await chargerChapitre(
      fausse(ok(termine), { ok: false, code: "hors_ligne", message: "Injoignable." }),
      "ex-termine",
      1,
    );
    expect(r).toEqual({ statut: "hors_ligne", message: "Injoignable." });
  });
});

describe("lireIssueDepuis", () => {
  const sans = ok({ texte: "", empreinte: "b".repeat(64) });
  it("en attente quand l'état ne mentionne pas la commande", async () => {
    const r = await lireIssueDepuis(fausse(ok(termine), sans), "ex-termine", "cmd-1");
    expect(r).toEqual({ statut: "en_attente", lueLe: LUE });
  });
  it("hors ligne : état dédié, message de la source", async () => {
    const r = await lireIssueDepuis(
      fausse({ ok: false, code: "hors_ligne", message: "Injoignable." }, sans),
      "ex-termine",
      "cmd-1",
    );
    expect(r).toEqual({ statut: "hors_ligne", message: "Injoignable." });
  });
  it("autre échec : illisible, avec le message de la source", async () => {
    const r = await lireIssueDepuis(
      fausse(
        { ok: false, code: "reponse_invalide", message: "Réponse de GitHub illisible." },
        sans,
      ),
      "ex-termine",
      "cmd-1",
    );
    expect(r).toEqual({ statut: "illisible", message: "Réponse de GitHub illisible." });
  });
  it("copie ancienne sans mention de la commande : hors ligne avec sa date, pas « en attente »", async () => {
    const r = await lireIssueDepuis(fausse(ok(termine, true), sans), "ex-termine", "cmd-1");
    expect(r).toEqual({ statut: "hors_ligne", message: "Lecture ancienne.", lueLe: LUE });
  });
  it("copie ancienne qui mentionne la commande : le résultat est gardé", async () => {
    const etat = {
      ...termine,
      commandesTraitees: [{ id: "cmd-1", resultat: "acceptee" }],
    } as EtatLivre;
    const r = await lireIssueDepuis(fausse(ok(etat, true), sans), "ex-termine", "cmd-1");
    expect(r).toEqual({ statut: "acceptee", lueLe: LUE });
  });
});

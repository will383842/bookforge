import { describe, expect, it } from "vitest";
import {
  commandeSchema,
  etatLivreSchema,
  lireEtat,
  lireEtatJson,
  empreintePerimee,
  ETATS_GENERAUX,
  ACCORDS,
  type Commande,
} from "./index";
import { EXEMPLES, accordDebut, accordLivreFini, accordSommaire, termine } from "./exemples/livres";
import { emp } from "./exemples/aide";

const clone = <T>(x: T): T => structuredClone(x);
const refuse = (e: unknown) => expect(etatLivreSchema.safeParse(e).success).toBe(false);

describe("exemples", () => {
  it("sont douze et tous valides", () => {
    expect(EXEMPLES).toHaveLength(12);
    for (const e of EXEMPLES) {
      const r = etatLivreSchema.safeParse(e);
      expect(r.success, `${e.id}: ${JSON.stringify(r.success ? "" : r.error.issues)}`).toBe(true);
    }
  });
  it("ont des identifiants uniques", () => {
    expect(new Set(EXEMPLES.map((e) => e.id)).size).toBe(12);
  });
  it("couvrent chaque état général", () => {
    for (const s of ETATS_GENERAUX)
      expect(
        EXEMPLES.some((e) => e.etat === s),
        s,
      ).toBe(true);
  });
  it("couvrent les trois accords", () => {
    for (const a of ACCORDS)
      expect(
        EXEMPLES.some((e) => e.accordAttendu?.accord === a),
        a,
      ).toBe(true);
  });
  it("le livre terminé a anglais prêt, norvégien en cours, allemand à mettre à jour", () => {
    expect(termine.langues.map((l) => [l.code, l.etat])).toEqual([
      ["en", "prete"],
      ["no", "en_cours"],
      ["de", "a_mettre_a_jour"],
    ]);
  });
});

describe("règles croisées refusées", () => {
  it("« à toi de jouer » sans accord attendu", () => {
    refuse({ ...clone(accordSommaire), accordAttendu: null });
  });
  it("langue commencée avant la fin du livre français", () => {
    const e = clone(termine);
    e.etat = "en_cours";
    refuse(e);
  });
  it("« prête » alors que le français traduit diffère de l'actuel", () => {
    const e = clone(termine);
    e.langues[0]!.empreinteFrancaisTraduit = emp("f");
    refuse(e);
  });
  it("numéros de chapitre en double", () => {
    const e = clone(accordSommaire);
    e.chapitres[1]!.numero = e.chapitres[0]!.numero;
    refuse(e);
  });
  it("somme du détail différente du total", () => {
    for (const d of ["parEtape", "parLangue", "parCompte"] as const) {
      const e = clone(termine);
      e.depense[d][0]!.centimes += 1;
      refuse(e);
    }
  });
  it("chemin absolu ou avec ..", () => {
    for (const chemin of ["/etc/passwd", "a/../b", "..", "C:\\x", "\\x", "a\0b"]) {
      const e = clone(accordSommaire);
      e.chapitres[0]!.chemin = chemin;
      refuse(e);
      const f = clone(termine);
      f.couverture = chemin;
      refuse(f);
    }
  });
  it("coût en nombre non entier, version absente, champ inconnu", () => {
    const e = clone(termine);
    e.depense.totalCentimes = 74.5;
    refuse(e);
    const { version: _v, ...sans } = clone(termine);
    refuse(sans);
    refuse({ ...clone(termine), secret: "x" });
  });
  it("un contrôle sans résultat vaut « non fait »", () => {
    const e = clone(termine) as Record<string, unknown>;
    e.controles = [{ nom: "lisibilité" }];
    const r = etatLivreSchema.parse(e);
    expect(r.controles[0]!.resultat).toBe("non_fait");
  });
  it("code de langue libre mais validé", () => {
    const e = clone(termine);
    e.langues[1]!.code = "pt-BR";
    e.depense.parLangue[2]!.langue = "pt-BR";
    expect(etatLivreSchema.safeParse(e).success).toBe(true);
    e.langues[1]!.code = "Norvégien !";
    refuse(e);
  });
});

describe("lireEtat", () => {
  it("valide", () => expect(lireEtat(clone(termine)).statut).toBe("valide"));
  it("version inconnue refusée proprement", () => {
    const r = lireEtat({ ...clone(termine), version: 2 });
    expect(r).toEqual({ statut: "version_inconnue", version: 2 });
  });
  it("invalide, sans exception, pour toute entrée", () => {
    for (const x of [null, undefined, 3, "x", [], {}, { version: 1 }, { version: "1" }]) {
      expect(lireEtat(x).statut).toBe("invalide");
    }
    const piege = new Proxy(
      {},
      {
        get() {
          throw new Error("boum");
        },
      },
    );
    expect(lireEtat(piege).statut).toBe("invalide");
    expect(lireEtatJson("{pas du json").statut).toBe("invalide");
  });
});

const entete = { version: 1 as const, id: "cmd-0001", livre: "ex-termine" };
const acc = (extra: object): unknown => ({
  ...entete,
  type: "accord",
  accord: "sommaire",
  decision: "continuer",
  empreinte: emp("a"),
  ...extra,
});

describe("commandes", () => {
  it("« à revoir » exige une remarque non vide", () => {
    expect(commandeSchema.safeParse(acc({ decision: "a_revoir" })).success).toBe(false);
    expect(commandeSchema.safeParse(acc({ decision: "a_revoir", remarque: "   " })).success).toBe(
      false,
    );
    expect(
      commandeSchema.safeParse(acc({ decision: "a_revoir", remarque: "Trop long." })).success,
    ).toBe(true);
  });
  it("longueurs maximales et version", () => {
    expect(commandeSchema.safeParse(acc({ remarque: "x".repeat(5001) })).success).toBe(false);
    expect(commandeSchema.safeParse({ ...(acc({}) as object), version: 2 }).success).toBe(false);
    expect(commandeSchema.safeParse({ ...(acc({}) as object), extra: 1 }).success).toBe(false);
  });
  it("accord sans empreinte refusé", () => {
    const { empreinte: _e, ...sans } = acc({}) as Record<string, unknown>;
    expect(commandeSchema.safeParse(sans).success).toBe(false);
  });
  it("langues en double refusées, code libre accepté", () => {
    const cmd = (langues: unknown) => ({ ...entete, type: "ajouter_langues", langues });
    const l = (code: string) => ({ code, titreTraduit: null, plafondCentimes: 2000 });
    expect(commandeSchema.safeParse(cmd([l("en"), l("no")])).success).toBe(true);
    expect(commandeSchema.safeParse(cmd([l("en"), l("en")])).success).toBe(false);
    expect(commandeSchema.safeParse(cmd([])).success).toBe(false);
  });
  it("arrêter, reprendre, plafond, biographie, publication", () => {
    for (const c of [
      { type: "arreter" },
      { type: "reprendre" },
      { type: "changer_plafond", plafondCentimes: 8000 },
      { type: "mettre_biographie_a_jour", versionFiche: 2 },
      { type: "declarer_publication", lien: "https://www.amazon.fr/dp/EXEMPLE" },
    ])
      expect(commandeSchema.safeParse({ ...entete, ...c }).success, c.type).toBe(true);
    expect(
      commandeSchema.safeParse({
        ...entete,
        type: "declarer_publication",
        lien: "javascript:alert(1)",
      }).success,
    ).toBe(false);
  });

  const parse = (c: unknown): Commande => commandeSchema.parse(c);
  it("aucune commande avec empreinte périmée n'est acceptée", () => {
    const chapitre = termine.chapitres[1]!;
    const bonnes: unknown[] = [
      {
        ...entete,
        type: "refaire_chapitre",
        chapitre: 1,
        remarque: "Plus court.",
        empreinte: chapitre.empreinte,
      },
      {
        ...entete,
        type: "commenter",
        chapitre: 1,
        passage: "un passage",
        commentaire: "flou",
        empreinte: chapitre.empreinte,
      },
      {
        ...entete,
        type: "remplacer_phrase",
        chapitre: 1,
        avant: "a",
        apres: "b",
        empreinte: chapitre.empreinte,
      },
      { ...entete, type: "mettre_langue_a_jour", langue: "de", empreinte: termine.empreinteLivre },
    ];
    for (const b of bonnes) {
      expect(empreintePerimee(parse(b), termine)).toBe(false);
      expect(empreintePerimee(parse({ ...(b as object), empreinte: emp("0") }), termine)).toBe(
        true,
      );
    }
    // chapitre inconnu
    expect(empreintePerimee(parse({ ...(bonnes[0] as object), chapitre: 99 }), termine)).toBe(true);
    // accords : bonne empreinte, mauvaise empreinte, mauvais accord, aucun accord attendu
    for (const [ex, a] of [
      [accordSommaire, "sommaire"],
      [accordDebut, "debut"],
      [accordLivreFini, "livre_fini"],
    ] as const) {
      const c = acc({ accord: a, empreinte: ex.accordAttendu!.empreinte });
      expect(empreintePerimee(parse(c), ex)).toBe(false);
      expect(empreintePerimee(parse(acc({ accord: a, empreinte: emp("0") })), ex)).toBe(true);
    }
    expect(empreintePerimee(parse(acc({ accord: "debut" })), accordSommaire)).toBe(true);
    expect(empreintePerimee(parse(acc({})), termine)).toBe(true);
  });
});

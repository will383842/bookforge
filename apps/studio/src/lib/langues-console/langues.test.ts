import { describe, expect, it } from "vitest";
import { commandeSchema, type EtatLivre } from "@bookforge/shared";
import { EXEMPLES } from "../../../../../packages/shared/src/console/exemples";
import {
  PLAFOND_DEFAUT_CENTIMES,
  codeCanonique,
  courte,
  languesProposees,
  ligneLangue,
  parserDollars,
  preparerAjout,
  preparerMiseAJour,
  totalPlafonds,
  verrou,
  type ChoixLangue,
} from "./langues";

const exemple = (id: string): EtatLivre => {
  const e = EXEMPLES.find((x) => x.id === id);
  if (e === undefined) throw new Error(`exemple ${id} introuvable`);
  return e;
};
const termine = exemple("ex-termine");
const enCours = exemple("ex-en-cours");
const ID = "cmd-test-0001";

const choix = (code: string, extra: Partial<ChoixLangue> = {}): ChoixLangue => ({
  code,
  mode: "saisi",
  titre: "Un titre",
  titreValide: true,
  plafondTexte: "20",
  ...extra,
});

describe("verrou", () => {
  it("livre français non terminé : message exact, pas de liste", () => {
    for (const e of EXEMPLES.filter((x) => x.empreinteLivre === null)) {
      const v = verrou(e);
      expect(v.ouvert).toBe(false);
      if (!v.ouvert) expect(v.message).toBe("Disponible quand le livre français est terminé");
    }
    expect(enCours.empreinteLivre).toBeNull();
  });
  it("livre terminé : ouvert", () => {
    expect(verrou(termine)).toEqual({ ouvert: true });
  });
  it("français fini mais livre pas à l'état « terminé » (travail en cours) : fermé, avec une autre raison", () => {
    const v = verrou(exemple("ex-norvegien-credits-epuises"));
    expect(v.ouvert).toBe(false);
    if (!v.ouvert) expect(v.message).not.toBe("Disponible quand le livre français est terminé");
  });
});

describe("codeCanonique", () => {
  it("résout l'alias no → nb et la casse", () => {
    expect(codeCanonique("no")).toBe("nb");
    expect(codeCanonique("PT-br")).toBe("pt-BR");
    expect(codeCanonique("xx-zz")).toBe("xx-zz".toLowerCase());
    expect(codeCanonique("pas un code!")).toBeNull();
  });
});

describe("languesProposees", () => {
  it("lit le registre, sans le français, et marque les langues déjà présentes (alias compris)", () => {
    const l = languesProposees(termine);
    expect(l.find((x) => x.code === "fr")).toBeUndefined();
    expect(l.find((x) => x.code === "es")?.statut).toBe("disponible");
    expect(l.find((x) => x.code === "en")?.statut).toBe("deja_presente");
    // L'exemple stocke le norvégien sous « no », le registre sous « nb ».
    expect(l.find((x) => x.code === "nb")?.statut).toBe("deja_presente");
    expect(l.find((x) => x.code === "de")?.statut).toBe("deja_presente");
  });
  it("une langue « pas encore prête » n'est pas sélectionnable", () => {
    const l = languesProposees(termine, new Set(["es"]));
    const es = l.find((x) => x.code === "es");
    expect(es?.statut).toBe("pas_prete");
    expect(es?.raison).toMatch(/pas encore prête/i);
  });
  it("le support Amazon à confirmer n'est jamais présenté comme acquis", () => {
    const nb = languesProposees(exemple("ex-termine")).find((x) => x.code === "nb");
    expect(nb?.supports).toMatch(/à confirmer/);
  });
});

describe("parserDollars", () => {
  it("accepte les montants simples, virgule ou point", () => {
    expect(parserDollars("20")).toEqual({ ok: true, centimes: 2000 });
    expect(parserDollars(" 12,5 ")).toEqual({ ok: true, centimes: 1250 });
    expect(parserDollars("12.50")).toEqual({ ok: true, centimes: 1250 });
    expect(parserDollars("0,07")).toEqual({ ok: true, centimes: 7 });
  });
  it("évite l'erreur de flottant", () => {
    expect(parserDollars("0,29")).toEqual({ ok: true, centimes: 29 });
    expect(parserDollars("1,15")).toEqual({ ok: true, centimes: 115 });
  });
  it("refuse vide, zéro, négatif, texte, trop de décimales, trop grand", () => {
    for (const t of ["", "  ", "0", "0,00", "-5", "abc", "1,234", "20 $", "1e3", "1 000", "1001"]) {
      expect(parserDollars(t).ok, t).toBe(false);
    }
  });
});

describe("preparerAjout", () => {
  it("produit une commande valide pour commandeSchema, identique aux choix", () => {
    const r = preparerAjout(
      termine,
      [
        choix("es", { titre: "  Cultivar un huerto pequeño " }),
        choix("it", { mode: "outil", titre: "", titreValide: false, plafondTexte: "25,5" }),
      ],
      ID,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(commandeSchema.safeParse(r.commande).success).toBe(true);
    expect(r.commande).toEqual({
      version: 1,
      id: ID,
      livre: termine.id,
      type: "ajouter_langues",
      langues: [
        { code: "es", titreTraduit: "Cultivar un huerto pequeño", plafondCentimes: 2000 },
        { code: "it", titreTraduit: null, plafondCentimes: 2550 },
      ],
    });
  });
  it("garde les accents et guillemets du titre sans perte", () => {
    const titre = "L’été d’« Åse » – déjà “vu”";
    const r = preparerAjout(termine, [choix("es", { titre })], ID);
    expect(r.ok && r.commande.langues[0]?.titreTraduit).toBe(titre);
  });
  it("refuse une sélection vide", () => {
    const r = preparerAjout(termine, [], ID);
    expect(r.ok).toBe(false);
  });
  it("refuse un doublon dans la sélection, y compris par alias", () => {
    const r = preparerAjout(termine, [choix("pt-BR"), choix("pt-br")], ID);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs.some((e) => /deux fois/.test(e.message))).toBe(true);
  });
  it("refuse une langue déjà présente, y compris norvégien stocké sous « no »", () => {
    for (const code of ["en", "nb", "no", "de", "fr"]) {
      const r = preparerAjout(termine, [choix(code)], ID);
      expect(r.ok, code).toBe(false);
    }
  });
  it("refuse une langue pas prête ou hors registre", () => {
    expect(preparerAjout(termine, [choix("es")], ID, new Set(["es"])).ok).toBe(false);
    const r = preparerAjout(termine, [choix("sv")], ID);
    expect(r.ok).toBe(false);
  });
  it("titre non validé ou vide : refusé ; titre trop long : nomme le dépassement", () => {
    expect(preparerAjout(termine, [choix("es", { titreValide: false })], ID).ok).toBe(false);
    expect(preparerAjout(termine, [choix("es", { titre: "   " })], ID).ok).toBe(false);
    const r = preparerAjout(termine, [choix("es", { titre: "x".repeat(215) })], ID);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs[0]?.message).toMatch(/215 caractères.*15 de trop.*200/);
  });
  it("plafond invalide : refusé avec la langue nommée", () => {
    const r = preparerAjout(termine, [choix("es", { plafondTexte: "beaucoup" })], ID);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs[0]?.code).toBe("es");
  });
  it("livre français non terminé : refusé", () => {
    expect(preparerAjout(enCours, [choix("es")], ID).ok).toBe(false);
  });
  it("trois langues ajoutées plus tard : la troisième s'ajoute après deux déjà présentes", () => {
    const apres: EtatLivre = {
      ...termine,
      langues: termine.langues.filter((l) => l.code !== "de"),
    };
    // en + no présents ; de devient proposable puis ajoutable.
    expect(languesProposees(apres).find((x) => x.code === "de")?.statut).toBe("disponible");
    expect(preparerAjout(apres, [choix("de")], ID).ok).toBe(true);
  });
});

describe("totalPlafonds", () => {
  it("additionne les plafonds valides, rien si l'un est illisible", () => {
    expect(totalPlafonds([choix("es"), choix("it", { plafondTexte: "5" })])).toEqual({
      ok: true,
      centimes: 2500,
    });
    expect(totalPlafonds([choix("es"), choix("it", { plafondTexte: "x" })]).ok).toBe(false);
    expect(totalPlafonds([])).toEqual({ ok: true, centimes: 0 });
  });
  it("le plafond par défaut est de 20 $", () => {
    expect(PLAFOND_DEFAUT_CENTIMES).toBe(2000);
  });
});

describe("ligneLangue : les cinq états", () => {
  const lignes = (e: EtatLivre) => e.langues.map((l) => ligneLangue(e, l));
  it("prête, en cours, à mettre à jour sur l'exemple terminé", () => {
    const [en, no, de] = lignes(termine);
    expect(en?.etiquette).toBe("Prête");
    expect(no?.etiquette).toBe("En cours");
    expect(no?.avancement).toBe(45);
    expect(de?.etiquette).toBe("À mettre à jour");
    expect(de?.miseAJour?.prix).toBe("3,50 $");
    expect(de?.miseAJour?.empreinteTraduite).not.toBe(de?.miseAJour?.empreinteActuelle);
    expect(de?.miseAJour?.possible).toBe(true);
  });
  it("prix de mise à jour inconnu : « non mesuré », jamais 0", () => {
    const e: EtatLivre = {
      ...termine,
      langues: termine.langues.map((l) =>
        l.code === "de" ? { ...l, estimationMiseAJourCentimes: null } : l,
      ),
    };
    const de = ligneLangue(
      e,
      e.langues.find((l) => l.code === "de")!,
    );
    expect(de.miseAJour?.prix).toBe("non mesuré");
    expect(JSON.stringify(de)).not.toMatch(/"0 \$"/);
  });
  it("pas commencée et à lire", () => {
    const base = termine.langues[0]!;
    const pc = ligneLangue(termine, {
      ...base,
      etat: "pas_commencee",
      avancement: 0,
      empreinteFrancaisTraduit: null,
      titreTraduit: null,
    });
    expect(pc.etiquette).toBe("Pas commencée");
    const al = ligneLangue(termine, { ...base, etat: "a_lire" });
    expect(al.etiquette).toBe("À lire");
  });
  it("mise à jour impossible si le livre n'est pas à l'état « terminé »", () => {
    const e: EtatLivre = { ...termine, etat: "en_panne" };
    const de = ligneLangue(
      e,
      e.langues.find((l) => l.code === "de")!,
    );
    expect(de.miseAJour?.possible).toBe(false);
  });
  it("aucun état ne dépend de la date : même ligne des mois plus tard", () => {
    const vieux: EtatLivre = { ...termine, misAJourLe: "2020-01-01T00:00:00Z" };
    expect(lignes(vieux)).toEqual(lignes(termine));
  });
});

describe("preparerMiseAJour", () => {
  it("porte l'empreinte du français affichée", () => {
    const r = preparerMiseAJour(termine, "de", ID);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.commande).toMatchObject({
      type: "mettre_langue_a_jour",
      langue: "de",
      empreinte: termine.empreinteLivre,
    });
    expect(commandeSchema.safeParse(r.commande).success).toBe(true);
  });
  it("refuse une langue qui n'est pas « à mettre à jour »", () => {
    expect(preparerMiseAJour(termine, "en", ID).ok).toBe(false);
    expect(preparerMiseAJour(termine, "sv", ID).ok).toBe(false);
  });
});

describe("couverture des branches (3.8j, relecture PR 29)", () => {
  it("languesProposees : code déjà présent sous un alias, et langue non prête", () => {
    const p = languesProposees(termine, new Set(["it"]));
    expect(p.find((x) => x.code === "nb")?.statut).toBe("deja_presente");
    expect(p.find((x) => x.code === "it")?.statut).toBe("pas_prete");
  });
  it("codeCanonique : code inconnu mais bien formé (a-preparer) → minuscules", () => {
    expect(codeCanonique("QQ")).toBe("qq");
  });
  it("preparerAjout : langue à préparer (statut non « trouvée »)", () => {
    const r = preparerAjout(termine, [choix("qq")], ID);
    expect(r.ok).toBe(false);
  });
  it("preparerAjout : plafond vide, au-dessus du maximum, doublon, langue non prête", () => {
    expect(preparerAjout(termine, [choix("it", { plafondTexte: "" })], ID).ok).toBe(false);
    expect(preparerAjout(termine, [choix("it", { plafondTexte: "1001" })], ID).ok).toBe(false);
    expect(preparerAjout(termine, [choix("it"), choix("it")], ID).ok).toBe(false);
    expect(preparerAjout(termine, [choix("it")], ID, new Set(["it"])).ok).toBe(false);
  });
  it("preparerAjout : livre non terminé et aucune langue : message d'ensemble", () => {
    const r = preparerAjout(enCours, [choix("it")], ID);
    expect(r.ok).toBe(false);
    const vide = preparerAjout(termine, [], ID);
    expect(vide.ok).toBe(false);
    if (!vide.ok) expect(vide.erreurs[0]?.message).toBe("Choisis au moins une langue.");
  });
  it("preparerAjout : titre vide, trop long, non validé", () => {
    expect(preparerAjout(termine, [choix("it", { titre: "  " })], ID).ok).toBe(false);
    expect(preparerAjout(termine, [choix("it", { titre: "x".repeat(201) })], ID).ok).toBe(false);
    expect(preparerAjout(termine, [choix("it", { titreValide: false })], ID).ok).toBe(false);
  });
  it("preparerMiseAJour : langue absente ou pas à mettre à jour", () => {
    expect(preparerMiseAJour(termine, "zz", ID).ok).toBe(false);
    expect(preparerMiseAJour(termine, "en", ID).ok).toBe(false);
    expect(preparerMiseAJour(enCours, "de", ID).ok).toBe(false);
  });
  it("ligneLangue : mise à jour avec empreintes ou prix inconnus → « non mesuré »", () => {
    const base = termine.langues.find((l) => l.etat === "a_mettre_a_jour");
    expect(base).toBeDefined();
    if (base === undefined) return;
    const l = ligneLangue(
      { ...termine, empreinteLivre: null },
      { ...base, estimationMiseAJourCentimes: null, empreinteFrancaisTraduit: null },
    );
    expect(l.miseAJour?.prix).toBe("non mesuré");
    expect(l.miseAJour?.empreinteTraduite).toBe("non mesuré");
    expect(l.miseAJour?.empreinteActuelle).toBe("non mesuré");
    expect(l.miseAJour?.possible).toBe(false);
  });
  it("courte : valeurs limites", () => {
    expect(courte("")).toBe("");
    expect(courte("abc")).toBe("abc");
    expect(courte("0123456789")).toBe("01234567");
  });
});

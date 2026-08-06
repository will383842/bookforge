import { describe, expect, it } from "vitest";
import { runScopeSchema } from "@bookforge/shared";
import {
  analyserPerimetre,
  kindsDuContrat,
  kindsDuMenu,
  TYPES_DE_MISE_A_JOUR,
  typeDeMiseAJour,
  type PerimetreDisponible,
  type SaisieMiseAJour,
} from "./mises-a-jour";

/**
 * Ce module décide de DÉPENSER DU QUOTA (CLAUDE.md : tests obligatoires sur ces zones).
 * Les assertions portent donc sur ce qui coûte : un périmètre vide qui relancerait le livre
 * entier, une position forgée qui ferait travailler sur un autre livre, un motif absent qui
 * paierait un tirage au sort.
 */

const DISPONIBLE: PerimetreDisponible = {
  chapitres: [
    { position: 1, titre: "Pourquoi ce livre existe" },
    { position: 2, titre: "La règle des trois copies" },
    { position: 3, titre: "Choisir son support" },
  ],
  figures: [
    { figKey: "schema-321", type: "schema" },
    { figKey: "graphe-couts", type: "chart" },
  ],
  langues: ["en"],
  artefacts: [{ id: "art-1", titre: "Prompt de tri de fichiers" }],
};

const VIDE: PerimetreDisponible = { chapitres: [], figures: [], langues: [], artefacts: [] };

function saisie(patch: Partial<SaisieMiseAJour> = {}): SaisieMiseAJour {
  return {
    kind: "update-chapter",
    chapitres: [],
    figures: [],
    langues: [],
    artefacts: [],
    motif: "Les chiffres de coût du chapitre 3 datent de 2024.",
    ...patch,
  };
}

describe("le menu « Mettre à jour » et le contrat partagé", () => {
  it("propose EXACTEMENT les sept types de docs/15 §1, ni un de plus ni un de moins", () => {
    // Le défaut critique du lot 8 : le Studio avait inventé huit noms de commande sans une
    // seule intersection avec les neuf du contrat. Chaque ligne posée était une ligne que le
    // worker aurait refusée, et l'écran annonçait un succès. Ici, la table du menu est
    // confrontée à `UPDATE_RUN_KINDS` — impossible d'ajouter un type à l'écran sans
    // l'ajouter au contrat.
    expect(kindsDuMenu()).toEqual(kindsDuContrat());
    expect(kindsDuMenu()).toHaveLength(7);
    expect(kindsDuMenu()).not.toContain("full");
  });

  it("dit pour chaque type ce qu'il coûte ET ce qu'il ne fait pas", () => {
    // docs/15 §1 donne les cas d'usage ; l'écran doit y ajouter le prix et le refus. Une
    // carte muette sur le coût fait cliquer sur un run de plusieurs fenêtres de quota comme
    // sur une re-fabrication de deux minutes.
    for (const type of TYPES_DE_MISE_A_JOUR) {
      expect(type.cout.length, `coût de ${type.kind}`).toBeGreaterThan(40);
      expect(type.neFaitPas.length, `refus de ${type.kind}`).toBeGreaterThan(20);
      expect(type.casDusage.length, `cas d'usage de ${type.kind}`).toBeGreaterThan(10);
    }
  });

  it("n'avoue plus les ciblages devenus vrais, et avoue toujours celui qui reste faux", () => {
    /**
     * Depuis `fd4a32b`, l'écran portait un « ⚠ » sur trois promesses de docs/15 §1 que le
     * plan partiel ne tenait pas. Deux sont tenues (les figures cochées sont les seules
     * reconçues ; la traduction ne retraduit que les chapitres nommés) : les avouer encore
     * ferait renoncer l'utilisateur à un ciblage qui existe, ou lui ferait croire qu'il paie
     * le livre entier quand il paie une image.
     *
     * La TROISIÈME n'est pas tenue et le restera tant qu'aucune étape n'ira relire le web :
     * l'aveu doit rester, sinon l'écran promet une re-vérification des sources qui n'a pas
     * lieu. Le vrai contrôle de ces phrases est ailleurs — dans les tests de COÛT de
     * `packages/shared/src/pipeline/plan-partiel.test.ts`, qui mesurent ce que l'écran
     * annonce. Ici on vérifie seulement que l'écran ne contredit pas le plan.
     */
    const visuels = typeDeMiseAJour("update-visuals");
    expect(visuels?.cout).toMatch(/figures cochées/);
    expect(visuels?.cout).not.toMatch(/dette|⚠/);

    const traduction = typeDeMiseAJour("translate-sync");
    expect(traduction?.cout).toMatch(/les seuls chapitres/);
    expect(traduction?.cout).not.toMatch(/dette|⚠/);

    const faits = typeDeMiseAJour("refresh-facts");
    expect(faits?.cout).toMatch(/⚠/);
    expect(faits?.cout).toMatch(/WEB/);
  });

  it("n'annonce « zéro quota » que pour la re-fabrication", () => {
    // docs/15 §1 : « refabricate — 2 minutes, zéro LLM ». C'est le SEUL type gratuit, et
    // c'est ce qui lui vaut de se passer de motif obligatoire.
    const gratuits = TYPES_DE_MISE_A_JOUR.filter((type) => !type.couteDuQuota).map((t) => t.kind);
    expect(gratuits).toEqual(["refabricate"]);
    expect(typeDeMiseAJour("refabricate")?.cout).toMatch(/ZÉRO|zéro/);
  });

  it("ignore une clé inconnue plutôt que d'en deviner une", () => {
    expect(typeDeMiseAJour("update-cover")).toBeUndefined();
    const analyse = analyserPerimetre(saisie({ kind: "update-cover" }), DISPONIBLE);
    expect(analyse.ok).toBe(false);
    expect(analyse.ok === false && analyse.erreur).toContain("update-cover");
  });
});

describe("analyserPerimetre — mise à jour de chapitres", () => {
  it("accepte des positions du livre et les pose dans le périmètre", () => {
    const analyse = analyserPerimetre(saisie({ chapitres: ["2", "3"] }), DISPONIBLE);
    expect(analyse.ok).toBe(true);
    if (!analyse.ok) return;
    expect(analyse.kind).toBe("update-chapter");
    expect(analyse.scope.chapterPositions).toEqual([2, 3]);
    // Le motif suit le run jusque dans le changelog de l'édition (docs/15 §2).
    expect(analyse.scope.reason).toContain("2024");
  });

  it("REFUSE un périmètre vide : sans chapitre, le run relancerait le livre entier", () => {
    // `buildUpdateRunPlan` lève sur ce cas, mais dans le worker — après la commande posée,
    // l'écran fermé, et l'utilisateur parti. Le refus doit se voir avant.
    const analyse = analyserPerimetre(saisie({ chapitres: [] }), DISPONIBLE);
    expect(analyse.ok).toBe(false);
    expect(analyse.ok === false && analyse.erreur).toMatch(/au moins un chapitre/);
  });

  it("refuse une position qui n'est pas une pièce de CE livre", () => {
    const analyse = analyserPerimetre(saisie({ chapitres: ["2", "42"] }), DISPONIBLE);
    expect(analyse.ok).toBe(false);
    expect(analyse.ok === false && analyse.erreur).toContain("42");
  });

  it("refuse une case vide plutôt que de la lire comme la position 0", () => {
    // `Number("")` vaut 0 : sans contrôle explicite, une case vide désignerait une pièce.
    const analyse = analyserPerimetre(saisie({ chapitres: [""] }), DISPONIBLE);
    expect(analyse.ok).toBe(false);
    expect(analyse.ok === false && analyse.erreur).toMatch(/n'est pas un numéro/);
    expect(analyserPerimetre(saisie({ chapitres: ["2,5"] }), DISPONIBLE).ok).toBe(false);
  });

  it("dédoublonne : deux fois le même chapitre ne se paie pas deux fois", () => {
    const analyse = analyserPerimetre(saisie({ chapitres: ["2", "2", "3"] }), DISPONIBLE);
    expect(analyse.ok === true && analyse.scope.chapterPositions).toEqual([2, 3]);
  });

  it("exige un motif d'au moins une phrase sur un run qui appelle le modèle", () => {
    const court = analyserPerimetre(saisie({ chapitres: ["2"], motif: "à jour" }), DISPONIBLE);
    expect(court.ok).toBe(false);
    expect(court.ok === false && court.erreur).toMatch(/au moins une phrase/);

    const vide = analyserPerimetre(saisie({ chapitres: ["2"], motif: "   " }), DISPONIBLE);
    expect(vide.ok).toBe(false);
  });
});

describe("analyserPerimetre — visuels, langues, artefacts", () => {
  it("accepte des figures du livre, refuse une clé inventée", () => {
    const bon = analyserPerimetre(
      saisie({ kind: "update-visuals", figures: ["schema-321"] }),
      DISPONIBLE,
    );
    expect(bon.ok === true && bon.scope.figKeys).toEqual(["schema-321"]);

    const faux = analyserPerimetre(
      saisie({ kind: "update-visuals", figures: ["schema-inexistant"] }),
      DISPONIBLE,
    );
    expect(faux.ok).toBe(false);
    expect(faux.ok === false && faux.erreur).toContain("schema-inexistant");
  });

  it("dit qu'il n'y a rien à rafraîchir quand le livre ne porte aucun visuel", () => {
    // `buildUpdateRunPlan` lève « ce livre ne planifie aucun visuel » : l'écran doit le dire
    // en français, avant la commande, pas après.
    const analyse = analyserPerimetre(saisie({ kind: "update-visuals" }), VIDE);
    expect(analyse.ok).toBe(false);
    expect(analyse.ok === false && analyse.erreur).toMatch(/aucun visuel/);
  });

  it("resynchronise une langue traduite, jamais le français source", () => {
    const bon = analyserPerimetre(saisie({ kind: "translate-sync", langues: ["en"] }), DISPONIBLE);
    expect(bon.ok === true && bon.scope.locales).toEqual(["en"]);

    const source = analyserPerimetre(
      saisie({ kind: "translate-sync", langues: ["fr"] }),
      DISPONIBLE,
    );
    expect(source.ok).toBe(false);
    expect(source.ok === false && source.erreur).toMatch(/langue source/);
  });

  it("refuse une langue que le livre n'a pas, et un livre sans traduction", () => {
    const absente = analyserPerimetre(
      saisie({ kind: "translate-sync", langues: ["de"] }),
      DISPONIBLE,
    );
    expect(absente.ok).toBe(false);
    expect(absente.ok === false && absente.erreur).toContain("de");

    const monolingue = analyserPerimetre(saisie({ kind: "translate-sync", langues: [] }), VIDE);
    expect(monolingue.ok).toBe(false);
    expect(monolingue.ok === false && monolingue.erreur).toMatch(/aucune langue traduite/);
  });

  it("re-teste tous les artefacts quand aucun n'est coché — le banc d'essai est indivisible", () => {
    const tous = analyserPerimetre(saisie({ kind: "retest-artifacts" }), DISPONIBLE);
    expect(tous.ok).toBe(true);
    // Aucun `artifactIds` : le plan partiel relance l'étape BANC-ESSAI entière, et prétendre
    // le contraire dans la charge utile ferait mentir le changelog.
    expect(tous.ok === true && tous.scope.artifactIds).toBeUndefined();

    const cible = analyserPerimetre(
      saisie({ kind: "retest-artifacts", artefacts: ["art-1"] }),
      DISPONIBLE,
    );
    expect(cible.ok === true && cible.scope.artifactIds).toEqual(["art-1"]);
  });

  it("refuse le re-test sur un livre sans artefacts", () => {
    const analyse = analyserPerimetre(saisie({ kind: "retest-artifacts" }), VIDE);
    expect(analyse.ok).toBe(false);
    expect(analyse.ok === false && analyse.erreur).toMatch(/banc d'essai/);
  });
});

describe("analyserPerimetre — les runs sans périmètre", () => {
  it("laisse passer la re-fabrication SANS motif : elle ne coûte rien", () => {
    const analyse = analyserPerimetre(saisie({ kind: "refabricate", motif: "" }), DISPONIBLE);
    expect(analyse.ok).toBe(true);
    expect(analyse.ok === true && analyse.scope).toEqual({});
  });

  it("exige un motif pour une nouvelle édition complète : elle coûte un livre entier", () => {
    const analyse = analyserPerimetre(saisie({ kind: "new-edition-full", motif: "" }), DISPONIBLE);
    expect(analyse.ok).toBe(false);
  });

  it("refuse un périmètre glissé en douce sur un run qui n'en prend pas", () => {
    // Une charge utile ignorée fait croire à un réglage qui agit : l'utilisateur coche trois
    // chapitres, lance une re-fabrication, et croit avoir demandé une réécriture.
    const analyse = analyserPerimetre(
      saisie({ kind: "refabricate", motif: "", chapitres: ["2"] }),
      DISPONIBLE,
    );
    expect(analyse.ok).toBe(false);
    expect(analyse.ok === false && analyse.erreur).toMatch(/aucun périmètre/);
  });

  it("rafraîchit les faits sans rien demander de plus qu'un motif", () => {
    const analyse = analyserPerimetre(
      saisie({ kind: "refresh-facts", motif: "Les chiffres Backblaze de 2024 ont été remplacés." }),
      DISPONIBLE,
    );
    expect(analyse.ok).toBe(true);
    expect(analyse.ok === true && Object.keys(analyse.scope)).toEqual(["reason"]);
  });
});

describe("le périmètre produit est celui que le worker relira", () => {
  it("passe le schéma partagé, strict, pour chacun des sept types", () => {
    // La parade mécanique de D-032 : « tout JSON lu ou écrit passe par son schéma miroir ».
    // Un champ inventé ici ne protesterait jamais — il rendrait `undefined` côté worker.
    const saisies: SaisieMiseAJour[] = [
      saisie({ kind: "update-chapter", chapitres: ["2"] }),
      saisie({ kind: "update-visuals", figures: ["graphe-couts"] }),
      saisie({ kind: "retest-artifacts", artefacts: ["art-1"] }),
      saisie({ kind: "refresh-facts" }),
      saisie({ kind: "translate-sync", langues: ["en"] }),
      saisie({ kind: "refabricate", motif: "" }),
      saisie({ kind: "new-edition-full" }),
    ];
    expect(saisies).toHaveLength(TYPES_DE_MISE_A_JOUR.length);

    for (const entree of saisies) {
      const analyse = analyserPerimetre(entree, DISPONIBLE);
      expect(analyse.ok, `${entree.kind} refusé`).toBe(true);
      if (!analyse.ok) continue;
      expect(runScopeSchema.partial().safeParse(analyse.scope).success).toBe(true);
    }
  });
});

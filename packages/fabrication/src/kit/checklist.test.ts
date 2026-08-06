/**
 * La checklist d'export (docs/13 §3, annexe 99 K.6).
 *
 * Ce qui est réellement testé ici tient en une phrase : **on ne peut pas obtenir un vert
 * sans fournir la mesure qui le justifie.** Le reste des assertions découle de là. Les
 * tests portent donc surtout sur l'ABSENCE de donnée — le cas que le code de production
 * traite le plus mal quand personne ne le regarde, et celui qui produit les verts menteurs
 * que la relecture du lot 8 a trouvés à quatre reprises.
 */

import { describe, expect, it } from "vitest";
import {
  buildExportChecklist,
  exportChecklistSchema,
  renderChecklistMarkdown,
  toKdpChecklistItems,
  type ExportChecklist,
} from "./checklist.js";

const cle = (checklist: ExportChecklist, key: string) => {
  const item = checklist.items.find((entry) => entry.key === key);
  if (item === undefined) throw new Error(`Ligne « ${key} » absente de la checklist.`);
  return item;
};

describe("buildExportChecklist — l'entrée vide, le cas qui décide de tout", () => {
  const vide = buildExportChecklist({});

  it("ne coche AUCUNE ligne quand aucune mesure n'est fournie", () => {
    expect(vide.items.every((item) => item.status !== "passed")).toBe(true);
  });

  it("déclare NON EXÉCUTÉ, jamais en échec, ce qui n'a pas été mesuré", () => {
    expect(cle(vide, "epubcheck").status).toBe("not-executed");
    expect(cle(vide, "poids-epub").status).toBe("not-executed");
    expect(cle(vide, "metadonnees").status).toBe("not-executed");
    expect(cle(vide, "declaration-ia").status).toBe("not-executed");
    expect(vide.blockingFailures).toEqual([]);
  });

  it("chaque ligne NON EXÉCUTÉ porte sa cause — sinon on ne sait pas quoi installer", () => {
    for (const item of vide.items.filter((entry) => entry.status === "not-executed")) {
      expect(item.detail).toMatch(/^NON EXÉCUTÉ — .+/);
    }
  });

  it("n'est PAS publiable : « on ne sait pas » n'est pas « c'est bon »", () => {
    expect(vide.publishable).toBe(false);
  });

  it("porte quand même les trois vérifications qui reviennent à l'humain (K.6)", () => {
    expect(vide.awaitingHuman).toContain("kindle-previewer");
    expect(vide.awaitingHuman).toContain("select-arbitre");
    expect(vide.awaitingHuman).toContain("titres-du-jour");
  });
});

describe("buildExportChecklist — les verdicts réels", () => {
  const complet = buildExportChecklist({
    epub: {
      epubcheck: { errors: 0, warnings: 3 },
      sizeBytes: 2 * 1024 * 1024,
      accessibility: true,
    },
    cover: { ebookJpg: true, fullWrapPdf: true },
    metadata: {
      keywordCount: 7,
      categoryCount: 3,
      descriptionHtml: true,
      pricesComputed: true,
      keywordsAttested: true,
    },
    aiDisclosurePrepared: true,
    visualsBlackAndWhite: true,
  });

  it("coche epubcheck à ZÉRO erreur, même avec des avertissements (docs/13 §1.4)", () => {
    expect(cle(complet, "epubcheck").status).toBe("passed");
    expect(cle(complet, "epubcheck").detail).toContain("3 avertissement");
  });

  it("déclare publiable un ebook dont tous les bloquants ont tourné et sont verts", () => {
    expect(complet.publishable).toBe(true);
    expect(complet.notExecuted).toEqual([]);
  });

  it("une erreur epubcheck est un ÉCHEC BLOQUANT, pas un avertissement", () => {
    const rouge = buildExportChecklist({ epub: { epubcheck: { errors: 1, warnings: 0 } } });
    expect(cle(rouge, "epubcheck").status).toBe("failed");
    expect(rouge.blockingFailures).toContain("epubcheck");
    expect(rouge.publishable).toBe(false);
  });

  it("une erreur FATALE compte comme une erreur, même avec `errors` à zéro", () => {
    const fatale = buildExportChecklist({
      epub: { epubcheck: { errors: 0, warnings: 0, fatal: 1 } },
    });
    expect(cle(fatale, "epubcheck").status).toBe("failed");
  });

  it("le budget de poids est testé de part et d'autre du seuil de 5 Mo (docs/16 §1)", () => {
    const limite = 5 * 1024 * 1024;
    expect(
      cle(buildExportChecklist({ epub: { sizeBytes: limite - 1 } }), "poids-epub").status,
    ).toBe("passed");
    expect(cle(buildExportChecklist({ epub: { sizeBytes: limite } }), "poids-epub").status).toBe(
      "failed",
    );
  });

  it("une moisson d'autocomplétion tombée n'est pas un ÉCHEC, c'est un NON EXÉCUTÉ", () => {
    const sansMoisson = buildExportChecklist({
      metadata: {
        keywordCount: 7,
        categoryCount: 3,
        descriptionHtml: true,
        pricesComputed: true,
        keywordsAttested: false,
      },
    });
    const ligne = cle(sansMoisson, "attestation-mots-cles");
    expect(ligne.status).toBe("not-executed");
    expect(ligne.blocking).toBe(false);
    expect(ligne.detail).toContain("PROPOSÉS");
    // Le livre reste publiable : c'est le point de docs/07 §4 bis.
    expect(sansMoisson.blockingFailures).not.toContain("attestation-mots-cles");
  });

  it("6 mots-clés sur 7 : les métadonnées sont INCOMPLÈTES (cardinalité d'Amazon)", () => {
    const partiel = buildExportChecklist({
      metadata: { keywordCount: 6, categoryCount: 3, descriptionHtml: true, pricesComputed: true },
    });
    expect(cle(partiel, "metadonnees").status).toBe("failed");
    expect(cle(partiel, "metadonnees").detail).toContain("6/7");
  });
});

describe("buildExportChecklist — un EPUB de 0 octet n'est pas un EPUB", () => {
  /**
   * Toutes les mesures d'un livre publiable, sauf le poids qui est paramétré. C'est le seul
   * montage qui rende le défaut visible : sur une checklist déjà rouge ailleurs, un EPUB
   * vide passerait inaperçu derrière un autre bloquant.
   */
  const mesures = (sizeBytes: number) => ({
    epub: { epubcheck: { errors: 0, warnings: 0 }, sizeBytes, accessibility: true },
    cover: { ebookJpg: true, fullWrapPdf: true },
    metadata: {
      keywordCount: 7,
      categoryCount: 3,
      descriptionHtml: true,
      pricesComputed: true,
      keywordsAttested: true,
    },
    aiDisclosurePrepared: true,
    visualsBlackAndWhite: true,
  });

  it("un fichier de 0 octet est un ÉCHEC BLOQUANT : rien n'est publiable sans manuscrit", () => {
    const vide = buildExportChecklist(mesures(0));
    expect(cle(vide, "epub-non-vide").status).toBe("failed");
    expect(vide.blockingFailures).toContain("epub-non-vide");
    // Le vrai dégât : sans cette ligne, un dossier sans manuscrit se déclarait publiable.
    expect(vide.publishable).toBe(false);
  });

  it("0 octet ne passe pas non plus « poids sous le budget » — un vide n'est pas un léger", () => {
    expect(cle(buildExportChecklist(mesures(0)), "poids-epub").status).toBe("failed");
  });

  it("un EPUB réel coche la présence et laisse le livre publiable", () => {
    const plein = buildExportChecklist(mesures(2 * 1024 * 1024));
    expect(cle(plein, "epub-non-vide").status).toBe("passed");
    expect(plein.publishable).toBe(true);
  });

  it("sans mesure de poids, la présence est NON EXÉCUTÉE — jamais rouge, jamais verte", () => {
    expect(cle(buildExportChecklist({}), "epub-non-vide").status).toBe("not-executed");
  });
});

describe("exportChecklistSchema — un bilan ne peut pas contredire ses lignes", () => {
  /**
   * Le cas réel : la checklist est relue depuis `Edition.kdpKit` (une colonne JSON), et rien
   * ne garantit que le bilan stocké vienne du même calcul que les lignes stockées — base
   * modifiée à la main, écriture d'une version antérieure du code, sortie recopiée.
   */
  const forgee = {
    items: [
      {
        key: "epubcheck",
        label: "EPUB : zéro erreur epubcheck",
        status: "failed" as const,
        blocking: true,
        detail: "12 erreur(s).",
      },
      {
        key: "declaration-ia",
        label: "Déclaration de contenu IA pré-remplie (annexe 99 K.1)",
        status: "not-executed" as const,
        blocking: true,
        detail: "NON EXÉCUTÉ — aucune fiche produite.",
      },
      {
        key: "kindle-previewer",
        label: "Rendu validé dans Kindle Previewer",
        status: "manual" as const,
        blocking: false,
        detail: "à parcourir à la main.",
      },
    ],
    blockingFailures: [],
    notExecuted: [],
    awaitingHuman: [],
    publishable: true,
  };

  it("recalcule le bilan À LA LECTURE : le `publishable: true` forgé ne survit pas", () => {
    const relue = exportChecklistSchema.parse(forgee);
    expect(relue.publishable).toBe(false);
    expect(relue.blockingFailures).toEqual(["epubcheck"]);
    expect(relue.notExecuted).toEqual(["declaration-ia"]);
    expect(relue.awaitingHuman).toEqual(["kindle-previewer"]);
  });

  it("le fichier du kit ne peut donc PAS annoncer « tous verts » sur deux bloquants rouges", () => {
    const rendu = renderChecklistMarkdown(forgee as unknown as ExportChecklist);
    expect(rendu).not.toContain("tous les contrôles bloquants ont tourné et sont verts");
    expect(rendu).toContain("Contrôles bloquants EN ÉCHEC : epubcheck");
    expect(rendu).toContain("Publication non validée par l'outil");
  });
});

describe("buildExportChecklist — le broché n'apparaît que s'il est demandé", () => {
  it("un livre ebook seul ne porte AUCUNE ligne print : elles noieraient les vraies", () => {
    const ebookSeul = buildExportChecklist({ epub: { sizeBytes: 1024 } });
    for (const key of ["pages-minimum", "fontes-embarquees", "gpsr", "couverture-full-wrap"]) {
      expect(ebookSeul.items.some((item) => item.key === key)).toBe(false);
    }
  });

  it("un broché demandé mais non paginé déclare ses contrôles NON EXÉCUTÉS", () => {
    const print = buildExportChecklist({ print: { requested: true } });
    expect(cle(print, "pages-minimum").status).toBe("not-executed");
    expect(cle(print, "fontes-embarquees").status).toBe("not-executed");
    expect(cle(print, "gpsr").status).toBe("manual");
    expect(cle(print, "depot-legal").status).toBe("manual");
  });

  it("moins de 24 pages : échec bloquant (KDP ne relie pas)", () => {
    const court = buildExportChecklist({ print: { requested: true, pageCount: 23 } });
    expect(cle(court, "pages-minimum").status).toBe("failed");
    expect(court.blockingFailures).toContain("pages-minimum");
    expect(
      cle(buildExportChecklist({ print: { requested: true, pageCount: 24 } }), "pages-minimum")
        .status,
    ).toBe("passed");
  });

  it("un PDF sans flux de fontes est un échec bloquant — l'imprimeur substituerait", () => {
    const sansFontes = buildExportChecklist({
      print: { requested: true, pageCount: 200, fontsEmbedded: false },
    });
    expect(cle(sansFontes, "fontes-embarquees").status).toBe("failed");
  });
});

describe("toKdpChecklistItems — la projection vers packages/shared ne perd pas la nuance", () => {
  const checklist = buildExportChecklist({
    epub: { epubcheck: { errors: 2, warnings: 0 } },
    aiDisclosurePrepared: true,
  });
  const projete = toKdpChecklistItems(checklist);

  it("ne coche QUE ce qui est réellement passé", () => {
    const coches = projete.filter((item) => item.checked).map((item) => item.key);
    expect(coches).toEqual(["declaration-ia"]);
  });

  it("un NON EXÉCUTÉ ne devient jamais un `checked: true` — le vert menteur interdit", () => {
    const poids = projete.find((item) => item.key === "poids-epub");
    expect(poids?.checked).toBe(false);
    expect(poids?.status).toBe("not-executed");
  });

  it("l'état voyage tel quel : il se filtre et se compte, au lieu de vivre dans une phrase", () => {
    // Il était encodé en tête du détail (« ÉCHEC — … », « NON EXÉCUTÉ — … ») parce que le
    // schéma partagé n'avait qu'un booléen. Depuis le lot 9 il porte les quatre états, et
    // un état rangé dans une chaîne d'affichage est un état que personne ne peut compter.
    expect(projete.find((item) => item.key === "epubcheck")?.status).toBe("failed");
    expect(projete.find((item) => item.key === "kindle-previewer")?.status).toBe("manual");
    expect(projete.find((item) => item.key === "declaration-ia")?.status).toBe("passed");
    // Et le détail reste le MOTIF, sans préfixe qui doublerait l'information.
    expect(projete.find((item) => item.key === "epubcheck")?.detail).not.toMatch(/^ÉCHEC — /);
  });

  it("marque `automatic: false` sur les seules lignes qui attendent un humain", () => {
    const humaines = projete.filter((item) => !item.automatic).map((item) => item.key);
    expect(humaines).toEqual(["kindle-previewer", "select-arbitre", "titres-du-jour"]);
  });

  it("passe réellement par `checklistItemSchema` — clé inconnue impossible", () => {
    for (const item of projete) {
      expect(Object.keys(item).sort()).toEqual(
        ["automatic", "checked", "detail", "key", "label", "status"].sort(),
      );
    }
  });
});

describe("renderChecklistMarkdown — le fichier du kit dit la même chose que les données", () => {
  it("ne coche aucune case sur une checklist vide, et annonce le bilan", () => {
    const rendu = renderChecklistMarkdown(buildExportChecklist({}));
    expect(rendu).not.toContain("[x]");
    expect(rendu).toContain("NON EXÉCUTÉ");
    expect(rendu).toContain("Publication non validée par l'outil");
  });

  it("coche exactement les lignes passées, et énumère les bloquants en échec", () => {
    const rendu = renderChecklistMarkdown(
      buildExportChecklist({
        epub: { epubcheck: { errors: 4, warnings: 0 }, sizeBytes: 1024 },
        aiDisclosurePrepared: true,
      }),
    );
    expect(rendu).toContain("[x] EPUB : poids sous le budget");
    expect(rendu).toContain("✗ ÉCHEC");
    expect(rendu).toContain("Contrôles bloquants EN ÉCHEC : epubcheck");
  });
});

/**
 * La chaîne PDF print RÉELLE (docs/13 §2-§2 bis) : HTML print → Paged.js dans Chromium →
 * PDF 6×9. Ce que le test mesure : le compte de pages réel (l'autorité du full-wrap), la
 * discipline recto, les cotes physiques du PDF, et le rejet d'une couverture périmée.
 */

import { describe, expect, it, afterAll } from "vitest";
import { getRenderBrowser, closeRenderBrowser } from "@bookforge/visuals";
import {
  buildPrintHtml,
  checkPaginationBreak,
  checkPaginationComplete,
  countPrintPieces,
  coverPageCountMismatch,
  gutterIn,
  PASSES_RATTRAPAGE,
  renderPrintPdf,
  type PrintInput,
} from "./pdf.js";

/**
 * LE MANUSCRIT DE DÉMONSTRATION, RÉÉCRIT EN PARAGRAPHES.
 *
 * Il était composé de blocs `"…".repeat(180)` — c'est-à-dire de PARAGRAPHES UNIQUES de plus de
 * mille mots, hauts de plusieurs pages, ce qu'aucun texte de livre ne contient. Ce détail
 * d'écriture de fixture n'était pas anodin : Paged.js ne sait pas couper un tel bloc, sa garde
 * anti-boucle se déclenchait, et le moteur ABANDONNAIT le reste du document. Le PDF de
 * référence de ce dépôt s'arrêtait au deuxième chapitre — sans que rien ne le dise (mesuré le
 * 2026-08-10 : six pièces paginées sur huit).
 *
 * La fixture compose donc désormais comme un livre compose : des paragraphes. Le cas
 * pathologique n'est pas perdu pour autant — il a son propre test, plus bas, qui exige que la
 * rupture soit DÉTECTÉE et DITE.
 */
function paragraphes(phrase: string, nombre: number, parParagraphe = 8): string {
  const blocs: string[] = [];
  for (let i = 0; i < nombre; i += parParagraphe) {
    blocs.push(phrase.repeat(Math.min(parParagraphe, nombre - i)).trim());
  }
  return blocs.join("\n\n");
}

const livre: PrintInput = {
  title: "Guide de test",
  subtitle: "Sauvegarder ses fichiers",
  author: "Camille Verne",
  publisher: "Bee Éditions",
  language: "fr",
  year: "2026",
  aiMention: "Texte et images générés avec assistance d'une IA, sous supervision éditoriale.",
  pieces: [
    {
      position: 0,
      kind: "preambule",
      title: "Préambule",
      content: "Pourquoi ce livre existe.\n\n" + paragraphes("Un paragraphe. ", 60),
    },
    {
      position: 2,
      kind: "chapitre",
      title: "La règle 3-2-1",
      content:
        "## Le principe\n\n" +
        `${paragraphes("Une phrase de texte courant qui remplit la page. ", 180)}\n\n` +
        "{{aretenir}}\nTrois copies, deux supports, une ailleurs.\n{{/aretenir}}",
    },
    {
      position: 3,
      kind: "chapitre",
      title: "Restaurer",
      content: "## Le geste\n\n" + paragraphes("Encore du texte courant pour paginer. ", 200),
    },
  ],
  glossary: [{ term: "restauration", definition: "Le retour d'un fichier depuis sa copie." }],
};

/**
 * UNE FIXTURE FAITE POUR CASSER. Le manuscrit de démonstration compose des paragraphes tous
 * de même longueur : ses coupes tombent régulièrement, et il n'engendre jamais de veuve.
 * Celui-ci fait varier la longueur d'un paragraphe à l'autre selon un pas qui n'a pas de
 * période commune avec la hauteur de page — c'est cette irrégularité qui finit par poser une
 * ligne seule en haut d'une page, exactement comme un vrai manuscrit.
 */
function paragraphesIrreguliers(nombre: number): string {
  const blocs: string[] = [];
  for (let index = 0; index < nombre; index += 1) {
    const phrases = 3 + ((index * 7) % 11);
    blocs.push(
      `Paragraphe ${index}. ${"Une phrase de texte courant qui remplit la ligne. ".repeat(phrases)}`.trim(),
    );
  }
  return blocs.join("\n\n");
}

const livreAVeuves: PrintInput = {
  ...livre,
  title: "Le livre aux coupes irrégulières",
  pieces: [
    { position: 0, kind: "chapitre", title: "Premier", content: paragraphesIrreguliers(90) },
    { position: 1, kind: "chapitre", title: "Second", content: paragraphesIrreguliers(90) },
  ],
};

afterAll(async () => {
  await closeRenderBrowser();
});

describe("buildPrintHtml", () => {
  it("porte titre, copyright avec mention IA (N.13), pièces et lexique", () => {
    const html = buildPrintHtml(livre, new Map());
    expect(html).toContain(`class="titre-livre"`);
    expect(html).toContain("assistance d&#39;une IA");
    expect(html).toContain(`data-kind="chapitre"`);
    expect(html).toContain(`data-kind="lexique"`);
    expect(html).toContain("--gouttiere");
  });

  it("gutterIn suit le pageCount — un dos épais mange la marge (docs/13 §2 bis)", () => {
    expect(gutterIn(100)).toBeLessThan(gutterIn(300));
    expect(gutterIn(300)).toBeLessThan(gutterIn(500));
  });
});

describe("renderPrintPdf — Paged.js dans Chromium (docs/13 §2)", () => {
  it("pagine, imprime en 6×9, et rend le compte de pages RÉEL", async () => {
    const browser = await getRenderBrowser();
    const { pdf, pageCount, checks } = await renderPrintPdf(
      browser,
      buildPrintHtml(livre, new Map()),
    );

    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pageCount).toBeGreaterThanOrEqual(6);

    // Cotes physiques : 6×9 pouces = 432×648 points PostScript.
    const texte = pdf.toString("latin1");
    const mediaBox = /MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(texte);
    expect(Number(mediaBox?.[1])).toBeCloseTo(432, 0);
    expect(Number(mediaBox?.[2])).toBeCloseTo(648, 0);
    // Autant de pages PDF que de pages paginées.
    expect((texte.match(/\/Type \/Page\b/g) ?? []).length).toBe(pageCount);

    // La discipline recto est MESURÉE, et verte : chaque pièce ouvre sur un recto.
    const recto = checks.find((check) => check.check.includes("recto"));
    expect(recto?.ok, recto?.detail).toBe(true);

    // Les fontes sont EMBARQUÉES (docs/13 §2) : un PDF print sans fontes s'imprime en
    // Courier de substitution chez l'imprimeur.
    expect(texte).toMatch(/\/FontFile2?/);
  }, 180_000);

  it("la pagination insère des blanches : jamais deux ouvertures sur la même parité par hasard", async () => {
    // Un livre à UNE pièce de une page + une pièce suivante : la seconde doit ouvrir en
    // recto (page impaire), donc une blanche s'insère si nécessaire.
    const petit: PrintInput = {
      ...livre,
      pieces: [
        { position: 0, kind: "preambule", title: "Préambule", content: "Court." },
        { position: 2, kind: "chapitre", title: "Chapitre", content: "Aussi court." },
      ],
    };
    const browser = await getRenderBrowser();
    const { checks } = await renderPrintPdf(browser, buildPrintHtml(petit, new Map()));
    expect(checks.find((check) => check.check.includes("recto"))?.ok).toBe(true);
  }, 180_000);

  /**
   * LE CONTRAT TYPOGRAPHIQUE DE docs/13 §2 bis, MESURÉ.
   *
   * Le thème déclarait `orphans`, `widows`, les en-têtes courants et l'empagement ; rien ne
   * vérifiait qu'ils ressortent de la pagination. Le document dit pourquoi cela compte :
   * « sans elle, "mise en page de grande qualité" n'est pas une exigence vérifiable ».
   */
  it("mesure la macro-typographie : veuves, intertitres et empagement sont VERTS", async () => {
    const browser = await getRenderBrowser();
    const { checks } = await renderPrintPdf(browser, buildPrintHtml(livre, new Map()));

    for (const attendu of ["veuve", "intertitre orphelin", "empagement"]) {
      const controle = checks.find((check) => check.check.includes(attendu));
      expect(controle, `contrôle « ${attendu} » absent du rapport`).toBeDefined();
      expect(controle?.ok, controle?.detail).toBe(true);
    }
  }, 180_000);

  /**
   * LA VEUVE, ENGENDRÉE PUIS RATTRAPÉE.
   *
   * Le test précédent constate que la fixture ordinaire n'a pas de veuve — il ne prouve rien
   * du rattrapage, puisqu'un moteur qui ne rattrape RIEN le passe aussi. Deux corrections
   * ont d'ailleurs été livrées vertes sur ce seul constat, et ont échoué en fabrication
   * réelle (2026-08-11, lignes isolées pages 24 et 46).
   *
   * Celui-ci ferme la porte : il EXIGE que le rouge apparaisse rattrapage désarmé, puis
   * qu'il passe au vert rattrapage armé. Si un jour la fixture cesse d'engendrer sa veuve,
   * c'est la première assertion qui tombe — le test le dit, il ne devient pas silencieusement
   * vide.
   *
   * POURQUOI LA FIXTURE DÉSARME `orphans`/`widows`. Mesuré le 2026-08-11 : Paged.js les
   * honore sur un paragraphe ordinaire — 326 paragraphes sur 43 pages, zéro coupe. Une
   * fixture synthétique ne peut donc PAS engendrer de veuve naturelle, et un test qui
   * attendrait la chance serait vide. Le livre réel, lui, en a produit deux : ce sont ses
   * structures (intertitres à coller, encadrés incoupables, figures) qui poussent le moteur
   * hors de sa garde. La fixture reproduit l'ÉTAT — un fragment d'une ligne — en levant la
   * garde, ce qui met le rattrapage sur le terrain le plus défavorable : il doit renvoyer le
   * paragraphe alors que rien n'empêche le moteur de le recouper.
   */
  it("une veuve ENGENDRÉE est rouge sans rattrapage, et verte avec", async () => {
    const browser = await getRenderBrowser();
    const html = buildPrintHtml(livreAVeuves, new Map()).replace(
      "</head>",
      "<style>p { orphans: 1; widows: 1; }</style></head>",
    );

    // Entrée au dernier cran : la relance est déjà épuisée, on voit la pagination BRUTE.
    const brut = await renderPrintPdf(browser, html, PASSES_RATTRAPAGE);
    const veuveBrute = brut.checks.find((check) => check.check.includes("veuve"));
    expect(
      veuveBrute?.ok,
      "la fixture n'engendre AUCUNE veuve : ce test ne prouve plus rien, il faut la rallonger",
    ).toBe(false);

    // Rendu normal : le rattrapage relance un document NEUF portant la règle de renvoi.
    const soigne = await renderPrintPdf(browser, html);
    const veuveSoignee = soigne.checks.find((check) => check.check.includes("veuve"));
    expect(veuveSoignee?.ok, veuveSoignee?.detail).toBe(true);
  }, 300_000);
});

/**
 * LE CONTRÔLE DE COMPLÉTUDE — celui qui manquait, et que rien ne remplaçait.
 *
 * Un livre paginé à moitié laisse TOUS les autres contrôles verts : la discipline recto est
 * tenue sur les pages qui existent, l'empagement est bon, les fontes sont là, et « ≥ 24
 * pages » passe de toute façon. Le PDF s'ouvre, il est composé, et il s'arrête au milieu.
 */
describe("complétude de la pagination — le PDF contient-il tout le livre ?", () => {
  it("countPrintPieces compte TOUTES les pièces du document, liminaires et lexique compris", () => {
    const html = buildPrintHtml(livre, new Map());
    // faux-titre + page de titre + copyright + sommaire + 3 pièces + lexique = 8.
    expect(countPrintPieces(html)).toBe(8);
    // Sans lexique, une pièce de moins — le compte suit la source, il n'est pas figé.
    const sansLexique = buildPrintHtml({ ...livre, glossary: [] }, new Map());
    expect(countPrintPieces(sansLexique)).toBe(7);
  });

  it("le contrôle ROUGIT quand il manque des pièces, et NOMME les deux comptes", () => {
    const complet = checkPaginationComplete(8, 8);
    expect(complet.ok).toBe(true);

    const ampute = checkPaginationComplete(8, 5);
    expect(ampute.ok).toBe(false);
    expect(ampute.detail).toContain("5");
    expect(ampute.detail).toContain("8");
    expect(ampute.detail).toContain("amputé");

    // Un HTML sans une seule pièce n'est pas « trivialement complet » : il n'est pas un livre.
    expect(checkPaginationComplete(0, 0).ok).toBe(false);
  });

  it("checkPaginationBreak nomme l'abandon du moteur, et se tait quand il n'y en a pas", () => {
    expect(checkPaginationBreak([]).ok).toBe(true);
    const rompu = checkPaginationBreak(["Layout repeated at:"]);
    expect(rompu.ok).toBe(false);
    expect(rompu.detail).toContain("ABANDONNÉ");
  });

  it("sur le rendu RÉEL, autant de pièces paginées que le document en déclare", async () => {
    const browser = await getRenderBrowser();
    const html = buildPrintHtml(livre, new Map());
    const { checks, pageCount } = await renderPrintPdf(browser, html);
    const complet = checks.find((check) => check.check.includes("toutes les pièces"));
    expect(complet, "le contrôle de complétude est absent du rapport").toBeDefined();
    expect(complet?.ok, complet?.detail).toBe(true);
    expect(complet?.detail).toContain(`${countPrintPieces(html)} déclarées`);
    // Et le moteur n'a rien abandonné : les deux contrôles disent la même chose par deux
    // chemins différents, l'un sur le contenu, l'autre sur le diagnostic du moteur.
    const rupture = checks.find((check) => check.check.includes("abandonné"));
    expect(rupture?.ok, rupture?.detail).toBe(true);
    // 19 pages depuis D-089 : les liminaires ouvrent recto OU verso (option B, arbitrage
    // de Will), la fixture a perdu ses blanches d'imposition. La borne garde sa raison
    // d'être — un livre amputé pagine à quelques pages — sans figer l'imposition.
    expect(pageCount).toBeGreaterThan(16);
  }, 180_000);

  /**
   * LE CAS PATHOLOGIQUE, ET L'ARBITRAGE QU'IL A IMPOSÉ (D-159, 2026-08-17).
   *
   * Un paragraphe unique plus haut qu'une page : Paged.js reboucle, déclare « Layout
   * repeated » et abandonne tout ce qui suit. Le PDF sort quand même — composé, ouvrable,
   * amputé.
   *
   * **Ce test affirmait l'inverse jusqu'au 2026-08-17**, et il avait raison à sa date : avec
   * `hyphens: auto`, le moteur savait couper ce paragraphe n'importe où et le paginait
   * complet. Le passage à `hyphens: manual` lui retire cette faculté.
   *
   * POURQUOI ON A QUAND MÊME CHOISI `manual`. Mesuré sur le MANUSCRIT RÉEL du « Second »,
   * treize pièces :
   *   hyphens:auto   → 96 pages, aucune pièce manquante, mais du texte composé HORS de la
   *                    colonne imprimée en pages 40 et 86 — donc absent du PDF, en silence.
   *   hyphens:manual → 98 pages, aucune pièce manquante, aucun texte hors page, aucun abandon.
   *
   * L'arbitrage n'est donc pas « perdre du texte » contre « abandonner ». Il est : perdre du
   * texte EN SILENCE sur un livre réel, contre abandonner BRUYAMMENT sur une entrée qu'aucun
   * livre écrit ne produit. Un paragraphe de mille mots d'un seul tenant n'existe pas dans un
   * ouvrage ; une phrase avalée à la jonction de deux pages, si — elle était dans le livre
   * imprimé.
   *
   * Ce que le test exige désormais : que l'abandon soit DÉTECTÉ, NOMMÉ, et BLOQUANT. Un
   * `blocking` non renseigné vaut bloquant (`check.blocking !== false`) : la fabrication
   * s'arrête. Jamais un livre amputé livré sans que rien ne le dise.
   */
  it("l entrée pathologique fait abandonner le moteur — et l abandon est BRUYANT et BLOQUANT (D-159)", async () => {
    const pathologique: PrintInput = {
      ...livre,
      pieces: [
        {
          position: 0,
          kind: "chapitre",
          title: "Le bloc incoupable",
          // Un SEUL paragraphe de plus de mille mots : plusieurs pages sans une coupure.
          // C'est mot pour mot ce que la fixture de ce fichier contenait jusqu'au 2026-08-10.
          content:
            "## Un seul souffle\n\n" +
            "Une phrase de texte courant qui remplit la page. ".repeat(180),
        },
        {
          position: 1,
          kind: "chapitre",
          title: "Ce chapitre disparaît",
          content: "## Après le bloc\n\nCe texte n'atteint jamais le PDF.",
        },
      ],
    };
    const browser = await getRenderBrowser();
    const html = buildPrintHtml(pathologique, new Map());
    const { checks } = await renderPrintPdf(browser, html);

    const rupture = checks.find((check) => check.check.includes("abandonné"));
    // L'abandon a bien lieu — et il est VU. C'est cela qui est garanti, pas son absence.
    expect(rupture, "le contrôle d'abandon doit exister").toBeDefined();
    expect(rupture?.ok, "l'abandon doit être signalé, pas passé sous silence").toBe(false);
    expect(rupture?.detail).toContain("ABANDONNÉ");

    // Et il est BLOQUANT : `blocking` non renseigné vaut bloquant côté fabrication.
    expect(rupture?.blocking).not.toBe(false);

    // La gravité est mesurée, pas seulement la détection : ce qui suit manque vraiment.
    const complet = checks.find((check) => check.check.includes("toutes les pièces"));
    expect(complet?.ok, complet?.detail).toBe(false);
    expect(complet?.detail).toContain(`${countPrintPieces(html)} déclarées`);
  }, 180_000);

  /**
   * LE CONTRAT QUI COMPTE VRAIMENT : un livre de forme NORMALE — des paragraphes d'écrivain,
   * pas un bloc de mille mots — pagine complet ET ne perd rien hors de la colonne.
   *
   * Ce test est le pendant du précédent. Sans lui, on aurait acté qu'une entrée pathologique
   * échoue bruyamment sans jamais vérifier que le cas nominal, lui, passe.
   */
  it("un livre de forme normale pagine complet, sans un mot hors de la colonne (D-159)", async () => {
    const normal: PrintInput = {
      ...livre,
      pieces: Array.from({ length: 4 }, (_, index) => ({
        position: index,
        kind: "chapitre",
        title: `Chapitre ${index + 1}`,
        content:
          `## Un intertitre\n\n` +
          Array.from(
            { length: 9 },
            (_, p) =>
              `Voici le paragraphe ${p + 1} de ce chapitre, écrit comme on écrit un livre : ` +
              `des phrases de longueur ordinaire, une ponctuation régulière, et des mots que ` +
              `la langue française produit vraiment. Il tient sur quelques lignes et se coupe ` +
              `sans difficulté à la fin d'une page.`,
          ).join("\n\n"),
      })),
    };
    const browser = await getRenderBrowser();
    const html = buildPrintHtml(normal, new Map());
    const { checks } = await renderPrintPdf(browser, html);

    const rupture = checks.find((check) => check.check.includes("abandonné"));
    expect(rupture?.ok, rupture?.detail).toBe(true);

    const complet = checks.find((check) => check.check.includes("toutes les pièces"));
    expect(complet?.ok, complet?.detail).toBe(true);

    // LE contrôle né de cette session : rien ne doit être poussé hors de la page.
    const horsPage = checks.find((check) => check.check.includes("hors de la page"));
    expect(horsPage, "le contrôle de perte silencieuse doit exister").toBeDefined();
    expect(horsPage?.ok, horsPage?.detail).toBe(true);
  }, 180_000);
});

describe("coverPageCountMismatch — l'ordre imposé de docs/13 §2", () => {
  it("accepte un écart sous la tolérance du dos (D-029 : 0,5 mm ≈ 9 pages)", () => {
    expect(coverPageCountMismatch(31, 35)).toBeUndefined();
  });

  it("REJETTE un full-wrap composé sur un compte périmé, avec le motif", () => {
    const motif = coverPageCountMismatch(31, 60);
    expect(motif).toContain("31");
    expect(motif).toContain("60");
    expect(motif).toContain("recomposée");
  });
});

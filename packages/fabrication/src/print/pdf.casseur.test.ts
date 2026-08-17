/**
 * RELECTURE ADVERSARIALE — LE PRINT (docs/17 §5, rôle « casseur », lot 6).
 *
 * Sans Chromium (les intégrations réelles existent déjà) : on attaque les fonctions
 * pures — gouttière, HTML print, tolérance du full-wrap — et on DOCUMENTE le trou
 * estimation/réel de la gouttière.
 */

import { describe, expect, it } from "vitest";
import {
  buildPrintHtml,
  coverPageCountMismatch,
  gutterIn,
  marquerOuverture,
  type PrintInput,
} from "./pdf.js";

const entree = (surcharges: Partial<PrintInput> = {}): PrintInput => ({
  title: "Le Livre du Casseur",
  author: "Plume Test",
  publisher: "Bee Éditions",
  language: "fr",
  year: "2026",
  aiMention: "Texte généré avec assistance IA, sous supervision humaine.",
  pieces: [{ position: 1, kind: "chapitre", title: "Un", content: "Corps un." }],
  glossary: [],
  ...surcharges,
});

/* ================================================================ gouttière */

describe("gutterIn — les paliers 150 / 400 au compte exact", () => {
  it("150 → 0,5 ; 151 → 0,625 ; 400 → 0,625 ; 401 → 0,75 — tient", () => {
    expect(gutterIn(150)).toBe(0.5);
    expect(gutterIn(151)).toBe(0.625);
    expect(gutterIn(400)).toBe(0.625);
    expect(gutterIn(401)).toBe(0.75);
  });

  it("NaN tombe dans le palier LE PLUS LARGE (0,75) sans un mot — documenté", () => {
    // gutterIn ne valide rien : NaN échoue aux deux comparaisons et hérite de 0,75.
    // Inoffensif tant que l'appelant passe par estimatePageCount (qui valide), mais
    // la fonction est exportée : noté.
    expect(gutterIn(Number.NaN)).toBe(0.75);
  });
});

/* ================================================================= lettrine */

/**
 * LA LETTRINE N'APPARTIENT QU'AU PREMIER PARAGRAPHE (D-104).
 *
 * Le thème visait `p:first-child`, et Paged.js reconstruit `.corps` dans CHAQUE page :
 * chaque page avait donc son « premier paragraphe », et la lettrine s'y reposait — un
 * « P » de trois lignes en tête de la page 14, relevé par le juge de maquette. La marque
 * vient maintenant de la SOURCE, où il n'y a qu'un premier paragraphe.
 */
describe("marquerOuverture — un seul paragraphe porte la lettrine", () => {
  /** Un premier paragraphe ASSEZ LONG porte la lettrine, et lui seul. */
  const LONG =
    "Ce premier paragraphe est délibérément assez long pour remplir les trois lignes de " +
    "renfoncement qu'une lettrine réclame, sans quoi le paragraphe suivant y remonterait.";

  it("marque le PREMIER paragraphe, et lui seul", () => {
    const corps = marquerOuverture(`<p>${LONG}</p><p>Deux.</p><p>Trois.</p>`);
    expect(corps).toBe(`<p data-ouverture="1">${LONG}</p><p>Deux.</p><p>Trois.</p>`);
    expect([...corps.matchAll(/data-ouverture/g)]).toHaveLength(1);
  });

  it("préserve les attributs déjà posés sur ce paragraphe", () => {
    // Le rendu du pivot pose ses propres attributs ; les écraser perdrait une ancre ou
    // une référence de figure.
    expect(marquerOuverture(`<p class="intro" id="a">${LONG}</p>`)).toBe(
      `<p data-ouverture="1" class="intro" id="a">${LONG}</p>`,
    );
  });

  /* ------------------------------------------------------- le chapô (2026-08-17) */

  /**
   * Huit chapitres du « Second » sur neuf ouvrent par une phrase de 48 à 83 signes.
   * Une lettrine de trois lignes posée là laissait deux lignes de renfoncement vides, où le
   * paragraphe SUIVANT remontait avec son alinéa : une ligne courte, un blanc, puis un
   * alinéa au milieu de nulle part — sur la page la plus regardée de chaque chapitre.
   */
  it("un premier paragraphe COURT devient un chapô, et la lettrine passe au suivant", () => {
    const corps = marquerOuverture(
      `<p>Votre second ne vous a pas déçu. Il vous a obéi.</p><p>${LONG}</p><p>Trois.</p>`,
    );
    expect(corps).toBe(
      `<p data-chapo="1">Votre second ne vous a pas déçu. Il vous a obéi.</p>` +
        `<p data-ouverture="1">${LONG}</p><p>Trois.</p>`,
    );
    expect([...corps.matchAll(/data-ouverture="1"/g)]).toHaveLength(1);
    expect([...corps.matchAll(/data-chapo="1"/g)]).toHaveLength(1);
  });

  it("un chapô SANS suite garde la lettrine — mieux vaut une lettrine imparfaite qu'un chapô orphelin", () => {
    const corps = marquerOuverture("<p>Une seule phrase.</p>");
    expect(corps).toBe(`<p data-ouverture="1">Une seule phrase.</p>`);
    expect(corps).not.toContain("data-chapo");
  });

  it("mesure le texte VISIBLE, pas la longueur du HTML — les balises ne comptent pas", () => {
    // Un paragraphe court alourdi de balises reste un chapô : c'est ce que LIT le lecteur
    // qui décide, pas ce qu'écrit le générateur.
    const corps = marquerOuverture(
      `<p><em>Court.</em> <strong>Mais</strong> <em>balisé</em>.</p><p>${LONG}</p>`,
    );
    expect(corps).toContain("data-chapo");
  });

  it("ne confond pas `<p>` avec une balise qui COMMENCE par p", () => {
    // `<picture>`, `<pre>` : sans la garde sur le caractère suivant, la marque se posait
    // sur la première balise venue et le vrai paragraphe restait nu.
    const corps = marquerOuverture("<pre>code</pre><p>Le vrai premier.</p>");
    expect(corps).toBe(`<pre>code</pre><p data-ouverture="1">Le vrai premier.</p>`);
  });

  it("rend un corps SANS paragraphe inchangé, sans lever", () => {
    // Une pièce faite d'une seule figure ou d'une liste : rien à marquer, et surtout pas
    // de plantage de la fabrication pour si peu.
    expect(marquerOuverture("<ul><li>Un</li></ul>")).toBe("<ul><li>Un</li></ul>");
  });

  it("le HTML print réel porte la marque une fois par pièce", () => {
    const html = buildPrintHtml(
      entree({
        pieces: [
          { position: 1, kind: "chapitre", title: "Un", content: "Alpha.\n\nBêta.\n\nGamma." },
          { position: 2, kind: "chapitre", title: "Deux", content: "Delta.\n\nEpsilon." },
        ],
      }),
      new Map(),
    );
    // `data-ouverture="1"` et non `data-ouverture` : le thème est inliné dans le document,
    // et son sélecteur — comme les commentaires qui l'expliquent — cite l'attribut nu.
    // Compter le nom seul revenait à compter la feuille de style avec les paragraphes.
    // Deux chapitres, deux ouvertures — pas une par paragraphe, pas une par page.
    expect([...html.matchAll(/data-ouverture="1"/g)]).toHaveLength(2);
  });
});

describe("gouttière : estimée à la première passe, RECALÉE sur le compte réel (B10 corrigé)", () => {
  it("CORRIGÉ (B10) : `pageCountOverride` compose la gouttière du VRAI palier — la deuxième passe du worker s'en sert", () => {
    // La sentinelle d'origine a documenté la gouttière FIGÉE sur l'estimation : un livre
    // estimé sous 150 pages qui en pagine 160 partait relié avec 0,5 po au lieu de
    // 0,625. Depuis : `buildPrintHtml` accepte le compte MESURÉ (`pageCountOverride`),
    // et `runPrintFabrication` re-rend le HTML quand le palier mesuré diffère du palier
    // estimé — même logique de deuxième passe que le dos (docs/13 §2).
    const petit = buildPrintHtml(
      entree({ pieces: [{ position: 1, kind: "chapitre", title: "Un", content: "Court." }] }),
      new Map(),
      { pageCountOverride: 150 },
    );
    expect(petit).toContain("--gouttiere: 0.5in");
    const grand = buildPrintHtml(
      entree({ pieces: [{ position: 1, kind: "chapitre", title: "Un", content: "Court." }] }),
      new Map(),
      { pageCountOverride: 160 },
    );
    expect(grand).toContain("--gouttiere: 0.625in");
    // La frontière de palier reste au compte près — c'est le compte RÉEL qui la franchit
    // désormais, plus une estimation au mot près.
    expect(gutterIn(150)).toBe(0.5);
    expect(gutterIn(151)).toBe(0.625);
  });

  it("l'estimation compte les BALISES comme des mots : {{fig:x}} et {{aretenir}} gonflent le compte — documenté", () => {
    // pdf.ts:126-128 : `piece.content.split(/\s+/).length` — le pivot brut, balises et
    // syntaxe Markdown comprises, LÀ où countWords (shared) nettoie d'abord. L'écart
    // pousse l'estimation vers le haut ; combiné au palier figé ci-dessus, il peut
    // faire franchir un palier de gouttière à un livre qui ne le franchit pas.
    const contenu = "{{aretenir}} Un mot. {{/aretenir}} {{fig:schema-x}}";
    expect(contenu.split(/\s+/).length).toBe(5); // 5 « mots »… dont 2 réels seulement
  });
});

/* ============================================================== le HTML print */

describe("buildPrintHtml — glossaire vide et données hostiles", () => {
  it("0 terme : AUCUNE section lexique (pas de <h1>Lexique</h1> orphelin) — tient", () => {
    const html = buildPrintHtml(entree({ glossary: [] }), new Map());
    expect(html).not.toContain('data-kind="lexique"');
    expect(html).not.toContain(">Lexique<");
  });

  it("titre, auteur et mention IA hostiles au XML sont échappés — tient", () => {
    const html = buildPrintHtml(
      entree({
        title: `L'attaque <"parfaite"> & Cie`,
        author: `Plume <script>alert(1)</script>`,
        aiMention: `Mention & <fin>`,
      }),
      new Map(),
    );
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("L&#39;attaque &lt;&quot;parfaite&quot;&gt; &amp; Cie");
    expect(html).toContain("Mention &amp; &lt;fin&gt;");
  });

  it("le print rend les termes de lexique en EMPHASE, jamais en lien (rien à cliquer sur papier) — tient", () => {
    const html = buildPrintHtml(
      entree({
        pieces: [{ position: 1, kind: "chapitre", title: "Un", content: "Le {{lexique:cloud}}." }],
        glossary: [{ term: "cloud", definition: "déf." }],
      }),
      new Map(),
    );
    expect(html).toContain('<em class="lexique">cloud</em>');
    expect(html).not.toContain('<a class="lexique"');
  });

  it("l'ISBN absent n'imprime AUCUNE ligne ISBN vide — tient", () => {
    expect(buildPrintHtml(entree(), new Map())).not.toContain("ISBN");
  });
});

/* ============================================================== le full-wrap */

describe("coverPageCountMismatch — la tolérance du dos aux frontières exactes", () => {
  it("±8 pages : accepté ; ±9 pages : rejeté — dans les deux sens", () => {
    expect(coverPageCountMismatch(150, 158)).toBeUndefined();
    expect(coverPageCountMismatch(150, 142)).toBeUndefined();
    expect(coverPageCountMismatch(150, 159)).toMatch(/dos serait faux/);
    expect(coverPageCountMismatch(150, 141)).toMatch(/dos serait faux/);
  });

  it("écart nul : accepté, évidemment", () => {
    expect(coverPageCountMismatch(200, 200)).toBeUndefined();
  });

  it("le message nomme les DEUX comptes — celui de la couverture et le réel", () => {
    const message = coverPageCountMismatch(140, 160);
    expect(message).toContain("140");
    expect(message).toContain("160");
  });

  it("la tolérance du DOS (±8) ne couvre PAS le palier de GOUTTIÈRE : 145 estimé / 151 réel passe le check dos mais change de gouttière — documenté", () => {
    // L'écart 145→151 est « le même livre » pour le dos (6 ≤ 8)… et deux livres
    // différents pour la gouttière (0,5 → 0,625). Le seul contrôle existant laisse
    // donc passer précisément le cas que le défaut de gouttière ci-dessus imprime mal.
    expect(coverPageCountMismatch(145, 151)).toBeUndefined();
    expect(gutterIn(145)).not.toBe(gutterIn(151));
  });
});

/**
 * LES LIMINAIRES DU PRINT (docs/09 §1 et §3).
 *
 * Le tableau de docs/09 §1 est contractuel : faux-titre en page 1, page de titre en 3,
 * copyright en 4, message aux lecteurs en 5, sommaire en 7. Le PDF n'avait NI faux-titre NI
 * sommaire — un guide pratique imprimé sans table des matières, ce qu'aucun test ne
 * regardait parce qu'aucun ne lisait la liste des sections produites.
 *
 * Le sommaire est « généré, jamais écrit » (docs/09 §1) : il se déduit des pièces, donc il
 * ne peut pas mentir sur le nombre de chapitres. Ses numéros de page viennent de
 * `target-counter`, résolu par Paged.js à la pagination — un sommaire dont les numéros
 * seraient composés à la main serait faux dès la première réimpression.
 */
describe("liminaires du PDF print (docs/09 §1)", () => {
  const livre: PrintInput = {
    title: "Déployer l'IA",
    subtitle: "Sans y laisser son équipe",
    author: "Claire Vasseur",
    publisher: "SAS AXION-IA",
    language: "fr",
    year: "2026",
    aiMention: "Texte assisté par IA.",
    pieces: [
      { position: 1, kind: "introduction", title: "Introduction", content: "Ouverture." },
      { position: 2, kind: "chapitre", title: "Le premier pas", content: "Corps." },
      { position: 3, kind: "chapitre", title: "Le deuxième pas", content: "Corps." },
    ],
    glossary: [],
  };

  it("compose un FAUX-TITRE avant la page de titre — c'est lui qui cale la pagination", () => {
    const html = buildPrintHtml(livre, new Map());
    const fauxTitre = html.indexOf('class="piece faux-titre belle-page"');
    const pageDeTitre = html.indexOf('class="piece page-de-titre belle-page"');
    expect(fauxTitre, "aucun faux-titre composé").toBeGreaterThan(-1);
    expect(fauxTitre).toBeLessThan(pageDeTitre);
  });

  it("génère un SOMMAIRE à partir des pièces, jamais écrit à la main", () => {
    const html = buildPrintHtml(livre, new Map());
    expect(html).toContain('data-kind="sommaire"');
    // Une entrée par pièce, ancrée sur la pièce elle-même.
    for (const piece of livre.pieces) {
      expect(html).toContain(piece.title);
    }
    const entrees = (html.match(/class="entree-sommaire"/g) ?? []).length;
    expect(entrees).toBe(livre.pieces.length);
  });

  it("le sommaire s'ADAPTE au nombre réel de chapitres", () => {
    // « s'adapte au nombre réel de chapitres » (docs/09 §1) : la garantie tient parce que
    // le sommaire est dérivé, pas saisi.
    const court = buildPrintHtml({ ...livre, pieces: [livre.pieces[0]!] }, new Map());
    expect((court.match(/class="entree-sommaire"/g) ?? []).length).toBe(1);
  });

  it("les liminaires sont dans l'ORDRE de docs/09 §1", () => {
    const html = buildPrintHtml(livre, new Map());
    const rang = (marqueur: string): number => html.indexOf(marqueur);
    const ordre = [
      rang('class="piece faux-titre belle-page"'),
      rang('class="piece page-de-titre belle-page"'),
      rang('class="piece copyright"'),
      rang('data-kind="sommaire"'),
    ];
    for (const position of ordre) expect(position).toBeGreaterThan(-1);
    // Strictement croissant : un liminaire hors d'ordre se voit à l'impression, jamais avant.
    expect([...ordre].sort((a, b) => a - b)).toEqual(ordre);
  });
});

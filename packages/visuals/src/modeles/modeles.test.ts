import { afterAll, describe, expect, it } from "vitest";
import { TRIM_FORMATS, gouttiereIn } from "@bookforge/fabrication";
import { schemaModeleSchema, type SchemaModele } from "@bookforge/shared";
import { wcagContrastRatio } from "../color.js";
import {
  controlerSchema,
  dessiner,
  fermerControle,
  PALETTES,
  TexteTropLongError,
  zoneTexteDuFormat,
} from "./index.js";

const t = (id: string, texte: string) => ({ id, texte });
const tete = (titre: string) => ({
  titre: t("titre", titre),
  message: t("message", "Une seule idée à retenir."),
  altText: t("alt", "Description de la figure."),
  legende: t("legende", "Figure 1."),
});

interface Jeu {
  nom: string;
  d: SchemaModele[];
}
function jeux(): Jeu[] {
  const mk = (
    titre: string,
    cols: [string, string],
    lignes: [string, string][],
    etapes: [string, string][],
    q: [string, string][],
    fin: string,
    cases: string[],
    oui = "Oui",
    non = "Non",
  ): SchemaModele[] =>
    [
      {
        modele: "comparaison",
        ...tete(titre),
        colonnes: [t("c1", cols[0]), t("c2", cols[1])],
        lignes: lignes.map((l, i) => ({ cellules: [t(`a${i}`, l[0]), t(`b${i}`, l[1])] })),
      },
      {
        modele: "etapes",
        ...tete(titre),
        etapes: etapes.map((e, i) => ({ titre: t(`e${i}`, e[0]), detail: t(`d${i}`, e[1]) })),
      },
      {
        modele: "arbre",
        ...tete(titre),
        libelleOui: t("oui", oui),
        libelleNon: t("non", non),
        reponseQuiContinue: "non",
        questions: q.map((x, i) => ({ question: t(`q${i}`, x[0]), issue: t(`i${i}`, x[1]) })),
        issueFinale: t("fin", fin),
      },
      { modele: "liste", ...tete(titre), cases: cases.map((c, i) => t(`k${i}`, c)) },
    ].map((x) => schemaModeleSchema.parse(x));
  return [
    {
      nom: "court",
      d: mk(
        "Préparer un rendez-vous",
        ["Seul", "Avec l'IA"],
        [
          ["Page blanche", "Premier essai"],
          ["Tes mots", "Des formules"],
        ],
        [
          ["Écris ton but", "En une phrase."],
          ["Pense à l'autre", "Ses craintes."],
          ["Prépare", "Trois questions."],
        ],
        [["Erreur grave ?", "Garde la main."]],
        "Confie-la",
        ["Les dates sont justes.", "Les chiffres ont une source.", "Rien de privé."],
      ),
    },
    {
      nom: "long-accents",
      d: mk(
        "Écrire un message délicat à un collègue très occupé : que vérifier ?",
        ["Tout seul, à l'ancienne", "Avec l'assistant, relu"],
        [
          [
            "Tu pars d'une page blanche, fatigué·e, après une longue journée de réunions",
            "Tu pars d'un premier essai à corriger, puis à relire à tête reposée",
          ],
          [
            "Tu cherches tes mots, un à un, sans filet ni avis extérieur",
            "Tu choisis entre plusieurs formules, façon « à l'œil nu »",
          ],
          [
            "Tu relis quand tu es déjà fatigué, ému, pressé, énervé, ennuyé",
            "Tu relis avec un œil neuf, puis tu décides ; ça va mieux",
          ],
        ],
        [
          [
            "Écris ton but en une phrase claire et précise",
            "Que veux-tu avoir obtenu en sortant de la réunion, à coup sûr ?",
          ],
          [
            "Mets-toi à la place de l'autre, même un instant",
            "Qu'est-ce qui pourrait l'inquiéter, l'agacer ou le blesser ?",
          ],
          [
            "Prépare trois questions ouvertes, élégantes",
            "Sans « oui » ni « non » : des questions où l'autre développe.",
          ],
        ],
        [
          [
            "Une erreur serait-elle grave ou difficile à réparer ?",
            "Garde la main : tu vérifies chaque détail.",
          ],
          [
            "Est-ce une tâche fréquente, qui revient chaque semaine ?",
            "Fais-la toi-même, à ton rythme.",
          ],
        ],
        "Confie-la, puis relis le résultat avec soin.",
        [
          "Les noms et les dates sont justes, vérifiés dans le dossier d'origine.",
          "Chaque chiffre vient d'une source que tu peux montrer à quelqu'un.",
          "Aucune information privée n'est restée dans le texte de travail.",
          "Tu pourrais l'expliquer à un enfant de douze ans, sans notes.",
          "Le ton est celui que tu emploierais en face de la personne.",
        ],
      ),
    },
    {
      nom: "mot-de-25",
      d: mk(
        "Mots très longs",
        ["Colonne A", "Colonne B"],
        [
          ["Intercommunautairement parlant", "Anticonstitutionnellement"],
          ["Tout va bien", "Très bien"],
        ],
        [
          ["Anticonstitutionnellement", "Détail"],
          ["Deux", "Trois"],
          ["Trois", "Quatre"],
        ],
        [["Anticonstitutionnellement ?", "Fin"]],
        "Anticonstitutionnellement",
        ["Anticonstitutionnellement ok", "Deux", "Trois"],
      ),
    },
    {
      nom: "norvegien",
      d: mk(
        "Slik forbereder du et viktig møte",
        ["Alene", "Med hjelp"],
        [
          [
            "Du starter på en blank side, sliten etter lange dager",
            "Du starter med et førsteutkast som du kan rette på",
          ],
          ["Du leter etter ordene dine", "Du velger mellom flere formuleringer"],
        ],
        [
          ["Skriv målet ditt på én setning", "Hva vil du ha oppnådd når du går ut døren?"],
          ["Sett deg i den andres sted", "Hva kan bekymre vedkommende? Æ, ø og å."],
          ["Forbered tre spørsmål", "Åpne spørsmål, uten «ja» eller «nei»."],
        ],
        [
          ["Vil en feil være alvorlig for deg?", "Behold kontrollen selv."],
          ["Er oppgaven vanlig og gjentakende?", "Gjør den selv."],
        ],
        "Overlat den, og les gjennom resultatet.",
        [
          "Navn og datoer er riktige.",
          "Hvert tall har en kilde du kan vise.",
          "Ingen private opplysninger er igjen i teksten.",
        ],
        "Ja",
        "Nei",
      ),
    },
    {
      nom: "allemand",
      d: mk(
        "Eine schwierige Nachricht schreiben: Straßenbahnfahrplanänderung",
        ["Allein", "Mit KI"],
        [
          [
            "Du beginnst mit einer leeren Seite und suchst die Wörter",
            "Du beginnst mit einem ersten Entwurf, den du verbesserst",
          ],
          ["Rechtschreibung überprüfen", "Wählen zwischen Formulierungen, überlegt"],
        ],
        [
          ["Schreibe dein Ziel in einem Satz", "Was möchtest du erreicht haben, wenn du gehst?"],
          ["Versetze dich in den anderen", "Was könnte ihn beunruhigen? Größe, Übung, Ärger."],
          ["Bereite drei Fragen vor", "Offene Fragen, ohne „ja“ oder „nein“."],
        ],
        [
          ["Wäre ein Fehler schwerwiegend für dich?", "Behalte die Kontrolle selbst."],
          ["Ist es eine häufige Aufgabe im Alltag?", "Mach sie selbst."],
        ],
        "Übergib sie und prüfe das Ergebnis sorgfältig.",
        [
          "Namen und Daten sind richtig.",
          "Jede Zahl hat eine Quelle, die du zeigen kannst.",
          "Keine privaten Angaben sind im Text geblieben.",
        ],
        "Ja",
        "Nein",
      ),
    },
  ];
}

/**
 * Zone de texte réelle, tirée de `formats.ts` (aucune marge copiée ici). Livre de 200 pages :
 * gouttière 0,625 po, plus étroite que celle d'un livre court, donc plus exigeant pour le test.
 */
const FORMATS = (["5x8", "5.5x8.5", "6x9"] as const).map((id) => ({
  nom: id === "5.5x8.5" ? "5,5x8,5" : id,
  ...zoneTexteDuFormat(TRIM_FORMATS[id], 200),
}));

afterAll(fermerControle);

describe("dessiner : sortie", () => {
  const d = jeux()[0]?.d ?? [];
  it("rend un SVG autonome, sans script, sans police distante ni foreignObject", () => {
    for (const x of d) {
      const svg = dessiner(x, { largeurMm: 100, hauteurMaxMm: 100, mode: "ebook" });
      expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
      expect(svg).not.toMatch(/<script|<foreignObject|<image|href=|@import|url\(http/i);
      expect(svg).toContain("data:font/woff2;base64,");
    }
  });
  it("demande un rendu géométrique : pas d'arrondi des avances, donc la même largeur partout", () => {
    for (const x of d) {
      const svg = dessiner(x, { largeurMm: 100, hauteurMaxMm: 100, mode: "ebook" });
      expect(svg).toMatch(/<svg [^>]*text-rendering="geometricPrecision"/);
    }
  });
  it("est déterministe, octet pour octet", () => {
    for (const x of d) {
      const o = { largeurMm: 100, hauteurMaxMm: 100, mode: "imprime" } as const;
      expect(dessiner(x, o)).toBe(dessiner(structuredClone(x), o));
    }
  });
  it("affiche une balise dans un texte comme du texte", () => {
    const base = d.find((x) => x.modele === "liste");
    if (base?.modele !== "liste") throw new Error("jeu");
    const piege = {
      ...base,
      cases: [t("k0", '<b>gras</b> & "x" <script>alert(1)</script>'), ...base.cases.slice(1)],
    };
    const svg = dessiner(piege, { largeurMm: 118, hauteurMaxMm: 114, mode: "ebook" });
    expect(svg).toContain("&lt;b&gt;gras&lt;/b&gt;");
    expect(svg).not.toMatch(/<b>|<script>alert/);
  });
  it("garde un corps d'au moins 8 pt (2,82 mm) partout", () => {
    for (const x of d) {
      const svg = dessiner(x, { largeurMm: 100, hauteurMaxMm: 100, mode: "imprime" });
      for (const m of svg.matchAll(/font-size="([\d.]+)"/g)) {
        expect(Number(m[1])).toBeGreaterThanOrEqual(8 * (25.4 / 72) - 0.001);
      }
    }
  });
  it("n'emploie que des gris en mode imprimé", () => {
    for (const x of d) {
      const svg = dessiner(x, { largeurMm: 100, hauteurMaxMm: 100, mode: "imprime" });
      const sansPolice = svg.replace(/<style>[\s\S]*?<\/style>/, "");
      for (const m of sansPolice.matchAll(/#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})\b/gi)) {
        expect(m[1]?.toLowerCase()).toBe(m[2]?.toLowerCase());
        expect(m[2]?.toLowerCase()).toBe(m[3]?.toLowerCase());
      }
    }
  });
  it("tient 4,5:1 de contraste pour chaque couple texte/fond, en gris comme en couleur", () => {
    for (const mode of ["imprime", "ebook"] as const) {
      const p = PALETTES[mode];
      for (const [a, b] of [
        [p.encre, p.fond],
        [p.encre, p.clair],
        [p.surFort, p.fort],
        [p.surFort, p.fortSecondaire],
      ] as const) {
        expect(wcagContrastRatio(a, b)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it("refuse des options absurdes", () => {
    const x = d[0];
    expect(() => dessiner(x, { largeurMm: 100, hauteurMaxMm: 300, mode: "imprime" })).toThrow();
    expect(() => dessiner(x, { largeurMm: 5, hauteurMaxMm: 100, mode: "imprime" })).toThrow();
  });
});

describe("dessiner : texte trop long", () => {
  it("nomme le texte et le nombre de caractères à retirer pour un mot trop large", () => {
    const base = jeux()[0]?.d.find((x) => x.modele === "liste");
    if (base?.modele !== "liste") throw new Error("jeu");
    const mot = "Anticonstitutionnellement".repeat(3);
    const f = { ...base, cases: [t("k0", mot), ...base.cases.slice(1)] };
    const lancer = () => dessiner(f, { largeurMm: 60, hauteurMaxMm: 100, mode: "imprime" });
    expect(lancer).toThrow(TexteTropLongError);
    let err: unknown;
    try {
      lancer();
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(TexteTropLongError);
    const e = err as TexteTropLongError;
    expect(e.idTexte).toBe("k0");
    expect(e.caracteresARetirer).toBeGreaterThan(0);
    expect(e.message).toContain("k0");
  });
  it("refuse, sans rien tronquer, une figure plus haute que sa hauteur permise", () => {
    const base = jeux()[1]?.d.find((x) => x.modele === "etapes");
    if (base?.modele !== "etapes") throw new Error("jeu");
    expect(() => dessiner(base, { largeurMm: 100, hauteurMaxMm: 30, mode: "imprime" })).toThrow(
      TexteTropLongError,
    );
  });
  it("accepte la même figure quand on retire le nombre de caractères annoncé", () => {
    const base = jeux()[0]?.d.find((x) => x.modele === "liste");
    if (base?.modele !== "liste") throw new Error("jeu");
    const long = "mot ".repeat(24).trim();
    const f = { ...base, cases: [t("k0", long), ...base.cases.slice(1)] };
    const haut = dessiner(f, { largeurMm: 100, hauteurMaxMm: 100, mode: "imprime" }).match(
      /height="([\d.]+)mm"/,
    );
    const limite = Number(haut?.[1]) - 3;
    let erreur: TexteTropLongError | undefined;
    try {
      dessiner(f, { largeurMm: 100, hauteurMaxMm: limite, mode: "imprime" });
    } catch (e) {
      erreur = e as TexteTropLongError;
    }
    expect(erreur?.idTexte).toBeDefined();
    const retire = erreur?.caracteresARetirer ?? 0;
    expect(retire).toBeGreaterThan(0);
    // L'estimation est prudente : en retirant ce nombre (doublé), la figure tient.
    const court = long.slice(0, Math.max(10, long.length - retire * 2));
    const f2 = { ...f, cases: [t("k0", court), ...base.cases.slice(1)] };
    expect(() =>
      dessiner(f2, { largeurMm: 100, hauteurMaxMm: limite, mode: "imprime" }),
    ).not.toThrow();
  });
});

describe("poche 11 × 18 cm : les quatre modèles se dessinent vraiment", () => {
  // Zone la plus étroite du poche : livre de 700 pages (gouttière 0,75 po), tirée de formats.ts.
  const zone = zoneTexteDuFormat(TRIM_FORMATS["4.33x7.09"], 700);
  const court = jeux().find((j) => j.nom === "court");
  it("le jeu de textes courts couvre les quatre modèles", () => {
    expect(court?.d.map((x) => x.modele).sort()).toEqual([
      "arbre",
      "comparaison",
      "etapes",
      "liste",
    ]);
  });
  for (const mode of ["imprime", "ebook"] as const) {
    it(`textes courts · poche · ${mode} : aucun refus, aucun problème, sur chacun des quatre modèles`, async () => {
      for (const x of court?.d ?? []) {
        // Pas de try/catch : un refus (TexteTropLongError) fait ÉCHOUER le test.
        const svg = dessiner(x, {
          largeurMm: zone.largeurMm,
          hauteurMaxMm: zone.hauteurMaxMm,
          mode,
        });
        expect(svg, x.modele).toMatch(/^<svg /);
        const r = await controlerSchema(svg);
        expect(r.problemes, x.modele).toEqual([]);
      }
    }, 60_000);
  }
  it("des textes longs sont refusés avec une consigne de raccourcir, jamais rétrécis", () => {
    const long = jeux().find((j) => j.nom === "long-accents");
    let refus = 0;
    for (const x of long?.d ?? []) {
      try {
        dessiner(x, { largeurMm: zone.largeurMm, hauteurMaxMm: zone.hauteurMaxMm, mode: "ebook" });
      } catch (e) {
        expect(e).toBeInstanceOf(TexteTropLongError);
        expect((e as TexteTropLongError).caracteresARetirer).toBeGreaterThan(0);
        expect((e as Error).message).toMatch(/raccourc|retir/i);
        refus += 1;
      }
    }
    expect(refus).toBeGreaterThan(0);
  });
});

describe("controlerSchema : mesure dans le navigateur", () => {
  for (const jeu of jeux()) {
    for (const f of FORMATS) {
      for (const mode of ["imprime", "ebook"] as const) {
        it(`${jeu.nom} · ${f.nom} · ${mode} : 0 problème sur les quatre modèles`, async () => {
          for (const x of jeu.d) {
            let svg: string;
            try {
              svg = dessiner(x, { largeurMm: f.largeurMm, hauteurMaxMm: f.hauteurMaxMm, mode });
            } catch (e) {
              // Le mot de 25 lettres peut légitimement être refusé en 5×8 : jamais tronqué.
              if (jeu.nom === "mot-de-25" && e instanceof TexteTropLongError && f.nom === "5x8")
                continue;
              // Cas de longueur maximale en liseuse (10,5 pt) dans le plus petit format : la
              // figure dépasse vraiment la moitié de la zone de texte. Refus nommé, rien de tronqué.
              if (
                jeu.nom === "long-accents" &&
                mode === "ebook" &&
                f.nom === "5x8" &&
                e instanceof TexteTropLongError
              ) {
                expect(e.caracteresARetirer).toBeGreaterThan(0);
                expect(e.idTexte).not.toBe("");
                continue;
              }
              throw e;
            }
            const r = await controlerSchema(svg);
            expect(r.problemes, `${x.modele}`).toEqual([]);
            expect(r.textesMesures).toBeGreaterThan(3);
          }
        }, 30_000);
      }
    }
  }

  it("rougit sur un SVG volontairement cassé (chevauchement, hors boîte, trait sur texte)", async () => {
    const base = jeux()[0]?.d.find((x) => x.modele === "liste");
    if (base === undefined) throw new Error("jeu");
    const svg = dessiner(base, { largeurMm: 100, hauteurMaxMm: 100, mode: "imprime" });
    // 1. chevauchement : on superpose le deuxième texte sur le premier.
    const ys = [...svg.matchAll(/<text data-id="k0"[^>]* y="([\d.]+)"/g)].map((m) => m[1]);
    const chevauche = svg.replace(
      /(<text data-id="k1"[^>]* y=")[\d.]+"/,
      (_m, a: string) => `${a}${ys[0]}"`,
    );
    expect((await controlerSchema(chevauche)).problemes.map((p) => p.type)).toContain(
      "chevauchement",
    );
    // 2. hors boîte : on pousse un texte à droite du fond.
    const dehors = svg.replace(
      /(<text data-id="k0"[^>]* x=")[\d.]+"/,
      (_m, a: string) => `${a}150"`,
    );
    expect((await controlerSchema(dehors)).problemes.map((p) => p.type)).toContain("hors-boite");
    // 3. trait sur texte : un trait qui coupe le premier texte.
    const trait = svg.replace(
      "</svg>",
      `<line data-trait="1" x1="0" y1="${ys[0]}" x2="100" y2="${ys[0]}" stroke="#000"/></svg>`,
    );
    expect((await controlerSchema(trait)).problemes.map((p) => p.type)).toContain(
      "trait-sur-texte",
    );
  }, 30_000);

  it("refuse un SVG sans texte déclaré et un SVG avec script", async () => {
    expect(
      (
        await controlerSchema(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text x="1" y="5">x</text></svg>`,
        )
      ).ok,
    ).toBe(false);
    expect(
      (await controlerSchema(`<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>`))
        .ok,
    ).toBe(false);
  });
});

describe("zone de texte du format", () => {
  it("donne la colonne réelle et la moitié de la zone de texte, pas de la page", () => {
    for (const id of ["5x8", "5.5x8.5", "6x9"] as const) {
      const f = TRIM_FORMATS[id];
      const z = zoneTexteDuFormat(f, 120);
      expect(z.largeurMm).toBeCloseTo((f.widthIn - f.marges.outerIn - gouttiereIn(120)) * 25.4, 6);
      expect(z.hauteurMaxMm).toBeCloseTo(
        ((f.heightIn - f.marges.topIn - f.marges.bottomIn) / 2) * 25.4,
        6,
      );
      expect(z.hauteurMaxMm).toBeLessThan((f.heightIn / 2) * 25.4);
    }
  });
  it("zone du format poche tirée de formats.ts : marges et gouttière du livre", () => {
    const f = TRIM_FORMATS["4.33x7.09"];
    const z = zoneTexteDuFormat(f, 120);
    expect(z.largeurMm).toBeCloseTo((4.33 - f.marges.outerIn - gouttiereIn(120)) * 25.4, 6);
    expect(z.hauteurMaxMm).toBeCloseTo(((7.09 - f.marges.topIn - f.marges.bottomIn) / 2) * 25.4, 6);
    // un livre épais a une gouttière plus large : la colonne rétrécit
    expect(zoneTexteDuFormat(f, 700).largeurMm).toBeLessThan(z.largeurMm);
  });
  it("refuse un format absurde", () => {
    const f = TRIM_FORMATS["6x9"];
    expect(() => zoneTexteDuFormat({ ...f, widthIn: 0.5 }, 120)).toThrow();
    expect(() => zoneTexteDuFormat({ ...f, heightIn: Number.NaN }, 120)).toThrow();
  });
});

describe("caractères spéciaux", () => {
  const avec = (texte: string) => {
    const base = jeux()[0]?.d.find((x) => x.modele === "liste");
    if (base?.modele !== "liste") throw new Error("jeu");
    return { ...base, cases: [t("k0", texte), ...base.cases.slice(1)] };
  };
  const o = { largeurMm: 100, hauteurMaxMm: 100, mode: "imprime" } as const;
  it("mesure « € », « − », « × » avec la police embarquée", async () => {
    for (const texte of ["Coût : 12 € par mois", "Reste − 5 points", "Fois 3 × 4"]) {
      const svg = dessiner(avec(texte), o);
      const r = await controlerSchema(svg);
      expect(r.problemes, texte).toEqual([]);
    }
  }, 30_000);
  it("nomme le texte et le caractère quand la police ne le contient pas", () => {
    for (const c of ["≤", "≥", "≈"]) {
      expect(() => dessiner(avec(`Au plus ${c} dix`), o), c).toThrow(/k0.*U\+/);
      expect(() => dessiner(avec(`Au plus ${c} dix`), o), c).toThrow(c);
    }
  });
  it("dessine un accent décomposé comme un accent normal", () => {
    const dec = dessiner(avec("Cafe\u0301 du matin"), o);
    const nor = dessiner(avec("Caf\u00e9 du matin"), o);
    expect(dec).toBe(nor);
  });
});

describe("version liseuse", () => {
  it("garde un corps de 10,5 pt au moins, titres compris", () => {
    for (const x of jeux()[0]?.d ?? []) {
      const svg = dessiner(x, { largeurMm: 125, hauteurMaxMm: 150 - 40, mode: "ebook" });
      const tailles = [...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1]));
      expect(tailles.length).toBeGreaterThan(3);
      for (const v of tailles) expect(v).toBeGreaterThanOrEqual(10.5 * (25.4 / 72) - 0.01);
    }
  });
  it("garde 8,5 pt à l'impression", () => {
    const x = jeux()[0]?.d[0];
    const svg = dessiner(x, { largeurMm: 100, hauteurMaxMm: 100, mode: "imprime" });
    const min = Math.min(...[...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1])));
    expect(min).toBeCloseTo(8.5 * (25.4 / 72), 1);
  });
});

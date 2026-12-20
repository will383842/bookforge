/**
 * RELECTURE ADVERSARIALE — LE ZIP EPUB (docs/17 §5, rôle « casseur », lot 6).
 *
 * L'attaquant est la MATIÈRE du livre : pièces, glossaire, métadonnées, images — tout ce
 * qui vient de la base et des sorties LLM. Un test ROUGE « DÉFAUT TROUVÉ » = cassure
 * réelle. epubcheck (JVM) est appelé DEUX fois en tout, avec parcimonie.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { afterAll, describe, expect, it } from "vitest";
import { buildEpub, loadTheme, type EpubImage, type EpubInput } from "./builder.js";
import { runEpubcheck } from "./validate.js";

const livreMinimal = (surcharges: Partial<EpubInput> = {}): EpubInput => ({
  identifier: "casseur-lot6",
  title: "Le Livre du Casseur",
  author: "Plume Test",
  language: "fr",
  description: "Un livre fabriqué pour être cassé.",
  publisher: "Bee Éditions",
  publishedDate: "2026-08-05",
  modifiedAt: "2026-08-05T12:00:00Z",
  pieces: [{ position: 1, kind: "chapitre", title: "Un", content: "Corps un." }],
  glossary: [],
  css: loadTheme({ artifactCards: false }),
  ...surcharges,
});

/**
 * Le rapport d'autopsie d'un écart de déterminisme : entrées divergentes, premier octet,
 * contexte lisible. Rendu VIDE quand les deux zips sont identiques (le message d'un expect
 * est construit avant le verdict).
 */
const autopsieDuDeterminisme = async (a: Buffer, b: Buffer): Promise<string> => {
  if (a.equals(b)) return "";
  const lignes = [`zips inégaux : ${a.length} vs ${b.length} octets`];
  let premier = -1;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) {
      premier = i;
      break;
    }
  }
  lignes.push(`premier octet brut différent à l'offset ${premier}`);
  try {
    const [za, zb] = await Promise.all([JSZip.loadAsync(a), JSZip.loadAsync(b)]);
    const noms = new Set([...Object.keys(za.files), ...Object.keys(zb.files)]);
    for (const nom of noms) {
      const fa = za.file(nom);
      const fb = zb.file(nom);
      if (fa === null || fb === null) {
        lignes.push(`${nom} : présent d'un seul côté`);
        continue;
      }
      const [ca, cb] = await Promise.all([fa.async("nodebuffer"), fb.async("nodebuffer")]);
      if (ca.equals(cb)) continue;
      lignes.push(`${nom} : contenu différent (${ca.length} vs ${cb.length} octets)`);
      for (let i = 0; i < Math.min(ca.length, cb.length); i += 1) {
        if (ca[i] !== cb[i]) {
          const contexte = (buf: Buffer): string =>
            JSON.stringify(buf.subarray(Math.max(0, i - 40), i + 80).toString("utf8"));
          lignes.push(`  dès l'octet ${i} : ${contexte(ca)} VS ${contexte(cb)}`);
          break;
        }
      }
    }
    if (lignes.length === 2)
      lignes.push("aucune entrée ne diffère : l'écart est dans les en-têtes du zip");
  } catch (cause) {
    lignes.push(`autopsie interrompue : ${String(cause)}`);
  }
  return lignes.join("\n");
};

const texteDuZip = async (epub: Buffer, chemin: string): Promise<string> => {
  const zip = await JSZip.loadAsync(epub);
  const fichier = zip.file(chemin);
  if (fichier === null) throw new Error(`${chemin} absent du zip`);
  return fichier.async("string");
};

const dossiers: string[] = [];
const tempDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), "bookforge-casseur-epub-"));
  dossiers.push(d);
  return d;
};
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

/* ========================================== deux pièces à la même position */

describe("collisions de pièces", () => {
  it("CORRIGÉ (B6) : deux pièces à la même position sont REFUSÉES à la frontière — plus jamais une pièce écrasée en silence", async () => {
    // La sentinelle d'origine a prouvé la perte : deux pièces (position 1, kind
    // « chapitre ») écrivaient le même `001-chapitre.xhtml` et JSZip écrasait la
    // première. Le schéma d'entrée refuse désormais les positions dupliquées, avec le
    // numéro fautif dans le message.
    await expect(
      buildEpub(
        livreMinimal({
          pieces: [
            { position: 1, kind: "chapitre", title: "Un", content: "CORPS-PERDU-A." },
            { position: 1, kind: "chapitre", title: "Bis", content: "CORPS-B." },
          ],
        }),
        [],
      ),
    ).rejects.toThrow(/position 1/);
  });

  it("deux kinds qui ne diffèrent que par la casse entrent aussi en collision — même racine, documenté", async () => {
    const { report } = await buildEpub(
      livreMinimal({
        pieces: [
          { position: 2, kind: "Annexe", title: "A", content: "aa." },
          { position: 3, kind: "annexe", title: "B", content: "bb." },
        ],
      }),
      [],
    );
    // Positions différentes : les noms restent distincts — l'attaque ne porte que sur
    // position+kind identiques. Tient.
    expect(new Set(report.files).size).toBe(report.files.length);
  });
});

/* ================================= glossaire : casse, accents, ancres jumelles */

describe("glossaire aux ancres jumelles", () => {
  const glossaireJumeau = [
    { term: "Café", definition: "Boisson." },
    { term: "cafe", definition: "Graphie sans accent — entrée DISTINCTE." },
  ];

  it("CORRIGÉ (B7) : « Café » et « cafe » sont REFUSÉS à la frontière — les deux graphies sont nommées", async () => {
    // La sentinelle d'origine a prouvé l'id dupliqué (deux <dt id="lexique-cafe">,
    // EPUB invalide découvert par epubcheck tout en bout de chaîne). Le schéma refuse
    // désormais deux termes qui normalisent vers la même ancre — l'amont doit unifier.
    await expect(buildEpub(livreMinimal({ glossary: glossaireJumeau }), [])).rejects.toThrow(
      /Café.*cafe|même ancre/,
    );
  });

  it("CORRIGÉ (B7 bis) : le refus arrive AVANT toute construction — plus besoin d'epubcheck pour le voir", async () => {
    // L'ancienne preuve passait par le jar (« Duplicate ID » en bout de chaîne) ; le
    // refus est désormais à la frontière zod, immédiat et nommé.
    await expect(buildEpub(livreMinimal({ glossary: glossaireJumeau }), [])).rejects.toThrow(
      /unifiez le terme/,
    );
  });
});

/* ==================================== métadonnées hostiles, langue étrangère */

describe("métadonnées hostiles et langue", () => {
  it("titre, sous-titre et description bourrés de XML : tout est échappé dans l'OPF ET epubcheck dit zéro erreur — tient", async () => {
    const { epub } = await buildEpub(
      livreMinimal({
        title: `L'attaque <"parfaite"> & Cie`,
        subtitle: `montage & <démontage>`,
        description: `Résumé "choc" <b>gras</b> & fin.`,
        series: `Série <hostile> & "co"`,
        isbn: `978-2-<xml>-&`,
        pieces: [
          { position: 1, kind: "chapitre", title: `Chapitre <un> & "seul"`, content: "Corps." },
        ],
        glossary: [{ term: "cloud", definition: `Le "nuage" & <plus>.` }],
      }),
      [],
    );
    const opf = await texteDuZip(epub, "OEBPS/package.opf");
    expect(opf).toContain(
      "L&#39;attaque &lt;&quot;parfaite&quot;&gt; &amp; Cie — montage &amp; &lt;démontage&gt;",
    );
    expect(opf).not.toContain("<b>gras</b>");
    const chemin = join(tempDir(), "metadonnees-hostiles.epub");
    writeFileSync(chemin, epub);
    const verdict = runEpubcheck(chemin);
    expect(verdict.errors).toEqual([]);
  }, 120_000);

  it("CORRIGÉ (B8) : un livre `language: en` sort avec Table of contents, Glossary et Key takeaways — plus un mot de FR en dur", async () => {
    // docs/12 (étape 5) : « Fabrication EN : EPUB/PDF propres avec métadonnées
    // language: en ». Le builder n'a AUCUNE table de libellés : nav.xhtml titre
    // « Sommaire » (builder.ts:240-246), la page glossaire « Lexique » (builder.ts:193),
    // et xhtml.ts imprime « À retenir » / « Passez à l'action » en dur (xhtml.ts:173,
    // 182). Le lecteur anglophone reçoit un livre étiqueté `en` truffé de français.
    const { epub } = await buildEpub(
      livreMinimal({
        language: "en",
        pieces: [
          {
            position: 1,
            kind: "chapter",
            title: "One",
            content: "Body. {{aretenir}}Key point.{{/aretenir}}",
          },
        ],
        glossary: [{ term: "cloud", definition: "Remote servers." }],
      }),
      [],
    );
    const nav = await texteDuZip(epub, "OEBPS/nav.xhtml");
    const chapitre = await texteDuZip(epub, "OEBPS/001-chapter.xhtml");
    const lexique = await texteDuZip(epub, "OEBPS/lexique.xhtml");
    expect(nav).not.toContain("Sommaire");
    expect(chapitre).not.toContain("À retenir");
    expect(lexique).not.toContain(">Lexique<");
  });
});

/* ========================================================= déterminisme, zip */

describe("déterminisme et conformité du zip", () => {
  const imageFactice = (): EpubImage => ({
    figKey: "schema-test",
    href: "images/schema-test.png",
    altText: "alt",
    caption: "légende",
    // Contenu PNG factice : le builder ne valide pas les octets (epubcheck le ferait).
    data: Buffer.from("PNG-FACTICE-OCTETS"),
    mediaType: "image/png",
  });

  it("deux constructions avec les MÊMES entrées rendent le MÊME fichier à l'octet près — tient", async () => {
    const entree = (): [EpubInput, EpubImage[]] => [
      livreMinimal({
        pieces: [
          { position: 1, kind: "chapitre", title: "Un", content: "Corps. {{fig:schema-test}}" },
        ],
        glossary: [{ term: "cloud", definition: "déf." }],
      }),
      [imageFactice()],
    ];
    const [i1, im1] = entree();
    const [i2, im2] = entree();
    const a = await buildEpub(i1, im1);
    const b = await buildEpub(i2, im2);
    expect(a.epub.equals(b.epub)).toBe(true);
  });

  it("aucune entrée du zip ne porte l'heure courante : ni dossier implicite, ni date libre", async () => {
    const { epub } = await buildEpub(livreMinimal(), [imageFactice()]);
    const entrees = Object.values((await JSZip.loadAsync(epub)).files);
    expect(entrees.filter((e) => e.dir).map((e) => e.name)).toEqual([]);
    expect(new Set(entrees.map((e) => e.date.toISOString()))).toEqual(
      new Set(["2026-01-01T00:00:00.000Z"]),
    );
  });

  it("buildEpub ne MUTE ni les images ni l'entrée : un second appel sur les mêmes objets rend le même octet — tient", async () => {
    const entree = livreMinimal({
      pieces: [
        { position: 1, kind: "chapitre", title: "Un", content: "Corps. {{fig:schema-test}}" },
      ],
    });
    const images = [imageFactice()];
    const avant = Buffer.from(images[0]!.data);
    const a = await buildEpub(entree, images);
    const b = await buildEpub(entree, images);
    expect(images[0]!.data.equals(avant)).toBe(true);
    // Ce test a échoué deux fois en suite complète (gates du 2026-08-10) sans JAMAIS se
    // reproduire ni en isolation, ni au niveau du paquet, ni sous charge CPU artificielle.
    // Un booléen ne dit rien de ce qui a divergé : au prochain écart, le message nomme
    // l'entrée fautive et l'octet — l'échec devient sa propre autopsie.
    expect(a.epub.equals(b.epub), await autopsieDuDeterminisme(a.epub, b.epub)).toBe(true);
  });

  it("`mimetype` est la PREMIÈRE entrée du zip, non compressée — tient", async () => {
    const { epub } = await buildEpub(livreMinimal(), []);
    // En-tête de la première entrée locale : nom à l'offset 30.
    expect(epub.subarray(30, 38).toString("ascii")).toBe("mimetype");
    // Méthode de compression (offset 8-9 de l'en-tête local) : 0 = STORE.
    expect(epub.readUInt16LE(8)).toBe(0);
  });

  it("figKeys valides (figKeySchema amont) : les ids de manifest `img-<slug>` ne peuvent pas collisionner — tient", async () => {
    // Le slug du builder est l'IDENTITÉ sur une clé conforme à figKeySchema
    // (`^[a-z0-9]+(?:-[a-z0-9]+)*$`) : deux clés amont distinctes gardent des ids
    // distincts. La collision exigerait une clé NON conforme (« schema.1 » vs
    // « schema-1 ») — refusée en amont par le plan A5.
    const image2: EpubImage = {
      ...imageFactice(),
      figKey: "schema-test-2",
      href: "images/schema-test-2.png",
    };
    const { epub } = await buildEpub(
      livreMinimal({
        pieces: [
          {
            position: 1,
            kind: "chapitre",
            title: "Un",
            content: "{{fig:schema-test}} {{fig:schema-test-2}}",
          },
        ],
      }),
      [imageFactice(), image2],
    );
    const opf = await texteDuZip(epub, "OEBPS/package.opf");
    expect(opf).toContain('id="img-schema-test"');
    expect(opf).toContain('id="img-schema-test-2"');
  });
});

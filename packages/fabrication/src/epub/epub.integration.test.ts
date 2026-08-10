/**
 * Le générateur EPUB face au VRAI epubcheck (docs/13 §1.4 — « zéro erreur », le gate du
 * lot 6). Pas de mock : un EPUB complet est construit (pièces, figures, lexique,
 * couverture, thème), écrit dans un répertoire temporaire, et jugé par le jar officiel
 * via le JRE portable de `.tools/`.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import JSZip from "jszip";
import { buildEpub, loadTheme, type EpubImage } from "./builder.js";
import {
  EPUB_WEIGHT_BUDGET_BYTES,
  findUnconsumedTags,
  runEpubcheck,
  validateEpubReport,
} from "./validate.js";

const dossier = mkdtempSync(join(tmpdir(), "bookforge-epub-"));

afterAll(() => {
  rmSync(dossier, { recursive: true, force: true });
});

async function imageDeTest(figKey: string): Promise<EpubImage> {
  const png = await sharp({
    create: { width: 400, height: 300, channels: 3, background: "#f7f5f0" },
  })
    .composite([
      {
        input: Buffer.from(
          `<svg width="400" height="300"><rect x="40" y="40" width="320" height="220" ` +
            `fill="none" stroke="#1f2430" stroke-width="4"/></svg>`,
        ),
      },
    ])
    .png()
    .toBuffer();
  return {
    figKey,
    href: `images/${figKey}.png`,
    altText: `Schéma de démonstration ${figKey}.`,
    caption: `Figure — ${figKey}.`,
    data: png,
    mediaType: "image/png",
  };
}

// Les IMAGES sont construites UNE fois et réutilisées : le déterminisme promis (et
// exigé par les golden) est celui de `buildEpub` à entrées égales — l'encodage sharp
// sous concurrence de la suite complète peut varier d'un octet, et ce n'est pas lui
// que le golden compare (relecture lot 6, I1 : test flaky à 98/99 sous charge).
let imagesFigees: { image: EpubImage; couverture: Buffer } | undefined;

async function construire() {
  imagesFigees ??= {
    image: await imageDeTest("schema-test"),
    couverture: await sharp({
      create: { width: 400, height: 640, channels: 3, background: "#12263a" },
    })
      .jpeg()
      .toBuffer(),
  };
  const { image, couverture } = imagesFigees;
  return buildEpub(
    {
      identifier: "livre-test-epub",
      title: "Guide de test",
      subtitle: "Sauvegarder ses fichiers",
      author: "Camille Verne",
      language: "fr",
      description: "Un guide de démonstration pour la chaîne de fabrication.",
      publisher: "Bee Éditions",
      publishedDate: "2026-08-05",
      modifiedAt: "2026-08-05T12:00:00Z",
      pieces: [
        {
          position: 0,
          kind: "preambule",
          title: "Préambule",
          content: "Pourquoi ce livre existe.\n\nParce que vos fichiers comptent.",
        },
        {
          position: 2,
          kind: "chapitre",
          title: "La règle 3-2-1",
          content:
            "## Le principe\n\nTrois copies, avec du {{lexique:chiffrement}} au besoin.\n\n" +
            "{{fig:schema-test}}\n\n{{aretenir}}\nTrois copies, deux supports, une ailleurs.\n{{/aretenir}}\n\n" +
            "{{encadre:exemple}}\nUn disque externe et un coffre en ligne suffisent.\n{{/encadre}}",
        },
      ],
      glossary: [
        {
          term: "chiffrement",
          definition: "Transformation rendant un fichier illisible sans clé.",
        },
      ],
      css: loadTheme({ artifactCards: false }),
    },
    [image],
    { data: couverture, mediaType: "image/jpeg" },
  );
}

describe("buildEpub — la structure du zip (docs/13 §1.1)", () => {
  it("mimetype est la PREMIÈRE entrée, non compressée", async () => {
    const { epub } = await construire();
    // La spec EPUB s'inspecte à l'octet : offset 30, le nom `mimetype`, méthode 0 (STORE).
    expect(epub.subarray(30, 38).toString("ascii")).toBe("mimetype");
    expect(epub.readUInt16LE(8)).toBe(0); // compression method du premier local header
    const zip = await JSZip.loadAsync(epub);
    expect(await zip.file("mimetype")?.async("string")).toBe("application/epub+zip");
  });

  it("est DÉTERMINISTE à l'octet près — la condition des golden files (docs/16)", async () => {
    const [un, deux] = [await construire(), await construire()];
    expect(un.epub.equals(deux.epub)).toBe(true);
  });

  it("le rapport compte balises, figures et ancres", async () => {
    const { report } = await construire();
    expect(report.tagsConsumed).toMatchObject({
      fig: 1,
      lexique: 1,
      aretenir: 1,
      "encadre:exemple": 1,
    });
    expect(report.figuresUsed).toEqual(["schema-test"]);
    expect(report.anchors).toContain("lexique.xhtml#lexique-chiffrement");
  });
});

describe("epubcheck — le filet du générateur maison (gate du lot 6)", () => {
  it("ZÉRO erreur sur l'EPUB construit", async () => {
    const { epub } = await construire();
    const chemin = join(dossier, "guide-de-test.epub");
    writeFileSync(chemin, epub);
    const verdict = runEpubcheck(chemin);
    expect(verdict.checker).toContain("EPUBCheck");
    expect(verdict.errors, verdict.errors.join("\n")).toEqual([]);
    expect(verdict.ok).toBe(true);
  }, 120_000);

  /**
   * CE QUE LE MANUSCRIT DE DÉMONSTRATION N'ÉCRIVAIT JAMAIS : une séparation de section.
   *
   * Trois tirets sur une ligne. Un modèle qui rédige un chapitre long en pose sans y penser,
   * et le convertisseur les rendait en `<hr>` sans barre oblique. XHTML étant du XML, cette
   * seule balise faisait rendre à epubcheck une « Erreur Fatale » — le livre COMPLET refusé,
   * pour une ponctuation. Le test le prouve contre le vrai jar, pas contre une chaîne.
   */
  it("un chapitre contenant une séparation `---` passe epubcheck sans une erreur", async () => {
    const { epub, report } = await buildEpub(
      {
        identifier: "livre-separation",
        title: "Séparations",
        author: "Camille Verne",
        language: "fr",
        description: "Un chapitre qui sépare ses sections comme le fait un vrai texte.",
        publisher: "Bee Éditions",
        publishedDate: "2026-08-05",
        modifiedAt: "2026-08-05T12:00:00Z",
        pieces: [
          {
            position: 0,
            kind: "chapitre",
            title: "Deux temps",
            content:
              "Le premier temps du raisonnement, posé calmement.\n\n---\n\n" +
              "Le second temps, qui en tire les conséquences.",
          },
        ],
        glossary: [],
        css: loadTheme({ artifactCards: false }),
      },
      [],
    );
    expect(report.malformedXhtml).toEqual([]);
    const chemin = join(dossier, "separations.epub");
    writeFileSync(chemin, epub);
    const verdict = runEpubcheck(chemin);
    expect(verdict.errors, verdict.errors.join("\n")).toEqual([]);
  }, 120_000);
});

describe("validations mécaniques (docs/13 §1.4)", () => {
  it("tout vert sur un livre conforme", async () => {
    const { report } = await construire();
    const checks = validateEpubReport(report, {
      plannedFigKeys: ["schema-test"],
      approvedFigKeys: ["schema-test"],
      glossaryTerms: ["chiffrement"],
    });
    expect(
      checks.every((check) => check.ok),
      JSON.stringify(checks, null, 2),
    ).toBe(true);
    expect(report.bytes).toBeLessThan(EPUB_WEIGHT_BUDGET_BYTES);
  });

  it("une figure NON APPROUVÉE rend le check bloquant rouge", async () => {
    const { report } = await construire();
    const checks = validateEpubReport(report, {
      plannedFigKeys: ["schema-test"],
      approvedFigKeys: [],
      glossaryTerms: ["chiffrement"],
    });
    const images = checks.find((check) => check.check.includes("approuvées"));
    expect(images?.ok).toBe(false);
    expect(images?.blocking).toBe(true);
  });

  it("une figure planifiée jamais posée est nommée", async () => {
    const { report } = await construire();
    const checks = validateEpubReport(report, {
      plannedFigKeys: ["schema-test", "graphique-oublie"],
      approvedFigKeys: ["schema-test"],
      glossaryTerms: ["chiffrement"],
    });
    const plan = checks.find((check) => check.check.includes("planifiées"));
    expect(plan?.ok).toBe(false);
    expect(plan?.detail).toContain("graphique-oublie");
  });

  it("un lien de lexique vers un terme non embarqué est un lien MORT nommé", async () => {
    const { report } = await construire();
    const checks = validateEpubReport(report, {
      plannedFigKeys: ["schema-test"],
      approvedFigKeys: ["schema-test"],
      glossaryTerms: [],
    });
    const lexique = checks.find((check) => check.check.includes("lexique"));
    expect(lexique?.ok).toBe(false);
    expect(lexique?.detail).toContain("chiffrement");
  });

  it("une balise vide non refermée rend le check XHTML bloquant ROUGE", async () => {
    const { report } = await construire();
    const checks = validateEpubReport(
      // Le rapport est celui d'un livre par ailleurs conforme : seule la malformation change,
      // et c'est bien elle que le contrôle doit voir.
      { ...report, malformedXhtml: ["<hr>"] },
      {
        plannedFigKeys: ["schema-test"],
        approvedFigKeys: ["schema-test"],
        glossaryTerms: ["chiffrement"],
      },
    );
    const xhtml = checks.find((check) => check.check.includes("XHTML bien formé"));
    expect(xhtml?.ok).toBe(false);
    expect(xhtml?.blocking).toBe(true);
    expect(xhtml?.detail).toContain("<hr>");
  });

  it("findUnconsumedTags attrape un résidu {{…}} passé en texte", () => {
    expect(findUnconsumedTags(["<p>ok</p>", "<p>{{aretenir}} oublié</p>"])).toEqual([
      "{{aretenir}}",
    ]);
    expect(findUnconsumedTags(["<p>propre</p>"])).toEqual([]);
  });
});

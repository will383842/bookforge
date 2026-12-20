/**
 * PARCOURS ALÉATOIRES À GRAINE FIXE, EN MÉMOIRE (PR 64, 5e passage, point 1) : le MÊME parcours et
 * les MÊMES assertions que le banc PostgreSQL (`parcours-commun.ts`), contre un faux client Prisma
 * (`faux-prisma-memoire.ts`) et la passerelle simulée. Aucune base, aucun appel payant : c'est le
 * banc des grands nombres (2 000 parcours ou plus, graine 20261220) ; le banc PostgreSQL en joue
 * 200 pour prouver ce que la mémoire ne prouve pas.
 *
 * PARCOURS_MEMOIRE (défaut 2000) et PARCOURS_GRAINE (défaut 20261220) règlent la taille et la graine.
 */
import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@bookforge/db";
import { creerFauxPrisma, type FauxPrisma } from "./faux-prisma-memoire";
import {
  ALPHA,
  BREF_CLARTE,
  SORTIES_DES_ETAPES,
  ecrire,
  parcours,
  premierDoublon,
  texteDuChapitreDansLePrompt,
} from "./parcours-commun";
import { empreinteTexte } from "./juges";

const NB_PARCOURS = Number(process.env.PARCOURS_MEMOIRE ?? 2000);
const GRAINE = Number(process.env.PARCOURS_GRAINE ?? 20261220);

/** Un livre `clarte-1`, son run et ses étapes de contexte, comme `decor` de la version PostgreSQL. */
async function decorMemoire(faux: FauxPrisma): Promise<string> {
  const livreId = "livre-1";
  const runId = "run-1";
  faux.table("book").push({
    id: livreId,
    title: "Livre clarté",
    subtitle: null,
    personaId: "persona-1",
    moldId: "moule-guide",
    narrationId: null,
    audience: "grand-public",
    sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
    brand: "aucune",
    brandMentions: null,
    targetWords: 6000,
    locales: ["fr"],
    formats: ["ebook"],
    forcedChapters: 3,
    checkpointToc: false,
    coverMode: null,
    trimFormat: null,
    bookType: null,
    status: "draft",
    launchBrief: structuredClone(BREF_CLARTE),
  });
  faux.table("pipelineRun").push({
    id: runId,
    bookId: livreId,
    editionId: "edition-1",
    kind: "full",
    scope: null,
    plan: {
      steps: [
        {
          key: "S1",
          cost: 1.5,
          queue: "llm",
          dependsOn: [],
          humanGate: false,
          promptKey: "S1-carte-identite-livre",
          mechanical: false,
        },
      ],
      visualCount: 6,
      chapterCount: 3,
      wordsPerChapter: 1728,
      manuscriptCompleteKey: "MANUSCRIT-COMPLET",
    },
    status: "running",
    pausedReason: null,
    costTokens: { modeles: "nouveaux" },
    maxCostUsd: "60",
    createdAt: new Date(1_800_000_000_000),
  });
  for (const [stepKey, output] of SORTIES_DES_ETAPES) {
    faux.table("stepState").push({
      id: faux.prochainId("etape"),
      runId,
      stepKey,
      status: "done",
      output: structuredClone(output),
      attempt: 1,
    });
  }
  await ecrire(faux.client, livreId, ALPHA);
  return runId;
}

/** Par tranches de 100 : un test court laisse le coureur répondre (un seul test d'une minute
 * fait expirer son canal de compte rendu) et dit où l'on en est. */
const TRANCHE = 100;
const TRANCHES = Array.from({ length: Math.ceil(NB_PARCOURS / TRANCHE) }, (_, i) => i);

describe("5e passage, point 1 : parcours aléatoires à graine fixe, EN MÉMOIRE", () => {
  const faux = creerFauxPrisma();
  let runId = "";

  it("amorçage : un livre clarte-1, son run, son chapitre", async () => {
    runId = await decorMemoire(faux);
    expect(faux.table("chapter")).toHaveLength(1);
  });

  it.each(TRANCHES)(
    "parcours, tranche %i : aucune acceptation indue, aucun arbitrage sans bouton, aucun juge payé deux fois, tout finit",
    async (tranche) => {
      const fin = Math.min(NB_PARCOURS, (tranche + 1) * TRANCHE);
      for (let numero = tranche * TRANCHE; numero < fin; numero += 1) {
        await parcours(faux.client as PrismaClient, runId, numero, GRAINE);
        // Le faux n'est pas une base : on n'y garde que la version courante entre deux parcours
        // (la numérotation reste croissante), sinon la mémoire et le temps croissent sans fin.
        const courantes = new Set(faux.table("chapter").map((c) => c.currentVersionId));
        const versions = faux.table("chapterVersion");
        versions.splice(0, versions.length, ...versions.filter((v) => courantes.has(v.id)));
      }
      expect(faux.table("verdict").length).toBeGreaterThan(0);
    },
    300_000,
  );
});

describe("5e passage, point 4 : un appel par juge et par TEXTE DU CHAPITRE", () => {
  const prompt = (texte: string, contexte: string): string =>
    `# Juge\n\n## MISSION\nLire.\n\n## CONTEXTE SPÉCIFIQUE\n${contexte}\n\n## TEXTE CIBLE (manuscrit anonyme)\n${texte}\n\n## FORMAT DE SORTIE\nJSON.`;

  it("isole exactement le texte du chapitre, entre les bornes du gabarit", () => {
    expect(texteDuChapitreDansLePrompt(prompt("Un texte. Deux.", "ctx"))).toBe("Un texte. Deux.");
  });

  it("rougit si un juge est payé deux fois sur le même texte, même avec un autre contexte autour", () => {
    const deja = new Map<string, number>();
    const doublon = premierDoublon(
      [
        { cle: "L12-clarte", compiled: prompt("Même texte.", "contexte A") },
        { cle: "L12-clarte", compiled: prompt("Même texte.", "contexte B, suite différente") },
      ],
      deja,
    );
    expect(doublon?.fois).toBe(2);
    expect(doublon?.cle).toBe(`L12-clarte|${empreinteTexte("Même texte.")}`);
  });

  it("ne rougit pas : deux juges sur le même texte, ou un juge sur deux textes", () => {
    const deja = new Map<string, number>();
    expect(
      premierDoublon(
        [
          { cle: "L12-clarte", compiled: prompt("Texte 1.", "c") },
          { cle: "H-harmonie", compiled: prompt("Texte 1.", "c") },
          { cle: "L12-clarte", compiled: prompt("Texte 2.", "c") },
        ],
        deja,
      ),
    ).toBeUndefined();
  });

  it("la même empreinte malgré la forme (fins de ligne Windows, espaces finaux) compte pour un seul texte", () => {
    const deja = new Map<string, number>();
    const doublon = premierDoublon(
      [
        { cle: "V-voix", compiled: prompt("Une ligne.\nUne autre.", "c") },
        { cle: "V-voix", compiled: prompt("Une ligne.\r\nUne autre.   ", "c") },
      ],
      deja,
    );
    expect(doublon?.fois).toBe(2);
  });

  it("lève si les bornes du gabarit ont changé : le contrôle ne se tait jamais", () => {
    expect(() => texteDuChapitreDansLePrompt("rien de connu")).toThrow(/TEXTE CIBLE/);
  });
});

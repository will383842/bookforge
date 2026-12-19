/**
 * Passerelle SIMULÉE de l'essai : aucune requête, aucun quota. Le « après » est une copie de
 * l'original (rien n'est réécrit) et les avis sont fabriqués à partir du texte jugé : la page
 * le dit en toutes lettres. Sert à prouver la chaîne (consignes, citations, page, plafond).
 */

import { createMockGateway, type LlmGateway, type LlmRequest } from "@bookforge/llm";
import type { JudgeInfo } from "@bookforge/tribunal";

const DEBUT_CHAPITRE = "Texte actuel du chapitre :\n";
const FIN_CHAPITRE = "\n\nCe texte compte ";
const DEBUT_CIBLE = "## TEXTE CIBLE (manuscrit anonyme)\n";
const FIN_CIBLE = "\n\n## FORMAT DE SORTIE";

function entre(texte: string, debut: string, fin: string): string {
  const i = texte.indexOf(debut);
  if (i < 0) return "";
  const reste = texte.slice(i + debut.length);
  const j = reste.indexOf(fin);
  return j < 0 ? reste : reste.slice(0, j);
}

const COMPTE_MOTS = (t: string): number => t.split(/\s+/).filter(Boolean).length;
const BALISES = { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 };

export function creerPasserelleSimulee(juges: readonly JudgeInfo[]): LlmGateway {
  const fixtures: Record<string, (r: LlmRequest) => unknown> = {
    "W3-simplificateur-radical": (r) => {
      const texte = entre(r.compiled, DEBUT_CHAPITRE, FIN_CHAPITRE);
      const mots = COMPTE_MOTS(texte);
      return {
        content: texte,
        wordCountBefore: mots,
        wordCountAfter: mots,
        tagsBefore: BALISES,
        tagsAfter: BALISES,
        averageSentenceWordsAfter: 15,
      };
    },
  };
  for (const juge of juges) {
    fixtures[juge.key] = (r) => {
      const cible = entre(r.compiled, DEBUT_CIBLE, FIN_CIBLE);
      const cles = juge.rubric.criteria.map((c) => c.key);
      // Trois citations prises MOT POUR MOT dans le texte jugé (tranches de 30 signes).
      const n = Math.max(0, cible.length - 30);
      const citations = [0, Math.floor(n / 3), Math.floor((2 * n) / 3)].map((o) =>
        cible.slice(o, o + 30),
      );
      return {
        criterionScores: cles.map((criterion) => ({
          criterion,
          score: 6,
          reason: "Avis simulé : aucune lecture réelle.",
        })),
        charges: citations.map((quote) => ({
          criterion: cles[0] ?? "x",
          severity: "mineur",
          quote,
          location: "passage",
          explanation: "Reproche simulé, à ne pas croire.",
        })),
        strengths: [],
        summary: "Avis simulé.",
      };
    };
  }
  return createMockGateway({ fixtures, loadFromDisk: false });
}

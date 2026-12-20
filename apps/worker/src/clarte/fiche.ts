/**
 * Contrôle des fiches de chapitre (4a.4-A) : module pur, aucun accès réseau ni base.
 * Rend les défauts en français, prêts à être réinjectés comme rappel d'échec à A4.
 */
import type { ChapterBriefsPlan } from "@bookforge/shared";

export interface OptionsControleFiches {
  /** Identifiants des histoires qui existent vraiment dans le livre. */
  histoiresConnues: readonly string[];
  /** Plage d'histoires réservées par chapitre (recette de style). */
  nombreHistoires?: { min: number; max: number };
  /** Nombre annoncé par le titre (« 7 règles ») : `elementsTitre` doit en avoir autant. */
  nombreTitre?: number;
  /**
   * Le moule admet-il une tension entre chapitres (`allowsCrossChapterTension`) ? Faux : aucun
   * renvoi d'un chapitre à l'autre, donc « rien » est accepté partout pour `reprend` et
   * `prepare`. Défaut : vrai.
   */
  tensionEntreChapitres?: boolean;
  /**
   * Identifiants des faits que R3 a réfutés (4a.2-B) : un brief de chapitre ne les cite pas.
   * Absent = rien à vérifier. L'appelant les lit avec `faitsEcartes(ctx)`.
   */
  faitsEcartes?: readonly string[];
}

const estRien = (texte: string): boolean =>
  texte
    .trim()
    .toLowerCase()
    .replace(/[.\s]+$/u, "") === "rien";

export function controlerFiches(
  sortie: ChapterBriefsPlan,
  options: OptionsControleFiches,
): string[] {
  const defauts: string[] = [];
  const connues = new Set(options.histoiresConnues);
  const dernier = Math.max(0, ...sortie.briefs.map((b) => b.position));
  const tension = options.tensionEntreChapitres !== false;
  const ecartes = new Set(options.faitsEcartes ?? []);

  for (const entree of sortie.briefs) {
    // Le numéro cité est la POSITION du chapitre, pas son rang dans le tableau.
    const n = entree.position;
    for (const id of entree.brief.factIds ?? []) {
      if (ecartes.has(id)) {
        defauts.push(
          `Chapitre ${n} : le fait « ${id} » est écarté (réfuté par le recoupement) : ne le cite pas dans ce brief.`,
        );
      }
    }
    const fiche = entree.brief.clarte;
    if (!fiche) {
      defauts.push(`Chapitre ${n} : la fiche de clarté est absente.`);
      continue;
    }
    if (tension && estRien(fiche.reprend) && n !== 1) {
      defauts.push(`Chapitre ${n} : \`reprend\` ne peut dire « rien » qu'au chapitre 1.`);
    }
    if (tension && estRien(fiche.prepare) && n !== dernier) {
      defauts.push(`Chapitre ${n} : \`prepare\` ne peut dire « rien » qu'au dernier chapitre.`);
    }
    for (const id of fiche.histoiresReservees) {
      if (!connues.has(id)) {
        defauts.push(`Chapitre ${n} : l'histoire « ${id} » n'existe pas dans le livre.`);
      }
    }
    const nb = options.nombreHistoires;
    if (
      nb &&
      (fiche.histoiresReservees.length < nb.min || fiche.histoiresReservees.length > nb.max)
    ) {
      defauts.push(
        `Chapitre ${n} : ${fiche.histoiresReservees.length} histoire(s) réservée(s), il en faut entre ${nb.min} et ${nb.max}.`,
      );
    }
  }

  if (options.nombreTitre !== undefined) {
    const present = sortie.elementsTitre?.length;
    if (present !== options.nombreTitre) {
      defauts.push(
        `Le titre annonce ${options.nombreTitre} éléments, mais « elementsTitre » en liste ${present ?? 0}.`,
      );
    }
  }
  return defauts;
}

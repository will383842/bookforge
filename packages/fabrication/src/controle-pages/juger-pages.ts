/**
 * Jugement de toutes les pages (tâche 6.4-A). Fonction pure : elle reçoit des mesures
 * déjà prises et rend un rapport. Un contrôle non exécuté vaut « non_fait », jamais « reussi ».
 */

import type { RESULTATS_CONTROLE } from "@bookforge/shared";

export type EtatControle = (typeof RESULTATS_CONTROLE)[number];

export interface MesurePage {
  numero: number;
  blancheVoulue: boolean;
  tauxEncre: number | null;
  debordements: { element: string; depassementMm: number }[];
  enTeteDansMarge: boolean | null;
  corpsMinPt: number | null;
  figures: { figKey: string; chargee: boolean; dpi: number | null; texteMinPt: number | null }[];
}

export interface DefautPage {
  page: number;
  code: string;
  gravite: "bloquant" | "avertissement";
  detail: string;
}

export interface RapportPages {
  etat: EtatControle;
  pagesAttendues: number;
  pagesControlees: number;
  defauts: DefautPage[];
  nonMesure: string[];
}

/** Seuils (docs/chantiers/2026-12-19/fabrication.md §3) : paramètres, jamais des constantes cachées. */
export interface SeuilsPages {
  dpiMin: number;
  policeMinPt: number;
  /** Taux d'encre en dessous duquel une page est considérée vide. */
  encreVideMax: number;
}
export const SEUILS_PAGES_DEFAUT: SeuilsPages = { dpiMin: 300, policeMinPt: 7, encreVideMax: 0 };

export function jugerPages(
  support: "papier" | "epub",
  pagesAttendues: number,
  mesures: readonly MesurePage[],
  seuils: Partial<SeuilsPages> = {},
): RapportPages {
  const s = { ...SEUILS_PAGES_DEFAUT, ...seuils };
  const defauts: DefautPage[] = [];
  const nonMesure: string[] = [];
  const bloquant = (page: number, code: string, detail: string): void => {
    defauts.push({ page, code, gravite: "bloquant", detail });
  };

  // Complétude : 1..pagesAttendues, chaque numéro une seule fois.
  const vus = new Set<number>();
  let incoherent = pagesAttendues <= 0 || mesures.length !== pagesAttendues;
  for (const m of mesures) {
    if (vus.has(m.numero) || m.numero < 1 || m.numero > pagesAttendues) incoherent = true;
    vus.add(m.numero);
  }
  if (!incoherent) {
    for (let n = 1; n <= pagesAttendues; n++) if (!vus.has(n)) incoherent = true;
  }

  for (const m of mesures) {
    for (const d of m.debordements) {
      bloquant(m.numero, "debordement", `${d.element} dépasse de ${d.depassementMm} mm`);
    }
    if (m.tauxEncre === null) {
      nonMesure.push(`page ${m.numero} : taux d'encre`);
    } else if (m.tauxEncre <= s.encreVideMax && !m.blancheVoulue) {
      bloquant(m.numero, "page_vide", "page vide non voulue");
    }
    if (support === "papier") {
      if (m.enTeteDansMarge === null) nonMesure.push(`page ${m.numero} : en-tête`);
      else if (!m.enTeteDansMarge)
        bloquant(m.numero, "en_tete_hors_marge", "en-tête hors de la marge");
    }
    if (m.corpsMinPt === null) nonMesure.push(`page ${m.numero} : corps du texte`);
    else if (support === "papier" && m.corpsMinPt < s.policeMinPt) {
      bloquant(
        m.numero,
        "police_trop_petite",
        `corps à ${m.corpsMinPt} pt (minimum ${s.policeMinPt})`,
      );
    }
    for (const f of m.figures) {
      if (!f.chargee) {
        bloquant(m.numero, "figure_absente", `figure ${f.figKey} non chargée`);
        continue;
      }
      if (support !== "papier") continue;
      if (f.dpi === null) nonMesure.push(`page ${m.numero} : résolution de ${f.figKey}`);
      else if (f.dpi < s.dpiMin) {
        bloquant(
          m.numero,
          "image_basse_resolution",
          `${f.figKey} à ${f.dpi} DPI (minimum ${s.dpiMin})`,
        );
      }
      if (f.texteMinPt !== null && f.texteMinPt < s.policeMinPt) {
        bloquant(m.numero, "police_trop_petite", `texte de ${f.figKey} à ${f.texteMinPt} pt`);
      }
    }
  }

  const etat: EtatControle = defauts.some((d) => d.gravite === "bloquant")
    ? "echoue"
    : incoherent || nonMesure.length > 0
      ? "non_fait"
      : "reussi";
  if (incoherent) {
    nonMesure.unshift(
      `pages : ${mesures.length} mesurées pour ${pagesAttendues} attendues (ou numéros en double ou manquants)`,
    );
  }
  return { etat, pagesAttendues, pagesControlees: mesures.length, defauts, nonMesure };
}

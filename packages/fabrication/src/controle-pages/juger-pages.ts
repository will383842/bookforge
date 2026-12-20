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

/** Un nombre absent ou non fini (NaN, ±Infinity) est « non mesuré », jamais une valeur. */
const mesure = (v: number | null): number | null => (v !== null && Number.isFinite(v) ? v : null);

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
      if (!Number.isFinite(d.depassementMm)) {
        nonMesure.push(`page ${m.numero} : débordement de ${d.element}`);
      } else if (d.depassementMm > 0) {
        bloquant(m.numero, "debordement", `${d.element} dépasse de ${d.depassementMm} mm`);
      }
    }
    const encre = mesure(m.tauxEncre);
    if (encre === null) {
      nonMesure.push(`page ${m.numero} : taux d'encre`);
    } else if (encre <= s.encreVideMax && !m.blancheVoulue) {
      bloquant(m.numero, "page_vide", "page vide non voulue");
    } else if (encre > s.encreVideMax && m.blancheVoulue) {
      bloquant(m.numero, "page_blanche_encree", "page blanche voulue mais elle porte de l'encre");
    }
    if (support === "papier") {
      if (m.enTeteDansMarge === null) nonMesure.push(`page ${m.numero} : en-tête`);
      else if (!m.enTeteDansMarge)
        bloquant(m.numero, "en_tete_hors_marge", "en-tête hors de la marge");
    }
    if (support === "papier") {
      const corps = mesure(m.corpsMinPt);
      if (corps === null) nonMesure.push(`page ${m.numero} : corps du texte`);
      else if (corps < s.policeMinPt) {
        bloquant(m.numero, "police_trop_petite", `corps à ${corps} pt (minimum ${s.policeMinPt})`);
      }
    }
    for (const f of m.figures) {
      if (!f.chargee) {
        bloquant(m.numero, "figure_absente", `figure ${f.figKey} non chargée`);
        continue;
      }
      if (support !== "papier") continue;
      const dpi = mesure(f.dpi);
      const texte = mesure(f.texteMinPt);
      if (f.texteMinPt !== null && texte === null) {
        nonMesure.push(`page ${m.numero} : taille du texte de ${f.figKey}`);
      }
      if (dpi === null) nonMesure.push(`page ${m.numero} : résolution de ${f.figKey}`);
      else if (dpi < s.dpiMin) {
        bloquant(
          m.numero,
          "image_basse_resolution",
          `${f.figKey} à ${dpi} DPI (minimum ${s.dpiMin})`,
        );
      }
      if (texte !== null && texte < s.policeMinPt) {
        bloquant(m.numero, "police_trop_petite", `texte de ${f.figKey} à ${texte} pt`);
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

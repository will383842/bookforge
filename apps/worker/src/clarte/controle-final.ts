/**
 * Lot A4 : lecture finale du livre et contrôle final (16 points).
 * Module pur : ni base, ni réseau, ni horloge, ni IA. Les entrées ne sont jamais modifiées.
 * Note : l'état d'un contrôle est `echoue` (valeur de `RESULTATS_CONTROLE`), pas « echec ».
 */
import type { EtatControle } from "./inspiration.js";

export interface PieceLue {
  position: number;
  titre: string;
  texte: string;
}
export interface SchemaLu {
  id: string;
  position: number;
  ancre: string;
  titre: string;
  legende: string;
  etiquettes: readonly string[];
}

/** Occurrences (chevauchements compris) d'une ancre dans un texte. */
function positionsAncre(texte: string, ancre: string): number[] {
  const res: number[] = [];
  if (ancre === "") return res;
  let i = texte.indexOf(ancre);
  while (i !== -1) {
    res.push(i);
    i = texte.indexOf(ancre, i + 1);
  }
  return res;
}

function description(s: SchemaLu): string {
  const etiq = s.etiquettes.length > 0 ? s.etiquettes.join(", ") : "aucune";
  return `[Schéma ${s.id} — ${s.titre}. Légende : ${s.legende} Étiquettes : ${etiq}.]`;
}

/**
 * Livre dans l'ordre des positions. Chaque schéma est décrit en texte juste après le paragraphe
 * de son ancre (dans la pièce de même position). Ancre absente ou présente deux fois : le
 * schéma est listé dans `schemasNonPlaces`, jamais placé au hasard.
 */
export function livreALire(
  pieces: readonly PieceLue[],
  schemas: readonly SchemaLu[],
): { texte: string; schemasNonPlaces: string[] } {
  const ordonnees = [...pieces].sort((a, b) => a.position - b.position);
  const nonPlaces: string[] = [];
  const parPiece = new Map<number, { decalage: number; ordre: number; desc: string }[]>();

  schemas.forEach((s, ordre) => {
    const cible = ordonnees.filter((p) => p.position === s.position);
    const pos = cible.length === 1 ? positionsAncre(cible[0]!.texte, s.ancre) : [];
    if (pos.length !== 1) {
      nonPlaces.push(s.id);
      return;
    }
    const texte = cible[0]!.texte;
    // Fin du paragraphe où l'ancre se TERMINE : une ancre sur deux paragraphes n'est pas coupée.
    const finAncre = pos[0]! + s.ancre.trimEnd().length;
    const fin = /\r?\n[ \t]*\r?\n/.exec(texte.slice(finAncre));
    const decalage = fin ? finAncre + fin.index : texte.length;
    const liste = parPiece.get(s.position) ?? [];
    liste.push({ decalage, ordre, desc: description(s) });
    parPiece.set(s.position, liste);
  });

  const blocs = ordonnees.map((p) => {
    let corps = p.texte;
    const ins = (parPiece.get(p.position) ?? []).sort(
      (a, b) => b.decalage - a.decalage || b.ordre - a.ordre,
    );
    for (const i of ins)
      corps = `${corps.slice(0, i.decalage)}\n\n${i.desc}${corps.slice(i.decalage)}`;
    return `# ${p.titre}\n\n${corps}`;
  });
  return { texte: blocs.join("\n\n"), schemasNonPlaces: nonPlaces };
}

export const POINTS_CONTROLE: readonly { cle: string; libelle: string }[] = [
  { cle: "sujet-compris", libelle: "Le sujet est compris dès le début" },
  { cle: "page-au-hasard", libelle: "Une page ouverte au hasard est comprise" },
  { cle: "lisible-12-ans", libelle: "Le livre est lisible à 12 ans" },
  { cle: "pas-de-jargon", libelle: "Pas de jargon" },
  { cle: "faits-sources", libelle: "Les faits sont sourcés" },
  { cle: "citations-fideles", libelle: "Les citations sont fidèles aux sources" },
  { cle: "histoires", libelle: "Les histoires sont vraies ou annoncées comme inventées" },
  { cle: "pas-de-redite", libelle: "Pas de redite" },
  { cle: "pas-de-contradiction", libelle: "Pas de contradiction" },
  { cle: "une-chose-apprise", libelle: "Une chose apprise par chapitre" },
  { cle: "style-respecte", libelle: "Le style est respecté" },
  { cle: "passages-decrochage", libelle: "Les passages où l'on décroche sont relevés" },
  { cle: "aucun-nom-inspiration", libelle: "Aucun nom d'inspiration" },
  { cle: "schemas-accord", libelle: "Les schémas sont d'accord avec le texte" },
  { cle: "pages-verifiees", libelle: "Toutes les pages sont vérifiées" },
  { cle: "fichiers-valides", libelle: "Les fichiers sont valides" },
];

export interface ResultatPoint {
  cle: string;
  etat: EtatControle;
  detail: string;
}

const SEPARATEUR = " ; ";
const GRAVITE: Record<EtatControle, number> = { reussi: 0, non_fait: 1, echoue: 2 };
const POINT_QUI_AVERTIT = "passages-decrochage";

/** Au point 12, un échec avertit seulement : le contrôle non fait, qui bloque, passe devant. */
function gravite(r: ResultatPoint): number {
  return r.cle === POINT_QUI_AVERTIT && r.etat === "non_fait" ? 3 : GRAVITE[r.etat];
}

function detailParDefaut(etat: EtatControle, libelle: string): string {
  return etat === "non_fait"
    ? `Ce contrôle n'a pas encore été fait (${libelle}).`
    : `Ce contrôle a trouvé un défaut (${libelle}).`;
}

/**
 * Bilan des 16 points, toujours rendus dans l'ordre. Point absent : `non_fait`. Clé en double :
 * le pire état gagne (`echoue`, puis `non_fait`, puis `reussi` ; au point 12, `non_fait` d'abord),
 * avec les détails de cet état. Clé ou état inconnu : `RangeError`. Tout ce qui n'est pas
 * `reussi` bloque, sauf le point 12 en `echoue` (avertit seulement).
 */
export function bilanFinal(recus: readonly ResultatPoint[]): {
  pret: boolean;
  points: ResultatPoint[];
  bloquants: string[];
} {
  const connues = new Set(POINTS_CONTROLE.map((p) => p.cle));
  const pires = new Map<string, ResultatPoint>();
  for (const r of recus) {
    if (!connues.has(r.cle)) throw new RangeError(`Point de contrôle inconnu : ${r.cle}`);
    // Les états viennent de la base : le type ne suffit pas à écarter une valeur inconnue.
    if (!Object.hasOwn(GRAVITE, r.etat)) {
      throw new RangeError(`État de contrôle inconnu (${r.cle}) : ${String(r.etat)}`);
    }
    const actuel = pires.get(r.cle);
    if (!actuel || gravite(r) > gravite(actuel)) {
      pires.set(r.cle, { ...r, detail: r.detail.trim() });
    } else if (r.etat === actuel.etat) {
      const details = new Set([...actuel.detail.split(SEPARATEUR), r.detail.trim()]);
      pires.set(r.cle, { ...actuel, detail: [...details].filter(Boolean).join(SEPARATEUR) });
    }
  }
  const points: ResultatPoint[] = [];
  const bloquants: string[] = [];
  for (const { cle, libelle } of POINTS_CONTROLE) {
    const r = pires.get(cle) ?? { cle, etat: "non_fait" as const, detail: "" };
    const detail =
      r.etat !== "reussi" && r.detail === "" ? detailParDefaut(r.etat, libelle) : r.detail;
    points.push({ cle, etat: r.etat, detail });
    const avertit = r.etat === "echoue" && cle === POINT_QUI_AVERTIT;
    const bloque = r.etat !== "reussi" && !avertit;
    if (bloque) bloquants.push(`${libelle} : ${detail}`);
  }
  return { pret: bloquants.length === 0, points, bloquants };
}

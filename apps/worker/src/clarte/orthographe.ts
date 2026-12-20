/**
 * Garde de l'orthographe finale (tâche 5.7-A, `clarte-1`).
 *
 * Module pur : aucune base, aucun appel. Il ne CHERCHE pas les fautes ; il filtre les
 * retouches ancrées qu'un correcteur propose, pour ne laisser passer que les fautes SÛRES :
 * une retouche qui touche à un chiffre, une adresse, une balise, un titre, une citation, un
 * nom propre, une négation, ou qui dépasse trois mots, est REFUSÉE et listée, jamais
 * appliquée en silence. Une retouche refusée n'annule pas les autres.
 *
 * Application : `appliquerEditions` (`../edits`). Tout `after` contenant `$` est refusé en
 * amont, car `edits.ts` passe le remplacement à `String.replace`, qui interprète `$&`, `$'`
 * et `$$` (correction à faire par le propriétaire de `edits.ts`).
 *
 * Rejouable : sur un texte déjà corrigé, l'ancre est absente, donc rien ne change.
 */

import { createHash } from "node:crypto";
import { normaliserTypographie } from "@bookforge/shared";
import { pivotWordCount, type PieceEcrite } from "../context.js";
import { appliquerEditions, resoudrePiece, type AnchoredEdit } from "../edits.js";

export interface RefusOrthographe {
  edit: AnchoredEdit;
  motif: string;
}

export interface AttestationOrthographe {
  /** Empreinte du manuscrit AVANT : celle du texte jugé. */
  empreinteAvant: string;
  empreinteApres: string;
  appliquees: number;
  refusees: RefusOrthographe[];
}

const MAX_MOTS = 3;

/** Empreinte du manuscrit : position et contenu de chaque pièce, dans l'ordre des positions. */
function empreinte(pieces: readonly PieceEcrite[]): string {
  const h = createHash("sha256");
  for (const p of [...pieces].sort((a, b) => a.position - b.position)) {
    h.update(`${p.position}\u0000${p.content}\u0001`);
  }
  return h.digest("hex");
}

const mots = (s: string): string[] => s.split(/\s+/).filter((m) => m !== "");

function chiffres(s: string): string[] {
  return s.match(/\p{N}+/gu) ?? [];
}

function adresses(s: string): string[] {
  return s.match(/https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+/giu) ?? [];
}

const NEGATIONS = new Set([
  "ne",
  "n",
  "pas",
  "jamais",
  "plus",
  "rien",
  "personne",
  "aucun",
  "aucune",
  "guère",
  "guere",
  "nullement",
  "aucunement",
  "ni",
  "non",
  "sans",
  "not",
  "no",
  "never",
  "none",
  "nothing",
  "nobody",
  "nor",
  "neither",
  "without",
]);

function negations(s: string): string[] {
  const bas = s.toLowerCase().replace(/n[’']t\b/g, " not ");
  return (bas.match(/[\p{L}]+/gu) ?? []).filter((m) => NEGATIONS.has(m)).sort();
}

const egales = (a: string[], b: string[]): boolean => a.join("\u0000") === b.join("\u0000");

/**
 * Abréviations et initiales dont le point ne termine pas la phrase : « M. », « Mme. »,
 * « Dr. », « J. K. ». Le nom propre qui suit reste donc protégé. (« Point » n'y est pas :
 * seul le point de ponctuation compte ici.)
 */
const ABREVIATIONS = new Set([
  "m",
  "mm",
  "mme",
  "mmes",
  "mlle",
  "mlles",
  "me",
  "mes",
  "dr",
  "drs",
  "pr",
  "prof",
  "mgr",
  "mr",
  "mrs",
  "ms",
  "st",
  "ste",
  "sts",
  "stes",
  "cdt",
  "gal",
  "col",
  "lt",
  "capt",
  "sgt",
  "hon",
  "rev",
  "jr",
  "sr",
]);

/** Vrai si le texte (sans espaces finaux) se termine par « Abréviation. » ou « X. » (initiale). */
function finitParAbreviation(avantPoint: string): boolean {
  const m = /(?:^|[^\p{L}\p{M}])([\p{L}\p{M}]{1,5})$/u.exec(avantPoint);
  if (m === null) return false;
  const mot = m[1] ?? "";
  if (ABREVIATIONS.has(mot.toLowerCase())) return true;
  return /^\p{Lu}$/u.test(mot); // initiale : une seule majuscule
}

/** Un mot à majuscule qui n'est pas en début de phrase, dans `prefixe + fragment`. */
function majusculeHorsDebut(prefixe: string, fragment: string): boolean {
  const re = /\p{Lu}[\p{L}\p{M}'’-]*/gu;
  const tout = prefixe + fragment;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tout)) !== null) {
    if (m.index + m[0].length <= prefixe.length) continue; // hors du fragment
    const precedent = tout.slice(0, m.index);
    const sansEspaces = precedent.replace(/[ \t\u00a0\u202f>*_\-#"«“‘'(\[]+$/u, "");
    const finPhrase =
      /[!?…]$/u.test(sansEspaces) ||
      (sansEspaces.endsWith(".") && !finitParAbreviation(sansEspaces.slice(0, -1)));
    const debutDePhrase = sansEspaces.trim() === "" || finPhrase || /\n$/u.test(sansEspaces);
    if (!debutDePhrase) return true;
  }
  return false;
}

/** Vrai si la position est à l'intérieur d'une balise `{{…}}`. */
function dansBalise(contenu: string, debut: number, fin: number): boolean {
  const re = /\{\{[^}]*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(contenu)) !== null) {
    if (debut < m.index + m[0].length && fin > m.index) return true;
  }
  return false;
}

const SAUT_PARAGRAPHE = /\n[ \t]*\n/g;

/** Bornes du paragraphe (séparé par une ligne vide) qui contient la position. */
function bornesParagraphe(contenu: string, position: number): { debut: number; fin: number } {
  let debut = 0;
  let fin = contenu.length;
  for (const m of contenu.matchAll(SAUT_PARAGRAPHE)) {
    const finSaut = m.index + m[0].length;
    if (finSaut <= position) debut = finSaut;
    else if (m.index >= position) {
      fin = m.index;
      break;
    }
  }
  return { debut, fin };
}

/**
 * Vrai si la position est dans un passage entre guillemets, ou dans un paragraphe dont les
 * guillemets droits sont en nombre impair (on ne sait plus où la citation s'arrête).
 * Gère « », ‹ ›, „ “ (allemand), “ ” (anglais) ; les guillemets droits se comptent par paragraphe.
 */
function dansCitation(contenu: string, debut: number): boolean {
  const { debut: dp, fin: fp } = bornesParagraphe(contenu, debut);
  const droits = (contenu.slice(dp, fp).match(/"/g) ?? []).length;
  if (droits % 2 === 1) return true;
  if ((contenu.slice(dp, debut).match(/"/g) ?? []).length % 2 === 1) return true;
  let fr = 0;
  let simple = 0;
  let de = 0;
  let en = 0;
  for (const c of contenu.slice(0, debut)) {
    if (c === "«") fr++;
    else if (c === "»") fr = Math.max(0, fr - 1);
    else if (c === "‹") simple++;
    else if (c === "›") simple = Math.max(0, simple - 1);
    else if (c === "„") de++;
    else if (c === "“") {
      if (de > 0) de--;
      else en++;
    } else if (c === "”") {
      if (de > 0) de--;
      else en = Math.max(0, en - 1);
    }
  }
  return fr + simple + de + en > 0;
}

const estLettreOuChiffre = (c: string | undefined): boolean =>
  c !== undefined && /[\p{L}\p{M}\p{N}]/u.test(c);

/** Dernier caractère avant `i` et premier à partir de `j` (code points entiers). */
const avant = (t: string, i: number): string | undefined => Array.from(t.slice(0, i)).pop();
const apres = (t: string, j: number): string | undefined => Array.from(t.slice(j, j + 2))[0];

/** L'ancre commence et finit sur des bornes de mots (lettres, chiffres, accents compris). */
function surMotsEntiers(contenu: string, debut: number, fin: number, ancre: string): boolean {
  const premier = Array.from(ancre)[0];
  const dernier = Array.from(ancre).pop();
  if (estLettreOuChiffre(premier) && estLettreOuChiffre(avant(contenu, debut))) return false;
  if (estLettreOuChiffre(dernier) && estLettreOuChiffre(apres(contenu, fin))) return false;
  return true;
}

/**
 * Vrai si `après` se lit déjà dans le texte, en mots entiers, et RECOUVRE toute l'ancre.
 * Un simple chevauchement ne suffit pas : « le le » → « le » reste une vraie correction.
 */
function dejaFaite(contenu: string, debut: number, fin: number, after: string): boolean {
  if (after === "") return false;
  let i = contenu.indexOf(after);
  while (i !== -1) {
    const j = i + after.length;
    if (i <= debut && j >= fin && surMotsEntiers(contenu, i, j, after)) return true;
    i = contenu.indexOf(after, i + 1);
  }
  return false;
}

/** Vrai si l'ancre est dans une adresse du texte ou collée à un nombre. */
function dansAdresseOuNombre(contenu: string, debut: number, fin: number): boolean {
  for (const m of contenu.matchAll(/https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+/giu)) {
    if (debut < m.index + m[0].length && fin > m.index) return true;
  }
  return /\p{N}/u.test(avant(contenu, debut) ?? "") || /\p{N}/u.test(apres(contenu, fin) ?? "");
}

/** Vrai si la ligne qui contient la position est un titre (`# …`). */
function dansTitre(contenu: string, debut: number): boolean {
  const ligne = contenu.lastIndexOf("\n", debut - 1) + 1;
  return /^\s{0,3}#{1,6}\s/.test(contenu.slice(ligne));
}

interface Retenue {
  edit: AnchoredEdit;
  position: number;
  debut: number;
  fin: number;
}

/**
 * Sépare les retouches sûres des retouches refusées. Ordre des gardées = ordre d'entrée.
 * `langue` ne sert qu'à retrouver une ancre retapée avec une typographie différente.
 */
export function garderFautesSures(
  pieces: readonly PieceEcrite[],
  edits: readonly AnchoredEdit[],
  langue = "fr",
): { gardees: AnchoredEdit[]; refusees: RefusOrthographe[] } {
  const gardees: AnchoredEdit[] = [];
  const refusees: RefusOrthographe[] = [];
  const retenues: Retenue[] = [];
  const refus = (edit: AnchoredEdit, motif: string): void => {
    refusees.push({ edit, motif });
  };

  for (const edit of edits) {
    const { before, after } = edit;

    if (after.includes("$")) {
      refus(edit, "le remplacement contient « $ » : interprété par le remplacement de texte");
      continue;
    }
    if (before === after) {
      refus(edit, "la retouche ne change rien");
      continue;
    }
    if (Math.max(mots(before).length, mots(after).length) > MAX_MOTS) {
      refus(edit, `la retouche touche plus de ${MAX_MOTS} mots`);
      continue;
    }
    if (/\{\{|\}\}/.test(before) || /\{\{|\}\}/.test(after)) {
      refus(edit, "la retouche touche une balise {{…}}");
      continue;
    }
    if (!egales(chiffres(before), chiffres(after))) {
      refus(edit, "la retouche change un chiffre");
      continue;
    }
    if (!egales(adresses(before), adresses(after))) {
      refus(edit, "la retouche change une adresse");
      continue;
    }
    if (/[\r\n\u2028\u2029]/.test(before) || /[\r\n\u2028\u2029]/.test(after)) {
      refus(edit, "la retouche contient un retour à la ligne");
      continue;
    }
    if (/[«»“”„‹›"]/.test(before) || /[«»“”„‹›"]/.test(after)) {
      refus(edit, "la retouche touche à des guillemets");
      continue;
    }
    if (!egales(negations(before), negations(after))) {
      refus(edit, "la retouche change une négation");
      continue;
    }

    const piece = resoudrePiece(pieces, edit.chapterId);
    if (piece === undefined) {
      refus(edit, "aucune pièce du manuscrit ne porte cet identifiant");
      continue;
    }
    const contenu = piece.content;
    // L'ancre doit être unique : on s'appuie sur `appliquerEditions` pour ses règles de
    // recherche (exact, puis typographie normalisée), sans rien modifier.
    const essai = appliquerEditions([piece], [{ ...edit, chapterId: String(piece.position) }], {
      langue,
    });
    const rejet = essai.rejected[0];
    if (rejet !== undefined) {
      refus(edit, rejet.reason);
      continue;
    }
    const ancre = contenu.includes(before) ? before : normaliserTypographie(before, langue);
    const debut = contenu.indexOf(ancre);
    const fin = debut + ancre.length;

    if (!surMotsEntiers(contenu, debut, fin, ancre)) {
      refus(edit, "l'ancre n'est pas sur des mots entiers (partie d'un mot plus long)");
      continue;
    }
    if (
      dejaFaite(
        contenu,
        debut,
        fin,
        contenu.includes(before) ? after : normaliserTypographie(after, langue),
      )
    ) {
      refus(edit, "retouche déjà faite : le texte porte déjà le remplacement");
      continue;
    }
    if (dansAdresseOuNombre(contenu, debut, fin)) {
      refus(edit, "la retouche est dans une adresse ou collée à un nombre");
      continue;
    }
    if (dansBalise(contenu, debut, fin)) {
      refus(edit, "la retouche est à l'intérieur d'une balise {{…}}");
      continue;
    }
    if (dansTitre(contenu, debut)) {
      refus(edit, "la retouche touche un titre");
      continue;
    }
    if (dansCitation(contenu, debut)) {
      refus(edit, "la retouche est dans un passage entre guillemets");
      continue;
    }
    const prefixe = contenu.slice(0, debut);
    if (majusculeHorsDebut(prefixe, before) || majusculeHorsDebut(prefixe, after)) {
      refus(edit, "la retouche touche un mot à majuscule hors début de phrase");
      continue;
    }
    if (retenues.some((r) => r.position === piece.position && debut < r.fin && fin > r.debut)) {
      refus(edit, "la retouche chevauche une autre retouche");
      continue;
    }

    retenues.push({ edit, position: piece.position, debut, fin });
    gardees.push(edit);
  }

  return { gardees, refusees };
}

/**
 * Garde, applique, puis normalise la typographie des seules pièces modifiées.
 * Ne modifie pas `pieces` ; rend de nouvelles pièces et l'attestation.
 */
export function appliquerOrthographe(
  pieces: readonly PieceEcrite[],
  edits: readonly AnchoredEdit[],
  langue: string,
): { pieces: PieceEcrite[]; attestation: AttestationOrthographe } {
  const { gardees, refusees } = garderFautesSures(pieces, edits, langue);
  const sortie = appliquerEditions(pieces, gardees, { langue });

  // Une retouche gardée peut encore être refusée à l'application (ancre devenue ambiguë
  // après une autre retouche) : elle est listée, jamais perdue.
  const tardives: RefusOrthographe[] = sortie.rejected.map((r) => ({
    edit: gardees.find((g) => g.chapterId === r.chapterId && g.before === r.before) ?? {
      chapterId: r.chapterId,
      before: r.before,
      after: "",
    },
    motif: r.reason,
  }));

  const modifs = new Map(sortie.updated.map((u) => [u.position, u.content]));
  const resultat = pieces.map((p) => {
    const nouveau = modifs.get(p.position);
    if (nouveau === undefined) return { ...p };
    const content = normaliserTypographie(nouveau, langue);
    return { ...p, content, wordCount: pivotWordCount(content) };
  });

  return {
    pieces: resultat,
    attestation: {
      empreinteAvant: empreinte(pieces),
      empreinteApres: empreinte(resultat),
      appliquees: sortie.applied,
      refusees: [...refusees, ...tardives],
    },
  };
}

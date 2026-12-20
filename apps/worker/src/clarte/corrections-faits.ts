/**
 * Corrections de faits (5.5-A1) : les constats de W5 deviennent des éditions ancrées.
 *
 * Avant ce module, `extraireEditions` ignorait ces constats (ni `chapterId`, ni `before`, ni
 * `after`) : rien n'était corrigé et rien ne le disait. Ici, chaque constat devient soit une
 * correction, soit une entrée `nonCorriges` avec son motif. Rien n'est jamais perdu en silence.
 *
 * Module pur : ni base, ni réseau, ni horloge, ni appel IA. Les entrées ne sont pas modifiées.
 * Principe : en cas de doute, ne pas corriger et le dire. Une correction fausse abîme un livre.
 *
 * Limites :
 * - Un nombre écrit en toutes lettres (« deux cents ») n'est pas contrôlé.
 * - Supprimer une phrase peut laisser « Ce chiffre… » orphelin dans la suivante : d'où
 *   `positionsARelire`.
 * - Un mot à majuscule est comparé mot à mot, sans lemmatisation ni accords.
 */

import type { FactCheckReport, FactFinding } from "@bookforge/shared";
import { normaliserTypographie } from "@bookforge/shared";
import type { PieceEcrite } from "../context.js";
import { resoudrePiece, type AnchoredEdit } from "../edits.js";
import type { FaitPourPrompt } from "./faits.js";
import type { EtatControle } from "./inspiration.js";

export type PieceACorriger = Pick<PieceEcrite, "position" | "kind" | "title" | "content">;

export type MotifNonCorrige =
  | "passage-introuvable"
  | "passage-ambigu"
  | "phrase-incomplete"
  | "zone-protegee"
  | "valeur-absente-des-faits"
  | "sans-proposition"
  | "constat-contradictoire"
  | "chevauchement"
  | "non-tranche"
  | "sans-effet";

export interface CorrectionFait {
  position: number;
  edition: AnchoredEdit;
  constat: FactFinding;
}

export interface ConstatNonCorrige {
  claim: string;
  location: string;
  motif: MotifNonCorrige;
  detail: string;
}

export interface PlanCorrections {
  corrections: CorrectionFait[];
  nonCorriges: ConstatNonCorrige[];
  avertissements: string[];
}

export interface ResultatCorrections {
  etat: EtatControle;
  restants: ConstatNonCorrige[];
  positionsARelire: number[];
}

/* ------------------------------------------------------------------ outils */

const ESPACES_MILLIERS = /[ \u00a0\u202f]/g;
const NOMBRE = /\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?/g;
const MOT = /[\p{L}\p{M}]+/gu;
const GRAVITE: Record<FactFinding["severity"], number> = { mineur: 0, important: 1, majeur: 2 };
const FIN_PHRASE = /[.!?…]/;
const FERMANTS = /[»”"’')\]]/;
const OUVRANTS = /[«“"‘'(\[\s]/;
const ABREVIATIONS = new Set([
  "m",
  "mm",
  "mme",
  "mlle",
  "dr",
  "pr",
  "st",
  "ste",
  "cf",
  "etc",
  "vs",
  "p",
  "n",
]);

function compter(source: string, aiguille: string): number {
  if (aiguille.length === 0) return 0;
  let total = 0;
  let index = source.indexOf(aiguille);
  while (index !== -1) {
    total += 1;
    index = source.indexOf(aiguille, index + aiguille.length);
  }
  return total;
}

function nombresDe(texte: string): Set<string> {
  const trouves = texte.match(NOMBRE) ?? [];
  return new Set(trouves.map((n) => n.replace(ESPACES_MILLIERS, "").replace(",", ".")));
}

const COURANTS = new Set(
  (
    "le la les l un une des du de d à au aux en et ou mais donc or ni car ce cet cette ces il elle ils " +
    "elles on nous vous je tu y se sa son ses mon ma mes ton ta tes notre nos votre vos leur leurs " +
    "dans sur sous par pour avec sans chez vers entre selon si comme quand lorsque puis ensuite alors " +
    "aussi cependant pourtant ainsi enfin cela ceci ça qui que dont où tout tous toute toutes plus " +
    "moins très pas ne n peu chaque plusieurs après avant depuis pendant lors " +
    "the a an and but or so yet he she it they we you i in on at of to for with by from this that " +
    "these those his her their its our your my there then when while as if because however although " +
    "after before during since until about each every some many most all no not also still just only"
  ).split(" "),
);

/**
 * Vrai si la position `i` de `texte` commence une phrase. Les espaces, guillemets ouvrants et
 * fermants avant elle sont ignorés ; un point d'abréviation (« M. », « Dr. ») ne termine pas
 * la phrase. `parDefaut` vaut pour le début du texte : il se juge à la place réelle du livre.
 */
function debutDePhraseA(texte: string, i: number, parDefaut: boolean): boolean {
  let j = i - 1;
  while (j >= 0) {
    const c = texte.charAt(j);
    if (c === "\n") return true;
    if (OUVRANTS.test(c) || FERMANTS.test(c)) j -= 1;
    else break;
  }
  if (j < 0) return parDefaut;
  const c = texte.charAt(j);
  if (!FIN_PHRASE.test(c)) return false;
  if (c === ".") {
    const mot = /(\p{L}+)$/u.exec(texte.slice(0, j))?.[1]?.toLowerCase();
    if (mot !== undefined && (mot.length === 1 || ABREVIATIONS.has(mot))) return false;
  }
  return true;
}

/** Mots à majuscule (minuscules pour la comparaison), avec leur rang de début de phrase. */
function motsAMajuscule(
  texte: string,
  debutEstPhrase: boolean,
): { mot: string; initial: boolean }[] {
  const sortie: { mot: string; initial: boolean }[] = [];
  for (const m of texte.matchAll(MOT)) {
    const mot = m[0];
    const debut = m.index ?? 0;
    const premier = mot.charAt(0);
    if (premier === premier.toLowerCase()) continue;
    sortie.push({ mot: mot.toLowerCase(), initial: debutDePhraseA(texte, debut, debutEstPhrase) });
  }
  return sortie;
}

function motsDe(texte: string): Set<string> {
  return new Set((texte.match(MOT) ?? []).map((m) => m.toLowerCase()));
}

/** Contrôle des valeurs d'une proposition. Rend le motif de refus, ou null. */
function controlerValeurs(
  constat: FactFinding,
  proposition: string,
  passage: string,
  faits: readonly FaitPourPrompt[],
  debutEstPhrase: boolean,
): string | null {
  const pertinents =
    constat.factId === undefined ? faits : faits.filter((f) => f.id === constat.factId);
  if (constat.factId !== undefined && pertinents.length === 0) {
    return `le fait « ${constat.factId} » n'existe pas dans les faits fournis`;
  }
  const texteFaits = pertinents.map((f) => `${f.claim} ${f.date ?? ""}`).join(" \n ");
  const nombresFaits = nombresDe(texteFaits);
  for (const n of nombresDe(proposition)) {
    if (!nombresFaits.has(n)) return `le nombre « ${n} » ne figure dans aucun fait retenu`;
  }
  const motsFaits = motsDe(texteFaits);
  const motsPassage = motsDe(passage);
  const strict = constat.kind === "nom-propre";
  for (const { mot, initial } of motsAMajuscule(proposition, debutEstPhrase)) {
    if (motsFaits.has(mot)) continue;
    if (!strict && motsPassage.has(mot)) continue;
    if (!strict && initial && COURANTS.has(mot)) continue;
    return `le mot « ${mot} » ne figure ni dans les faits retenus ni dans le passage d'origine`;
  }
  return null;
}

/** Retrouve l'unique passage visé : au caractère près, puis après normalisation. */
function localiser(
  constat: FactFinding,
  pieces: readonly PieceACorriger[],
  langue: string,
):
  | { ok: true; piece: PieceACorriger; texte: string; debut: number }
  | { ok: false; motif: MotifNonCorrige; detail: string } {
  const formes = [constat.claim, normaliserTypographie(constat.claim, langue)];
  for (const forme of formes) {
    const parPiece = pieces.map((p) => ({ p, n: compter(p.content, forme) }));
    const total = parPiece.reduce((s, x) => s + x.n, 0);
    if (total === 0) continue;
    let cible: PieceACorriger | undefined;
    if (total === 1) {
      cible = parPiece.find((x) => x.n === 1)?.p;
    } else {
      const tete = constat.location.split(",")[0] ?? "";
      const complete = pieces.map((p) => ({ ...p, wordCount: 0, summary: null }));
      const resolue = resoudrePiece(complete, tete);
      cible =
        resolue === undefined ? undefined : pieces.find((p) => p.position === resolue.position);
      if (cible === undefined || compter(cible.content, forme) !== 1) {
        return {
          ok: false,
          motif: "passage-ambigu",
          detail: `le passage figure ${total} fois dans le livre et « ${constat.location} » ne désigne pas une occurrence unique`,
        };
      }
    }
    if (cible === undefined) break;
    return { ok: true, piece: cible, texte: forme, debut: cible.content.indexOf(forme) };
  }
  return {
    ok: false,
    motif: "passage-introuvable",
    detail: "le passage cité ne figure dans aucune pièce",
  };
}

function ligneProtegee(ligne: string): boolean {
  return (
    /^\s{0,3}#{1,6}(\s|$)/.test(ligne) ||
    /^\s*\|/.test(ligne) ||
    /^\s*>/.test(ligne) ||
    /^\s*(?:[-*+]|\d+[.)])\s/.test(ligne) ||
    /^\s*(?:```|~~~)/.test(ligne)
  );
}

function zoneProtegee(contenu: string, debut: number, fin: number): boolean {
  const l0 = contenu.lastIndexOf("\n", debut - 1) + 1;
  const l1 = contenu.indexOf("\n", fin);
  const lignes = contenu.slice(l0, l1 === -1 ? undefined : l1).split("\n");
  if (lignes.some(ligneProtegee)) return true;
  for (const m of contenu.matchAll(/\{\{[^}]*\}\}/g)) {
    const a = m.index ?? 0;
    if (a < fin && a + m[0].length > debut) return true;
  }
  return false;
}

/** Étend le passage à une phrase entière et rend le `before` de suppression, ou un détail de refus. */
function avantDeSuppression(
  contenu: string,
  debut: number,
  fin: number,
): { before: string; debut: number; fin: number } | string {
  const p0 = Math.max(contenu.lastIndexOf("\n\n", debut - 1) + 2, 0);
  const suiv = contenu.indexOf("\n\n", fin);
  const p1 = suiv === -1 ? contenu.length : suiv;
  const avant = contenu.slice(p0, debut);
  const apres = contenu.slice(fin, p1);
  const span = contenu.slice(debut, fin);

  if (avant.trim() === "" && apres.trim() === "") return "seule phrase du paragraphe";
  if (avant !== "" && !/[ \u00a0]$/.test(avant)) return "le passage ne commence pas une phrase";
  if (avant.trim() !== "") {
    let i = avant.trimEnd().length - 1;
    while (i >= 0 && FERMANTS.test(avant.charAt(i))) i -= 1;
    if (i < 0 || !FIN_PHRASE.test(avant.charAt(i))) return "le passage ne commence pas une phrase";
    if (avant.charAt(i) === ".") {
      const mot = /([\p{L}]+)$/u.exec(avant.slice(0, i))?.[1]?.toLowerCase();
      if (mot !== undefined && (mot.length === 1 || ABREVIATIONS.has(mot))) {
        return "le passage suit une abréviation : début de phrase incertain";
      }
    }
  }
  if (apres !== "" && !/^[ \u00a0]/.test(apres))
    return "le passage ne se termine pas avec la phrase";
  let j = span.length - 1;
  while (j >= 0 && FERMANTS.test(span.charAt(j))) j -= 1;
  if (j < 0 || !FIN_PHRASE.test(span.charAt(j)))
    return "le passage ne se termine pas par une fin de phrase";
  const premier = /[\p{L}\d]/u.exec(span)?.[0];
  if (premier === undefined || (premier === premier.toLowerCase() && /\p{L}/u.test(premier))) {
    return "le passage ne commence pas par une majuscule";
  }
  if (/[.!?…][»”"’')\]]*[ \u00a0]+[\p{Lu}«“]/u.test(span.slice(0, j)))
    return "le passage couvre plusieurs phrases";

  const suite = /^[ \u00a0]+/.exec(apres)?.[0] ?? "";
  if (suite !== "" && apres.slice(suite.length) !== "") {
    return { before: span + suite, debut, fin: fin + suite.length };
  }
  const prefixe = /[ \u00a0]+$/.exec(avant)?.[0] ?? "";
  if (prefixe !== "") return { before: prefixe + span, debut: debut - prefixe.length, fin };
  return "aucune espace voisine à retirer sans laisser de trou";
}

/** Vrai si `after` ne change rien à `before`, typographie normalisée comprise. */
function sansEffet(before: string, after: string, langue: string): boolean {
  return (
    before === after ||
    normaliserTypographie(before, langue) === normaliserTypographie(after, langue)
  );
}

/* ---------------------------------------------------------- préparation */

interface Candidate {
  rang: number;
  correction: CorrectionFait;
  debut: number;
  fin: number;
}

export function preparerCorrections(
  rapport: FactCheckReport,
  pieces: readonly PieceACorriger[],
  faits: readonly FaitPourPrompt[],
  langue: string,
): PlanCorrections {
  const nonCorriges: ConstatNonCorrige[] = [];
  const avertissements: string[] = [];
  const candidats: Candidate[] = [];

  const refuser = (c: FactFinding, motif: MotifNonCorrige, detail: string): void => {
    nonCorriges.push({ claim: c.claim, location: c.location, motif, detail });
  };

  rapport.findings.forEach((c, rang) => {
    const proposition =
      c.suggestedText !== undefined && c.suggestedText.trim() !== "" ? c.suggestedText : undefined;

    if (c.recommendation === "conserver") {
      if (c.status === "sourcee") return;
      refuser(
        c,
        "constat-contradictoire",
        `le constat est « ${c.status} » mais la recommandation est de conserver`,
      );
      return;
    }
    if (c.status === "sourcee") {
      refuser(
        c,
        "constat-contradictoire",
        `le constat est « sourcee » mais la recommandation est « ${c.recommendation} »`,
      );
      return;
    }

    const loc = localiser(c, pieces, langue);
    if (!loc.ok) return refuser(c, loc.motif, loc.detail);

    const contenu = loc.piece.content;
    let debut = loc.debut;
    let fin = debut + loc.texte.length;

    if (zoneProtegee(contenu, debut, fin)) {
      return refuser(
        c,
        "zone-protegee",
        "le passage touche un titre, un tableau, une liste, une citation ou une balise",
      );
    }
    if (proposition !== undefined && (proposition.includes("{{") || proposition.includes("\n"))) {
      return refuser(c, "zone-protegee", "la proposition contient une balise ou un saut de ligne");
    }

    let before = loc.texte;
    let after: string;
    if (proposition !== undefined) {
      const refus = controlerValeurs(
        c,
        proposition,
        loc.texte,
        faits,
        debutDePhraseA(contenu, debut, true),
      );
      if (refus !== null) return refuser(c, "valeur-absente-des-faits", refus);
      after = normaliserTypographie(proposition, langue);
    } else if (c.recommendation === "supprimer") {
      const r = avantDeSuppression(contenu, debut, fin);
      if (typeof r === "string") return refuser(c, "phrase-incomplete", r);
      before = r.before;
      debut = r.debut;
      fin = r.fin;
      after = "";
    } else {
      return refuser(
        c,
        "sans-proposition",
        `recommandation « ${c.recommendation} » sans texte proposé`,
      );
    }

    if (sansEffet(before, after, langue)) {
      return refuser(
        c,
        "sans-effet",
        "la proposition est identique au passage, ou n'en diffère que par la typographie",
      );
    }
    if (compter(contenu, before) !== 1) {
      return refuser(c, "passage-ambigu", "le passage à remplacer n'est pas unique dans la pièce");
    }
    candidats.push({
      rang,
      debut,
      fin,
      correction: {
        position: loc.piece.position,
        edition: { chapterId: String(loc.piece.position), before, after },
        constat: c,
      },
    });
  });

  // Chevauchement : la plus grave d'abord, à égalité la première du rapport.
  const gardes: Candidate[] = [];
  const parGravite = [...candidats].sort(
    (a, b) =>
      GRAVITE[b.correction.constat.severity] - GRAVITE[a.correction.constat.severity] ||
      a.rang - b.rang,
  );
  for (const cand of parGravite) {
    const gene = gardes.some(
      (g) =>
        g.correction.position === cand.correction.position &&
        g.debut < cand.fin &&
        cand.debut < g.fin,
    );
    if (gene) {
      const c = cand.correction.constat;
      refuser(
        c,
        "chevauchement",
        "une correction plus grave ou plus précoce porte déjà sur ce passage",
      );
    } else gardes.push(cand);
  }
  gardes.sort((a, b) => a.rang - b.rang);

  for (const u of rapport.unverifiable) {
    nonCorriges.push({
      claim: u.claim,
      location: u.location,
      motif: "non-tranche",
      detail: u.reason,
    });
  }

  const nb = (s: FactFinding["status"]): number =>
    rapport.findings.filter((f) => f.status === s).length;
  const controles: [string, number, number][] = [
    ["orphan", rapport.totals.orphan, nb("orpheline")],
    ["contradicted", rapport.totals.contradicted, nb("contredite")],
    ["imprecise", rapport.totals.imprecise, nb("imprecise")],
  ];
  for (const [nom, annonce, reel] of controles) {
    if (annonce !== reel) {
      avertissements.push(
        `totals.${nom} annonce ${annonce} mais le rapport contient ${reel} constat(s) : audit peut-être partiel`,
      );
    }
  }

  return { corrections: gardes.map((g) => g.correction), nonCorriges, avertissements };
}

/* ----------------------------------------------------------- vérification */

export function verifierCorrections(
  plan: PlanCorrections | null,
  piecesApres: readonly PieceACorriger[],
  langue: string,
): ResultatCorrections {
  if (plan === null) return { etat: "non_fait", restants: [], positionsARelire: [] };

  const restants: ConstatNonCorrige[] = [...plan.nonCorriges];
  const relire = new Set<number>();

  for (const { position, edition, constat } of plan.corrections) {
    if (sansEffet(edition.before, edition.after, langue)) {
      restants.push({
        claim: constat.claim,
        location: constat.location,
        motif: "sans-effet",
        detail: "l'édition ne change rien : elle ne peut pas compter comme appliquée",
      });
      continue;
    }
    const contenu = piecesApres.find((p) => p.position === position)?.content;
    const ancien = [edition.before, normaliserTypographie(edition.before, langue)];
    const nouveau = [edition.after, normaliserTypographie(edition.after, langue)];
    const nouveauPresent = contenu !== undefined && nouveau.some((n) => contenu.includes(n));
    const ancienPresent =
      contenu !== undefined && ancien.some((a) => a !== "" && contenu.includes(a));
    // Le nouveau texte contient l'ancien : seule la présence du nouveau est vérifiable.
    const contientAncien = nouveau.some((n) => ancien.some((a) => a !== "" && n.includes(a)));
    const applique = nouveauPresent && (contientAncien || !ancienPresent);
    if (applique) relire.add(position);
    else {
      restants.push({
        claim: constat.claim,
        location: constat.location,
        motif: "passage-introuvable",
        detail: "la correction prévue n'apparaît pas dans le texte après application",
      });
    }
  }

  return {
    etat: restants.length === 0 ? "reussi" : "echoue",
    restants,
    positionsARelire: [...relire].sort((a, b) => a - b),
  };
}

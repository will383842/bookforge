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
 * À valider (D-190) : aucune correction qui touche un nombre ou le temps n'est posée seule. La
 * ligne avant et la ligne après sont comparées mot à mot (`a-valider.ts`) ; dès qu'une condition
 * de la règle est vraie, le constat reste dans `nonCorriges` avec le motif `a-valider` et tous les
 * champs d'un écran « avant / après / preuve ». Ne restent automatiques qu'un nom propre ou un
 * terme corrigé d'après le fait cité, la typographie et la suppression d'une phrase entière.
 *
 * Corrections voisines : deux corrections dont les zones élargies (le passage et le texte voisin
 * ajouté pour que `before` soit unique) se touchent ou se recouvrent ne sont jamais posées
 * ensemble. La plus grave, à égalité la première du rapport, est posée ; l'autre reste signalée
 * dans `nonCorriges` (motif `chevauchement`), au lieu d'être posée puis de faire échouer
 * `verifierCorrections`.
 *
 * Limites :
 * - Supprimer une phrase peut laisser « Ce chiffre… » orphelin dans la suivante : d'où
 *   `positionsARelire`.
 * - Les variantes typographiques ailleurs dans le livre ne sont pas signalées : seul le passage
 *   cité est corrigé.
 */

import type { FactCheckReport, FactFinding } from "@bookforge/shared";
import { normaliserTypographie } from "@bookforge/shared";
import type { PieceEcrite } from "../context.js";
import { resoudrePiece, type AnchoredEdit } from "../edits.js";
import type { FaitPourPrompt } from "./faits.js";
import type { EtatControle } from "./inspiration.js";
import { aValider, MOTIF_A_VALIDER } from "./a-valider.js";

export type PieceACorriger = Pick<PieceEcrite, "position" | "kind" | "title" | "content">;

export type MotifNonCorrige =
  | "passage-introuvable"
  | "passage-ambigu"
  | "phrase-incomplete"
  | "zone-protegee"
  | "a-valider"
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
  /**
   * Champs du motif `a-valider` : tout ce qu'il faut pour afficher « avant / après / preuve » et
   * deux boutons. `phraseFait` vaut « aucun » quand aucun fait n'est cité.
   */
  aValider?: {
    /** Position du chapitre. */
    position: number;
    /** Le passage exact, tel qu'il est dans le livre. */
    passage: string;
    /** Le texte exact qui serait posé à la place du passage. */
    proposition: string;
    /**
     * L'ancre unique dans le chapitre (voir `ancrerSansAmbiguite`) : « 250 euros » ne touche
     * jamais « 1 250 euros ». Accepter pose `apres` à la place de `avant`, rien d'autre.
     */
    avant: string;
    apres: string;
    /** Identifiant du fait cité (absent si aucun). */
    factId?: string;
    /** Phrase du fait cité, ou « aucun ». */
    phraseFait: string;
    /** Source du fait, si connue. */
    source?: string;
  };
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

/** Espaces d'une phrase ou entre milliers : ordinaire, insécable, fine insécable, fine. */
const ESP = " \u00a0\u202f\u2009";
const ESPACES_MILLIERS = /[ \u00a0\u202f\u2009]/g;
const GRAVITE: Record<FactFinding["severity"], number> = { mineur: 0, important: 1, majeur: 2 };
const FIN_PHRASE = /[.!?…]/;
const FERMANTS = /[»”"’')\]]/;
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

const LETTRE_OU_CHIFFRE = /[\p{L}\p{N}]/u;

/**
 * Occurrences de `forme` qui ne sont pas un morceau d'un mot ou d'un nombre plus long : aucune
 * lettre ni chiffre ne touche le passage, et un nombre ne fait pas partie d'un nombre plus long
 * (« 200 euros » dans « 1 200 euros », « 5 » dans « 2,5 »).
 *
 * Limite : une espace entre deux nombres est lue comme un seul nombre (« 1 200 »), même si le
 * livre écrit deux nombres de suite.
 */
function occurrences(source: string, forme: string): number[] {
  const trouvees: number[] = [];
  if (forme.length === 0) return trouvees;
  let i = source.indexOf(forme);
  while (i !== -1) {
    const avant = source.slice(0, i);
    const apres = source.slice(i + forme.length);
    // Le trait d'union compte comme une lettre ou un chiffre aux bords : « Dupont » n'est pas
    // dans « Dupont-Martin », ni « 1939 » dans « 1939-1945 ».
    const touche =
      LETTRE_OU_CHIFFRE.test(avant.slice(-1)) ||
      LETTRE_OU_CHIFFRE.test(apres.slice(0, 1)) ||
      /[\p{L}\p{N}]-$/u.test(avant) ||
      /^-[\p{L}\p{N}]/u.test(apres);
    const debutNombre = /^\d/.test(forme);
    const finNombre = /\d$/.test(forme);
    const plusLong =
      (debutNombre &&
        (new RegExp(`\\d[${ESP}]$`).test(avant) && /^\d{3}(?!\d)/.test(forme)
          ? true
          : /\d[.,]$/.test(avant))) ||
      (finNombre && (new RegExp(`^[${ESP}]\\d{3}(?!\\d)`).test(apres) || /^[.,]\d/.test(apres)));
    if (!touche && !plusLong) trouvees.push(i);
    i = source.indexOf(forme, i + 1);
  }
  return trouvees;
}

/** Retrouve l'unique passage visé : au caractère près, puis après normalisation. */
function localiser(
  constat: FactFinding,
  pieces: readonly PieceACorriger[],
  langue: string,
):
  | { ok: true; piece: PieceACorriger; texte: string; debut: number }
  | { ok: false; motif: MotifNonCorrige; detail: string } {
  // Les espaces au début et à la fin du passage cité sont ignorés.
  const claim = constat.claim.trim();
  const formes = [claim, normaliserTypographie(claim, langue)];
  for (const forme of formes) {
    const parPiece = pieces.map((p) => ({ p, n: occurrences(p.content, forme).length }));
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
      if (cible === undefined || occurrences(cible.content, forme).length !== 1) {
        return {
          ok: false,
          motif: "passage-ambigu",
          detail: `le passage figure ${total} fois dans le livre et « ${constat.location} » ne désigne pas une occurrence unique`,
        };
      }
    }
    if (cible === undefined) break;
    return {
      ok: true,
      piece: cible,
      texte: forme,
      debut: occurrences(cible.content, forme)[0] ?? 0,
    };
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

const ESP_FIN = new RegExp(`[${ESP}]$`);
const ESP_DEBUT = new RegExp(`^[${ESP}]`);
const ESP_SUITE = new RegExp(`^[${ESP}]+`);
const ESP_QUEUE = new RegExp(`[${ESP}]+$`);
const FERMETURE_PHRASE = new RegExp(`[.!?…](?:[${ESP}]*[»”"’')\\]])*[${ESP}]+[\\p{Lu}«“]`, "u");

/** Indice du dernier caractère « utile » avant `i` : fermants et espaces sautés. */
function dernierUtile(texte: string, i: number): number {
  let j = i;
  while (j >= 0 && (FERMANTS.test(texte.charAt(j)) || ESP.includes(texte.charAt(j)))) j -= 1;
  return j;
}

const nb = (texte: string, c: string): number => texte.split(c).length - 1;

/** Guillemets (« », “ ”, ") et parenthèses équilibrés dans le texte. */
function equilibre(texte: string): boolean {
  return (
    nb(texte, "«") === nb(texte, "»") &&
    nb(texte, "“") === nb(texte, "”") &&
    nb(texte, '"') % 2 === 0 &&
    nb(texte, "(") === nb(texte, ")")
  );
}

/** Étend le passage à une phrase entière et rend le `before` de suppression, ou un détail de refus. */
function avantDeSuppression(
  contenu: string,
  debut: number,
  fin: number,
  langue: string,
): { before: string; debut: number; fin: number; incertain?: string } | string {
  // `lastIndexOf` rend -1 en début de pièce : le paragraphe commence alors à 0, pas à 1.
  const sep = contenu.lastIndexOf("\n\n", debut - 1);
  const p0 = sep === -1 ? 0 : sep + 2;
  const suiv = contenu.indexOf("\n\n", fin);
  const p1 = suiv === -1 ? contenu.length : suiv;
  const avant = contenu.slice(p0, debut);
  const apres = contenu.slice(fin, p1);
  const span = contenu.slice(debut, fin);

  if (!equilibre(span)) {
    return "guillemets ou parenthèses non équilibrés dans le passage supprimé : la suppression en laisserait un seul";
  }
  if (avant.trim() === "" && apres.trim() === "") return "seule phrase du paragraphe";
  if (avant !== "" && !ESP_FIN.test(avant)) return "le passage ne commence pas une phrase";
  // Bords incertains (PR 56 huitième passage) : une abréviation ou une lettre seule suivie d'un
  // point, dans la phrase ou juste avant, et la phrase passe chez l'auteur au lieu d'être retirée.
  let incertain: string | undefined;
  if (avant.trim() !== "") {
    const i = dernierUtile(avant, avant.length - 1);
    if (i < 0 || !FIN_PHRASE.test(avant.charAt(i))) return "le passage ne commence pas une phrase";
    if (avant.charAt(i) === "." && pointAbrege(avant.slice(0, i))) {
      incertain = "le passage suit une abréviation : début de phrase incertain";
    }
  }
  if (incertain === undefined && pointsIncertains(span)) {
    incertain =
      "le passage contient une abréviation ou une lettre seule suivie d'un point : bords incertains";
  }
  if (apres !== "" && !ESP_DEBUT.test(apres)) return "le passage ne se termine pas avec la phrase";
  const j = dernierUtile(span, span.length - 1);
  if (j < 0 || !FIN_PHRASE.test(span.charAt(j)))
    return "le passage ne se termine pas par une fin de phrase";
  const premier = /[\p{L}\d]/u.exec(span)?.[0];
  if (premier === undefined || (premier === premier.toLowerCase() && /\p{L}/u.test(premier))) {
    return "le passage ne commence pas par une majuscule";
  }
  if (incertain === undefined && FERMETURE_PHRASE.test(span.slice(0, j))) {
    return "le passage couvre plusieurs phrases";
  }
  // La phrase suivante doit commencer par une majuscule : « … puis partit », « ! » cria-t-il »
  // ne sont pas des phrases finies, et la retirer laisserait une suite sans sujet.
  const suite = apres
    .replace(ESP_SUITE, "")
    .replace(/^[«“"‘'(\[]+/u, "")
    .trimStart();
  if (/^[—–-]/u.test(suite)) {
    return "la suite du paragraphe commence par un tiret : incise (« dit-il ») qui perdrait sa phrase";
  }
  if (
    !langue.toLowerCase().startsWith("fr") &&
    /[!?]/u.test(span.charAt(j)) &&
    /["“”«»]/u.test(span)
  ) {
    return "citation finissant par « ! » ou « ? » : la suite (« she said ») en dépend hors français";
  }
  const initiale = suite.charAt(0);
  if (initiale !== "" && /\p{Ll}/u.test(initiale)) {
    return "la suite du paragraphe commence par une minuscule : la phrase n'est pas indépendante";
  }

  const espaces = ESP_SUITE.exec(apres)?.[0] ?? "";
  if (espaces !== "" && apres.slice(espaces.length) !== "") {
    return { before: span + espaces, debut, fin: fin + espaces.length, incertain };
  }
  const prefixe = ESP_QUEUE.exec(avant)?.[0] ?? "";
  if (prefixe !== "") {
    return { before: prefixe + span, debut: debut - prefixe.length, fin, incertain };
  }
  return "aucune espace voisine à retirer sans laisser de trou";
}

/** Vrai si un point du texte suit une abréviation ou une lettre seule. */
function pointsIncertains(texte: string): boolean {
  for (const m of texte.matchAll(/\./g)) {
    if (pointAbrege(texte.slice(0, m.index ?? 0))) return true;
  }
  return false;
}

/** La ligne du livre (NFC) avec `nouveau` à la place de `[debut, fin[`. */
function ligneAvant(contenu: string, debut: number, fin: number, nouveau: string): string {
  const l0 = contenu.lastIndexOf("\n", debut - 1) + 1;
  const l1 = contenu.indexOf("\n", fin);
  const finLigne = l1 === -1 ? contenu.length : l1;
  return (contenu.slice(l0, debut) + nouveau + contenu.slice(fin, finLigne)).normalize("NFC");
}

const FERMANTS_FIN = `((?:[${ESP}]*[»”"’')\\]])*)`;
const RE_FIN = new RegExp(`^([\\s\\S]*?)([.!?…]*)${FERMANTS_FIN}$`, "u");

/** Sépare un texte en cœur, ponctuation finale et fermants (« » », guillemets, parenthèses). */
function finale(texte: string): { coeur: string; ponct: string; fermants: string } {
  const m = RE_FIN.exec(texte.trimEnd());
  return {
    coeur: m?.[1] ?? texte,
    ponct: m?.[2] ?? "",
    fermants: (m?.[3] ?? "").replace(ESPACES_MILLIERS, ""),
  };
}

/** Vrai si le point qui suit `coeur` est celui d'une abréviation (« M. », « av. J.-C. »). */
function pointAbrege(coeur: string): boolean {
  const mot = /(\p{L}+)$/u.exec(coeur)?.[1]?.toLowerCase();
  return (
    /\p{L}\.-\p{L}+$/u.test(coeur) ||
    (mot !== undefined && (mot.length === 1 || ABREVIATIONS.has(mot)))
  );
}

/** Écart entre ouvrants et fermants : le remplacement ne doit pas le changer. */
const desequilibre = (t: string): number[] => [
  nb(t, "«") - nb(t, "»"),
  nb(t, "“") - nb(t, "”"),
  nb(t, "(") - nb(t, ")"),
  nb(t, '"') % 2,
];

/**
 * La proposition finit comme le passage remplacé : ni « .. », ni point perdu. Rend null en cas
 * de doute (fermants différents, abréviation dont le point serait perdu) : le constat est alors
 * refusé et signalé.
 */
function garderPonctuationFinale(passage: string, proposition: string): string | null {
  const pp = finale(passage);
  const pr = finale(proposition);
  if (pp.fermants !== pr.fermants) return null;
  if (pr.fermants !== "") return pr.ponct === pp.ponct ? proposition.trimEnd() : null;
  if (pr.ponct !== pp.ponct) {
    if (pr.ponct === "." && pointAbrege(pr.coeur)) return null;
  }
  return pr.coeur + pp.ponct;
}

/** Zone `[a, b[` d'une correction automatique, remplacée par `after`. */
interface Zone {
  a: number;
  b: number;
  after: string;
}

/**
 * Rend le couple `before`/`after` à poser dans l'édition : le passage `[debut, fin[` et son
 * remplacement, élargis au besoin du texte voisin (même ligne, sans entrer dans une zone de
 * `autres`) jusqu'à ce que `before` soit unique. L'unicité est vérifiée sur le texte APRÈS les
 * corrections automatiques `autres` (PR 56 huitième passage). Rend null si aucun voisinage ne suffit.
 */
function ancrerSansAmbiguite(
  contenu: string,
  debut: number,
  fin: number,
  after: string,
  autres: readonly Zone[] = [],
): { before: string; after: string; a: number; b: number } | null {
  const ordre = [...autres].sort((x, y) => y.a - x.a);
  let base = contenu;
  for (const z of ordre) base = base.slice(0, z.a) + z.after + base.slice(z.b);
  const decalage = (p: number): number =>
    autres.filter((z) => z.b <= p).reduce((t, z) => t + z.after.length - (z.b - z.a), 0);
  const l0 = contenu.lastIndexOf("\n", debut - 1) + 1;
  const l1 = contenu.indexOf("\n", fin);
  const ligne0 = Math.max(l0, ...autres.filter((z) => z.b <= debut).map((z) => z.b));
  const ligne1 = Math.min(
    l1 === -1 ? contenu.length : l1,
    ...autres.filter((z) => z.a >= fin).map((z) => z.a),
  );
  let a = debut;
  let b = fin;
  for (let tour = 0; tour <= 160; tour += 1) {
    const before = contenu.slice(a, b);
    const d = decalage(a);
    const rejouee =
      base.slice(0, a + d) +
      (contenu.slice(a, debut) + after + contenu.slice(fin, b)) +
      base.slice(b + d);
    // Unique avant, et absent après : rejouer l'édition sur le texte corrigé ne retrouve rien.
    if (compter(base, before) === 1 && !rejouee.includes(before)) {
      return { before, after: contenu.slice(a, debut) + after + contenu.slice(fin, b), a, b };
    }
    if (tour % 2 === 0 && b < ligne1) b += 1;
    else if (a > ligne0) a -= 1;
    else if (b < ligne1) b += 1;
    else return null;
  }
  return null;
}

/** Vrai si `after` ne change rien à `before`, typographie normalisée comprise. */
function sansEffet(before: string, after: string, langue: string): boolean {
  return (
    before === after ||
    normaliserTypographie(before, langue) === normaliserTypographie(after, langue)
  );
}

/* ---------------------------------------------------------- préparation */

/** Le constat « à valider » avec tous ses champs d'écran, ancre unique comprise. */
function enValider(
  c: FactFinding,
  detail: string,
  position: number,
  passage: string,
  proposition: string,
  ancre: { before: string; after: string },
  fait: FaitPourPrompt | undefined,
): ConstatNonCorrige {
  return {
    claim: c.claim,
    location: c.location,
    motif: "a-valider",
    detail,
    aValider: {
      position,
      passage,
      proposition,
      avant: ancre.before,
      apres: ancre.after,
      ...(fait === undefined ? {} : { factId: fait.id }),
      phraseFait: fait?.claim ?? "aucun",
      ...(fait === undefined || fait.sourceUrl === "" ? {} : { source: fait.sourceUrl }),
    },
  };
}

interface Candidate {
  rang: number;
  correction: CorrectionFait;
  /** Zone ancrée (`before`) dans la pièce. */
  debut: number;
  fin: number;
  /** Passage cité (ou phrase supprimée) et proposition d'origine, avant tout élargissement. */
  pDebut: number;
  pFin: number;
  passage: string;
  proposition: string;
  /** Première et dernière position de la ligne (le paragraphe) du passage. */
  ligne: [number, number];
  fait: FaitPourPrompt | undefined;
}

/** Une proposition « à valider » : son ancre doit rester unique après les corrections automatiques. */
interface EnAttente {
  position: number;
  pDebut: number;
  pFin: number;
  proposition: string;
  ligne: [number, number];
  entree: ConstatNonCorrige;
}

/** Début et fin de la ligne (le paragraphe) qui contient `[debut, fin[`. */
function ligneAutour(contenu: string, debut: number, fin: number): [number, number] {
  const l1 = contenu.indexOf("\n", fin);
  return [contenu.lastIndexOf("\n", debut - 1) + 1, l1 === -1 ? contenu.length : l1];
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
  const enAttente: EnAttente[] = [];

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
    let raisonAValider: string | null = null;
    let fait: FaitPourPrompt | undefined;
    if (proposition !== undefined) {
      const alignee = garderPonctuationFinale(loc.texte, proposition);
      if (alignee === null) {
        return refuser(
          c,
          "phrase-incomplete",
          "ponctuation finale incertaine (fermants différents ou point d'abréviation perdu)",
        );
      }
      if (/[.!?…]$/.test(alignee) && contenu.charAt(fin) === ".") {
        return refuser(
          c,
          "phrase-incomplete",
          "la proposition finit par une ponctuation et le livre en a déjà une juste après : double point",
        );
      }
      if (desequilibre(loc.texte).join() !== desequilibre(alignee).join()) {
        return refuser(
          c,
          "phrase-incomplete",
          "le remplacement change l'équilibre des guillemets ou des parenthèses",
        );
      }
      const finProp = finale(alignee);
      const suiteLivre = contenu.slice(fin).replace(ESP_SUITE, "");
      if (
        finProp.ponct !== "" &&
        finProp.fermants === "" &&
        /^\p{Ll}/u.test(suiteLivre) &&
        !(finProp.ponct === "." && pointAbrege(finProp.coeur))
      ) {
        return refuser(
          c,
          "phrase-incomplete",
          "la proposition finit par un point alors que la phrase continue en minuscule : point au milieu d'une phrase",
        );
      }
      after = normaliserTypographie(alignee, langue);
      const cites = faits.filter((f) => f.id === c.factId);
      raisonAValider = aValider(
        ligneAvant(contenu, debut, fin, contenu.slice(debut, fin)),
        ligneAvant(contenu, debut, fin, after),
      );
      fait = cites[0];
    } else if (c.recommendation === "supprimer") {
      const r = avantDeSuppression(contenu, debut, fin, langue);
      if (typeof r === "string") return refuser(c, "phrase-incomplete", r);
      before = r.before;
      debut = r.debut;
      fin = r.fin;
      after = "";
      if (r.incertain !== undefined) raisonAValider = `${MOTIF_A_VALIDER} : ${r.incertain}`;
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
    if (
      proposition !== undefined &&
      after.length > before.length &&
      contenu.slice(debut, debut + after.length) === after &&
      after !== before
    ) {
      return refuser(c, "sans-effet", "le texte proposé est déjà en place à cet endroit");
    }
    const ancre = ancrerSansAmbiguite(contenu, debut, fin, after);
    if (ancre === null) {
      return refuser(c, "passage-ambigu", "le passage à remplacer n'est pas unique dans la pièce");
    }
    if (raisonAValider !== null) {
      const entree = enValider(
        c,
        raisonAValider,
        loc.piece.position,
        loc.texte,
        after,
        ancre,
        fait,
      );
      nonCorriges.push(entree);
      enAttente.push({
        position: loc.piece.position,
        pDebut: debut,
        pFin: fin,
        proposition: after,
        ligne: ligneAutour(contenu, debut, fin),
        entree,
      });
      return;
    }
    const apresPur = after;
    before = ancre.before;
    after = ancre.after;
    candidats.push({
      rang,
      debut: ancre.a,
      fin: ancre.b,
      pDebut: debut,
      pFin: fin,
      ligne: ligneAutour(contenu, debut, fin),
      passage: loc.texte,
      proposition: apresPur,
      fait,
      correction: {
        position: loc.piece.position,
        edition: { chapterId: String(loc.piece.position), before, after },
        constat: c,
      },
    });
  });

  // Une correction automatique, suppression comprise, dans un paragraphe (une ligne) qui porte
  // une proposition en attente est retenue et devient elle aussi « à valider ». Une seule passe
  // suffit : une correction retenue est dans le paragraphe d'une proposition déjà en attente.
  const libres: Candidate[] = [];
  for (const cand of candidats) {
    const { edition, constat, position } = cand.correction;
    const touche = enAttente.some(
      (w) => w.position === position && w.ligne[0] <= cand.ligne[1] && cand.ligne[0] <= w.ligne[1],
    );
    if (!touche) {
      libres.push(cand);
      continue;
    }
    const entree = enValider(
      constat,
      `${MOTIF_A_VALIDER} : une proposition en attente porte sur le même paragraphe`,
      position,
      cand.passage,
      cand.proposition,
      { before: edition.before, after: edition.after },
      cand.fait,
    );
    nonCorriges.push(entree);
    enAttente.push({
      position,
      pDebut: cand.pDebut,
      pFin: cand.pFin,
      proposition: cand.proposition,
      ligne: cand.ligne,
      entree,
    });
  }
  candidats.length = 0;
  candidats.push(...libres);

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
        g.debut <= cand.fin &&
        cand.debut <= g.fin,
    );
    if (gene) {
      const c = cand.correction.constat;
      refuser(
        c,
        "chevauchement",
        "une correction plus grave ou plus précoce porte sur ce passage ou sur le texte voisin",
      );
    } else gardes.push(cand);
  }
  gardes.sort((a, b) => a.rang - b.rang);

  // Ancres : l'unicité se vérifie sur le texte APRÈS les corrections automatiques. Une ancre qui
  // devient double est élargie ; sinon la correction automatique qui la rend ambiguë n'est pas
  // posée (motif `passage-ambigu`). On recommence tant qu'une ancre change.
  const contenuDe = (position: number): string =>
    pieces.find((p) => p.position === position)?.content ?? "";
  const zones = (position: number, sauf?: Candidate): Zone[] =>
    gardes
      .filter((g) => g !== sauf && g.correction.position === position)
      .map((g) => ({ a: g.debut, b: g.fin, after: g.correction.edition.after }));
  for (let tour = 0; tour <= candidats.length + enAttente.length + 2; tour += 1) {
    let change = false;
    for (const cand of gardes) {
      const { position, edition } = cand.correction;
      const r = ancrerSansAmbiguite(
        contenuDe(position),
        cand.pDebut,
        cand.pFin,
        cand.correction.edition.after.slice(
          cand.pDebut - cand.debut,
          cand.correction.edition.after.length - (cand.fin - cand.pFin),
        ),
        zones(position, cand),
      );
      if (r === null) {
        refuser(
          cand.correction.constat,
          "passage-ambigu",
          "le passage n'est plus unique une fois les autres corrections automatiques posées",
        );
        gardes.splice(gardes.indexOf(cand), 1);
        change = true;
        break;
      }
      if (r.before !== edition.before || r.after !== edition.after) {
        edition.before = r.before;
        edition.after = r.after;
        cand.debut = r.a;
        cand.fin = r.b;
        change = true;
      }
    }
    if (change) continue;
    for (const w of enAttente) {
      const r = ancrerSansAmbiguite(
        contenuDe(w.position),
        w.pDebut,
        w.pFin,
        w.proposition,
        zones(w.position),
      );
      const victime = gardes.find((g) => g.correction.position === w.position);
      if (r === null && victime !== undefined) {
        refuser(
          victime.correction.constat,
          "passage-ambigu",
          "elle rend ambiguë l'ancre d'une proposition en attente",
        );
        gardes.splice(gardes.indexOf(victime), 1);
        change = true;
        break;
      }
      if (r !== null && w.entree.aValider !== undefined && w.entree.aValider.avant !== r.before) {
        w.entree.aValider.avant = r.before;
        w.entree.aValider.apres = r.after;
        change = true;
      }
    }
    if (!change) break;
  }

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

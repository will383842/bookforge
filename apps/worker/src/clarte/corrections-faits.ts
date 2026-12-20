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
 * À valider (D-190) : une SEULE correction automatique, la typographie pure. Tout le reste,
 * toute suppression comprise, garde le motif `a-valider` avec tous les champs d'un écran
 * « avant / après / preuve ». Reconnaître une fin de phrase demande de comprendre la phrase :
 * ce module ne le tente pas. Une correction automatique dans le paragraphe d'une proposition en
 * attente est retenue.
 *
 * Corrections voisines : deux corrections dont les zones élargies (le passage et le texte voisin
 * ajouté pour que `before` soit unique) se touchent ou se recouvrent ne sont jamais posées
 * ensemble. La plus grave, à égalité la première du rapport, est posée ; l'autre reste signalée
 * dans `nonCorriges` (motif `chevauchement`), au lieu d'être posée puis de faire échouer
 * `verifierCorrections`.
 *
 * Limites :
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
}

/* ------------------------------------------------------------------ outils */

/** Espaces d'une phrase ou entre milliers : ordinaire, insécable, fine insécable, fine. */
const ESP = " \u00a0\u202f\u2009";
const ESPACES_MILLIERS = /[ \u00a0\u202f\u2009]/g;
const GRAVITE: Record<FactFinding["severity"], number> = { mineur: 0, important: 1, majeur: 2 };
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

/**
 * Adresse web ou e-mail : la typographie n'y touche jamais (« http://a.fr » ≠ « http ://a.fr »).
 * Expression globale, jouée sur la ligne entière : un morceau d'adresse (« page?ref=abc ») est
 * reconnu parce que l'adresse qui le contient touche le passage. Sans préfixe, un domaine suivi
 * d'un chemin (« exemple.fr/page?ref=abc ») compte aussi.
 */
const ADRESSE =
  /\b(?:https?|ftp):\/\/\S+|\bwww\.\S+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}|\b[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}\/\S*/giu;

/** Vrai si une adresse de la ligne touche `[debut, fin[` (ou si `texte` en contient une). */
function toucheUneAdresse(
  contenu: string,
  debut: number,
  fin: number,
  ...textes: string[]
): boolean {
  const l0 = contenu.lastIndexOf("\n", debut - 1) + 1;
  const l1 = contenu.indexOf("\n", fin);
  const ligne = contenu.slice(l0, l1 === -1 ? undefined : l1);
  for (const m of ligne.matchAll(ADRESSE)) {
    const a = l0 + (m.index ?? 0);
    if (a < fin && a + m[0].length > debut) return true;
  }
  return textes.some((t) => [...t.matchAll(ADRESSE)].length > 0);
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

const ESP_SUITE = new RegExp(`^[${ESP}]+`);
const ESP_QUEUE = new RegExp(`[${ESP}]+$`);

const nb = (texte: string, c: string): number => texte.split(c).length - 1;

/**
 * Le `before` d'une suppression : le passage cité, plus l'espace qui le suit (ou, en fin de
 * paragraphe, celle qui le précède), pour ne pas laisser de trou. Aucun jugement sur la phrase :
 * toute suppression est « à valider » et l'auteur voit le passage exact (PR 56 neuvième passage).
 */
function avantDeSuppression(
  contenu: string,
  debut: number,
  fin: number,
): { before: string; debut: number; fin: number } {
  const p1 = contenu.indexOf("\n", fin);
  const reste = contenu.slice(fin, p1 === -1 ? undefined : p1);
  const espaces = ESP_SUITE.exec(reste)?.[0] ?? "";
  if (espaces !== "" && reste.slice(espaces.length) !== "") {
    return { before: contenu.slice(debut, fin + espaces.length), debut, fin: fin + espaces.length };
  }
  const prefixe = ESP_QUEUE.exec(contenu.slice(contenu.lastIndexOf("\n", debut - 1) + 1, debut));
  const p = prefixe?.[0] ?? "";
  return { before: p + contenu.slice(debut, fin), debut: debut - p.length, fin };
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
      const adresse = toucheUneAdresse(contenu, debut, fin, loc.texte, alignee);
      // Une adresse n'est jamais passée à la typographie : la proposition est posée telle quelle.
      after = adresse ? alignee : normaliserTypographie(alignee, langue);
      const cites = faits.filter((f) => f.id === c.factId);
      raisonAValider = adresse
        ? `${MOTIF_A_VALIDER} : le passage contient une adresse web ou un e-mail`
        : aValider(
            ligneAvant(contenu, debut, fin, contenu.slice(debut, fin)),
            ligneAvant(contenu, debut, fin, after),
          );
      fait = cites[0];
    } else if (c.recommendation === "supprimer") {
      const r = avantDeSuppression(contenu, debut, fin);
      before = r.before;
      debut = r.debut;
      fin = r.fin;
      after = "";
      raisonAValider = `${MOTIF_A_VALIDER} : suppression du passage « ${loc.texte} »`;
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
      // La correction écartée est celle dont le retrait rend l'ancre unique, pas la première du
      // chapitre (PR 56 neuvième passage, point 4).
      const victime =
        r === null
          ? gardes.find(
              (g) =>
                g.correction.position === w.position &&
                ancrerSansAmbiguite(
                  contenuDe(w.position),
                  w.pDebut,
                  w.pFin,
                  w.proposition,
                  zones(w.position, g),
                ) !== null,
            )
          : undefined;
      if (r === null && victime !== undefined) {
        refuser(
          victime.correction.constat,
          "passage-ambigu",
          `elle rend ambiguë l'ancre de la proposition en attente « ${w.entree.claim} »`,
        );
        gardes.splice(gardes.indexOf(victime), 1);
        change = true;
        break;
      }
      if (r === null) {
        // Aucune correction seule ne suffit : on écarte celles dont la zone touche l'ancre ou la
        // proposition (sinon la plus proche), puis on recommence. Plus aucune correction et
        // l'ancre toujours double : la proposition elle-même est retirée (PR 56 dixième passage).
        const chapitre = gardes.filter((g) => g.correction.position === w.position);
        const passage = contenuDe(w.position).slice(w.pDebut, w.pFin);
        const touchent = chapitre.filter(
          (g) =>
            (g.debut <= w.pFin && w.pDebut <= g.fin) ||
            g.correction.edition.before.includes(passage) ||
            g.correction.edition.after.includes(passage),
        );
        const proche = [...chapitre].sort(
          (x, y) => Math.abs(x.debut - w.pDebut) - Math.abs(y.debut - w.pDebut),
        )[0];
        const aEcarter = touchent.length > 0 ? touchent : proche === undefined ? [] : [proche];
        if (aEcarter.length === 0) {
          nonCorriges.splice(nonCorriges.indexOf(w.entree), 1);
          enAttente.splice(enAttente.indexOf(w), 1);
          nonCorriges.push({
            claim: w.entree.claim,
            location: w.entree.location,
            motif: "passage-ambigu",
            detail:
              "le passage à remplacer n'est pas unique dans la pièce, aucune correction ne l'explique",
          });
        }
        for (const g of aEcarter) {
          refuser(
            g.correction.constat,
            "passage-ambigu",
            `elle rend ambiguë l'ancre de la proposition en attente « ${w.entree.claim} »`,
          );
          gardes.splice(gardes.indexOf(g), 1);
        }
        change = true;
        break;
      }
      if (w.entree.aValider !== undefined && w.entree.aValider.avant !== r.before) {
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
  if (plan === null) return { etat: "non_fait", restants: [] };

  const restants: ConstatNonCorrige[] = [...plan.nonCorriges];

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
    if (!applique) {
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
  };
}

/**
 * Application des ÉDITIONS ANCRÉES au manuscrit (docs/06 §2, docs/08 §2.1).
 *
 * W4 (harmonisation), W6 (typographie) et, plus tard, E8 et W1-W3 ne rendent pas un texte
 * réécrit : ils rendent des couples `before`/`after`. Ce mécanisme est celui des juges
 * (docs/08 §2.1) et il n'est pas une commodité — c'est ce qui rend une correction
 * VÉRIFIABLE : l'ancre doit se retrouver telle quelle dans le manuscrit, donc l'application
 * se contrôle par recherche de sous-chaîne. Rendre du texte réécrit en bloc laisserait le
 * modèle modifier en silence des passages déjà jugés.
 *
 * Ce module existe parce que ces trois passes étaient PAYÉES et n'écrivaient rien : le
 * manuscrit livré par `MANUSCRIT-COMPLET` était le texte brut de E3. Le gate du lot 3 parle
 * d'un « manuscrit complet » ; il ne l'était pas.
 *
 * Trois refus gouvernent l'application :
 *
 * - **Ancre absente ⇒ l'édition est REFUSÉE, pas ignorée.** Le modèle a cité un passage qui
 *   n'existe pas : appliquer le reste en silence donnerait un manuscrit partiellement
 *   corrigé que personne ne saurait distinguer d'un manuscrit corrigé.
 *   Avant de conclure à l'absence, l'ancre est NORMALISÉE comme l'est le texte stocké
 *   (D-131) : le manuscrit porte la typographie de D-127, le modèle retape la sienne.
 * - **Ancre AMBIGUË (plusieurs occurrences) ⇒ refusée aussi.** Remplacer la première serait
 *   un choix arbitraire fait à la place de l'auteur.
 * - **Aucune édition appliquée alors que la passe en proposait ⇒ l'étape échoue.** C'est le
 *   cas « la passe a tourné pour rien », qui doit se voir.
 */

import { BookForgeError, normaliserTypographie } from "@bookforge/shared";
import type { PieceEcrite } from "./context";

/** Une édition ancrée, dans la forme commune à W4, W6 et aux passes de réécriture. */
export interface AnchoredEdit {
  /** Pièce visée. Les modèles la désignent par titre, position ou `chapitre-N`. */
  chapterId: string;
  before: string;
  after: string;
}

/**
 * POURQUOI UNE ÉDITION A ÉTÉ REFUSÉE — en catégorie, pas seulement en français (D-146).
 *
 * `reason` reste la phrase lisible qui part dans les journaux et dans l'UI. Mais un appelant
 * doit pouvoir DÉCIDER selon le motif, et décider en relisant une chaîne de caractères
 * française est le genre de couplage qui casse au premier reformulage.
 *
 * La distinction qui compte : `sans-effet` n'est pas un défaut. Les trois autres le sont.
 */
export type EditRejectionKind = "piece-inconnue" | "ancre-absente" | "ancre-ambigue" | "sans-effet";

export interface EditOutcome {
  /** Pièces réellement modifiées, avec leur nouveau contenu. */
  updated: { position: number; content: string }[];
  applied: number;
  /** Éditions refusées, avec le motif — jamais silencieuses. */
  rejected: { chapterId: string; before: string; reason: string; kind: EditRejectionKind }[];
}

/**
 * Retrouve la pièce visée par une édition.
 *
 * Les modèles désignent un chapitre de trois façons selon les gabarits — `chapitre-1`, le
 * titre, ou la position. Accepter les trois est plus honnête que d'en imposer une seule et de
 * rejeter des éditions parfaitement valides : ce qui compte est qu'UNE pièce corresponde, et
 * qu'une désignation ambiguë soit refusée plutôt que devinée.
 */
export function resoudrePiece(
  pieces: readonly PieceEcrite[],
  chapterId: string,
): PieceEcrite | undefined {
  const cible = chapterId.trim().toLowerCase();

  const parNumero = /^chapitre[-\s]?(\d+)$/.exec(cible);
  if (parNumero !== null) {
    const rang = Number(parNumero[1]);
    const chapitres = pieces.filter((piece) => piece.kind === "chapitre");
    return chapitres[rang - 1];
  }

  const parTitre = pieces.filter((piece) => piece.title.trim().toLowerCase() === cible);
  if (parTitre.length === 1) return parTitre[0];

  const parPosition = pieces.filter((piece) => String(piece.position) === cible);
  if (parPosition.length === 1) return parPosition[0];

  const parKind = pieces.filter((piece) => piece.kind === cible);
  if (parKind.length === 1) return parKind[0];

  return undefined;
}

/**
 * Applique un lot d'éditions ancrées. Ne touche à rien en base : rend le nouveau contenu,
 * à charge de l'appelant de créer les `ChapterVersion`. Cette séparation permet de tester
 * l'application ligne à ligne, sans PostgreSQL.
 */
export function appliquerEditions(
  pieces: readonly PieceEcrite[],
  edits: readonly AnchoredEdit[],
  options: { langue?: string } = {},
): EditOutcome {
  const langue = options.langue ?? "fr";
  const contenus = new Map(pieces.map((piece) => [piece.position, piece.content]));
  const rejected: EditOutcome["rejected"] = [];
  let applied = 0;

  for (const edit of edits) {
    const piece = resoudrePiece(pieces, edit.chapterId);
    if (piece === undefined) {
      rejected.push({
        chapterId: edit.chapterId,
        before: edit.before,
        reason: "aucune pièce du manuscrit ne porte cet identifiant",
        kind: "piece-inconnue" as const,
      });
      continue;
    }

    const courant = contenus.get(piece.position) ?? "";
    const { ancre, pose, occurrences } = ancrer(courant, edit, langue);
    if (occurrences === 0) {
      rejected.push({
        chapterId: edit.chapterId,
        before: edit.before,
        reason: "ancre introuvable dans le texte : le passage cité n'existe pas",
        kind: "ancre-absente" as const,
      });
      continue;
    }
    if (occurrences > 1) {
      rejected.push({
        chapterId: edit.chapterId,
        before: edit.before,
        reason: `ancre ambiguë (${occurrences} occurrences) : le passage à corriger n'est pas désigné`,
        kind: "ancre-ambigue" as const,
      });
      continue;
    }
    // Une édition qui ne change rien n'est pas un défaut du texte, mais elle ne doit pas être
    // comptée comme appliquée : sinon une passe entière de « corrections » identiques
    // passerait pour du travail. La comparaison porte sur les deux textes NORMALISÉS : une
    // « correction » qui ne fait que courber une apostrophe est un no-op, puisque D-127
    // l'a déjà faite.
    if (pose === ancre) {
      rejected.push({
        chapterId: edit.chapterId,
        before: edit.before,
        reason: "l'édition ne change rien : `after` est identique à `before`",
        kind: "sans-effet" as const,
      });
      continue;
    }

    // `() => pose` : une chaîne de remplacement interprète `$&`, `$$`, `` $` `` et `$'`.
    contenus.set(
      piece.position,
      courant.replace(ancre, () => pose),
    );
    applied += 1;
  }

  const updated = pieces
    .filter((piece) => contenus.get(piece.position) !== piece.content)
    .map((piece) => ({ position: piece.position, content: contenus.get(piece.position) ?? "" }));

  return { updated, applied, rejected };
}

/**
 * Retrouve l'ancre dans le texte, en tolérant l'écart de TYPOGRAPHIE — et lui seul (D-131).
 *
 * Le manuscrit stocké porte la typographie française de D-127 : apostrophe courbe `’`,
 * insécable `U+00A0` devant `:`, fine devant `;!?`. Un modèle à qui l'on demande de citer un
 * passage le RETAPE, et il le retape avec son clavier — `'` et une espace ordinaire. L'ancre
 * ne se retrouve alors jamais, et `exigerApplication` fait échouer la passe entière. Mesuré
 * sur « Le Second », chapitre 5, W2 boucle 2 : deux éditions, deux divergences, l'une sur
 * `l'export` contre `l’export`, l'autre sur `lundi :` contre `lundi :`.
 *
 * On NORMALISE donc l'ancre avant de conclure à son absence, au lieu de comparer de façon
 * lâche. La différence compte : une comparaison qui « ignore la ponctuation » accepterait
 * des ancres réellement fausses, et c'est exactement ce que l'édition ancrée existe pour
 * empêcher. Ici, l'ancre reste vérifiée au caractère près — dans la même orthographe
 * typographique que le texte, celle que D-127 impose des deux côtés.
 *
 * L'exact d'abord, le normalisé ensuite : une ancre déjà juste n'est jamais réécrite.
 */
function ancrer(
  courant: string,
  edit: AnchoredEdit,
  langue: string,
): { ancre: string; pose: string; occurrences: number } {
  const exactes = compter(courant, edit.before);
  if (exactes > 0) return { ancre: edit.before, pose: edit.after, occurrences: exactes };

  const ancre = normaliserTypographie(edit.before, langue);
  if (ancre === edit.before) return { ancre: edit.before, pose: edit.after, occurrences: 0 };
  // `after` est normalisé AUSSI : sinon le remplacement réinjecterait des apostrophes droites
  // dans un manuscrit normalisé, et `upsertPiece` les recourberait au tour suivant — un texte
  // qui change deux fois pour une seule correction est un historique qui ment.
  return {
    ancre,
    pose: normaliserTypographie(edit.after, langue),
    occurrences: compter(courant, ancre),
  };
}

/** Compte les occurrences d'une sous-chaîne, sans expression régulière (l'ancre est du texte). */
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
 * Extrait les éditions ancrées d'une sortie de passe globale.
 *
 * W4 et W6 les rangent sous `edits` ; W5 rend des `findings` dont seuls certains portent une
 * correction. Un accesseur unique évite d'écrire trois fois la même vérification de forme —
 * et surtout, de l'oublier une fois.
 */
export function extraireEditions(output: unknown): AnchoredEdit[] {
  const source = output as { edits?: unknown; findings?: unknown; lines?: unknown } | null;
  const brutes = Array.isArray(source?.edits)
    ? source.edits
    : Array.isArray(source?.findings)
      ? source.findings
      : Array.isArray(source?.lines)
        ? source.lines
        : [];

  return brutes.map(normaliserEdition).filter((edit): edit is AnchoredEdit => edit !== undefined);
}

/**
 * Ramène une édition au vocabulaire commun, quel que soit celui du gabarit qui l'a écrite.
 *
 * Trois passes globales rendent la même chose — « remplace CE passage exact par celui-ci » —
 * sous trois noms, parce qu'elles ont été écrites sur trois lots différents :
 *
 * | Passe | la pièce visée | le texte cité | le texte posé |
 * | --- | --- | --- | --- |
 * | W4, W5, W6 | `chapterId` | `before` | `after` |
 * | E8 (tension) | `chapterIndex` | `anchor` | `replacement` |
 * | E10 (phrases-choc) | `chapterIndex` | `anchor` | `text`, selon `mode` |
 *
 * Normaliser à la lecture plutôt qu'imposer un vocabulaire aux gabarits : les renommer aurait
 * demandé de toucher trois schémas, trois gabarits et leurs auto-vérifications, pour un gain
 * nul côté modèle. Ce qui compte est qu'aucune sortie ne soit silencieusement ignorée — et
 * c'est exactement ce qui arrivait à E8 et E10, dont les éditions n'ont jamais atteint un
 * livre.
 *
 * `chapterIndex` devient `chapitre N`, forme que `resoudrePiece` sait déjà lire. La
 * numérotation des gabarits commence à 1 : un `chapterIndex` de 0 désigne donc une pièce
 * hors chapitres, qu'on ne sait pas viser — on la refuse plutôt que de la ranger au hasard.
 */
function normaliserEdition(brut: unknown): AnchoredEdit | undefined {
  const edit = brut as {
    chapterId?: unknown;
    chapterIndex?: unknown;
    before?: unknown;
    anchor?: unknown;
    after?: unknown;
    replacement?: unknown;
    text?: unknown;
    mode?: unknown;
  };

  const cible =
    typeof edit.chapterId === "string"
      ? edit.chapterId
      : typeof edit.chapterIndex === "number" && edit.chapterIndex >= 1
        ? `chapitre ${edit.chapterIndex}`
        : undefined;
  if (cible === undefined) return undefined;

  const ancre = typeof edit.before === "string" ? edit.before : edit.anchor;
  if (typeof ancre !== "string" || ancre.length === 0) return undefined;

  // E10 pose ses phrases de deux façons : `remplace` échange l'ancre, `insere-apres` la garde
  // et écrit la phrase à sa suite. Le second mode s'exprime comme un remplacement par
  // « l'ancre puis la phrase » — l'application par sous-chaîne reste la même, et l'ancre
  // demeure vérifiable dans le manuscrit.
  const pose =
    typeof edit.after === "string"
      ? edit.after
      : typeof edit.replacement === "string"
        ? edit.replacement
        : typeof edit.text === "string"
          ? edit.mode === "insere-apres"
            ? `${ancre} ${edit.text}`
            : edit.text
          : undefined;
  if (pose === undefined || pose.length === 0) return undefined;

  return { chapterId: cible, before: ancre, after: pose };
}

/**
 * Refuse une passe qui a proposé des éditions sans qu'aucune ne s'applique.
 *
 * C'est le cas « la passe a tourné pour rien » : le modèle a cité des passages qui n'existent
 * pas, souvent parce qu'il a travaillé sur un manuscrit qu'il a reconstruit de mémoire. Le
 * taire donnerait un livre qu'on croit harmonisé.
 *
 * **SAUF quand tout ce qui a été refusé est SANS EFFET (D-146).** Depuis D-127, la part
 * mécanique de la typographie est appliquée par `normaliserTypographie()` dans `upsertPiece`,
 * c'est-à-dire AVANT que W6 ne voie le texte. W6 propose donc les corrections qu'il a
 * apprises — apostrophe courbe, insécable devant `:` — et les retrouve déjà faites.
 *
 * Mesuré sur « Le Second » : **23 éditions proposées, 23 sans effet, zéro ancre absente.**
 * La passe n'a pas échoué, elle a constaté que le normaliseur avait fait son travail. Trois
 * tentatives plus tard, la branche était condamnée pour ça.
 *
 * La règle devient donc : on échoue s'il reste un refus qui dénonce un VRAI défaut — ancre
 * absente, ancre ambiguë, pièce inconnue. Un lot entièrement sans effet est le résultat
 * NORMAL de D-127, et c'est le motif exact de D-142 : ne rien avoir à faire n'est pas
 * n'avoir rien fait.
 */
export function exigerApplication(passe: string, resultat: EditOutcome): void {
  const defauts = resultat.rejected.filter((rejet) => rejet.kind !== "sans-effet");
  if (resultat.applied > 0 || defauts.length === 0) return;
  throw new BookForgeError(
    "LLM_OUTPUT_INVALID",
    `${passe} a proposé ${resultat.rejected.length} édition(s) et aucune n'a pu être ` +
      `appliquée, dont ${defauts.length} en défaut : ` +
      defauts
        .slice(0, 3)
        .map((rejet) => `${rejet.chapterId} — ${rejet.reason}`)
        .join(" | "),
    { rejected: resultat.rejected },
  );
}

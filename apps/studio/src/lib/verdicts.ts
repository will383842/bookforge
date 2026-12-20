/**
 * LA SYNTHÈSE DES VERDICTS — la logique qui écrit « Accepté » ou « Recalé » sur l'écran
 * qui décide de publier (docs/14 §2, exigence UX 5).
 *
 * Elle vit à part de `donnees.ts`, sans `server-only`, pour une raison simple : c'est de
 * la fonction PURE, et elle doit être testable en millisecondes. Tant qu'elle était noyée
 * dans la couche de base, elle n'avait aucun test — et elle mentait de trois façons.
 */

import { chargeSchema, decideAvant, verdictsArbitrables } from "@bookforge/shared";

/** Un reproche, dans les mots de l'écran (docs/08 §2 : `chargeSchema`). */
export interface ChargeLue {
  /** Citation EXACTE du texte jugé — la condition de recevabilité du reproche. */
  citation: string;
  gravite: "mineur" | "important" | "majeur";
  ou: string;
  critere: string;
  probleme: string;
  correction: string | null;
}

export interface VerdictLu {
  id: string;
  judgeKey: string;
  language: string;
  targetType: string;
  targetId: string;
  loop: number;
  score: number;
  passed: boolean;
  humanOverride: boolean;
  charges: unknown;
  /** Empreinte du texte jugé ; absente ou nulle pour un verdict d'avant (D-196). */
  textHash?: string | null;
  /** Départage final des verdicts de même boucle (PR 64, 3e passage, D3). */
  createdAt?: Date | string | number | null;
}

/**
 * Ce verdict vaut-il pour le texte actuel ? Sans empreinte (verdict d'avant) ou sans texte
 * actuel connu : oui, comme avant. Sinon seulement si l'empreinte est celle du texte actuel
 * (PR 64, point 8).
 */
export function verdictActuel(
  verdict: { textHash?: string | null },
  empreinteActuelle: string | undefined,
): boolean {
  return (
    verdict.textHash === undefined ||
    verdict.textHash === null ||
    empreinteActuelle === undefined ||
    verdict.textHash === empreinteActuelle
  );
}

export interface PieceJugee {
  id: string;
  position: number;
  kind: string;
  title: string;
  language: string;
}

export interface VersionDePiece {
  id: string;
  chapterId: string;
}

export interface CibleJugee {
  targetId: string;
  targetType: string;
  /** Le nom lisible de la cible : « Chapitre 3 — … » plutôt qu'un cuid. */
  libelle: string;
  /** La pièce visée, quand la cible est une version de chapitre — sinon `null`. */
  piece: { id: string; position: number; kind: string } | null;
  language: string;
  /** La boucle la plus avancée, tous juges confondus — pour l'afficher. */
  boucle: number;
  score: number;
  passed: boolean;
  /** Tous les verdicts portent sur un ancien texte : la cible attend un nouveau jugement. */
  aRejuger: boolean;
  verdicts: {
    id: string;
    judgeKey: string;
    score: number;
    passed: boolean;
    loop: number;
    humanOverride: boolean;
    /** Verdict d'un ancien texte : montré, jamais compté comme actuel. */
    perime: boolean;
    /** Le bouton d'arbitrage est offert : MÊME règle que le tribunal et le script (PR 64). */
    arbitrable: boolean;
    charges: ChargeLue[];
  }[];
}

/**
 * Lit les reproches d'un verdict.
 *
 * La forme est celle de `chargeSchema` — `criterion`, `severity`, `quote`, `location`,
 * `explanation`, `suggestion` — et pas une autre. Le Studio lisait `problem` et `fix`,
 * deux champs qui n'existent dans aucun schéma : sa lecture étant permissive, la charge
 * passait AMPUTÉE, la citation s'affichait et le reproche jamais. L'exigence UX 5 était
 * rompue sur toute donnée réelle, et verte en test parce que la fixture écrivait les
 * champs inventés.
 *
 * Un élément qui ne passe pas le schéma est ÉCARTÉ, jamais affiché à moitié : un reproche
 * sans citation est une accusation que rien n'étaye (docs/08 §2).
 */
export function lireCharges(brut: unknown): ChargeLue[] {
  if (!Array.isArray(brut)) return [];
  return brut.flatMap((element) => {
    const parse = chargeSchema.safeParse(element);
    if (!parse.success) return [];
    return [
      {
        citation: parse.data.quote,
        gravite: parse.data.severity,
        ou: parse.data.location,
        critere: parse.data.criterion,
        probleme: parse.data.explanation,
        correction: parse.data.suggestion ?? null,
      },
    ];
  });
}

/**
 * Regroupe les verdicts par cible et rend la note qui sera affichée.
 *
 * **La dernière boucle DE CHAQUE JUGE**, et non la dernière boucle globale. Une réécriture
 * ne relance que le juge qui a recalé : en ne gardant que `loop === max(loop)`, les autres
 * juges disparaissaient du calcul, et une cible dont un juge n'avait jamais retiré sa
 * charge s'affichait « Accepté » avec la seule note du juge relancé.
 */
export function synthetiserQualite(
  verdicts: readonly VerdictLu[],
  pieces: readonly PieceJugee[],
  versions: readonly VersionDePiece[],
  /**
   * L'empreinte du texte ACTUEL de chaque cible, par `<langue>:<targetId>` (PR 64, point 8).
   * Absente : tous les verdicts valent, comme avant.
   */
  empreintes: ReadonlyMap<string, string> = new Map(),
  /**
   * Les juges de la chaîne `clarte-1` : clé → bloquant ou non. Un juge listé, avec une
   * empreinte du texte actuel connue, est arbitrable selon `verdictsArbitrables` (même fonction
   * que le tribunal) ; tout autre verdict garde la règle d'avant : refus non arbitré.
   */
  chaine: ReadonlyMap<string, boolean> = new Map(),
): CibleJugee[] {
  // Un verdict vise une VERSION de chapitre, pas le chapitre : sans cette table, l'écran
  // afficherait des identifiants opaques là où l'utilisateur cherche « Chapitre 3 ».
  const parPiece = new Map(pieces.map((piece) => [piece.id, piece]));
  const pieceDeVersion = new Map<string, PieceJugee>();
  for (const version of versions) {
    const piece = parPiece.get(version.chapterId);
    if (piece !== undefined) pieceDeVersion.set(version.id, piece);
  }

  const parCible = new Map<string, { cible: CibleJugee; tous: VerdictLu[] }>();
  for (const verdict of verdicts) {
    const cle = `${verdict.targetType}:${verdict.targetId}`;
    let entree = parCible.get(cle);
    if (entree === undefined) {
      const piece = pieceDeVersion.get(verdict.targetId);
      entree = {
        cible: {
          targetId: verdict.targetId,
          targetType: verdict.targetType,
          libelle:
            piece === undefined
              ? verdict.targetId
              : `${piece.title} (${piece.kind}, ${piece.language})`,
          piece:
            piece === undefined
              ? null
              : { id: piece.id, position: piece.position, kind: piece.kind },
          language: verdict.language,
          boucle: verdict.loop,
          score: 0,
          passed: false,
          aRejuger: false,
          verdicts: [],
        },
        tous: [],
      };
      parCible.set(cle, entree);
    }
    entree.cible.boucle = Math.max(entree.cible.boucle, verdict.loop);
    entree.tous.push(verdict);
  }

  const cibles: CibleJugee[] = [];
  for (const { cible, tous } of parCible.values()) {
    const empreinte = empreintes.get(`${cible.language}:${cible.targetId}`);
    const dernierParJuge = (liste: readonly VerdictLu[]): Map<string, VerdictLu> => {
      const parJuge = new Map<string, VerdictLu>();
      for (const verdict of liste) {
        const connu = parJuge.get(verdict.judgeKey);
        // Les juges de la chaîne `clarte-1` : le départage du tribunal (`decideAvant`). Les
        // autres gardent la règle d'avant (boucle seule, le premier rencontré à égalité).
        const prime =
          connu === undefined ||
          (chaine.has(verdict.judgeKey) ? decideAvant(verdict, connu) : verdict.loop > connu.loop);
        if (prime) parJuge.set(verdict.judgeKey, verdict);
      }
      return parJuge;
    };
    // Les verdicts du texte ACTUEL d'abord ; un juge qui n'a parlé que sur un ancien texte
    // reste visible, marqué `perime`, et ne compte ni dans la note ni dans « Accepté ».
    const actuels = dernierParJuge(tous.filter((verdict) => verdictActuel(verdict, empreinte)));
    const anciens = dernierParJuge(tous.filter((verdict) => !verdictActuel(verdict, empreinte)));
    const retenus = [...actuels.values()].sort((a, b) =>
      a.judgeKey.localeCompare(b.judgeKey, "fr"),
    );
    const perimes = [...anciens.values()]
      .filter((verdict) => !actuels.has(verdict.judgeKey))
      .sort((a, b) => a.judgeKey.localeCompare(b.judgeKey, "fr"));
    if (retenus.length === 0 && perimes.length === 0) continue;

    const bloquants = [...chaine].filter(([, bloquant]) => bloquant).map(([cle]) => cle);
    const idsArbitrables = new Set(
      empreinte === undefined
        ? []
        : verdictsArbitrables(
            tous.filter((verdict) => chaine.has(verdict.judgeKey)),
            empreinte,
            bloquants,
          ).map((verdict) => verdict.id),
    );
    const arbitrable = (verdict: VerdictLu): boolean =>
      empreinte !== undefined && chaine.has(verdict.judgeKey)
        ? idsArbitrables.has(verdict.id)
        : !verdict.passed && !verdict.humanOverride;

    const ligne = (verdict: VerdictLu, perime: boolean) => ({
      id: verdict.id,
      judgeKey: verdict.judgeKey,
      score: verdict.score,
      passed: verdict.passed,
      loop: verdict.loop,
      humanOverride: verdict.humanOverride,
      perime,
      arbitrable: arbitrable(verdict),
      charges: lireCharges(verdict.charges),
    });
    cible.verdicts = [
      ...retenus.map((v) => ligne(v, false)),
      ...perimes.map((v) => ligne(v, true)),
    ];
    cible.aRejuger = retenus.length === 0;
    cible.score =
      retenus.length === 0
        ? 0
        : retenus.reduce((total, verdict) => total + verdict.score, 0) / retenus.length;
    // `every` rend `true` sur une liste vide : sans la garde de longueur, ce serait un
    // « accepté » par défaut dans le code qui décide de publier.
    //
    // `passed || humanOverride` — la MÊME règle que le pipeline (D-086 bis). Le Tribunal
    // relit `archive.passed || archive.humanOverride` pour décider si la branche repart ;
    // cet écran comptait `passed` seul, et affichait donc « Recalé » sur une cible dont
    // tous les refus avaient été ARBITRÉS — un livre au checkpoint se lisait « 16 cibles
    // en attente de réécriture » alors que plus rien n'attendait personne. Le badge
    // « Arbitrage humain » reste posé verdict par verdict : l'override est visible, il
    // n'est simplement plus compté comme un refus actif.
    //
    // Un verdict d'un ANCIEN texte ne compte pas : « Accepté » vaut pour le texte qu'on lit.
    cible.passed =
      retenus.length > 0 && retenus.every((verdict) => verdict.passed || verdict.humanOverride);
    cibles.push(cible);
  }

  return cibles.sort((a, b) => a.libelle.localeCompare(b.libelle, "fr"));
}

/**
 * Les juges du chapitre en « clarte-1 » (5.2-B, D-196).
 *
 * Quatre juges bloquants (clarté dès 12 ans, harmonie, exactitude, voix) et un lecteur qui
 * conseille sans bloquer avant l'essai réel. Sans l'option : les douze juges d'avant, intacts.
 *
 * Ce que chaque juge REÇOIT est décidé ici :
 * - `L12-clarte` et `L-lecteur` : le texte seul. Jamais la fiche, jamais un fait, jamais la
 *   recette : un lecteur de 12 ans ne les a pas ;
 * - `H-harmonie` : bible, résumés des chapitres précédents, fiche du chapitre ;
 * - `X-exactitude` : les faits UTILISABLES (un fait réfuté n'y figure pas, même en clair), les
 *   histoires avec leur statut ;
 * - `V-voix` : la voix de l'auteur et la recette de style, sans aucun nom d'inspiration.
 *
 * `sha256` du texte jugé : `empreinteTexte`, UNE seule fonction (5.7 la réutilisera).
 */
import { createHash } from "node:crypto";
import { ficheClarteSchema, type FicheClarte } from "@bookforge/shared";
import {
  decideLoop,
  passForJudge,
  type LoopDecision,
  type RewritePass,
  type VerdictView,
} from "@bookforge/tribunal";
import type { RunContext } from "../context";
import { faitsUtilisables, type FaitR2, type FaitR3 } from "./faits";
import { histoiresDuLivre, type HistoireR4, type RecitAuteur } from "./histoires";

/** Juges de CHAPITRE d'avant (docs/08 §3 : « ChapterVersion : J1-J10, J14, J15 »). */
export const JUGES_CHAPITRE_ANCIENS = [
  "J1-enfant",
  "J2-anti-jargon",
  "J3-exactitude",
  "J4-coherence",
  "J5-anti-redondance",
  "J6-ennui",
  "J7-originalite",
  "J8-voix-auteur",
  "J9-langue",
  "J10-structure",
  "J14-transformation",
  "J15-tension",
] as const;

/** Juges de chapitre en `clarte-1` : quatre bloquants, puis le lecteur (consultatif). */
export const JUGES_CHAPITRE_CLARTE = [
  "L12-clarte",
  "H-harmonie",
  "X-exactitude",
  "V-voix",
  "L-lecteur",
] as const;

/** Un seul interrupteur : `options.chaine`. */
export function estClarte(options: { chaine?: string | undefined }): boolean {
  return options.chaine === "clarte-1";
}

export function jugesDuChapitre(options: { chaine?: string | undefined }): readonly string[] {
  return estClarte(options) ? JUGES_CHAPITRE_CLARTE : JUGES_CHAPITRE_ANCIENS;
}

/** L'empreinte du texte jugé : sha256 hexadécimal du texte tel quel, sans normalisation. */
export function empreinteTexte(texte: string): string {
  return createHash("sha256").update(texte, "utf8").digest("hex");
}

/**
 * Un verdict compte-t-il pour CE texte ? Ancienne chaîne : toujours (comportement d'avant).
 * `clarte-1` : seulement si son empreinte est celle du texte jugé ; un verdict sans empreinte
 * (nul) ne compte jamais.
 */
export function verdictCompte(
  verdict: { textHash: string | null },
  empreinte: string,
  options: { chaine?: string | undefined },
): boolean {
  return !estClarte(options) || verdict.textHash === empreinte;
}

/**
 * L'accord de Will vaut-il POUR CE TEXTE ? (PR 64, point 1.)
 *
 * Il faut une trace POSITIVE : un verdict passé outre (`humanOverride`) dont l'empreinte est
 * celle du texte jugé. « Aucun refus » n'est jamais « accepté » : un texte que personne n'a
 * encore jugé n'a aucun refus. Pour chaque juge bloquant, le dernier verdict qui compte pour
 * ce texte doit avoir passé ou avoir été passé outre ; `reste` nomme ceux qui refusent encore
 * sans accord. Un juge qui n'a jamais parlé sur ce texte n'y refuse rien : Will a accepté le
 * texte qu'il avait sous les yeux, retouché ou restauré.
 */
export function accordPourLeTexte(
  verdicts: readonly {
    judgeKey: string;
    loop: number;
    passed: boolean;
    humanOverride: boolean;
    textHash: string | null;
  }[],
  empreinte: string,
  juges: readonly { key: string; blocking: boolean }[],
): { positif: boolean; reste: string[] } {
  const comptes = verdicts.filter((verdict) => verdict.textHash === empreinte);
  const positif = comptes.some((verdict) => verdict.humanOverride);
  const reste: string[] = [];
  for (const juge of juges) {
    if (!juge.blocking) continue;
    const dernier = comptes
      .filter((verdict) => verdict.judgeKey === juge.key)
      .reduce<(typeof comptes)[number] | undefined>(
        (meilleur, verdict) =>
          meilleur === undefined || verdict.loop > meilleur.loop ? verdict : meilleur,
        undefined,
      );
    if (dernier !== undefined && !(dernier.passed || dernier.humanOverride)) reste.push(juge.key);
  }
  return { positif, reste };
}

/* ------------------------------------------------------------------ la boucle */

/**
 * `PASS_BY_JUDGE` vit dans `packages/tribunal`, hors du périmètre de 5.2-B : la table
 * est fermée et lèverait sur un juge inconnu. Chaque juge de clarté est donc ramené à un
 * juge d'avant qui répare la même chose. À reporter dans la table elle-même (DECISIONS D-196).
 */
const EQUIVALENT_POUR_LA_PASSE: Readonly<Record<string, string>> = {
  "L12-clarte": "J1-enfant", // densité et jargon : W3
  "H-harmonie": "J4-coherence", // suite, répétitions, contradictions : W1
  "X-exactitude": "J3-exactitude", // faits et histoires : W1
  "V-voix": "J8-voix-auteur", // voix et recette : W2
  "L-lecteur": "J6-ennui", // ne bloque pas : jamais appelé tant que `blocking` est faux
};

export function passeDuJuge(judgeKey: string): RewritePass | undefined {
  return passForJudge(EQUIVALENT_POUR_LA_PASSE[judgeKey] ?? judgeKey);
}

/** `decideLoop` pour les juges de clarté : mêmes règles, passes de `passeDuJuge`. */
export function decideLoopClarte(vues: readonly VerdictView[], boucle: number): LoopDecision {
  const versEquivalent = new Map<string, string>();
  const proxies = vues.map((v) => {
    const proxy = EQUIVALENT_POUR_LA_PASSE[v.judgeKey] ?? v.judgeKey;
    versEquivalent.set(proxy, v.judgeKey);
    return { ...v, judgeKey: proxy };
  });
  const decision = decideLoop(proxies, boucle);
  if (decision.kind === "converged") return decision;
  return {
    ...decision,
    failedJudges: decision.failedJudges.map((cle) => versEquivalent.get(cle) ?? cle),
  };
}

/* --------------------------------------------------------------- les contextes */

function ficheDuChapitre(ctx: RunContext, n: number): FicheClarte | undefined {
  const a4 = ctx.outputs.get("A4") as { briefs?: unknown } | null | undefined;
  if (!Array.isArray(a4?.briefs)) return undefined;
  const entree = (a4.briefs as { position?: unknown; brief?: { clarte?: unknown } }[]).find(
    (b) => b?.position === n,
  );
  const lue = ficheClarteSchema.safeParse(entree?.brief?.clarte);
  return lue.success ? lue.data : undefined;
}

function chapitresTries(ctx: RunContext): RunContext["pieces"][number][] {
  return [...ctx.pieces]
    .filter((p) => p.kind === "chapitre")
    .sort((a, b) => a.position - b.position);
}

function contexteHarmonie(ctx: RunContext, n: number): string {
  const blocs: string[] = [];
  const bible = ctx.outputs.get("A3");
  if (bible !== undefined) {
    blocs.push("BIBLE DU LIVRE (A3) :\n" + JSON.stringify(bible, null, 2));
  }
  // Par POSITION, jamais par rang : le chapitre n est en position n + 1, et un chapitre absent
  // ne doit décaler personne (PR 64, point 6).
  const precedents = chapitresTries(ctx).filter((piece) => piece.position < n + 1);
  blocs.push(
    precedents.length === 0
      ? "RÉSUMÉS DES CHAPITRES PRÉCÉDENTS : aucun, c'est le premier chapitre."
      : "RÉSUMÉS DES CHAPITRES PRÉCÉDENTS :\n" +
          JSON.stringify(
            precedents.map((p) => ({ title: p.title, summary: p.summary })),
            null,
            2,
          ),
  );
  const fiche = ficheDuChapitre(ctx, n);
  if (fiche !== undefined) {
    blocs.push("FICHE DU CHAPITRE (ce qu'il devait faire) :\n" + JSON.stringify(fiche, null, 2));
  }
  return blocs.join("\n\n");
}

function recitsDeLAuteur(ctx: RunContext): RecitAuteur[] {
  return (ctx.launchBrief?.histoires ?? []).map((h) => ({
    texte: h.texte,
    ...(h.accordPublication === undefined ? {} : { accordPublication: h.accordPublication }),
    ...(h.nomsChanges === undefined ? {} : { nomsChanges: h.nomsChanges }),
  }));
}

function contexteExactitude(ctx: RunContext, n: number): string {
  const r2 = ctx.outputs.get("R2") as { facts: readonly FaitR2[] } | undefined;
  const r3 = ctx.outputs.get("R3") as { facts: readonly FaitR3[] } | undefined;
  const { faits } = faitsUtilisables(r2, r3);
  const blocs: string[] = [
    "FAITS UTILISABLES — seuls ces faits peuvent servir d'appui. Un fait avec `reserve` " +
      "s'emploie avec prudence, jamais comme une certitude. Toute affirmation chiffrée ou " +
      "datée qui n'est pas dans cette liste est à signaler.\n" +
      JSON.stringify(faits, null, 2),
  ];
  const r4 = ctx.outputs.get("R4") as { stories: readonly HistoireR4[] } | undefined;
  let histoires = histoiresDuLivre(r4, recitsDeLAuteur(ctx), { r2, r3 });
  const reservees = ficheDuChapitre(ctx, n)?.histoiresReservees;
  if (reservees !== undefined) histoires = histoires.filter((h) => reservees.includes(h.id));
  blocs.push(
    "HISTOIRES DE CE CHAPITRE — le statut dit ce qu'on a le droit d'en faire. Une histoire " +
      "inventée doit être annoncée comme telle ; un récit de l'auteur ne reçoit aucun détail " +
      "ajouté.\n" +
      JSON.stringify(
        histoires.map((h) => ({
          id: h.id,
          statut: h.statut,
          texte: h.texte,
          consigne: h.consigne,
        })),
        null,
        2,
      ),
  );
  return blocs.join("\n\n");
}

function recetteSansNom(ctx: RunContext): string | undefined {
  const r = ctx.recette;
  if (r === undefined || r === null) return undefined;
  const { min, max } = r.histoiresParChapitre;
  return [
    "RECETTE DE STYLE DE CE LIVRE :",
    `- Ouverture : ${r.ouverture}`,
    `- Moteur : ${r.moteur}`,
    `- Histoires par chapitre : de ${min} à ${max}`,
    `- Place du principe : ${r.placeDuPrincipe}`,
    `- Fin : ${r.fin}`,
  ].join("\n");
}

function contexteVoix(ctx: RunContext): string {
  const blocs = [
    "VOIX DE L'AUTEUR — c'est CE style guide que le texte doit servir, et non le bon goût " +
      `général. Auteur : ${ctx.persona.penName}.\n` +
      JSON.stringify(ctx.persona.styleGuide, null, 2) +
      "\n\nEXTRAITS D'ÉTALONNAGE DE CET AUTEUR :\n" +
      JSON.stringify(ctx.persona.sampleTexts, null, 2),
  ];
  const recette = recetteSansNom(ctx);
  if (recette !== undefined) blocs.push(recette);
  return blocs.join("\n\n");
}

/**
 * Ce que reçoit le juge de clarté `cle` pour le chapitre `n`. `undefined` : le texte seul.
 * Un juge qui n'est pas de la chaîne est une erreur de configuration, pas un contexte vide.
 */
export function contexteDuJugeClarte(cle: string, ctx: RunContext, n: number): string | undefined {
  switch (cle) {
    case "L12-clarte":
    case "L-lecteur":
      return undefined;
    case "H-harmonie":
      return contexteHarmonie(ctx, n);
    case "X-exactitude":
      return contexteExactitude(ctx, n);
    case "V-voix":
      return contexteVoix(ctx);
    default:
      throw new Error(`Le juge « ${cle} » n'est pas un juge de la chaîne clarte-1.`);
  }
}

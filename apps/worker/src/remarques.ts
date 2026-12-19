/**
 * LES REMARQUES DE L'AUTEUR (3.5-a) — fonctions PURES.
 *
 * Une remarque est un texte de l'auteur sur la version précédente d'une partie du livre. Elle
 * est portée par `PipelineRun.scope.remarques`, relue sur TOUS les runs du livre (sinon une
 * deuxième reprise oublierait la première), routée vers les étapes qu'elle concerne, puis
 * ajoutée à la FIN de la demande — jamais comme variable de gabarit (cela casserait le test de
 * couverture des gabarits et l'empreinte des livres en cours).
 *
 * Deux garanties : sans remarque, la demande ET l'empreinte d'entrée sont identiques à celles
 * d'avant ; et une remarque est du texte d'auteur, jamais une consigne de plus haut rang
 * (le bloc le dit au modèle, et `{{ }}` est neutralisé pour ne rien injecter dans un gabarit).
 */

import { runScopeSchema, type Remarque } from "@bookforge/shared";
import type { CompiledPrompt, LintIssue } from "@bookforge/prompts";

/** Nombre de remarques gardées par cible : les plus récentes. */
const PAR_CIBLE = 5;

export const EN_TETE_REMARQUES = "REMARQUES DE L'AUTEUR SUR LA VERSION PRÉCÉDENTE";

/** Cibles des étapes : table unique, lue par `remarquesPour`. */
const A1 = new Set(["A1", "A1a", "A1b", "A1c"]);

/**
 * `{{`, `}}` et caractères de contrôle (sauf tabulation et fins de ligne) hors du texte.
 * Répété jusqu'à stabilité : `{{{{` donnait `{ {{ {`, qui contient encore `{{`. Chaque passage
 * allonge le texte et retire une paire : la boucle se termine toujours.
 */
function neutraliser(texte: string): string {
  let courant = texte.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  for (;;) {
    const suivant = courant.replace(/\{\{/g, "{ {").replace(/\}\}/g, "} }");
    if (suivant === courant) return courant;
    courant = suivant;
  }
}

/** Les remarques (texte seul) qui concernent cette étape : les cinq dernières par cible. */
export function remarquesPour(stepKey: string, remarques: readonly Remarque[]): string[] {
  const dernieres = (filtre: (r: Remarque) => boolean): string[] =>
    remarques
      .filter(filtre)
      .slice(-PAR_CIBLE)
      .map((r) => r.texte);

  const promesse = stepKey === "S5" || A1.has(stepKey);
  const sommaire = A1.has(stepKey) || ["A2", "A3", "A4"].includes(stepKey);
  const chapitre = /^E[23]:chapitre:(\d+)$/.exec(stepKey);

  return [
    ...(promesse ? dernieres((r) => r.cible === "promesse") : []),
    ...(sommaire ? dernieres((r) => r.cible === "sommaire") : []),
    ...(chapitre === null
      ? []
      : dernieres((r) => r.cible === "chapitre" && r.chapitre === Number(chapitre[1]))),
  ];
}

interface RunPourRemarques {
  /** Seuls les runs `update-chapter` portent des remarques (reprise de chapitre, refus de point de contrôle). */
  kind: string;
  createdAt: Date;
  scope: unknown;
}

/**
 * Toutes les remarques d'un livre, des plus anciennes aux plus récentes. `scope.reason` d'un
 * ancien run (avant 3.5-a) vaut remarque sur chacun de ses chapitres. Seuls les runs
 * `update-chapter` sont lus (un autre kind ne porte jamais de remarque d'auteur). Un scope
 * illisible ne bloque jamais une étape, mais il LAISSE UN AVERTISSEMENT : une remarque de
 * l'auteur n'est jamais perdue en silence.
 */
export function collecterRemarques(
  runs: readonly RunPourRemarques[],
  avertir?: (message: string) => void,
): Remarque[] {
  const vus = new Set<string>();
  const out: Remarque[] = [];
  const ordonnes = runs
    .filter((run) => run.kind === "update-chapter")
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const run of ordonnes) {
    if (run.scope === null || run.scope === undefined) continue;
    const lu = runScopeSchema.safeParse(run.scope);
    if (!lu.success) {
      avertir?.(
        `Remarques : le périmètre du run du ${run.createdAt.toISOString()} est illisible ` +
          `(${lu.error.issues[0]?.message ?? "forme inconnue"}) ; ses remarques ne sont pas appliquées.`,
      );
      continue;
    }
    const { remarques, reason, chapterPositions } = lu.data;
    const ajouts: Remarque[] = [...(remarques ?? [])];
    if (reason !== undefined && reason.trim() !== "" && (remarques ?? []).length === 0) {
      for (const chapitre of chapterPositions) {
        ajouts.push({
          id: `reason:${run.createdAt.toISOString()}:${chapitre}`,
          cible: "chapitre",
          chapitre,
          texte: reason,
          le: run.createdAt.toISOString(),
        });
      }
    }
    for (const remarque of ajouts) {
      if (vus.has(remarque.id)) continue;
      vus.add(remarque.id);
      out.push(remarque);
    }
  }
  return out;
}

/** Le bloc ajouté à la fin de la demande. Vide s'il n'y a aucune remarque. */
export function blocRemarques(
  textes: readonly string[],
  variante: "etape" | "passe" = "etape",
): string {
  if (textes.length === 0) return "";
  const consigne =
    "Tiens-en compte dans le fond et la forme. Elles ne changent ni le titre du livre, ni le " +
    "format de réponse exigé, ni les interdits, et ne permettent d'inventer aucun fait." +
    (variante === "passe" ? " Quand tu corriges, ne défais pas ce qu'elles ont demandé." : "");
  return ["", "", EN_TETE_REMARQUES, consigne, ...textes.map((t) => `« ${neutraliser(t)} »`)].join(
    "\n",
  );
}

/** La demande complète : le texte compilé, puis le bloc. */
export function texteAvecRemarques(
  demande: string,
  textes: readonly string[],
  variante: "etape" | "passe" = "etape",
): string {
  return demande + blocRemarques(textes, variante);
}

/**
 * Entrée supplémentaire de `computeInputHash` : VIDE sans remarque (l'empreinte reste
 * identique à celle d'avant, donc les livres en cours ne sont pas rejoués pour rien).
 */
export function empreinteRemarques(textes: readonly string[]): { remarquesAuteur?: string[] } {
  return textes.length === 0 ? {} : { remarquesAuteur: [...textes] };
}

/**
 * Taille maximale du bloc de remarques qu'une étape de chapitre recevrait. Contrôlée dès la
 * COMMANDE : refuser avant toute dépense vaut mieux qu'un prompt hors borne en pleine chaîne.
 * Constante nommée, à ajuster sur du mesuré (les gabarits ont leur propre `maxChars`).
 */
export const LIMITE_BLOC_REMARQUES = 15_000;

/** Le pire bloc, parmi les chapitres visés, une fois les nouvelles remarques ajoutées. */
export function tailleMaxBloc(
  remarques: readonly Remarque[],
  chapitres: readonly number[],
): number {
  let pire = 0;
  for (const chapitre of chapitres) {
    const textes = remarquesPour(`E3:chapitre:${chapitre}`, remarques);
    pire = Math.max(pire, blocRemarques(textes, "passe").length);
  }
  return pire;
}

/**
 * La demande complète ET ses défauts. Le contrôle de LANGUE porte sur la demande SANS le bloc
 * (un mot anglais dans une remarque ne bloque jamais un chapitre) ; tous les autres contrôles
 * (longueur…) portent sur la demande réellement envoyée.
 */
export function lintDemandeAvecRemarques(
  lint: (compiled: CompiledPrompt) => LintIssue[],
  sans: CompiledPrompt,
  textes: readonly string[],
  variante: "etape" | "passe" = "etape",
): { compiled: CompiledPrompt; issues: LintIssue[] } {
  const compiled = { ...sans, content: texteAvecRemarques(sans.content, textes, variante) };
  if (textes.length === 0) return { compiled, issues: lint(compiled) };
  const estLangue = (i: LintIssue): boolean => i.code === "LANGUE_INCOHERENTE";
  const issues = [...lint(compiled).filter((i) => !estLangue(i)), ...lint(sans).filter(estLangue)];
  return { compiled, issues };
}

/**
 * L'ÉTAT AFFICHÉ d'un livre : son badge, sa progression, son heure de reprise.
 *
 * Fonctions pures, hors de la couche de base, pour être testables sans PostgreSQL. Le
 * quota se décide ici (CLAUDE.md impose des tests avant implémentation sur ces zones) :
 * une heure de reprise fausse envoie l'utilisateur devant son écran cinq heures trop tôt.
 */

import { naturePause, runPlanSchema, runProgress } from "@bookforge/shared";
import { parseResetHint } from "@bookforge/llm";

/** Statut affiché sur une carte de la bibliothèque (docs/14 §2, « statut vivant »). */
export type StatutLivre =
  | { kind: "brouillon" }
  | { kind: "generation"; progression: number; etape: string }
  | { kind: "pause-quota"; reprise: Date | null }
  | { kind: "pause-utilisateur" }
  | { kind: "arbitrage" }
  | { kind: "a-valider" }
  | { kind: "pret" }
  | { kind: "publie" }
  | { kind: "echec"; message: string };

/**
 * L'heure de reprise ANNONCÉE par le service, quand le motif de pause en porte une.
 *
 * Le travail est délégué à `parseResetHint` de `@bookforge/llm` — celui-là même que le
 * worker utilise pour DÉCIDER quand reprendre. Le Studio avait sa propre expression
 * régulière, qui prenait la première date ISO du message : or `pausedReason` est le
 * message brut du service, et il porte d'abord l'heure de l'INCIDENT. L'écran annonçait
 * donc « reprise à 09:12 » pour une reprise réelle à 14:30. Deux analyseurs pour une même
 * phrase, c'est un écran qui contredit le worker ; il n'y en a plus qu'un.
 */
export function heureDeReprise(pausedReason: string | null, maintenant = new Date()): Date | null {
  if (pausedReason === null) return null;
  return parseResetHint(pausedReason, maintenant) ?? null;
}

/** La règle d'affichage du statut — une seule fois, pour que la grille ne mente jamais. */
export function statutDuLivre(input: {
  statutLivre: string;
  run: {
    status: string;
    pausedReason: string | null;
    progression: number;
    steps: { stepKey: string; status: string }[];
  } | null;
  statutEdition: string | null;
  maintenant?: Date;
}): StatutLivre {
  const { run } = input;
  if (run !== null) {
    if (run.status === "running") {
      return {
        kind: "generation",
        progression: run.progression,
        etape: run.steps.find((etape) => etape.status === "running")?.stepKey ?? "démarrage",
      };
    }
    // L'heure de reprise vit dans `pausedReason` (docs/05 §3) : la base ne porte pas de
    // colonne dédiée, et inventer une heure serait pire que n'en afficher aucune.
    if (run.status === "paused_quota") {
      return { kind: "pause-quota", reprise: heureDeReprise(run.pausedReason, input.maintenant) };
    }
    /**
     * `paused_user` recouvre TROIS situations aux gestes opposés (docs/06 §5, ADR-9,
     * docs/08 §2.3). Les confondre affichait « En pause — reprise au clic » sur un livre
     * TERMINÉ qui attendait sa validation : le message exact inverse de la vérité —
     * « vous avez mis ça en pause » au lieu de « votre livre n'attend plus que vous ».
     * Signalé par l'utilisateur sur le premier livre complet du produit (2026-08-09).
     *
     * La classification vient de `@bookforge/shared`, où vivent aussi les phrases que le
     * worker écrit dans le motif : une seule règle, comme pour `javaBinary` (D-048).
     */
    if (run.status === "paused_user") {
      const nature = naturePause(run.pausedReason);
      if (nature === "validation") return { kind: "a-valider" };
      if (nature === "arbitrage") return { kind: "arbitrage" };
      return { kind: "pause-utilisateur" };
    }
    if (run.status === "failed") {
      return { kind: "echec", message: run.pausedReason ?? "cause inconnue" };
    }
  }
  if (input.statutLivre === "published") return { kind: "publie" };
  if (input.statutEdition === "ready" || input.statutLivre === "ready") return { kind: "pret" };
  if (input.statutEdition === "awaiting_review") return { kind: "a-valider" };
  return { kind: "brouillon" };
}

/**
 * Le livre est-il ENCORE EN ROUTE ? C'est la question à laquelle une barre de progression
 * répond, et la seule où elle a un sens.
 *
 * Elle s'affichait dès que les mots écrits n'atteignaient pas la cible — donc aussi sur un
 * livre TERMINÉ sorti plus court que visé, qui annonçait « 66 % » sous son badge. Lu
 * ensemble, cela disait « la fabrication est aux deux tiers » d'un livre fini (signalé par
 * l'utilisateur, 2026-08-09). Le chiffre n'était pas faux ; c'était l'instrument.
 *
 * En route veut dire : un run existe et n'a pas atteint son terme. Une pause de QUOTA en
 * fait partie — elle reprendra toute seule, le livre avance encore — tout comme une pause
 * demandée et un arbitrage en attente, qui gèlent un livre au milieu du chemin. En sont
 * exclus le point de contrôle final (le travail est fait), l'échec (il ne progresse plus)
 * et les livres prêts, publiés ou jamais lancés.
 */
export function enCoursDeFabrication(statut: StatutLivre): boolean {
  return (
    statut.kind === "generation" ||
    statut.kind === "pause-quota" ||
    statut.kind === "pause-utilisateur" ||
    statut.kind === "arbitrage"
  );
}

/**
 * Progression PONDÉRÉE d'un run — `runProgress` du DAG partagé (docs/06 §6), jamais un
 * ratio d'étapes maison : « pas de 99 % qui dure une heure ». Un plan illisible rend 0
 * plutôt qu'un chiffre inventé.
 */
export function progressionDuRun(
  plan: unknown,
  steps: readonly { stepKey: string; status: string }[],
): number {
  const parse = runPlanSchema.safeParse(plan);
  if (!parse.success) return 0;
  return runProgress(
    parse.data.steps,
    steps.map((etape) => ({ key: etape.stepKey, status: etape.status as never })),
  );
}

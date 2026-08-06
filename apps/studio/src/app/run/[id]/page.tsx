import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { runPlanSchema } from "@bookforge/shared";
import { Badge, Bouton, Carte, Progression } from "@/components/ui";
import { Timeline, type StatutEtape } from "@/components/timeline";
import { chargerRun, heureDeReprise, progressionDuRun } from "@/lib/donnees";
import { causeDePause, libelleRun, libelleTypeDeRun } from "@/lib/libelles";
import { raconterEtape } from "@/lib/narration";

export const dynamic = "force-dynamic";

/**
 * LE TABLEAU DE BORD VIVANT (docs/14 §2) : « timeline verticale du pipeline (étapes
 * cochées, en cours animée, à venir), narration en langage humain, compteurs, flux des
 * événements ».
 *
 * Le rendu initial vient du SERVEUR — la page est complète et lisible avant qu'une
 * seule ligne de JavaScript ne s'exécute (exigence UX 2). Le composant `Timeline` s'y
 * branche ensuite au WebSocket du worker pour suivre en direct.
 */
export default async function PageRun({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const run = await chargerRun(id);
  if (run === null) notFound();

  const plan = runPlanSchema.safeParse(run.plan);
  const etapes = plan.success ? plan.data.steps : [];
  const etats = new Map(run.steps.map((etape) => [etape.stepKey, etape.status]));
  const progression = progressionDuRun(run.plan, run.steps);

  const faites = run.steps.filter((etape) => etape.status === "done").length;
  const enCours = run.steps.find((etape) => etape.status === "running");
  const echouees = run.steps.filter((etape) => etape.status === "failed");
  const cause = causeDePause(run.status, run.pausedReason, heureDeReprise(run.pausedReason));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <Link href={`/livre/${run.book.id}`} className="text-sm text-encre-douce underline">
            ← {run.book.title}
          </Link>
          <h1 className="font-edition text-3xl font-semibold tracking-tight">Génération</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              ton={
                run.status === "running" ? "accent" : run.status === "failed" ? "danger" : "neutre"
              }
            >
              {libelleRun(run.status)}
            </Badge>
            <Badge>{libelleTypeDeRun(run.kind)}</Badge>
          </div>
        </div>
        <div className="flex gap-2">
          <Bouton variante="secondaire" disabled>
            Mettre en pause
          </Bouton>
          <Bouton variante="danger" disabled>
            Arrêter proprement
          </Bouton>
        </div>
      </div>

      <Carte className="space-y-4">
        <Progression
          valeur={progression}
          libelle={
            enCours === undefined
              ? `${faites} étape${faites > 1 ? "s" : ""} terminée${faites > 1 ? "s" : ""}`
              : raconterEtape(enCours.stepKey)
          }
        />
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <Compteur terme="Étapes du plan" valeur={String(etapes.length)} />
          <Compteur terme="Terminées" valeur={String(faites)} />
          <Compteur terme="En échec" valeur={String(echouees.length)} />
          <Compteur terme="Reprise" valeur={run.status === "paused_quota" ? "automatique" : "—"} />
        </dl>
        {/* La cause en FRANÇAIS, et la trace brute repliée en dessous. Le message du
            service — « 429 rate_limit_error at … resets at … » — a sa valeur : c'est la
            preuve. Mais l'utilisateur qui rouvre son écran a besoin d'une phrase. */}
        {cause.phrase !== "" && (
          <div className="space-y-2 rounded-lg bg-alerte-doux px-4 py-3 text-sm text-alerte">
            <p data-testid="cause-pause">{cause.phrase}</p>
            {cause.trace !== null && (
              <details>
                <summary className="cursor-pointer text-xs">Message exact du service</summary>
                <code className="mt-1 block break-all text-xs">{cause.trace}</code>
              </details>
            )}
          </div>
        )}
      </Carte>

      <Timeline
        runId={run.id}
        etapes={etapes.map((etape) => ({
          key: etape.key,
          // Le statut vient de la base, où il est une chaîne : la timeline n'affiche que
          // les cinq états connus, et retombe sur « à venir » pour tout le reste plutôt
          // que d'inventer une puce.
          statut: normaliserStatut(etats.get(etape.key)),
        }))}
      />
    </div>
  );
}

const STATUTS_TIMELINE: StatutEtape[] = ["pending", "running", "done", "failed", "skipped"];

function normaliserStatut(brut: string | undefined): StatutEtape {
  return STATUTS_TIMELINE.find((statut) => statut === brut) ?? "pending";
}

function Compteur({ terme, valeur }: { terme: string; valeur: string }): ReactNode {
  return (
    <div>
      <dt className="text-encre-douce">{terme}</dt>
      <dd className="text-lg font-medium tabular-nums">{valeur}</dd>
    </div>
  );
}

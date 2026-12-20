import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { runPlanSchema } from "@bookforge/shared";
import { Badge, Carte, Progression } from "@/components/ui";
import { Timeline, type StatutEtape } from "@/components/timeline";
import {
  chargerJournal,
  chargerRun,
  compteursDuLivre,
  heureDeReprise,
  progressionDuRun,
} from "@/lib/donnees";
import { causeDePause, libelleRun, libelleTypeDeRun } from "@/lib/libelles";
import { raconterEtape } from "@/lib/narration";
import { formaterDuree, resumerAvancement } from "@/lib/avancement";
import { portWebsocket } from "@/lib/port-websocket";
import { CommandesDuRun } from "./commandes";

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

  const [compteurs, evenements] = await Promise.all([
    compteursDuLivre(run.book.id),
    chargerJournal({ limite: 25 }),
  ]);

  const plan = runPlanSchema.safeParse(run.plan);
  const etapes = plan.success ? plan.data.steps : [];
  const etats = new Map(run.steps.map((etape) => [etape.stepKey, etape.status]));
  const progression = progressionDuRun(run.plan, run.steps);

  const faites = run.steps.filter((etape) => etape.status === "done").length;
  const enCours = run.steps.find((etape) => etape.status === "running");
  const echouees = run.steps.filter((etape) => etape.status === "failed");
  const cause = causeDePause(run.status, run.pausedReason, heureDeReprise(run.pausedReason));

  // « Ce qui est fait, ce qui reste » — calculé depuis le plan ARCHIVÉ avec le run et les
  // durées réellement mesurées. Le module est pur et testé : c'est lui qui refuse d'inventer
  // une estimation tant qu'aucune étape n'a été chronométrée.
  const avancement = resumerAvancement(
    etapes.map((etape) => ({ key: etape.key, cost: etape.cost })),
    run.steps.map((etape) => ({
      stepKey: etape.stepKey,
      status: etape.status,
      startedAt: etape.startedAt,
      endedAt: etape.endedAt,
    })),
    new Date(),
  );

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
        <div className="flex flex-col items-end gap-2">
          <CommandesDuRun runId={run.id} statut={run.status} />
          <Link
            href={`/livre/${run.book.id}/prompts`}
            className="text-sm text-accent underline"
            data-testid="lien-prompts"
          >
            Voir les prompts compilés et le rapport VÉRIF-PROMPTS →
          </Link>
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
        {/* LES COMPTEURS DE docs/14 §2 : « mots écrits/objectif, chapitres validés,
            boucles ». Les compteurs d'étapes, eux, décrivaient le moteur ; ceux-ci
            décrivent le LIVRE, qui est ce que l'utilisateur attend. */}
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <Compteur
            terme="Mots écrits"
            valeur={`${compteurs.motsEcrits.toLocaleString("fr-FR")} / ${compteurs.motsObjectif.toLocaleString("fr-FR")}`}
          />
          <Compteur
            terme="Chapitres validés"
            valeur={`${compteurs.chapitresValides} / ${compteurs.chapitres}`}
          />
          <Compteur
            terme="Boucles de réécriture"
            valeur={compteurs.boucles === 0 ? "aucune" : String(compteurs.boucles)}
          />
          <Compteur
            terme="Étapes"
            valeur={`${faites} / ${etapes.length}${echouees.length > 0 ? ` · ${echouees.length} en échec` : ""}`}
          />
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

      {/* CE QUI EST FAIT, CE QUI RESTE. La timeline répond à la question en cent vingt
          lignes ; celle-ci y répond en trois. */}
      <Carte className="space-y-4" data-testid="reste-a-faire">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-edition text-xl">Où en est-on</h2>
          {avancement.ecouleMs !== null && (
            <span className="text-sm text-encre-douce">
              {formaterDuree(avancement.ecouleMs)} écoulées
            </span>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <Compteur terme="Fait" valeur={`${avancement.faites} / ${avancement.total}`} />
          <Compteur terme="Reste à faire" valeur={String(avancement.restantes)} />
          <Compteur
            terme="Temps restant"
            valeur={
              avancement.resteEstimeMs === null
                ? "pas encore mesurable"
                : `~ ${formaterDuree(avancement.resteEstimeMs)}`
            }
          />
          <Compteur
            terme="Sautées / en échec"
            valeur={`${avancement.sautees} / ${avancement.echouees}`}
          />
        </dl>

        {/* La base de l'estimation est DITE. Un « ~ 40 min » sans savoir d'où il sort se
            croit ou se méprise ; avec sa base, il se juge. */}
        {avancement.resteEstimeMs !== null && (
          <p className="text-xs text-encre-douce">
            Estimation fondée sur la durée médiane de {avancement.etapesMesurees} étape
            {avancement.etapesMesurees > 1 ? "s" : ""} déjà mesurée
            {avancement.etapesMesurees > 1 ? "s" : ""}, pondérée par le coût de ce qui reste. Une
            pause quota la rend caduque : elle compte le travail, pas l'attente.
          </p>
        )}
        {avancement.resteEstimeMs === null && (
          <p className="text-xs text-encre-douce">
            Aucune étape n'a encore été chronométrée de bout en bout : annoncer une durée maintenant
            reviendrait à l'inventer.
          </p>
        )}

        <div className="grid gap-4 border-t border-bord pt-4 sm:grid-cols-2">
          <div className="space-y-1">
            <h3 className="text-sm font-medium">En cours</h3>
            {avancement.enCours === null ? (
              <p className="text-sm text-encre-douce">Aucune étape en cours.</p>
            ) : (
              <p className="text-sm" data-testid="etape-en-cours">
                {raconterEtape(avancement.enCours.cle)}
                {avancement.enCours.depuisMs !== null && (
                  <span className="text-encre-douce">
                    {" "}
                    — depuis {formaterDuree(avancement.enCours.depuisMs)}
                  </span>
                )}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-medium">Ensuite</h3>
            {avancement.prochaines.length === 0 ? (
              <p className="text-sm text-encre-douce">Plus rien en attente.</p>
            ) : (
              <ol className="space-y-1 text-sm text-encre-douce" data-testid="prochaines-etapes">
                {avancement.prochaines.map((cle) => (
                  <li key={cle}>{raconterEtape(cle)}</li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </Carte>

      <Timeline
        runId={run.id}
        // Lu ici, côté serveur, à l'exécution : la suite d'interface fait vivre sa doublure
        // sur un autre port que le worker de la machine (D-082).
        portWebsocket={portWebsocket()}
        etapes={etapes.map((etape) => ({
          key: etape.key,
          // Le statut vient de la base, où il est une chaîne : la timeline n'affiche que
          // les cinq états connus, et retombe sur « à venir » pour tout le reste plutôt
          // que d'inventer une puce.
          statut: normaliserStatut(etats.get(etape.key)),
        }))}
      />

      {/* LE FLUX DES ÉVÉNEMENTS (docs/14 §2). Il complète la timeline : celle-ci dit où on
          en est, celui-ci dit ce qui s'est passé — y compris les avertissements qu'aucune
          puce ne porte. */}
      <section aria-labelledby="titre-flux" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="titre-flux" className="font-edition text-xl">
            Flux des événements
          </h2>
          <Link href="/journal" className="text-sm text-accent underline">
            Voir le journal complet →
          </Link>
        </div>
        {evenements.length === 0 ? (
          <p className="text-sm text-encre-douce">Aucun événement enregistré pour l'instant.</p>
        ) : (
          <Carte className="p-0">
            <ul className="divide-y divide-bord text-sm" data-testid="flux-evenements">
              {evenements.map((evenement) => (
                <li key={evenement.id} className="flex flex-wrap items-baseline gap-3 px-5 py-2">
                  <time
                    dateTime={evenement.createdAt.toISOString()}
                    className="shrink-0 tabular-nums text-xs text-encre-douce"
                  >
                    {evenement.createdAt.toLocaleTimeString("fr-FR")}
                  </time>
                  {evenement.level !== "info" && (
                    <Badge ton={evenement.level === "error" ? "danger" : "alerte"}>
                      {evenement.level === "error" ? "erreur" : "avertissement"}
                    </Badge>
                  )}
                  <span className="min-w-48 flex-1">{evenement.message}</span>
                </li>
              ))}
            </ul>
          </Carte>
        )}
      </section>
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

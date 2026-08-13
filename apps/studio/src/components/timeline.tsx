"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CheckCircle2, Circle, Loader2, MinusCircle, Radio, WifiOff, XCircle } from "lucide-react";
import { Carte, joindre } from "@/components/ui";
import { phaseDeLEtape, raconterEtape } from "@/lib/narration";

/**
 * LA TIMELINE VERTICALE (docs/14 §2) — « étapes cochées, en cours animée, à venir ».
 *
 * Elle est rendue par le SERVEUR avec l'état lu en base, puis se met à jour en direct
 * par le WebSocket que le worker héberge sur le port 4781 (docs/02 §3 — Next.js ne peut
 * pas héberger de serveur ws, décision ferme du dossier).
 *
 * Le point important : si le WebSocket ne répond pas, la page reste JUSTE — elle affiche
 * l'état de la base au chargement et le DIT. Une timeline qui prétendrait suivre en
 * direct sans connexion serait pire qu'une timeline figée.
 */

export type StatutEtape = "pending" | "running" | "done" | "failed" | "skipped";

export interface EtapeTimeline {
  key: string;
  statut: StatutEtape;
}

/**
 * Le port du canal temps réel par défaut : 4781, celui du worker (docs/02 §3).
 *
 * Il était codé en dur ICI, donc la suite d'interface devait faire tourner sa doublure sur
 * le port du VRAI worker. Un `bookforge up` en cours — le cas normal quand un livre se
 * fabrique — bloquait alors la suite entière, sans un mot (D-082). Le port arrive
 * désormais en propriété, lu à l'exécution par le composant serveur : jamais un
 * `NEXT_PUBLIC_*`, qui serait gravé dans le bundle et suivrait la build partagée.
 */
/*
 * LITTÉRAL, et non `PORTS.websocket` : ce fichier est un composant CLIENT, et importer le
 * tonneau `@bookforge/shared` y entraîne `paths.ts` — donc `node:fs`, que le bundle
 * navigateur refuse (la build entière tombait). La valeur de référence vit dans
 * `PORTS.websocket` (packages/shared) ; `lib/port-websocket.ts`, côté serveur, la lit et la
 * passe en propriété — ce littéral n'est que le repli des rendus sans page (tests).
 */
export const PORT_WEBSOCKET_PAR_DEFAUT = 4781;

export function Timeline({
  runId,
  etapes,
  portWebsocket = PORT_WEBSOCKET_PAR_DEFAUT,
}: {
  runId: string;
  etapes: EtapeTimeline[];
  portWebsocket?: number;
}): ReactNode {
  const [statuts, setStatuts] = useState<Record<string, StatutEtape>>(() =>
    Object.fromEntries(etapes.map((etape) => [etape.key, etape.statut])),
  );
  const [connecte, setConnecte] = useState(false);

  useEffect(() => {
    const socket = new WebSocket(`ws://localhost:${portWebsocket}`);
    socket.addEventListener("open", () => setConnecte(true));
    socket.addEventListener("close", () => setConnecte(false));
    socket.addEventListener("error", () => setConnecte(false));
    socket.addEventListener("message", (evenement) => {
      try {
        const brut: unknown = JSON.parse(String(evenement.data));
        const message = brut as { runId?: string; stepKey?: string; stepStatus?: StatutEtape };
        // Un seul canal pour tous les runs (docs/06 §6) : l'UI filtre.
        if (message.runId !== runId) return;
        if (message.stepKey === undefined || message.stepStatus === undefined) return;
        setStatuts((precedent) => ({ ...precedent, [message.stepKey!]: message.stepStatus! }));
      } catch {
        // Un message illisible ne casse pas la page : il est ignoré, et la timeline
        // continue d'afficher ce qu'elle sait.
      }
    });
    return () => socket.close();
  }, [runId, portWebsocket]);

  const parPhase = useMemo(() => {
    const groupes = new Map<string, EtapeTimeline[]>();
    for (const etape of etapes) {
      const phase = phaseDeLEtape(etape.key);
      const liste = groupes.get(phase) ?? [];
      liste.push({ ...etape, statut: statuts[etape.key] ?? etape.statut });
      groupes.set(phase, liste);
    }
    return [...groupes.entries()];
  }, [etapes, statuts]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-edition text-xl">Déroulé</h2>
        <span
          className="flex items-center gap-1.5 text-xs text-encre-douce"
          data-testid={connecte ? "flux-direct" : "flux-hors-ligne"}
        >
          {connecte ? (
            <Radio aria-hidden className="size-3.5 animate-pulse text-succes" />
          ) : (
            <WifiOff aria-hidden className="size-3.5" />
          )}
          {connecte
            ? "Suivi en direct"
            : "Suivi en direct indisponible — état chargé au dernier rafraîchissement"}
        </span>
      </div>

      <ol className="space-y-6">
        {parPhase.map(([phase, etapesDeLaPhase]) => (
          <li key={phase}>
            <Carte className="space-y-3">
              <h3 className="flex items-center gap-2 font-medium">
                {etapesDeLaPhase.every((etape) => etape.statut === "done") && (
                  <CheckCircle2 aria-hidden className="size-4 text-succes" />
                )}
                {phase}{" "}
                <span className="text-sm font-normal text-encre-douce">
                  ({etapesDeLaPhase.filter((etape) => etape.statut === "done").length}/
                  {etapesDeLaPhase.length})
                </span>
              </h3>
              <ol className="space-y-1.5">
                {etapesDeLaPhase.map((etape) => (
                  <li
                    key={etape.key}
                    className="flex items-start gap-3 text-sm"
                    // L'étape est identifiée par SA CLÉ, et son statut est un attribut à
                    // part. L'identifiant portait le statut (`etape-done`) : un test ne
                    // pouvait donc pas suivre UNE étape à travers ses transitions — il
                    // aurait cherché un élément qui change de nom en changeant d'état.
                    data-testid={`etape-${etape.key}`}
                    data-statut={etape.statut}
                  >
                    <Puce statut={etape.statut} />
                    <span
                      className={joindre(
                        etape.statut === "done" && "text-encre-douce line-through decoration-1",
                        etape.statut === "running" && "font-medium",
                        etape.statut === "pending" && "text-encre-douce",
                        etape.statut === "failed" && "text-danger",
                      )}
                    >
                      {raconterEtape(etape.key)}
                    </span>
                  </li>
                ))}
              </ol>
            </Carte>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * La puce d'état : une ICÔNE, pas une pastille de couleur.
 *
 * Cinq états se distinguaient par cinq teintes seules. docs/14 §3.6 fait de l'accessibilité
 * une exigence contractuelle, et « terminée » contre « en échec » ne doit pas se jouer sur la
 * capacité à distinguer un vert d'un rouge. La forme porte le sens, la couleur le renforce.
 *
 * L'étape EN COURS tourne — c'est la seule animation de la liste, et c'est voulu : elle
 * répond à la question qu'on se pose devant une génération de deux heures, « est-ce que ça
 * avance ? ». Elle respecte `prefers-reduced-motion` par la règle globale du thème.
 */
function Puce({ statut }: { statut: StatutEtape }): ReactNode {
  const commun = "mt-0.5 size-4 shrink-0";
  if (statut === "done")
    return <CheckCircle2 className={joindre(commun, "text-succes")} aria-label="terminée" />;
  if (statut === "running")
    return (
      <Loader2 className={joindre(commun, "animate-spin text-accent")} aria-label="en cours" />
    );
  if (statut === "failed")
    return <XCircle className={joindre(commun, "text-danger")} aria-label="en échec" />;
  if (statut === "skipped")
    return <MinusCircle className={joindre(commun, "text-bord")} aria-label="sautée" />;
  return <Circle className={joindre(commun, "text-bord")} aria-label="à venir" />;
}

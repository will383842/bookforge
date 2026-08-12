"use client";

import type { ReactNode } from "react";
import { useActionState, useState } from "react";
import { Bouton } from "@/components/ui";
import { commanderLeRun, type ResultatCommandeRun } from "./actions";

/**
 * Les boutons du tableau de bord (docs/14 §2). Chacun n'apparaît que si l'état du run le
 * permet : proposer « Mettre en pause » à un run déjà en pause n'est pas une commodité,
 * c'est une invitation à cliquer pour rien.
 *
 * « Arrêter proprement » demande une confirmation (docs/14 §1 : « toute action destructive
 * = confirmation »). Elle est ici plutôt qu'en `window.confirm` : une boîte native n'est ni
 * traduisible, ni stylable, ni testable, et son libellé ne dit jamais ce qu'on perd.
 */
export function CommandesDuRun({ runId, statut }: { runId: string; statut: string }): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatCommandeRun | undefined, FormData>(
    commanderLeRun,
    undefined,
  );
  const [confirmation, setConfirmation] = useState(false);

  const peutMettreEnPause = statut === "running";
  // `failed` reprend là où le run est tombé, sans repayer les étapes acquises (docs/06 §5).
  const peutReprendre = statut === "paused_user" || statut === "failed";
  const peutArreter = ["running", "paused_quota", "paused_user"].includes(statut);

  return (
    <div className="space-y-2">
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="runId" value={runId} />

        {peutMettreEnPause && (
          <Bouton
            type="submit"
            name="geste"
            value="pause"
            variante="secondaire"
            disabled={enCours}
            data-testid="bouton-pause"
          >
            Mettre en pause
          </Bouton>
        )}
        {peutReprendre && (
          <Bouton
            type="submit"
            name="geste"
            value="reprise"
            variante="secondaire"
            disabled={enCours}
            data-testid="bouton-reprise"
          >
            {statut === "failed" ? "Reprendre après correction" : "Reprendre"}
          </Bouton>
        )}
        {peutArreter && !confirmation && (
          <Bouton
            variante="danger"
            onClick={() => setConfirmation(true)}
            data-testid="bouton-arret"
          >
            Arrêter proprement
          </Bouton>
        )}
        {peutArreter && confirmation && (
          <>
            <span className="text-sm text-danger">
              Arrêter maintenant ? L'étape en cours ira à son terme, le reste ne sera pas lancé.
            </span>
            <Bouton
              type="submit"
              name="geste"
              value="arret"
              variante="danger"
              disabled={enCours}
              data-testid="bouton-arret-confirme"
            >
              Oui, arrêter
            </Bouton>
            <Bouton variante="discret" onClick={() => setConfirmation(false)}>
              Annuler
            </Bouton>
          </>
        )}
      </form>

      {etat?.message !== undefined && (
        <p className="text-sm text-succes" role="status">
          {etat.message}
        </p>
      )}
      {etat?.erreur !== undefined && (
        <p className="text-sm text-danger" role="alert">
          {etat.erreur}
        </p>
      )}
    </div>
  );
}

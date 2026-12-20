"use client";

import type { ReactNode } from "react";
import { useActionState, useState } from "react";
import { Bouton } from "@/components/ui";
import { gestePermis } from "@/lib/anciens/gestes-permis";
import { commanderLeRun, type ResultatCommandeRun } from "./actions";

/**
 * « Mettre en pause » et « Arrêter » d'un ancien livre (3.8k, D-178). La pause
 * n'apparaît que si une écriture tourne, l'arrêt aussi quand elle est en pause. Il n'y a JAMAIS de bouton « Reprendre » : reprendre relance une
 * dépense, et les anciens livres sont en lecture seule. L'arrêt demande une confirmation.
 */
export function CommandesDuRun({ runId, statut }: { runId: string; statut: string }): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatCommandeRun | undefined, FormData>(
    commanderLeRun,
    undefined,
  );
  const [confirmation, setConfirmation] = useState(false);

  if (!gestePermis("arret", statut) && etat?.message === undefined && etat?.erreur === undefined) {
    return null;
  }
  const actif = gestePermis("arret", statut);

  return (
    <div className="space-y-2" data-testid="commandes-run">
      {actif && (
        <form action={action} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="runId" value={runId} />
          {gestePermis("pause", statut) && (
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
          {!confirmation && (
            <Bouton
              variante="danger"
              onClick={() => setConfirmation(true)}
              data-testid="bouton-arret"
            >
              Arrêter
            </Bouton>
          )}
          {confirmation && (
            <>
              <span className="text-sm text-danger">
                Arrêter pour de bon ? Une étape déjà en cours ira à son terme, le reste ne sera pas
                lancé.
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
      )}
      {etat?.message !== undefined && (
        <p className="text-sm text-succes" role="status" data-testid="resultat-commande">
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

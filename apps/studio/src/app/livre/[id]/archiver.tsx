"use client";

import type { ReactNode } from "react";
import { useActionState, useState } from "react";
import { Bouton } from "@/components/ui";
import { archiverCeLivre, restaurerCeLivre, type ResultatRegeneration } from "./actions";

/**
 * METTRE UN LIVRE À LA CORBEILLE (docs/18 §4, docs/14 §1).
 *
 * « Toute action destructive = confirmation + annulable quand possible » (docs/14 §1). Ici,
 * les deux : la confirmation est un second clic explicite, et le geste est ANNULABLE — un
 * livre archivé garde ses chapitres, ses verdicts et ses fichiers. Il sort des listes, rien
 * de plus.
 *
 * Ce qui n'est PAS ici, et c'est délibéré : l'effacement définitif. Il vit dans le CLI
 * (`bookforge corbeille --vider --yes`), qui sauvegarde avant d'effacer. Un bouton rouge
 * derrière une boîte de dialogue finit toujours par être cliqué sans être lu ; une commande
 * à taper, non.
 */
export function Archiver({ bookId, archive }: { bookId: string; archive: boolean }): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatRegeneration | undefined, FormData>(
    archive ? restaurerCeLivre : archiverCeLivre,
    undefined,
  );
  const [confirme, setConfirme] = useState(false);

  if (archive) {
    return (
      <form action={action} className="space-y-2">
        <input type="hidden" name="bookId" value={bookId} />
        <p className="text-sm text-encre-douce">
          Ce livre est à la corbeille. Il n'apparaît plus dans la bibliothèque, et rien n'a été
          effacé.
        </p>
        <Bouton type="submit" disabled={enCours} data-testid="restaurer-livre">
          {enCours ? "Restauration…" : "Restaurer ce livre"}
        </Bouton>
        {etat?.message !== undefined && <p className="text-sm">{etat.message}</p>}
      </form>
    );
  }

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="bookId" value={bookId} />
      {!confirme ? (
        <Bouton
          type="button"
          variante="discret"
          onClick={() => setConfirme(true)}
          data-testid="archiver-livre"
        >
          Mettre à la corbeille
        </Bouton>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-encre-douce">
            Le livre sortira de la bibliothèque. <strong>Rien n'est effacé</strong> : chapitres,
            verdicts et fichiers restent, et vous pourrez le restaurer. L'effacement définitif se
            fait en ligne de commande, après sauvegarde automatique.
          </p>
          <div className="flex gap-2">
            <Bouton type="submit" disabled={enCours} data-testid="archiver-confirmer">
              {enCours ? "…" : "Confirmer"}
            </Bouton>
            <Bouton type="button" variante="discret" onClick={() => setConfirme(false)}>
              Annuler
            </Bouton>
          </div>
        </div>
      )}
      {etat?.erreur !== undefined && (
        <p className="text-sm text-alerte" data-testid="archiver-erreur">
          {etat.erreur}
        </p>
      )}
      {etat?.message !== undefined && <p className="text-sm">{etat.message}</p>}
    </form>
  );
}

"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import { Bouton } from "@/components/ui";
import { restaurerCeLivre, type ResultatRegeneration } from "./actions";

/**
 * RESTAURER un livre archivé (3.8k, D-178). C'est le seul geste de la corbeille qui reste : il
 * annule un archivage et ne relance rien. Pour un livre qui n'est pas archivé, rien n'est affiché
 * (la mise à la corbeille est fermée). L'effacement définitif se fait en ligne de commande.
 */
export function Archiver({ bookId, archive }: { bookId: string; archive: boolean }): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatRegeneration | undefined, FormData>(
    restaurerCeLivre,
    undefined,
  );
  // Après une restauration réussie la page se recharge : le message reste affiché.
  if (!archive && etat?.message === undefined) return null;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="bookId" value={bookId} />
      {archive && (
        <>
          <p className="text-sm text-encre-douce">
            Ce livre est à la corbeille. Il n'apparaît plus dans la bibliothèque, et rien n'a été
            effacé.
          </p>
          <Bouton type="submit" disabled={enCours} data-testid="restaurer-livre">
            {enCours ? "Restauration…" : "Restaurer ce livre"}
          </Bouton>
        </>
      )}
      {etat?.message !== undefined && <p className="text-sm">{etat.message}</p>}
      {etat?.erreur !== undefined && (
        <p className="text-sm text-alerte" role="alert">
          {etat.erreur}
        </p>
      )}
    </form>
  );
}

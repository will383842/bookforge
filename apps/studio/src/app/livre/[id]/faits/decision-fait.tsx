"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import { Badge, Bouton } from "@/components/ui";
import { deciderDuFait, type ResultatFait } from "./actions";

/**
 * Les deux gestes possibles sur un fait critique (N.1) : le confirmer ou le récuser.
 *
 * Aucun des deux n'est pré-sélectionné et aucun n'est caché : un écran qui rend la
 * confirmation plus facile que la récusation fabrique des confirmations, et c'est
 * exactement ce qu'une validation humaine ne doit pas être.
 */
export function DecisionFait({
  bookId,
  factId,
  etat,
}: {
  bookId: string;
  factId: string;
  etat: boolean | null;
}): ReactNode {
  const [resultat, action, enCours] = useActionState<ResultatFait | undefined, FormData>(
    deciderDuFait,
    undefined,
  );

  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="bookId" value={bookId} />
      <input type="hidden" name="factId" value={factId} />

      {etat === true && <Badge ton="succes">Confirmé par vous</Badge>}
      {etat === false && <Badge ton="danger">Récusé par vous</Badge>}
      {etat === null && <Badge ton="alerte">À valider</Badge>}

      <Bouton
        type="submit"
        name="decision"
        value="confirme"
        variante="secondaire"
        disabled={enCours}
        data-testid={`confirmer-${factId}`}
      >
        Je confirme
      </Bouton>
      <Bouton
        type="submit"
        name="decision"
        value="recuse"
        variante="danger"
        disabled={enCours}
        data-testid={`recuser-${factId}`}
      >
        Je récuse
      </Bouton>

      {resultat?.message !== undefined && (
        <span className="text-sm text-succes" role="status">
          {resultat.message}
        </span>
      )}
      {resultat?.erreur !== undefined && (
        <span className="text-sm text-danger" role="alert">
          {resultat.erreur}
        </span>
      )}
    </form>
  );
}

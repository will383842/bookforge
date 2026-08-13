"use client";

import type { ReactNode } from "react";
import { useActionState, useState } from "react";
import { Bouton } from "@/components/ui";
import { arbitrerVerdict, type ResultatArbitrage } from "./actions";

/**
 * Les deux issues d'un désaccord avec un juge (docs/08 §2.3).
 *
 * « Passer outre » demande une CONFIRMATION, et le libellé dit ce qu'on engage : docs/14 §1
 * impose la confirmation sur les gestes lourds, et publier un texte qu'un juge refuse en
 * est un — c'est une décision d'éditeur, pas un réglage. La confirmation est ici plutôt
 * qu'en `window.confirm` : une boîte native n'est ni traduisible, ni testable, et son
 * libellé ne dit jamais ce qu'on perd.
 *
 * « Le juge a raison » n'est pas un bouton décoratif : il enregistre que l'humain a
 * regardé. Le run reste gelé — c'est le comportement voulu, pas un effet de bord.
 */
export function ArbitrageDuVerdict({
  bookId,
  verdictId,
  judgeKey,
  score,
}: {
  bookId: string;
  verdictId: string;
  judgeKey: string;
  score: number;
}): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatArbitrage | undefined, FormData>(
    arbitrerVerdict,
    undefined,
  );
  const [confirmation, setConfirmation] = useState(false);

  return (
    <div className="mt-3 space-y-2 border-t border-bord pt-3">
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="bookId" value={bookId} />
        <input type="hidden" name="verdictId" value={verdictId} />

        {!confirmation && (
          <Bouton
            variante="secondaire"
            onClick={() => setConfirmation(true)}
            data-testid={`arbitrage-ouvrir-${verdictId}`}
          >
            Trancher ce désaccord
          </Bouton>
        )}

        {confirmation && (
          <>
            <span className="text-sm text-encre-douce">
              {judgeKey} refuse à {score.toFixed(1)}. Passer outre publie le texte tel quel ; aucun
              seuil n&apos;est abaissé, et votre décision est tracée.
            </span>
            <Bouton
              type="submit"
              name="decision"
              value="accept"
              variante="danger"
              disabled={enCours}
              data-testid={`arbitrage-accepter-${verdictId}`}
            >
              Passer outre ce juge
            </Bouton>
            <Bouton
              type="submit"
              name="decision"
              value="reject"
              variante="secondaire"
              disabled={enCours}
              data-testid={`arbitrage-refuser-${verdictId}`}
            >
              Le juge a raison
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

"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import { Bouton } from "@/components/ui";
import { regenererChapitre, type ResultatRegeneration } from "./actions";

/**
 * « RÉGÉNÉRER CETTE SECTION AVEC CONSIGNE » (docs/14 §2).
 *
 * La consigne est OBLIGATOIRE, pour la même raison que les notes de renvoi au point de
 * contrôle : relancer un chapitre sans dire ce qui ne va pas, c'est payer un tirage au sort
 * sur le quota. Le bouton est donc désarmé tant que rien n'est écrit.
 *
 * Replié par défaut : on lit un manuscrit bien plus souvent qu'on ne le fait réécrire.
 */
export function Regenerer({
  bookId,
  position,
  titre,
}: {
  bookId: string;
  position: number;
  titre: string;
}): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatRegeneration | undefined, FormData>(
    regenererChapitre,
    undefined,
  );

  return (
    <details className="rounded-lg border border-bord p-3">
      <summary className="cursor-pointer text-sm text-accent">
        Régénérer « {titre} » avec une consigne
      </summary>
      <form action={action} className="mt-3 space-y-2">
        <input type="hidden" name="bookId" value={bookId} />
        <input type="hidden" name="position" value={position} />
        <label className="block space-y-1">
          <span className="text-sm font-medium">Ce qui doit changer</span>
          <textarea
            name="consigne"
            rows={3}
            required
            minLength={10}
            data-testid={`consigne-${position}`}
            placeholder="Ex. : le chapitre annonce une méthode et n'en donne aucune ; il faut trois étapes numérotées et un exemple chiffré."
            className="w-full rounded-lg border border-bord bg-fond-carte px-3 py-2 text-sm"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Bouton
            type="submit"
            variante="secondaire"
            disabled={enCours}
            data-testid={`regenerer-${position}`}
          >
            {enCours ? "Demande en cours…" : "Demander la réécriture"}
          </Bouton>
          {etat?.message !== undefined && (
            <span className="text-sm text-succes" role="status">
              {etat.message}
            </span>
          )}
          {etat?.erreur !== undefined && (
            <span className="text-sm text-danger" role="alert">
              {etat.erreur}
            </span>
          )}
        </div>
      </form>
    </details>
  );
}

"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import { Bouton, Carte } from "@/components/ui";
import { RYTHMES_DE_RAPPEL } from "@/lib/rappels";
import { reglerRappel, type ResultatRappel } from "./actions";

/**
 * LE RAPPEL PROGRAMMÉ d'un livre (docs/15 §3) : « me proposer un re-test/refresh tous les N
 * mois ».
 *
 * La phrase la plus importante de cet écran est celle qui dit qu'il ne se passera RIEN
 * automatiquement. Le dossier est formel — « jamais de lancement automatique, c'est vous qui
 * déclenchez, quota oblige » — et un utilisateur qui croit avoir programmé un run
 * n'ouvrirait plus l'application, puis découvrirait six mois plus tard que rien n'a bougé.
 *
 * `rappels.ts` n'importe `@bookforge/shared` qu'en type : il est donc importable ici, dans
 * un composant client, et les rythmes proposés ne sont pas recopiés à la main.
 */
export function ReglageRappel({
  bookId,
  mois,
  phrase,
}: {
  bookId: string;
  mois: number | null;
  phrase: string;
}): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatRappel | undefined, FormData>(
    reglerRappel,
    undefined,
  );

  // Un rythme réglé hors du menu (par la CLI, ou par une valeur historique) doit rester
  // visible et sélectionné : un `<select>` qui ne contient pas la valeur courante affiche
  // silencieusement autre chose, et le premier envoi écraserait le réglage réel.
  const rythmes =
    mois === null || RYTHMES_DE_RAPPEL.some((rythme) => rythme.mois === mois)
      ? RYTHMES_DE_RAPPEL
      : [...RYTHMES_DE_RAPPEL, { mois, libelle: `tous les ${mois} mois` }].sort(
          (a, b) => a.mois - b.mois,
        );

  return (
    <Carte className="space-y-3" data-testid="reglage-rappel">
      <h2 className="font-edition text-xl">Rappel programmé</h2>
      <p className="max-w-prose text-sm text-encre-douce" data-testid="phrase-rappel">
        {phrase}
      </p>

      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="bookId" value={bookId} />
        <label className="space-y-1">
          <span className="block text-sm font-medium">Me proposer une mise à jour</span>
          <select
            name="mois"
            defaultValue={mois === null ? "aucun" : String(mois)}
            data-testid="champ-rappel"
            className="rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
          >
            <option value="aucun">jamais</option>
            {rythmes.map((rythme) => (
              <option key={rythme.mois} value={String(rythme.mois)}>
                {rythme.libelle}
              </option>
            ))}
          </select>
        </label>
        <Bouton
          type="submit"
          variante="secondaire"
          disabled={enCours}
          data-testid="enregistrer-rappel"
        >
          {enCours ? "Enregistrement…" : "Enregistrer le rappel"}
        </Bouton>
        {etat?.message !== undefined && (
          <span className="text-sm text-succes" role="status" data-testid="message-rappel">
            {etat.message}
          </span>
        )}
        {etat?.erreur !== undefined && (
          <span className="text-sm text-danger" role="alert" data-testid="erreur-rappel">
            {etat.erreur}
          </span>
        )}
      </form>

      <p className="text-xs text-encre-douce">
        À l'échéance, le livre porte le badge « mise à jour disponible » en bibliothèque, avec le
        bouton du run adapté. Aucun run n'est lancé sans vous : une fenêtre de quota Claude Max
        dépensée sans demande est une fenêtre perdue pour le livre que vous écrivez ce jour-là.
      </p>
    </Carte>
  );
}

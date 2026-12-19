"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import { Bouton, Carte } from "@/components/ui";
import { POIDS_MAX_OCTETS, type Cotes } from "@/lib/couverture-console/controle-image";
import { deposerImage } from "./depot-actions";
import type { ResultatDepot } from "@/lib/couverture-console/depot";

const mo = (o: number): string => {
  const v = o / 1024 / 1024;
  return `${Number.isInteger(v) ? v : v.toFixed(1).replace(".", ",")} Mo`;
};

/** Bloc 2 : dépôt de l'image. Contrôlée, puis gardée sur ce PC (pas envoyée au livre). */
export function BlocDepot({ livre, cotes }: { livre: string; cotes: Cotes | null }): ReactNode {
  const [resultat, action, enCours] = useActionState<ResultatDepot | null, FormData>(
    deposerImage,
    null,
  );
  return (
    <Carte className="space-y-3" data-testid="bloc-depot">
      <h2 className="text-xl font-bold">2. Dépose l'image</h2>
      <p className="text-sm text-encre-douce">
        JPEG ou PNG, {mo(POIDS_MAX_OCTETS)} au plus.{" "}
        {cotes === null
          ? "Les proportions ne seront pas vérifiées (dimensions non mesurées)."
          : `Dimensions attendues : ${cotes.largeurPx} × ${cotes.hauteurPx} px, à 2 % près.`}
      </p>
      <form action={action} className="space-y-3">
        <input type="hidden" name="livre" value={livre} />
        <label className="block text-sm font-bold" htmlFor="image-couverture">
          Image de couverture
        </label>
        <input
          id="image-couverture"
          name="image"
          type="file"
          required
          accept="image/png,image/jpeg"
          data-testid="champ-image"
          className="block w-full text-base"
        />
        <Bouton type="submit" disabled={enCours} data-testid="deposer-image">
          {enCours ? "Contrôle en cours…" : "Contrôler et garder l'image"}
        </Bouton>
      </form>
      <div aria-live="polite">
        {resultat?.etat === "refusee" && (
          <p
            role="alert"
            data-testid="image-refusee"
            className="rounded-lg border-2 border-danger bg-danger-doux p-3 text-danger"
          >
            Image refusée. {resultat.raison}
          </p>
        )}
        {resultat?.etat === "gardee" && (
          <div
            data-testid="image-gardee"
            className="space-y-2 rounded-lg border-2 border-succes bg-succes-doux p-3"
          >
            <p className="font-bold">
              Image gardée sur ce PC. L'envoi au livre n'est pas encore branché.
            </p>
            <ul className="text-sm">
              <li>Format : {resultat.format === "png" ? "PNG" : "JPEG"}</li>
              <li>
                Dimensions : {resultat.largeurPx} × {resultat.hauteurPx} px
              </li>
              <li>Poids : {mo(resultat.poidsOctets)}</li>
              <li>
                {resultat.proportions === "fait"
                  ? "Proportions conformes à la demande (seul le rapport largeur / hauteur est contrôlé)"
                  : "Proportions : non fait"}
              </li>
            </ul>
          </div>
        )}
      </div>
    </Carte>
  );
}

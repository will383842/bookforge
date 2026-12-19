"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import { Carte } from "@/components/ui";

type Vue = "face" | "depliee";

/**
 * Bloc 3 : vues face et dépliée. L'image gardée est celle du full-wrap (dos et 4e compris) :
 * la vue dépliée la montre en entier ; la vue face montre la moitié droite, À TITRE
 * APPROXIMATIF (la tranche exacte n'est pas dans l'état du livre : « non mesuré »).
 */
export function BlocVues({
  livre,
  urlFace,
  imageGardee,
}: {
  livre: string;
  urlFace: string | null;
  imageGardee: { format: "png" | "jpeg" } | null;
}): ReactNode {
  const [vue, setVue] = useState<Vue>("face");
  const urlGardee = `/livre/${encodeURIComponent(livre)}/couverture/image-gardee`;
  return (
    <Carte className="space-y-3" data-testid="bloc-vues">
      <h2 className="text-xl font-bold">3. Vérifie la face et la couverture dépliée</h2>
      <div role="tablist" aria-label="Vue de la couverture" className="flex gap-2">
        {(["face", "depliee"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            id={`onglet-${v}`}
            aria-selected={vue === v}
            aria-controls="panneau-vue"
            data-testid={`vue-${v}`}
            onClick={() => setVue(v)}
            className="min-h-11 rounded-full border-2 border-encre px-4 text-sm font-bold aria-selected:bg-encre aria-selected:text-fond-carte"
          >
            {v === "face" ? "Face" : "Dépliée"}
          </button>
        ))}
      </div>
      <div id="panneau-vue" role="tabpanel" aria-labelledby={`onglet-${vue}`}>
        {vue === "face" &&
          (urlFace !== null ? (
            <img
              src={urlFace}
              alt="Face avant de la couverture"
              data-testid="image-face"
              className="max-h-[28rem] w-auto max-w-full rounded-lg border border-bord"
            />
          ) : imageGardee !== null ? (
            <div>
              <div className="aspect-[3/4] max-h-[28rem] w-72 max-w-full overflow-hidden rounded-lg border border-bord">
                <img
                  src={urlGardee}
                  alt="Moitié droite de l'image déposée, vue approximative de la face"
                  data-testid="image-face-approx"
                  className="h-full w-[200%] max-w-none object-cover object-right"
                />
              </div>
              <p className="mt-2 text-sm text-encre-douce">
                Aperçu approximatif : moitié droite de ton image. La tranche exacte n'est pas
                mesurée.
              </p>
            </div>
          ) : (
            <p className="text-encre-douce" data-testid="vue-vide">
              Pas encore d'image : dépose-la dans le bloc 2 pour la voir ici.
            </p>
          ))}
        {vue === "depliee" &&
          (imageGardee !== null ? (
            <img
              src={urlGardee}
              alt="Couverture dépliée : 4e, dos et face"
              data-testid="image-depliee"
              className="max-h-[28rem] w-auto max-w-full rounded-lg border border-bord"
            />
          ) : (
            <p className="text-encre-douce" data-testid="vue-vide">
              Pas encore d'image dépliée : dépose-la dans le bloc 2. Le dos et la tranche exacts
              sont « non mesurés » tant que le moteur ne les donne pas.
            </p>
          ))}
      </div>
    </Carte>
  );
}

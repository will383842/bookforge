"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import { Carte } from "@/components/ui";
import {
  choisirVues,
  styleFaceApprochee,
  type ImageGardeeVue,
  type VueImage,
} from "@/lib/couverture-console/vues";

type Vue = "face" | "depliee";

/**
 * Bloc 3 : vues face et dépliée. L'image DÉPOSÉE en dernier l'emporte dans les deux vues, et
 * la phrase sous les onglets dit laquelle est montrée. La vue face de l'image déposée montre
 * la moitié droite, À TITRE APPROXIMATIF (la tranche exacte n'est pas dans l'état du livre :
 * « non mesuré »). Une image illisible dit « lecture impossible » au lieu d'une icône brisée.
 */
export function BlocVues({
  livre,
  urlFace,
  imageGardee,
}: {
  livre: string;
  urlFace: string | null;
  imageGardee: ImageGardeeVue | null;
}): ReactNode {
  const [vue, setVue] = useState<Vue>("face");
  const choix = choisirVues({
    urlLivre: urlFace,
    gardee: imageGardee,
    urlGardee: `/livre/${encodeURIComponent(livre)}/couverture/image-gardee`,
  });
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
      {choix.legende !== null && (
        <p className="text-sm text-encre-douce" data-testid="legende-vues">
          {choix.legende}
        </p>
      )}
      <div id="panneau-vue" role="tabpanel" aria-labelledby={`onglet-${vue}`}>
        <ImageVue
          // Une nouvelle image remet l'état d'erreur à zéro.
          key={`${vue}-${imageUrl(vue === "face" ? choix.face : choix.depliee)}`}
          vue={vue === "face" ? choix.face : choix.depliee}
          nom={vue}
        />
      </div>
    </Carte>
  );
}

function imageUrl(v: VueImage): string {
  return v.genre === "aucune" ? "" : v.url;
}

function ImageVue({ vue, nom }: { vue: VueImage; nom: Vue }): ReactNode {
  const [illisible, setIllisible] = useState(false);
  if (vue.genre === "aucune") {
    return (
      <p className="text-encre-douce" data-testid="vue-vide">
        {nom === "face"
          ? "Pas encore d'image : dépose-la dans le bloc 2 pour la voir ici."
          : "Pas encore d'image dépliée : dépose-la dans le bloc 2. Le dos et la tranche exacts sont « non mesurés » tant que le moteur ne les donne pas."}
      </p>
    );
  }
  if (illisible) {
    return (
      <p role="alert" className="text-danger" data-testid="vue-illisible">
        Lecture impossible : cette image ne s'affiche pas. Redépose-la dans le bloc 2.
      </p>
    );
  }
  if (vue.genre === "deposee_moitie") {
    const style = styleFaceApprochee(vue);
    return (
      <div>
        <div
          data-testid="boite-face-approx"
          style={style.boite}
          className="max-h-[28rem] w-72 max-w-full overflow-hidden rounded-lg border border-bord"
        >
          <img
            src={vue.url}
            alt="Moitié droite de l'image déposée, vue approximative de la face"
            data-testid="image-face-approx"
            onError={() => setIllisible(true)}
            style={style.image}
            className="block h-full max-w-none object-cover"
          />
        </div>
        <p className="mt-2 text-sm text-encre-douce">
          Aperçu approximatif : moitié droite de ton image. La tranche exacte n'est pas mesurée.
        </p>
      </div>
    );
  }
  return (
    <img
      src={vue.url}
      alt={
        vue.genre === "livre"
          ? "Face avant de la couverture"
          : "Couverture dépliée : 4e, dos et face"
      }
      data-testid={vue.genre === "livre" ? "image-face" : "image-depliee"}
      onError={() => setIllisible(true)}
      className="max-h-[28rem] w-auto max-w-full rounded-lg border border-bord"
    />
  );
}

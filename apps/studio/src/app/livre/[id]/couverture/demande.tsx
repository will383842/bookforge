"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import { Bouton, Carte } from "@/components/ui";
import type { LectureDemande } from "@/lib/couverture-console/donnees";

/** Bloc 1 : la demande à copier pour ChatGPT, EXACTEMENT comme le moteur l'a écrite. */
export function BlocDemande({ demande }: { demande: LectureDemande }): ReactNode {
  const [etat, setEtat] = useState<"repos" | "copiee" | "echec">("repos");
  return (
    <Carte className="space-y-3" data-testid="bloc-demande">
      <h2 className="text-xl font-bold">1. Copie la demande pour ChatGPT</h2>
      {demande.statut === "absente" && (
        <p className="text-encre-douce">La demande n'est pas encore écrite. Reviens plus tard.</p>
      )}
      {demande.statut === "erreur" && (
        <p role="alert" className="text-danger">
          {demande.message}
        </p>
      )}
      {demande.statut === "ok" && (
        <>
          <p data-testid="cotes-demandees" className="text-sm">
            Dimensions demandées :{" "}
            <strong>
              {demande.cotes === null
                ? "non mesuré (lis-les dans la demande)"
                : `${demande.cotes.largeurPx} × ${demande.cotes.hauteurPx} px`}
            </strong>
          </p>
          {/* Texte seulement : jamais interprété comme du HTML. */}
          <pre
            tabIndex={0}
            aria-label="Texte de la demande"
            data-testid="texte-demande"
            className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-bord bg-fond-doux p-4 text-sm"
          >
            {demande.texte}
          </pre>
          <div className="flex flex-wrap items-center gap-3">
            <Bouton
              data-testid="copier-demande"
              onClick={() => {
                navigator.clipboard.writeText(demande.texte).then(
                  () => setEtat("copiee"),
                  () => setEtat("echec"),
                );
              }}
            >
              Copier la demande
            </Bouton>
            <span role="status" className="text-sm">
              {etat === "copiee" && "Demande copiée."}
              {etat === "echec" &&
                "La copie n'a pas marché : sélectionne le texte ci-dessus et copie-le à la main."}
            </span>
          </div>
        </>
      )}
    </Carte>
  );
}

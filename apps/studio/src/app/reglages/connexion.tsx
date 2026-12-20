"use client";
import { useState, useTransition, type ReactNode } from "react";
import { Carte } from "@/components/ui";
import { testerConnexion } from "@/lib/source/actions";
import {
  COMMANDE_CONNEXION,
  decrireConnexion,
  type DescriptionConnexion,
} from "@/lib/reglages-console/connexion";

const TON: Record<DescriptionConnexion["ton"], string> = {
  succes: "text-succes",
  alerte: "text-alerte",
  danger: "text-danger",
  neutre: "text-encre-douce",
};

export function CarteConnexion(): ReactNode {
  const [etat, setEtat] = useState<DescriptionConnexion>(decrireConnexion(null, Date.now()));
  const [attente, demarrer] = useTransition();
  return (
    <Carte survol="non" className="space-y-3">
      <h2 className="text-xl font-bold">Connexion à GitHub</h2>
      <p className="text-encre-douce">
        La clé n'est jamais saisie ici. Pour en enregistrer une, lance cette commande dans un
        terminal :
      </p>
      <code
        className="block break-words rounded bg-fond-doux px-3 py-2 text-sm"
        data-testid="commande-connexion"
      >
        {COMMANDE_CONNEXION}
      </code>
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={attente}
          onClick={() =>
            demarrer(async () => {
              try {
                setEtat(decrireConnexion(await testerConnexion(), Date.now()));
              } catch {
                setEtat({
                  ton: "danger",
                  texte: "Le test n'a pas pu se faire. Réessaie dans un instant.",
                });
              }
            })
          }
          className="rounded-lg border border-bord bg-fond-carte px-5 py-2 font-medium disabled:opacity-60"
        >
          {attente ? "Test en cours…" : "Tester"}
        </button>
        <p role="status" data-testid="etat-connexion" className={`text-sm ${TON[etat.ton]}`}>
          {etat.texte}
        </p>
      </div>
    </Carte>
  );
}

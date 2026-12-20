import type { ReactNode } from "react";
import { Carte } from "@/components/ui";
import { AJOUT_LIVRE_MODELE_DISPONIBLE, STYLES_PRESENTES } from "@/lib/styles-presentation";

export const dynamic = "force-static";

/** STYLES D'ÉCRITURE : des cartes, chacune avec un exemple court écrit pour l'outil. */
export default function Styles(): ReactNode {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="font-edition text-3xl font-semibold tracking-tight">Styles d'écriture</h1>
        <p className="max-w-prose text-encre-douce">
          Le style règle le ton du livre. Les noms ne servent qu'à te repérer : ils ne sont jamais
          cités dans le livre. Les exemples ci-dessous sont écrits pour l'outil, ce ne sont pas des
          extraits de livres.
        </p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2" data-testid="cartes-styles">
        {STYLES_PRESENTES.map((s) => (
          <li key={s.cle}>
            <Carte survol="non" className="h-full space-y-3">
              <h2 className="text-lg font-bold">{s.nom}</h2>
              <p className="text-encre-douce">{s.description}</p>
              <figure className="space-y-1">
                <figcaption className="text-sm font-medium">Exemple écrit pour l'outil</figcaption>
                <blockquote className="border-l-2 border-bord pl-3 text-encre">
                  {s.exemple}
                </blockquote>
              </figure>
            </Carte>
          </li>
        ))}
      </ul>
      {AJOUT_LIVRE_MODELE_DISPONIBLE && <p>Ajouter un livre modèle</p>}
    </div>
  );
}

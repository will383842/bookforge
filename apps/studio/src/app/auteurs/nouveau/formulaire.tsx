"use client";

import type { ReactNode } from "react";
import { useActionState, useState } from "react";
import { Bouton, Carte } from "@/components/ui";
import { creerNouvelAuteur, type EtatCreation } from "../actions";

export function FormulaireNouveau(): ReactNode {
  const [etat, action, enCours] = useActionState<EtatCreation, FormData>(creerNouvelAuteur, {});
  const [nom, setNom] = useState("");
  return (
    <Carte>
      <form action={action} className="space-y-4">
        <label className="block space-y-1">
          <span className="font-medium">Nom sur les livres</span>
          <span className="block text-sm text-encre-douce">
            Identique partout : couverture, livre, Amazon.
          </span>
          <input
            name="nom"
            type="text"
            value={nom}
            onChange={(e) => setNom(e.target.value)}
            maxLength={120}
            required
            autoComplete="off"
            className="mt-1 w-full rounded-lg border border-bord bg-fond-carte px-3 py-2 text-base"
          />
        </label>
        {etat.erreur !== undefined && (
          <p role="alert" className="text-sm font-medium text-danger">
            {etat.erreur}
          </p>
        )}
        <Bouton type="submit" disabled={enCours}>
          {enCours ? "Création…" : "Ajouter cet auteur"}
        </Bouton>
      </form>
    </Carte>
  );
}

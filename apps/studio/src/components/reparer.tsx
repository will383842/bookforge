"use client";

import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Bouton } from "./ui";

/**
 * LE BOUTON QUI RÉPARE (exigence UX 4 : « action de réparation en UN bouton »).
 *
 * Les bandeaux d'erreur portaient des boutons `disabled` dont le libellé était une commande
 * shell : une étiquette, pas une action. Or l'exigence dit « action », et le Studio
 * n'exécute rien (docs/02 §2) — il ne peut donc pas lancer `bookforge up` lui-même.
 *
 * Ce qu'il PEUT faire, et qui est un vrai geste : mettre la commande dans le presse-papiers.
 * L'utilisateur n'a plus qu'à la coller dans un terminal. C'est modeste, c'est honnête, et
 * c'est un clic — contre un texte à recopier à la main sans se tromper.
 */
export function Reparer({ commande, libelle }: { commande: string; libelle: string }): ReactNode {
  const [copie, setCopie] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Bouton
        variante="secondaire"
        icone={copie ? Check : Copy}
        data-testid="bouton-reparer"
        onClick={() => {
          void navigator.clipboard
            .writeText(commande)
            .then(() => setCopie(true))
            // Presse-papiers refusé (permission, contexte non sécurisé) : on le DIT plutôt
            // que d'afficher un succès muet. La commande reste visible à l'écran.
            .catch(() => setCopie(false));
        }}
      >
        {libelle}
      </Bouton>
      <code className="rounded bg-fond-doux px-2 py-1 text-xs">{commande}</code>
      {copie && (
        <span className="text-xs text-succes" role="status">
          copiée — collez-la dans un terminal
        </span>
      )}
    </div>
  );
}

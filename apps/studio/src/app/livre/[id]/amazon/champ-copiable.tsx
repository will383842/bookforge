"use client";

import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Bouton } from "@/components/ui";

/**
 * Copie un texte TEL QUEL dans le presse-papiers. Si le navigateur refuse (page non sûre,
 * droit refusé), le texte reste affiché et sélectionnable : la phrase le dit.
 */
async function copier(texte: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texte);
    return true;
  } catch {
    try {
      const zone = document.createElement("textarea");
      zone.value = texte;
      zone.setAttribute("readonly", "");
      zone.style.position = "fixed";
      zone.style.opacity = "0";
      document.body.appendChild(zone);
      zone.select();
      const ok = document.execCommand("copy");
      zone.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function BoutonCopier({
  texte,
  nom,
  testid,
  desactive = false,
}: {
  texte: string;
  /** Ce qui est copié, pour le nom accessible : « Copier : Titre ». */
  nom: string;
  testid?: string;
  /** Donnée ancienne : la copie est refusée (la raison est écrite plus haut sur la page). */
  desactive?: boolean;
}): ReactNode {
  const [etat, setEtat] = useState<"repos" | "copie" | "echec">("repos");
  return (
    <span className="flex flex-col items-start gap-1">
      <Bouton
        variante="secondaire"
        taille="petit"
        icone={etat === "copie" ? Check : Copy}
        aria-label={`Copier : ${nom}`}
        data-testid={testid}
        disabled={desactive}
        onClick={() => {
          void copier(texte).then((ok) => {
            setEtat(ok ? "copie" : "echec");
            setTimeout(() => setEtat("repos"), 4000);
          });
        }}
      >
        {etat === "copie" ? "Copié" : "Copier"}
      </Bouton>
      <span role="status" aria-live="polite" className="text-sm text-encre-douce">
        {etat === "echec" ? "Copie impossible : sélectionne le texte et copie-le à la main." : ""}
      </span>
    </span>
  );
}

"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Carte } from "@/components/ui";
import {
  DECLARATIONS,
  ecrireCoches,
  lireCoches,
  type CleDeclaration,
  type Coches,
} from "@/lib/amazon-console/declarations";

const VIDE: Coches = { ia: false, exclusivite: false, epreuve: false };

function stockage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Trois décisions que Will prend seul. Rien n'est coché d'avance : l'état de départ est
 * « non coché », et la lecture du navigateur ne vient qu'après l'affichage (pas de
 * différence entre le serveur et le navigateur).
 */
export function DeclarationsCoches({
  livre,
  langue,
}: {
  livre: string;
  langue: string;
}): ReactNode {
  const [coches, setCoches] = useState<Coches>(VIDE);
  const [lu, setLu] = useState(false);

  useEffect(() => {
    setCoches(lireCoches(stockage(), livre, langue));
    setLu(true);
  }, [livre, langue]);

  function changer(cle: CleDeclaration, valeur: boolean): void {
    const suivant = { ...coches, [cle]: valeur };
    setCoches(suivant);
    ecrireCoches(stockage(), livre, langue, suivant);
  }

  return (
    <div className="space-y-4" data-testid="declarations">
      {DECLARATIONS.map((d) => (
        <Carte key={d.cle} className="space-y-3">
          <h3 className="text-lg font-bold">{d.titre}</h3>
          <p className="max-w-prose text-base text-encre-douce">{d.explication}</p>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 font-medium">
            <input
              type="checkbox"
              className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]"
              checked={coches[d.cle]}
              disabled={!lu}
              data-testid={`coche-${d.cle}`}
              onChange={(e) => changer(d.cle, e.target.checked)}
            />
            <span>{d.coche}</span>
          </label>
        </Carte>
      ))}
      <p className="text-sm text-encre-douce">
        Ces coches restent sur cet ordinateur. Elles te servent de rappel : elles ne changent rien
        pour le moteur.
      </p>
    </div>
  );
}

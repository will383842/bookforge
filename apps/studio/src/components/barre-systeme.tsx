import type { ReactNode } from "react";
import { Badge } from "./ui";
import { chargerEtatSysteme } from "@/lib/donnees";

/**
 * La barre système (docs/14 §2) : « état Claude Max, docker, disque, dernière sauvegarde
 * — VERT = INVISIBLE, problème = bandeau clair avec le bouton qui répare ».
 *
 * Le parti pris du document est tenu à la lettre : quand tout va bien, cette barre ne
 * dit presque rien. Une rangée de pastilles vertes permanentes est du bruit qui finit
 * par ne plus être lu — et le jour où l'une passe au rouge, personne ne le voit.
 */
export async function BarreSysteme(): Promise<ReactNode> {
  const etat = await chargerEtatSysteme();

  if (!etat.base) {
    return (
      <Badge ton="danger" data-testid="systeme-probleme">
        Base de données injoignable
      </Badge>
    );
  }

  return (
    <div className="flex items-center gap-3 text-sm text-encre-douce" data-testid="systeme-ok">
      <span>
        {etat.livres} livre{etat.livres > 1 ? "s" : ""}
      </span>
      {etat.dernierRun !== null && (
        <Badge ton={etat.dernierRun.status === "running" ? "accent" : "neutre"}>
          dernier run : {etat.dernierRun.status}
        </Badge>
      )}
    </div>
  );
}

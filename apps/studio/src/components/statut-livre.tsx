import type { ReactNode } from "react";
import { Badge, type TonBadge } from "./ui";
import type { StatutLivre } from "@/lib/donnees";

/**
 * Le badge de statut d'un livre (docs/14 §2 : « en génération 42 % · en pause quota,
 * reprise 14:30 · à valider · prêt · publié »).
 *
 * Le libellé DIT ce qui se passe, avec son chiffre quand il en existe un. « En cours »
 * sans progression, ou « en pause » sans heure de reprise, laisserait l'utilisateur
 * devant une attente sans fin annoncée — exactement ce que docs/14 §3.2 interdit.
 */
export function StatutLivreBadge({ statut }: { statut: StatutLivre }): ReactNode {
  const { ton, texte } = decrire(statut);
  return (
    <Badge ton={ton} data-testid={`statut-${statut.kind}`}>
      {statut.kind === "generation" && (
        <span aria-hidden className="en-cours inline-block h-2 w-2 rounded-full bg-accent" />
      )}
      {texte}
    </Badge>
  );
}

export function decrire(statut: StatutLivre): { ton: TonBadge; texte: string } {
  switch (statut.kind) {
    case "generation":
      return {
        ton: "accent",
        texte: `En génération — ${Math.round(statut.progression * 100)} % (${statut.etape})`,
      };
    case "pause-quota":
      return {
        ton: "alerte",
        texte:
          statut.reprise === null
            ? "En pause quota — reprise automatique"
            : `En pause quota — reprise ~${statut.reprise.toLocaleTimeString("fr-FR", {
                hour: "2-digit",
                minute: "2-digit",
              })}`,
      };
    case "pause-utilisateur":
      return { ton: "alerte", texte: "En pause — reprise au clic" };
    case "a-valider":
      return { ton: "accent", texte: "À valider" };
    case "pret":
      return { ton: "succes", texte: "Prêt à publier" };
    case "publie":
      return { ton: "succes", texte: "Publié" };
    case "echec":
      return { ton: "danger", texte: `Échec — ${statut.message.slice(0, 80)}` };
    case "brouillon":
    default:
      return { ton: "neutre", texte: "Brouillon" };
  }
}

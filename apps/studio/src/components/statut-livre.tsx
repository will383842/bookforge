import type { ReactNode } from "react";
import {
  AlertTriangle,
  BookCheck,
  CheckCircle2,
  Eye,
  FileText,
  Gavel,
  Hourglass,
  Loader2,
  PauseCircle,
  type LucideIcon,
} from "lucide-react";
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
    <Badge
      ton={ton}
      icone={ICONE_PAR_STATUT[statut.kind]}
      className={statut.kind === "generation" ? "[&>svg]:animate-spin" : undefined}
      data-testid={`statut-${statut.kind}`}
    >
      {texte}
    </Badge>
  );
}

/**
 * Une icône par statut. Sept états se distinguaient par cinq teintes de badge — deux paires
 * partageaient donc leur couleur, et « en pause quota » se lisait comme « en pause
 * utilisateur ». Ce sont pourtant deux situations opposées : l'une se résout toute seule,
 * l'autre attend un clic. La forme sépare ce que la couleur confondait.
 */
const ICONE_PAR_STATUT: Record<StatutLivre["kind"], LucideIcon> = {
  generation: Loader2,
  "pause-quota": Hourglass,
  "pause-utilisateur": PauseCircle,
  arbitrage: Gavel,
  "a-valider": Eye,
  pret: CheckCircle2,
  publie: BookCheck,
  echec: AlertTriangle,
  brouillon: FileText,
};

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
    case "arbitrage":
      // Un verdict à trancher, pas un livre à valider : le geste n'est pas le même, et
      // « à valider » enverrait l'auteur sur le point de contrôle plutôt que sur Qualité.
      return { ton: "alerte", texte: "Arbitrage requis — un verdict à trancher" };
    case "a-valider":
      // Le libellé DIT que le travail est fini et que l'attente est du côté de l'auteur.
      // « À valider » seul laissait croire à une étape parmi d'autres ; c'est la dernière.
      return { ton: "accent", texte: "Terminé — à valider" };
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

/**
 * Le dépôt d'une image de couverture, sans Next ni disque : les dépendances sont passées en
 * argument pour que chaque garde ait son test. L'action serveur (`depot-actions.ts`) ne fait
 * que brancher les vraies lectures.
 *
 * Gardes, dans l'ordre : identifiant → livre lu avec succès → TAILLE annoncée (avant toute
 * lecture du fichier) → contrôle de l'image → écriture. Un livre inconnu ou illisible refuse
 * le dépôt : on n'écrit jamais pour un livre qu'on n'a pas pu lire.
 */
import { identifiantSchema } from "@bookforge/shared";
import { controlerImage, POIDS_MAX_OCTETS, type Cotes } from "./controle-image";
import { estAncienLivre } from "./origine";

export type ResultatDepot =
  | { etat: "refusee"; raison: string }
  | {
      etat: "gardee";
      format: "png" | "jpeg";
      largeurPx: number;
      hauteurPx: number;
      poidsOctets: number;
      proportions: "fait" | "non fait";
    };

export type LectureLivreDepot =
  { statut: "ok"; cotes: Cotes | null } | { statut: "introuvable" } | { statut: "illisible" };

export interface DependancesDepot {
  lireLivre(livre: string): Promise<LectureLivreDepot>;
  garder(livre: string, octets: Uint8Array, format: "png" | "jpeg"): Promise<void>;
}

interface FichierDepose {
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

const refus = (raison: string): ResultatDepot => ({ etat: "refusee", raison });

function estFichier(x: unknown): x is FichierDepose {
  return (
    typeof x === "object" &&
    x !== null &&
    typeof (x as FichierDepose).size === "number" &&
    typeof (x as FichierDepose).arrayBuffer === "function"
  );
}

export async function traiterDepot(
  livreBrut: unknown,
  fichier: unknown,
  deps: DependancesDepot,
): Promise<ResultatDepot> {
  const livre = identifiantSchema.safeParse(livreBrut);
  if (!livre.success || estAncienLivre(livre.data)) {
    return refus("Livre introuvable : recharge la page.");
  }
  if (!estFichier(fichier)) return refus("Choisis une image à déposer.");

  const lecture = await deps.lireLivre(livre.data);
  if (lecture.statut === "introuvable") return refus("Ce livre n'existe pas : recharge la page.");
  if (lecture.statut === "illisible") {
    return refus(
      "Le livre n'est pas lisible pour le moment : l'image n'est pas gardée. Réessaie plus tard.",
    );
  }

  // La taille annoncée est contrôlée AVANT de lire le fichier en mémoire.
  if (fichier.size > POIDS_MAX_OCTETS) {
    const mo = (o: number): string => `${(o / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
    return refus(
      `Image trop lourde : ${mo(fichier.size)}, maximum ${mo(POIDS_MAX_OCTETS)}. Réenregistre-la en moins lourd.`,
    );
  }
  const octets = new Uint8Array(await fichier.arrayBuffer());

  const verdict = controlerImage(octets, lecture.cotes);
  if (!verdict.accepte) return refus(verdict.raison);
  try {
    await deps.garder(livre.data, octets, verdict.format);
  } catch {
    return refus("L'image n'a pas pu être gardée sur ce PC. Réessaie.");
  }
  return {
    etat: "gardee",
    format: verdict.format,
    largeurPx: verdict.largeurPx,
    hauteurPx: verdict.hauteurPx,
    poidsOctets: verdict.poidsOctets,
    proportions: verdict.proportions,
  };
}

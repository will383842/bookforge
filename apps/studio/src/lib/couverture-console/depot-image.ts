/**
 * L'image de couverture déposée est GARDÉE SUR CE PC par `depot-local` (tâche 3.8g, point 5).
 * Son envoi au livre sur GitHub n'est PAS fait ici (il demande un droit d'écriture sur le code).
 * Une seule image par livre : une nouvelle remplace l'ancienne, même d'un autre format.
 */
import { ecrireOctets, lireOctets, supprimerOctets } from "../depot-local";

const SOUS_DOSSIER = "couvertures";
const EXTENSIONS = { png: ".png", jpeg: ".jpg" } as const;
type Format = keyof typeof EXTENSIONS;

export async function garderImage(
  livre: string,
  octets: Uint8Array,
  format: Format,
): Promise<void> {
  await ecrireOctets(SOUS_DOSSIER, livre, EXTENSIONS[format], octets);
  const autre: Format = format === "png" ? "jpeg" : "png";
  await supprimerOctets(SOUS_DOSSIER, livre, EXTENSIONS[autre]);
}

export async function lireImageGardee(
  livre: string,
): Promise<{ octets: Buffer; format: Format } | null> {
  try {
    for (const format of ["png", "jpeg"] as const) {
      const octets = await lireOctets(SOUS_DOSSIER, livre, EXTENSIONS[format]);
      if (octets !== null) return { octets, format };
    }
  } catch {
    return null; // identifiant douteux
  }
  return null;
}

export async function oublierImageGardee(livre: string): Promise<void> {
  for (const format of ["png", "jpeg"] as const) {
    await supprimerOctets(SOUS_DOSSIER, livre, EXTENSIONS[format]);
  }
}

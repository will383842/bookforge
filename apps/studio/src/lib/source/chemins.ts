/**
 * LES CHEMINS (règle 18). Le navigateur n'envoie JAMAIS un chemin : `livre`, `nature`,
 * `cle`. Le serveur cherche le chemin dans l'état validé, puis exige pour CHAQUE segment
 * une forme stricte. `cheminRelatifSchema` laisse passer `\`, `%2e`, `?`, `#` et `:`.
 */
import type { EtatLivre } from "@bookforge/shared";
import type { RefContenu } from "./types";

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;
const LIVRE = /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/;

export const NATURES = [
  "chapitre",
  "partie",
  "schema",
  "couverture",
  "fiche",
  "demande_image",
  "publie",
] as const;

export function livreValide(livre: unknown): livre is string {
  return typeof livre === "string" && LIVRE.test(livre);
}

/** Chemin strict : segments séparés par `/` seul, sans `..`, `.git`, ni caractère spécial. */
export function cheminSur(chemin: string): string[] | null {
  if (chemin.length === 0 || chemin.length > 300) return null;
  const segments = chemin.split("/");
  for (const s of segments) {
    if (!SEGMENT.test(s)) return null;
    if (s.endsWith(".") || s.toLowerCase() === ".git" || /^\.+$/.test(s)) return null;
  }
  return segments;
}

/** Encode chaque segment (jamais le chemin entier) pour l'URL de l'API. */
export function encoderChemin(segments: readonly string[]): string {
  return segments.map((s) => encodeURIComponent(s)).join("/");
}

export interface Cible {
  chemin: string;
  segments: string[];
  /** Empreinte SHA-256 attendue du contenu, si l'état en porte une. */
  empreinte: string | null;
  /** Vrai pour une pièce de Release (PDF, EPUB). */
  release: boolean;
}

/**
 * Cherche le chemin dans l'état VALIDÉ. `null` : référence inconnue ou chemin refusé.
 * Aucune lecture n'a lieu avant ce contrôle.
 */
export function resoudreCible(etat: EtatLivre, ref: RefContenu): Cible | null {
  if (typeof ref !== "object" || ref === null || !NATURES.includes(ref.nature)) return null;
  if (typeof ref.cle !== "string" || ref.cle.length > 100) return null;
  let chemin: string | null = null;
  let empreinte: string | null = null;
  let release = false;
  switch (ref.nature) {
    case "chapitre": {
      const c = etat.chapitres.find((x) => String(x.numero) === ref.cle);
      chemin = c?.chemin ?? null;
      empreinte = c?.empreinte ?? null;
      break;
    }
    case "partie": {
      const p = etat.accordAttendu?.parties.find((x) => x.cle === ref.cle);
      chemin = p?.chemin ?? null;
      empreinte = p?.empreinte ?? null;
      break;
    }
    case "schema": {
      const s = etat.schemas.find((x) => x.id === ref.cle);
      chemin = s?.chemin ?? null;
      empreinte = s?.empreinte ?? null;
      break;
    }
    case "couverture":
      chemin = etat.couverture;
      break;
    case "fiche":
      chemin =
        ref.cle === "amazon"
          ? etat.ficheAmazon
          : (etat.langues.find((l) => l.code === ref.cle)?.ficheAmazon ?? null);
      break;
    case "demande_image":
      chemin = etat.demandeImage;
      break;
    case "publie": {
      const f = etat.fichiersPublies.find((x) => x.nom === ref.cle);
      chemin = f?.chemin ?? null;
      // L'empreinte des fichiers publiés arrive avec le contrat de 3.8a (tolérée absente).
      const e = (f as { empreinte?: string } | undefined)?.empreinte;
      empreinte = typeof e === "string" ? e : null;
      release = true;
      break;
    }
  }
  if (chemin === null) return null;
  const segments = cheminSur(chemin);
  if (segments === null) return null;
  return { chemin, segments, empreinte, release };
}

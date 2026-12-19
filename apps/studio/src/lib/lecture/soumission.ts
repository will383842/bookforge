/**
 * Prépare la commande (validée par `commandeSchema`) puis la remet à `envoyer`. Pure et
 * testable : l'action serveur ne fait que lui passer `envoyerCommande`. C'est le SERVEUR qui
 * construit la commande, le navigateur n'en forge jamais une.
 */
import type { ResultatEnvoi } from "../source/types";
import { analyserSource } from "./correspondance";
import {
  preparerCommentaire,
  preparerRefaire,
  preparerRemplacement,
  type Preparation,
} from "./commandes";

export type Demande =
  | {
      mode: "commenter";
      id: string;
      livre: string;
      numero: number;
      empreinte: string;
      selection: string;
      commentaire: string;
    }
  | {
      mode: "remplacer";
      id: string;
      livre: string;
      numero: number;
      empreinte: string;
      avant: string;
      apres: string;
    }
  | {
      mode: "refaire";
      id: string;
      livre: string;
      numero: number;
      empreinte: string;
      remarque: string;
    };

/** Relit le chapitre côté serveur (texte source et empreinte), ou rend `null` s'il est illisible. */
export type RelireChapitre = (
  livre: string,
  numero: number,
) => Promise<{ texte: string; empreinte: string } | null>;

export const PHRASE_PERIMEE = "Le texte a changé depuis ta lecture : relis-le puis recommence.";

export type Soumission =
  { etape: "invalide"; raison: string } | { etape: "envoi"; resultat: ResultatEnvoi };

const chaine = (v: unknown, max = 100_000): v is string => typeof v === "string" && v.length <= max;

/**
 * Prépare la commande (validée par `commandeSchema`) puis l'envoie par `envoyerCommande` :
 * c'est le SERVEUR qui construit la commande, le navigateur n'en forge jamais une.
 * Le validateur de zod vit ici, hors du bundle du navigateur (le paquet partagé lit le disque).
 */
export async function soumettre(
  demande: Demande,
  envoyer: (commande: unknown) => Promise<ResultatEnvoi>,
  relire: RelireChapitre,
): Promise<Soumission> {
  const d = (demande ?? {}) as Record<string, unknown>;
  if (
    typeof d !== "object" ||
    !chaine(d.id, 100) ||
    !chaine(d.livre, 100) ||
    typeof d.numero !== "number" ||
    !chaine(d.empreinte, 100)
  ) {
    return { etape: "invalide", raison: "Demande invalide." };
  }
  const base = { id: d.id, livre: d.livre, numero: d.numero, empreinte: d.empreinte };
  const valide =
    (d.mode === "commenter" && chaine(d.selection) && chaine(d.commentaire)) ||
    (d.mode === "remplacer" && chaine(d.avant) && chaine(d.apres)) ||
    (d.mode === "refaire" && chaine(d.remarque));
  if (!valide) return { etape: "invalide", raison: "Demande invalide." };

  // Le texte vient du serveur : celui du navigateur n'est jamais cru (point 8).
  const lu = await relire(base.livre, base.numero).catch(() => null);
  if (lu === null) {
    return {
      etape: "invalide",
      raison: "Ce chapitre ne peut pas être relu pour le moment. Réessaie plus tard.",
    };
  }
  if (lu.empreinte !== base.empreinte) return { etape: "invalide", raison: PHRASE_PERIMEE };
  const analyse = analyserSource(lu.texte);

  let prep: Preparation;
  if (d.mode === "commenter") {
    prep = preparerCommentaire({
      ...base,
      texte: lu.texte,
      analyse,
      selection: String(d.selection),
      commentaire: String(d.commentaire),
    });
  } else if (d.mode === "remplacer") {
    prep = preparerRemplacement({
      ...base,
      texte: lu.texte,
      analyse,
      avant: String(d.avant),
      apres: String(d.apres),
    });
  } else {
    prep = preparerRefaire({ ...base, remarque: String(d.remarque) });
  }
  if (!prep.ok) return { etape: "invalide", raison: prep.raison };
  return { etape: "envoi", resultat: await envoyer(prep.commande) };
}

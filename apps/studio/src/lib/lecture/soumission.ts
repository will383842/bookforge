/**
 * Prépare la commande (validée par `commandeSchema`) puis la remet à `envoyer`. Pure et
 * testable : l'action serveur ne fait que lui passer `envoyerCommande`. C'est le SERVEUR qui
 * construit la commande, le navigateur n'en forge jamais une.
 */
import type { ResultatEnvoi } from "../source/types";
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
      texte: string;
      selection: string;
      commentaire: string;
    }
  | {
      mode: "remplacer";
      id: string;
      livre: string;
      numero: number;
      empreinte: string;
      texte: string;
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
  let prep: Preparation;
  if (d.mode === "commenter" && chaine(d.texte) && chaine(d.selection) && chaine(d.commentaire)) {
    prep = preparerCommentaire({
      ...base,
      texte: d.texte,
      selection: d.selection,
      commentaire: d.commentaire,
    });
  } else if (d.mode === "remplacer" && chaine(d.texte) && chaine(d.avant) && chaine(d.apres)) {
    prep = preparerRemplacement({ ...base, texte: d.texte, avant: d.avant, apres: d.apres });
  } else if (d.mode === "refaire" && chaine(d.remarque)) {
    prep = preparerRefaire({ ...base, remarque: d.remarque });
  } else {
    return { etape: "invalide", raison: "Demande invalide." };
  }
  if (!prep.ok) return { etape: "invalide", raison: prep.raison };
  return { etape: "envoi", resultat: await envoyer(prep.commande) };
}

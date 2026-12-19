"use server";
import "server-only";
import { identifiantSchema } from "@bookforge/shared";
import {
  preparerCommentaire,
  preparerRefaire,
  preparerRemplacement,
  type Preparation,
} from "@/lib/lecture/commandes";
import { issueCommande, type Issue } from "@/lib/lecture/issue";
import { envoyerCommande } from "@/lib/source/actions";
import type { ResultatEnvoi } from "@/lib/source/types";
import { identifiantCommande, source } from "@/lib/source";

/** Un identifiant NEUF par intention, créé par le serveur (règle 9) : l'écran le garde tant que l'intention dure. */
export async function nouvelleIntention(): Promise<string> {
  return identifiantCommande();
}

export type IssueLue = (Issue & { lueLe: string }) | { statut: "illisible"; message: string };

/** Relit l'état du livre et dit ce qu'est devenue la commande. Jamais un « c'est fait » deviné. */
export async function lireIssue(livre: unknown, id: unknown): Promise<IssueLue> {
  const l = identifiantSchema.safeParse(livre);
  const c = identifiantSchema.safeParse(id);
  if (!l.success || !c.success) return { statut: "illisible", message: "Demande invalide." };
  const r = await source().lireLivre(l.data);
  if (!r.ok) return { statut: "illisible", message: r.message };
  return { ...issueCommande(r.valeur, c.data), lueLe: r.lueLe };
}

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
export async function soumettre(demande: Demande): Promise<Soumission> {
  const d = demande as Record<string, unknown>;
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
  return { etape: "envoi", resultat: await envoyerCommande(prep.commande) };
}

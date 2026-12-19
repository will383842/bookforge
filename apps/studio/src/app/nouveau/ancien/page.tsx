import { redirect } from "next/navigation";

/**
 * L'ancien formulaire de lancement est FERMÉ (3.8k, D-178) : on va à l'assistant de `/nouveau`.
 * Il ne lisait que des réglages ; la création du livre et la commande `start-run`, elles,
 * sont refusées côté serveur (`creerLivre`).
 */
export default function AncienFormulaireFerme(): never {
  redirect("/nouveau");
}

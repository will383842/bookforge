import type { ReactNode } from "react";
import { BandeauErreur, EtatVide } from "@/components/ui";
import { sourceConsole } from "@/lib/livres/serveur";
import { MESSAGES } from "@/lib/source/types";
import { livreValide } from "@/lib/source/chemins";
import { VueLangues } from "./vue-langues";

export const dynamic = "force-dynamic";

/**
 * ONGLET LANGUES (tâche 3.8j). Lecture côté serveur par `SourceLivres` ; aucune erreur
 * brute n'atteint l'écran, seulement les phrases fermées de `MESSAGES`.
 */
export default async function OngletLangues({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  // Un ancien livre (base locale) n'a pas de langues ici : il garde ses écrans actuels.
  if (!livreValide(id)) {
    return (
      <EtatVide
        titre="Pas de langues pour ce livre"
        explication="Les langues se gèrent sur les nouveaux livres. Ce livre garde ses écrans actuels."
      />
    );
  }
  const r = await sourceConsole().lireLivre(id);
  if (!r.ok) {
    return r.code === "introuvable" ? (
      <EtatVide
        titre="Livre introuvable"
        explication="Ce livre n'existe pas ou n'est pas encore publié pour la lecture."
      />
    ) : (
      <BandeauErreur
        cause={MESSAGES[r.code]}
        reparation="Rien n'est perdu. Recharge la page dans un moment."
        action={
          <a
            href={`/livre/${id}/langues`}
            className="inline-flex min-h-12 items-center rounded-full border-2 border-encre px-5 font-bold"
          >
            Réessayer
          </a>
        }
      />
    );
  }
  return (
    <VueLangues
      etat={r.valeur}
      lueLe={r.lueLe}
      ancienne={r.depuisCache || r.alerte === "hors_ligne"}
      horsLigne={r.alerte === "hors_ligne"}
    />
  );
}

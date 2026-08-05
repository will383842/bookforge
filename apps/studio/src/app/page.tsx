import type { ReactNode } from "react";
import Link from "next/link";
import { Bouton, Carte, EtatVide, BandeauErreur, Progression } from "@/components/ui";
import { StatutLivreBadge } from "@/components/statut-livre";
import { listerLivres, type CarteLivre } from "@/lib/donnees";

export const dynamic = "force-dynamic";

/**
 * LA BIBLIOTHÈQUE (docs/14 §2) — l'accueil : « grille de couvertures avec statut
 * vivant ». Premier lancement = un écran qui explique en trois cartes.
 *
 * La page est un composant SERVEUR : elle lit la base et rend du HTML. Rien à
 * hydrater, rien à charger après coup — l'exigence UX 2 (« aucune opération > 2 s sans
 * indicateur ») se tient d'abord en ne faisant pas attendre.
 */
export default async function Bibliotheque(): Promise<ReactNode> {
  let livres: CarteLivre[];
  try {
    livres = await listerLivres();
  } catch {
    // Exigence UX 4 : cause en français simple + action de réparation en UN bouton.
    return (
      <BandeauErreur
        cause="La base de données ne répond pas."
        reparation="Les services Docker sont probablement arrêtés. `bookforge up` les relance et recrée ce qui manque."
        action={
          <Bouton variante="secondaire" disabled>
            Lancer « bookforge up » dans un terminal
          </Bouton>
        }
      />
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-edition text-3xl font-semibold tracking-tight">Bibliothèque</h1>
          <p className="mt-1 text-encre-douce">
            {livres.length === 0
              ? "Aucun livre pour l'instant."
              : `${livres.length} livre${livres.length > 1 ? "s" : ""} dans l'atelier.`}
          </p>
        </div>
        <Link href="/nouveau" data-testid="lien-nouveau-livre">
          <Bouton>Nouveau livre</Bouton>
        </Link>
      </div>

      {livres.length === 0 ? <PremierLancement /> : <Grille livres={livres} />}
    </div>
  );
}

/** Le premier lancement : trois cartes qui expliquent, pas un vide (docs/14 §1). */
function PremierLancement(): ReactNode {
  const etapes = [
    {
      titre: "1 — Vous collez un titre",
      texte:
        "Trois questions, soixante secondes. Les choix ont des défauts intelligents : vous pouvez tout garder.",
    },
    {
      titre: "2 — L'usine écrit et juge",
      texte:
        "Recherche, plan, chapitres, Tribunal de vingt-deux juges, visuels, couverture, fabrication. Vous suivez la timeline, ou vous fermez l'app.",
    },
    {
      titre: "3 — Vous validez",
      texte:
        "Une lecture guidée de trente minutes : l'essentiel du livre, les faits critiques, la couverture en situation. Puis le kit KDP s'ouvre.",
    },
  ];
  return (
    <div className="space-y-6" data-testid="premier-lancement">
      <div className="grid gap-4 md:grid-cols-3">
        {etapes.map((etape) => (
          <Carte key={etape.titre} className="space-y-2">
            <h2 className="font-edition text-lg">{etape.titre}</h2>
            <p className="text-sm text-encre-douce">{etape.texte}</p>
          </Carte>
        ))}
      </div>
      <EtatVide
        titre="Commencez par un titre"
        explication="C'est la seule chose obligatoire. Tout le reste a un défaut raisonnable que vous pourrez changer plus tard."
        action={
          <Link href="/nouveau">
            <Bouton>Créer mon premier livre</Bouton>
          </Link>
        }
      />
    </div>
  );
}

function Grille({ livres }: { livres: CarteLivre[] }): ReactNode {
  return (
    <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" data-testid="grille-livres">
      {livres.map((livre) => (
        <li key={livre.id}>
          <Link href={`/livre/${livre.id}`} className="block h-full">
            <Carte className="flex h-full flex-col gap-3 transition-shadow hover:shadow-md">
              <div className="space-y-1">
                <h2 className="font-edition text-lg leading-tight">{livre.title}</h2>
                {livre.subtitle !== null && (
                  <p className="text-sm text-encre-douce">{livre.subtitle}</p>
                )}
              </div>
              <StatutLivreBadge statut={livre.statut} />
              <div className="mt-auto space-y-3">
                <Progression
                  valeur={
                    livre.motsObjectif === 0
                      ? 0
                      : Math.min(1, livre.motsEcrits / livre.motsObjectif)
                  }
                  libelle={`${livre.motsEcrits.toLocaleString("fr-FR")} mots sur ${livre.motsObjectif.toLocaleString("fr-FR")}`}
                />
                <p className="text-xs text-encre-douce">
                  {livre.auteur} · {livre.moule}
                </p>
              </div>
            </Carte>
          </Link>
        </li>
      ))}
    </ul>
  );
}

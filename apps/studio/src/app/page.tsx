import type { ReactNode } from "react";
import Link from "next/link";
import { Badge, Bouton, Carte, EtatVide, BandeauErreur, Progression } from "@/components/ui";
import { Reparer } from "@/components/reparer";
import { Apercu } from "@/components/apercu";
import { StatutLivreBadge } from "@/components/statut-livre";
import {
  listerLaCorbeilleDuStudio,
  listerLivres,
  reprisesEnCours,
  type CarteLivre,
  type RepriseEnCours,
} from "@/lib/donnees";
import { rappelsDeLaBibliotheque } from "@/lib/donnees-mises-a-jour";
import { libelleTypeDeRun } from "@/lib/libelles";
import type { EtatRappel } from "@/lib/rappels";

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
  let reprises: RepriseEnCours[];
  /** Les rappels programmés échus (docs/15 §3) — le badge « mise à jour disponible ». */
  let rappels: Map<string, EtatRappel>;
  let corbeille: { id: string; title: string; deletedAt: Date }[];
  try {
    [livres, reprises, rappels, corbeille] = await Promise.all([
      listerLivres(),
      reprisesEnCours(),
      rappelsDeLaBibliotheque(),
      listerLaCorbeilleDuStudio(),
    ]);
  } catch {
    // Exigence UX 4 : cause en français simple + action de réparation en UN bouton.
    return (
      <BandeauErreur
        cause="La base de données ne répond pas."
        reparation="Les services Docker sont probablement arrêtés. `bookforge up` les relance et recrée ce qui manque."
        action={<Reparer commande="bookforge up" libelle="Copier la commande de réparation" />}
      />
    );
  }

  return (
    <div className="space-y-8">
      {reprises.length > 0 && <BanniereDeReprise reprises={reprises} />}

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

      {livres.length === 0 ? <PremierLancement /> : <Grille livres={livres} rappels={rappels} />}

      {/* LA CORBEILLE (docs/18 §4). Repliée et en bas : elle ne doit pas peser sur la
          bibliothèque, mais un livre archivé qu'on ne retrouve nulle part est un livre
          perdu — et c'était exactement l'état du dépôt avant, où `deletedAt` n'était
          jamais écrit ET n'avait aucun écran. */}
      {corbeille.length > 0 && (
        <details className="rounded-lg border border-bord bg-fond-carte p-4">
          <summary className="cursor-pointer text-sm text-encre-douce" data-testid="corbeille">
            Corbeille — {corbeille.length} livre{corbeille.length > 1 ? "s" : ""} archivé
            {corbeille.length > 1 ? "s" : ""}
          </summary>
          <ul className="mt-3 space-y-2 text-sm">
            {corbeille.map((livre) => (
              <li key={livre.id} className="flex items-center justify-between gap-4">
                <span>
                  {livre.title}{" "}
                  <span className="text-encre-douce">
                    — archivé le {livre.deletedAt.toISOString().slice(0, 10)}
                  </span>
                </span>
                <Link href={`/livre/${livre.id}`} data-testid={`corbeille-${livre.id}`}>
                  <Bouton variante="discret">Ouvrir pour restaurer</Bouton>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-encre-douce">
            Rien n'est effacé tant que vous ne videz pas la corbeille :{" "}
            <code>bookforge corbeille --vider --yes</code> — une sauvegarde est faite avant.
          </p>
        </details>
      )}
    </div>
  );
}

/**
 * LA BANNIÈRE DE REPRISE (exigence UX 3) : « fermer l'app pendant une génération est SANS
 * CONSÉQUENCE — bannière de reprise au retour ».
 *
 * Elle ne relance rien : le worker n'a jamais cessé de travailler (docs/02 §2). Elle
 * DIT que le travail a continué et rouvre le suivi — c'est la seule chose qui manquait à
 * l'utilisateur pour le savoir, et sans elle l'exigence serait vraie sans être vérifiable.
 */
function BanniereDeReprise({ reprises }: { reprises: RepriseEnCours[] }): ReactNode {
  return (
    <div
      data-testid="banniere-reprise"
      className="space-y-3 rounded-[var(--radius-carte)] border border-accent/40 bg-accent-doux px-5 py-4"
    >
      <p className="font-medium text-accent">
        {reprises.length === 1
          ? "Une génération est en cours."
          : `${reprises.length} générations sont en cours.`}{" "}
        Elles ont continué pendant que l'application était fermée.
      </p>
      <ul className="space-y-2">
        {reprises.map((reprise) => (
          <li key={reprise.runId} className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium">{reprise.titre}</span>
            <span className="tabular-nums text-encre-douce">
              {Math.round(reprise.progression * 100)} %
            </span>
            {reprise.statut === "paused_quota" && (
              <span className="text-encre-douce" data-testid="heure-reprise">
                {reprise.reprise === null
                  ? "en pause quota, reprise automatique"
                  : `en pause quota, reprise à ${reprise.reprise.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`}
              </span>
            )}
            {reprise.statut === "paused_user" && (
              <span className="text-encre-douce">en pause — vous l'avez demandée</span>
            )}
            <Link
              href={`/run/${reprise.runId}`}
              data-testid="lien-reprise"
              className="text-accent underline"
            >
              Reprendre le suivi →
            </Link>
          </li>
        ))}
      </ul>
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
        "Recherche, plan, chapitres, Tribunal de dix-sept juges, visuels, couverture, fabrication. Vous suivez la timeline, ou vous fermez l'app.",
    },
    {
      titre: "3 — Vous validez",
      texte:
        "Une lecture guidée de trente minutes : l'essentiel du livre, les faits critiques, la couverture en situation. Puis vous décidez.",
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

function Grille({
  livres,
  rappels,
}: {
  livres: CarteLivre[];
  rappels: Map<string, EtatRappel>;
}): ReactNode {
  return (
    <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" data-testid="grille-livres">
      {livres.map((livre) => {
        const rappel = rappels.get(livre.id);
        const echu = rappel !== undefined && rappel.echu && rappel.kindPropose !== null;
        return (
          <li key={livre.id} className="flex flex-col gap-2">
            <Link href={`/livre/${livre.id}`} className="block flex-1">
              <Carte className="flex h-full flex-col gap-3 transition-shadow hover:shadow-md">
                {/* « Grille de COUVERTURES » (docs/14 §2) : la couverture était calculée par
                  la couche de données et jamais affichée — la grille était une grille de
                  titres. Un livre se reconnaît à sa couverture avant son titre. */}
                <div className="flex gap-3">
                  <Apercu
                    chemin={livre.couverture}
                    alt={`Couverture de « ${livre.title} »`}
                    className="h-28 w-[4.375rem] shrink-0 rounded border border-bord"
                    absent="pas encore de couverture"
                  />
                  <div className="space-y-1">
                    <h2 className="font-edition text-lg leading-tight">{livre.title}</h2>
                    {livre.subtitle !== null && (
                      <p className="text-sm text-encre-douce">{livre.subtitle}</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatutLivreBadge statut={livre.statut} />
                  {/* « À l'échéance, le livre affiche le badge "mise à jour disponible" en
                    bibliothèque » (docs/15 §2 le liste parmi les statuts vivants, docs/15
                    §3 le déclenche). Le badge est un statut de PLUS, pas un remplaçant : un
                    livre publié dont les chiffres ont vieilli est toujours publié. */}
                  {echu && (
                    <Badge ton="alerte" data-testid={`badge-maj-${livre.id}`}>
                      Mise à jour disponible
                    </Badge>
                  )}
                </div>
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

            {/* LE BOUTON DU RUN ADAPTÉ (docs/15 §3). Il est HORS de la carte cliquable : un
              lien dans un lien n'est ni valide en HTML ni atteignable au clavier, et
              docs/14 §3.6 fait de la navigation clavier une exigence contractuelle.

              Il ne lance rien : il MÈNE au menu « Mettre à jour », carte ouverte sur le run
              proposé. « Jamais de lancement automatique — c'est vous qui déclenchez, quota
              oblige » : un bouton qui déclencherait depuis la grille d'accueil dépenserait
              une fenêtre Claude Max sur un clic mal placé. */}
            {echu && rappel !== undefined && rappel.kindPropose !== null && (
              <Link
                href={{
                  pathname: `/livre/${livre.id}/mises-a-jour`,
                  query: { kind: rappel.kindPropose },
                }}
                data-testid={`bouton-maj-${livre.id}`}
              >
                <Bouton variante="secondaire" className="w-full">
                  Lancer : {libelleTypeDeRun(rappel.kindPropose)}
                </Bouton>
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

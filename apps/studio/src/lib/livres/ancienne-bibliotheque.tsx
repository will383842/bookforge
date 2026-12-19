import type { ReactNode } from "react";
import Link from "next/link";
import {
  Badge,
  Bouton,
  Carte,
  EtatVide,
  BandeauErreur,
  Progression,
  VignetteCouverture,
} from "@/components/ui";
import { BookPlus, Library, PenLine, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { Reparer } from "@/components/reparer";
import { StatutLivreBadge } from "@/components/statut-livre";
import {
  listerLaCorbeilleDuStudio,
  enCoursDeFabrication,
  listerLivres,
  reprisesEnCours,
  type CarteLivre,
  type RepriseEnCours,
} from "@/lib/donnees";
import { rappelsDeLaBibliotheque } from "@/lib/donnees-mises-a-jour";
import { libelleEdition, libelleTypeDeRun, nomDeLangue } from "@/lib/libelles";
import type { EtatRappel } from "@/lib/rappels";
import { FiltreLangue, LanguesDuLivre } from "@/app/filtre-langue";

/**
 * L'ANCIENNE BIBLIOTHÈQUE, déplacée ici par 3.8e (docs/14 §2). Elle liste les anciens livres de la
 * base locale ; la page `/` ne l'affiche que pour « Anciens livres » ou tant qu'aucune clé
 * GitHub n'est enregistrée. Texte d'origine :
 *
 * LA BIBLIOTHÈQUE (docs/14 §2) — l'accueil : « grille de couvertures avec statut
 * vivant ». Premier lancement = un écran qui explique en trois cartes.
 *
 * La page est un composant SERVEUR : elle lit la base et rend du HTML. Rien à
 * hydrater, rien à charger après coup — l'exigence UX 2 (« aucune opération > 2 s sans
 * indicateur ») se tient d'abord en ne faisant pas attendre.
 */
export async function AncienneBibliotheque({
  langue: langueDemandee,
}: {
  langue?: string | undefined;
}): Promise<ReactNode> {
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

  /**
   * LE FILTRE DE LANGUE (D-100). Les langues viennent des livres RÉELS, jamais d'une liste
   * en dur : un atelier qui ne produit qu'en français ne doit pas voir d'onglet « Anglais »
   * vide, et le jour où une troisième langue arrive, elle apparaît sans qu'on touche ici.
   *
   * Une langue demandée qui n'existe pas est ignorée plutôt que rendue en grille vide :
   * une URL périmée doit ramener la bibliothèque, pas un écran mort.
   */
  const languesConnues = [...new Set(livres.flatMap((livre) => livre.langues))].sort((a, b) =>
    a === "fr" ? -1 : b === "fr" ? 1 : a.localeCompare(b),
  );
  const langueActive =
    langueDemandee !== undefined && languesConnues.includes(langueDemandee) ? langueDemandee : null;
  const visibles =
    langueActive === null ? livres : livres.filter((livre) => livre.langues.includes(langueActive));
  /**
   * Les comptes du filtre sont des comptes de VERSIONS, comme les cartes (D-103) : un
   * onglet qui annonce « 1 » devant deux vignettes ferait douter de l'un ou de l'autre.
   * « Toutes les langues » additionne donc les éditions, pas les livres.
   */
  const versions = (liste: CarteLivre[], filtre: string | null): number =>
    liste.reduce((total, livre) => {
      const langues = livre.langues.filter((l) => filtre === null || l === filtre);
      return total + (langues.length === 0 ? (filtre === null ? 1 : 0) : langues.length);
    }, 0);
  const versionsVisibles = versions(visibles, langueActive);
  const comptes = new Map<string, number>([["toutes", versions(livres, null)]]);
  for (const langue of languesConnues) {
    comptes.set(langue, versions(livres, langue));
  }

  return (
    <div className="space-y-8">
      {reprises.length > 0 && <BanniereDeReprise reprises={reprises} />}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-edition text-3xl font-semibold tracking-tight">Bibliothèque</h1>
          {/* Le compte parle de VERSIONS, puisque la grille en montre une par carte : dire
              « 1 livre » devant deux vignettes serait un compte faux. Le nombre de livres
              suit, parce que c'est lui qui dit ce qu'on a écrit. */}
          <p className="mt-1 text-encre-douce">
            {livres.length === 0
              ? "Aucun livre pour l'instant."
              : langueActive === null
                ? `${versionsVisibles} version${versionsVisibles > 1 ? "s" : ""} — ${livres.length} livre${livres.length > 1 ? "s" : ""} dans l'atelier.`
                : `${versionsVisibles} version${versionsVisibles > 1 ? "s" : ""} en ${nomDeLangue(langueActive).toLowerCase()}, sur ${livres.length} livre${livres.length > 1 ? "s" : ""}.`}
          </p>
        </div>
        <Link href="/nouveau" data-testid="lien-nouveau-livre">
          <Bouton icone={BookPlus} taille="grand">
            Nouveau livre
          </Bouton>
        </Link>
      </div>

      {livres.length > 0 && (
        <FiltreLangue langues={languesConnues} actif={langueActive} comptes={comptes} />
      )}

      {livres.length === 0 ? (
        <PremierLancement />
      ) : visibles.length === 0 ? (
        <EtatVide
          titre={`Aucun livre en ${nomDeLangue(langueActive ?? "").toLowerCase()}`}
          explication="Un livre reçoit son édition traduite au moment où vous lancez la traduction, depuis son onglet « Traduction »."
          icone={Library}
        />
      ) : (
        <Grille livres={visibles} rappels={rappels} langue={langueActive} />
      )}

      {/* LA CORBEILLE (docs/18 §4). Repliée et en bas : elle ne doit pas peser sur la
          bibliothèque, mais un livre archivé qu'on ne retrouve nulle part est un livre
          perdu — et c'était exactement l'état du dépôt avant, où `deletedAt` n'était
          jamais écrit ET n'avait aucun écran. */}
      {corbeille.length > 0 && (
        <details className="rounded-lg border border-bord bg-fond-carte p-4">
          <summary
            className="flex cursor-pointer items-center gap-2 text-sm text-encre-douce"
            data-testid="corbeille"
          >
            <Trash2 aria-hidden className="size-4" />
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
            {/* Trois attentes derrière `paused_user`, trois phrases. « Vous l'avez
                demandée » sur un livre TERMINÉ arrêté au point de contrôle était faux :
                personne ne l'avait demandée, et c'est le livre qui attendait son auteur. */}
            {reprise.statut === "paused_user" && (
              <span className="text-encre-douce">
                {reprise.nature === "validation"
                  ? "terminé — attend votre validation"
                  : reprise.nature === "arbitrage"
                    ? "arrêté — un verdict à trancher"
                    : "en pause — vous l'avez demandée"}
              </span>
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
      icone: BookPlus,
      titre: "1 — Vous collez un titre",
      texte:
        "Trois questions, soixante secondes. Les choix ont des défauts intelligents : vous pouvez tout garder.",
    },
    {
      icone: Library,
      titre: "2 — L'usine écrit et juge",
      texte:
        "Recherche, plan, chapitres, Tribunal de dix-sept juges, visuels, couverture, fabrication. Vous suivez la timeline, ou vous fermez l'app.",
    },
    {
      icone: Sparkles,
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
            <etape.icone aria-hidden className="size-5 text-accent" />
            <h2 className="font-edition text-lg">{etape.titre}</h2>
            <p className="text-sm text-encre-douce">{etape.texte}</p>
          </Carte>
        ))}
      </div>
      <EtatVide
        titre="Commencez par un titre"
        explication="C'est la seule chose obligatoire. Tout le reste a un défaut raisonnable que vous pourrez changer plus tard."
        icone={Sparkles}
        action={
          <Link href="/nouveau">
            <Bouton icone={BookPlus} taille="grand">
              Créer mon premier livre
            </Bouton>
          </Link>
        }
      />
    </div>
  );
}

/**
 * LA GRILLE DE COUVERTURES (docs/14 §2 : « grille de couvertures avec statut vivant »).
 *
 * La couverture DOMINE la carte, et ce n'est pas une préférence esthétique : « un livre se
 * reconnaît à sa couverture avant son titre », et c'est encore plus vrai d'une bibliothèque
 * qu'on parcourt des yeux. La version précédente affichait une vignette de 70 px à côté d'un
 * bloc de texte — c'était une liste avec une image, pas une grille de couvertures.
 *
 * Quatre colonnes sur grand écran : au-delà, les vignettes deviennent trop petites pour être
 * reconnues ; en deçà, on perd la vue d'ensemble qui fait tout l'intérêt d'une bibliothèque.
 */
function Grille({
  livres,
  rappels,
  langue,
}: {
  livres: CarteLivre[];
  rappels: Map<string, EtatRappel>;
  /** La langue filtrée, ou `null` pour toutes. */
  langue: string | null;
}): ReactNode {
  /**
   * UNE CARTE PAR VERSION, pas par livre (D-103).
   *
   * La grille montrait une carte par LIVRE, avec des pastilles de langue dessus : « un
   * livre, une carte ». C'était défendable comme modèle de données, et faux comme modèle
   * d'usage — Will l'a dit en regardant l'écran : « toutes les langues » n'affichait que
   * la version française. Sur KDP, une traduction n'est pas une variante d'un produit :
   * c'est un AUTRE produit, avec sa fiche, son ASIN, son prix et son état de publication.
   * La bibliothèque montre donc ce qu'on publie, pas ce qu'on a écrit.
   *
   * Un livre sans aucune édition garde une carte — sinon un livre en cours de génération
   * disparaîtrait de l'accueil, exactement quand on le cherche.
   */
  const cartes = livres.flatMap((livre) => {
    const langues = livre.langues.filter((l) => langue === null || l === langue);
    if (langues.length === 0) return [{ livre, langue: null as string | null }];
    return langues.map((l) => ({ livre, langue: l as string | null }));
  });

  return (
    <ul
      className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4"
      data-testid="grille-livres"
    >
      {cartes.map(({ livre, langue: langueCarte }) => {
        const rappel = rappels.get(livre.id);
        const echu = rappel !== undefined && rappel.echu && rappel.kindPropose !== null;
        const avancement =
          livre.motsObjectif === 0 ? 0 : Math.min(1, livre.motsEcrits / livre.motsObjectif);
        const edition = langueCarte === null ? undefined : livre.editionParLangue[langueCarte];
        const couverture =
          (langueCarte === null ? null : (livre.couvertureParLangue[langueCarte] ?? null)) ??
          livre.couverture;
        return (
          <li key={`${livre.id}:${langueCarte ?? "-"}`} className="flex flex-col gap-2">
            <Link href={`/livre/${livre.id}`} className="group block">
              <Carte padding="serre" survol="oui" className="flex h-full flex-col gap-3">
                <div className="relative">
                  {/* La couverture DE CETTE VERSION. Une langue dont la couverture n'est
                      pas encore composée retombe sur celle du livre — montrer un cadre
                      vide serait pire. */}
                  <VignetteCouverture titre={livre.title} image={couverture} />
                  {/* Le badge de mise à jour est POSÉ sur la couverture : c'est le seul
                    statut qui appelle une action, il doit se voir sans lire la carte. */}
                  {/* Le libellé est celui de docs/15 §3, mot pour mot : « mise à jour
                    disponible ». Je l'avais raccourci en « À mettre à jour » pour tenir sur
                    la vignette — le test l'a rattrapé, et il avait raison. Un libellé
                    contractuel ne se raccourcit pas pour des raisons de mise en page ; c'est
                    la mise en page qui s'adapte, ici en bandeau de pied de vignette. */}
                  {echu && (
                    <Badge
                      ton="alerte"
                      icone={RefreshCw}
                      className="absolute inset-x-2 bottom-2 justify-center shadow-sm"
                      data-testid={`badge-maj-${livre.id}`}
                    >
                      Mise à jour disponible
                    </Badge>
                  )}
                </div>

                <div className="space-y-1">
                  {/* La LANGUE en tête, avant le titre : c'est ce qui distingue deux
                      cartes du même livre, et un lecteur qui parcourt une grille lit les
                      étiquettes avant les titres. */}
                  {langueCarte !== null && <LanguesDuLivre langues={[langueCarte]} />}
                  {/* Le titre DE CETTE VERSION (D-106) : un livre traduit se vend sous un
                      autre nom, et la carte anglaise affichait le titre français. */}
                  <h2 className="font-edition text-base leading-tight group-hover:text-accent">
                    {edition?.titre ?? livre.title}
                  </h2>
                  {(edition?.sousTitre ?? livre.subtitle) !== null && (
                    <p className="line-clamp-2 text-xs text-encre-douce">
                      {edition?.sousTitre ?? livre.subtitle}
                    </p>
                  )}
                </div>

                <div className="mt-auto space-y-2">
                  {/* Le statut de CETTE version quand elle existe : une édition française
                      « prête à publier » et une anglaise « en fabrication » sont deux
                      états, et un seul badge de livre les confondait. */}
                  {edition === undefined ? (
                    <StatutLivreBadge statut={livre.statut} />
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge ton={edition.statut === "ready" ? "succes" : "neutre"}>
                        {libelleEdition(edition.statut)}
                      </Badge>
                      <span className="text-xs tabular-nums text-encre-douce">
                        v{edition.versionLabel}
                      </span>
                    </div>
                  )}
                  {/**
                   * Une barre de PROGRESSION ne s'affiche que sur un livre ENCORE EN ROUTE
                   * (`enCoursDeFabrication` — la règle et ses raisons vivent dans `etat.ts`).
                   *
                   * Un livre fini, plus court que sa cible, est une observation sur sa
                   * LONGUEUR, pas sur son avancement : elle se lit en texte, sans barre ni
                   * pourcentage.
                   */}
                  {enCoursDeFabrication(livre.statut) ? (
                    <Progression
                      valeur={avancement}
                      libelle={`${livre.motsEcrits.toLocaleString("fr-FR")} / ${livre.motsObjectif.toLocaleString("fr-FR")} mots`}
                    />
                  ) : (
                    livre.motsEcrits > 0 && (
                      <p className="text-xs text-encre-douce">
                        {livre.motsEcrits.toLocaleString("fr-FR")} mots
                        {avancement < 1 && ` — ${livre.motsObjectif.toLocaleString("fr-FR")} visés`}
                      </p>
                    )
                  )}
                  <p className="flex items-center gap-1.5 text-xs text-encre-douce">
                    <PenLine aria-hidden className="size-3" />
                    {livre.auteur}
                  </p>
                </div>
              </Carte>
            </Link>

            {/* LE BOUTON DU RUN ADAPTÉ (docs/15 §3). HORS de la carte cliquable : un lien
              dans un lien n'est ni valide en HTML ni atteignable au clavier, et docs/14 §3.6
              fait de la navigation clavier une exigence contractuelle.

              Il ne lance rien : il MÈNE au menu « Mettre à jour ». « Jamais de lancement
              automatique — c'est vous qui déclenchez, quota oblige » : un bouton qui
              déclencherait depuis l'accueil dépenserait une fenêtre sur un clic mal placé. */}
            {echu && rappel !== undefined && rappel.kindPropose !== null && (
              <Link
                href={{
                  pathname: `/livre/${livre.id}/mises-a-jour`,
                  query: { kind: rappel.kindPropose },
                }}
                data-testid={`bouton-maj-${livre.id}`}
              >
                <Bouton variante="secondaire" taille="petit" icone={RefreshCw} className="w-full">
                  {libelleTypeDeRun(rappel.kindPropose)}
                </Bouton>
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowDownToLine, FileX2, ShoppingCart } from "lucide-react";
import { AppelAAgir, Badge, Carte, EtatVide, HorsLigne } from "@/components/ui";
import { nouvelIdentifiant, sourceConsole } from "@/lib/livres/serveur";
import { chargerAmazon } from "@/lib/amazon-console/charger";
import { listerFichiers } from "@/lib/amazon-console/fichiers";
import { avertissementTitre, phraseElements, phraseLimite } from "@/lib/amazon-console/vue";
import { BoutonCopier } from "./champ-copiable";
import { DeclarationsCoches } from "./declarations-coches";
import { FormulairePublie } from "./publie";

export const dynamic = "force-dynamic";

/** Un lien qui a l'allure d'un bouton : un seul élément focalisable, pas un bouton dans un lien. */
const LIEN_BOUTON =
  "inline-flex min-h-11 items-center rounded-full border-2 border-encre bg-fond-carte px-4 font-bold text-encre hover:bg-encre hover:text-fond-carte";

function dateFr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "date inconnue";
  return d.toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Titre({ n, children }: { n: number; children: ReactNode }): ReactNode {
  return (
    <h2 className="font-edition text-2xl font-semibold">
      <span className="text-encre-douce">{n}. </span>
      {children}
    </h2>
  );
}

/**
 * ONGLET AMAZON (console, tâche 3.8h). « Copie, colle, dépose » : la console ne publie
 * RIEN elle-même. Données lues seulement par `source()` (côté serveur) ; la seule commande
 * possible est « déclarer la publication », par `envoyerCommande`.
 */
export default async function PageAmazon({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ langue?: string | string[] }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const brut = (await searchParams).langue;
  const langueDemandee = typeof brut === "string" ? brut : undefined;
  const c = await chargerAmazon(sourceConsole(), id, langueDemandee);

  if (c.type === "ancien") {
    return (
      <EtatVide
        icone={ShoppingCart}
        titre="Cet ancien livre garde ses anciens écrans"
        explication="Ses fichiers et sa publication se trouvent dans « Exports » et « Éditions »."
        action={
          <div className="flex flex-wrap gap-3">
            <Link href={`/livre/${id}/exports`} className={LIEN_BOUTON}>
              Voir les exports
            </Link>
            <Link href={`/livre/${id}/editions`} className={LIEN_BOUTON}>
              Voir les éditions
            </Link>
          </div>
        }
      />
    );
  }
  if (c.type === "illisible") {
    return c.code === "hors_ligne" ? (
      <HorsLigne />
    ) : (
      <AppelAAgir titre="Lecture impossible pour l'instant" role="alert" testid="amazon-illisible">
        <p>{c.message}</p>
      </AppelAAgir>
    );
  }
  if (c.type === "pas_termine") {
    return (
      <EtatVide
        icone={ShoppingCart}
        titre="La fiche Amazon se prépare quand le livre est terminé"
        explication="Reviens ici une fois le livre fini : tu y trouveras tout ce qu'il faut copier et déposer."
      />
    );
  }

  const { etat, langue, langues } = c;
  // Donnée du cache : GitHub est injoignable, ce qui s'affiche peut être périmé.
  const raisonCache = c.depuisCache
    ? "Copie, téléchargement et envoi sont désactivés tant que la donnée n'est pas à jour."
    : null;
  const selecteur =
    langues.length > 1 ? (
      <nav aria-label="Langue de la fiche" className="flex flex-wrap gap-2">
        {langues.map((l) => (
          <Link
            key={l.code}
            href={`/livre/${id}/amazon?langue=${encodeURIComponent(l.code)}`}
            aria-current={l.code === langue ? "page" : undefined}
            data-testid={`langue-${l.code}`}
            className={`inline-flex min-h-11 items-center rounded-full border-2 px-4 font-bold ${
              l.code === langue
                ? "border-encre bg-encre text-fond-carte"
                : "border-bord-doux bg-fond-carte text-encre"
            }`}
          >
            {l.nom}
          </Link>
        ))}
      </nav>
    ) : null;

  const tete = (
    <header className="space-y-3">
      <h2 className="font-edition text-3xl font-semibold">Mettre en vente</h2>
      <p className="max-w-prose text-base" data-testid="avertissement-publication">
        Copie, colle, dépose. BookForge ne publie jamais à ta place : c'est toi qui remplis le
        formulaire d'Amazon et qui cliques sur « Publier ».
      </p>
      {selecteur}
      {c.depuisCache && (
        <p
          role="status"
          className="rounded-2xl border-2 border-alerte bg-alerte-doux px-4 py-3 font-medium text-alerte"
          data-testid="donnee-ancienne"
        >
          GitHub est injoignable : ce que tu vois date du {dateFr(c.lueLe)}. {raisonCache}
        </p>
      )}
    </header>
  );

  if (c.type === "sans_fiche" || c.type === "fiche_illisible") {
    return (
      <div className="space-y-6">
        {tete}
        {c.type === "sans_fiche" ? (
          <EtatVide
            icone={FileX2}
            titre="La fiche Amazon n'existe pas encore"
            explication="Le moteur ne l'a pas encore écrite pour cette langue. Elle apparaîtra ici dès qu'elle sera prête."
          />
        ) : c.code === "hors_ligne" ? (
          <HorsLigne />
        ) : (
          <AppelAAgir
            titre="La fiche n'a pas pu être lue"
            role="alert"
            testid="amazon-fiche-illisible"
          >
            <p>{c.message}</p>
          </AppelAAgir>
        )}
      </div>
    );
  }

  const fichiers = listerFichiers(id, etat.fichiersPublies);
  const idCommande = nouvelIdentifiant();
  const alerteTitre = avertissementTitre(c.fiche.champs, etat.titre);

  return (
    <div className="space-y-8">
      {tete}
      <section aria-labelledby="t-fiche" className="space-y-4">
        <div id="t-fiche">
          <Titre n={1}>La fiche à copier</Titre>
        </div>
        <p className="max-w-prose text-sm text-encre-douce">
          Les champs suivent l'ordre du formulaire d'Amazon. Chaque texte est copié tel quel, sans
          rien changer.
        </p>
        {alerteTitre !== null && (
          <p role="alert" className="font-bold text-danger" data-testid="titre-different">
            {alerteTitre.texte}
          </p>
        )}
        {c.fiche.avertissements.map((a) => (
          <p
            key={a}
            role="status"
            className="font-medium text-alerte"
            data-testid="avertissement-fiche"
          >
            {a}
          </p>
        ))}
        {c.fiche.manquants.length > 0 && (
          <p role="status" className="font-medium text-alerte" data-testid="champs-manquants">
            Pas encore dans la fiche : {c.fiche.manquants.join(", ")}.
          </p>
        )}
        <ul className="space-y-3">
          {c.fiche.champs.map((champ) => {
            const limite = phraseLimite(champ);
            const elements = phraseElements(champ);
            return (
              <li key={champ.cle}>
                <Carte className="space-y-3" data-testid={`champ-${champ.cle}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h3 className="text-lg font-bold">{champ.nom}</h3>
                    <BoutonCopier
                      texte={champ.valeur}
                      nom={champ.nom}
                      testid={`copier-${champ.cle}`}
                      desactive={raisonCache !== null}
                    />
                  </div>
                  {/* Texte du livre : toujours du texte, jamais du HTML. */}
                  <p
                    className="whitespace-pre-wrap break-words text-base"
                    data-testid={`valeur-${champ.cle}`}
                  >
                    {champ.valeur}
                  </p>
                  <p
                    className={`text-sm ${limite.ton === "alerte" ? "font-bold text-danger" : "text-encre-douce"}`}
                    data-testid={`limite-${champ.cle}`}
                  >
                    {limite.texte}
                  </p>
                  {elements !== null && champ.elements !== null && (
                    <div className="space-y-2">
                      <p
                        className={`text-sm ${elements.ton === "alerte" ? "font-bold text-danger" : "text-encre-douce"}`}
                      >
                        {elements.texte}
                      </p>
                      <ul className="space-y-2">
                        {champ.elements.map((e, i) => (
                          <li key={i} className="flex flex-wrap items-center justify-between gap-3">
                            <span className="break-words">{e}</span>
                            <BoutonCopier
                              texte={e}
                              nom={`${champ.nom} ${i + 1}`}
                              desactive={raisonCache !== null}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </Carte>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="t-fichiers" className="space-y-4">
        <div id="t-fichiers">
          <Titre n={2}>Les fichiers à déposer</Titre>
        </div>
        {fichiers.length === 0 ? (
          <EtatVide
            icone={FileX2}
            titre="Aucun fichier prêt à déposer"
            explication="Les fichiers du livre apparaîtront ici quand la fabrication les aura produits."
          />
        ) : (
          <ul className="space-y-3" data-testid="liste-fichiers">
            {fichiers.map((f) => (
              <li key={f.nom}>
                <Carte className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="break-words text-lg font-bold">{f.nom}</p>
                    <p className="text-sm text-encre-douce">
                      Empreinte (SHA-256) :{" "}
                      <span className="break-all font-mono" title={f.empreinte ?? undefined}>
                        {f.empreinteCourte}
                      </span>
                    </p>
                  </div>
                  {raisonCache === null ? (
                    <a
                      href={f.href}
                      download
                      aria-label={`Télécharger : ${f.nom}`}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-encre bg-fond-carte px-4 text-sm font-bold text-encre hover:bg-encre hover:text-fond-carte"
                    >
                      <ArrowDownToLine aria-hidden className="size-4" />
                      Télécharger
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled
                      aria-label={`Télécharger : ${f.nom} (désactivé : donnée ancienne)`}
                      data-testid={`telecharger-desactive`}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-bord-doux px-4 text-sm font-bold text-encre-douce opacity-60"
                    >
                      <ArrowDownToLine aria-hidden className="size-4" />
                      Télécharger
                    </button>
                  )}
                </Carte>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="t-decl" className="space-y-4">
        <div id="t-decl">
          <Titre n={3}>Trois décisions qui sont à toi</Titre>
        </div>
        <DeclarationsCoches livre={id} langue={langue} />
      </section>

      <section aria-labelledby="t-publie" className="space-y-4">
        <div id="t-publie">
          <Titre n={4}>C'est publié ?</Titre>
        </div>
        <Badge ton="neutre">Seul toi peux publier, sur le site d'Amazon</Badge>
        <FormulairePublie
          key={`${id}-${langue}`}
          livre={id}
          langue={langue}
          idCommande={idCommande}
          traitees={etat.commandesTraitees}
          desactive={raisonCache}
        />
      </section>
    </div>
  );
}

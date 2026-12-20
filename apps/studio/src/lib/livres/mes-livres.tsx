import type { ReactNode } from "react";
import type { Route } from "next";
import Link from "next/link";
import { BookPlus, Library, TriangleAlert } from "lucide-react";
import {
  Badge,
  Bouton,
  Carte,
  EtatVide,
  EtiquetteEtat,
  HorsLigne,
  VignetteCouverture,
} from "@/components/ui";
import { ONGLETS_CONSOLE } from "@/lib/navigation";
import { ActualisationDoucePage } from "./actualisation-ecran";
import { BoutonReessayer } from "./bouton-reessayer";
import { FILTRES, compterParFiltre, filtrerLivres, resumerCarte, type CleFiltre } from "./cartes";
import { formaterDateHeure } from "./dates";
import type { LectureLivres } from "./serveur";

/** L'accueil de la console : Mes livres (CONSOLE.md § 2). Composant serveur, sans état. */
export function MesLivres({
  lecture,
  filtre,
}: {
  lecture: Extract<LectureLivres, { ok: true }> | Extract<LectureLivres, { ok: false }>;
  filtre: CleFiltre;
}): ReactNode {
  const langues = ONGLETS_CONSOLE.some((o) => o.cle === "langues" && o.disponible);

  return (
    <div className="space-y-6" data-testid="mes-livres">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-edition text-3xl font-semibold tracking-tight">Mes livres</h1>
          <p className="mt-1 text-encre-douce">Tout ce que tu écris, avec ce qui t'attend.</p>
        </div>
        <Link href="/nouveau" data-testid="lien-nouveau-livre">
          <Bouton icone={BookPlus} taille="grand">
            Nouveau livre
          </Bouton>
        </Link>
      </div>

      {!lecture.ok ? (
        <section
          role="alert"
          data-testid="lecture-impossible"
          className="space-y-2 rounded-[var(--radius-carte)] border-2 border-danger bg-danger-doux p-5"
        >
          <h2 className="text-xl font-bold text-danger">Je n'arrive pas à lire tes livres</h2>
          <p>{lecture.message}</p>
          <p className="text-encre-douce">Rien n'est perdu. Tu peux réessayer avec Actualiser.</p>
          <ActualisationDoucePage lueLe={null} livreEnCours={false} depuisCache={false} />
        </section>
      ) : (
        <Liste lecture={lecture} filtre={filtre} langues={langues} />
      )}

      <p>
        <Link
          href={"/?vue=anciens" as Route}
          data-testid="entree-anciens-livres"
          className="inline-flex min-h-11 items-center font-bold text-accent-fort underline underline-offset-4"
        >
          Anciens livres
        </Link>
        <span className="ml-2 text-encre-douce">Ceux d'avant la console, en lecture.</span>
      </p>
    </div>
  );
}

function Liste({
  lecture,
  filtre,
  langues,
}: {
  lecture: Extract<LectureLivres, { ok: true }>;
  filtre: CleFiltre;
  langues: boolean;
}): ReactNode {
  const comptes = compterParFiltre(lecture.livres);
  const visibles = filtrerLivres(lecture.livres, filtre);
  const enCours = lecture.livres.some((l) => l.etat === "en_cours");
  const total = lecture.livres.length + lecture.illisibles.length;

  return (
    <>
      {lecture.horsLigne && (
        <HorsLigne derniereMiseAJour={`à ${formaterDateHeure(lecture.lueLe)}`} />
      )}
      <ActualisationDoucePage
        lueLe={lecture.lueLe}
        livreEnCours={enCours}
        depuisCache={lecture.depuisCache || lecture.horsLigne}
      />

      {lecture.illisibles.length > 0 && (
        <section
          role="group"
          aria-label="Livres qui n'ont pas pu être lus"
          data-testid="avis-illisibles"
          className="flex flex-wrap items-center gap-3 rounded-[var(--radius-carte)] border-2 border-danger bg-danger-doux p-4"
        >
          <TriangleAlert aria-hidden className="size-6 shrink-0 text-danger" />
          <p className="min-w-0 flex-1 text-base">
            {lecture.illisibles.length === 1
              ? "1 livre n'a pas pu être lu cette fois-ci."
              : `${lecture.illisibles.length} livres n'ont pas pu être lus cette fois-ci.`}{" "}
            La liste ci-dessous n'est pas complète. Tes autres livres restent lisibles.
          </p>
          <BoutonReessayer />
        </section>
      )}

      {total === 0 ? (
        <EtatVide
          titre="Aucun livre pour l'instant"
          explication="Ton premier livre apparaît ici dès que tu l'as lancé."
          icone={Library}
          action={
            <Link href="/nouveau">
              <Bouton icone={BookPlus}>Créer mon premier livre</Bouton>
            </Link>
          }
        />
      ) : (
        <>
          <nav aria-label="Filtrer les livres" data-testid="filtres">
            <ul className="flex flex-wrap gap-2">
              {FILTRES.map((f) => (
                <li key={f.cle}>
                  <Link
                    href={(f.cle === "toutes" ? "/" : `/?filtre=${f.cle}`) as Route}
                    aria-current={f.cle === filtre ? "page" : undefined}
                    data-testid={`filtre-${f.cle}`}
                    className={
                      "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-base font-bold " +
                      (f.cle === filtre
                        ? "border-menu bg-menu text-menu-encre"
                        : "border-bord-doux bg-fond-carte text-encre hover:border-encre")
                    }
                  >
                    {f.libelle}
                    <span className="tabular-nums">{comptes[f.cle]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {visibles.length === 0 && (lecture.illisibles.length === 0 || filtre !== "toutes") ? (
            <EtatVide
              titre="Aucun livre dans ce filtre"
              explication="Choisis un autre filtre pour voir tes livres."
              icone={Library}
            />
          ) : (
            <ul
              className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
              data-testid="grille-livres"
            >
              {visibles.map((livre) => {
                const c = resumerCarte(livre);
                return (
                  <li key={c.id} data-testid={`carte-${c.id}`}>
                    <Carte padding="serre" survol="oui" className="relative flex h-full gap-4">
                      <div className="w-20 shrink-0">
                        <VignetteCouverture titre={c.titre} />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <h2 className="font-edition text-lg font-semibold leading-tight">
                          <Link
                            href={c.href}
                            className="after:absolute after:inset-0 hover:underline"
                            data-testid={`lien-${c.id}`}
                          >
                            {c.titre}
                          </Link>
                        </h2>
                        <div>
                          <EtiquetteEtat etat={c.etat} />
                        </div>
                        <p className="text-base">{c.phrase}</p>
                        <p className="text-base text-encre-douce" data-testid={`depense-${c.id}`}>
                          {c.depense}
                        </p>
                        {c.langues.length > 0 && (
                          <ul
                            className="flex flex-wrap gap-1.5"
                            aria-label="Langues faites"
                            data-testid={`langues-${c.id}`}
                          >
                            {c.langues.map((l) => (
                              <li key={l.code}>
                                <Badge ton="succes" title={l.nom}>
                                  {l.code.toUpperCase()}
                                </Badge>
                              </li>
                            ))}
                          </ul>
                        )}
                        {c.peutAjouterLangue && langues && (
                          <Link
                            href={`/livre/${c.id}/langues` as Route}
                            className="relative z-10 text-base font-bold text-accent-fort underline underline-offset-4"
                          >
                            + Ajouter une langue
                          </Link>
                        )}
                      </div>
                    </Carte>
                  </li>
                );
              })}
              {filtre === "toutes" &&
                lecture.illisibles.map((i) => (
                  <li key={i.id} data-testid={`carte-erreur-${i.id}`}>
                    <section
                      role="group"
                      aria-label="Livre illisible"
                      className="flex h-full flex-col gap-2 rounded-[var(--radius-carte)] border-2 border-danger bg-danger-doux p-4"
                    >
                      <TriangleAlert aria-hidden className="size-6 text-danger" />
                      <h2 className="font-edition text-lg font-semibold leading-tight">
                        {i.titre ?? "Un livre"}
                      </h2>
                      <p className="text-base">
                        Ce livre n'a pas pu être lu cette fois-ci. Tes autres livres restent
                        lisibles.
                      </p>
                      <BoutonReessayer />
                    </section>
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

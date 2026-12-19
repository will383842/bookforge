import type { ReactNode } from "react";
import type { Route } from "next";
import Link from "next/link";
import { BookOpen, CloudOff, FileQuestion } from "lucide-react";
import { Badge, EtatVide, HorsLigne, cn } from "@/components/ui";
import { chargerChapitre, type ChapitreCharge } from "@/lib/lecture/chargement";
import { estAncienLivre } from "@/lib/lecture/issue";
import { source } from "@/lib/source";
import { Lecteur } from "./lecteur";

export const dynamic = "force-dynamic";

const MOIS = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

function quand(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "date inconnue" : MOIS.format(d);
}

const LIBELLES_ETAT: Record<string, string> = {
  a_ecrire: "à écrire",
  en_ecriture: "en écriture",
  en_relecture: "en relecture",
  pret: "prêt",
  a_revoir: "à revoir",
};

function numeroDemande(brut: string | string[] | undefined): number | null {
  if (typeof brut !== "string" || !/^\d{1,3}$/.test(brut)) return null;
  return Number(brut);
}

/**
 * LIRE (3.8f) : sommaire à gauche, un chapitre à la fois, commentaires à droite. Un ancien
 * livre (base locale) n'est jamais mélangé à un livre GitHub : l'origine décide, puis la page
 * délègue. Toutes les lectures passent par `SourceLivres`.
 */
export default async function Lire({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ chapitre?: string | string[] }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const { chapitre } = await searchParams;

  if (estAncienLivre(id)) {
    return (
      <EtatVide
        icone={BookOpen}
        titre="Cet ancien livre se lit dans son atelier"
        explication="Les livres lancés avant la nouvelle console se lisent dans leur page de livre."
        action={
          <Link href={`/livre/${id}` as Route} className="font-bold underline">
            Ouvrir le livre
          </Link>
        }
      />
    );
  }

  let r: ChapitreCharge;
  try {
    r = await chargerChapitre(source(), id, numeroDemande(chapitre));
  } catch {
    r = { statut: "illisible", message: "Ce livre ne peut pas être lu pour le moment." };
  }

  if (r.statut === "hors_ligne") {
    return (
      <div className="space-y-4">
        <HorsLigne />
        <p>{r.message}</p>
      </div>
    );
  }
  if (r.statut === "illisible") {
    return (
      <EtatVide
        icone={FileQuestion}
        titre="Impossible de lire ce livre"
        explication={r.message}
        action={
          <Link href={`/livre/${id}/lire` as Route} className="font-bold underline">
            Réessayer
          </Link>
        }
      />
    );
  }

  const { navigation, etat } = r;
  const lien = (n: number): Route => `/livre/${id}/lire?chapitre=${n}` as Route;

  return (
    <div className="space-y-4">
      {r.depuisCache && (
        <p
          role="status"
          data-testid="donnee-ancienne"
          className="flex items-center gap-2 font-bold"
        >
          <CloudOff aria-hidden className="size-5" />
          Donnée ancienne : dernière lecture le {quand(r.lueLe)}. Tu peux lire, pas répondre.
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <details open className="lg:block" data-testid="sommaire">
          <summary className="cursor-pointer font-bold lg:pointer-events-none">Sommaire</summary>
          <nav aria-label="Sommaire du livre" className="mt-2">
            <ol className="space-y-1">
              {navigation.sommaire.map((s) => (
                <li key={s.numero}>
                  <Link
                    href={lien(s.numero)}
                    aria-current={s.numero === navigation.courant?.numero ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 py-1 text-sm hover:bg-fond-doux",
                      s.numero === navigation.courant?.numero && "bg-accent-doux font-bold",
                    )}
                  >
                    <span>
                      {s.numero}. {s.titre}
                    </span>
                    {!s.lisible && <Badge>{LIBELLES_ETAT[s.etat] ?? s.etat}</Badge>}
                  </Link>
                </li>
              ))}
            </ol>
          </nav>
        </details>

        <div className="min-w-0 space-y-5">
          <h2 className="font-edition text-2xl font-semibold">
            {navigation.courant === null
              ? etat.titre
              : `${navigation.courant.numero}. ${navigation.courant.titre}`}
          </h2>

          {r.statut === "sans_chapitre" && (
            <EtatVide
              icone={BookOpen}
              titre="Aucun chapitre pour le moment"
              explication="Le livre n'a pas encore de plan. Reviens quand il sera avancé."
            />
          )}
          {r.statut === "non_ecrit" && (
            <EtatVide
              icone={BookOpen}
              titre="Ce chapitre n'est pas encore écrit"
              explication="Il apparaîtra ici dès que le moteur l'aura écrit."
            />
          )}
          {r.statut === "ok" && navigation.courant !== null && (
            <>
              {r.simplifie && (
                <p role="status" className="text-sm text-encre-douce">
                  Ce chapitre contient une mise en forme que la console ne sait pas lire : le texte
                  est montré sans elle.
                </p>
              )}
              <Lecteur
                livre={id}
                numero={navigation.courant.numero}
                empreinte={r.empreinte}
                texte={r.texte}
                blocs={r.blocs}
                schemas={etat.schemas.map((s) => ({ id: s.id, nom: s.nom }))}
                comparaison={null}
              />
            </>
          )}

          <nav aria-label="Chapitres voisins" className="flex flex-wrap justify-between gap-3">
            {navigation.precedent !== null ? (
              <Link
                href={lien(navigation.precedent.numero)}
                data-testid="chapitre-precedent"
                className="inline-flex min-h-12 items-center rounded-full border-2 border-encre px-5 font-bold hover:bg-encre hover:text-fond-carte"
              >
                ← {navigation.precedent.titre}
              </Link>
            ) : (
              <span />
            )}
            {navigation.suivant !== null && (
              <Link
                href={lien(navigation.suivant.numero)}
                data-testid="chapitre-suivant"
                className="inline-flex min-h-12 items-center rounded-full border-2 border-encre px-5 font-bold hover:bg-encre hover:text-fond-carte"
              >
                {navigation.suivant.titre} →
              </Link>
            )}
          </nav>
        </div>
      </div>
    </div>
  );
}

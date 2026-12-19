import type { ReactNode } from "react";
import Link from "next/link";
import { BandeauErreur, Carte, EtatVide, Progression } from "@/components/ui";
import { tauxRemplissage } from "@/lib/auteurs/fiche";
import { listerAuteurs, type ListeAuteurs } from "@/lib/auteurs/service";
import { Reprise } from "./reprise";

export const dynamic = "force-dynamic";

const lien =
  "inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition-opacity hover:opacity-90";

/** LA LISTE DES AUTEURS : une fiche par nom, qui sert à tous ses livres. */
export default async function Auteurs({
  searchParams,
}: {
  searchParams: Promise<{ archives?: string }>;
}): Promise<ReactNode> {
  const { archives } = await searchParams;
  const voirArchives = archives === "1";
  let liste: ListeAuteurs;
  try {
    liste = await listerAuteurs();
  } catch {
    return (
      <BandeauErreur
        cause="Les fiches auteur ne peuvent pas être lues."
        reparation="Le dossier de la console n'est pas accessible. Vérifie qu'il existe et que tu peux y écrire, puis réessaie."
        action={
          <a href="/auteurs" className={`${lien} border border-bord bg-fond-carte`}>
            Réessayer
          </a>
        }
      />
    );
  }
  const actifs = liste.fiches.filter((f) => !f.archive);
  const archives_ = liste.fiches.filter((f) => f.archive);
  const affiches = voirArchives ? archives_ : actifs;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="font-edition text-3xl font-semibold tracking-tight">
            Les <i>auteurs</i>
          </h1>
          <p className="max-w-prose text-encre-douce">
            Une fiche par nom. Elle sert à tous ses livres.
          </p>
        </div>
        <Link href="/auteurs/nouveau" className={`${lien} bg-accent text-accent-encre`}>
          Nouvel auteur
        </Link>
      </div>

      {liste.abimes.length > 0 && (
        <div
          role="alert"
          className="rounded-[var(--radius-carte)] border border-danger/40 bg-danger-doux px-5 py-4"
        >
          <p className="font-medium text-danger">
            {liste.abimes.length === 1
              ? "Une fiche était illisible"
              : `${liste.abimes.length} fiches étaient illisibles`}
            , elle a été mise de côté sans être effacée. Ce message reste là tant qu'elle n'est pas
            réparée.
          </p>
          <p className="text-sm text-encre-douce">
            Les autres fiches ne sont pas touchées. Si tu veux la récupérer, le fichier est dans le
            dossier des auteurs, avec « abime » dans son nom.
          </p>
        </div>
      )}

      {liste.illisiblesPourLeMoment.length > 0 && (
        <div role="alert" className="rounded-[var(--radius-carte)] border border-bord px-5 py-4">
          <p className="font-medium">
            {liste.illisiblesPourLeMoment.length === 1
              ? "Une fiche n'a pas pu être lue cette fois-ci"
              : `${liste.illisiblesPourLeMoment.length} fiches n'ont pas pu être lues cette fois-ci`}
            .
          </p>
          <p className="text-sm text-encre-douce">
            Rien n'a été déplacé ni effacé. Recharge la page dans un instant.
          </p>
        </div>
      )}

      {affiches.length === 0 ? (
        voirArchives ? (
          <EtatVide
            titre="Aucun auteur archivé"
            explication="Les auteurs que tu archives apparaissent ici."
          />
        ) : (
          <EtatVide
            titre="Aucun auteur pour l'instant"
            explication="Crée ta première fiche : seul le nom est obligatoire, tu complètes quand tu veux."
            action={
              <Link href="/auteurs/nouveau" className={`${lien} bg-accent text-accent-encre`}>
                Nouvel auteur
              </Link>
            }
          />
        )
      ) : (
        <ul
          className="grid gap-4 md:grid-cols-2"
          aria-label={voirArchives ? "Auteurs archivés" : "Auteurs"}
        >
          {affiches.map((f) => (
            <li key={f.id}>
              <Carte className="space-y-4">
                <div>
                  <h2 className="font-edition text-xl font-semibold">{f.nom}</h2>
                  {f.phrase !== "" && <p className="text-encre-douce">{f.phrase}</p>}
                </div>
                <Progression valeur={tauxRemplissage(f)} libelle="Fiche remplie" />
                <Link
                  href={`/auteurs/${f.id}` as never}
                  className={`${lien} border border-bord bg-fond-carte`}
                >
                  Ouvrir la fiche
                  <span className="sr-only"> de {f.nom}</span>
                </Link>
              </Carte>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-start justify-between gap-6 border-t border-bord pt-6">
        <Reprise />
        {voirArchives ? (
          <Link href="/auteurs" className="text-sm underline">
            Voir les auteurs actifs
          </Link>
        ) : (
          archives_.length > 0 && (
            <Link href="/auteurs?archives=1" className="text-sm underline">
              Voir les {archives_.length} auteur{archives_.length > 1 ? "s" : ""} archivé
              {archives_.length > 1 ? "s" : ""}
            </Link>
          )
        )}
      </div>
    </div>
  );
}

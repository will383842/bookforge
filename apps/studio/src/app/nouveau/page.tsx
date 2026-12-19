import type { ReactNode } from "react";
import Link from "next/link";
import { BandeauErreur, EtatVide } from "@/components/ui";
import { phraseBrouillonsAbimes } from "@/lib/nouveau/controle";
import { listerBrouillons, type ListeBrouillons as Liste } from "@/lib/nouveau/depot";
import { BoutonCommencer, ListeBrouillons } from "./liste";

export const dynamic = "force-dynamic";

/**
 * NOUVEAU LIVRE (tâche 3.8d) : tes brouillons, et le bouton pour en commencer un. Rien ne
 * demande la base de données : les brouillons vivent dans le dossier de la console.
 */
export default async function NouveauLivre({
  searchParams,
}: {
  searchParams: Promise<{ probleme?: string }>;
}): Promise<ReactNode> {
  const { probleme } = await searchParams;
  let liste: Liste;
  try {
    liste = await listerBrouillons();
  } catch {
    return (
      <BandeauErreur
        cause="Les brouillons ne peuvent pas être lus."
        reparation="Le dossier de la console n'est pas accessible. Vérifie qu'il existe et que tu peux y écrire, puis réessaie."
        action={
          <Link
            href="/nouveau"
            className="inline-flex min-h-11 items-center rounded-full border-2 border-encre px-4 font-bold"
          >
            Réessayer
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="font-edition text-3xl font-semibold tracking-tight">
          Nouveau <i>livre</i>
        </h1>
        <p className="max-w-prose text-encre-douce">
          Neuf questions, une par écran. Tes réponses sont gardées au fur et à mesure : tu peux
          fermer et reprendre plus tard.
        </p>
      </div>

      {probleme === "1" && (
        <p role="status" className="text-danger">
          Le brouillon n'a pas pu être créé sur ce PC. Réessaie.
        </p>
      )}

      <BoutonCommencer />

      {liste.abimes.length > 0 && (
        <div className="rounded-[var(--radius-carte)] border border-danger/40 bg-danger-doux px-5 py-4">
          <p className="font-medium text-danger">{phraseBrouillonsAbimes(liste.abimes.length)}</p>
        </div>
      )}

      {liste.indisponibles.length > 0 && (
        <p role="status" data-testid="brouillons-indisponibles" className="text-danger">
          {liste.indisponibles.length === 1
            ? "Un brouillon ne peut pas être lu pour l'instant. Il n'est pas perdu : recharge la page dans un instant."
            : `${liste.indisponibles.length} brouillons ne peuvent pas être lus pour l'instant. Ils ne sont pas perdus : recharge la page dans un instant.`}
        </p>
      )}

      <section aria-labelledby="titre-brouillons" className="space-y-3">
        <h2 id="titre-brouillons" className="text-xl font-bold">
          Tes brouillons
        </h2>
        {liste.brouillons.length === 0 && liste.indisponibles.length === 0 ? (
          <EtatVide
            titre="Aucun brouillon"
            explication="Quand tu commenceras un livre, il apparaîtra ici jusqu'à son lancement."
          />
        ) : (
          <ListeBrouillons
            brouillons={liste.brouillons.map((b) => ({
              id: b.id,
              titre: b.titre,
              etape: b.etape,
              modifieLe: b.modifieLe,
            }))}
          />
        )}
      </section>

      <p className="text-sm text-encre-douce">
        Un livre déjà commencé avant cette console ?{" "}
        <Link href="/nouveau/ancien" className="underline">
          Ancien formulaire (anciens livres)
        </Link>
      </p>
    </div>
  );
}

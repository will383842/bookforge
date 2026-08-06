import type { ReactNode } from "react";
import Link from "next/link";
import { Badge, Carte, EtatVide, joindre } from "@/components/ui";
import { chargerJournal } from "@/lib/donnees";

export const dynamic = "force-dynamic";

/**
 * LE JOURNAL (docs/14 §2, « Autres ») : « AppEvents filtrables ».
 *
 * Le filtre passe par l'URL et non par un état local, pour la même raison que les onglets
 * de l'atelier : « journal des erreurs » est une vue qu'on partage, qu'on met en favori et
 * qu'on recharge après avoir réparé quelque chose. Un filtre en mémoire se perd au premier
 * rafraîchissement, c'est-à-dire précisément quand on en a besoin.
 */

const NIVEAUX = [
  { cle: "", libelle: "Tout", ton: "neutre" as const },
  { cle: "error", libelle: "Erreurs", ton: "danger" as const },
  { cle: "warn", libelle: "Avertissements", ton: "alerte" as const },
  { cle: "info", libelle: "Informations", ton: "neutre" as const },
];

export default async function Journal({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactNode> {
  const parametres = await searchParams;
  const brut = parametres.niveau;
  const niveau = typeof brut === "string" && NIVEAUX.some((n) => n.cle === brut) ? brut : "";

  const evenements = await chargerJournal(niveau === "" ? {} : { level: niveau });

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="font-edition text-3xl font-semibold tracking-tight">Journal</h1>
        <p className="text-encre-douce">
          Ce que l'usine a fait, dans l'ordre. Les deux cents derniers événements.
        </p>
      </div>

      <nav aria-label="Filtrer par niveau" className="flex flex-wrap gap-2">
        {NIVEAUX.map((option) => (
          <Link
            key={option.cle}
            href={option.cle === "" ? "/journal" : `/journal?niveau=${option.cle}`}
            data-testid={`filtre-${option.cle === "" ? "tout" : option.cle}`}
            aria-current={option.cle === niveau ? "page" : undefined}
            className={joindre(
              "rounded-full border px-3 py-1.5 text-sm transition-colors",
              option.cle === niveau
                ? "border-accent bg-accent-doux text-accent"
                : "border-bord text-encre-douce hover:bg-fond-doux hover:text-encre",
            )}
          >
            {option.libelle}
          </Link>
        ))}
      </nav>

      {evenements.length === 0 ? (
        <EtatVide
          titre={niveau === "" ? "Le journal est vide" : "Aucun événement à ce niveau"}
          explication="Les étapes du pipeline, les pauses de quota et les erreurs viennent s'inscrire ici au fil de l'eau."
        />
      ) : (
        <Carte className="p-0">
          <ul className="divide-y divide-bord" data-testid="liste-journal">
            {evenements.map((evenement) => (
              <li key={evenement.id} className="flex flex-wrap items-baseline gap-3 px-5 py-3">
                <time
                  dateTime={evenement.createdAt.toISOString()}
                  className="shrink-0 tabular-nums text-xs text-encre-douce"
                >
                  {evenement.createdAt.toLocaleString("fr-FR")}
                </time>
                <Badge ton={tonDuNiveau(evenement.level)}>{libelleNiveau(evenement.level)}</Badge>
                <code className="shrink-0 text-xs text-encre-douce">{evenement.scope}</code>
                <span className="min-w-48 flex-1">{evenement.message}</span>
              </li>
            ))}
          </ul>
        </Carte>
      )}
    </div>
  );
}

function tonDuNiveau(niveau: string): "danger" | "alerte" | "neutre" {
  if (niveau === "error") return "danger";
  if (niveau === "warn") return "alerte";
  return "neutre";
}

/** Les niveaux sont stockés en anglais ; ils s'affichent en français (docs/14 §1). */
function libelleNiveau(niveau: string): string {
  if (niveau === "error") return "erreur";
  if (niveau === "warn") return "avertissement";
  if (niveau === "info") return "information";
  return niveau;
}

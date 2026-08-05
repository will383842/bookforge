import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Badge, Bouton, Carte, Progression } from "@/components/ui";
import { StatutLivreBadge } from "@/components/statut-livre";
import { chargerLivre, progressionDuRun, statutDuLivre } from "@/lib/donnees";

export const dynamic = "force-dynamic";

/**
 * L'ATELIER DU LIVRE (docs/14 §2) — la page qui rassemble tout ce qu'on peut faire d'un
 * livre. Les onglets arrivent un par un ; celui-ci est le socle : l'identité du livre,
 * son statut vivant, et l'accès à la génération en cours.
 */
export default async function PageLivre({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const livre = await chargerLivre(id);
  if (livre === null) notFound();

  const run = livre.runs[0] ?? null;
  const chapitresFr = livre.chapters.filter((chapitre) => chapitre.language === "fr");
  const motsEcrits = chapitresFr.reduce(
    (total, chapitre) => total + (chapitre.currentVersion?.wordCount ?? 0),
    0,
  );
  const edition = livre.editions[0] ?? null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="font-edition text-3xl font-semibold tracking-tight">{livre.title}</h1>
          {livre.subtitle !== null && <p className="text-encre-douce">{livre.subtitle}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <StatutLivreBadge
              statut={statutDuLivre({
                statutLivre: livre.status,
                run: null,
                statutEdition: edition?.status ?? null,
              })}
            />
            <Badge>{livre.mold.name}</Badge>
            <Badge>{livre.persona.penName}</Badge>
          </div>
        </div>
        {run !== null && (
          <Link href={`/run/${run.id}`} data-testid="lien-generation">
            <Bouton variante="secondaire">Suivre la génération</Bouton>
          </Link>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Carte className="space-y-3">
          <h2 className="font-edition text-lg">Manuscrit</h2>
          <Progression
            valeur={livre.targetWords === 0 ? 0 : Math.min(1, motsEcrits / livre.targetWords)}
            libelle={`${motsEcrits.toLocaleString("fr-FR")} mots écrits`}
          />
          <p className="text-sm text-encre-douce">
            {chapitresFr.length} pièce{chapitresFr.length > 1 ? "s" : ""} en français
            {livre.chapters.length > chapitresFr.length
              ? ` · ${livre.chapters.length - chapitresFr.length} en anglais`
              : ""}
          </p>
        </Carte>

        <Carte className="space-y-2">
          <h2 className="font-edition text-lg">Visuels</h2>
          <p className="text-sm text-encre-douce">
            {livre.assets.filter((asset) => asset.approved).length} approuvé(s) sur{" "}
            {livre.assets.length}
          </p>
        </Carte>

        <Carte className="space-y-2">
          <h2 className="font-edition text-lg">Faits</h2>
          <p className="text-sm text-encre-douce">
            {livre.facts.filter((fait) => fait.critical).length} fait(s) critique(s) à valider sur{" "}
            {livre.facts.length}
          </p>
        </Carte>
      </div>

      {livre.editions.length > 0 && (
        <Carte className="space-y-3">
          <h2 className="font-edition text-lg">Éditions</h2>
          <ul className="space-y-2 text-sm">
            {livre.editions.map((editionLivre) => (
              <li key={editionLivre.id} className="flex flex-wrap items-center gap-3">
                <Badge ton={editionLivre.status === "ready" ? "succes" : "neutre"}>
                  {editionLivre.language} · {editionLivre.versionLabel}
                </Badge>
                <span className="text-encre-douce">
                  {editionLivre.exports.length} export(s)
                  {editionLivre.exports.some((exp) => exp.epubcheckOk === true)
                    ? " · epubcheck vert"
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        </Carte>
      )}

      {run !== null && (
        <p className="text-sm text-encre-douce">
          Dernier run : {run.kind} — {run.status}
          {run.status === "running" &&
            ` (${Math.round(progressionDuRun(null, []) * 100)} % — voir la timeline)`}
        </p>
      )}
    </div>
  );
}

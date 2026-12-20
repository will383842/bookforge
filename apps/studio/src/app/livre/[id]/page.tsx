import type { ReactNode } from "react";
import type { Route } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { chargerPieces, chargerQualite, etatDArchivage } from "@/lib/donnees";
import { libellePiece } from "@/lib/libelles";
import { origineEffective } from "@/lib/livres/serveur";
import { Archiver } from "./archiver";
import { Diff } from "./diff";
import { Editeur } from "./editeur";
import { Regenerer } from "./regenerer";

export const dynamic = "force-dynamic";

/**
 * ONGLET MANUSCRIT (docs/14 §2) : « sommaire à gauche, lecture au centre ; scores des
 * juges par chapitre en marge, cliquables vers les reproches cités » + « bouton régénérer
 * cette section avec consigne ».
 *
 * Les scores en marge ne sont pas un ornement : c'est la moitié de l'exigence UX 5 vue
 * depuis le manuscrit. En lisant un chapitre, on doit savoir ce que le Tribunal en a pensé
 * sans changer d'écran, et pouvoir atteindre le reproche cité en un clic. Sans eux, la
 * lecture et le jugement vivaient dans deux onglets qui ne se parlaient pas.
 *
 * L'éditeur Markdown en rendu riche et le diff entre versions restent la dette datée du
 * lot 8 (D-032). La LECTURE, elle, est complète.
 */
export default async function OngletManuscrit({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  // Un livre GitHub n'a pas de manuscrit dans la base locale : son accueil est le suivi.
  if ((await origineEffective(id)) === "github") redirect(`/livre/${id}/suivi` as Route);
  const [pieces, qualite, livre] = await Promise.all([
    chargerPieces(id, "fr"),
    chargerQualite(id),
    // Seulement l'état d'archivage : la carte du livre est déjà chargée par le layout, et
    // la recharger entière ici doublerait une requête lourde pour un booléen.
    etatDArchivage(id),
  ]);

  if (pieces.length === 0) {
    return (
      <EtatVide
        titre="Le manuscrit n'est pas encore écrit"
        explication="La génération produit les pièces une par une : préambule, introduction, chapitres, conclusion. Elles apparaîtront ici au fur et à mesure."
      />
    );
  }

  // Les verdicts sont rendus par POSITION de pièce : c'est la clé que le manuscrit connaît.
  const notes = new Map(
    qualite
      .filter((cible) => cible.piece !== null)
      .map((cible) => [cible.piece!.position, cible] as const),
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <nav aria-label="Sommaire" className="space-y-1 lg:sticky lg:top-6 lg:self-start">
        {pieces.map((piece) => {
          const note = notes.get(piece.position);
          return (
            <a
              key={piece.id}
              href={`#piece-${piece.position}`}
              className="block rounded-lg px-3 py-2 text-sm text-encre-douce hover:bg-fond-doux hover:text-encre"
            >
              <span className="flex items-baseline justify-between gap-2">
                <span>{piece.title}</span>
                {note !== undefined && (
                  <span
                    className={
                      note.passed ? "tabular-nums text-succes" : "tabular-nums text-alerte"
                    }
                  >
                    {note.score.toFixed(1)}
                  </span>
                )}
              </span>
              <span className="block text-xs">
                {(piece.currentVersion?.wordCount ?? 0).toLocaleString("fr-FR")} mots
              </span>
            </a>
          );
        })}
      </nav>

      <div className="space-y-8">
        {pieces.map((piece) => {
          const note = notes.get(piece.position);
          const reproches = note?.verdicts.flatMap((verdict) => verdict.charges) ?? [];
          return (
            <article key={piece.id} id={`piece-${piece.position}`} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-edition text-2xl">{piece.title}</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{libellePiece(piece.kind)}</Badge>
                  <Badge>
                    {piece._count.versions} version{piece._count.versions > 1 ? "s" : ""}
                  </Badge>
                  {note !== undefined && (
                    <Badge ton={note.passed ? "succes" : "alerte"}>
                      Tribunal {note.score.toFixed(2)}
                    </Badge>
                  )}
                </div>
              </div>

              {/* Les notes par juge, en marge, CLIQUABLES vers le reproche cité (UX 5). */}
              {note !== undefined && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {note.verdicts.map((verdict) => (
                    <Link
                      key={verdict.id}
                      href={`/livre/${id}/qualite#cible-${note.targetId}`}
                      className={
                        verdict.passed
                          ? "rounded-full bg-succes-doux px-2.5 py-1 text-xs text-succes"
                          : "rounded-full bg-alerte-doux px-2.5 py-1 text-xs text-alerte"
                      }
                    >
                      {verdict.judgeKey} {verdict.score.toFixed(1)}
                    </Link>
                  ))}
                  {reproches.length > 0 && (
                    <span className="text-xs text-encre-douce">
                      {reproches.length} reproche{reproches.length > 1 ? "s" : ""} cité
                      {reproches.length > 1 ? "s" : ""}
                    </span>
                  )}
                </div>
              )}

              {/* Le premier reproche est montré ICI, contre le texte : aller le chercher
                  dans un autre onglet, c'est ne pas le lire. */}
              {reproches[0] !== undefined && (
                <blockquote className="border-l-2 border-alerte pl-3 text-sm">
                  <p className="italic text-encre-douce">« {reproches[0].citation} »</p>
                  <p>{reproches[0].probleme}</p>
                </blockquote>
              )}

              <Carte>
                {/* Le pivot est affiché TEL QUEL : ses balises font partie du texte de
                    travail, et les masquer donnerait à relire autre chose que ce qui part
                    en fabrication. Le rendu riche viendra avec l'éditeur (D-032). */}
                <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap font-edition text-[0.95rem] leading-relaxed">
                  {piece.currentVersion?.content ?? "— pièce sans version courante —"}
                </pre>
              </Carte>

              {piece.currentVersion?.summary !== null &&
                piece.currentVersion?.summary !== undefined && (
                  <p className="text-sm text-encre-douce">
                    <span className="font-medium">Résumé de continuité :</span>{" "}
                    {piece.currentVersion.summary}
                  </p>
                )}

              {/* LE DIFF (docs/14 §2). Il vient AVANT l'éditeur : on regarde ce que la
                  dernière boucle a changé, PUIS on décide si l'on corrige. L'ordre suit le
                  geste réel, pas la structure des données. */}
              {piece.currentVersion !== null &&
                (() => {
                  // La version PRÉCÉDENTE est celle que la courante désigne par `diffFromId` :
                  // le chaînage est posé à l'écriture, donc il ne se recalcule pas ici — et il
                  // survit à un réordonnancement des versions par date.
                  const precedente = piece.versions.find(
                    (version) => version.id === piece.currentVersion?.diffFromId,
                  );
                  return precedente === undefined ? null : (
                    <Diff
                      avant={precedente.content}
                      apres={piece.currentVersion.content}
                      numeroAvant={precedente.number}
                      numeroApres={piece.currentVersion.number}
                    />
                  );
                })()}

              {/* L'ÉDITEUR (docs/14 §2, docs/06 §5). Il vient AVANT « régénérer » : corriger
                  soi-même ne coûte rien, régénérer coûte du quota — et l'ordre des boutons
                  est une recommandation qui ne se dit pas. */}
              {piece.currentVersion !== null && (
                <Editeur
                  bookId={id}
                  chapterId={piece.id}
                  contenu={piece.currentVersion.content}
                  numeroVersion={piece.currentVersion.number}
                  producedBy={piece.currentVersion.producedBy}
                />
              )}

              {piece.kind === "chapitre" && (
                <Regenerer bookId={id} position={piece.position} titre={piece.title} />
              )}
            </article>
          );
        })}
      </div>

      {/* La corbeille (docs/18 §4). En BAS de page et non dans l'en-tête : on ouvre un
          livre pour le lire, pas pour l'archiver. */}
      <Archiver bookId={id} archive={livre.archive} />
    </div>
  );
}

import type { ReactNode } from "react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { chargerPieces } from "@/lib/donnees";
import { libellePiece } from "@/lib/libelles";

export const dynamic = "force-dynamic";

/**
 * ONGLET MANUSCRIT (docs/14 §2) : « sommaire à gauche, lecture au centre ; scores des
 * juges par chapitre en marge, cliquables vers les reproches cités ».
 *
 * L'édition riche et le diff de versions arrivent avec l'éditeur (D-032, dette datée) ;
 * ce que cet onglet tient dès maintenant, c'est la LECTURE — le texte réellement en
 * base, pièce par pièce, avec son compte de mots et son historique de versions.
 */
export default async function OngletManuscrit({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const pieces = await chargerPieces(id, "fr");

  if (pieces.length === 0) {
    return (
      <EtatVide
        titre="Le manuscrit n'est pas encore écrit"
        explication="La génération produit les pièces une par une : préambule, introduction, chapitres, conclusion. Elles apparaîtront ici au fur et à mesure."
      />
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <nav aria-label="Sommaire" className="space-y-1 lg:sticky lg:top-6 lg:self-start">
        {pieces.map((piece) => (
          <a
            key={piece.id}
            href={`#piece-${piece.position}`}
            className="block rounded-lg px-3 py-2 text-sm text-encre-douce hover:bg-fond-doux hover:text-encre"
          >
            {piece.title}
            <span className="block text-xs">
              {(piece.currentVersion?.wordCount ?? 0).toLocaleString("fr-FR")} mots
            </span>
          </a>
        ))}
      </nav>

      <div className="space-y-8">
        {pieces.map((piece) => (
          <article key={piece.id} id={`piece-${piece.position}`} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-edition text-2xl">{piece.title}</h2>
              <div className="flex items-center gap-2">
                <Badge>{libellePiece(piece.kind)}</Badge>
                <Badge>
                  {piece._count.versions} version{piece._count.versions > 1 ? "s" : ""}
                </Badge>
              </div>
            </div>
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
          </article>
        ))}
      </div>
    </div>
  );
}

import type { ReactNode } from "react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { chargerPieces } from "@/lib/donnees";

export const dynamic = "force-dynamic";

/**
 * ONGLET TRADUCTION EN (docs/14 §2) : « vue côte à côte FR | EN, verrou des figKeys ».
 *
 * La vue côte à côte n'est pas un confort : docs/12 §2 impose que les balises de figure
 * soient IDENTIQUES des deux côtés — un `{{fig:...}}` traduit casse le lien vers l'image.
 * Mettre les deux textes en regard est ce qui rend ce contrôle vérifiable à l'œil, en plus
 * de la vérification mécanique post-T2.
 */
export default async function OngletTraduction({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const [fr, en] = await Promise.all([chargerPieces(id, "fr"), chargerPieces(id, "en")]);

  if (en.length === 0) {
    return (
      <EtatVide
        titre="Pas encore de version anglaise"
        explication="La traduction part du français validé : elle attend que le manuscrit ait passé le Tribunal."
      />
    );
  }

  const parPosition = new Map(fr.map((piece) => [piece.position, piece]));

  return (
    <div className="space-y-6">
      <p className="text-sm text-encre-douce">
        {en.length} pièce{en.length > 1 ? "s" : ""} traduite{en.length > 1 ? "s" : ""} sur{" "}
        {fr.length} en français. Les clés de figure ne se traduisent jamais : elles pointent vers
        les mêmes images que l'édition française.
      </p>

      {en.map((piece) => {
        const source = parPosition.get(piece.position);
        const figuresFr = clesDeFigure(source?.currentVersion?.content ?? "");
        const figuresEn = clesDeFigure(piece.currentVersion?.content ?? "");
        const identiques =
          figuresFr.length === figuresEn.length &&
          figuresFr.every((cle, rang) => cle === figuresEn[rang]);

        return (
          <section key={piece.id} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-edition text-xl">{piece.title}</h2>
              {/* Sans pièce française en regard, la comparaison n'a pas de côté gauche :
                  annoncer « 0 clé conservée » en VERT ferait passer une pièce orpheline
                  pour une pièce conforme. */}
              {source === undefined ? (
                <Badge ton="alerte">pièce absente en français — rien à comparer</Badge>
              ) : (
                <Badge ton={identiques ? "succes" : "danger"}>
                  {identiques
                    ? `${figuresEn.length} clé(s) de figure conservée(s)`
                    : "clés de figure divergentes"}
                </Badge>
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Panneau
                langue="Français"
                titre={source?.title ?? "— pièce absente en français —"}
                texte={source?.currentVersion?.content ?? null}
              />
              <Panneau
                langue="English"
                titre={piece.title}
                texte={piece.currentVersion?.content ?? null}
              />
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Panneau({
  langue,
  titre,
  texte,
}: {
  langue: string;
  titre: string;
  texte: string | null;
}): ReactNode {
  return (
    <Carte className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs uppercase tracking-wide text-encre-douce">{langue}</span>
        <span className="text-sm font-medium">{titre}</span>
      </div>
      <pre className="max-h-[24rem] overflow-auto whitespace-pre-wrap font-edition text-[0.9rem] leading-relaxed">
        {texte ?? "— aucune version —"}
      </pre>
    </Carte>
  );
}

/** Les clés `{{fig:...}}` dans l'ordre du texte — l'invariant que la traduction doit tenir. */
function clesDeFigure(texte: string): string[] {
  return [...texte.matchAll(/\{\{fig:([^}]+)\}\}/g)].map((trouve) => trouve[1] ?? "");
}

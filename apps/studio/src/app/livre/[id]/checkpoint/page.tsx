import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Carte, EtatVide } from "@/components/ui";
import {
  chargerFaits,
  chargerPieces,
  chargerPointDeControle,
  chargerQualite,
  chargerQuatrieme,
  enteteLivre,
  type CibleJugee,
} from "@/lib/donnees";
import { lireCouverture } from "@/lib/couverture";
import { Apercu } from "@/components/apercu";
import { libelleEdition } from "@/lib/libelles";
import { Decision } from "./decision";

export const dynamic = "force-dynamic";

/** Le nombre de faits critiques soumis à l'œil humain (docs/14 §2 : « 15 faits critiques »). */
const FAITS_A_RELIRE = 15;

/** Les extraits anglais du checkpoint allégé EN (docs/12 §2 : « 10 extraits à lire »). */
const EXTRAITS_EN = 10;

/**
 * LE POINT DE CONTRÔLE FINAL — « l'écran le plus important » (docs/14 §2).
 *
 * Il tient une promesse difficile : 30 à 45 minutes de lecture qui ne soient pas une corvée
 * de validation. D'où l'ordre des sections, qui n'est pas décoratif :
 *
 * 1. La synthèse qualité D'ABORD (exigence UX 5 : lisible en moins de deux minutes), pour
 *    savoir où regarder avant de lire.
 * 2. La lecture guidée ENSUITE : intro, conclusion, et surtout le MEILLEUR et le PIRE
 *    chapitre selon le Tribunal. Lire les deux extrêmes dit sur un livre ce que lire trois
 *    chapitres au hasard ne dira jamais.
 * 3. Les faits critiques, source d'un clic — c'est la responsabilité juridique de l'auteur.
 * 4. La couverture EN SITUATION, face avant et full-wrap déplié : « la 4e se relit là, pas
 *    ailleurs ».
 * 5. Les extraits anglais, puis la checklist Previewer.
 * 6. La décision, en dernier — jamais avant d'avoir montré ce sur quoi elle porte.
 */
export default async function PointDeControle({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const livre = await enteteLivre(id);
  if (livre === null) notFound();

  const [edition, piecesFr, piecesEn, faits, qualiteToutes, quatrieme] = await Promise.all([
    chargerPointDeControle(id),
    chargerPieces(id, "fr"),
    chargerPieces(id, "en"),
    chargerFaits(id),
    chargerQualite(id),
    chargerQuatrieme(id),
  ]);
  // Les deux tribunaux sont SÉPARÉS : mêler leurs notes ferait remonter une moyenne
  // française au-dessus d'un chapitre anglais recalé, et réciproquement.
  const qualite = qualiteToutes.filter((cible) => cible.language !== "en");
  const qualiteEn = qualiteToutes.filter((cible) => cible.language === "en");

  if (edition === null || piecesFr.length === 0) {
    return (
      <EtatVide
        titre="Le livre n'est pas prêt à être relu"
        explication="Le point de contrôle s'ouvre quand le manuscrit est écrit, jugé et fabriqué : il porte sur une édition, pas sur un brouillon."
        action={
          <Link href={`/livre/${id}`} className="text-sm text-accent underline">
            Retour au manuscrit
          </Link>
        }
      />
    );
  }

  const chapitres = qualite.filter(
    (cible) => cible.piece !== null && cible.piece.kind === "chapitre" && cible.language === "fr",
  );
  const meilleur = extreme(chapitres, "max");
  const pire = extreme(chapitres, "min");
  const noteGlobale =
    qualite.length === 0
      ? null
      : qualite.reduce((total, cible) => total + cible.score, 0) / qualite.length;
  const recales = qualite.filter((cible) => !cible.passed);

  const introduction = piecesFr.find((piece) => piece.kind === "introduction") ?? piecesFr[0];
  const conclusion =
    piecesFr.find((piece) => piece.kind === "conclusion") ?? piecesFr[piecesFr.length - 1];
  const parPosition = new Map(piecesFr.map((piece) => [piece.position, piece]));
  const critiques = faits.filter((fait) => fait.critical).slice(0, FAITS_A_RELIRE);

  const couverture = edition.covers[0];
  const composition = lireCouverture(couverture?.layers);

  const cibles = piecesFr.map((piece) => ({
    valeur: piece.id,
    libelle: `${piece.title} (${piece.kind})`,
  }));

  return (
    <div className="space-y-12" data-testid="ecran-checkpoint">
      <header className="space-y-2">
        <h1 className="font-edition text-3xl font-semibold">Point de contrôle final</h1>
        <p className="max-w-prose text-encre-douce">
          Comptez 30 à 45 minutes. Vous n'allez pas tout relire : vous allez lire ce qui décide —
          l'ouverture, la fin, les deux chapitres extrêmes, les faits engageants et la couverture
          telle qu'elle sera vue. La décision est en bas de page.
        </p>
        <div className="flex flex-wrap gap-2">
          <Badge ton="accent">
            Édition {edition.language} · {edition.versionLabel}
          </Badge>
          <Badge>{libelleEdition(edition.status)}</Badge>
        </div>
      </header>

      {/* 1 — la synthèse, lisible en moins de deux minutes (exigence UX 5) */}
      <section aria-labelledby="titre-synthese" className="space-y-4">
        <h2 id="titre-synthese" className="font-edition text-2xl">
          Ce que le Tribunal en dit
        </h2>
        <Carte className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-6">
            <p className="text-sm text-encre-douce">
              Note moyenne{" "}
              <span className="font-edition text-3xl tabular-nums text-encre">
                {noteGlobale === null ? "—" : noteGlobale.toFixed(2)}
              </span>
            </p>
            <p className="text-sm text-encre-douce">
              {qualite.length} cible{qualite.length > 1 ? "s" : ""} jugée
              {qualite.length > 1 ? "s" : ""}
            </p>
            <p className="text-sm text-encre-douce">
              {/* « Aucune sous le seuil » quand AUCUN verdict n'a été rendu serait la
                  phrase la plus dangereuse du produit : un vert sur l'écran qui décide de
                  publier, prononcé par un tribunal qui n'a pas siégé. */}
              {qualite.length === 0
                ? "aucun verdict rendu pour ce run"
                : recales.length === 0
                  ? "aucune sous le seuil"
                  : `${recales.length} encore sous le seuil`}
            </p>
          </div>
          {recales.length > 0 && (
            <ul className="space-y-1 text-sm">
              {recales.map((cible) => (
                <li key={cible.targetId} className="text-alerte">
                  {cible.libelle} — {cible.score.toFixed(2)}
                </li>
              ))}
            </ul>
          )}
          <Link href={`/livre/${id}/qualite`} className="text-sm text-accent underline">
            Voir chaque note et le reproche cité qui la justifie →
          </Link>
        </Carte>
      </section>

      {/* 2 — la lecture guidée */}
      <section aria-labelledby="titre-lecture" className="space-y-4">
        <h2 id="titre-lecture" className="font-edition text-2xl">
          La lecture guidée
        </h2>
        <Extrait titre="L'ouverture" piece={introduction} />
        {meilleur !== null && (
          <Extrait
            titre={`Le chapitre le mieux noté — ${meilleur.score.toFixed(2)}`}
            piece={parPosition.get(meilleur.piece?.position ?? -1)}
          />
        )}
        {pire !== null && (
          <Extrait
            titre={`Le chapitre le moins bien noté — ${pire.score.toFixed(2)}`}
            piece={parPosition.get(pire.piece?.position ?? -1)}
            avertissement="C'est ici que se joue votre décision : si ce chapitre passe, le livre passe."
          />
        )}
        <Extrait titre="La fin" piece={conclusion} />
      </section>

      {/* 3 — les faits critiques (N.1) */}
      <section aria-labelledby="titre-faits" className="space-y-4">
        <h2 id="titre-faits" className="font-edition text-2xl">
          Les faits qui vous engagent
        </h2>
        {critiques.length === 0 ? (
          <p className="text-sm text-encre-douce">
            Aucun fait n'a été marqué critique pour ce livre.
          </p>
        ) : (
          <ul className="space-y-3">
            {critiques.map((fait) => (
              <li key={fait.id}>
                <Carte className="space-y-2">
                  <p className="max-w-prose">{fait.claim}</p>
                  {fait.sourceQuote !== null && (
                    <blockquote className="border-l-2 border-bord pl-3 text-sm italic text-encre-douce">
                      « {fait.sourceQuote} »
                    </blockquote>
                  )}
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <a
                      href={fait.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-accent underline"
                    >
                      {fait.sourceTitle}
                    </a>
                    {fait.crossChecked && <Badge ton="succes">recoupé</Badge>}
                    <Badge>fiabilité {fait.reliability}/5</Badge>
                  </div>
                </Carte>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 4 — la couverture en situation, face avant ET full-wrap (docs/11 §4) */}
      <section aria-labelledby="titre-couverture" className="space-y-4">
        <h2 id="titre-couverture" className="font-edition text-2xl">
          La couverture telle qu'elle sera vue
        </h2>
        {couverture === undefined ? (
          <p className="text-sm text-encre-douce">Aucune couverture composée pour cette édition.</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <Carte className="space-y-2">
              <h3 className="font-medium">Face avant — vignette Amazon</h3>
              <p className="text-sm text-encre-douce">
                C'est à cette taille que l'acheteur décide. Le titre doit rester lisible à 80 pixels
                de large.
              </p>
              <div className="flex items-end gap-4">
                <Apercu
                  chemin={couverture.finalAsset?.filePath ?? composition?.fichiers.ebookJpg ?? null}
                  alt={`Couverture de « ${livre.title} », vignette de 80 pixels`}
                  className="h-32 w-20 rounded border border-bord"
                  absent={livre.title}
                />
                <span className="text-xs text-encre-douce">80 px</span>
              </div>
            </Carte>
            <Carte className="space-y-2">
              <h3 className="font-medium">Full-wrap déplié — la 4e de couverture</h3>
              {composition === null ? (
                <p className="text-sm text-alerte">
                  La composition enregistrée n'est pas exploitable : ni géométrie, ni compte de
                  pages. Ne validez pas ce livre avant de l'avoir recomposée.
                </p>
              ) : (
                <p className="text-sm text-encre-douce">
                  {composition.geometrie.widthMm.toFixed(1)} ×{" "}
                  {composition.geometrie.heightMm.toFixed(1)} mm, dos{" "}
                  {composition.geometrie.spineMm.toFixed(2)} mm pour {composition.pagesDeReference}{" "}
                  pages.
                </p>
              )}
              {quatrieme === null ? (
                <p className="text-sm text-encre-douce">
                  Le texte de 4e n'est pas composé : le panneau arrière partirait muet.
                </p>
              ) : (
                <div
                  className="space-y-2 rounded-lg bg-fond-doux p-3 text-sm"
                  data-testid="quatrieme-checkpoint"
                >
                  <p className="font-medium">{quatrieme.hook}</p>
                  <p>{quatrieme.pitch}</p>
                  <p className="text-xs text-encre-douce">
                    {quatrieme.motsReels} mots sur le panneau arrière.
                  </p>
                </div>
              )}
              <Link href={`/livre/${id}/couverture`} className="text-sm text-accent underline">
                Voir les deux vues et les zones de sécurité →
              </Link>
            </Carte>
          </div>
        )}
      </section>

      {/* 5 — les extraits anglais */}
      <section aria-labelledby="titre-en" className="space-y-4">
        <h2 id="titre-en" className="font-edition text-2xl">
          L'édition anglaise
        </h2>
        {piecesEn.length === 0 ? (
          <p className="text-sm text-encre-douce">Ce livre n'a pas de version anglaise.</p>
        ) : (
          <>
            {/* docs/12 §2 : l'édition EN a « son propre checkpoint humain (allégé : rapport
                qualité EN + 10 extraits à lire) ». Il vit ICI plutôt que sur un écran à
                part : une décision se prend sur un livre, pas sur une langue. */}
            <Carte className="space-y-2">
              <h3 className="font-medium">Ce que le Tribunal anglais en dit</h3>
              {qualiteEn.length === 0 ? (
                <p className="text-sm text-alerte">
                  Aucun verdict anglais : la version EN n'a pas encore été jugée. Ne la publiez pas
                  sur la foi du seul jugement français.
                </p>
              ) : (
                <>
                  <p className="text-sm text-encre-douce">
                    Note moyenne{" "}
                    <span className="font-edition text-2xl tabular-nums text-encre">
                      {(
                        qualiteEn.reduce((total, cible) => total + cible.score, 0) /
                        qualiteEn.length
                      ).toFixed(2)}
                    </span>{" "}
                    sur {qualiteEn.length} cible{qualiteEn.length > 1 ? "s" : ""} ·{" "}
                    {qualiteEn.filter((cible) => !cible.passed).length} sous le seuil
                  </p>
                  <ul className="space-y-1 text-sm">
                    {qualiteEn
                      .filter((cible) => !cible.passed)
                      .map((cible) => (
                        <li key={cible.targetId} className="text-alerte">
                          {cible.libelle} — {cible.score.toFixed(2)}
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </Carte>

            {/* DIX extraits, pas un : c'est le chiffre du dossier, et il n'est pas
                arbitraire — un seul extrait ne dit rien du ton d'une traduction. */}
            {piecesEn.slice(0, EXTRAITS_EN).map((piece) => (
              <Extrait key={piece.id} titre={piece.title} piece={piece} court />
            ))}
            {piecesEn.length > EXTRAITS_EN && (
              <p className="text-sm text-encre-douce">
                {piecesEn.length - EXTRAITS_EN} autre
                {piecesEn.length - EXTRAITS_EN > 1 ? "s" : ""} pièce
                {piecesEn.length - EXTRAITS_EN > 1 ? "s" : ""} non montrée
                {piecesEn.length - EXTRAITS_EN > 1 ? "s" : ""} ici — le miroir complet est dans
                l'onglet Traduction.
              </p>
            )}
            <Link href={`/livre/${id}/traduction`} className="text-sm text-accent underline">
              Voir le miroir FR | EN complet →
            </Link>
          </>
        )}
      </section>

      {/* 6 — la checklist Previewer */}
      <section aria-labelledby="titre-previewer" className="space-y-4">
        <h2 id="titre-previewer" className="font-edition text-2xl">
          Avant l'envoi chez KDP
        </h2>
        <Carte>
          <ul className="space-y-2 text-sm">
            {[
              "Ouvrir l'EPUB dans le Previewer Kindle et feuilleter dix pages au hasard.",
              "Vérifier le sommaire cliquable et le retour au sommaire depuis un chapitre.",
              "Regarder deux schémas en mode e-ink (niveaux de gris) : le texte des figures doit rester lisible.",
              "Ouvrir le PDF intérieur et contrôler que chaque chapitre démarre sur une page de droite.",
              "Poser la couverture full-wrap sur le gabarit KDP : rien d'important dans les 6 mm de rogne.",
              "Relire la 4e de couverture à voix haute — c'est le texte le plus lu du livre après le titre.",
            ].map((ligne) => (
              <li key={ligne} className="flex gap-3">
                <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" />
                <span>{ligne}</span>
              </li>
            ))}
          </ul>
        </Carte>
      </section>

      <Decision
        bookId={id}
        editionId={edition.id}
        cibles={cibles}
        dejaDecide={edition.status === "awaiting_review" ? null : edition.status}
      />
    </div>
  );
}

function extreme(cibles: CibleJugee[], sens: "max" | "min"): CibleJugee | null {
  if (cibles.length === 0) return null;
  return cibles.reduce((retenu, cible) =>
    sens === "max"
      ? cible.score > retenu.score
        ? cible
        : retenu
      : cible.score < retenu.score
        ? cible
        : retenu,
  );
}

/** Un extrait de lecture — 2 500 caractères, de quoi juger un ton sans relire le livre. */
function Extrait({
  titre,
  piece,
  avertissement,
  court = false,
}: {
  titre: string;
  piece: { title: string; currentVersion: { content: string } | null } | undefined;
  avertissement?: string;
  /** Extrait court : dix d'affilée, on juge un ton, pas un chapitre entier. */
  court?: boolean;
}): ReactNode {
  if (piece === undefined) return null;
  const texte = piece.currentVersion?.content ?? "";
  const plafond = court ? 900 : 2500;
  const extrait = texte.length > plafond ? `${texte.slice(0, plafond)}…` : texte;
  return (
    <Carte className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="font-medium">{titre}</h3>
        <span className="text-sm text-encre-douce">{piece.title}</span>
      </div>
      {avertissement !== undefined && <p className="text-sm text-alerte">{avertissement}</p>}
      <pre className="max-h-[26rem] overflow-auto whitespace-pre-wrap font-edition text-[0.95rem] leading-relaxed">
        {extrait === "" ? "— pièce sans texte —" : extrait}
      </pre>
    </Carte>
  );
}

import type { ReactNode } from "react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { chargerEditions } from "@/lib/donnees";

export const dynamic = "force-dynamic";

const LIBELLES: Record<string, string> = {
  epub: "EPUB 3 (Kindle)",
  pdf_print: "PDF intérieur (broché)",
  cover_ebook: "Couverture ebook",
  cover_print: "Couverture broché (full-wrap)",
  aplus: "Contenu A+",
  audio: "Audio",
};

/**
 * ONGLET EXPORTS (docs/14 §2) : « les fichiers produits, leur poids, leurs contrôles ».
 *
 * Un export sans son résultat de contrôle n'est pas une information exploitable : c'est
 * `epubcheckOk` qui dit si le fichier passera KDP. Un contrôle NON EXÉCUTÉ est affiché
 * comme tel — jamais comme un succès (doctrine du projet : « un contrôle absent n'est pas
 * un contrôle vert »).
 */
export default async function OngletExports({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const editions = await chargerEditions(id);
  const avecExports = editions.filter((edition) => edition.exports.length > 0);

  if (avecExports.length === 0) {
    return (
      <EtatVide
        titre="Aucun fichier produit"
        explication="La fabrication produit l'EPUB, le PDF intérieur et les couvertures une fois le manuscrit validé."
      />
    );
  }

  return (
    <div className="space-y-6">
      {avecExports.map((edition) => (
        <Carte key={edition.id} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-edition text-xl">
              Édition {edition.language} · {edition.versionLabel}
            </h2>
            <Badge ton={edition.status === "ready" ? "succes" : "neutre"}>{edition.status}</Badge>
          </div>

          <ul className="divide-y divide-bord">
            {edition.exports.map((fichier) => (
              <li key={fichier.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="min-w-56 font-medium">
                  {LIBELLES[fichier.type] ?? fichier.type}
                </span>
                <span className="tabular-nums text-encre-douce">{poids(fichier.sizeBytes)}</span>
                {fichier.epubcheckOk === true && <Badge ton="succes">epubcheck : 0 erreur</Badge>}
                {fichier.epubcheckOk === false && <Badge ton="danger">epubcheck : refusé</Badge>}
                {fichier.epubcheckOk === null && fichier.type === "epub" && (
                  <Badge ton="alerte">epubcheck NON EXÉCUTÉ</Badge>
                )}
                <code className="w-full break-all text-xs text-encre-douce">
                  {fichier.filePath}
                </code>
              </li>
            ))}
          </ul>
        </Carte>
      ))}
    </div>
  );
}

function poids(octets: number): string {
  const mo = octets / (1024 * 1024);
  if (mo >= 1) return `${mo.toFixed(1)} Mo`;
  return `${Math.round(octets / 1024)} Ko`;
}

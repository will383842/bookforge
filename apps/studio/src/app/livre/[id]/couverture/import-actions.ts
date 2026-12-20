"use server";

/**
 * IMPORT D'UN FOND DE COUVERTURE (docs/11 §3 : « import manuel drag & drop »).
 *
 * Ce que cette action fait, et l'ordre compte : elle JUGE l'image, l'écrit sous la racine
 * de données, crée l'`Asset`, le lie au `CoverDesign` de l'édition, et pose enfin une ligne
 * `CommandQueue`. Elle ne compose rien et ne rend rien — le Studio n'exécute pas (docs/02
 * §3). Composer un full-wrap demande Chromium ; c'est le travail du worker.
 *
 * Pourquoi l'écriture du fichier est ICI et pas dans le worker : une image téléversée est
 * une DONNÉE qui arrive, pas une étape de pipeline. La faire transiter par la file
 * obligerait à porter des mégaoctets dans une charge utile JSON, ce que `CommandQueue`
 * n'est pas fait pour tenir. Le worker reçoit un identifiant d'`Asset` ; le fichier est
 * déjà là.
 *
 * REFUS AVANT ÉCRITURE. Une image trop petite ou d'un format illisible est refusée avant
 * de toucher au disque : accepter puis échouer à la composition laisserait un fichier
 * orphelin dans la racine de données de l'utilisateur, et une couverture cassée à
 * expliquer trois écrans plus loin.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { errorMessage, getPaths } from "@bookforge/shared";
// Le MODULE, jamais le baril. `@bookforge/visuals` réexporte l'atelier complet — Playwright,
// Sharp, Mermaid, Chart.js — pour une fonction PURE de quelques lignes : le Studio n'a rien
// à faire de ces dépendances, et le bundler de Next échouait à résoudre les imports en `.js`
// du baril (build cassé, studio servi dans sa version précédente sans que rien ne le dise).
import { jugerCouvertureComplete, jugerFondImporte } from "@bookforge/visuals/cover/fond-importe";
import { lireCouverture } from "@/lib/couverture";
import { poserCommande, prisma } from "@/lib/donnees";
import { dimensionsImage } from "@/lib/image-entete";

/** Plafond de taille : au-delà, c'est un fichier de production, pas une couverture. */
const TAILLE_MAX_OCTETS = 40 * 1024 * 1024;

const entreeSchema = z
  .object({
    bookId: z.string().min(1),
    editionId: z.string().min(1),
    /**
     * « fond » : l'image est la matière, les textes sont composés par-dessus (l'écran
     * historique). « complete » : l'image EST la couverture — titre, dos et 4e compris —
     * et rien ne sera composé dessus, hors le cartouche blanc du code-barres que KDP
     * imprimera de toute façon.
     */
    mode: z.enum(["fond", "complete"]).default("fond"),
  })
  .strict();

export type ResultatImportFond = { erreur?: string; message?: string; avertissement?: string };

/** Extension de fichier d'un type MIME accepté — jamais celle du nom fourni par le client. */
function extensionDe(mimeType: string): string {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "jpg";
}

export async function importerFondCouverture(
  _precedent: ResultatImportFond | undefined,
  donnees: FormData,
): Promise<ResultatImportFond> {
  const parse = entreeSchema.safeParse({
    bookId: donnees.get("bookId"),
    editionId: donnees.get("editionId"),
    mode: donnees.get("mode") ?? "fond",
  });
  if (!parse.success) {
    return { erreur: "Livre ou édition manquant : rechargez la page." };
  }
  const { bookId, editionId, mode } = parse.data;

  const fichier = donnees.get("fond");
  if (!(fichier instanceof File) || fichier.size === 0) {
    return { erreur: "Choisissez une image à importer." };
  }
  if (fichier.size > TAILLE_MAX_OCTETS) {
    return {
      erreur: `Fichier trop lourd : ${Math.round(fichier.size / 1024 / 1024)} Mo, maximum ${TAILLE_MAX_OCTETS / 1024 / 1024} Mo.`,
    };
  }

  const octets = Buffer.from(await fichier.arrayBuffer());
  const dimensions = dimensionsImage(octets);
  if (dimensions === undefined) {
    return {
      erreur:
        "Image illisible : le fichier n'est ni un PNG, ni un JPEG, ni un WebP reconnaissable. " +
        "Réenregistrez-le dans l'un de ces formats.",
    };
  }

  // Le TYPE est déduit du contenu, jamais du `type` annoncé par le navigateur : un client
  // peut annoncer ce qu'il veut, et c'est l'octet qui décide de ce que Chromium saura poser.
  const mimeType =
    octets.readUInt32BE(0) === 0x89504e47
      ? "image/png"
      : octets.toString("ascii", 8, 12) === "WEBP"
        ? "image/webp"
        : "image/jpeg";

  try {
    const db = prisma();
    const edition = await db.edition.findFirst({
      where: { id: editionId, bookId },
      select: { id: true, book: { select: { deletedAt: true } } },
    });
    if (edition === null) return { erreur: "Édition introuvable pour ce livre." };
    // Un livre archivé ne reçoit plus rien : le refus tombe avant toute écriture.
    if (edition.book.deletedAt !== null) {
      return { erreur: "Ce livre est archivé. Restaure-le avant de changer sa couverture." };
    }

    const design = await db.coverDesign.findFirst({
      where: { editionId: edition.id },
      select: { id: true, layers: true },
    });

    /**
     * Le juge du mode. Une couverture COMPLÈTE porte du texte placé : ses proportions
     * doivent être celles du gabarit, et le refus se donne À L'IMPORT, avec les cotes,
     * pas trois écrans plus loin dans un run échoué. La géométrie vient de la dernière
     * composition archivée ; si le livre n'en a pas encore, le contrôle des proportions
     * attendra la recomposition — le worker rejoue le même juge sur la géométrie du jour.
     */
    const geometrie = design === null ? null : (lireCouverture(design.layers)?.geometrie ?? null);
    const verdict =
      mode === "complete" && geometrie !== null
        ? jugerCouvertureComplete({
            mimeType,
            largeurPx: dimensions.largeur,
            hauteurPx: dimensions.hauteur,
            geometry: { widthMm: geometrie.widthMm, heightMm: geometrie.heightMm },
          })
        : jugerFondImporte({
            mimeType,
            largeurPx: dimensions.largeur,
            hauteurPx: dimensions.hauteur,
          });
    if (!verdict.accepte) return { erreur: verdict.refus ?? "Image refusée." };

    const dossier = join(getPaths().bookAssets(bookId), "couverture");
    mkdirSync(dossier, { recursive: true });
    // Le nom porte l'ÉDITION : deux éditions d'un même livre peuvent avoir deux fonds, et
    // un nom unique par livre les ferait s'écraser en silence.
    const chemin = join(dossier, `fond-importe-${edition.id}.${extensionDe(mimeType)}`);
    writeFileSync(chemin, octets);

    const figKey = `fond-importe-${edition.id}`;
    // Le TYPE de l'asset porte le mode : c'est lui que le worker lit pour savoir s'il
    // compose des textes par-dessus (« cover_background ») ou rien (« cover_complete »).
    const typeAsset = mode === "complete" ? "cover_complete" : "cover_background";
    const existant = await db.asset.findFirst({
      where: { bookId, figKey },
      select: { id: true },
    });
    const asset =
      existant === null
        ? await db.asset.create({
            data: {
              bookId,
              figKey,
              chapterPosition: null,
              type: typeAsset,
              source: "import",
              sourceCode: null,
              filePath: chemin,
              altText: null,
              caption: null,
              einkChecked: false,
              // L'approbation appartient à J11, qui jugera la couverture COMPOSÉE. Une
              // image importée n'est pas une couverture : c'est sa matière.
              approved: false,
            },
            select: { id: true },
          })
        : await db.asset.update({
            where: { id: existant.id },
            // Le type SUIT le mode du dépôt : réimporter en « fond » après un essai en
            // « couverture complète » doit rendre les textes composés, et inversement.
            data: { filePath: chemin, source: "import", approved: false, type: typeAsset },
            select: { id: true },
          });

    if (design === null) {
      // Pas encore de composition : on enregistre quand même le choix. La première
      // composition le lira — perdre l'import parce que le livre n'en est pas là serait
      // punir l'utilisateur d'avoir été en avance.
      await db.coverDesign.create({
        data: { editionId: edition.id, layers: {} as never, chosenBgAssetId: asset.id },
      });
    } else {
      await db.coverDesign.update({
        where: { id: design.id },
        data: { chosenBgAssetId: asset.id },
      });
    }

    await poserCommande({
      command: "import-cover-background",
      bookId,
      editionId: edition.id,
      assetId: asset.id,
    });

    revalidatePath(`/livre/${bookId}/couverture`);
    return {
      message:
        mode === "complete"
          ? `Couverture complète importée (${dimensions.largeur} × ${dimensions.hauteur} px). ` +
            `Les fichiers sont en cours de refabrication : aucun texte ne sera composé sur ` +
            `votre image — seul le cartouche blanc du code-barres KDP est ajouté sur la 4e.`
          : `Fond importé (${dimensions.largeur} × ${dimensions.hauteur} px). ` +
            `La couverture est en cours de recomposition : le titre et l'auteur seront posés par-dessus.`,
      ...(verdict.avertissement === undefined ? {} : { avertissement: verdict.avertissement }),
    };
  } catch (error) {
    return { erreur: errorMessage(error) };
  }
}

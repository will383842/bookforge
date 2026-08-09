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
import { jugerFondImporte } from "@bookforge/visuals/cover/fond-importe";
import { poserCommande, prisma } from "@/lib/donnees";
import { dimensionsImage } from "@/lib/image-entete";

/** Plafond de taille : au-delà, c'est un fichier de production, pas une couverture. */
const TAILLE_MAX_OCTETS = 40 * 1024 * 1024;

const entreeSchema = z
  .object({
    bookId: z.string().min(1),
    editionId: z.string().min(1),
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
  });
  if (!parse.success) {
    return { erreur: "Livre ou édition manquant : rechargez la page." };
  }
  const { bookId, editionId } = parse.data;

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

  const verdict = jugerFondImporte({
    mimeType,
    largeurPx: dimensions.largeur,
    hauteurPx: dimensions.hauteur,
  });
  if (!verdict.accepte) return { erreur: verdict.refus ?? "Image refusée." };

  try {
    const db = prisma();
    const edition = await db.edition.findFirst({
      where: { id: editionId, bookId },
      select: { id: true },
    });
    if (edition === null) return { erreur: "Édition introuvable pour ce livre." };

    const dossier = join(getPaths().bookAssets(bookId), "couverture");
    mkdirSync(dossier, { recursive: true });
    // Le nom porte l'ÉDITION : deux éditions d'un même livre peuvent avoir deux fonds, et
    // un nom unique par livre les ferait s'écraser en silence.
    const chemin = join(dossier, `fond-importe-${edition.id}.${extensionDe(mimeType)}`);
    writeFileSync(chemin, octets);

    const figKey = `fond-importe-${edition.id}`;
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
              type: "cover_background",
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
            data: { filePath: chemin, source: "import", approved: false },
            select: { id: true },
          });

    const design = await db.coverDesign.findFirst({
      where: { editionId: edition.id },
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
        `Fond importé (${dimensions.largeur} × ${dimensions.hauteur} px). ` +
        `La couverture est en cours de recomposition : le titre et l'auteur seront posés par-dessus.`,
      ...(verdict.avertissement === undefined ? {} : { avertissement: verdict.avertissement }),
    };
  } catch (error) {
    return { erreur: errorMessage(error) };
  }
}

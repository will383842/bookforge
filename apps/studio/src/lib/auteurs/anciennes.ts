import "server-only";

/**
 * « Reprendre mes anciennes fiches » (tâche 3.8m, point 6) : LIT `AuthorPersona`, ne
 * l'écrit JAMAIS, et crée des fiches locales. Base éteinte = message simple, rien de cassé.
 *
 * Reprise prudente : la bio d'un ancien persona va dans le « texte en vrac » (on ne sait pas
 * de quelle rubrique elle relève, et on n'invente pas de découpage). `photoPath` est un
 * chemin de disque : il n'est pas lu (une photo se rajoute à la main, avec sa case).
 */

import { prisma } from "../donnees";
import { creerAuteur, listerAuteurs } from "./service";
import { saisieSchema } from "./fiche";

export interface BilanReprise {
  message: string;
  reprises: number;
}

const DELAI_MS = 5000;

export async function reprendreAnciennesFiches(): Promise<BilanReprise> {
  let anciennes: { penName: string; bio: string; pageUrl: string | null; sameAs: string[] }[];
  try {
    anciennes = await Promise.race([
      prisma().authorPersona.findMany({
        where: { deletedAt: null },
        select: { penName: true, bio: true, pageUrl: true, sameAs: true },
        orderBy: { penName: "asc" },
      }),
      new Promise<never>((_, rejette) => setTimeout(() => rejette(new Error("délai")), DELAI_MS)),
    ]);
  } catch {
    return {
      message:
        "Les anciennes fiches ne sont pas joignables pour le moment (la base de données est éteinte). Rien n'a été repris ; tu peux continuer sans.",
      reprises: 0,
    };
  }
  const { fiches } = await listerAuteurs();
  const connus = new Set(fiches.map((f) => f.nom.trim().toLocaleLowerCase("fr")));
  let reprises = 0;
  let ignorees = 0;
  for (const a of anciennes) {
    if (connus.has(a.penName.trim().toLocaleLowerCase("fr"))) continue;
    const site =
      a.pageUrl !== null && saisieSchema.shape.site.safeParse(a.pageUrl).success ? a.pageUrl : "";
    const r = await creerAuteur({
      nom: a.penName,
      vrac: a.bio,
      site,
      profils: a.sameAs.slice(0, 10),
    });
    if (r.ok) reprises++;
    else ignorees++;
  }
  if (anciennes.length === 0)
    return { message: "Il n'y a aucune ancienne fiche à reprendre.", reprises: 0 };
  const parts = [`${reprises} fiche${reprises > 1 ? "s" : ""} reprise${reprises > 1 ? "s" : ""}`];
  const deja = anciennes.length - reprises - ignorees;
  if (deja > 0) parts.push(`${deja} déjà présente${deja > 1 ? "s" : ""}`);
  if (ignorees > 0)
    parts.push(`${ignorees} non reprise${ignorees > 1 ? "s" : ""} (contenu refusé)`);
  return {
    message: `${parts.join(", ")}. Relis chaque fiche : l'ancienne biographie est dans « Texte en vrac ».`,
    reprises,
  };
}

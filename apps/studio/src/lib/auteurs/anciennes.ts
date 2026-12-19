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
import { LIMITES, saisieSchema } from "./fiche";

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
  const cle = (nom: string): string => nom.trim().toLocaleLowerCase("fr");
  const connus = new Set(fiches.map((f) => cle(f.nom)));
  let reprises = 0;
  let ignorees = 0;
  const ecartes: string[] = [];
  for (const a of anciennes) {
    // Deux anciens auteurs de même nom : une seule fiche (les suivants comptent « déjà présente »).
    if (connus.has(cle(a.penName))) continue;
    let site = "";
    if (a.pageUrl !== null && a.pageUrl.trim() !== "") {
      if (saisieSchema.shape.site.safeParse(a.pageUrl).success) site = a.pageUrl;
      else ecartes.push(`Adresse du site de « ${a.penName} » écartée (adresse invalide).`);
    }
    const valides = a.sameAs.filter(
      (p) => p.length <= LIMITES.profil && !p.includes("\0") && p.trim() !== "",
    );
    const gardes = valides.slice(0, LIMITES.profils);
    const retires = a.sameAs.length - gardes.length;
    if (retires > 0) {
      ecartes.push(
        `${retires} profil${retires > 1 ? "s" : ""} de « ${a.penName} » écarté${retires > 1 ? "s" : ""} (trop long, vide ou au-delà de dix).`,
      );
    }
    const r = await creerAuteur(
      { nom: a.penName, vrac: a.bio, site, profils: gardes },
      { aRelire: true },
    );
    if (r.ok) {
      reprises++;
      connus.add(cle(a.penName));
    } else {
      ignorees++;
      // La fiche n'a pas été créée : les valeurs écartées pour elle ne comptent pas.
      while (ecartes.length > 0 && ecartes[ecartes.length - 1]!.includes(`« ${a.penName} »`)) {
        ecartes.pop();
      }
    }
  }
  if (anciennes.length === 0)
    return { message: "Il n'y a aucune ancienne fiche à reprendre.", reprises: 0 };
  const parts = [`${reprises} fiche${reprises > 1 ? "s" : ""} reprise${reprises > 1 ? "s" : ""}`];
  const deja = anciennes.length - reprises - ignorees;
  if (deja > 0) parts.push(`${deja} déjà présente${deja > 1 ? "s" : ""}`);
  if (ignorees > 0)
    parts.push(`${ignorees} non reprise${ignorees > 1 ? "s" : ""} (contenu refusé)`);
  let message = `${parts.join(", ")}.`;
  if (ecartes.length > 0) message += ` ${ecartes.join(" ")}`;
  if (reprises > 0) {
    message += ` Chaque fiche reprise est à relire : l'ancienne biographie est dans « Texte en vrac », et rien n'en est utilisé avant ta validation.`;
  }
  return { message, reprises };
}

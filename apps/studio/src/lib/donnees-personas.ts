import "server-only";

/**
 * LES LECTURES de l'écran « Personas & Narrateurs » (docs/14 §2, « Autres » ; docs/10 §2
 * et §3).
 *
 * Une seule règle gouverne ce fichier, et c'est l'enseignement du lot 8 (D-032, dernier
 * paragraphe de reviews/lot-8.md) : **tout JSON lu passe par son schéma miroir**.
 * `AuthorPersona.styleGuide`, `AuthorPersona.sampleTexts` et `NarrationProfile.mechanics`
 * sont des colonnes `Json` ; un cast TypeScript vers une structure inventée ne proteste
 * jamais, il rend `undefined` et l'écran affiche du vide avec aplomb. Ici, une fiche
 * illisible est DITE illisible.
 */

import {
  narrationMechanicsSchema,
  sampleTextsSchema,
  styleGuideSchema,
  type NarrationMechanics,
  type SampleTexts,
  type StyleGuide,
} from "@bookforge/shared";
import { prisma } from "./donnees";

export interface CartePersona {
  id: string;
  penName: string;
  bio: string;
  /** Le guide de style, ou `null` si la colonne ne passe pas son schéma miroir. */
  styleGuide: StyleGuide | null;
  sampleTexts: SampleTexts | null;
  /** Nombre de livres écrits sous ce nom de plume — la carte doit dire ce qu'elle engage. */
  livres: number;
  creeLe: Date;
}

export interface CarteNarration {
  id: string;
  name: string;
  inspiredBy: string | null;
  mechanics: NarrationMechanics | null;
  livres: number;
  creeLe: Date;
}

/** Les personas, avec leur guide de style relu par `styleGuideSchema`. */
export async function listerPersonas(): Promise<CartePersona[]> {
  const db = prisma();
  const personas = await db.authorPersona.findMany({
    where: { deletedAt: null },
    orderBy: { penName: "asc" },
    select: {
      id: true,
      penName: true,
      bio: true,
      styleGuide: true,
      sampleTexts: true,
      createdAt: true,
      _count: { select: { books: true } },
    },
  });

  return personas.map((persona) => {
    const style = styleGuideSchema.safeParse(persona.styleGuide);
    const extraits = sampleTextsSchema.safeParse(persona.sampleTexts);
    return {
      id: persona.id,
      penName: persona.penName,
      bio: persona.bio,
      styleGuide: style.success ? style.data : null,
      sampleTexts: extraits.success ? extraits.data : null,
      livres: persona._count.books,
      creeLe: persona.createdAt,
    };
  });
}

/** Les profils de narration, avec leurs mécaniques relues par `narrationMechanicsSchema`. */
export async function listerNarrations(): Promise<CarteNarration[]> {
  const db = prisma();
  const profils = await db.narrationProfile.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      inspiredBy: true,
      mechanics: true,
      createdAt: true,
      _count: { select: { books: true } },
    },
  });

  return profils.map((profil) => {
    const mecaniques = narrationMechanicsSchema.safeParse(profil.mechanics);
    return {
      id: profil.id,
      name: profil.name,
      inspiredBy: profil.inspiredBy,
      mechanics: mecaniques.success ? mecaniques.data : null,
      livres: profil._count.books,
      creeLe: profil.createdAt,
    };
  });
}

"use server";

/**
 * LES ACTIONS de l'écran « Personas & Narrateurs » (docs/14 §2 « Autres », docs/10 §2-3).
 *
 * Écritures DIRECTES, comme le retour de publication : ce sont des référentiels de
 * l'utilisateur, pas du travail à faire faire au worker. Aucune commande n'est posée, aucun
 * quota n'est consommé — créer un persona ne déclenche rien.
 *
 * La construction et la validation vivent dans `@/lib/personas`, module pur et testé : ce
 * fichier ne fait que lire le formulaire, appeler la construction, et écrire.
 */

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/donnees";
import {
  construireNarration,
  construirePersona,
  type SaisieNarration,
  type SaisiePersona,
} from "@/lib/personas";

export type ResultatPersona = { erreur?: string; message?: string; alertes?: string[] };

/** Lit une chaîne de formulaire ; tout ce qui n'est pas une chaîne devient une chaîne vide. */
function texte(donnees: FormData, nom: string): string {
  const valeur = donnees.get(nom);
  return typeof valeur === "string" ? valeur : "";
}

export async function creerPersona(
  _precedent: ResultatPersona | undefined,
  donnees: FormData,
): Promise<ResultatPersona> {
  const saisie: SaisiePersona = {
    penName: texte(donnees, "penName"),
    bio: texte(donnees, "bio"),
    tone: texte(donnees, "tone"),
    person: texte(donnees, "person"),
    motsParPhrase: texte(donnees, "averageWords"),
    motsMaxParPhrase: texte(donnees, "maxWords"),
    signatures: texte(donnees, "signatures"),
    forbidden: texte(donnees, "forbidden"),
    examples: texte(donnees, "examples"),
    analogyDomains: texte(donnees, "analogyDomains"),
    extraitLabel: texte(donnees, "extraitLabel"),
    extraitTexte: texte(donnees, "extraitTexte"),
    extraitOriginal: donnees.get("extraitOriginal") === "oui",
  };

  const construction = construirePersona(saisie);
  if (!construction.ok) return { erreur: construction.erreur };
  const persona = construction.valeur;

  try {
    const db = prisma();
    // `penName` est unique en base (docs/04). Le vérifier ici permet de dire POURQUOI la
    // création échoue ; sans cela, l'écran rendrait la contrainte Postgres brute, en
    // anglais, avec le nom de l'index.
    const existant = await db.authorPersona.findUnique({
      where: { penName: persona.penName },
      select: { id: true, deletedAt: true },
    });
    if (existant !== null) {
      return {
        erreur: `Un persona porte déjà le nom de plume « ${persona.penName} »${existant.deletedAt === null ? "" : " (il est archivé)"}.`,
      };
    }

    await db.authorPersona.create({
      data: {
        penName: persona.penName,
        bio: persona.bio,
        styleGuide: persona.styleGuide,
        sampleTexts: persona.sampleTexts,
      },
      select: { id: true },
    });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `Le persona n'a pas pu être créé : ${erreur.message}`
          : "Le persona n'a pas pu être créé.",
    };
  }

  revalidatePath("/personas");
  revalidatePath("/nouveau");
  return {
    message: `Persona « ${persona.penName} » créé. Il est disponible dans le mode avancé du wizard.`,
    // Les signalements N.14 remontent AVEC le succès : la bio est enregistrée, et
    // l'utilisateur sait ce que le juge lui reprochera avant d'avoir payé un run.
    alertes: persona.alertes,
  };
}

export async function creerNarration(
  _precedent: ResultatPersona | undefined,
  donnees: FormData,
): Promise<ResultatPersona> {
  const saisie: SaisieNarration = {
    name: texte(donnees, "name"),
    inspiredBy: texte(donnees, "inspiredBy"),
    structure: texte(donnees, "structure"),
    rhythm: texte(donnees, "rhythm"),
    readerRelation: texte(donnees, "readerRelation"),
    devices: texte(donnees, "devices"),
    avoids: texte(donnees, "avoids"),
    analysisSources: texte(donnees, "analysisSources"),
  };

  const construction = construireNarration(saisie);
  if (!construction.ok) return { erreur: construction.erreur };
  const profil = construction.valeur;

  try {
    const db = prisma();
    const existant = await db.narrationProfile.findUnique({
      where: { name: profil.name },
      select: { id: true },
    });
    if (existant !== null) {
      return { erreur: `Un profil de narration s'appelle déjà « ${profil.name} ».` };
    }
    await db.narrationProfile.create({
      data: {
        name: profil.name,
        inspiredBy: profil.inspiredBy,
        mechanics: profil.mechanics,
      },
      select: { id: true },
    });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `Le profil de narration n'a pas pu être créé : ${erreur.message}`
          : "Le profil de narration n'a pas pu être créé.",
    };
  }

  revalidatePath("/personas");
  revalidatePath("/nouveau");
  return {
    message: `Profil « ${profil.name} » créé. Il est proposé dans le mode avancé du wizard.`,
  };
}

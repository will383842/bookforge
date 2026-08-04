/**
 * Schémas de sortie des prompts de la phase ÉCRITURE (docs/07 §2 : « les schémas de sortie
 * vivent dans `packages/shared/schemas/prompts/` — un par prompt, testés »).
 *
 * Ces schémas sont la frontière entre un modèle et le livre : ce qu'ils laissent passer
 * finit imprimé. Deux règles s'appliquent partout ici et ne se discutent pas —
 * `.strict()` (une clé inconnue signale un contrat qui a dérivé, la supprimer en silence
 * masquerait la dérive) et `.finite()` sur tout nombre non borné (`JSON.stringify(Infinity)`
 * vaut `null`, une valeur infinie disparaîtrait au lieu d'échouer).
 */

import { z } from "zod";

/** `E0-preambule` — le préambule du livre (docs/09 §1). */
export const preambuleSchema = z
  .object({
    content: z.string().min(1),
    wordCount: z.number().int().finite().nonnegative(),
  })
  .strict();

/** `E3-redacteur-chapitre` — un chapitre complet en Markdown pivot. */
export const chapterDraftSchema = z
  .object({
    /** Le chapitre entier, en pivot (ADR-6). */
    content: z.string().min(1),
    /** Compte de mots ANNONCÉ par le modèle — recoupé par `countWords` côté code. */
    wordCount: z.number().int().finite().nonnegative(),
    /** Clés `{{fig:…}}` réellement posées. */
    figKeys: z.array(z.string().min(1)).default([]),
    /** Termes marqués `{{lexique:…}}`. */
    glossaryTerms: z.array(z.string().min(1)).default([]),
    /** Identifiants des faits utilisés — c'est ce qui rend N.1 vérifiable. */
    factsUsed: z.array(z.string().min(1)).default([]),
  })
  .strict();

/** `E4-resumeur-continuite` — le résumé qui alimente les chapitres suivants. */
export const chapterSummarySchema = z
  .object({
    summary: z.string().min(1),
    /** Promesses faites au lecteur dans ce chapitre, à tenir plus loin. */
    promises: z.array(z.string().min(1)).default([]),
    /** Termes introduits ici : ils ne doivent pas être réexpliqués ensuite. */
    introducedTerms: z.array(z.string().min(1)).default([]),
  })
  .strict();

export type ChapterDraft = z.output<typeof chapterDraftSchema>;
export type ChapterSummary = z.output<typeof chapterSummarySchema>;

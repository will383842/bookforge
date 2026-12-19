/**
 * Contrat `etat.json` (tâche 3.8a) : le moteur l'écrit, les écrans le lisent.
 * Un seul format, versionné (`version: 1` obligatoire). Voir docs/chantiers/2026-12-19/CONSOLE.md § 2 et 3.
 * Les montants sont des centimes ENTIERS de dollar, jamais des flottants.
 */
import { z } from "zod";

export const VERSION_ETAT = 1 as const;

export const ETATS_GENERAUX = [
  "brouillon",
  "en_cours",
  "a_toi_de_jouer",
  "arrete",
  "credits_epuises",
  "plafond_atteint",
  "en_panne",
  "termine",
  "ancien",
] as const;
export type EtatGeneral = (typeof ETATS_GENERAUX)[number];

export const ETAPES = [
  "cadrage",
  "plan",
  "ecriture",
  "relecture",
  "schemas",
  "couverture",
  "fabrication",
] as const;
export type NomEtape = (typeof ETAPES)[number];

export const ETATS_ETAPE = ["a_faire", "en_cours", "fait", "en_panne"] as const;
export const RESULTATS_CONTROLE = ["non_fait", "reussi", "echoue"] as const;
export const ETATS_CHAPITRE = [
  "a_ecrire",
  "en_ecriture",
  "en_relecture",
  "pret",
  "a_revoir",
] as const;
export const ACCORDS = ["sommaire", "debut", "livre_fini"] as const;
export type NomAccord = (typeof ACCORDS)[number];
export const ETATS_LANGUE = [
  "pas_commencee",
  "en_cours",
  "a_lire",
  "prete",
  "a_mettre_a_jour",
] as const;
export const COMPTES = ["A", "B", "C"] as const;

/** Empreinte de contenu : SHA-256 en hexadécimal minuscule. */
export const empreinteSchema = z.string().regex(/^[0-9a-f]{64}$/, "empreinte SHA-256 attendue");

/** Identifiant de livre ou de commande : court, sans espace ni séparateur de chemin. */
export const identifiantSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/);

/** Code de langue BCP 47 (forme simple : langue, région, variantes). Pas une liste fermée. */
export const codeLangueSchema = z
  .string()
  .max(35)
  .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, "code de langue BCP 47 invalide");

export const dateIsoSchema = z.string().datetime({ offset: true });
export const centimesSchema = z.number().int().nonnegative().max(100_000_000);

/** Chemin relatif au dépôt du livre : jamais absolu, jamais de `..`, jamais d'octet nul. */
export const cheminRelatifSchema = z
  .string()
  .min(1)
  .max(300)
  .refine((c) => !c.includes("\0"), "octet nul interdit")
  .refine(
    (c) => !c.startsWith("/") && !c.startsWith("\\") && !/^[A-Za-z]:/.test(c),
    "chemin absolu interdit",
  )
  .refine((c) => !c.split(/[\\/]/).includes(".."), "« .. » interdit dans un chemin");

const texteCourt = z.string().trim().min(1).max(200);

const etapeSchema = z.object({ nom: z.enum(ETAPES), etat: z.enum(ETATS_ETAPE) }).strict();

/** Un contrôle non exécuté vaut « non fait », jamais « réussi ». */
const controleSchema = z
  .object({
    nom: texteCourt,
    resultat: z.enum(RESULTATS_CONTROLE).default("non_fait"),
  })
  .strict();

const chapitreSchema = z
  .object({
    numero: z.number().int().min(0).max(999),
    titre: texteCourt,
    etat: z.enum(ETATS_CHAPITRE),
    empreinte: empreinteSchema.nullable(),
    mots: z.number().int().nonnegative().max(1_000_000),
    chemin: cheminRelatifSchema.nullable(),
  })
  .strict();

const accordAttenduSchema = z
  .object({ accord: z.enum(ACCORDS), empreinte: empreinteSchema })
  .strict();

const depenseSchema = z
  .object({
    totalCentimes: centimesSchema,
    plafondCentimes: centimesSchema,
    parEtape: z
      .array(z.object({ etape: z.enum(ETAPES), centimes: centimesSchema }).strict())
      .max(7),
    parLangue: z
      .array(z.object({ langue: codeLangueSchema, centimes: centimesSchema }).strict())
      .max(50),
    parCompte: z
      .array(z.object({ compte: z.enum(COMPTES), centimes: centimesSchema }).strict())
      .max(3),
  })
  .strict();

const langueSchema = z
  .object({
    code: codeLangueSchema,
    nom: texteCourt,
    etat: z.enum(ETATS_LANGUE),
    titreTraduit: z.string().trim().min(1).max(200).nullable(),
    empreinteFrancaisTraduit: empreinteSchema.nullable(),
    depenseCentimes: centimesSchema,
    plafondCentimes: centimesSchema,
  })
  .strict();

const fichierSchema = z.object({ nom: texteCourt, chemin: cheminRelatifSchema }).strict();

const base = z
  .object({
    version: z.literal(VERSION_ETAT),
    id: identifiantSchema,
    titre: texteCourt,
    sousTitre: z.string().trim().min(1).max(300).nullable(),
    auteur: z.object({ nom: texteCourt, versionFiche: z.number().int().nonnegative() }).strict(),
    type: texteCourt,
    style: texteCourt,
    creeLe: dateIsoSchema,
    misAJourLe: dateIsoSchema,
    longueurVisee: z.number().int().positive().max(2_000_000),
    formatPapier: texteCourt,
    etat: z.enum(ETATS_GENERAUX),
    etapes: z.array(etapeSchema).length(7),
    controles: z.array(controleSchema).max(100).default([]),
    chapitres: z.array(chapitreSchema).max(200),
    accordAttendu: accordAttenduSchema.nullable(),
    /** Empreinte du livre français actuel, `null` tant qu'il n'est pas terminé. */
    empreinteLivre: empreinteSchema.nullable(),
    depense: depenseSchema,
    schemas: z.array(fichierSchema).max(200),
    couverture: cheminRelatifSchema.nullable(),
    fichiersPublies: z.array(fichierSchema).max(100),
    causePanne: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine((c) => !c.includes("\n"), "une seule ligne, sans détail interne")
      .nullable(),
    langues: z.array(langueSchema).max(50),
  })
  .strict();

export const etatLivreSchema = base.superRefine((e, ctx) => {
  const refuser = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });

  if (e.etat === "a_toi_de_jouer" && e.accordAttendu === null) {
    refuser(["accordAttendu"], "« à toi de jouer » exige un accord attendu");
  }
  if (e.etat === "en_panne" && e.causePanne === null) {
    refuser(["causePanne"], "une panne exige une cause en français");
  }
  if (new Set(e.etapes.map((x) => x.nom)).size !== e.etapes.length) {
    refuser(["etapes"], "chaque étape doit apparaître une seule fois");
  }

  const numeros = new Set<number>();
  e.chapitres.forEach((c, i) => {
    if (numeros.has(c.numero))
      refuser(["chapitres", i, "numero"], `numéro de chapitre en double : ${c.numero}`);
    numeros.add(c.numero);
  });

  const total = e.depense.totalCentimes;
  for (const detail of ["parEtape", "parLangue", "parCompte"] as const) {
    const somme = e.depense[detail].reduce((s, x) => s + x.centimes, 0);
    if (somme !== total) {
      refuser(["depense", detail], `la somme du détail (${somme}) diffère du total (${total})`);
    }
  }

  const codes = new Set<string>();
  e.langues.forEach((l, i) => {
    if (codes.has(l.code)) refuser(["langues", i, "code"], `langue en double : ${l.code}`);
    codes.add(l.code);
    if (l.etat !== "pas_commencee" && e.etat !== "termine") {
      refuser(["langues", i, "etat"], "une langue ne commence qu'après la fin du livre français");
    }
    if (
      l.etat === "prete" &&
      (l.empreinteFrancaisTraduit === null || l.empreinteFrancaisTraduit !== e.empreinteLivre)
    ) {
      refuser(
        ["langues", i, "etat"],
        "« prête » exige que le français traduit soit le français actuel",
      );
    }
  });
});

export type EtatLivre = z.output<typeof etatLivreSchema>;

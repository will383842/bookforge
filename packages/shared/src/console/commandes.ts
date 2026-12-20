/**
 * Commandes de la console vers le moteur (tâche 3.8a). Union discriminée sur `type`.
 * Toute commande porte `version`, un identifiant unique et, si elle répond à un texte lu,
 * l'empreinte de ce texte. Longueurs maximales partout.
 */
import { z } from "zod";
import {
  ACCORDS,
  VERSION_ETAT,
  centimesSchema,
  cheminRelatifSchema,
  clePartieSchema,
  codeLangueSchema,
  empreinteSchema,
  identifiantSchema,
} from "./etat";

/** Valeurs par défaut de `lancer` : écrites ici, une seule fois. */
const DEFAUT_STYLE_MODELE = null;
const DEFAUT_MENTION_AXION_IA = false;
/** Taille maximale de la commande « lancer » une fois écrite en JSON. */
export const MAX_LANCER_JSON = 60_000;

/** Noms de paramètres d'adresse qui portent un identifiant, un mot de passe ou un jeton. */
const PARAM_SECRET =
  /(^|[_-])(id|uid|user|username|login|pass|password|passwd|pwd|token|secret|key|apikey|auth|session|sid|sig|signature|code|credential)s?($|[_-])|token|passw|secret|apikey/i;

const court = z.string().trim().min(1).max(200);
const remarque = z.string().trim().min(1).max(5000);

const entete = {
  version: z.literal(VERSION_ETAT),
  id: identifiantSchema,
  livre: identifiantSchema,
};
const chapitre = z.number().int().min(0).max(999);

/** Aucune adresse e-mail ni clé dans le contrat : réglages et lancement n'en portent aucune. */
const lancer = z
  .object({
    ...entete,
    type: z.literal("lancer"),
    titre: court,
    sousTitre: court.nullable(),
    auteur: court,
    sujet: z.string().trim().min(1).max(2000),
    lecteur: z.string().trim().min(1).max(2000),
    typeLivre: court,
    style: court,
    /** Style « d'après un livre » : titre et auteur saisis, jamais imprimés dans le livre. */
    styleModele: z
      .object({ titre: court, auteur: court })
      .strict()
      .nullable()
      .default(DEFAUT_STYLE_MODELE),
    /** Mention d'Axion-IA.com dans le livre : éteinte par défaut. */
    mentionAxionIa: z.boolean().default(DEFAUT_MENTION_AXION_IA),
    histoires: z.array(z.string().trim().min(1).max(5000)).max(50),
    longueurVisee: z.number().int().positive().max(2_000_000),
    formatPapier: court,
    paiement: z.enum(["credits_api", "forfait_max"]),
    plafondCentimes: centimesSchema,
  })
  .strict();

const defautSchema = z
  .object({
    id: identifiantSchema,
    action: z.enum(["corriger", "retirer", "accepter"]),
    raison: z.string().trim().max(2000).optional(),
  })
  .strict()
  .refine((d) => d.action !== "accepter" || (d.raison ?? "").length > 0, {
    message: "accepter un défaut exige une raison",
  });

const accord = z
  .object({
    ...entete,
    type: z.literal("accord"),
    accord: z.enum(ACCORDS),
    /** Partie visée (clé d'une partie de l'accord attendu), sinon tout l'accord. */
    partie: clePartieSchema.optional(),
    decision: z.enum(["continuer", "a_revoir"]),
    remarque: z.string().trim().max(5000).optional(),
    defauts: z.array(defautSchema).max(100).optional(),
    empreinte: empreinteSchema,
  })
  .strict();

const refaireChapitre = z
  .object({
    ...entete,
    type: z.literal("refaire_chapitre"),
    chapitre,
    remarque,
    empreinte: empreinteSchema,
  })
  .strict();

const commenter = z
  .object({
    ...entete,
    type: z.literal("commenter"),
    chapitre,
    passage: z.string().trim().min(1).max(2000),
    commentaire: remarque,
    empreinte: empreinteSchema,
  })
  .strict();

const remplacer = z
  .object({
    ...entete,
    type: z.literal("remplacer_phrase"),
    chapitre,
    avant: z.string().trim().min(1).max(2000),
    apres: z.string().trim().min(1).max(2000),
    empreinte: empreinteSchema,
  })
  .strict();

const refaireSchema = z
  .object({
    ...entete,
    type: z.literal("refaire_schema"),
    schema: identifiantSchema,
    remarque,
    empreinte: empreinteSchema,
  })
  .strict();

const arreter = z.object({ ...entete, type: z.literal("arreter") }).strict();
const reprendre = z.object({ ...entete, type: z.literal("reprendre") }).strict();

const changerPlafond = z
  .object({
    ...entete,
    type: z.literal("changer_plafond"),
    plafondCentimes: centimesSchema,
    langue: codeLangueSchema.optional(),
  })
  .strict();

const ajouterLangues = z
  .object({
    ...entete,
    type: z.literal("ajouter_langues"),
    langues: z
      .array(
        z
          .object({
            code: codeLangueSchema,
            titreTraduit: court.nullable(),
            plafondCentimes: centimesSchema,
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

const majLangue = z
  .object({
    ...entete,
    type: z.literal("mettre_langue_a_jour"),
    langue: codeLangueSchema,
    empreinte: empreinteSchema,
  })
  .strict();

const majBio = z
  .object({
    ...entete,
    type: z.literal("mettre_biographie_a_jour"),
    versionFiche: z.number().int().nonnegative(),
  })
  .strict();

const publication = z
  .object({
    ...entete,
    type: z.literal("declarer_publication"),
    lien: z
      .string()
      .max(2000)
      .url()
      .refine((u) => u.startsWith("https://"), "lien https attendu")
      .refine((u) => {
        try {
          const url = new URL(u);
          return (
            url.username === "" &&
            url.password === "" &&
            ![...url.searchParams.keys()].some((k) => PARAM_SECRET.test(k))
          );
        } catch {
          return false;
        }
      }, "le lien ne doit contenir ni identifiant, ni mot de passe, ni jeton"),
    langue: codeLangueSchema.optional(),
  })
  .strict();

/** Confirmation humaine des textes lus dans l'image (aucune lecture automatique). Nulle en « fond sans texte ». */
const confirmationTexteSchema = z
  .object({
    titre: z.boolean(),
    sousTitre: z.boolean(),
    auteur: z.boolean(),
    aucunAutreNom: z.boolean(),
  })
  .strict();

/** Dépôt de l'image de la face (7.1-B0). Répond à la demande portant `empreinteDemande`. */
const deposerImageCouverture = z
  .object({
    ...entete,
    type: z.literal("deposer_image_couverture"),
    reference: cheminRelatifSchema,
    empreinteImage: empreinteSchema,
    empreinteDemande: empreinteSchema,
    confirmation: confirmationTexteSchema.nullable(),
  })
  .strict();

/** Issue « le titre est posé par l'outil » au lieu d'une autre image (7.1-B0). */
const choisirTitreParOutil = z
  .object({
    ...entete,
    type: z.literal("choisir_titre_par_outil"),
    empreinteDemande: empreinteSchema,
  })
  .strict();

/** Réglages par défaut de la console : auteur et plafond. Au moins un des deux. */
const changerReglages = z
  .object({
    version: z.literal(VERSION_ETAT),
    id: identifiantSchema,
    type: z.literal("changer_reglages"),
    auteurParDefaut: court.optional(),
    plafondParDefautCentimes: centimesSchema.optional(),
  })
  .strict();

export const commandeSchema = z
  .discriminatedUnion("type", [
    lancer,
    accord,
    refaireChapitre,
    commenter,
    remplacer,
    refaireSchema,
    arreter,
    reprendre,
    changerPlafond,
    ajouterLangues,
    majLangue,
    majBio,
    publication,
    changerReglages,
    deposerImageCouverture,
    choisirTitreParOutil,
  ])
  .superRefine((c, ctx) => {
    if (c.type === "lancer" && JSON.stringify(c).length > MAX_LANCER_JSON) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["histoires"],
        message: "raccourcis tes histoires",
      });
    }
    if (c.type === "accord" && c.decision === "a_revoir" && (c.remarque ?? "").length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["remarque"],
        message: "« à revoir » exige une remarque non vide",
      });
    }
    if (
      c.type === "changer_reglages" &&
      c.auteurParDefaut === undefined &&
      c.plafondParDefautCentimes === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["auteurParDefaut"],
        message: "au moins un réglage à changer",
      });
    }
    if (
      c.type === "ajouter_langues" &&
      new Set(c.langues.map((l) => l.code)).size !== c.langues.length
    ) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["langues"], message: "langue en double" });
    }
  });

export type Commande =
  | z.output<typeof lancer>
  | z.output<typeof accord>
  | z.output<typeof refaireChapitre>
  | z.output<typeof commenter>
  | z.output<typeof remplacer>
  | z.output<typeof refaireSchema>
  | z.output<typeof arreter>
  | z.output<typeof reprendre>
  | z.output<typeof changerPlafond>
  | z.output<typeof ajouterLangues>
  | z.output<typeof majLangue>
  | z.output<typeof majBio>
  | z.output<typeof publication>
  | z.output<typeof changerReglages>
  | z.output<typeof deposerImageCouverture>
  | z.output<typeof choisirTitreParOutil>;

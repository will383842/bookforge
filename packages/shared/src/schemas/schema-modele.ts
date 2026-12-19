/**
 * Données des quatre modèles de schémas (tâche 6.2a, `fabrication.md` 4A).
 *
 * Le dessin et les mots sont SÉPARÉS : chaque texte porte un identifiant stable (`id`), pour
 * que la traduction remplace les mots sans toucher au dessin. Le dessinateur
 * (`@bookforge/visuals`, `modeles/`) ne lit que ce contrat.
 *
 * Un schéma sert un passage du livre : `message` dit en UNE phrase ce que le lecteur doit en
 * retenir, `altText` décrit la figure à qui ne la voit pas, `legende` est le texte imprimé
 * sous la figure. Aucun n'est dessiné dans l'image, sauf `titre`.
 */

import { z } from "zod";

/** Longueurs maximales (en caractères) : une borne par rôle de texte. */
export const LIMITES_MODELE = Object.freeze({
  titre: 70,
  message: 160,
  altText: 300,
  legende: 180,
  enTeteColonne: 24,
  cellule: 80,
  etapeTitre: 48,
  etapeDetail: 100,
  question: 70,
  issue: 60,
  libelleReponse: 12,
  caseAcocher: 100,
  colonnes: 2,
  lignesMax: 5,
  lignesMin: 2,
  etapesMin: 3,
  etapesMax: 6,
  questionsMax: 3,
  casesMin: 3,
  casesMax: 7,
});

const idSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9_-]{0,39}$/,
    "identifiant : minuscules, chiffres, - et _, 40 signes au plus",
  );

/** Pas de caractère de contrôle, pas de texte blanc : un texte vide n'est pas un texte. */
function texteDe(max: number) {
  return z
    .object({
      id: idSchema,
      // NFC d'abord : un accent décomposé ne compte qu'une fois, et se mesure comme un seul signe.
      texte: z
        .string()
        .transform((t) => t.normalize("NFC"))
        .pipe(
          z
            .string()
            .min(1)
            .max(max)
            .regex(/^[^\u0000-\u001f\u007f]+$/, "caractère de contrôle interdit")
            .refine((t) => t.trim().length > 0, "texte vide"),
        ),
    })
    .strict();
}

export type TexteModele = z.infer<ReturnType<typeof texteDe>>;

/** Abréviations qui se terminent par un point sans finir la phrase. */
const ABREVIATIONS = /\b(?:M|MM|Mme|Mmes|Mlle|Mlles|Dr|Drs|Pr|Prs|Me|Mgr|St|Ste)\./gu;

/** Une seule phrase : aucune ponctuation finale suivie d'une autre phrase (« M. » et « Dr. » exceptés). */
const unePhrase = (t: string): boolean =>
  !/[.!?…]["»”)]?\s+\p{Lu}/u.test(t.trim().replace(ABREVIATIONS, (a) => a.slice(0, -1)));

const message = texteDe(LIMITES_MODELE.message).refine((m) => unePhrase(m.texte), {
  message: "le message tient en une seule phrase",
});

const commun = {
  titre: texteDe(LIMITES_MODELE.titre),
  message,
  altText: texteDe(LIMITES_MODELE.altText),
  legende: texteDe(LIMITES_MODELE.legende),
};

const comparaisonSchema = z
  .object({
    modele: z.literal("comparaison"),
    ...commun,
    colonnes: z
      .tuple([texteDe(LIMITES_MODELE.enTeteColonne), texteDe(LIMITES_MODELE.enTeteColonne)])
      .describe("exactement deux colonnes"),
    lignes: z
      .array(
        z
          .object({
            cellules: z.tuple([texteDe(LIMITES_MODELE.cellule), texteDe(LIMITES_MODELE.cellule)]),
          })
          .strict(),
      )
      .min(LIMITES_MODELE.lignesMin)
      .max(LIMITES_MODELE.lignesMax),
  })
  .strict();

const etapesSchema = z
  .object({
    modele: z.literal("etapes"),
    ...commun,
    etapes: z
      .array(
        z
          .object({
            titre: texteDe(LIMITES_MODELE.etapeTitre),
            detail: texteDe(LIMITES_MODELE.etapeDetail).optional(),
          })
          .strict(),
      )
      .min(LIMITES_MODELE.etapesMin)
      .max(LIMITES_MODELE.etapesMax),
  })
  .strict();

const arbreSchema = z
  .object({
    modele: z.literal("arbre"),
    ...commun,
    libelleOui: texteDe(LIMITES_MODELE.libelleReponse),
    libelleNon: texteDe(LIMITES_MODELE.libelleReponse),
    /** Quelle réponse mène à la question suivante ; l'autre s'arrête sur `issue`. */
    reponseQuiContinue: z.enum(["oui", "non"]),
    questions: z
      .array(
        z
          .object({
            question: texteDe(LIMITES_MODELE.question),
            /** Où mène l'AUTRE réponse (celle qui ne continue pas). */
            issue: texteDe(LIMITES_MODELE.issue),
          })
          .strict(),
      )
      .min(1)
      .max(LIMITES_MODELE.questionsMax),
    /** Où mène la réponse qui continue, après la dernière question. */
    issueFinale: texteDe(LIMITES_MODELE.issue),
  })
  .strict();

const listeSchema = z
  .object({
    modele: z.literal("liste"),
    ...commun,
    cases: z
      .array(texteDe(LIMITES_MODELE.caseAcocher))
      .min(LIMITES_MODELE.casesMin)
      .max(LIMITES_MODELE.casesMax),
  })
  .strict();

/** Tous les textes d'un schéma, dans l'ordre de lecture (la matière de la traduction). */
export function textesDuModele(d: SchemaModeleBrut): TexteModele[] {
  const tete = [d.titre, d.message, d.altText, d.legende];
  switch (d.modele) {
    case "comparaison":
      return [...tete, ...d.colonnes, ...d.lignes.flatMap((l) => [...l.cellules])];
    case "etapes":
      return [
        ...tete,
        ...d.etapes.flatMap((e) => (e.detail === undefined ? [e.titre] : [e.titre, e.detail])),
      ];
    case "arbre":
      return [
        ...tete,
        d.libelleOui,
        d.libelleNon,
        ...d.questions.flatMap((q) => [q.question, q.issue]),
        d.issueFinale,
      ];
    case "liste":
      return [...tete, ...d.cases];
  }
}

/**
 * Identifiants que le dessinateur écrit lui-même (numéro d'étape, étiquettes de l'arbre) :
 * ils partagent le même espace que les identifiants des textes, donc ils comptent dans les doublons.
 */
export function identifiantsGeneres(d: SchemaModeleBrut): string[] {
  switch (d.modele) {
    case "etapes":
      return d.etapes.map((e) => `num-${e.titre.id}`);
    case "arbre":
      return d.questions.flatMap((_, i) => [`${d.libelleOui.id}-${i}`, `${d.libelleNon.id}-${i}`]);
    default:
      return [];
  }
}

const union = z.discriminatedUnion("modele", [
  comparaisonSchema,
  etapesSchema,
  arbreSchema,
  listeSchema,
]);

type SchemaModeleBrut = z.infer<typeof union>;

export const schemaModeleSchema = union.superRefine((d, ctx) => {
  const vus = new Set<string>();
  for (const id of [...textesDuModele(d).map((t) => t.id), ...identifiantsGeneres(d)]) {
    if (vus.has(id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `identifiant de texte en double : ${id}`,
      });
    }
    vus.add(id);
  }
});

export type SchemaModele = z.infer<typeof schemaModeleSchema>;
export type ModeleSchema = SchemaModele["modele"];
export const MODELES_SCHEMA = ["comparaison", "etapes", "arbre", "liste"] as const;

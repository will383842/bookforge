/**
 * Schémas du livre en `clarte-1` : module pur (tâche 6.2-B1).
 *
 * Aucun gabarit ajouté au catalogue (figé à 57) : la consigne est construite en code, comme
 * `buildJudgePrompt` (`packages/tribunal`). Le branchement dans `execute.ts`, `plan.ts` et
 * `visuals.ts` est l'affaire de 6.2-B2.
 */

import { z } from "zod";
import {
  figKeySchema,
  LIMITES_MODELE,
  schemaModeleSchema,
  type SchemaModele,
} from "@bookforge/shared";
import {
  controlerSchema,
  dessiner,
  TexteTropLongError,
  type OptionsDessin,
  type ResultatControle,
} from "@bookforge/visuals";

/** Le modèle de 6.2-A n'a pas de `figKey` : c'est elle qui relie le schéma à son passage. */
export const schemaVisuelSchema = z
  .object({ figKey: figKeySchema, schema: schemaModeleSchema })
  .strict();
export type SchemaVisuel = z.infer<typeof schemaVisuelSchema>;

/** Longueur maximale de la raison d'un refus : une phrase courte. */
export const REFUS_MAX = 200;

/** Le modèle juge qu'un schéma n'aiderait pas : il le dit, en une raison courte. */
export const refusSchemaSchema = z
  .object({ figKey: figKeySchema, refus: z.string().trim().min(1).max(REFUS_MAX) })
  .strict();
export type RefusSchema = z.infer<typeof refusSchemaSchema>;

/** Sortie attendue du modèle : un schéma OU un refus, jamais autre chose. */
export const sortieSchemaSchema = z.union([schemaVisuelSchema, refusSchemaSchema]);
export type SortieSchema = z.infer<typeof sortieSchemaSchema>;

export interface EntreeConsigne {
  figKey: string;
  /** L'unique idée que le lecteur doit retenir, en une phrase. */
  message: string;
  passage: string;
  /** Mots du passage que le schéma doit reprendre tels quels. */
  motsDuPassage: readonly string[];
  /** Défaut à corriger lors d'une reprise (texte trop long, chevauchement…). */
  aRaccourcir?: string;
}

const L = LIMITES_MODELE;

export function consigneDuSchema(e: EntreeConsigne): string {
  if (e.message.trim() === "") throw new Error("consigneDuSchema : message vide.");
  const mots = e.motsDuPassage.length > 0 ? e.motsDuPassage.join(", ") : "(aucun mot imposé)";
  const lignes = [
    `Tu dessines UN schéma pour la figure « ${e.figKey} ». Il sert ce passage du livre et rien d'autre.`,
    "",
    "## Message unique",
    e.message.trim(),
    "Le schéma montre cette seule idée, avec les mots du passage : pas un mot de plus, pas une idée nouvelle.",
    "",
    "## Mots du passage à reprendre tels quels",
    mots,
    "",
    "## Passage",
    e.passage.trim(),
    "",
    "## Choix du modèle (arbre de choix, prends le premier qui convient)",
    "1. Le passage oppose deux choses, côte à côte : modèle « comparaison » (2 colonnes, " +
      `${L.lignesMin} à ${L.lignesMax} lignes).`,
    `2. Le passage décrit des gestes dans l'ordre : modèle « etapes » (${L.etapesMin} à ${L.etapesMax} étapes).`,
    "3. Le passage aide à décider selon des réponses oui/non : modèle « arbre » " +
      `(1 à ${L.questionsMax} questions).`,
    `4. Le passage donne des points à vérifier : modèle « liste » (${L.casesMin} à ${L.casesMax} cases).`,
    "",
    "## Limites de longueur (en caractères)",
    `titre ${L.titre} ; message ${L.message} ; texte alternatif ${L.altText} ; légende ${L.legende} ; ` +
      `en-tête de colonne ${L.enTeteColonne} ; cellule ${L.cellule} ; titre d'étape ${L.etapeTitre} ; ` +
      `détail d'étape ${L.etapeDetail} ; question ${L.question} ; issue ${L.issue} ; ` +
      `réponse ${L.libelleReponse} ; case ${L.caseAcocher}.`,
    "Chaque texte porte un identifiant unique (minuscules, chiffres, - et _). Le message tient en une seule phrase.",
    "Le dessin écrit lui-même d'autres identifiants, dans le même espace que les tiens : num-<id> pour " +
      "chaque étape (<id> étant l'identifiant du titre de l'étape), et <id de oui>-<n> et <id de non>-<n> " +
      "pour chaque question d'un arbre. Aucun de tes identifiants ne doit être égal à l'un d'eux : " +
      "une collision rend le schéma invalide.",
    "",
    "## Sortie",
    `Réponds par {"figKey":"${e.figKey}","schema":{…}} avec le schéma choisi.`,
    "",
    "## Refus",
    "Si aucun de ces modèles n'aide le lecteur à comprendre ce passage, refuse : ne dessine rien plutôt qu'un schéma décoratif. " +
      `Réponds alors {"figKey":"${e.figKey}","refus":"raison courte"} (${REFUS_MAX} caractères au plus), sans schéma.`,
  ];
  if (e.aRaccourcir !== undefined && e.aRaccourcir.trim() !== "") {
    lignes.push("", "## À corriger", e.aRaccourcir.trim());
  }
  return lignes.join("\n");
}

export type ResultatRendu =
  | { ok: true; svg: string; controle: ResultatControle }
  | {
      ok: false;
      refus: "invalide" | "texte-trop-long" | "defaut-mecanique";
      /** Consigne en français à renvoyer à l'auteur du schéma (ou à journaliser). */
      consigne: string;
    };

export interface OptionsRendu {
  /** Remplaçable en test ; par défaut le contrôle mesuré dans Chromium. */
  controler?: (svg: string) => Promise<ResultatControle>;
}

/**
 * `dessiner` puis `controlerSchema`. Un défaut mécanique est un refus : aucune réparation,
 * aucun appel payé ici. L'appelant décide de redemander ou de retirer.
 */
export async function rendreSchema(
  schema: unknown,
  format: OptionsDessin,
  options: OptionsRendu = {},
): Promise<ResultatRendu> {
  const valide = schemaModeleSchema.safeParse(schema);
  if (!valide.success) {
    return {
      ok: false,
      refus: "invalide",
      consigne: `Le schéma ne respecte pas le format : ${valide.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".") || "racine"} — ${i.message}`)
        .join(" ; ")}.`,
    };
  }
  let svg: string;
  try {
    svg = dessiner(valide.data, format);
  } catch (erreur) {
    if (erreur instanceof TexteTropLongError) {
      return {
        ok: false,
        refus: "texte-trop-long",
        consigne: `Raccourcis ce texte : ${erreur.message}`,
      };
    }
    return {
      ok: false,
      refus: "defaut-mecanique",
      consigne: `Le schéma ne se dessine pas : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
    };
  }
  const controle = await (options.controler ?? controlerSchema)(svg);
  if (!controle.ok) {
    const detail = controle.problemes.map((p) => `${p.type} : ${p.detail}`).join(" ; ");
    return {
      ok: false,
      refus: "defaut-mecanique",
      consigne: `Le dessin a un défaut mesuré (${detail || "aucune mesure"}). Raccourcis les textes concernés.`,
    };
  }
  return { ok: true, svg, controle };
}

export interface EntreeContexteJuge {
  passage: string;
  schema: SchemaVisuel;
  autres: readonly SchemaVisuel[];
}

function resume(s: SchemaVisuel): string {
  const d: SchemaModele = s.schema;
  const lignes = [
    `### ${s.figKey} (modèle ${d.modele})`,
    `Titre : ${d.titre.texte}`,
    `Message : ${d.message.texte}`,
    `Texte alternatif : ${d.altText.texte}`,
    `Légende : ${d.legende.texte}`,
  ];
  switch (d.modele) {
    case "comparaison":
      d.colonnes.forEach((c, i) => lignes.push(`Colonne ${i + 1} : ${c.texte}`));
      d.lignes.forEach((l, i) =>
        l.cellules.forEach((c, j) =>
          lignes.push(`Ligne ${i + 1}, colonne « ${d.colonnes[j]?.texte ?? j + 1} » : ${c.texte}`),
        ),
      );
      break;
    case "etapes":
      d.etapes.forEach((e, i) =>
        lignes.push(
          `Étape ${i + 1} : ${e.titre.texte}${e.detail === undefined ? "" : ` — ${e.detail.texte}`}`,
        ),
      );
      break;
    case "arbre": {
      const [continuer, autre] =
        d.reponseQuiContinue === "oui"
          ? [d.libelleOui, d.libelleNon]
          : [d.libelleNon, d.libelleOui];
      lignes.push(
        `Réponses : « ${d.libelleOui.texte} » / « ${d.libelleNon.texte} » ; « ${continuer.texte} » mène à la question suivante.`,
      );
      d.questions.forEach((q, i) => {
        lignes.push(`Question ${i + 1} : ${q.question.texte}`);
        lignes.push(`Question ${i + 1}, si « ${autre.texte} » : ${q.issue.texte}`);
      });
      lignes.push(`Après la dernière question, si « ${continuer.texte} » : ${d.issueFinale.texte}`);
      break;
    }
    case "liste":
      d.cases.forEach((c, i) => lignes.push(`Case ${i + 1} : ${c.texte}`));
      break;
  }
  return lignes.join("\n");
}

/** Ce que voit le juge d'un schéma : le passage, le schéma, et les autres schémas du livre. */
export function contexteDuJugeSchema(e: EntreeContexteJuge): string {
  const autres = e.autres.filter((a) => a.figKey !== e.schema.figKey);
  return [
    "## Passage du livre",
    e.passage.trim(),
    "",
    "## Schéma à juger",
    resume(e.schema),
    "",
    "## Autres schémas du livre",
    autres.length === 0 ? "Aucun autre schéma dans ce livre." : autres.map(resume).join("\n\n"),
  ].join("\n");
}

/**
 * Le dessin d'un schéma est refusé au RENDU : l'étape est rejouée (même règle des trois essais
 * qu'ailleurs, PR 61 finitions point 5), le retrait ne vient qu'au troisième. Reconnue par son
 * type, jamais par le texte du message.
 */
export class DessinARefaireError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DessinARefaireError";
  }
}

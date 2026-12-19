/**
 * D'où vient un livre ? (cadre commun, point 6). Un livre GitHub et un ancien livre (base
 * locale) ne se mélangent jamais dans un même écran : la page choisit d'après l'origine,
 * puis délègue. Pure, sans exception.
 */
import { identifiantSchema } from "@bookforge/shared";

export type OrigineLivre = "ancien" | "github" | "invalide";

/** Identifiant `cuid` de Prisma : « c » puis 24 caractères minuscules ou chiffres. */
const CUID = /^c[a-z0-9]{24}$/;

export function origineLivre(id: string): OrigineLivre {
  if (CUID.test(id)) return "ancien";
  return identifiantSchema.safeParse(id).success ? "github" : "invalide";
}

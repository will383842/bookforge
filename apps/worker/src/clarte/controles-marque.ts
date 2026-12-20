/**
 * Marque, nom d'auteur et homonymes dans la chaîne « clarte-1 » (4a.1-B).
 *
 * Tout est sous l'option : sans `chaine: "clarte-1"`, chaque fonction rend la valeur d'avant
 * (`null`, nom d'aujourd'hui, aucune alerte) et les livres existants ne bougent pas.
 *
 * Aucun nom propre de marque n'est écrit dans les consignes envoyées au modèle : citer la
 * marque pour la défendre la lui apprend. Seul le SCAN la connaît, ici.
 */
import { BRIEF_PLACES_MARQUE, CHAINE_CLARTE_1, marketStudySchema } from "@bookforge/shared";
import type { RunContext } from "../context";
import { neutraliser } from "./recette";

export type PlaceDeMarque = (typeof BRIEF_PLACES_MARQUE)[number];

/** Dite telle quelle aux places « aucune » et « fin » : ni nom, ni site, ni méthode. */
export const PHRASE_SANS_MARQUE =
  "aucune référence à une société, un site ou une méthode propriétaire de l'auteur";

/**
 * Où la marque peut paraître pour ce livre, ou `null` (ancienne chaîne : rien ne change).
 * Le bref fait foi s'il porte une place connue ; sinon on la lit dans les options
 * (aucune ; mention discrète sans mention = « fin » ; livre de marque).
 */
export function placeMarqueDuLivre(
  ctx: Pick<RunContext, "options" | "launchBrief">,
): PlaceDeMarque | null {
  if (ctx.options.chaine !== CHAINE_CLARTE_1) return null;
  const voulue = ctx.launchBrief?.placeMarque;
  if (voulue !== undefined && BRIEF_PLACES_MARQUE.includes(voulue)) return voulue;
  const { brand, brandMentions } = ctx.options;
  if (brand === "aucune") return "aucune";
  if (brand === "livre-de-marque") return "livre";
  return brandMentions === 0 ? "fin" : "livre";
}

/** Vrai quand les chapitres n'ont droit à AUCUNE mention (places « aucune » et « fin »). */
export function chapitresSansMarque(ctx: Pick<RunContext, "options" | "launchBrief">): boolean {
  const place = placeMarqueDuLivre(ctx);
  return place === "aucune" || place === "fin";
}

/** Le nom d'auteur affiché : celui du bref s'il existe (sous l'option), sinon celui d'aujourd'hui. */
export function nomAuteurAffiche(
  ctx: Pick<RunContext, "options" | "launchBrief" | "persona">,
): string {
  if (ctx.options.chaine !== CHAINE_CLARTE_1) return ctx.persona.penName;
  const nom = ctx.launchBrief?.nomAuteur;
  return typeof nom === "string" && nom.trim() !== "" ? nom.trim() : ctx.persona.penName;
}

/** Caractères invisibles qu'un texte peut glisser dans un nom pour échapper à un scan. */
const INVISIBLES = /[\u00AD\u200B-\u200F\u2060\uFEFF]/g;
/** « axion », puis tout ce qui n'est ni lettre ni chiffre (espaces, tirets de toutes sortes, points), puis « ia ». */
const MARQUE = /axion[^\p{L}\p{N}]*ia/giu;

function normaliser(texte: string): string {
  return texte.normalize("NFKC").replace(INVISIBLES, "");
}

/**
 * Nombre d'occurrences de la marque, insensible à la casse, aux espaces (insécables compris),
 * aux tirets et aux caractères invisibles. La raison sociale légale de l'éditeur est retirée
 * avant le scan : c'est la seule exception (GPSR, page de copyright).
 */
export function compterMarque(texte: string, editeur: string): number {
  let propre = normaliser(texte);
  const legal = normaliser(editeur);
  if (legal !== "") propre = propre.split(legal).join(" ");
  return propre.match(MARQUE)?.length ?? 0;
}

/** Une entrée de contrôle de fabrication (même forme que les autres contrôles). */
export interface ControleMarque {
  check: string;
  ok: boolean;
  detail: string;
  blocking: boolean;
}

/**
 * Contrôle des FICHIERS FINAUX (EPUB, PDF, textes Amazon, bio, page « du même auteur »)
 * à la place « aucune » : zéro occurrence. Rend `null` quand il ne s'applique pas.
 * Le détail nomme les fichiers fautifs, jamais le texte.
 */
export function controlerMarqueFinale(
  ctx: Pick<RunContext, "options" | "launchBrief">,
  fichiers: readonly { nom: string; contenu: string }[],
  editeur: string,
): ControleMarque | null {
  if (placeMarqueDuLivre(ctx) !== "aucune") return null;
  const fautifs = fichiers
    .map((f) => ({ nom: f.nom, n: compterMarque(f.contenu, editeur) }))
    .filter((f) => f.n > 0);
  const base = { check: "Marque absente des fichiers finaux (docs/10 §1)", blocking: true };
  return fautifs.length === 0
    ? {
        ...base,
        ok: true,
        detail: `place « aucune » : zéro référence dans ${fichiers.length} fichier(s)`,
      }
    : {
        ...base,
        ok: false,
        detail:
          "place « aucune » : référence à la marque dans " +
          fautifs.map((f) => `${f.nom} (${f.n})`).join(", "),
      };
}

/**
 * Les livres de même titre trouvés par S3, en alerte SEULEMENT. Le titre du livre n'est
 * jamais changé ici ni ailleurs : Z1 propose, l'auteur dispose.
 */
export function alerteHomonymes(ctx: Pick<RunContext, "options" | "outputs">): string[] {
  if (ctx.options.chaine !== CHAINE_CLARTE_1) return [];
  const lu = marketStudySchema.shape.homonymes.safeParse(
    (ctx.outputs.get("S3") as { homonymes?: unknown } | null | undefined)?.homonymes,
  );
  if (!lu.success || lu.data === undefined) return [];
  return lu.data.map((h) => {
    const auteur = typeof h.auteur === "string" && h.auteur.trim() !== "" ? h.auteur.trim() : null;
    const url = urlHttpValide(h.url);
    return (
      `Un livre porte déjà ce titre : « ${h.titre} »${auteur === null ? "" : ` (${auteur})`}` +
      `${url === null ? "" : `, ${url}`}. Le titre n'est pas changé : à toi de décider.`
    );
  });
}

/** Une adresse http(s) lisible, sinon null (l'alerte reste, sans l'adresse). */
function urlHttpValide(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Titre sur une seule ligne, borné, neutralisé, entre guillemets JSON : jamais une consigne. */
function titreSurUneLigne(titre: string): string {
  return JSON.stringify(neutraliser(titre.replace(/\s+/g, " ").trim().slice(0, 200)));
}

/** Le bloc de S3 (sous l'option) : chercher les livres de même titre. */
export function blocHomonymes(titre: string): string {
  return [
    "CONSIGNES DE CE LIVRE (ne touchent ni au format JSON, ni aux sources) :",
    `Cherche aussi si un livre publié porte déjà exactement le titre ${titreSurUneLigne(titre)} (titre complet, pas un mot du titre).`,
    'Dans la réponse, ajoute `"homonymes": [{ "titre": "…", "auteur": "facultatif", "url": "facultatif" }]`, avec l\'adresse réellement ouverte. Liste vide s\'il n\'y en a aucun.',
    "Ne propose pas d'autre titre : l'auteur décide.",
  ].join("\n");
}

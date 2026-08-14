/**
 * LES MOTS FRANÇAIS des états techniques (docs/14 §1 : « FR impeccable — l'UI d'un outil
 * d'édition est sa première preuve de sérieux »).
 *
 * Les colonnes de la base portent des états en anglais : c'est normal, ce sont des clés.
 * Les afficher tels quels ne l'était pas — « paused_quota », « awaiting_review »,
 * « update-chapter » se lisaient à l'écran, et un test allait jusqu'à VERROUILLER cet
 * anglais (`toContainText("paused_quota")`), transformant la dette en contrainte.
 *
 * Une clé inconnue est rendue telle quelle plutôt que traduite au hasard : mieux vaut un
 * mot brut visible qu'une traduction inventée qui masque un état qu'on ne connaissait pas.
 */

const RUN: Record<string, string> = {
  running: "en cours",
  paused_quota: "en pause (quota)",
  paused_user: "en pause (vous)",
  failed: "en échec",
  completed: "terminé",
  cancelled: "annulé",
};

const LIVRE: Record<string, string> = {
  draft: "brouillon",
  generating: "en génération",
  paused: "en pause",
  awaiting_review: "à valider",
  ready: "prêt à publier",
  published: "publié",
  archived: "archivé",
};

const EDITION: Record<string, string> = {
  building: "en fabrication",
  awaiting_review: "à valider",
  ready: "prête à publier",
  published: "publiée",
  superseded: "remplacée",
};

const RUN_KIND: Record<string, string> = {
  full: "livre complet",
  "update-chapter": "mise à jour d'un chapitre",
  "update-visuals": "mise à jour des visuels",
  "retest-artifacts": "re-test des artefacts",
  "refresh-facts": "rafraîchissement des faits",
  "translate-sync": "resynchronisation de la traduction",
  refabricate: "re-fabrication",
  "new-edition-full": "nouvelle édition complète",
};

const PIECE: Record<string, string> = {
  preambule: "préambule",
  introduction: "introduction",
  chapitre: "chapitre",
  conclusion: "conclusion",
  essentiel: "l'essentiel",
  lexique: "lexique",
  annexe: "annexe",
};

const VISUEL: Record<string, string> = {
  schema: "schéma",
  chart: "graphique",
  illustration: "illustration",
  cover_bg: "fond de couverture",
  cover_final: "couverture finale",
  aplus: "contenu A+",
  mermaid: "Mermaid",
  chartjs: "Chart.js",
  openai: "image générée",
  upload: "importé",
  svg_template: "gabarit SVG",
};

const EXPORT: Record<string, string> = {
  epub: "EPUB 3 (Kindle)",
  pdf_print: "PDF intérieur (broché)",
  cover_ebook: "couverture ebook",
  cover_print: "couverture broché (full-wrap)",
  aplus: "contenu A+",
  audio: "audio",
};

/**
 * Le nom des langues, en toutes lettres et en français.
 *
 * Les écrans affichaient le code brut (« fr », « en ») ou pire, rien du tout : sur une
 * bibliothèque bilingue, l'utilisateur ne savait pas quelle couverture appartenait à
 * quelle édition (D-100). Le code reste bon pour une pastille de deux lettres ; une
 * légende, un onglet ou un titre demandent un mot.
 */
const LANGUE: Record<string, string> = {
  fr: "Français",
  en: "Anglais",
};

const traduire = (table: Record<string, string>, cle: string): string => table[cle] ?? cle;

/** « fr » → « Français ». Rend le code inchangé pour une langue non répertoriée. */
export const nomDeLangue = (cle: string): string => traduire(LANGUE, cle);

export const libelleRun = (cle: string): string => traduire(RUN, cle);
export const libelleLivre = (cle: string): string => traduire(LIVRE, cle);
export const libelleEdition = (cle: string): string => traduire(EDITION, cle);
export const libelleTypeDeRun = (cle: string): string => traduire(RUN_KIND, cle);
export const libellePiece = (cle: string): string => traduire(PIECE, cle);
export const libelleVisuel = (cle: string): string => traduire(VISUEL, cle);
export const libelleExport = (cle: string): string => traduire(EXPORT, cle);

/**
 * La cause d'une pause, en français, à partir du motif BRUT du service.
 *
 * `pausedReason` est le message d'erreur tel que le service l'a rendu — anglais, technique,
 * avec deux horodatages. Il a sa valeur : c'est la trace. Mais l'utilisateur qui rouvre son
 * écran a besoin d'une phrase, pas d'un `429 rate_limit_error`. Les deux coexistent donc :
 * la phrase à l'écran, la trace repliée en dessous.
 */
export function causeDePause(
  statut: string,
  motif: string | null,
  reprise: Date | null,
): { phrase: string; trace: string | null } {
  const trace = motif !== null && motif.trim() !== "" ? motif : null;
  if (statut === "paused_quota") {
    const heure =
      reprise === null
        ? "La génération reprendra dès que la fenêtre se rouvrira."
        : `Reprise automatique à ${reprise.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.`;
    return {
      phrase: `Fenêtre de quota Claude Max épuisée. ${heure} Vous pouvez fermer l'application.`,
      trace,
    };
  }
  if (statut === "paused_user") {
    return { phrase: "Génération mise en pause à votre demande.", trace };
  }
  if (statut === "failed") {
    return {
      phrase: "La génération s'est arrêtée sur une erreur. Le détail est ci-dessous.",
      trace,
    };
  }
  return { phrase: "", trace };
}

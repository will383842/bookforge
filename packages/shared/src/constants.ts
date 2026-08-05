/**
 * Constantes de plateforme. Source de vérité unique : aucun port, aucun nom de
 * répertoire, aucun plafond ne doit être réécrit ailleurs dans le code.
 * Références : docs/02 §1 et §3 (ports), docs/02 §4 (arborescence), docs/03 §2 (prérequis).
 */

/** Nom du répertoire racine des données utilisateur, sous le home de l'OS. */
export const DATA_ROOT_NAME = "BookForge";

/** Ports fixés par docs/02 §1 et §3 — décision ferme, pas de serveur Next custom. */
export const PORTS = {
  /** UI Next.js (docs/02 §1). */
  studio: 4780,
  /** Serveur WebSocket hébergé par le worker (docs/02 §3). */
  websocket: 4781,
} as const;

/** Ports des services docker-compose (décalés des valeurs par défaut, cf. D-006). */
export const SERVICE_PORTS = {
  postgres: 5433,
  redis: 6380,
} as const;

/** Prérequis machine vérifiés par `bookforge doctor` (docs/03 §2). */
export const REQUIREMENTS = {
  nodeMajorMin: 20,
  pnpmMajorMin: 9,
  javaMajorMin: 11,
  /** Espace disque libre minimal, en gigaoctets (docs/03 §2). */
  freeDiskGbMin: 10,
  /** Seuil d'alerte disque en exploitation (docs/18 §3). */
  freeDiskGbWarn: 5,
} as const;

/**
 * Binaires externes contrôlés par le doctor (docs/02 §1, docs/03 §2 et §4).
 * `required: false` = fonctionnalité dégradée mais outil utilisable.
 */
export const EXTERNAL_BINARIES = [
  {
    key: "docker",
    command: "docker",
    args: ["--version"],
    required: true,
    usage: "PostgreSQL + Redis (ADR-4)",
  },
  {
    key: "java",
    command: "java",
    args: ["-version"],
    required: true,
    usage: "epubcheck (docs/13)",
  },
  {
    key: "ghostscript",
    command: "gs",
    args: ["--version"],
    required: false,
    usage: "post-traitement PDF print (docs/13)",
  },
  // `mmdc` a quitté la liste (D-028 §1) : les schémas Mermaid sont rendus par le MÊME
  // moteur `mermaid` dans le Chromium Playwright que le doctor vérifie déjà — orienter
  // l'utilisateur vers un binaire que rien n'appelle serait un faux diagnostic.
] as const;

/** Langues du produit (docs/12) : FR source, EN cible native. */
export const LOCALES = ["fr", "en"] as const;
export type Locale = (typeof LOCALES)[number];

/** Modes de la passerelle LLM (ADR-8, ADR-10, docs/05). */
export const LLM_MODES = ["mock", "claude-max", "api-key"] as const;
export type LlmMode = (typeof LLM_MODES)[number];

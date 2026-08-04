/**
 * `packages/prompts` — les 57 gabarits, le compilateur et VÉRIF-PROMPTS (docs/02 §2).
 * Ce paquet ne fait JAMAIS d'appel réseau : il prépare le texte, la passerelle l'envoie.
 */

export * from "./template";
export * from "./compiler";
export * from "./linter";
export * from "./judge";
export * from "./catalogue";
export * from "./snapshot";

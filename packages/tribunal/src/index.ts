/**
 * `@bookforge/tribunal` — les 17 + 5 juges, l'anti-complaisance câblée, le garde-fou de
 * lisibilité, le banc d'essai et le rapport qualité (docs/08, annexe 99 D et L.3).
 *
 * Ce paquet ne touche JAMAIS la base : il décide, calcule et construit ; le worker lit et
 * écrit. C'est la même séparation que `scheduler.ts` — ce qui se décide se teste sans
 * infrastructure.
 */

export * from "./readability";
export * from "./verdict";
export * from "./loop";
export * from "./bench";
export * from "./runners";
export * from "./disclosure";
export * from "./report";
export * from "./calibrate";

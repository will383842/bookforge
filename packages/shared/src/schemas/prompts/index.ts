/**
 * Les schémas de sortie des 57 prompts (docs/07 §2 : « un par prompt, testés »).
 *
 * Un fichier par famille, comme les gabarits. Ce baril est écrit par l'INTÉGRATEUR seul :
 * les escouades ne touchent qu'à leur propre famille (docs/17 §4 bis), et un baril partagé
 * serait exactement le point de conflit que cette règle évite.
 */

export * from "./strategie";
export * from "./recherche";
export * from "./architecture";
export * from "./ecriture";
export * from "./reecriture";
export * from "./images";
export * from "./audio";
export * from "./traduction";
export * from "./buzz";
/**
 * Les gabarits de moule (docs/10 §4) sont hors des 57, mais leurs schémas de sortie vivent
 * ici comme les autres : VÉRIF-PROMPTS croise TOUT `outputSchema` déclaré contre le registre
 * réel, et un schéma absent du baril ferait échouer le linter sur un gabarit parfaitement
 * valide — ou, pire, le laisserait passer avec un nom mort si le registre était optionnel.
 */
export * from "./moule";

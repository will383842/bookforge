/**
 * `@bookforge/db` — schéma Prisma (docs/04), migrations, client typé, seeds.
 * Ce paquet ne contient AUCUNE logique métier (docs/02 §2).
 */

export * from "./client";
export * from "./seed";
export * from "./backup";
export * from "./corbeille";
export * from "./edition-manuelle";
export {
  sauvegarderLivre,
  restaurerLivre as restaurerLivreDepuisSauvegarde,
  verifierArchiveLivre,
  manifesteLivreSchema,
  executer,
  type ManifesteLivre,
} from "./etat-livre";
export * from "./depot-sauvegardes";

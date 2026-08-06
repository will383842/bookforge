-- Reprise des commandes abandonnées (D-034, docs/02 §3, docs/06 §5).
--
-- `CommandQueue` n'avait ni date de prise ni bail. Un worker tué entre l'`UPDATE` qui passe
-- la ligne en `processing` et son traitement laissait donc la ligne `processing` POUR
-- TOUJOURS : aucune requête ne la reprenait, et le bouton du Studio qui l'avait posée
-- restait sans effet et sans la moindre trace — la panne que ce fichier existe pour
-- supprimer.
--
-- `startedAt` est la seule trace nécessaire, et c'est exactement celle que `StepState` porte
-- déjà pour le même problème (`recoverRun`, docs/06 §5) : au-delà du bail, soit le processus
-- est mort, soit la commande dépasse toute durée plausible — aucune commande n'appelle le
-- modèle, la plus longue est une transaction qui construit un plan.
--
-- Colonne NULLABLE, sans valeur par défaut : la migration est sûre sur une base contenant
-- déjà des lignes, et une ligne `processing` sans date de prise est orpheline par
-- construction — elle vient d'un worker antérieur à cette colonne, donc d'un processus qui
-- n'existe plus.

ALTER TABLE "CommandQueue" ADD COLUMN "startedAt" TIMESTAMP(3);

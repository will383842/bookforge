-- Verrou de run : UN SEUL run actif par livre (docs/04 §3, docs/06 §4).
--
-- Cette contrainte est EXIGÉE par docs/04 « Points de conception » §3 et n'est pas
-- exprimable dans le schéma Prisma : c'est un index unique PARTIEL, conditionné par le
-- statut. Sans elle, deux lancements simultanés sur le même livre produiraient deux DAG
-- concurrents écrivant les mêmes chapitres — corruption silencieuse du manuscrit.
--
-- Statuts considérés comme « actifs » (docs/04, champ PipelineRun.status) :
--   running | paused_quota | paused_user
-- Les statuts terminaux (failed, completed, cancelled) n'occupent pas le verrou :
-- un livre peut donc avoir un historique de runs terminés aussi long que voulu.
--
-- Toute tentative d'insertion d'un second run actif échoue avec une violation
-- d'unicité, que la couche applicative traduit en erreur métier explicite.

CREATE UNIQUE INDEX "PipelineRun_un_run_actif_par_livre"
  ON "PipelineRun" ("bookId")
  WHERE "status" IN ('running', 'paused_quota', 'paused_user');

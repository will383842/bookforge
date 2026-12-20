-- 5.2-B (D-196) : un verdict dit quel texte il a jugé. Nul = verdict d'avant ; aucune reprise de données.
ALTER TABLE "Verdict" ADD COLUMN "textHash" TEXT;

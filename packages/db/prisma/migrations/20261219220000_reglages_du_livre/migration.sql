-- Tâche 2.1 : nouveaux réglages du livre. UNE migration, ADDITIVE : aucun DROP, aucun
-- DELETE, aucune valeur existante modifiée.

-- Book : le défaut de `locales` ne change que pour les livres NOUVEAUX.
ALTER TABLE "Book" ALTER COLUMN "locales" SET DEFAULT ARRAY['fr']::TEXT[];
ALTER TABLE "Book" ADD COLUMN "launchBrief" JSONB;
ALTER TABLE "Book" ADD COLUMN "checkpointTrial" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Book" ADD COLUMN "trimFormat" TEXT;
ALTER TABLE "Book" ADD COLUMN "bookType" TEXT;

-- LlmCall : NULL = « non mesuré », jamais 0.
ALTER TABLE "LlmCall" ADD COLUMN "mode" TEXT;
ALTER TABLE "LlmCall" ADD COLUMN "compte" TEXT;
ALTER TABLE "LlmCall" ADD COLUMN "language" TEXT;
ALTER TABLE "LlmCall" ADD COLUMN "inputTokens" INTEGER;
ALTER TABLE "LlmCall" ADD COLUMN "outputTokens" INTEGER;
ALTER TABLE "LlmCall" ADD COLUMN "cacheTokens" INTEGER;
ALTER TABLE "LlmCall" ADD COLUMN "costUsd" DECIMAL(12,6);

-- PipelineRun
ALTER TABLE "PipelineRun" ADD COLUMN "maxCostUsd" DECIMAL(12,2);

-- Asset : NULL = commun à toutes les langues.
ALTER TABLE "Asset" ADD COLUMN "language" TEXT;

-- Edition : la source française d'une édition traduite, sans cascade.
ALTER TABLE "Edition" ADD COLUMN "sourceEditionId" TEXT;
CREATE INDEX "Edition_sourceEditionId_idx" ON "Edition"("sourceEditionId");
ALTER TABLE "Edition" ADD CONSTRAINT "Edition_sourceEditionId_fkey"
  FOREIGN KEY ("sourceEditionId") REFERENCES "Edition"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AlterTable
ALTER TABLE "Book" ADD COLUMN     "checkpointToc" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "coverMode" TEXT,
ADD COLUMN     "forcedChapters" INTEGER,
ADD COLUMN     "formats" TEXT[] DEFAULT ARRAY['ebook', 'print']::TEXT[],
ADD COLUMN     "locales" TEXT[] DEFAULT ARRAY['fr', 'en']::TEXT[];

-- AlterTable
ALTER TABLE "PipelineRun" ADD COLUMN     "plan" JSONB;

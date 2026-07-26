-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "AuthorPersona" (
    "id" TEXT NOT NULL,
    "penName" TEXT NOT NULL,
    "bio" TEXT NOT NULL,
    "photoPath" TEXT,
    "styleGuide" JSONB NOT NULL,
    "sampleTexts" JSONB NOT NULL,
    "voiceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "AuthorPersona_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NarrationProfile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "inspiredBy" TEXT,
    "mechanics" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NarrationProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mold" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Mold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromptTemplate" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "phase" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "outputSchema" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromptTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JudgeDefinition" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rubric" JSONB NOT NULL,
    "blocking" BOOLEAN NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JudgeDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Book" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "personaId" TEXT NOT NULL,
    "moldId" TEXT NOT NULL,
    "narrationId" TEXT,
    "audience" TEXT NOT NULL,
    "sliders" JSONB NOT NULL,
    "brand" TEXT,
    "targetWords" INTEGER NOT NULL DEFAULT 25000,
    "status" TEXT NOT NULL,
    "identityCard" JSONB,
    "bible" JSONB,
    "seriesId" TEXT,
    "updateReminderMonths" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Book_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Series" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sharedBible" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Edition" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "versionLabel" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "changelog" TEXT,
    "publishedAt" TIMESTAMP(3),
    "qualityReport" JSONB,
    "kdpKit" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Edition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Chapter" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "sourceChapterId" TEXT,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "brief" JSONB,
    "currentVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Chapter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChapterVersion" (
    "id" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "wordCount" INTEGER NOT NULL,
    "producedBy" TEXT NOT NULL,
    "summary" TEXT,
    "diffFromId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChapterVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GlossaryEntry" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "definition" TEXT NOT NULL,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "firstChapter" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GlossaryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Fact" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "claim" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "sourceTitle" TEXT NOT NULL,
    "sourceQuote" TEXT,
    "sourceDate" TEXT,
    "reliability" INTEGER NOT NULL,
    "crossChecked" BOOLEAN NOT NULL DEFAULT false,
    "critical" BOOLEAN NOT NULL DEFAULT false,
    "humanApproved" BOOLEAN,
    "usedIn" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Fact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PipelineRun" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "editionId" TEXT,
    "kind" TEXT NOT NULL,
    "scope" JSONB,
    "status" TEXT NOT NULL,
    "pausedReason" TEXT,
    "costTokens" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PipelineRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StepState" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "stepKey" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "inputHash" TEXT,
    "artifactRef" JSONB,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StepState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LlmCall" (
    "id" TEXT NOT NULL,
    "runId" TEXT,
    "stepKey" TEXT,
    "promptKey" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "request" TEXT NOT NULL,
    "response" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "approxTokens" INTEGER,
    "outcome" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LlmCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromptSnapshot" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "editionId" TEXT,
    "content" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromptSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TemplateSuggestion" (
    "id" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "suggestion" TEXT NOT NULL,
    "sourceNote" TEXT,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TemplateSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompiledPrompt" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "editedByUser" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompiledPrompt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Verdict" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "judgeKey" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "loop" INTEGER NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "charges" JSONB NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "humanOverride" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Verdict_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "chapterPosition" INTEGER,
    "figKey" TEXT,
    "type" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceCode" TEXT,
    "filePath" TEXT NOT NULL,
    "altText" TEXT,
    "caption" TEXT,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "einkChecked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoverDesign" (
    "id" TEXT NOT NULL,
    "editionId" TEXT NOT NULL,
    "layers" JSONB NOT NULL,
    "chosenBgAssetId" TEXT,
    "finalAssetId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoverDesign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookArtifact" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "chapterPosition" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "validated" BOOLEAN NOT NULL DEFAULT false,
    "testedModels" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookArtifact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArtifactTest" (
    "id" TEXT NOT NULL,
    "artifactId" TEXT NOT NULL,
    "targetModel" TEXT NOT NULL,
    "input" TEXT NOT NULL,
    "output" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "loop" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ArtifactTest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Export" (
    "id" TEXT NOT NULL,
    "editionId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "epubcheckOk" BOOLEAN,
    "checksLog" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Export_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommandQueue" (
    "id" TEXT NOT NULL,
    "command" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommandQueue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppEvent" (
    "id" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AuthorPersona_penName_key" ON "AuthorPersona"("penName");

-- CreateIndex
CREATE UNIQUE INDEX "NarrationProfile_name_key" ON "NarrationProfile"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Mold_key_key" ON "Mold"("key");

-- CreateIndex
CREATE INDEX "PromptTemplate_phase_active_idx" ON "PromptTemplate"("phase", "active");

-- CreateIndex
CREATE UNIQUE INDEX "PromptTemplate_key_version_key" ON "PromptTemplate"("key", "version");

-- CreateIndex
CREATE INDEX "JudgeDefinition_language_blocking_idx" ON "JudgeDefinition"("language", "blocking");

-- CreateIndex
CREATE UNIQUE INDEX "JudgeDefinition_key_language_version_key" ON "JudgeDefinition"("key", "language", "version");

-- CreateIndex
CREATE INDEX "Book_status_idx" ON "Book"("status");

-- CreateIndex
CREATE INDEX "Book_deletedAt_idx" ON "Book"("deletedAt");

-- CreateIndex
CREATE INDEX "Edition_bookId_status_idx" ON "Edition"("bookId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Edition_bookId_language_versionLabel_key" ON "Edition"("bookId", "language", "versionLabel");

-- CreateIndex
CREATE UNIQUE INDEX "Chapter_currentVersionId_key" ON "Chapter"("currentVersionId");

-- CreateIndex
CREATE INDEX "Chapter_bookId_language_position_idx" ON "Chapter"("bookId", "language", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Chapter_bookId_language_position_key" ON "Chapter"("bookId", "language", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ChapterVersion_chapterId_number_key" ON "ChapterVersion"("chapterId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "GlossaryEntry_bookId_language_term_key" ON "GlossaryEntry"("bookId", "language", "term");

-- CreateIndex
CREATE INDEX "Fact_bookId_critical_idx" ON "Fact"("bookId", "critical");

-- CreateIndex
CREATE INDEX "PipelineRun_bookId_status_idx" ON "PipelineRun"("bookId", "status");

-- CreateIndex
CREATE INDEX "StepState_runId_status_idx" ON "StepState"("runId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "StepState_runId_stepKey_key" ON "StepState"("runId", "stepKey");

-- CreateIndex
CREATE INDEX "LlmCall_runId_idx" ON "LlmCall"("runId");

-- CreateIndex
CREATE INDEX "LlmCall_promptKey_outcome_idx" ON "LlmCall"("promptKey", "outcome");

-- CreateIndex
CREATE UNIQUE INDEX "PromptSnapshot_runId_key" ON "PromptSnapshot"("runId");

-- CreateIndex
CREATE INDEX "TemplateSuggestion_status_idx" ON "TemplateSuggestion"("status");

-- CreateIndex
CREATE UNIQUE INDEX "CompiledPrompt_bookId_templateKey_key" ON "CompiledPrompt"("bookId", "templateKey");

-- CreateIndex
CREATE INDEX "Verdict_runId_targetType_targetId_idx" ON "Verdict"("runId", "targetType", "targetId");

-- CreateIndex
CREATE INDEX "Asset_bookId_type_idx" ON "Asset"("bookId", "type");

-- CreateIndex
CREATE INDEX "Asset_bookId_figKey_idx" ON "Asset"("bookId", "figKey");

-- CreateIndex
CREATE INDEX "CoverDesign_editionId_idx" ON "CoverDesign"("editionId");

-- CreateIndex
CREATE INDEX "BookArtifact_bookId_validated_idx" ON "BookArtifact"("bookId", "validated");

-- CreateIndex
CREATE INDEX "ArtifactTest_artifactId_loop_idx" ON "ArtifactTest"("artifactId", "loop");

-- CreateIndex
CREATE INDEX "Export_editionId_type_idx" ON "Export"("editionId", "type");

-- CreateIndex
CREATE INDEX "CommandQueue_status_createdAt_idx" ON "CommandQueue"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AppEvent_level_createdAt_idx" ON "AppEvent"("level", "createdAt");

-- CreateIndex
CREATE INDEX "AppEvent_scope_createdAt_idx" ON "AppEvent"("scope", "createdAt");

-- AddForeignKey
ALTER TABLE "Book" ADD CONSTRAINT "Book_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "AuthorPersona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Book" ADD CONSTRAINT "Book_moldId_fkey" FOREIGN KEY ("moldId") REFERENCES "Mold"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Book" ADD CONSTRAINT "Book_narrationId_fkey" FOREIGN KEY ("narrationId") REFERENCES "NarrationProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Book" ADD CONSTRAINT "Book_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Edition" ADD CONSTRAINT "Edition_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_sourceChapterId_fkey" FOREIGN KEY ("sourceChapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_currentVersionId_fkey" FOREIGN KEY ("currentVersionId") REFERENCES "ChapterVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChapterVersion" ADD CONSTRAINT "ChapterVersion_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChapterVersion" ADD CONSTRAINT "ChapterVersion_diffFromId_fkey" FOREIGN KEY ("diffFromId") REFERENCES "ChapterVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GlossaryEntry" ADD CONSTRAINT "GlossaryEntry_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fact" ADD CONSTRAINT "Fact_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PipelineRun" ADD CONSTRAINT "PipelineRun_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PipelineRun" ADD CONSTRAINT "PipelineRun_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "Edition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StepState" ADD CONSTRAINT "StepState_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PipelineRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromptSnapshot" ADD CONSTRAINT "PromptSnapshot_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PipelineRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromptSnapshot" ADD CONSTRAINT "PromptSnapshot_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "Edition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompiledPrompt" ADD CONSTRAINT "CompiledPrompt_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Verdict" ADD CONSTRAINT "Verdict_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PipelineRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoverDesign" ADD CONSTRAINT "CoverDesign_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "Edition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoverDesign" ADD CONSTRAINT "CoverDesign_chosenBgAssetId_fkey" FOREIGN KEY ("chosenBgAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoverDesign" ADD CONSTRAINT "CoverDesign_finalAssetId_fkey" FOREIGN KEY ("finalAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookArtifact" ADD CONSTRAINT "BookArtifact_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtifactTest" ADD CONSTRAINT "ArtifactTest_artifactId_fkey" FOREIGN KEY ("artifactId") REFERENCES "BookArtifact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Export" ADD CONSTRAINT "Export_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "Edition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


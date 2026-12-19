# 04 — Base de données : schéma Prisma complet

Schéma NORMATIF — l'autopilot le transcrit dans `packages/db/prisma/schema.prisma` en y ajoutant les champs inverses de relation et attributs `@relation` que Prisma exige (les relations voulues sont indiquées ; leur absence dans un extrait n'autorise jamais un scalaire orphelin : TOUTE clé étrangère est une vraie relation, sauf `LlmCall` volontairement découplé) (types utilitaires : tous les `Json` sont doublés d'un schéma zod dans `packages/shared/schemas/`, source de vérité des structures internes). Conventions : ids `cuid()`, horodatage `createdAt/updatedAt` partout (omis ci-dessous pour la lisibilité), suppression douce (`deletedAt`) sur Book, AuthorPersona, Edition.

```prisma
// ===================== RÉFÉRENTIELS =====================

model AuthorPersona {          // vos auteurs maison
  id            String  @id @default(cuid())
  penName       String  @unique
  bio           String            // JAMAIS de diplômes/titres inventés (N.14)
  photoPath     String?
  styleGuide    Json              // ton, phrase, exemples, interdits — schéma zod StyleGuide
  sampleTexts   Json              // extraits d'étalonnage écrits pour ce persona
  voiceId       String?           // voix TTS (V1.1)
  books         Book[]
}

model NarrationProfile {       // profils "inspiré de" (mécaniques décrites, jamais d'extraits — N.7)
  id            String  @id @default(cuid())
  name          String  @unique  // ex. "Fable à deux mentors", "Frontal provocateur"
  inspiredBy    String?           // référence indicative ("à la manière de…"), non contractuelle
  mechanics     Json              // structure, rythme, rapport lecteur, tics — schéma NarrationMechanics
  books         Book[]
}

model Mold {                   // moules éditoriaux (seed : 8 + fiction)
  id            String  @id @default(cuid())
  key           String  @unique  // essai|guide|marque|technique|prompts|skills|automatisations|workbook|fiction
  name          String
  config        Json              // structure imposée, prompts additionnels, juges actifs/seuils — schéma MoldConfig
  books         Book[]
}

model PromptTemplate {         // les 57 gabarits maîtres, versionnés
  id            String  @id @default(cuid())
  key           String            // ex. "S1-carte-identite"
  version       Int
  phase         String            // strategie|recherche|architecture|ecriture|reecriture|images|audio|traduction|buzz|moule (D-011 — les gabarits de moule ont la phase `moule` et sont HORS du décompte des 57)
  model         String            // "opus" | "sonnet" (résolus par la passerelle)
  template      String            // texte du gabarit avec variables {{...}}
  outputSchema  Json              // JSON Schema de la sortie attendue
  active        Boolean @default(true)
  @@unique([key, version])
}

model JudgeDefinition {        // 17 juges + 5 juges fiction × 2 langues = 44 seeds
  id            String  @id @default(cuid())
  key           String            // ex. "J1-enfant"
  language      String            // fr | en
  name          String
  rubric        Json              // grille ancrée : critères, ancres de notes, seuil
  blocking      Boolean
  version       Int
  @@unique([key, language, version])
}

// ===================== LIVRE ET ÉDITIONS =====================

model Book {
  id            String  @id @default(cuid())
  title         String
  subtitle      String?
  personaId     String
  persona       AuthorPersona @relation(fields: [personaId], references: [id])
  moldId        String
  mold          Mold    @relation(fields: [moldId], references: [id])
  narrationId   String?
  narration     NarrationProfile? @relation(fields: [narrationId], references: [id])
  audience      String            // dirigeants|grand-public|debutants|experts|tous
  sliders       Json              // technicité, ton, densité, humour (0-100)
  brand         String?           // toggle marque 3 niveaux (doc 10 §1) : null/"aucune" | "mention" | "marque" — le commentaire 2 états d'origine était périmé depuis la v1.2
  locales       String[] @default(["fr"])   // français seul pour un livre NEUF ; fr+en = choix explicite (tâche 2.1)
  launchBrief   Json?             // bref de lancement copié au départ (schéma LaunchBrief) — tâche 2.1
  checkpointTrial Boolean @default(false)
  trimFormat    String?           // 5x8 | 5.5x8.5 | 6x9 ; nul = anciens livres, rendu inchangé
  bookType      String?
  targetWords   Int     @default(25000)
  status        String            // draft|generating|paused|awaiting_review|ready|published|archived
  identityCard  Json?             // Carte d'Identité du Livre (S1)
  bible         Json?             // bible du livre / bible narrative (A3) — schéma BookBible
  editions      Edition[]
  chapters      Chapter[]
  assets        Asset[]
  facts         Fact[]
  promptSet     CompiledPrompt[]
  runs          PipelineRun[]
  seriesId      String?
  series        Series? @relation(fields: [seriesId], references: [id])
  updateReminderMonths Int?      // rappel "mise à jour disponible" (doc 15 §3)
  glossary      GlossaryEntry[]
  artifacts     BookArtifact[]
}

model Series {                 // collections/sagas (page série KDP, bible partagée)
  id            String  @id @default(cuid())
  name          String
  sharedBible   Json?
  books         Book[]
}

model Edition {                // le cœur du système de mises à jour (doc 15)
  id            String  @id @default(cuid())
  bookId        String
  book          Book    @relation(fields: [bookId], references: [id])
  language      String            // code BCP 47 (fr, en, de…)
  sourceEditionId String?         // édition française dont celle-ci est tirée ; SANS cascade
  sourceFingerprint String?       // empreinte du français traduit : différente = traduction périmée
  versionLabel  String            // "1.0", "1.1"…
  status        String            // building|awaiting_review|ready|published|superseded
  changelog     String?           // ce qui change vs l'édition précédente
  publishedAt   DateTime?
  exports       Export[]
  qualityReport Json?             // rapport complet du Tribunal pour CETTE édition
  kdpKit        Json?             // description, mots-clés, catégories, prix, déclaration IA
  // --- Retour de publication : rempli APRÈS la mise en ligne, jamais avant (doc 15 §2 bis) ---
  campaignCode   String? @unique  // code du QR de la page 5 (doc 09 §6) — un par édition ; le FORMAT est un suffixe d'URL, pas une partie du code
  asin           String?          // attribué par Amazon à la publication — inconnu à la fabrication
  amazonUrl      String?          // URL de la fiche produit du marketplace principal
  printIsbn      String?          // ISBN broché (KDP gratuit ou AFNIL) — distinct de l'ASIN ebook
  webPublishedAt DateTime?        // mise en ligne de la page sur axion-ia.com (doc 13 §3 bis)
}

// ===================== MANUSCRIT =====================

model Chapter {
  id            String  @id @default(cuid())
  bookId        String
  book          Book    @relation(fields: [bookId], references: [id])
  language      String            // fr | en — les chapitres EN sont des lignes distinctes liées par sourceChapterId
  sourceChapterId String?         // pour la version EN : le chapitre FR d'origine
  position      Int               // 0=préambule, 1=introduction, 2..n=chapitres, n+1=conclusion, n+2=essentiel, n+3=lexique
  kind          String            // preambule|introduction|chapitre|conclusion|essentiel|lexique|annexe
  title         String
  brief         Json?             // brief A4 : objectif, faits, visuels, transition
  currentVersionId String? @unique
  currentVersion ChapterVersion? @relation("currentVersion", fields: [currentVersionId], references: [id])
  versions      ChapterVersion[]
  @@unique([bookId, language, position])
}

model ChapterVersion {          // versionnage intégral — rien n'est écrasé (ADR-7)
  id            String  @id @default(cuid())
  chapterId     String
  chapter       Chapter @relation(fields: [chapterId], references: [id])
  number        Int
  content       String            // Markdown pivot (ADR-6) — inclut {{aretenir}}, {{fig:...}}
  wordCount     Int
  producedBy    String            // clé du prompt/de la passe qui a produit cette version
  summary       String?           // résumé de continuité (E4)
  diffFromId    String?           // version précédente (vue diff UI)
  currentOf     Chapter? @relation("currentVersion")
  @@unique([chapterId, number])
}

model GlossaryEntry {           // alimente le lexique de fin de livre et le contrôle terminologique
  id            String  @id @default(cuid())
  bookId        String
  book          Book    @relation(fields: [bookId], references: [id])
  language      String
  term          String
  definition    String
  approved      Boolean @default(false)   // validation J1/J2 de la définition (doc 09)
  firstChapter  Int               // premier chapitre d'apparition
  @@unique([bookId, language, term])
}

// ===================== FAITS ET SOURCES =====================

model Fact {
  id            String  @id @default(cuid())
  bookId        String
  book          Book    @relation(fields: [bookId], references: [id])
  claim         String
  sourceUrl     String
  sourceTitle   String
  sourceQuote   String?           // citation exacte du passage source (N.1)
  sourceDate    String?
  reliability   Int               // 1-5
  crossChecked  Boolean @default(false)   // confirmé par 2e source (R3)
  critical      Boolean @default(false)   // fait décisif → validation humaine (N.1)
  humanApproved Boolean?
  usedIn        Json?             // positions de chapitres qui l'utilisent
}

// ===================== PIPELINE =====================

model PipelineRun {             // un lancement (génération initiale OU mise à jour)
  id            String  @id @default(cuid())
  bookId        String
  book          Book    @relation(fields: [bookId], references: [id])
  editionId     String?
  kind          String            // RUN_KINDS (D-010) : full|update-chapter|update-visuals|retest-artifacts|refresh-facts|translate-sync|refabricate|new-edition-full — la liste complète est celle de doc 15 §1
  scope         Json?             // périmètre pour les updates
  status        String            // running|paused_quota|paused_user|failed|completed|cancelled
  pausedReason  String?
  costTokens    Json?             // compteurs par étape
  steps         StepState[]
}

model StepState {               // LA machine à états persistée (doc 06)
  id            String  @id @default(cuid())
  runId         String
  run           PipelineRun @relation(fields: [runId], references: [id])
  stepKey       String            // ex. "E3:chapitre:4", "J6:chapitre:4:boucle:2"
  status        String            // pending|running|done|failed|skipped
  attempt       Int     @default(0)
  inputHash     String?           // idempotence : même entrée → réutilise l'artefact
  artifactRef   Json?             // référence de l'artefact produit (version, asset…)
  error         String?
  startedAt     DateTime?
  endedAt       DateTime?
  @@unique([runId, stepKey])
}

model LlmCall {                 // traçabilité totale (ADR-7)
  id            String  @id @default(cuid())
  runId         String?
  stepKey       String?
  promptKey     String
  model         String
  request       String            // prompt complet envoyé
  response      String
  durationMs    Int
  approxTokens  Int?
  mode          String?           // api|forfait — NUL = non mesuré, jamais 0
  compte        String?           // A|B|C — jamais la clé
  language      String?           // code BCP 47 strict
  inputTokens   Int?
  outputTokens  Int?
  cacheWriteTokens Int?
  cacheReadTokens  Int?
  costUsd       Decimal? @db.Decimal(18,9)   // la MESURE, arrondie vers le haut à 9 décimales
  reservedUsd   Decimal? @db.Decimal(18,9)   // la RÉSERVE posée avant l'appel (tâche 2.4)
  outcome       String            // ok|schema_retry|error|quota_paused
}

model PromptSnapshot {          // gel du PromptSet par run (doc 07 §4) — archivé avec l'édition
  id            String  @id @default(cuid())
  runId         String  @unique
  editionId     String?
  content       Json              // les 57 prompts compilés exacts + versions des gabarits
}

model TemplateSuggestion {      // améliorations suggérées des gabarits (doc 07 §5) — jamais auto-appliquées
  id            String  @id @default(cuid())
  templateKey   String
  suggestion    String
  sourceNote    String?           // le retour de checkpoint qui l'a motivée
  status        String  @default("proposed")  // proposed|accepted|rejected
}

model CompiledPrompt {          // les 57 prompts spécialisés d'un livre (PARTIE B)
  id            String  @id @default(cuid())
  bookId        String
  book          Book    @relation(fields: [bookId], references: [id])
  templateKey   String
  content       String
  editedByUser  Boolean @default(false)   // votre édition manuelle prime et survit aux recompilations
  @@unique([bookId, templateKey])
}

// ===================== JUGEMENTS =====================

model Verdict {
  id            String  @id @default(cuid())
  runId         String
  run           PipelineRun @relation(fields: [runId], references: [id])
  judgeKey      String
  language      String
  targetType    String            // chapter_version|book|asset|audio_segment|artifact
  targetId      String
  loop          Int
  score         Float
  charges       Json              // reproches AVEC citations exactes localisées (N.12)
  passed        Boolean
  humanOverride Boolean @default(false)   // arbitrage humain après 3 boucles (N.12)
}

// ===================== VISUELS =====================

model Asset {
  id            String  @id @default(cuid())
  bookId        String
  book          Book    @relation(fields: [bookId], references: [id])
  chapterPosition Int?
  figKey        String?           // correspond à {{fig:...}} dans le pivot
  type          String            // schema|chart|illustration|cover_bg|cover_final|aplus
  source        String            // mermaid|chartjs|openai|upload|svg_template
  sourceCode    String?           // code mermaid / spec chart.js / prompt image
  filePath      String
  altText       String?
  caption       String?
  approved      Boolean @default(false)   // verdict J11
  einkChecked   Boolean @default(false)   // lisibilité niveaux de gris
}

model CoverDesign {              // studio couverture (doc 11)
  id            String  @id @default(cuid())
  editionId     String
  edition       Edition @relation(fields: [editionId], references: [id])
  layers        Json              // couches SVG nommées, chacune avec son panneau front|spine|back (doc 11 §3-§4) : fond, titre, sous-titre, auteur, bandeau + couches back.* du panneau arrière
  chosenBgAssetId String?
  finalAssetId  String?
}

// ===================== BANC D'ESSAI (livres-artefacts) =====================

model BookArtifact {             // un prompt/skill/automatisation figurant dans un livre
  id            String  @id @default(cuid())
  bookId        String
  book          Book    @relation(fields: [bookId], references: [id])
  chapterPosition Int
  kind          String            // prompt|skill|automation
  title         String
  body          String            // le contenu copiable exact publié dans le livre
  tests         ArtifactTest[]
  validated     Boolean @default(false)   // J16
  testedModels  Json?             // versions/dates de modèles testés (affichés dans le livre)
}

model ArtifactTest {
  id            String  @id @default(cuid())
  artifactId    String
  artifact      BookArtifact @relation(fields: [artifactId], references: [id])
  targetModel   String            // claude|chatgpt|gemini (selon connecteurs configurés)
  input         String
  output        String
  verdict       String            // pass|fail
  loop          Int
}

// ===================== FABRICATION ET DIVERS =====================

model Export {
  id            String  @id @default(cuid())
  editionId     String
  edition       Edition @relation(fields: [editionId], references: [id])
  type          String            // epub|pdf_print|cover_ebook|cover_print|aplus|audio (V1.1)
  filePath      String
  sizeBytes     Int
  epubcheckOk   Boolean?
  checksLog     Json?             // détail des validations (doc 13)
}

model CommandQueue {             // commandes UI → worker (doc 02 §3)
  id            String  @id @default(cuid())
  command       String
  payload       Json
  status        String            // pending|processing|done|failed
}

model AppEvent {                 // journal d'audit + flux temps réel persisté
  id            String  @id @default(cuid())
  level         String            // info|warn|error
  scope         String
  message       String
  data          Json?
}
```

## Points de conception à respecter

1. **Idempotence par `inputHash`** : avant d'exécuter une étape, le worker hache ses entrées (contenu + version des prompts + config) ; hash identique + statut `done` → réutilisation, pas de régénération. C'est ce qui rend les reprises et mises à jour économes en quota Max.
2. **La langue est une dimension, pas une copie** : chapitres, glossaire, verdicts et éditions portent `language` ; la version EN est un ensemble de lignes propres, jamais un champ « translated » écrasable.
3. **Migrations uniquement additives** pendant l'autopilot (pas de drop) ; toute migration régénère les seeds idempotents. Exception autorisée et exigée : une migration SQL brute crée l'**index unique partiel** garantissant « un seul run actif par livre » (`CREATE UNIQUE INDEX ... ON "PipelineRun"("bookId") WHERE status IN ('running','paused_quota','paused_user')`) — non exprimable en schéma Prisma, documenté dans la migration.
4. **Sauvegardes** : dump pg + copie incrémentale de `~/BookForge/assets` quotidiens (doc 18) ; la commande `bookforge restore` est testée (doc 16).
5. Index à poser d'office : `StepState(runId,status)`, `Verdict(runId,targetType,targetId)`, `LlmCall(runId)`, `Chapter(bookId,language,position)`, `Fact(bookId,critical)`.

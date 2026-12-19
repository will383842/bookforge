# Consignes de codage, troisième vague (après la fusion de #6)

Cadre commun : celui de `CONSIGNES-VAGUE-2.md` (première partie). Lis `CLAUDE.md` du dépôt. Branche de départ `origin/lot-1-clarte`, PR en BROUILLON. Un écart nécessaire se dit dans la description de la PR, il ne se cache pas.

## Tâche 2.1 : nouveaux réglages du livre en base

Branche : `claude/tache-2-1-reglages-base`. À lire : `CORRECTIONS.md` (sections 2.1), `LANGUES.md` (Technique), `AUTEUR.md`, `packages/db/prisma/schema.prisma`, `packages/shared/src/schemas/launch.ts`, `packages/llm/src/journal.ts`.

Fichiers autorisés : `packages/db/**`, `packages/shared/src/schemas/launch.ts` et ses tests, un nouveau `packages/shared/src/schemas/launch-brief.ts` et son test, l'export dans `packages/shared/src/index.ts`, `packages/llm/src/journal.ts` et son test, les tests que le nouveau défaut de langue rend faux. INTERDIT : `context.ts`, `execute.ts`, `commands.ts`, `plan.ts`, `schemas/book.ts`, `apps/studio/**`, `packages/prompts/**`.

1. UNE seule migration Prisma, additive : aucun `DROP`, aucun `DELETE`, aucune valeur existante modifiée.
   - `Book` : `launchBrief Json?`, `checkpointTrial Boolean @default(false)`, `trimFormat String?`, `bookType String?`. Défaut de `locales` : `["fr"]` pour les livres NOUVEAUX seulement ; les livres existants gardent leur valeur.
   - `LlmCall` : `mode`, `compte`, `language` en `String?` ; `inputTokens`, `outputTokens`, `cacheTokens` en `Int?` ; `costUsd Decimal? @db.Decimal(12, 6)`. Jamais de nombre à virgule flottante pour l'argent. Nul veut dire « non mesuré », jamais 0.
   - `PipelineRun` : `maxCostUsd Decimal? @db.Decimal(12, 2)`.
   - `Asset` : `language String?` (nul = commun à toutes les langues).
   - `Edition` : `sourceEditionId String?`, relation vers l'édition française traduite, sans suppression en cascade.
2. `launch-brief.ts`, schéma Zod strict avec `version: 1` : sujet, lecteur, promesse, style choisi (clé, et livre modèle facultatif, jamais imprimé), histoires vraies et faits fournis par l'auteur (chacun avec une origine), mode `api` ou `forfait`, nom d'auteur affiché, biographie COPIÉE au lancement avec la version de sa fiche. Longueurs maximales partout. Pas de comptes autorisés : la bascule A, B, C est automatique.
3. `launch.ts` : langue par défaut `["fr"]`. Une demande explicite de plusieurs langues reste acceptée, le comportement du plan ne change pas.
4. `journal.ts` : enregistre mode, compte, jetons et coût quand ils sont connus ; sinon nul. Aucune clé ni extrait de clé dans le journal.

Tests attendus : migration appliquée sur une base vide ; un livre créé par l'ancien schéma garde ses langues ; livre neuf en français seul ; coût `0.000123` relu exactement ; bref invalide, inconnu ou trop long refusé ; édition traduite reliée à sa source. Les tests de base tournent sur GitHub. Vérifie en plus avec `pnpm typecheck`, eslint et prettier sur les fichiers touchés.

## Tâche 1.5 : outil d'essai

Branche : `claude/tache-1-5-outil-essai`. À lire : `CORRECTIONS.md` (1.5 et 1.7), les gabarits d'écriture et de jugement de `packages/prompts/templates`, la commande `calibrate`, la façon dont le worker appelle l'écriture et les juges.

Fichiers autorisés : `packages/cli/src/commands/essai.ts` et son test, des aides dans `packages/cli/src/lib/essai/**`, `packages/cli/essai/**` (texte d'exemple inventé), l'enregistrement de la commande dans `packages/cli/src/index.ts`. INTERDIT : modifier `packages/prompts/**`, `packages/llm/**`, `apps/worker/**`, `packages/cli/src/commands/calibrate.ts`.

But : voir si BookForge écrit clairement, avant d'écrire un livre entier.

1. Commande `essai <dossier>` : le dossier contient un fichier de description (titre, sujet, lecteur, style, idée et place de chaque passage) et trois textes : introduction, chapitre 1, un chapitre du milieu.
2. Elle réécrit les trois avec les VRAIES consignes du dépôt (aucune copie des gabarits), puis les fait juger avec les vrais juges concernés. Le chapitre du milieu est aussi jugé SEUL, sans les autres.
3. Sortie dans un nouveau dossier daté, jamais par-dessus les originaux : avant et après côte à côte dans une page HTML simple et lisible, avis des juges, et les trois questions de lecture (de quoi ça parle, qu'as-tu appris, que ferais-tu demain).
4. Mode simulé par défaut. Un vrai appel exige `--reel` ET un plafond en dollars ; sans les deux, refus clair. Arrêt AVANT l'appel qui dépasserait le plafond, textes déjà faits gardés. Un contrôle non exécuté s'affiche « non fait », jamais « réussi ».
5. Titre jamais changé ; livre ou auteur d'inspiration jamais cité dans le texte produit (contrôle mécanique) ; textes échappés dans la page HTML.
6. Exemple fourni : textes originaux et inventés. AUCUN extrait du « Second ».

Tests attendus, en simulé : essai complet ; originaux intacts ; `--reel` sans plafond refusé ; plafond atteint au deuxième passage, premier gardé ; nom d'inspiration présent = échec signalé ; balise HTML dans un texte neutralisée.

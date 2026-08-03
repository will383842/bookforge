# 07 — Catalogue des prompts : contrats, compilation, VÉRIFICATION

## 1. Principes

- **57 gabarits maîtres** : les 54 de l'annexe 99 PARTIE C (clés S1-S6, R1-R6, A1-A5, E1-E8, W1-W6, I1-I6, U1-U5, T1-T4, Z1-Z8) + **E0 `preambule`**, **E9 `essentiel-du-livre`** (doc 09) et **E10 `phrases-choc`** : passe dédiée qui forge 2-3 phrases marquantes par chapitre — aphorismes, formules qu'on n'oublie pas, vérités frappantes en une ligne — intégrées naturellement au texte (jamais plaquées), placées aux points de plus forte attention (ouverture, fin de chapitre, pivot d'argument) ; ces phrases alimentent Z5 (citations partageables) et la grille du Juge Buzz J13 (critère « surlignabilité ») vérifie qu'elles marquent réellement. Stockés en base (`PromptTemplate`), versionnés, éditables dans l'UI (écran Prompts). Le chiffre **57** est LE référentiel unique du projet (seeds, tests de comptage, linter).
- Chaque gabarit est un fichier source dans `packages/prompts/templates/<phase>/<key>.md` (le seed les charge en base) avec un en-tête YAML : `key, phase, model, variables[], outputSchema (réf zod), selfChecks[]`.
- **Un prompt n'est jamais utilisé en gabarit brut** : il est compilé par livre (S2) avec la Carte d'Identité, le moule, le persona/narration, le public, la langue et `targetWords` → `CompiledPrompt`. Vos éditions manuelles (`editedByUser`) survivent à toute recompilation.

## 2. Contrat d'un prompt (imposé à l'autopilot)

Chaque template DOIT contenir : (1) le RÔLE en une phrase ; (2) le CONTEXTE injecté (variables explicites `{{identityCard}}`, `{{bible}}`, `{{previousSummaries}}`, `{{facts}}`, `{{styleGuide}}`, `{{targetWords}}`…) ; (3) les RÈGLES spécifiques (dont les interdits du livre) ; (4) le FORMAT DE SORTIE exact (JSON conforme au schéma zod associé — pour les textes longs : `{content: string, notes: …}`) ; (5) les AUTO-VÉRIFICATIONS (`selfChecks`) que le modèle doit cocher avant de répondre. Les schémas de sortie vivent dans `packages/shared/schemas/prompts/` — un par prompt, testés (doc 16).

## 3. Écriture des 57 prompts : au lot 3, PAR l'autopilot, sous contrainte

Ce dossier fixe les contrats ; la rédaction fine des 57 textes est une tâche de codage comme une autre, avec un gate spécifique : chaque prompt rédigé doit passer la VÉRIF-PROMPTS (§4) + un test de fixture (sortie mock conforme au schéma) + une revue croisée par un agent critique (« ce prompt peut-il produire autre chose que ce que son contrat promet ? »).

## 4. VÉRIF-PROMPTS — la vérification des prompts avant chaque génération (exigence utilisateur)

Étape bloquante du DAG, juste après la compilation S2, en deux niveaux :

**Niveau 1 — Linter mécanique (`packages/prompts/linter.ts`)** : variables toutes résolues (aucun `{{...}}` résiduel), longueur dans les bornes du gabarit, schéma de sortie référencé existant, cohérence langue (un prompt EN ne contient pas de consignes FR), présence des sections obligatoires du contrat, interdits du moule bien injectés. Échec = blocage immédiat avec message précis.

**Niveau 2 — Juge des prompts (LLM, 1 appel pour l'ensemble)** : reçoit les 57 prompts compilés + la Carte d'Identité et vérifie : contradictions entre prompts (ex. la consigne de ton de E3 contredit E1), oubli d'une exigence du livre (public, nombre de mots, narration choisie), dérives par rapport au contrat. Sortie : liste de corrections appliquées automatiquement par recompilation ciblée (1 boucle), puis rapport visible dans l'UI (onglet Prompts du livre) — vous voyez EXACTEMENT avec quels prompts votre livre va être écrit, et pouvez en éditer un avant de lancer.

**Traçabilité** : le `PromptSet` exact (contenus compilés + versions des gabarits) est figé au lancement du run et archivé avec l'édition — un livre est toujours re-générable/diagnosticable avec ses prompts d'époque.

## 4 bis. Recherche de titre et de mots-clés : ce qui est une donnée, ce qui est une opinion

La chaîne existe déjà — S3 (comparables Amazon via recherche web, les critiques négatives lues comme opportunités), S4 (positionnement), S6 (mécaniques best-seller), Z1 (10 variantes de titre notées sur 6 critères dont recherchabilité Amazon et lisibilité en vignette 80 px), Z4 (7 mots-clés + 3 catégories). Ce paragraphe ne l'étend pas : il **sépare ce qui est mesuré de ce qui est jugé**, faute de quoi Z1 et Z4 rendent une opinion de modèle présentée comme une étude de marché.

**Amazon n'expose aucun volume de recherche.** Aucun prompt ne peut donc « trouver les mots-clés les plus recherchés » — il peut seulement le prétendre. Les deux seules sources réellement observables, et donc les seules autorisées comme _données_ :

1. **L'autocomplétion Amazon** : les suggestions pour un préfixe donné sont un classement réel de la demande, publiquement observable, marketplace par marketplace (`.fr`, `.com`, `.co.uk`, `.de`). Moissonnées par expansion progressive des préfixes, elles donnent des expressions attestées plutôt qu'imaginées.
2. **Le classement des comparables** (BSR et catégories des livres relevés par S3) : il dit quelles catégories sont réellement atteignables, ce qu'aucun jugement de modèle ne sait estimer.

**Règle.** La sortie de `Z4` distingue explicitement les mots-clés **attestés** (issus de l'autocomplétion, avec préfixe et marketplace d'origine) des mots-clés **proposés** (jugement du modèle) ; les 7 retenus en contiennent au moins 4 attestés. Même règle pour `Z1` : le critère « recherchabilité » d'une variante s'appuie sur des expressions attestées, sinon il est déclaré **non évalué** plutôt que noté au jugé.

**Honnêteté de mise en œuvre.** Cette moisson dépend de points d'entrée non contractuels d'Amazon, qui peuvent changer ou limiter le débit. Le comportement en cas d'indisponibilité est **explicite et non silencieux** : tous les mots-clés basculent en « proposés », l'UI l'affiche, le kit KDP porte la mention. Un livre publié avec des mots-clés non attestés reste publiable ; un livre publié en _croyant_ qu'ils l'étaient est un mensonge de l'outil à son utilisateur.

## 5. Évolution des gabarits

Toute édition d'un gabarit maître crée une version ; les runs en cours gardent la leur. L'écran Prompts affiche le diff entre versions et quels livres ont utilisé quoi. Vos retours de checkpoint (corrections récurrentes) alimentent une liste « améliorations suggérées des gabarits » — proposées, jamais appliquées seules.

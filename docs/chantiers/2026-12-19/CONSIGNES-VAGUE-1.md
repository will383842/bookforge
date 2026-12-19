# Consignes de codage, première vague

La mise en forme du dépôt (prettier) est déjà faite : aucune tâche n'attend 1.1 pour commencer à coder, seulement pour fusionner.

## Tâche 1.1 Contrôle automatique sur GitHub et documents à jour

Après : rien

Fichiers autorisés :

- .github/workflows/gate.yml
- scripts/gate.mjs
- .prettierignore
- eslint.config.js
- avancement/generer.mjs
- REPRENDRE.md
- DECISIONS.md
- docs/chantiers/2026-12-19-PLAN-CLARTE.md
- fichiers signalés par prettier --check (mise en forme seule)

CADRE. Clone neuf du dépôt, branche de départ lot-1-clarte, nouvelle branche tache-1-1-gate, PR en brouillon vers lot-1-clarte. Lis d'abord CLAUDE.md du dépôt. Ne touche qu'aux fichiers listés. Aucun secret dans le code ni dans les journaux. N'affaiblis et ne supprime aucun test ni seuil. Ne modifie ni ne relance le livre « Le Second ». Messages en français.

BUT. Le code est écrit dans le cloud : GitHub doit prouver seul qu'il marche.

ÉTAPE 1, premier commit séparé : mise en forme. Ajoute avancement/ et _cover/ à .prettierignore, qui exclut déjà docs. Lance pnpm exec prettier --check . puis --write uniquement sur les fichiers signalés. Aucun mot ne change. Attention aux gabarits packages/prompts/templates/**/*.md : relis le diff ; si prettier change le sens ou une balise entre doubles accolades, ne reformate pas ce fichier et exclus-le. Fais passer aussi pnpm exec eslint . (avancement/generer.mjs vers la ligne 52 pose problème : corrige-le sans changer son résultat).

ÉTAPE 2 : .github/workflows/gate.yml.
- Déclencheurs : pull_request (types opened, synchronize, reopened, ready_for_review) et workflow_dispatch. permissions: contents: read. concurrency par branche avec cancel-in-progress: true.
- Installation : ubuntu-latest, pnpm 10.33.4, Node 22, Java 17, cache pnpm, pnpm install --frozen-lockfile, génération du client Prisma si le dépôt le demande.
- PR en brouillon : seulement pnpm gate prettier eslint typecheck typecheck-studio build-worker.
- PR prête ou lancement manuel : docker compose up -d --wait avec le docker-compose.yml du dépôt (postgres:16-alpine sur 5433, redis:7-alpine sur 6380), PAS services:, car le dépôt s'appuie sur ces noms et ports. Puis node scripts/install-tools.mjs, pnpm exec playwright install --with-deps chromium, puis pnpm gate. timeout-minutes: 45.
- Variables publiques, identiques à .env.example : DATABASE_URL=postgresql://bookforge:bookforge@localhost:5433/bookforge?schema=public ; TEST_DATABASE_URL=postgresql://bookforge:bookforge@localhost:5433/bookforge_test?schema=public ; REDIS_URL=redis://localhost:6380. Aucun secret, aucune clé d'API.
- Garde contre un faux vert : avant les tests, échec si Postgres ou Redis ne répond pas. Après, échec si l'un de ces fichiers n'a pas été exécuté ou contient un test ignoré : packages/db/src/restore.integration.test.ts, apps/worker/src/commands.integration.test.ts, tests/livre-dor/livre-dor.test.ts. Utilise le rapport JSON de vitest ; ne modifie scripts/gate.mjs que si c'est nécessaire pour l'obtenir.
- En cas d'échec, envoie les rapports en artefact (7 jours), sans fichier .env.

ÉTAPE 3 : documents.
- REPRENDRE.md : retire « Pas de crédits API », « couverture par OpenAI » et la liste de lots périmée. Écris : codage par le forfait Max en routines cloud ; écriture des livres par les crédits API, compte A, puis B, puis C, bascule automatique ; image de couverture créée par Will dans ChatGPT ; titre donné par Will ; prochaine étape = vague 1. Bloc du haut : 40 lignes au plus.
- En-tête de docs/chantiers/2026-12-19-PLAN-CLARTE.md : note datée disant que les mentions du compte unique, de la couverture par OpenAI et l'interdiction d'écrire des chapitres en parallèle (vers la ligne 329) sont remplacées. La règle « un seul écrivain à la fois sur context.ts » (vers la ligne 349) reste valable.
- DECISIONS.md : entrée D-160 (vérifie que c'est le prochain numéro) : contrôle sur GitHub, bascule A, B, C, Studio gelé, deux tours de correction au plus.

TESTS ATTENDUS : un passage léger vert en brouillon, puis un passage complet vert par lancement manuel. Prouve la garde : sur un commit temporaire, arrête Redis, montre que le passage devient rouge, puis retire ce commit. Donne les liens des trois passages dans la PR. Si un test existant échoue pour une vraie raison, ne le contourne pas : décris-le dans la PR et arrête-toi.

## Tâche 1.6 Page de marque sans chiffre inventé

Après : 1.1 (pour la fusion seulement, le code peut partir tout de suite)

Fichiers autorisés :

- apps/worker/src/qr-pages.ts
- apps/worker/src/qr-pages.test.ts (à créer s'il n'existe pas)

CADRE. Clone neuf, branche de départ lot-1-clarte, nouvelle branche tache-1-6-page-marque, PR en brouillon vers lot-1-clarte. Lis CLAUDE.md du dépôt. Ne touche qu'aux fichiers listés. Aucun secret. N'affaiblis aucun test. Messages en français.

PROBLÈME. Dans apps/worker/src/qr-pages.ts, pageAxionIa() imprime une preuve inventée quand aucune preuve n'est fournie : « divisent par trois le temps de leurs premiers jets » en français, « by a third » en anglais. Les deux langues se contredisent et rien ne le prouve. L'appel de apps/worker/src/fabrication.ts (vers la ligne 489) ne fournit pas de preuve, donc la phrase sort dès que la marque est activée. De plus le texte visible dit « Axion-IA » au lieu de « Axion-IA.com ».

À FAIRE, tests d'abord.
1. Sans options.preuve, ou si elle est vide ou faite d'espaces : aucun paragraphe de preuve, aucun paragraphe vide, aucune phrase de remplacement. Avec une preuve fournie : elle est imprimée telle quelle.
2. Dans tout le texte visible du lecteur, en français et en anglais, pour invitationPage5() et pageAxionIa() : écrire « Axion-IA.com » (titres « À propos d'Axion-IA.com » et « About Axion-IA.com »). Ne change ni les noms de fonctions, ni les commentaires techniques, ni les valeurs d'énumération, ni les URL.
3. Garde le plafond de 120 mots hors invitation indiqué dans le commentaire.
4. Ne modifie pas fabrication.ts. Si un autre test du dépôt compare l'ancien texte, mets à jour son attendu et dis-le dans la PR.

TESTS ATTENDUS : fr et en sans preuve = aucun chiffre, ni « trois », ni « third », ni double saut de ligne vide ; preuve vide = même résultat que sans preuve ; preuve fournie = présente une seule fois ; aucune occurrence de « Axion-IA » qui ne soit pas suivie de « .com » dans les textes rendus, titres compris ; 120 mots au plus.
Commandes : pnpm vitest run apps/worker/src/qr-pages.test.ts, puis prettier, eslint et typecheck sur les fichiers touchés.

## Tâche 2.2 Vraie part Amazon du livre papier

Après : 1.1

Fichiers autorisés :

- packages/fabrication/src/kdp-pricing.ts
- packages/fabrication/src/kdp-pricing.test.ts
- packages/fabrication/src/kdp-pricing.casseur.test.ts
- packages/fabrication/src/kdp-pricing.final.casseur.test.ts
- packages/fabrication/src/kit/kdp-kit.ts
- packages/fabrication/src/kit/checklist.ts
- packages/fabrication/src/kit/kdp-kit.final.casseur.test.ts

CADRE. Clone neuf, branche de départ lot-1-clarte (après fusion de 1.1), nouvelle branche tache-2-2-redevance, PR en brouillon vers lot-1-clarte. Lis CLAUDE.md du dépôt. Ne touche qu'aux fichiers listés. C'est de l'argent : relecture Opus obligatoire. Messages en français.

PROBLÈME. kdp-pricing.ts applique 60 % à tous les livres papier (rates.print: 0.6), dans la redevance et dans le prix minimum. Amazon ne verse plus que 50 % sous un certain prix.

RÈGLE, lue le 2026-12-19 sur https://kdp.amazon.com/en_US/help/topic/G201834330. Relis la page si tu as accès au web, et signale tout écart au lieu de choisir. 60 % à partir du prix indiqué, 50 % en dessous : USD 9,99 ; EUR 9,99 ; GBP 7,99 ; CAD 13,99 ; AUD 13,99 ; JPY 1000 ; PLN 40 ; SEK 110. Redevance = taux x prix hors taxe - coût d'impression. N'ajoute que les places de marché déjà gérées par le module ; garde l'erreur actuelle pour co.uk tant que son barème d'impression n'existe pas.

À FAIRE, tests d'abord.
1. Remplace rates.print par une table des taux papier par devise : { seuil, tauxSous: 0.5, tauxDes: 0.6 }, avec en commentaire la source et la date. Ne touche pas aux taux numériques 0.7 et 0.35.
2. Une seule fonction tauxPapier(prix, devise), utilisée partout.
3. Prix minimum viable, par morceaux : m50 = plafond au centime de (impression / 0,5). Si m50 est inférieur au seuil, le minimum est m50. Sinon, le minimum est le plus grand de (seuil, plafond au centime de impression / 0,6). Garde la protection existante contre les erreurs d'arrondi (le - 1e-9).
4. Attention : entre m50 et le seuil, une hausse de prix augmente toujours la redevance ; au seuil, elle saute. Ne suppose nulle part un taux unique. Vérifie les textes de kit/checklist.ts et kit/kdp-kit.ts qui annoncent « 60 % » et corrige-les.

TESTS ATTENDUS : 9,98 donne 50 % et 9,99 donne 60 %, en USD et en EUR ; impression de 5,79 EUR = minimum 9,99 EUR et redevance à 9,99 égale à 5,994 - 5,79 arrondie selon la règle du module ; impression de 3,40 USD = minimum 6,80 USD, et non 5,67 ; impression élevée (par exemple 7,00) = minimum 11,67 ; propriété : pour une série de coûts, la redevance au minimum est positive ou nulle, et négative un centime dessous, sauf quand le minimum est le seuil, où la redevance à seuil - 0,01 est négative ou nulle.
Le test « 200 pages com : 5,67 $ est réellement viable » devient faux : réécris son attendu avec la nouvelle règle, ne le supprime pas. Garde les 100 % de couverture exigés.
Commande : pnpm vitest run packages/fabrication/src/kdp-pricing packages/fabrication/src/kit.

## Tâche 2.3 Passerelle API sûre, avec bascule A, puis B, puis C

Après : 1.1

Fichiers autorisés :

- packages/llm/src/cles-anthropic.ts (nouveau)
- packages/llm/src/cles-anthropic.test.ts (nouveau)
- packages/llm/src/api-key.ts
- packages/llm/src/api-key.test.ts (nouveau)
- packages/llm/src/quota.ts
- packages/llm/src/retry.ts
- packages/llm/src/gateway.ts
- packages/llm/src/models.ts
- packages/llm/src/claude-max.ts
- packages/llm/src/types.ts
- packages/llm/src/index.ts
- tests existants de packages/llm/src
- packages/llm/package.json
- pnpm-lock.yaml
- apps/worker/src/passerelle.ts

CADRE. Clone neuf, branche de départ lot-1-clarte (après fusion de 1.1), nouvelle branche tache-2-3-passerelle, PR en brouillon vers lot-1-clarte. Lis CLAUDE.md du dépôt. Ne touche qu'aux fichiers listés : surtout PAS apps/worker/src/execute.ts, tenu par une autre tâche. Aucun appel réel, aucune vraie clé : un faux client dans tous les tests. Relecture Opus obligatoire (argent et secrets). Messages en français.

ÉTAT ACTUEL. api-key.ts appelle messages.create sans annulation ni flux, ne traite que stop_reason refusal, additionne tous les jetons en un seul nombre et les perd si la réponse est vide. quota.ts prend tout 429 pour un quota. retry.ts : withTimeout fait un Promise.race sans annuler l'appel. apps/worker/src/passerelle.ts (vers 120-149) ne lit qu'une clé. @anthropic-ai/sdk n'est pas installé : ajoute-le dans packages/llm, version figée.

A. BASCULE DES CLÉS (cles-anthropic.ts)
- Clés lues dans cet ordre : ANTHROPIC_API_KEY (compte A), ANTHROPIC_API_KEY_2 (B), ANTHROPIC_API_KEY_3 (C). Valeurs vides et doublons ignorés. Ordre A, B, C par défaut. Aucun réglage pour interdire un compte. Garde la lecture existante du secret « anthropic » comme clé A si la variable est absente.
- État en mémoire seulement, horloge injectable. Au plus un essai par clé pour une même demande.
- Classement sur le statut HTTP, lu sur status, statut ou cause.status, puis sur le type et le message :
  1. 402, ou 400 avec « credit balance is too low » ou « insufficient_quota » : clé écartée 6 heures, clé suivante.
  2. « You have reached your specified API usage limits » (limite mensuelle, souvent en 400 invalid_request_error) : même traitement que 1.
  3. 401 ou 403 : clé écartée 1 heure, clé suivante.
  4. 429, 5xx, 529, réseau, délai dépassé : même clé, attente (respecte retry-after), nombre d'essais borné par retry.ts.
  5. Autre 400, 404, 413 : erreur définitive, ni nouvel essai ni bascule.
- Erreur après le début du flux : marque enFlux: true, pas de bascule et pas de nouvel envoi automatique dans la passerelle.
- Toutes les clés écartées : erreur finale avec toutesEpuisees: true et motifIndisponibilite. Rends-la par la voie DÉJÀ utilisée pour le quota épuisé, afin que le livre passe en pause et ne perde pas de tentative. Aucun changement dans execute.ts. L'heure de reprise est la plus proche fin d'écart.
- assainir(erreur) masque sk-ant-[A-Za-z0-9_-]+ et la valeur exacte de chaque clé dans message, pile et cause, récursivement. Les journaux ne citent que A, B ou C.

B. APPEL (api-key.ts, gateway.ts, retry.ts)
- maxRetries: 0 dans le SDK : une seule couche de nouvelles tentatives, celle de retry.ts.
- Appel en flux, puis message final. Un AbortSignal est transmis au SDK ; un délai dépassé annule vraiment la requête. Garde la compatibilité des autres transports.
- stop_reason : end_turn et stop_sequence = accepté ; max_tokens = réponse coupée, jamais acceptée, relancée une seule fois avec une limite plus haute si le modèle le permet, sinon erreur claire ; refusal = erreur dédiée ; pause_turn = continuer le tour en renvoyant le contenu reçu, 5 fois au plus ; réponse vide = erreur.
- Remplace dans gateway.ts la coupure devinée par un JSON non refermé, mais seulement pour ce transport : les autres gardent leur méthode.
- Remonte séparément inputTokens, outputTokens, cacheCreationTokens, cacheReadTokens, le modèle et le compte (A, B ou C), y compris quand l'appel finit en refus, vide ou coupé. Garde le total actuel pour ne rien casser. L'écriture en base et le plafond de dépense sont faits par une autre tâche.
- models.ts : claude-opus-5-5 et claude-sonnet-5-5 pour les livres neufs, sans changer un livre déjà lancé. Si le code ne permet pas de distinguer, garde l'ancien défaut et rends le choix explicite ; dis-le dans la PR.
- Mode forfait (claude-max.ts) : refuse de démarrer si ANTHROPIC_API_KEY est présente dans l'environnement du processus lancé, avec un message clair, car l'appel serait alors facturé.
- apps/worker/src/passerelle.ts : branche les trois clés. Le mode reste choisi explicitement.

TESTS ATTENDUS, écrits d'abord : A vide puis B répond ; A et B vides puis C répond ; limite mensuelle sur A puis B ; 401 puis clé suivante et retour de A après 1 heure (horloge simulée) ; retour de A après 6 heures ; 429 = même clé, aucune bascule ; 400 ordinaire = un seul appel ; erreur en cours de flux = un seul appel ; trois clés écartées = erreur reconnue comme quota par isQuotaExhausted, avec toutesEpuisees ; doublons ignorés ; aucune clé dans message, pile, cause ni journal ; délai dépassé = signal réellement annulé ; max_tokens jamais accepté ; jetons remontés en cas de refus ; mode forfait refusé si une clé est présente. Les tests existants restent verts.
Commande : pnpm vitest run packages/llm.

## Tâche 1.3 et 1.4 Consignes d'écriture claires et juges accordés

Après : 1.1

Fichiers autorisés :

- packages/prompts/templates (E0, E1, E2, E3, E5, E7, E8, E10, Z2, Z3, S1, S6, A3, A4, W4, W5, R5)
- packages/prompts/src/clarte.test.ts (nouveau)
- tests existants de packages/prompts/src
- apps/worker/src/context.ts
- apps/worker/src/execute.ts
- apps/worker/src/tribunal.ts
- apps/worker/src/context.casseur.test.ts
- apps/worker/src/banc-cablage.test.ts
- packages/db/src/seed/judges.ts
- packages/db/src/seed/narration.ts
- packages/db/src/seed.test.ts
- packages/db/src/seed.integration.test.ts

CADRE. Clone neuf, branche de départ lot-1-clarte (après fusion de 1.1), nouvelle branche tache-1-3-clarte, PR en brouillon vers lot-1-clarte. Les deux tâches vont ensemble : les consignes et les juges doivent dire la même chose. Tu es le seul à écrire dans context.ts, execute.ts et tribunal.ts pendant cette tâche. Lis CLAUDE.md du dépôt. N'affaiblis aucun test et ne baisse aucun maxChars. Aucun appel réel à un modèle. Messages en français. Relecture Opus.

SOURCE PRINCIPALE. docs/chantiers/2026-12-19-PLAN-CLARTE.md, parties 1.1 à 1.7 : les textes exacts y sont. Applique-les tels quels. En cas de conflit, les règles ci-dessous l'emportent. Les mentions de compte unique, de couverture par OpenAI et l'interdiction des chapitres en parallèle sont périmées et hors sujet ici.

RÈGLES À AJOUTER.
1. Histoires. E3 ne reçoit aujourd'hui pas les histoires (variables lignes 16-29 du gabarit), alors qu'il est jugé dessus. Donne-lui les seules histoires réservées à SON chapitre, et la même limite que le juge J6 : storyRule.maxWordsWithoutStory de S6, lue dans tribunal.ts vers 795-811. Une histoire, un exemple ou une surprise compte pour cette limite. E2 reçoit aussi les seules histoires du chapitre. Si S6 est absent, dis-le clairement dans le texte fourni, sans inventer de seuil.
2. Vérité. Jamais de personne, d'entreprise ou d'anecdote inventée présentée comme réelle. Une scène imaginée est annoncée en quelques mots (« Imaginez… »), dans chaque chapitre où elle apparaît. La consigne de E2, règles 1 et 4, et celle de E3 doivent le dire de la même façon.
3. Répétition : une seule règle, identique dans S6, A3, W4 et les juges. La phrase clé revient environ trois fois dans le livre (début, milieu, fin), chaque fois dans une situation neuve. Un rappel d'une phrase est permis dans tout chapitre. Une histoire ou une explication entière répétée est une redite à corriger. Supprime les formulations contraires, dont « le mantra DOIT revenir d'une unité à l'autre » (tribunal.ts) et « revient dans chaque unité » (S6).
4. Franchise. W5 règle 4 : l'option attenuer ne doit plus transformer un chiffre sans source en « une large majorité ». Sans source, on supprime l'affirmation ou on la formule sans quantité. Garde la valeur attenuer dans le schéma pour les anciens livres.
5. Respect du lecteur : aucun conseil pour tromper quelqu'un, ni peur ni urgence fabriquée ; reconnaître la bonne raison qu'a le lecteur de ne pas avoir encore agi.
6. Clarté : le premier exemple d'un chapitre vient de la vie courante ; chaque puce d'encadré se comprend seule ; trois mots maison au plus dans tout le livre.
7. R5 règle 7 : ne plus proposer de citer l'auteur d'une métaphore connue. Une image signature d'un auteur est écartée dans rejected.
8. Études : « une étude a observé » plutôt que « la science prouve ». La limite de l'étude est dite quand elle change le sens.
9. Z3 règle 5 : remplacer « Attaque par la douleur du lecteur ou par l'idée contre-intuitive, jamais par le sujet » par : partir d'une situation que le lecteur reconnaît, puis nommer clairement le sujet du livre dans les deux premières phrases, avec les mots que les lecteurs emploient. Ni peur ni urgence.
10. Règles courtes : une phrase par règle dans les gabarits, pas de longue explication. Le résultat doit être plus simple à suivre qu'avant.

FUITE DES NOMS (partie 1.7). Crée narrationPourPrompt() dans context.ts, utilisée par les deux résolveurs narration et narrationProfile (vers 830 et 843) et par execute.ts (vers 521-524 et 1208) : aucun nom d'auteur ni titre d'inspiration ne part dans une consigne. Ajoute le profil « Williams Jullin » dans narration.ts sans retirer les autres ; adapte le nombre de profils attendu dans les deux tests de seed. Garde les 46 définitions de juges.

TESTS ATTENDUS, écrits d'abord.
- Profil factice avec le nom NOM-TEMOIN et la source SOURCE-TEMOIN : aucun des deux n'apparaît dans les consignes compilées de tout le catalogue, ni dans l'appel au juge des consignes.
- clarte.test.ts : présence des règles dans chaque gabarit cité ; absence des formulations retirées ; règle de répétition identique partout (une seule constante ou un texte comparé).
- E3 du chapitre 2 reçoit ses histoires et pas celles du chapitre 3 ; la limite de mots fournie à E3 est égale à celle fournie à J6.
- Taille : chaque consigne compilée reste sous son maxChars.
Commande : pnpm vitest run packages/prompts/src/catalogue.test.ts packages/prompts/src/prompts.test.ts packages/prompts/src/bornes.test.ts packages/prompts/src/judge.test.ts packages/prompts/src/snapshot.test.ts packages/prompts/src/clarte.test.ts apps/worker/src/context.casseur.test.ts apps/worker/src/banc-cablage.test.ts packages/db/src/seed.test.ts. Le test d'intégration du seed passe sur GitHub.

## Tâche 3.6 Mécanique du livre après l'étude de marché, et Studio gelé

Après : 1.1 (pour la fusion seulement, le code peut partir tout de suite)

Fichiers autorisés :

- packages/shared/src/pipeline/plan.ts
- packages/shared/src/pipeline/plan.test.ts
- autres tests de packages/shared/src/pipeline si leur attendu change
- apps/studio (bandeau dans la mise en page commune seulement)

CADRE. Clone neuf, branche de départ lot-1-clarte, nouvelle branche tache-3-6-ordre-s6, PR en brouillon vers lot-1-clarte. Lis CLAUDE.md du dépôt. Ne touche qu'aux fichiers listés ; pas à apps/studio/**/nouveau/formulaire.tsx, remis en forme par la tâche 1.1. N'affaiblis aucun test. Messages en français.

PARTIE 1, ORDRE. Dans packages/shared/src/pipeline/plan.ts (vers 346-352), les étapes S3 (étude de marché), S4 et S6 (mécaniques du livre) partent ensemble après apresPrompts. S6 crée la phrase clé sans connaître l'étude de marché. Ajoute S3 aux dépendances de S6, en gardant celles d'aujourd'hui. Ne change ni S4, ni S5, ni le nombre d'étapes, ni les clés. Un livre déjà lancé relit son plan archivé : il ne doit pas changer. Vérifie que plan-partiel.ts et le plan de traduction restent cohérents, sans les modifier ; si un changement y est nécessaire, décris-le dans la PR et arrête-toi.
Tests, écrits d'abord : S6 dépend de S3 ; S4 n'en dépend pas ; aucun cycle ; même nombre d'étapes et mêmes clés qu'avant ; S5 attend toujours S3, S4 et S6 ; un plan archivé de l'ancienne forme se relit sans erreur.

PARTIE 2, STUDIO. Dans la mise en page commune de apps/studio, ajoute un bandeau court et toujours visible : « Studio gelé : il sert à relire les anciens livres. Les nouveaux livres se lancent depuis GitHub. » Texte lisible (contraste suffisant), aucun nouveau composant de bibliothèque, aucun bouton retiré, aucune autre fonction.
Test : le bandeau est présent, selon la façon dont le dépôt teste déjà le Studio. Les tests d'interface existants restent verts.

Commandes : pnpm vitest run packages/shared/src/pipeline, puis pnpm typecheck et pnpm --filter @bookforge/studio run typecheck.

## Tâche 1.5 Programme de l'essai de clarté (code seul, sans lancement)

Après : 1.3 et 1.4

Fichiers autorisés :

- scripts/essai-clarte.ts (nouveau)
- apps/worker/src/essai-clarte.ts (nouveau, logique testable)
- apps/worker/src/essai-clarte.test.ts (nouveau)
- apps/worker/src/__fixtures__/essai-clarte.json (nouveau, texte inventé)

CADRE. Clone neuf, branche de départ lot-1-clarte (après fusion de 1.3 et 1.4), nouvelle branche tache-1-5-essai, PR en brouillon vers lot-1-clarte. Lis CLAUDE.md du dépôt et la partie 1.8 de docs/chantiers/2026-12-19-PLAN-CLARTE.md. Ne touche qu'aux fichiers listés ; ni context.ts ni execute.ts. Aucun appel réel, aucune clé, aucun extrait du livre « Le Second » : l'entrée de test est inventée. Messages en français.

BUT. Écrire quelques pages avec les VRAIES consignes du dépôt, sans retouche à la main, pour que de vrais lecteurs disent s'ils comprennent. Le vrai lancement sera fait plus tard, après accord de Will.

À FAIRE.
1. scripts/essai-clarte.ts est une enveloppe fine. La logique vit dans apps/worker/src/essai-clarte.ts, car vitest ne couvre pas scripts/. Arguments : entree=<fichier json>, sortie=<dossier>, a-blanc=1.
2. Construis un RunContext en mémoire, sans base ni Redis. Prends modèle sur la fonction contexte() de apps/worker/src/context.casseur.test.ts (vers la ligne 76).
3. Chaîne : S1, E1, E2, E3, E4, E5, par les gabarits et résolveurs réels, avec le modèle de production de chaque gabarit. Deux chapitres : le premier, et un chapitre du milieu. Pour le chapitre du milieu, les résumés des chapitres précédents viennent de l'entrée, comme dans un vrai livre ; le lecteur, lui, le lira seul.
4. Les étapes non jouées (S6, R4, R5, faits, sommaire) sont fournies par l'entrée, validées par les schémas existants. Une donnée manquante arrête l'essai avec un message qui la nomme. Jamais de valeur inventée en silence.
5. Sorties : les textes en Markdown, une version HTML simple et imprimable, les consignes réellement envoyées, un fichier mesures.json (mots, longueur moyenne et maximale des phrases, jetons si connus), et une feuille lecteurs.md avec trois questions : De quoi ça parle ? Qu'as-tu appris ? Que ferais-tu demain ?
6. a-blanc=1 compile toutes les consignes, contrôle leurs tailles et n'appelle aucun modèle. Sans a-blanc, la passerelle est reçue en paramètre par la logique, pour pouvoir la simuler.
7. Refuse de démarrer si le dossier de sortie est dans le dépôt ou s'il n'est pas vide. Aucun texte du livre ni aucune clé dans les journaux : seulement étapes, tailles et durées.

TESTS ATTENDUS, écrits d'abord, avec passerelle simulée : ordre exact des étapes ; E3 reçoit l'ouverture de E2 ; le chapitre du milieu reçoit ses seules histoires ; les deux chapitres sont écrits ; a-blanc = zéro appel ; entrée incomplète = erreur qui nomme le champ ; sortie dans le dépôt ou non vide = refus ; aucun accès à la base ni à Redis ; les textes sortent identiques à la réponse du modèle.
Commande : pnpm vitest run apps/worker/src/essai-clarte.test.ts, puis un passage a-blanc=1 avec l'entrée inventée, dont tu donnes le résumé dans la PR.

## Tâche 2.1 Fiche de lancement et colonnes de dépense en base

Après : 1.3 et 1.4

Fichiers autorisés :

- packages/shared/src/schemas/launch-brief.ts (nouveau)
- packages/shared/src/schemas/launch.ts
- packages/shared/src/schemas/launch.test.ts
- packages/shared/src/schemas/launch.casseur.test.ts
- index d'export de packages/shared
- packages/db/prisma/schema.prisma
- packages/db/prisma/migrations (UNE migration nouvelle)
- packages/db/src/schema-coherence.test.ts
- apps/worker/src/run.ts
- apps/worker/src/execute.ts
- apps/studio : nouveau/actions.ts (compatibilité de type seulement)
- scripts/creer-livre.ts

CADRE. Clone neuf, branche de départ lot-1-clarte (après fusion de 1.3 et 1.4, qui touchent aussi execute.ts), nouvelle branche tache-2-1-lancement, PR en brouillon vers lot-1-clarte. Lis CLAUDE.md du dépôt et la partie 2A.1 de docs/chantiers/2026-12-19-PLAN-CLARTE.md. Ne touche qu'aux fichiers listés. UNE seule migration, additive. Relecture Opus obligatoire (données). Messages en français.

A. FICHE DE LANCEMENT (launch-brief.ts, schéma zod strict)
- subjectSentence, reader, readerProblem, expectedResult : texte non vide, 500 caractères au plus chacun.
- keyIdeas : 3 à 5 textes de 300 caractères au plus.
- trueStories : 0 à 5 objets { text de 1000 caractères au plus, source facultative }.
- forbidden : 0 à 15 textes de 200 caractères au plus.
- referenceBooks : 0 à 5. Ces titres servent à l'analyse interne : ils ne doivent jamais partir dans une consigne d'écriture.
- notes : 0 à 10 objets { scope: « sommaire » ou « essai », text de 1000 caractères au plus }.
- Textes nettoyés de leurs espaces ; un texte fait seulement d'espaces est refusé.
- Type de livre : ajoute un champ facultatif dans launch.ts. Réutilise une énumération existante si le dépôt en a une ; sinon, limite-toi à la liste écrite dans les documents de docs/chantiers. Si aucune liste n'y figure, laisse un texte facultatif de 60 caractères au plus et signale-le dans la PR : n'invente pas de liste.

B. BASE (schema.prisma et migration)
- Book : launchBrief Json? ; checkpointTrial Boolean @default(false) ; trimFormat String @default("6x9") ; type de livre facultatif. Garde checkpointToc à false par défaut.
- LlmCall : mode, compte (A, B ou C), inputTokens, outputTokens, cacheTokens, tous facultatifs ; costUsd en décimal exact facultatif, jamais en nombre flottant. Si une colonne équivalente existe déjà, réutilise-la et dis-le.
- PipelineRun : maxCostUsd, décimal facultatif.
- Aucune colonne supprimée, renommée ou rendue obligatoire. Aucune table d'état des comptes. Aucun champ comptesAutorises. Le calcul et le blocage de la dépense viendront avec la tâche 2.4 : ici, seulement les colonnes.

C. BRANCHEMENT
- apps/worker/src/run.ts (optionsFromBook), execute.ts (vers 395-430), nouveau/actions.ts et scripts/creer-livre.ts : lire et écrire les nouveaux champs. Un ancien livre, avec launchBrief à null, donne exactement les mêmes options et les mêmes consignes qu'avant.
- Une fiche illisible en base arrête le lancement avec une erreur claire ; elle n'est jamais ignorée en silence.

TESTS ATTENDUS, écrits d'abord : bornes basses et hautes de chaque champ ; champ inconnu refusé ; ancien livre à null = options identiques ; aller-retour complet création, base, options ; les titres de referenceBooks n'apparaissent dans aucune option destinée aux consignes ; schema-coherence vert ; la migration passe sur une base vide et sur une base qui contient déjà un livre, sans perte.
Commandes : pnpm vitest run packages/shared/src/schemas packages/db/src/schema-coherence.test.ts, puis pnpm typecheck. Les tests avec base passent sur GitHub.

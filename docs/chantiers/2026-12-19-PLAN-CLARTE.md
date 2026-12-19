# BookForge : plan pour des livres clairs, captivants et lisibles à toute page

> **Note du 2026-12-19.** Trois points de ce plan sont remplacés (voir D-160 et `REPRENDRE.md`) : les mentions du compte API unique (écriture par les crédits API, compte A, puis B, puis C, bascule automatique), celles de la couverture par OpenAI (l'image de couverture est créée par Will dans ChatGPT), et l'interdiction d'écrire des chapitres en parallèle (vers la ligne 329). La règle « un seul écrivain à la fois sur `context.ts` » (vers la ligne 349) reste valable.

Lecture seule respectée : rien modifié, aucun test lancé. Chemins relatifs à `la racine du dépôt`. « Vérifié » = lu dans le code ; « Supposé » = regroupé en § 4.

## 0. Verdict

**Non, pas de refonte.** Le moteur (étapes, relectures, fabrication) est sain. Le défaut vient surtout de consignes qui ordonnent de cacher le sujet.

| Lot | Contenu | Fichiers (env.) | Taille |
|---|---|---|---|
| 1 | Consignes claires, style Williams Jullin, essai hors base | 22, surtout du texte | petit, 400 à 500 lignes |
| 2A | Questionnaire, styles, titre jamais touché | 25 | moyen, 700 à 900 lignes, 1 migration |
| 2B | Pauses « sommaire » et « essai » | 12 | moyen, 400 à 500 lignes |
| 2C | Choix des dimensions papier | 18 | moyen, 300 à 400 lignes, touche à l'argent |
| 3 | Lecteurs du début à la fin, juge « sujet clair », rédacteur en chef | 6 à 10 | moyen |
| 4 | Visuels, maquettes, couvertures, relié, grands caractères | à cadrer | moyen à gros |

**Réponses aux questions de Will**
- **Console** : elle existe, c'est le Studio, en local (`apps/studio`). Il lui manque le questionnaire.
- **Couverture** : l'outil la fabrique lui-même. I6 prépare, puis COUVERTURE compose face, dos et quatrième en SVG. Un fond importé est déjà prévu (`packages/visuals/src/cover/fond-importe.ts`). Will peut donc fournir son image, sans image générée par IA.
- **Dimensions** : fixées en dur à 6 × 9 pouces, aucun choix possible aujourd'hui. Traité au lot 2C.

## 1. Problème et contraintes

Un lecteur qui ouvre « Le Second » ne sait pas qu'il s'agit d'un assistant IA comme ChatGPT. Le livre parle par métaphores et mots maison (« second », « mandat », « ligne rouge », « avenant ») sans redire le sujet. Il faut corriger la machine, pas seulement ce livre.

**Causes vérifiées** (gabarits dans `packages/prompts/templates/`)
- `ecriture/E2-ouverture-chapitre.md` règle 1 (l. 68) : « Jamais sur une définition, jamais sur du contexte ». Règle 3 : finir sur une tension sans réponse.
- `ecriture/E5-intro-magistrale.md` règles 1-2 (l. 72-73) : même interdiction. Le sujet n'est jamais exigé.
- `strategie/S6-mecaniques-bestseller.md` règles 1-2 (l. 74-79) : impose un à trois noms inventés et interdit l'expression courante. `{{tensionPolicy}}` est déclarée mais absente du corps.
- `architecture/A3` règle 1 et `reecriture/W4` règle 2 : un seul mot par concept, synonymes interdits, rappels supprimés.
- `ecriture/E7` règle 1 : titres à curiosité, sans exiger qu'ils soient compris.
- `apps/worker/src/context.ts` l. 116-120 : une architecture sur trois progresse « par objections ».
- `packages/db/src/seed/judges.ts` l. 670 : note 9 si « Chaque chapitre suppose le précédent ». Aucun juge ne demande « de quoi ça parle ? ».
- Les 9 chapitres ont été acceptés sous le seuil (6,56 à 6,81 pour 7).
- Seul le titre est obligatoire au lancement. S1 déduit tout « DU TITRE » (l. 59).

**Contraintes techniques vérifiées**
- Sections d'un gabarit obligatoires. Toute `{{variable}}` doit être déclarée dans l'en-tête ET avoir un résolveur dans `SOURCES` (`context.ts`). Une valeur vide fait échouer.
- Un juge refuse le livre si deux gabarits se contredisent : **les textes du lot 1 vont ensemble**.
- `bornes.test.ts` impose des tailles minimales : ne jamais baisser un `maxChars`.
- Les gabarits sont lus sur disque (redémarrer le worker suffit). Juges et styles viennent de la base (seed nécessaire). Le seed n'écrase jamais un persona existant.
- Dépôt git **privé**, `main` propre à `ae7e4e6`. Base, `exports/` et `.env` hors git.
- `DECISIONS.md` : prochaine entrée **D-160**.

## 2. Solution retenue

**Règle du repère**, commune à toutes les étapes d'écriture : dans les 80 premiers mots de chaque ouverture, dire en mots courants de quoi parle le livre et ce que ces pages apprennent à faire. Tout mot maison est réexpliqué à sa première apparition dans chaque chapitre. Puis un essai (introduction + chapitre 1) jugé par Will, et seulement ensuite le questionnaire et les pauses.

**Questionnaire : migration additive**, colonne nulle `Book.launchBrief Json?`.
- `Book` n'a aucun JSON libre : `sliders`, `identityCard` et `bible` ont chacun un schéma strict, et les deux derniers sont des sorties de la machine.
- Les anciens livres restent à `null`, donc intacts.
- Une seule migration pour tout le lot 2 : `launchBrief`, `checkpointTrial`, `trimFormat`.

**Style : la structure existante suffit, sans nouvelle table.** Persona = qui signe. `NarrationProfile` = comment c'est écrit. Il manque cinq choses :
1. Des champs facultatifs dans le JSON `mechanics`.
2. La modification d'un style : `personas/actions.ts` ne sait que créer.
3. L'analyse à partir d'un titre de livre.
4. Le contrôle des noms interdits.
5. La fermeture d'une **fuite** : `execute.ts` l. 521-524 transmet aujourd'hui le nom du profil et tout `mechanics`, y compris `analysisSources`. La l. 1208 redonne le nom du profil.

**Écarté**
- Réécrire seulement « Le Second » : le défaut reviendrait au livre suivant.
- Ajouter seulement un juge : il refuserait sans que l'écriture change.
- Stocker le questionnaire dans `sliders` ou un fichier à côté : schéma strict, ou hors sauvegarde.
- Table « Style » : doublon de `NarrationProfile`.
- Faire l'essai dans un livre en base dès le lot 1 : Docker et mémoire pour rien.
- Calculer les dimensions à partir d'une saisie libre : trop d'erreurs KDP, trois formats suffisent.

## 3. Plan d'exécution

**Avant tout** : « je prends bookforge » au journal, fiche d'avancement, branche `lot-1-clarte`. Forfait Max : code en routine cloud Sonnet ; `pnpm gate` en cloud ou en CI, jamais en local. Seul l'essai (1.8) tourne sur le PC.

### LOT 1 : clarté

**1.1 Ouvertures, `ecriture/E2-ouverture-chapitre.md`.** Remplacer les règles 1 et 3, ajouter 10 et 11. Ne pas toucher au schéma (`openQuestion`, `hookType`).
```
1. Ouvre sur du concret : une scène courte (trois phrases au plus) ou une question que le lecteur se pose déjà. Puis pose LE REPÈRE, avant le quatre-vingtième mot : une ou deux phrases en mots courants qui disent de quoi parle ce livre et ce que ces pages apprennent à faire. Le sujet y est nommé par le mot que le lecteur emploierait lui-même (par exemple « un assistant IA comme ChatGPT »), jamais par le seul nom maison du livre. Le repère se glisse dans le récit : ce n'est ni un sommaire ni une annonce de plan.
3. Termine sur la question précise à laquelle le chapitre répond. Le lecteur doit savoir ce qu'il va apprendre ; ce qu'il ignore encore, c'est comment. Ne cache jamais le sujet pour créer du suspense.
10. Test de la page ouverte au hasard : quelqu'un qui n'a rien lu avant comprend cette ouverture. Si elle s'appuie sur un point déjà vu, rappelle-le en une phrase, sans écrire « comme nous l'avons vu ».
11. Tout mot propre au livre est expliqué en quelques mots simples à sa première apparition ici, même s'il l'a déjà été dans un autre chapitre. Un seul mot maison au plus dans l'ouverture.
```
`selfChecks` et AUTO-VÉRIFICATIONS, ajouter :
```
- Avant le quatre-vingtième mot, le sujet du livre est nommé avec un mot courant, et l'on sait ce que ces pages apprennent à faire.
- Un inconnu qui n'a lu que cette ouverture peut dire de quoi parle le livre.
```
Adapter toute ligne existante de ces deux sections qui contredit ce texte.

**1.2 Introduction, `ecriture/E5-intro-magistrale.md`.** Remplacer les règles 1 et 2, ajouter 10.
```
1. Cinq mouvements, dans cet ordre : une situation concrète que le lecteur reconnaît ; le sujet du livre, dit en une phrase simple avant le quatre-vingtième mot ; le problème, et pourquoi les réponses habituelles ne suffisent pas ; la promesse en une phrase ; ce que le lecteur saura faire à la fin, et comment lire le livre (dans l'ordre ou en ouvrant le chapitre dont il a besoin).
2. La situation d'ouverture tient en trois phrases. Elle est suivie aussitôt du sujet, nommé avec le mot courant que le lecteur emploierait. Pas de contexte historique, pas de « dans ce livre, nous allons ». Si le titre est une image, explique cette image en une phrase dès cette première page.
10. Aucun mot propre au livre n'apparaît avant d'avoir été expliqué. Deux mots maison au plus dans toute l'introduction. Donne au moins un exemple complet : ce que la personne demande, ce qu'elle obtient, ce que cela change.
```
selfCheck 2 devient : « Le sujet du livre est nommé avec un mot courant avant le quatre-vingtième mot, juste après une situation concrète. » La ligne « Les quatre mouvements… » devient « Les cinq mouvements sont là, dans l'ordre ».

**1.3 Corps du chapitre.**

`ecriture/E3-redacteur-chapitre.md`, ajouter à la suite des règles :
```
- Repères : au début de chaque section, une phrase simple dit où l'on en est et à quoi sert ce qui suit. Un mot propre au livre est réexpliqué en quelques mots à sa première apparition dans le chapitre. Le mot courant du sujet revient régulièrement ; il n'est jamais remplacé partout par le nom maison.
- Utile : le chapitre apprend une chose principale, montrée par un exemple complet, que le lecteur peut refaire. Une seule objection traitée par chapitre, et seulement si un lecteur la poserait vraiment. L'encadré « à retenir » se comprend sans avoir lu le chapitre et commence par ce que le lecteur sait maintenant faire.
```
`ecriture/E1-voix-auteur.md` :
```
11. Le guide contient une règle « repère » : chaque ouverture dit en mots courants de quoi parle le livre et ce que les pages apprennent, et tout mot maison est réexpliqué à sa première apparition dans chaque chapitre. La clarté l'emporte toujours sur le style : si un effet de style gêne la compréhension d'un enfant de douze ans, l'effet disparaît.
12. Le profil de narration décrit des procédés généraux. N'écris jamais le nom d'un auteur ou d'un livre qui l'aurait inspiré, et ne reprends aucune formule connue.
```
`ecriture/E0-preambule.md` : « La première ou la deuxième phrase dit le sujet du livre avec un mot courant. »

`ecriture/E8-tension-narrative.md` : « Ne retire ni n'obscurcis jamais la phrase de repère d'une ouverture. La tension porte sur le “comment”, jamais sur le sujet. »

`ecriture/E10-phrases-choc.md`, remplacer la règle 6 : « 6. Préfère les mots courants. Tu peux employer un concept nommé de la bible, avec son mot exact, seulement si la phrase reste claire pour quelqu'un qui n'a pas lu le livre. »

`ecriture/E7-titres-internes.md`, ajouter (et une auto-vérification identique) : « Chaque titre se comprend seul, lu dans le sommaire par un inconnu : il dit de quoi parle le chapitre ou ce qu'on y apprend à faire. La curiosité vient après la clarté. Aucun mot maison qui ne soit pas compris sans le livre. »

`buzz/Z2-hook-premiere-page.md` : « 8. Dans les quatre-vingts premiers mots, le sujet du livre est nommé avec un mot courant. Si la page reçue contient cette phrase de repère, conserve son sens. »

**1.4 Stratégie et architecture.**

`strategie/S1-carte-identite-livre.md`, ajouter : « Le champ `subject` est une phrase entière en mots ordinaires, qu'un enfant de douze ans comprend. Elle nomme l'objet réel du livre par son mot courant, même si le titre est une image. Écris “apprendre à confier des tâches à un assistant IA comme ChatGPT”, pas “le second”. »

`strategie/S6-mecaniques-bestseller.md`, remplacer 1 et 2 (**gabarit proche de sa borne : remplacer, ne pas empiler**). Schéma `.min(1).max(3)` inchangé :
```
1. UN seul concept-signature suffit, deux au plus. Son nom est court et se comprend sans explication : il contient un mot courant du sujet, ou l'image est évidente pour un enfant de douze ans.
2. Le mot courant reste toujours permis à côté du nom. Ne reprends pas le concept de marque d'un autre auteur ; un mot ordinaire de la langue, lui, est libre.
```
- Remplacer les deux premières auto-vérifications : « Un ou deux concepts-signatures, chacun nommé en trois mots au plus et compris sans explication. » et « Aucun nom n'est le concept de marque d'un autre auteur. »
- Aligner le selfCheck l. 15.
- Écrire `{{tensionPolicy}}` dans CONTEXTE sous « POLITIQUE DE TENSION ».

`architecture/A3-bible-du-livre.md` : « Le mot courant du sujet n'est jamais un synonyme interdit : note-le dans la définition du concept-signature. Cinq mots maison au plus dans tout le glossaire ; pour le reste, garde les mots de tous les jours. »

`architecture/A4-briefs-chapitres.md` : « 12. Test de la page ouverte au hasard : `objective` nomme le sujet du livre avec un mot courant et dit l'unique chose que le lecteur saura faire. Le titre de travail se comprend seul. Si le chapitre s'appuie sur un autre, prévois le rappel en une phrase. »

`reecriture/W4-harmonisateur.md` : « Exception à la chasse aux répétitions : la phrase de repère d'une ouverture, le rappel d'une phrase et la courte réexplication d'un mot maison en début de chapitre sont VOULUS. Ne les supprime pas et ne les signale pas. Ne remplace jamais le mot courant du sujet par le nom maison. »

`apps/worker/src/context.ts`
- l. 118 devient : « Progression par questions : chaque chapitre répond à la question que le lecteur se pose à ce moment-là, et lui apprend une chose qu'il peut faire aussitôt. »
- `tensionPolicy` : ajouter aux deux branches « Dans tous les cas, chaque ouverture redit en une phrase le sujet du livre et le rappel utile. »

**1.5 Juges, `packages/db/src/seed/judges.ts`** (46 définitions conservées, français et anglais traités à l'identique)
- J10 l. 670, note 9 : « Chaque chapitre se comprend seul, et rappelle en une phrase ce qu'il reprend du précédent. »
- J2 l. 183 : ajouter « Réexpliquer ce mot avec le mot courant n'est pas une dérive. »
- J5 l. 363 : « Un rappel d'ouverture de deux phrases au plus n'est pas une redondance. »
- J15 l. 1001 : « L'encadré à retenir est exigé et ne compte pas comme résumé plat. »
- J1 : compléter l'ancre 9 du critère de compréhension, « dès les 80 premiers mots, on peut dire de quoi parle le livre » ; ancre 3, « le sujet n'est dit que par métaphore ». Poids inchangés.

**1.6 Style, `packages/db/src/seed/narration.ts`.** Ajouter un 4e profil, sans toucher aux trois autres :
```
name: "Williams Jullin"
structure: "Une petite histoire ou un contraste entre deux façons de faire, puis la règle simple qu'on en tire, puis l'action à faire."
rhythm: "Phrases courtes, parfois très courtes. Une phrase un peu plus longue pour expliquer. Un paragraphe, une idée."
readerRelation: "Parle au lecteur en « vous », avec chaleur et franchise : il se sent compris, puis poussé à agir. Jamais de mépris."
devices: ["Deux personnages ou deux choix comparés", "Une règle numérotée, facile à retenir, illustrée par un cas", "Le point de vue de l'autre personne avant le conseil", "Ce que l'inaction coûte, dit simplement", "Une question directe au lecteur", "Le conseil se refait dès aujourd'hui, seul ou en entreprise"]
avoids: ["Jargon non expliqué", "Cynisme ou conseil pour tromper quelqu'un", "Promesse d'argent ou de résultat", "Provocation gratuite", "Métaphore qui cache le sujet"]
analysisSources: ["Traits généraux de la non-fiction pratique grand public"]
```
Adapter le compte « 3 profils » dans `seed.test.ts` et `seed.integration.test.ts`.

**1.7 Fermer la fuite de noms.**
- Dans `context.ts`, fonction `narrationPourPrompt(narration)` : ne rend que `structure, rhythm, readerRelation, devices, avoids`, plus les champs facultatifs du lot 2. Jamais `name`, `inspiredBy`, `analysisSources`, `forbiddenNames`.
- L'utiliser pour les résolveurs `narration` et `narrationProfile` (l. 830 et 843).
- `execute.ts` l. 1208 : « Profil de narration : fourni à E1 » ou « aucun profil imposé ».
- Test : un profil nommé « NOM-TEMOIN » avec source « SOURCE-TEMOIN » n'apparaît dans aucune variable.

**Tests des étapes 1.1 à 1.7** (ciblés) :
```
pnpm vitest run packages/prompts/src/catalogue.test.ts packages/prompts/src/prompts.test.ts packages/prompts/src/bornes.test.ts packages/prompts/src/judge.test.ts packages/prompts/src/snapshot.test.ts apps/worker/src/context.casseur.test.ts apps/worker/src/banc-cablage.test.ts packages/db/src/seed.test.ts
```
Créer `packages/prompts/src/clarte.test.ts` : chaque gabarit modifié contient sa règle (« mot courant », « quatre-vingt » pour E2, E5, Z2) et E2/E5 ne contiennent plus « Jamais sur une définition » ni « Ni définition ». Si `bornes` rougit, monter le `maxChars` concerné, jamais la règle du test.

**1.8 Essai, `scripts/essai-clarte.ts` (à créer)**
- Arguments : `entree=<json>`, `sortie=<dossier>`, `a-blanc=1`.
- Construit un `RunContext` **en mémoire** (copier la fabrique `contexte()` de `apps/worker/src/context.casseur.test.ts` l. 76). Aucun import de Prisma ni de Redis dans le script.
- L'entrée JSON, validée par zod, porte le titre, le sous-titre, le questionnaire, les faits avec source, et les sorties préparées à la main : plan, bible courte, briefs, contrat de lecture. Le style est lu dans `narration.ts`.
- Chaîne réelle : S1 → E1 → E2 → E3 → E4 → E5, soit **6 appels** hors reprises. Au lot 1, le questionnaire est ajouté à la fin du prompt S1 sous « QUESTIONNAIRE DE L'AUTEUR, il prime sur le titre ».
- Pour chaque étape : `loadTemplates` → `resolveVariables(template.variables, ctx)` → `compilePrompt` → `lintPrompt` → `gateway.run({promptKey, compiled, model, outputSchema, tools, meta, priority})`, comme `execute.ts` l. 772. Puis `outputs.set(étape, sortie)`.
- Écrit `introduction.md`, `chapitre-1.md`, `lecture.html` et un sous-dossier `prompts/`.
- **Refus** si `sortie` est dans le dépôt ou déjà non vide. Arrêt net si quota épuisé.
- `a-blanc=1` : compile tout sans appel. `resolveVariables` liste ce qui manque, compléter le JSON jusqu'au vert. Les sorties d'étapes sont alors remplacées par celles du JSON.
- Test `scripts/essai-clarte.test.ts` : refus des dossiers interdits, mode à blanc sans appel à la passerelle. Vérifier que la configuration vitest couvre `scripts/`, sinon placer le test dans `apps/worker/src/`.

Commandes (dossier d'essai hors dépôt ; vérifier 1 Go libre et le verrou `_VERROU-LOURD.txt`) :
```
find exports -type f -print0 | sort -z | xargs -0 sha256sum > <scratchpad>/exports-avant.txt
pnpm tsx scripts/essai-clarte.ts entree=<scratchpad>/essai-second.json sortie=<dossier-essai> a-blanc=1
pnpm tsx scripts/essai-clarte.ts entree=<scratchpad>/essai-second.json sortie=<dossier-essai>
find exports -type f -print0 | sort -z | xargs -0 sha256sum > <scratchpad>/exports-apres.txt
diff <scratchpad>/exports-avant.txt <scratchpad>/exports-apres.txt && git status --short
```
**Ni Docker, ni base, ni worker** : Node et la session Claude Max. Docker et environ 2 Go servent au seed en base réelle, aux tests d'intégration, à un vrai livre complet et au PDF.

**Critères de réussite du lot 1**
1. Un lecteur neuf (agent sans contexte) ne reçoit que les 150 premiers mots de l'introduction, puis ceux du chapitre 1 seul. Dans les deux cas il dit correctement le sujet et ce qu'il va apprendre. Trois lecteurs sur trois.
2. Mot courant du sujet avant le 80e mot dans les deux textes.
3. Phrases : 12 mots en moyenne environ, aucune au-dessus de 25.
4. Mots maison : un au plus par ouverture, tous expliqués.
5. Encadré « à retenir » compris seul.
6. **Will lit et dit oui.** Sans ce oui, retoucher les consignes et refaire l'essai ; ne pas commencer le lot 2.

### LOT 2A : questionnaire, styles, titre

**2A.1 Données** (un seul écrivain)
- Créer `packages/shared/src/schemas/launch-brief.ts`, `launchBriefSchema` strict :
  - `subjectSentence`, `reader`, `readerProblem`, `expectedResult` (500 caractères au plus chacun) ;
  - `keyIdeas` (3 à 5, 300 chacun) ;
  - `trueStories` (0 à 5 : `text` 1 000, `source` facultative) ;
  - `forbidden` (0 à 15, 200 chacun) ;
  - `referenceBooks` (0 à 5) ;
  - `notes` (0 à 10 : `scope` « sommaire » ou « essai », `text` 1 000).
- `launch.ts` : `launchBrief` facultatif, `checkpointTrial` défaut `false`, `trimFormat` défaut `"6x9"`. **Garder `checkpointToc` à `false` dans le schéma** (contrat docs/10) : c'est le formulaire qui enverra « oui ».
- `schema.prisma`, migration additive : `launchBrief Json?`, `checkpointTrial Boolean @default(false)`, `trimFormat String @default("6x9")`.
- Répercuter dans `run.ts` (`optionsFromBook`), `execute.ts` (colonnes lues vers l. 395-430), `nouveau/actions.ts`, `scripts/creer-livre.ts` (`brief=<fichier.json>`).
- Tests : `schema-coherence.test.ts`, `launch.test.ts`, `launch.casseur.test.ts` ; ancien livre `null` accepté.

**2A.2 Injection**
- Résolveur `launchBrief` : texte lisible **sans `referenceBooks`**. Si `null` : « AUCUN questionnaire rempli : appuie-toi sur le titre et le moule. »
- Déclarer et écrire `{{launchBrief}}` dans S1, A1, A4, E2, E5. Augmenter leur `maxChars` de la taille maximale du bloc.
- S1 règle 1 devient : « 1. Le questionnaire de l'auteur prime. Le titre est le sien : tu ne le juges pas, ne le changes pas et n'en proposes pas d'autre. Sans questionnaire, déduis la carte du titre et du moule, pas d'un sujet voisin. Si le titre promet “expliqué à ma grand-mère”, la carte doit rendre impossible tout jargon plus loin. »
- Ajouter `{{narrationProfile}}` à S1 pour que le ton soit fixé dès le début.
- Histoires vraies : une histoire sans source se présente comme récit de l'auteur, jamais comme fait vérifié, et sans chiffre.

**2A.3 Formulaire** (`apps/studio/src/app/nouveau/{page,formulaire}.tsx`, `actions.ts`)

Quatre écrans : Titre et sous-titre → Votre livre → Style et format → Récapitulatif.
- Style **visible**, hors mode avancé : « Williams Jullin » / « Comme le livre… » / styles enregistrés.
- La signature « Williams Jullin » présélectionne ce style, sans l'imposer.
- Cases « valider le sommaire » et « valider l'essai » cochées par défaut.
- Phrase d'aide : « Votre titre reste tel quel. S'il est imagé, le sous-titre doit dire le sujet. »
- Écart à docs/14 §2 (quatre clics, titre seul obligatoire) : l'inscrire en D-160.
- Adapter `tests/e2e-ui/{exigences-ux,parcours,mises-a-jour}.spec.ts` et `scene.ts`.

**2A.4 « Comme le livre… »**
- `packages/shared/src/schemas/persona.ts` : ajouter à `narrationMechanicsSchema` des champs facultatifs, donc **sans migration** : `sentenceLength`, `storyPlacement`, `energy`, `forbiddenNames` (défaut `[]`).
- Nouveau gabarit `strategie/S0-fiche-style.md`. Entrée : titre tapé. Sortie : mécaniques + `forbiddenNames` (titre français, titre original, auteur). Schéma à enregistrer dans `PROMPT_OUTPUT_SCHEMAS`, fixture dans `packages/llm/fixtures/`. Règles à coller :
```
1. Décris des traits généraux : construction, rythme, longueur des phrases, place des histoires, adresse au lecteur, énergie. Aucune citation, aucune formule connue, aucun nom de personnage ni de concept du livre.
2. Les champs de description ne contiennent ni le titre, ni l'auteur. Ces noms vont seulement dans `forbiddenNames`.
3. Si tu ne connais pas ce livre avec certitude, ou si le titre désigne plusieurs livres, dis-le et n'invente rien.
4. Si un trait nuit à la clarté pour un lecteur de douze ans, remplace-le par sa version simple.
```
- Nouvelle commande worker `analyser-style` (`schemas/pipeline.ts` l. 285, table de `commands.ts` l. 1548).
- La fiche s'affiche, Will la corrige puis l'enregistre sous un **nom neutre** (« Style récit et leçons »). Le titre tapé va dans `inspiredBy`.
- Ajouter `modifierNarration` dans `personas/actions.ts` et l'édition dans `formulaire.tsx`.
- Dans le seed « Williams Jullin », remplir `forbiddenNames` avec les titres et auteurs des livres d'inspiration.

**2A.5 Contrôle automatique des noms**
- Fonction pure `packages/shared/src/inspiration.ts`, `trouverNomsInterdits(texte, noms)` : insensible aux accents et à la casse, mots entiers, titres et noms complets. Écrire les tests d'abord, y compris « l'art de manipuler une souris » qui ne doit pas déclencher.
- Noms contrôlés : `forbiddenNames` + `inspiredBy` + `referenceBooks`.
- Points de contrôle **bloquants** : manuscrit (étape `CONTROLE-MARQUE`, `runBrandControl` dans `visuals.ts` l. 1528), textes de couverture avant rendu, fiche Amazon et mots-clés, puis dernier contrôle avant l'acceptation finale (`accepterCheckpoint`).
- S3 étudie légitimement des livres comparables : il peut donc citer ces titres en interne. Retirer les noms interdits de ses sorties avant de les passer à I6 et aux étapes `buzz`.

**2A.6 Plus de titres proposés**
- Retirer `Z1` de `packages/shared/src/pipeline/plan.ts`. Z3, Z4 et I6 reprennent ses dépendances.
- `titleAndCover` (`context.ts` l. 1033, lu seulement par Z8) renvoie titre et sous-titre du livre, plus le plan de couverture s'il existe.
- Vérifier que les anciens runs contenant `Z1` s'affichent encore. Garder le gabarit, inutilisé.
- Tests : `plan.test.ts`, `plan.casseur.test.ts`. Ajouter : le titre en base est identique avant et après un run mock.

### LOT 2B : pauses de validation

**2B.1 `plan.ts`.** `CHECKPOINT-1` existe déjà (l. 392-398). Si `checkpointTrial` :
- après `TRIBUNAL:chapitre:1`, étape `E5:essai` (gabarit E5) ;
- puis `CHECKPOINT-ESSAI` (`humanGate`) ;
- `E2:chapitre:2` en dépend.

L'introduction définitive `E5` reste écrite à la fin. `context.ts` : ajouter `"E5:essai": "introduction"` à `PIECE_DE_L_ETAPE`. E5 règle 4 : ajouter « Si tous les résumés ne sont pas encore là, appuie-toi sur le sommaire, sans rien promettre de plus. »

Persistance : `persist.ts` l. 547 choisit par gabarit. `E5:essai` écrira donc la pièce introduction, puis `E5` la remplacera. Test à ajouter : une seule introduction à la fin, celle de `E5`.

**2B.2 Refus utile, `commands.ts` `refuserCheckpoint` (l. 1188).** Aujourd'hui il annule le run et échoue faute de chapitre. Nouveau comportement :
- `CHECKPOINT-1` : note obligatoire ajoutée à `launchBrief.notes`, puis A1 à A5 et E1 remis à `pending`.
- `CHECKPOINT-ESSAI` : note, puis E2, E3, E4, TRIBUNAL du chapitre 1 et `E5:essai` remis à `pending`.
- Le run reprend ; `CHECKPOINT-FINAL` ne change pas. Trois refus au plus par porte, puis message clair (protège le forfait).

Tests dans `commands.test.ts` : acceptation, refus, relance, et chapitre 2 jamais commencé avant l'accord.

**2B.3 Écran** `apps/studio/src/app/livre/[id]/checkpoint/{page,actions,decision}.tsx` : deux vues nouvelles. Sommaire : titre, ce qu'on apprend, objectif par chapitre. Essai : introduction + chapitre 1. Boutons « Je valide » et « À revoir » avec note. Mettre à jour `apps/studio/src/lib/narration.ts` l. 80 et `layout.tsx` l. 51.

**Critère** : en mock, un livre s'arrête au sommaire, puis à l'essai ; un refus relance les bonnes étapes ; un livre sans ces options suit exactement le plan actuel.

### LOT 2C : dimensions (tests AVANT le code, zone argent)

**2C.1 Référentiel.** Créer `packages/shared/src/trim.ts` :

| Format | Largeur × hauteur | Mots/page de départ |
|---|---|---|
| `5x8` | 5 × 8 pouces (12,7 × 20,3 cm) | 149 (estimé) |
| `5.5x8.5` | 5,5 × 8,5 pouces (14 × 21,6 cm) | 181 (estimé) |
| `6x9` (défaut) | 6 × 9 pouces (15,2 × 22,9 cm) | **215 (mesuré, inchangé)** |

Les deux estimations sont proportionnelles à la surface de texte. À remplacer par une mesure dès le premier PDF.

**2C.2 Ce qui doit suivre le format**

| Sujet | Fichier | Changement |
|---|---|---|
| Pages | `packages/fabrication/src/pages.ts` | `estimatePageCount(mots, pièces, format = "6x9")`, `trimDe(format)`, `DEFAULT_TRIM` conservé |
| Appels | `context.ts` l. 819, 1251, 1415 ; `visuals.ts` l. 1002-1003 ; `fabrication.ts` l. 860 ; `print/pdf.ts` l. 250, 284 | passer le format du livre |
| Page et marges | `packages/fabrication/themes/print.css` l. 19-70 | `pdf.ts` ajoute après le thème un bloc `@page` (taille, marges, gouttière) ; fichier de base intact |
| Hauteurs fixes | `print.css` l. 467 (5,5 in), 555 et 668 (**7,4 in**) | variables dérivées. À 5 × 8 il ne reste que 6,65 in de texte : débordement certain sinon |
| Police | `print.css` | même taille de texte ; réduire seulement les grands titres en 5 × 8 |
| Schémas | `packages/visuals/src/postprocess.ts` l. 137 ; gabarits `images/I2` l. 106, `images/J18` l. 25 | largeur utile 3,95 / 4,45 / 4,95 in en variable, lisibilité vérifiée à cette largeur |
| Dos et couverture | `kdp-specs.ts`, `cover/geometry.ts` | calcul déjà paramétré : fournir le format et le compte de pages **réel** |
| Aperçu | `apps/studio/src/components/feuilleter.tsx` l. 36 | passer le rapport réel |
| Formulaire | `formulaire.tsx` l. 331 | trois choix, centimètres et pages estimées affichés |
| Prix | `kdp-pricing.ts` l. 41-50 | formule inchangée pour ces formats « réguliers » ; elle reçoit plus de pages |
| Contrôles | intégration PDF | mesurer la taille de page attendue par format : 360×576, 396×612, 432×648 points |

**Gouttière KDP** selon la page d'aide Amazon : 24-150 pages 0,375 in ; 151-300 0,5 ; 301-500 0,625 ; 501-700 0,75 ; 701-828 0,875. Les 0,55 actuels **ne suffisent plus au-delà de 300 pages**, ce qu'un livre de 50 000 mots en 5 × 8 dépasse (environ 355). Prendre `max(0,55 ; minimum KDP)`. Si la gouttière change, repaginer une fois et vérifier le palier final.

**Effet prix, exemple du « Second »** (21 843 mots, 13 pièces, barème européen du code) : environ 122 pages et 2,21 € d'impression en 6 × 9 ; environ 167 pages et 2,75 € en 5 × 8. Afficher cet écart dans le formulaire, marqué « estimation ».

**2C.3 Règles**
- Format fixé au lancement. Le changer ensuite oblige à refaire schémas, PDF, couverture et prix : ne pas l'offrir au lot 2.
- Anciens livres = `6x9`. Test de non-régression : CSS finale, pages et prix identiques à aujourd'hui en 6 × 9.
- Relié et grands caractères : lot 4.

Tests : `pages.test.ts`, `kdp-specs.test.ts`, `kdp-specs.casseur.test.ts`, `kdp-pricing` (bornes 108/109/110/111), `cover/geometry.casseur.test.ts`, puis `print.integration.test.ts` sur les trois formats **en cloud ou CI**.

### LOTS 3 et 4 (résumé)

**Lot 3**
- Lecture dans l'ordre par un lecteur neuf, en plus de la lecture à l'envers voulue par `tribunal.ts` (vers l. 220).
- Test « chapitre ouvert au hasard » et juge bloquant « sujet clair ».
- Rédacteur en chef qui relit l'ensemble. Interdire l'acceptation automatique sous le seuil.

Ordre de travail conseillé : stratège → architecte → **Will (sommaire)** → voix → rédacteur → lecteurs et juges → **Will (essai)** → suite chapitre par chapitre → rédacteur en chef → correcteur → maquette et couverture → contrôles Amazon → **Will (final)**. L'équipe existe en grande partie (23 juges). Écrire les chapitres en parallèle irait plus vite mais casserait l'harmonie : à éviter.

**Lot 4** : visuels, maquettes, couvertures avec image importée par Will, relié, grands caractères, recherche Amazon 2027 à faire à ce moment-là.

## 4. Pièges et vérifications

| Risque | Parade |
|---|---|
| Contradiction entre gabarits : le juge des prompts refuse le livre | livrer 1.1 à 1.5 ensemble ; run mock complet en cloud |
| Repère répété à l'identique, donc mécanique | formulation différente par chapitre ; Will compare deux ouvertures |
| Guide de voix déjà enregistré dans le persona qui contredit le style (E1 fait primer les extraits) | relire la fiche persona dans le Studio avant le premier vrai livre |
| Seed qui écrase des réglages | sauvegarde avant ; il réécrit juges, moules et styles de même nom, jamais les personas |
| Migration | `pnpm bookforge backup`, vérifier que le fichier existe et n'est pas vide, puis migrer |
| « Le Second » modifié | empreintes avant/après ; ne jamais relancer son run |
| Forfait consommé | essai à 6 appels, 3 refus au plus, une seule exécution à la fois |
| Droit et réputation | aucun texte protégé ; noms filtrés ; bio de Williams Jullin uniquement sourcée, aucune histoire inventée à la première personne |
| Prix ou couverture refusés par KDP | comparer au calculateur KDP et au gabarit officiel avant la première vente |

**Retour arrière** : une branche et une PR par lot, `git revert`, puis reseed. Les colonnes ajoutées peuvent rester, elles sont sans effet. Relecture : une Sonnet pour le lot 1 ; plus une Opus pour la migration (2A) et les calculs KDP (2C).

**Ordre** : 1.1-1.7 → 1.8 à blanc → essai réel → **oui de Will** → 2A.1 → 2A.2-2A.6 → 2B → 2C → vrai livre complet → 3 → 4. Le 2C peut avancer en parallèle de 2B après 2A.1, sauf sur `context.ts` et `formulaire.tsx` (un seul écrivain à la fois). Chaque fin de lot : `DECISIONS.md`, `PROGRESS.md`, fiche d'avancement.

**Supposé, à confirmer par l'exécutant**
- Le gain de clarté : seul l'essai le prouvera.
- Qu'un `RunContext` en mémoire suffit pour les 6 étapes : le mode à blanc le dira.
- Que la commande `analyser-style` peut exister sans livre rattaché. Sinon, rendre ce lien facultatif dans la même migration.
- Les fichiers exacts où sont enregistrés textes de couverture et mots-clés Amazon.
- Mots par page en 5 × 8 et 5,5 × 8,5.
- Coût d'impression : deux pages KDP se contredisent (l'une distingue formats réguliers et grands, l'autre dit que la taille ne compte pas). Les trois formats sont « réguliers », donc la formule devrait tenir.
- Quel dossier de `exports/` est « Le Second » : sans importance, on contrôle tout.

## 5. Décisions de Will

1. **Feu vert pour le lot 1 et l'essai ?** C'est la seule réponse nécessaire pour commencer.
2. Pour l'essai, ses réponses au questionnaire sur « Le Second ». À défaut, les préparer depuis le livre actuel et les lui faire corriger. Sujet proposé : « apprendre à confier des tâches à un assistant IA comme ChatGPT, sans perdre le contrôle ».
3. Au lot 2 : « L'art de la manipulation » désigne plusieurs livres, lequel (auteur) ? Sans réponse, garder les traits généraux du profil ci-dessus.
4. Au lot 2 : format papier par défaut. Recommandation : garder 6 × 9, moins cher à imprimer et déjà éprouvé.

Sources KDP : [Set Trim Size, Bleed, and Margins](https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6), [Print Options](https://kdp.amazon.com/en_US/help/topic/G201834180), [Paperback Submission Guidelines](https://kdp.amazon.com/en_US/help/topic/G201857950). Lues par résumé de recherche, pas page par page : à rouvrir avant de coder 2C.

## 6. Compléments du pilote (19/12/2026) : ils priment sur le plan

1. **Feu vert** : Will a dit oui au lot 1 et à l'essai. Ne pas le redemander.
2. **Défaut à corriger au lot 1** : `apps/worker/src/tribunal.ts`, `calibrationExcerpts`, attend un tableau alors que `sampleTextsSchema` (`packages/shared/src/schemas/persona.ts`) enregistre `{ samples: [...] }`. Les juges ne reçoivent donc aucun extrait de style. Lire `samples`, continuer d'accepter l'ancien tableau. Test rouge d'abord.
3. **Livre du « Second » actuel** : intouchable. L'essai écrit seulement dans un dossier hors dépôt.
4. **Visibilité (lot 2A)** : une recherche des vraies questions des lecteurs, avant le sommaire, sert au sous-titre, aux titres de chapitres, à la fiche Amazon et au paquet web. Le titre reste celui de Will. Texte naturel, jamais de mots-clés entassés.
5. **Dimensions** : 5 × 8, 5,5 × 8,5 et 6 × 9. Format par défaut à confirmer avec Will avant le 2C.
6. **Couverture (lot 4)** : image créée par OpenAI, texte de face dans l'image, dos et quatrième en texte net, corrections par conversation, versions conservées. Cela remplace « sans image générée par IA » du § 0. La clé est saisie par Will seul.
7. **Inspiration** : aucun nom d'auteur ni de livre d'inspiration dans un gabarit, un profil ou un texte produit.

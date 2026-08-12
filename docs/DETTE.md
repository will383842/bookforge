# DETTE.md — registre de ce qui reste ouvert à la fin du lot 10

## Ce que ce document est, et ce qu'il vaut

`DECISIONS.md` consigne les arbitrages au fil de l'eau : chaque bloc D-nnn dit ce qui a été décidé
et ce qui a été laissé. Il est chronologique, donc **il ne dit jamais qu'une dette a été payée
depuis** — la ligne écrite au lot 5 reste écrite au lot 9, même quand le code l'a comblée entre
temps. Les dix rapports de `reviews/` ont le même défaut par construction.

Ce document est l'inverse : **un état, pas un journal**. Chaque ligne a été **rouverte dans le
code**, pas relue dans un commentaire. **Treize dettes datées se sont révélées déjà payées** et
sont barrées en §7 plutôt que silencieusement retirées : un registre qui liste des dettes réglées
est aussi trompeur qu'un registre qui en oublie, et savoir qu'une ligne a été vérifiée puis fermée
vaut mieux que de la voir disparaître. **Deux de plus l'ont été pendant la rédaction** (DT-05,
DT-30) — elles restent à leur place, barrées sur pièce, parce que leur disparition pure et simple
rendrait le registre incompréhensible à qui lit le commit précédent.

Trois entrées (DT-61 à DT-63) ne viennent d'aucun document antérieur : ce sont des écarts trouvés
en vérifiant les autres.

**Date de la vérification : 2026-08-06, sur `c5c179b` (« lot-9 : clôture »).** Trois autres
escouades travaillent simultanément dans `packages/` et `scripts/` : les numéros de ligne bougent,
et certains points de ce registre sont précisément ceux qu'elles sont en train de corriger.
Revérifiez avant d'agir sur une ligne — la méthode est indiquée à chaque fois.

Convention : **OUVERT** (rien n'est fait), **PARTIEL** (la mécanique existe, le chemin de
production ne l'emprunte pas ou pas partout), **À TRANCHER** (l'écart est assumé et attend une
décision, pas du code).

> **Mise à jour du 2026-08-09.** Les six points de la §1 — « ce qui empêche de produire un
> livre » — sont **tous fermés** : DT-01 (chaîne QR), DT-02, DT-03 et DT-04 (`bookforge up`),
> DT-05 (sauvegarde quotidienne), DT-06 (premier appel réel). DT-38 (les cinq alertes) est
> payée, DT-36 passe à **PARTIEL** (l'éditeur de manuscrit existe ; prompts et 4e restent en
> lecture). Chacune est barrée à sa place, avec la pièce.
>
> Ce que cela veut dire, et surtout ce que cela ne veut pas dire : plus aucune dette de ce
> registre n'interdit de lancer un livre. Aucune ne garantit qu'un livre RÉEL en sortira
> conforme — cela ne se saura qu'en en produisant un (BLOCKED B-002 §3).

---

## 1. Ce qui empêche de produire un livre aujourd'hui

Six points. Les cinq premiers ne sont pas des imperfections : ils cassent le geste de l'utilisateur.

### DT-01 — ~~La chaîne QR n'existe pas : tout livre de marque est refusé à la fabrication~~ — PAYÉ le 2026-08-08

**Payée.** `packages/fabrication/src/qr/` compose le SVG (zone de silence 4 modules, ≥ 20 mm,
correction M, Q sur fond non uni) et `apps/worker/src/qr-pages.ts` compose **et relit** dans le
même appel : la fabrication échoue si un décodeur tiers (`jsQR`, qui ne sait rien de l'encodeur)
ne retrouve pas l'URL. Le contrôle de `fabrication.ts` est passé de « pas encore implémentée » à
une mesure. La route `/r/<code>` côté axion-ia.com reste hors de ce dépôt (D-013, D-017).

Le texte d'origine est conservé ci-dessous : il dit pourquoi le refus était la bonne décision
tant que la chaîne n'existait pas, et cette raison-là n'a pas changé.

**Ce que le document exige.** docs/09 §6 et §6 bis : un QR vectoriel en page 5 (invitation à la
lettre d'information) et un QR en page n+6 (page Axion-IA, `?d=appel`), l'un et l'autre relus par
un décodeur à la fabrication, avec l'URL d'indirection `/r/<code>` — jamais une URL finale
imprimée. docs/16 §1 en fait un test nommé.

**Ce que le code fait.** Aucun générateur, aucun décodeur : `packages/fabrication/package.json` ne
déclare aucune bibliothèque QR, et `packages/fabrication/src/` ne contient aucun code de génération.
Le contrôle de fabrication est **rouge et bloquant** pour les niveaux « mention discrète » et
« livre de marque » :

> `D:\Projets\Bookforge\apps\worker\src\fabrication.ts:84-92` — `ok: false`, `blocking: true`,
> « la chaîne QR … n'est pas encore implémentée (D-030) — un livre de marque ne part pas sans elle ».
> Au niveau « aucune », le même contrôle exige et vérifie l'**absence** : vert (lignes 74-83).

**Conséquence pour l'utilisateur.** Seuls les livres de niveau de marque « aucune » vont jusqu'au
kit. Le RUNBOOK §4.11 le dit.

**Correction minimale.** Générer le QR en SVG vectoriel (correction M/Q, ≥ 2 cm, zone de silence),
le rastériser au plus petit corps autorisé, le relire par décodeur, et faire passer `ok` à la
mesure. La route `/r/<code>` côté axion-ia.com est l'autre moitié du chantier et n'appartient pas
à ce dépôt (D-013, D-017).

**Le refus est la bonne décision.** Un QR imprimé est irrévocable. Un livre muet vaut mieux qu'un
livre qui renvoie nulle part.

### DT-02 — `bookforge up` ne démarre pas le worker, et annonce qu'il l'a fait

**Ce que le document exige.** docs/02 §5 : « `pnpm bookforge up` : docker compose up, migrations
Prisma, démarrage worker + studio, ouverture du navigateur. Une commande, tout tourne. »

**Ce que le code fait.** `D:\Projets\Bookforge\packages\cli\src\commands\up.ts:165` lance
`pnpm --filter @bookforge/worker run start`. Or `D:\Projets\Bookforge\apps\worker\package.json`
ne déclare que `build` et `dev` : **il n'y a pas de script `start`**. La commande échoue, et
`up.ts:166-172` pousse malgré tout `status: "ok"`, « démarré — WebSocket sur le port 4781 ».

**Conséquence.** Sur une machine où l'utilisateur suit la documentation à la lettre, aucun run
n'avance jamais, et le tableau de démarrage affiche du vert. C'est le motif que le lot 9 a appris à
traquer, appliqué au point d'entrée du produit.

**Correction minimale.** Ajouter à `apps/worker/package.json` un script
`"start": "node --import tsx ../../scripts/with-env.ts tsx src/main.ts"` (le contenu actuel de
`dev`), ou faire pointer `up.ts:165` sur `dev`. Puis DT-04, sans quoi la prochaine régression sera
tout aussi invisible.

**Contournement.** RUNBOOK §2.2 : `pnpm --filter @bookforge/worker run dev` dans un terminal.

### DT-03 — `bookforge up` lance `next start` sans avoir jamais construit le studio

**Ce que le code fait.** `up.ts:184` lance `pnpm --filter @bookforge/studio run start`, soit
`next start --port 4780` (`apps/studio/package.json`). `next start` exige un `next build`
préalable ; `runUp` n'en fait aucun, et `turbo.json` ne le déclenche pas non plus.

**Conséquence.** Sur une machine où `apps/studio/.next` n'existe pas — c'est-à-dire toute machine
neuve — le studio ne démarre pas, et l'étape s'affiche `[OK]` (même cause : DT-04). Sur les
machines de développement, `.next` existe parce que le gate le construit : le défaut y est
invisible, ce qui est exactement pourquoi il a survécu.

**Correction minimale.** Ajouter une étape `turbo run build --filter @bookforge/studio` avant le
démarrage, ou basculer sur `dev`.

**Contournement.** RUNBOOK §2.2 : `pnpm build` une fois, puis `run start` ; ou `run dev`.

### DT-04 — `startDetached` ne peut pas échouer, donc `up` ne peut pas mentir vers le rouge

**Ce que le code fait.** `up.ts:56-65` : `spawn` avec `detached: true`, `stdio: "ignore"`,
`child.unref()`, et aucun écouteur d'`error` ni d'`exit`. `up.ts:164-172` et `183-197` poussent
`status: "ok"` sans condition.

C'est la cause racine de DT-02 et DT-03, et elle survivra à leur correction : toute future erreur
de démarrage du worker ou du studio sera annoncée verte.

**Correction minimale.** Attendre un court instant (ou écouter `error`/`exit` pendant 2 s) avant de
conclure, et pousser `failed` avec la sortie d'erreur. La règle du dépôt existe déjà et est écrite
dans l'en-tête du même fichier : « un lot ne prétend jamais faire plus qu'il ne fait ».

### DT-05 — ~~La sauvegarde quotidienne automatique n'est branchée nulle part~~ — PAYÉ

docs/18 §2 exige un « quotidien automatique (au premier démarrage du jour) ». Au moment de la
vérification, la mécanique était écrite, testée, complète — et **appelée par personne** : le
commentaire de `packages/cli/src/commands/backup.ts` affirmait pourtant « le même point d'entrée
que celui appelé au démarrage (`bookforge up`) », ce qui était faux.

**Payé pendant la rédaction de ce document** (escouade lot 10). `runBackupAuto` est désormais
importé par `packages/cli/src/index.ts:11`, exposé par `backup --auto` (`index.ts:105`, `232`), et
appelé comme troisième étape de `bookforge up` — `packages/cli/src/commands/up.ts:184`, l'étape
`runDailyBackupStep` (`:124-153`), qui **reporte proprement** la sauvegarde quand les services ne
sont pas démarrés au lieu d'inventer une cause, et se coupe par `backups.autoDaily` dans
`config.json` (`packages/shared/src/config.ts:92`, avec `keepDaily`/`keepWeekly`/`keepMonthly`).

**Ce qui reste à savoir, et qui est dans le RUNBOOK §5.2** : la quotidienne se déclenche au
**démarrage**, pas sur une horloge. Une machine allumée une semaine sans relancer `up` n'aura
qu'une sauvegarde.

### DT-06 — ~~`bookforge smoke --real` n'a jamais été exécuté~~ — PAYÉ le 2026-08-08

**Payée, et elle a rapporté.** Le SDK `@anthropic-ai/claude-agent-sdk` est installé, la session
du CLI `claude` est réutilisée sans clé (ADR-2), `claude-sonnet-5` répond et la sortie structurée
est conforme au schéma du premier coup. L'appel a révélé qu'**ADR-7 n'était pas implémentée** :
`createPrismaJournal` n'était appelé par personne en production, et le premier appel réel du
projet n'a laissé aucune trace. Corrigé et revérifié sur un second appel (D-046).

Ce qui reste, et qui n'est PAS cette dette-ci : le mode réel n'a jamais fabriqué un LIVRE.
`calibrate` et le pilote de 8 000 mots (docs/17 §6, BLOCKED B-002 §2 et §3) sont devant.

**Ce que le document exige.** docs/17 §6 point 1 : c'est **la première chose** à faire après le lot
10. docs/16 §1 en fait le test d'intégration du SDK à chaque montée de version.

**Ce que le code fait.** Le chemin existe (`packages/cli/src/commands/smoke.ts:76-85`), mais aucun
appel réel n'a jamais eu lieu : aucune fixture d'enregistrement, et `PROGRESS.md:454` l'écrit
encore noir sur blanc.

**Pourquoi c'est ici et pas dans une note de bas de page.** D-021 §1 raconte le prix exact de cette
absence : la déclaration de types du SDK est **écrite par le projet lui-même**
(`packages/cli/src/claude-agent-sdk.d.ts`), elle a donc validé une lecture erronée du SDK
(`message.text` au lieu de `message.result`) que rien ne pouvait contredire — un mock ne prouve
jamais l'existence d'un champ. Trois défauts du lot 2 vivaient exactement là.

**Correction minimale.** L'exécuter une fois. Ce n'est pas du code, c'est un geste.

---

## 2. Écarts au document — pipeline et contenu

### DT-07 — `update-chapter` ne rejoue ni W4, ni W5, ni W6

docs/15 §1 promet « juges sur diff → **passes globales allégées** → re-fabrication ». Le plan
partiel n'en construit aucune : les racines sont `E3:chapitre:N` plus la chaîne de livraison
(`D:\Projets\Bookforge\packages\shared\src\pipeline\plan-partiel.ts:248-254` et `124-134`). La
fermeture descendante ne les atteint pas non plus : `E7/E8/E10` ne dépendent que du **dernier**
tribunal (`plan.ts:345`, `359-362`) et `ASSEMBLAGE → W4 → W5 → W6` en découle (`plan.ts:425-428`),
si bien qu'un chapitre du milieu s'arrête à son propre jugement. Contraste parlant :
`refresh-facts` exige explicitement W5 (`plan-partiel.ts:359`), `update-chapter` non.

**Conséquence.** L'EPUB est refabriqué avec un chapitre ni harmonisé ni relu typographiquement — et
`plan-partiel.ts` comme la phrase de coût de l'écran affirment le contraire (D-035).

**Correction minimale.** Ajouter `"W4"`, `"W5"`, `"W6"` aux racines du `case "update-chapter"`
(`plan-partiel.ts:248`), puis re-mesurer le coût : il montera au-dessus des 6 % annoncés, et
l'écran doit dire le nouveau chiffre. **OUVERT.**

### DT-08 — `refresh-facts` ne relit pas le web, et ne le peut pas

docs/15 §1 annonce « re-vérification **web** des faits datés ». Aucune étape du pipeline ne relit
le web : R2 et R3 sont les gabarits de recherche **initiale**. Les racines retenues sont W5 (la
seule étape qui vérifie l'existant) et les chapitres nommés. L'écran le signale à l'utilisateur
avant la dépense (D-035 §3), ce qui est honnête mais ne comble rien.

**Correction minimale, déjà écrite dans le code** : un gabarit `R7-revalidateur-de-faits` (58e
gabarit — donc une décision sur le référentiel de 57, docs/07 §1) et une colonne
`Fact.lastCheckedAt`. **OUVERT.**

### DT-09 — `Edition.kdpKit` n'est jamais écrit

La colonne existe (`packages/db/prisma/schema.prisma:173`), son schéma miroir aussi
(`packages/shared/src/schemas/fabrication.ts:113`), et `toKdpChecklistItems`
(`packages/fabrication/src/kit/checklist.ts:608`) est écrit, testé, exporté — et **appelé par
personne en production** (seul `checklist.test.ts:272` l'invoque). L'onglet Exports n'a donc aucune
checklist stockée.

**Correction minimale.** Après `writeKdpKit` (`apps/worker/src/fabrication.ts:940`), un
`prisma.edition.update` posant `kdpKit` validé par `kdpKitSchema`. **OUVERT.**

### DT-10 — Le plan des visuels n'est jamais passé au constructeur de plan

`buildUpdateRunPlan` sait cibler des figures nommées ; `apps/worker/src/editions.ts:701` ne lui
passe pas `visualPlan`, et `LaunchUpdateRunInput` (`editions.ts:624-630`) n'a pas le champ.
Conséquence : `plan-partiel.ts:285-294` lève `ILLEGAL_TRANSITION` dès qu'un `update-visuals` nomme
des `figKeys`. **La fonctionnalité est bâtie, testée, et inatteignable en production** — seul
`plan-partiel.test.ts:68` fournit le plan.

**Correction minimale.** Lire la sortie A5 du dernier run dans `launchUpdateRun`, avant la
transaction, et la passer en `visualPlan`. **OUVERT.**

### DT-11 — Z5 n'entre pas dans le livre ; Z3 et Z7 seulement en français

docs/06 §2 est explicite : « le résumé/4e de couv Z3, la bio Z7 et **les citations Z5** ENTRENT
dans le livre ». `CHAPTER_KINDS` ne porte toujours ni `resume` ni `bio`
(`packages/shared/src/schemas/common.ts:70-78`) ; l'assemblage les injecte par un `kind` libre
(`apps/worker/src/fabrication.ts:290` et `294`), ce qui fonctionne mais contourne le typage. Deux
restrictions réelles : l'injection est conditionnée par `if (!en)` (`fabrication.ts:287`), et **Z5
ne va que dans le kit** (`fabrication.ts:886`), jamais dans le livre.

**Correction minimale.** Typer `PieceAssemblee.kind`, insérer les citations Z5, et lever la
restriction FR une fois DT-12 réglé. **PARTIEL.**

### DT-12 — Le Bureau du Buzz anglais n'existe pas, et le titre EN est le titre français

docs/12 §1.5 veut description, mots-clés et catégories **pensés** pour le marché anglophone. Le
plan pousse Z1…Z8 sans locale (`packages/shared/src/pipeline/plan.ts:411-418`) ; aucune étape Z
n'existe en `en`. Et `apps/worker/src/fabrication.ts:375` pose `title: ctx.options.title` quelle
que soit la langue : le `dc:title` de l'EPUB anglais porte le titre français. Le kit EN le **dit**
(D-031 §9), ce qui est la moitié honnête du travail.

**Correction minimale.** Dupliquer la branche Z par locale, ou un gabarit Z-EN dédié ; puis lire le
titre traduit (première ligne du contenu T2, D-031 §1). **OUVERT.**

### DT-13 — L'EPUB anglais embarque les visuels français

docs/12 §1.3 veut les légendes retraduites et les SVG re-rendus par locale.
`apps/worker/src/fabrication.ts:164-167` sélectionne les assets par `bookId` et `type`, **sans
aucun filtre de langue**. **OUVERT.**

### DT-14 — Aucune pièce « Lexique » par langue

Aucune étape `LEXIQUE:<locale>` au plan, et rien n'approuve les `GlossaryEntry` anglaises. Sans
effet tant que le seuil de six termes n'est pas atteint en anglais. **OUVERT.**

### DT-15 — Les citations de T4 ne sont pas vérifiées mécaniquement

Tous les autres juges passent par `runJudge`, qui contrôle que la citation est une sous-chaîne
réelle du texte (docs/08 §2.1). T4 passe par son propre persisteur et échappe au contrôle ; ses
réécritures ne sont appliquées par personne — elles informent l'humain. **OUVERT.**

### DT-16 — Le Tribunal EN compte 14 juges + T4, là où docs/12 §1.4 écrit 17

Écart assumé et argumenté (D-031 §8) : J11 (visuel — DT-13), J16 (jugé une fois sur l'artefact) et
J12 (V1.1) n'y siègent pas. **L'écart est ici plutôt que dans un compte gonflé** ; il se refermera
avec DT-13 et V1.1. **À TRANCHER** (soit corriger docs/12, soit faire siéger J11 après DT-13).

### DT-17 — Série et ISBN jamais alimentés ; la charte du livre n'entre pas dans le thème

`packages/fabrication/src/epub/builder.ts:81-82` accepte `series` et `isbn` et les émet
(`347-350`) ; `apps/worker/src/fabrication.ts:372-391` ne les passe jamais, alors que les champs
existent en base. Même chose pour le thème : `fabrication.ts:387` appelle
`loadTheme({ artifactCards })`, et la signature (`builder.ts:49`) ne prend rien d'autre — les
variables de couleur de docs/11 §1.2 n'entrent pas. **OUVERT.**

### DT-18 — Les éditions manuelles de gabarits ne sont pas relues à l'exécution

docs/07 §1 et §5 : une édition de gabarit crée une version, et « les runs en cours gardent la
leur ». `apps/worker/src/main.ts:140` charge le catalogue **depuis le disque**
(`packages/prompts/src/catalogue.ts:101-115`) ; la base n'est lue que pour les **numéros de
version** du gel (`apps/worker/src/execute.ts:1116-1122`). Le corps exécuté vient donc toujours du
dépôt. Les éditions sont préservées et le juge les respecte — mais elles n'ont aucun effet.

Cette dette est le pendant de DT-36 : l'édition n'est pas possible dans l'interface, donc le défaut
n'a pas encore de victime. Les deux se corrigent ensemble. **OUVERT.**

### DT-19 — La borne de longueur d'un prompt est une constante

`packages/prompts/src/template.ts:35` et `136-146` : `maxChars` est lu dans l'en-tête du gabarit et
appliqué tel quel (`packages/prompts/src/linter.ts:97-100`). Aucun budget de contexte calculé au
lancement. Or plusieurs gabarits reçoivent un contexte **proportionnel au livre** (manuscrit,
résumés, faits, glossaire). Le facteur ×3 appliqué au lot 3 couvre le cas nominal, mais le contrôle
n'a plus de finesse : **il attrape une explosion, pas une dérive**.

**Correction minimale.** Calculer au gel du plan un budget par étape (longueur cible × nombre de
chapitres) et le passer au linter à la place de la constante. **OUVERT.**

### DT-20 — Un livre planifiant plusieurs graphiques ou illustrations n'en rend que le premier

Convention d'exécution de D-028 §2 : `I2:visuel:n` désigne le n-ième schéma, `I3` le **premier**
graphique, `I4` la **première** illustration. Le plan A5 en accepte davantage ; rien ne les exécute.
À élargir quand un moule le demandera. **OUVERT** (sans victime aujourd'hui).

### DT-21 — La chaîne d'illustration IA n'existe pas

docs/11 §2 et ADR-3 : génération par API images + contrôle OCR du texte incrusté. Rien n'est
implémenté. Le comportement est correct et daté : `apps/worker/src/execute.ts:488-493` fait
**échouer I4 immédiatement** dès qu'une illustration est planifiée, plutôt que de laisser un
`{{fig:…}}` muet dans le livre. Le livre ne part jamais avec une figure vide. **OUVERT.**

### DT-22 — Le contrôle de plagiat est déclaré NON EXÉCUTÉ

`apps/worker/src/execute.ts:840-850` : `executed: false`, avec la note « aucun connecteur configuré
(N.15). Le rapport le dit — il ne prétend pas un résultat. » C'est la bonne forme : un contrôle
absent n'est pas un contrôle vert. Il reste absent. **OUVERT.**

### DT-23 — Ghostscript et les captures du rendu ne sont pas exécutés

`packages/fabrication/src/print/pdf.ts:258-263` et
`packages/fabrication/src/kit/checklist.ts:375-383` déclarent « NON EXÉCUTÉ — ghostscript absent ».
Aucune capture n'est produite : Playwright ne sert qu'à paginer, aucun `page.screenshot()` dans
`packages/fabrication/src`. La checklist Previewer en cinq points reste à faire (docs/13, écran de
checkpoint). **OUVERT.**

### DT-24 — Le contrat typographique n'est mesuré qu'à moitié

docs/13 §2 bis. **Réellement mesuré sur le PDF produit** : ouvertures en belle page
(`packages/fabrication/src/print/pdf.ts:229`), minimum 24 pages (`:239`), fontes réellement
embarquées (`:248`, par `/FontFile2?/` sur le flux). **Déclaré en CSS et non mesuré** : grille de
ligne de base, veuves et orphelines, intertitres orphelins, empagement 60-70 signes, césures
bornées à deux, en-têtes courants relus. Le code le dit lui-même (`:246-247` : « `pdffonts`
viendra avec les binaires du lot 10 »). **PARTIEL.**

### DT-25 — La « température différente » du double jury n'est pas implémentée

docs/08 §2.4. Le Claude Agent SDK ne l'expose pas ; `packages/llm/src/api-key.ts:9` note que le
paramètre est refusé (400). Le renversement d'ordre des chapitres tient la partie reproductible de
l'exigence (D-026 §3). **À TRANCHER** — à réexaminer à chaque montée de version du SDK, comme R2 le
prévoit déjà pour la surface d'outils.

### DT-26 — La mémoire inter-livres de J5 n'existe pas

Annexe 99 D.2 : l'anti-redondance doit valoir « entre livres d'une même collection ».
`forbiddenRepetitions` (`packages/shared/src/schemas/book.ts:111`) est alimenté par la sortie
stratégie du **livre courant** ; aucune requête ne regarde les autres. J5 n'est câblé qu'intra-livre
(`apps/worker/src/tribunal.ts:78`). Suppose des `Series` réellement peuplées. **OUVERT.**

### DT-27 — Les bornes de lisibilité ne vivent pas dans le moule

docs/08 §1 bis : « les bornes vivent dans le moule ». `packages/shared/src/schemas/mold.ts` n'a
aucun champ de bornes ; elles sont **déduites** d'un seuil de juge —
`apps/worker/src/tribunal.ts:280-282` durcit les bornes par défaut quand `J1-enfant` dépasse 8,5.
L'heuristique fonctionne ; ce n'est pas ce que le document décrit.

**Correction minimale.** `readabilityBounds` optionnel sur `moldConfigSchema`, préféré à
l'heuristique quand il est renseigné. Le principe du dépôt (« pas de champ mort avant qu'un moule
l'exprime ») justifie l'attente. **À TRANCHER.**

### DT-28 — « J1 à 9 si le titre promet la simplicité » : le déclencheur n'existe pas

Le chemin moule → seuil → verdict existe et est testé ; **rien ne relie le titre du livre à cette
surcharge**. Le seuil J1 est statique dans le seed (`packages/db/src/seed/molds.ts:167`), et
l'unique occurrence de la règle est un commentaire de test
(`packages/tribunal/src/tribunal.test.ts:374`).

**Correction minimale.** Au gel du plan, détecter les marqueurs de promesse de simplicité dans
`options.title` et écrire `threshold: 9` sur `J1-enfant`. **OUVERT.**

### DT-29 — Le banc d'essai n'automatise pas la boucle L.3, et ses vraies sorties n'entrent pas dans les fiches

Annexe 99 L.3. Un artefact refusé par J16 reste `validated: false` et le rapport le nomme : la
réécriture est un geste d'auteur, pas une passe silencieuse (D-026 §8, assumé). En revanche les
`ArtifactTest` archivent les vraies sorties et **rien ne les imprime dans la fiche fabriquée**,
alors que L.3 l'exige. **PARTIEL.**

### DT-30 — ~~Les runners OpenAI et Gemini du banc d'essai n'existent pas~~ — PAYÉ

docs/10 §5, livrable nommé du lot 10. À la vérification, `packages/tribunal/src/bench.ts:43` ne
définissait que `createClaudeRunner`.

**Payé pendant la rédaction de ce document** (escouade lot 10) :
`D:\Projets\Bookforge\packages\tribunal\src\runners.ts:98` (`createOpenAiRunner`), `:116`
(`createGeminiRunner`) et `:153` (`createBenchRunners`), avec le transport tiers dans
`packages/llm/src/third-party.ts` et la déclaration de périmètre dans
`packages/tribunal/src/disclosure.ts`. Le comportement « sans clés, les artefacts sont testés sur
Claude seul et le livre l'affiche honnêtement » — ce que docs/10 §5 autorise expressément — reste
la voie par défaut.

### DT-31 — Il n'existe aucun corpus d'étalonnage anglais

`D:\Projets\Bookforge\packages\cli\calibration\` ne contient que `exemple-clair.json` et
`exemple-dense.json`, tous deux français. `calibrate --lang en` est câblé et filtre par langue ; sans
texte anglais noté par un humain, il sort en 1 avec le format attendu. **OUVERT** — ce n'est pas du
code, ce sont des textes à fournir (docs/17 §6 point 2).

### DT-32 — A5 ne crée pas les `Asset` prévus

docs/11 §1.1. Les assets naissent **au rendu**, pas à la planification. Fonctionnellement
équivalent tant que le rendu suit ; à revoir si un écran doit afficher les visuels **prévus** avant
leur rendu. **À TRANCHER.**

### DT-33 — I1 s'exécute dès A5

La charte graphique est payée avant le Tribunal : un run qui meurt au jugement l'a payée pour rien.
Déplacer I1 après `CONTROLE-MARQUE` coûte un plan à re-vérifier. **OUVERT** (coût, pas
correction).

### DT-34 — Contenu A+ imagé, dépôt légal BnF, mentions de narration numérique

Le contenu A+ est livré en blocs de texte ; les images aux gabarits Amazon notées par J13 manquent.
Le dépôt légal BnF (obligation française pour tout livre imprimé, N.13) et les mentions de
narration numérique sont dans la checklist comme cases « à faire à la main »
(`packages/fabrication/src/kit/checklist.ts:399` et `406`) — c'est correct, mais rien n'est
automatisé. **OUVERT.**

### DT-35 — Pas de golden files PDF ni kit dédiés

docs/16 §1 les cite. Le PDF et le kit sont vérifiés par listes d'attendus structurels dans le Livre
d'Or ; des golden dédiés attendent la stabilisation du thème print. **OUVERT.**

---

## 3. Le Studio

### DT-36 — Les trois éditeurs de docs/14 §2 n'existent pas — **PARTIEL** depuis le 2026-08-08

**Le manuscrit est payé.** `packages/db/src/edition-manuelle.ts` crée une `ChapterVersion`
`producedBy: "user"`, chaîne le `diffFromId`, recalcule le `wordCount`, refuse pendant un run
`running` et remet `TRIBUNAL:chapitre:N` à `pending` avec `inputHash: null` — c'est la ligne
« édition manuelle pendant pause → re-jugement ciblé » de docs/06 §5, celle qui rendait cette
dette bloquante. La vue diff entre versions (`apps/studio/src/lib/diff.ts`) l'accompagne.

**Restent en lecture seule** : les prompts et le texte de 4e de couverture. Le texte d'origine
ci-dessous garde ses références de fichiers, qui restent exactes pour ces deux-là.

Manuscrit, couverture, prompts : les trois étaient en **lecture seule**, et le code le disait.

- `apps/studio/src/app/livre/[id]/prompts/page.tsx:21` — « L'ÉDITION des prompts est datée en
  D-032 » ; aucun formulaire, aucune action serveur.
- `apps/studio/src/app/livre/[id]/couverture/page.tsx:18` — « L'ÉDITION du texte de 4e reste datée
  en D-032 ».
- Manuscrit : aucune route d'édition ; la seule action serveur du livre est
  `apps/studio/src/app/livre/[id]/actions.ts:30` (`regenererChapitre` — une relance, pas une
  édition).

Tout le reste de docs/14 §2 est livré : lecture complète, scores des juges en marge, « régénérer
avec consigne », les deux vues de la couverture, la vignette 80 px, les zones de sécurité, le
code-barres, la 4e relue. **OUVERT** — et c'est la dette la plus visible pour l'utilisateur, parce
que docs/06 §5 promet « édition manuelle d'un chapitre pendant pause → re-jugement ciblé » : sans
éditeur, cette ligne du contrat est inatteignable (avec DT-18).

### DT-37 — `CoverDesign.layers` a trois lecteurs et aucune définition commune

Le champ porte deux formes depuis le lot 5 (le modèle de l'éditeur de docs/11 §3, et la composition
figée que la fabrication y écrit). Trois lectures divergentes coexistent aujourd'hui :

- le schéma partagé `packages/shared/src/schemas/fabrication.ts:255` (`coverLayersSchema`) ;
- un schéma **redéclaré localement** `apps/studio/src/lib/couverture.ts:35` (`compositionSchema`,
  qui n'importe que `zod`) ;
- un **cast brut non validé** côté worker, `apps/worker/src/fabrication.ts:189`
  (`(layers as { exports?: { ebookJpg?: unknown } })`).

Le Studio refuse ce qu'il ne reconnaît pas plutôt que d'inventer une couverture — c'est la bonne
parade locale. La règle du dépôt (« tout JSON lu ou écrit passe par son schéma miroir », leçon du
lot 8) n'est pas tenue ici. **Correction minimale** : faire consommer `coverLayersSchema` par le
Studio et par le worker. **OUVERT**, à faire avec DT-36.

### DT-38 — ~~Une alerte sur cinq de docs/18 §3~~ — PAYÉ le 2026-08-08

**Payée.** La décision de ce qu'il faut montrer vit dans `apps/studio/src/lib/alertes.ts`, pure
et testée ; `barre-systeme.tsx` ne fait plus que rendre. Les cinq alertes ont une surface, la
plus grave porte le bandeau et les autres sont listées dessous. Une mesure absente ne produit
jamais d'alerte — un « peut-être » affiché comme un problème est un problème inventé.

Reste ouvert et distinct : la **notification système** et le son (DT-40), que docs/18 §3 demande
à côté du bandeau.

**Ce qui manquait (texte d'origine).** docs/18 §3 exige un bandeau et une notification système sur : run en échec, arbitrage requis,
disque < 5 Go, sauvegarde en échec, session Claude expirée.
`apps/studio/src/components/barre-systeme.tsx` ne porte qu'une alerte réelle — « Base de données
injoignable » (lignes 16-22), qui n'est d'ailleurs pas dans la liste — et un badge neutre
« dernier run : `status` » (lignes 29-33). `apps/studio/src/lib/donnees.ts:362-392` **calcule**
`derniereSauvegarde` et ne l'affiche nulle part ; le commentaire (lignes 371-372) écarte
explicitement disque et docker (« les sondes coûteuses appartiennent à `bookforge doctor` ») — ce
qui est défendable pour le coût, mais laisse trois alertes sans porteur. **OUVERT.**

### DT-39 — Les `AppEvent` ne sont écrits que par les commandes

docs/06 §6 veut un événement par transition ; docs/18 §3 veut les niveaux `warn`/`error` répliqués
dans `AppEvent`. Écriture réelle : `apps/worker/src/commands.ts:192-205` et `237-238`, scope
`"commands"` **uniquement**. Aucune écriture dans `execute.ts` ni `drive.ts`. Les transitions
publient bien un événement Redis/WebSocket (`apps/worker/src/main.ts:163-179`,
`events.ts:44`) — donc la timeline vit — mais **sans trace en base** : l'écran Journal
(`apps/studio/src/app/journal/page.tsx`) ne voit qu'une fraction de ce qui s'est passé.

**Correction minimale.** Écrire un `AppEvent` de scope `"run"` au même endroit que le
`publisher.publish`. **PARTIEL.**

### DT-40 — Ni notification système ni son aux points de contrôle

docs/14 §2. Aucune occurrence de `Notification` ni d'`Audio` dans `apps/studio/src`. Demande une
permission navigateur et un réglage — livrable nommé du lot 10. **OUVERT.**

---

## 4. Robustesse, données, configuration

### DT-41 — L'archive de `assets/` et `exports/` n'est pas incrémentale

docs/18 §2 dit « archive incrémentale », docs/04 §4 « copie incrémentale ».
`packages/db/src/backup.ts:543-560` produit **un tar complet par répertoire et par sauvegarde**
(`exec("tar", ["-cf", …])`, sans `--listed-incremental`). Les empreintes SHA-256 du manifeste
(`:577`) servent à la vérification d'intégrité, pas à la déduplication.

**Impact réel** : avec la rotation 7/4/6, jusqu'à 17 copies intégrales des assets cohabitent —
premier poste de remplissage du disque (RUNBOOK §4.10). Écart **assumé** (D-020 §2) :
`--listed-incremental` est une extension GNU absente de bsdtar, et le code dit désormais ce qu'il
fait au lieu de l'inverse.

**Correction minimale.** Magasin d'objets `backups/objects/` indexé par SHA-256, le manifeste ne
portant plus que des références — les empreintes nécessaires existent déjà. **OUVERT.**

### DT-42 — Le seed est purement additif : une clé retirée du dépôt survit en base

`packages/db/src/seed.ts:199-204` et `packages/db/src/seed/prompts.ts:658` calculent des
`orphanKeys` — mais dans le sens **inverse** : les clés présentes sur disque et non déclarées.
Aucun `findMany` sur `Judge`/`Mold` ne cherche l'inverse ; il n'y a que des `upsert` (`:227`).
Conséquence : un juge renommé ou retiré continue de siéger.

**Correction minimale, telle que D-020 §7 la prescrit** : après les upserts, un `findMany` sur
`Mold`/`Judge`/`Persona` et un **avertissement** sur chaque clé absente des seeds — jamais une
suppression automatique : effacer des lignes référencées serait pire que le mal. **OUVERT.**

### DT-43 — Aucune contrainte `CHECK` sur `status` et `kind`

Ce sont des `String` libres. `"Running"` (majuscule) échappe à l'index unique partiel du verrou de
run et donne **un run actif invisible**. Aucun `CHECK` dans les six migrations de
`packages/db/prisma/migrations/` ; le seul garde-fou SQL est l'index unique partiel
(`20260726231000_run_actif_unique_par_livre/migration.sql:16`), et son alignement sur
`ACTIVE_RUN_STATUSES` n'est vérifié qu'**en test** (`packages/db/src/schema-coherence.test.ts:229-235`).

**Correction minimale.** Une migration `ALTER TABLE "PipelineRun" ADD CONSTRAINT … CHECK (status IN
(…))`, générée depuis `RUN_STATUSES`. **OUVERT.**

### DT-44 — `jsonValueSchema` déborde la pile

`packages/shared/src/schemas/common.ts:122-131` : `z.lazy` récursif sans compteur de profondeur ;
`RangeError` vers 3 200 niveaux. Atteignable par un JSON Schema externe. **OUVERT.**

### DT-45 — Aucune annulation n'est propagée au transport

`packages/llm/src/retry.ts:94-109` : `withTimeout` fait un `Promise.race` et rejette — **il
n'interrompt rien**. Aucun `interrupt(`, aucun `AbortController` dans `packages/llm/src/`. La
session Claude continue donc de **consommer du quota** pendant que le pipeline considère l'appel
perdu. Le SDK expose `interrupt()` sur l'objet `Query`.

**Correction minimale.** Passer un `AbortSignal` à `transport.send` et appeler `query.interrupt()`
dans le `finally`. **OUVERT** — dette de zone quota, donc TDD obligatoire (CLAUDE.md).

### DT-46 — `disallowedTools` est une denylist, donc une liste à tenir

D-021 §2. Sous `bypassPermissions`, les outils **non listés** sont auto-approuvés : la sûreté repose
sur quatorze noms explicites plus `settingSources: []`. Toute primitive ajoutée par une version
ultérieure du SDK sera autorisée par défaut. docs/19 R2 prévoit déjà une réévaluation à chaque
montée de version ; **elle vaut désormais aussi pour la surface d'outils**. **À TRANCHER** — ce
n'est pas un bug, c'est une obligation d'entretien à inscrire dans la procédure de mise à jour.

### DT-47 — La toute première édition (fr, 1.0) naît sans `campaignCode`

docs/15 §2 bis : « chaque `Edition` naît avec le sien ». `apps/worker/src/run.ts:137-143` crée la
1.0 sans code. Le manque est comblé **après coup**, à deux endroits :
`apps/worker/src/commands.ts:601` (`assignerCodeCampagne`) et le filet périodique
`apps/worker/src/editions.ts:197-216` (`rattraperLesCodesDeCampagne`). Reste ouvert pour tout
appelant direct de `launchRun` — tests et `tests/livre-dor/*.ts`.

**Correction minimale.** Réserver le code dans la transaction de `run.ts:137`. **PARTIEL.**

### DT-48 — Un plan `translate-sync` multi-langues retombe silencieusement sur `fr`

La langue visée est **déduite du plan** (`apps/worker/src/editions.ts:666-682`), aucun appelant ne
la passe explicitement. Si le plan porte deux locales, `langueTraduiteDuPlan` rend `undefined`
(`:681`) et l'édition retombe sur `fr` (`:480`) — c'est-à-dire exactement le défaut que le lot 9 a
corrigé, un cran plus loin.

**Correction minimale.** Lever plutôt que retomber sur `fr` quand `locales.size > 1` et
`kind === "translate-sync"`. **OUVERT.**

### DT-49 — Le réveil de quota marque `running` avant d'avoir enfilé

Si Redis est indisponible à l'instant précis de la reprise, le run reste `running` sans job, et le
battement ne le reverra plus. Non revérifié ligne à ligne dans cette passe : le point vient de
D-033 et n'apparaît pas dans les corrections de D-034 ni de D-035. Le contournement utilisateur est
au RUNBOOK §4.2. **OUVERT — à revérifier.**

### DT-50 — ~~Les bases de test `bookforge_test_w<N>` ne sont jamais purgées~~ — PAYÉ le 2026-08-12

**Payée, et le diagnostic d'origine était faux.** « Sans effet fonctionnel ; elles
s'accumulent dans le conteneur PostgreSQL » : l'effet fonctionnel existait. L'état d'une
exécution survivait à la suivante, et tout test interrogeant la base autrement que par une
clé de son propre run devenait dépendant de l'histoire de la machine — trois défaillances
intermittentes le 2026-08-12, dont une qui a fait accuser à tort un correctif sans rapport
(D-077).

`purgeTestDatabases` (`packages/db/src/testing.ts`) vide toutes les bases de la suite
courante, appelée par `vitest.global-setup.ts` une fois par invocation de Vitest, avant tout
travailleur. La portée s'arrête à la suite : le Livre d'Or ne touche pas aux bases de la
suite principale, et réciproquement — vérifié dans les deux sens.

Reste vrai de l'énoncé d'origine : les bases sont VIDÉES, pas supprimées. Elles s'accumulent
toujours, à huit bases vides près — le prix de ne pas repayer une migration complète au
démarrage de chaque exécution.

### DT-51 — `siteBaseUrl` vit hors de `configSchema`, avec un domaine en dur

`packages/shared/src/config.ts:26-92` : `configSchema` est `strict()` et n'a pas le champ. Le
worker lit l'environnement avec un défaut codé en dur —
`apps/worker/src/fabrication.ts:989-994` (`SITE_PAR_DEFAUT = "https://axion-ia.com"`,
`process.env["BOOKFORGE_SITE_BASE_URL"]`), utilisé ligne 1055. Le commentaire (`:987`) admet la
dette.

**Correction minimale.** `siteBaseUrl: z.string().url().default("https://axion-ia.com")` dans
`configSchema`, lu par `getRuntime().config`. **OUVERT.**

### DT-52 — `paths.ts` n'a pas de `webPackage()`

docs/02 §4 : « les chemins absolus ne sont JAMAIS en dur dans le code : tout passe par
`packages/shared/paths.ts` ». `packages/shared/src/paths.ts:121` et `152-154` n'exposent que
`kdpKit()` ; le chemin du paquet web est composé à la main ailleurs —
`apps/worker/src/fabrication.ts:1053` (`join(getPaths().bookExports(…), "paquet-web")`). **OUVERT.**

### DT-53 — Les documents du kit anglais sont rédigés en prose française

Signalé en D-035. Non revérifié dans cette passe. **OUVERT — à revérifier.**

### DT-61 — Trois variables de `.env.example` ne sont lues par personne

`D:\Projets\Bookforge\.env.example` documente `BOOKFORGE_LLM_MODE`, `STUDIO_PORT` et `WS_PORT`.
**Aucune des trois n'est lue.** Le mode de la passerelle vient de `config.json → llm.mode`
(`packages/shared/src/config.ts:80-87`, lu par `doctor.ts:534`) ; les ports sont des constantes
(`packages/shared/src/constants.ts:11-16`), codées en dur dans les scripts du studio
(`apps/studio/package.json:7,9`) et dans le client WebSocket
(`apps/studio/src/components/timeline.tsx:26,35`).

**Pourquoi ce n'est pas cosmétique.** docs/03 §4 pose que `.env.example` documente tout. Un
utilisateur qui pose `BOOKFORGE_LLM_MODE="claude-max"` pour lancer un vrai livre restera en mock
sans le moindre message, et croira avoir consommé du quota. Un utilisateur qui change `STUDIO_PORT`
pour éviter un conflit verra le studio démarrer sur 4780 quand même.

**Correction minimale.** Soit retirer les trois lignes du modèle et renvoyer à `config.json`, soit
les faire lire (`STUDIO_PORT`/`WS_PORT` demanderaient de propager la constante jusqu'au client
WebSocket). Le retrait est plus honnête et coûte trois lignes. **OUVERT.**

### DT-62 — `--no-color` est annoncé dans l'aide et n'est pas câblé

`packages/cli/src/index.ts:86` l'annonce ; aucun code ne le lit. Les couleurs dépendent uniquement
de `NO_COLOR`, `FORCE_COLOR` et de la détection de TTY
(`packages/cli/src/lib/render.ts:29-33`). **Correction minimale** : lire le drapeau, ou retirer la
ligne d'aide. Le RUNBOOK documente `NO_COLOR=1` en attendant. **OUVERT.**

### DT-63 — Le README donne une commande de migration qui ne fonctionne pas

`D:\Projets\Bookforge\README.md:43` indique `pnpm prisma migrate deploy` depuis la racine. `prisma`
est une devDependency de `packages/db` et **n'est pas dans le `node_modules/.bin` de la racine**
avec l'arborescence isolée de pnpm — c'est exactement la cause qui avait fait déclarer 32 tests
d'intégration « ignorés » sur une machine où PostgreSQL tournait parfaitement (D-019 §2).

Les commandes réelles sont `pnpm --filter @bookforge/db run migrate:deploy`, `… run seed`,
`… run migrate:reset`, `… run studio` (`packages/db/package.json:22-32`). **OUVERT** — une ligne de
README. Le RUNBOOK §4.12 porte déjà la bonne forme.

---

## 5. La vérification elle-même

Ces quatre points ne concernent pas le produit mais ce qui prouve le produit. Ils sont les plus
dangereux du registre : un contrôle qui ne contrôle pas donne la confiance sans la mériter.

### DT-54 — Les seuils de couverture ne sont pas armés

docs/16 §2 : 80 % sur `packages/*`, 100 % sur la machine à états, le parseur pivot, le linter de
prompts et les calculs KDP. D-007 place l'armement au lot 10. `D:\Projets\Bookforge\vitest.config.ts:45-58`
porte un bloc `coverage` **sans aucun `thresholds`** : le rapport est produit (`scripts/gate.mjs:67`)
et ne bloque rien.

D-027 avait déjà nommé le piège : le global mesuré était de 78,3 % contre 80 % visés, et
`apps/worker` n'est couvert que par le Livre d'Or, hors mesure de la suite principale. **Armer les
seuils sans traiter cela armerait une illusion.**

**Correction minimale.** Inclure la configuration du Livre d'Or dans la mesure (ou écrire des tests
d'intégration dédiés aux exécuteurs du Tribunal), puis poser
`thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 }` et les seuils à 100 % sur
les quatre cibles nommées. **OUVERT.**

### DT-55 — Le budget de dix minutes du gate n'est pas imposé

docs/16 §3 : « elle doit rester < 10 min ». `D:\Projets\Bookforge\scripts\gate.mjs:16` définit
`BUDGET_MS = 10 * 60 * 1000`, mais les lignes 215-219 se contentent d'imprimer « budget dépassé »
en rouge : **le script sort à zéro**. Les seuls `exit(1)` sont lignes 197 et 225 (étape en échec,
ou toutes les étapes indisponibles). Un gate de vingt-cinq minutes affiche « GATE VERT ».

Le dépassement est déjà constaté : **610 s au lot 9**, pour un plafond de 600. D-035 en fait un
critère de sortie du lot 10 — « à traiter là, pas en rognant sur les tests ».

**Correction minimale.** `process.exit(1)` sur `totalMs > BUDGET_MS` à `gate.mjs:219`, **après**
avoir ramené la durée sous le plafond. **OUVERT.**

### DT-56 — Quatre fichiers n'ont jamais subi de passe adversariale

`packages/cli/src/commands/up.ts`, `packages/cli/src/lib/render.ts`,
`packages/cli/src/lib/repo.ts`, `scripts/install-tools.mjs` : ils ont leurs tests de lot, jamais un
Casseur. `reviews/lot-0.md` renvoyait explicitement cette passe à l'audit final du lot 10.

Ce registre en apporte la preuve *a contrario* : **DT-02, DT-03 et DT-04 vivent tous les trois dans
`up.ts`**, et aucun test ne les voyait. **OUVERT.**

### DT-57 — Les dix-huit constats mineurs du lot 3 n'ont pas de statut

`reviews/lot-3.md` déclare « tous les critiques et tous les importants sont corrigés » et ne dit
rien des dix-huit mineurs. Ils ne sont ni listés ailleurs ni marqués corrigés. **OUVERT** — à
reprendre en relisant le rapport, ou à déclarer clos explicitement.

---

## 6. Écarts assumés : à trancher, pas à corriger

### DT-58 — « Chiffrement pratique des secrets » : dire ce qu'on fait, ou le faire

docs/17 §4 nomme le « chiffrement pratique des secrets » au lot 10.
`packages/shared/src/config.ts` répond par un raisonnement : le document ne demande ni coffre-fort
ni chiffrement au repos, et docs/18 §1 ne demande effectivement rien de plus que « chmod 600,
chargée en mémoire au démarrage, JAMAIS en base, jamais dans les logs ». Aucun `createCipheriv`
dans le dépôt.

**Ce que le lot 10 a livré pendant la rédaction de ce document** va dans le sens de cette lecture,
et la rend défendable : une commande `bookforge secrets` / `secrets set <nom>`
(`packages/cli/src/commands/secrets.ts`) dont **la valeur ne passe jamais par la ligne de
commande** — elle se lit sur stdin, donc elle ne part pas dans l'historique du shell, qui était le
vrai trou — et un nouveau contrôle du doctor, `secrets-fichiers`
(`packages/cli/src/commands/doctor.ts:716`), qui vérifie les permissions de **chaque clé** et plus
seulement du dossier : un dossier en 0700 contenant un `openai.key` en 0644 donnait un tableau
tout vert.

**Ce qui reste à trancher**, et qui n'est pas du code : inscrire formellement dans `DECISIONS.md`
que « chiffrement pratique » se lit ainsi, plutôt que de le laisser reposer sur un commentaire de
source. Note d'exploitation qui pèse dans la balance : le contrôle POSIX est **`skip` sous
Windows** — la machine cible n'est donc couverte par aucune vérification de permissions, et c'est
là que DPAPI ou `safeStorage` apporteraient quelque chose de réel. **À TRANCHER.**

### DT-59 — Les comparables de S3 comme références de jugement : une décision de droits

Annexe 99 D.2 veut que les meilleurs comparables du marché servent de référence au jugement
comparatif. Aujourd'hui il se limite aux `sampleTexts` du persona (N.7, tenu). Utiliser des extraits
d'ouvrages du marché n'est pas « autorisé » par défaut. **À TRANCHER avec Will avant toute
production en série.**

### DT-60 — `doctor` ne regarde pas l'état des migrations

docs/02 §5 dit « vérifie TOUT » et énumère docker, binaires, session Claude, disque, base joignable
— les migrations n'y sont pas nommées, donc ce n'est pas un écart formel. Mais une base joignable
**et en retard d'une migration** passe au vert, et l'erreur ne se manifeste qu'au premier run.

**Correction minimale.** Une ligne de plus : comparer les migrations appliquées au contenu de
`packages/db/prisma/migrations/`. **À TRANCHER** (une ligne de doctor contre une ligne de RUNBOOK —
aujourd'hui c'est le RUNBOOK §4.12 qui porte la charge).

---

## 7. Dettes vérifiées et DÉJÀ PAYÉES

Treize lignes qui figurent encore dans `DECISIONS.md` ou dans un rapport de `reviews/` et qui ne
sont plus vraies. Elles sont conservées barrées, avec leur preuve : la prochaine relecture n'aura
pas à les rouvrir.

1. ~~**Deux fichiers du dépôt encodés en UTF-16**~~ (D-033) — `apps/worker/src/persist.ts` et
   `packages/fabrication/src/kit/kdp-kit.ts` commencent tous deux par `2F 2A 2A 0A` : UTF-8 sans
   BOM, fins de ligne LF. Converti.
2. ~~**`translate-sync` supersède l'édition FRANÇAISE publiée**~~ (D-033) — la locale est déduite du
   plan (`apps/worker/src/editions.ts:666-682`, y compris pour un `translate-sync` ciblé sans `T1`)
   et `supersederLesPrecedentes` filtre sur `language` (`:596-608`). Angle mort résiduel : DT-48.
3. ~~**Traversée de chemin par `fileName` dans le kit KDP**~~ (D-033) — double barrière : refus à la
   frontière zod (`packages/fabrication/src/kit/kdp-kit.ts:153`) et `assertSafeSegment` +
   `assertInsideRoot` à l'écriture (`packages/fabrication/src/kit/dossier.ts:36-54`).
4. ~~**`CommandQueue` sans `startedAt` ni bail**~~ (D-033, D-034) — colonne
   `packages/db/prisma/schema.prisma:525` ; prise `apps/worker/src/commands.ts:112` ; reprise au
   bail de cinq minutes `commands.ts:182-184`.
5. ~~**Le worker n'appelle NI `writeKdpKit` NI `writeWebPackage`**~~ (D-034, « le défaut le plus
   coûteux du registre ») — `apps/worker/src/fabrication.ts:940` et `:1052`.
6. ~~**`INCOMPLET.md` et les fichiers périmés ne sont jamais retirés d'un kit régénéré**~~ (D-033) —
   `purgerFichiersGeres` appelé à `packages/fabrication/src/kit/kdp-kit.ts:624`, après le
   recoupement des prix et avant la première écriture.
7. ~~**L'ASIN, l'URL Amazon et l'ISBN ne sont pas repris par l'édition suivante**~~ (D-033) —
   `apps/worker/src/editions.ts:552-554` les reporte, et le commentaire (`:540-551`) explique
   pourquoi `campaignCode`, `publishedAt` et `webPublishedAt`, eux, ne se reportent **jamais**.
8. ~~**Un run de mise à jour échoué laisse l'édition précédente `superseded`**~~ (D-033) — la
   bascule a lieu à la **validation**, plus au lancement (D-034 §1).
9. ~~**Les éditions de langue traduite naissent sans `campaignCode`**~~ (D-033) — posé à la
   naissance, plus le filet `rattraperLesCodesDeCampagne`
   (`apps/worker/src/editions.ts:197-216`). Reste DT-47 pour la toute première édition.
10. ~~**`CommandQueue` est inerte, personne ne la lit**~~ (D-025, D-032) — consommateur complet dans
    `apps/worker/src/commands.ts`, avec prise atomique et reprise au bail.
11. ~~**`rearmerLesPausesQuota` n'est appelé par personne**~~ (relecture du lot 9) — branché, et
    verrouillé par un test de câblage vérifié par mutation.
12. ~~**Le doctor vérifie encore `mmdc`**~~ (D-029) — retiré d'`EXTERNAL_BINARIES`
    (`packages/shared/src/constants.ts`, commentaire explicite) : les schémas Mermaid passent par le
    Chromium de Playwright, et orienter l'utilisateur vers un binaire que rien n'appelle serait un
    faux diagnostic.
13. ~~**`update-visuals` ignore `figKeys` — trois ciblages non tenus**~~ (D-034) — deux des trois
    sont tenus : `translate-sync` cible les chapitres modifiés, et la correspondance figure → étape
    est **construite** (D-035 §2). Le troisième (`refresh-facts`) est requalifié en DT-08, et le
    branchement de `figKeys` reste DT-10. **Partiellement payé** — la seule ligne de cette section
    qui ne se referme pas entièrement.

---

## 8. Les TODO du code

`TODO`, `FIXME`, `XXX`, `HACK` ont été cherchés dans l'ensemble du dépôt (hors `node_modules`,
`coverage`, `.turbo`, `test-results`, `.tools`), en insensible à la casse.

**Aucun marqueur orphelin.** Les quatre occurrences sont des faux positifs, vérifiés un par un :

| Occurrence | Nature |
| ---------- | ------ |
| `docs/17-PLAYBOOK-AUTOPILOT.md:59` | le mot « TODO » dans l'énoncé du lot 10 lui-même — c'est la consigne, pas une dette |
| `apps/studio/src/app/livre/[id]/editions/publication.tsx:61` | `placeholder="B0XXXXXXXX"` — le gabarit d'un ASIN dans le champ de saisie |
| `packages/shared/src/schemas/fabrication.test.ts:522` | `"B0XXXXXXX"` — un ASIN volontairement trop court, dans un test de rejet |
| `pnpm-lock.yaml:2630` | une empreinte base64 contenant `XXX` |

Deux formulations proches ont été vérifiées et écartées :

- `packages/cli/src/lib/render.ts:87` — `"  À FAIRE"` est l'**intitulé de colonne** du tableau du
  doctor (la colonne « comment réparer »), pas un marqueur.
- `packages/prompts/src/catalogue.ts:136` — `missingTemplates()` est décrite comme « le reste à
  faire, dit franchement ». C'est une **fonction de contrôle** qui compare les clés déclarées aux
  gabarits présents sur disque ; elle rend une liste vide, et le test de comptage des 57 échouerait
  si ce n'était pas le cas.

Les commentaires du dépôt qui datent une dette (« lot 10 », « D-030 », « NON EXÉCUTÉ ») ne sont pas
des TODO : ce sont des renvois vers `DECISIONS.md`. Chacun de ceux qui portaient une dette encore
ouverte est repris dans les sections 1 à 6 ci-dessus.

---

## 9. Ce qui n'est PAS dans ce registre

Par honnêteté sur son périmètre.

- **Les décisions de conception assumées** ne sont pas des dettes : Paged.js plutôt que Chromium
  seul, `psql --single-transaction`, la rétention par jours plutôt que par fichiers, le refus des
  jaquettes web « tout ou rien », l'estimation de pages recalibrée, la marge de sécurité à 0,25″.
  Elles sont dans `DECISIONS.md` et n'ont pas à en sortir.
- **Les modules V1.1** (audio, TTS, ffmpeg, J12) : hors périmètre V1, pas en retard.
- **Ce qui appartient à axion-ia.com** : la route `/r/<code>`, la résolution de `?d=` et `?f=`, le
  comptage des scans, le tableau de bord de pilotage, la page produit. Autre dépôt, autre chantier,
  avec ses propres obligations RGPD (D-013, D-014, D-017). DT-01 s'arrête à la moitié qui vit ici.
- **Les dettes que trois escouades sont en train de payer** pendant que ce document s'écrit. Ce
  registre est daté ; il n'est pas éternel.

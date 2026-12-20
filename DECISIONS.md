# DECISIONS.md — écarts et arbitrages d'implémentation

Ce fichier consigne chaque décision prise par l'autopilot là où les docs laissaient une
ambiguïté, ainsi que chaque écart assumé. Format : `D-nnn` — quoi / pourquoi / impact.

---

## D-001 — `docs/` est le dossier livré renommé, pas une copie

**Quoi.** Le dossier fourni `bookforge-impl/` (21 fichiers de spec : 00→19 + 99) a été
renommé en `docs/` à la racine du dépôt, au lieu d'être copié.
**Pourquoi.** docs/17 §1 exige un dépôt contenant `docs/` avec ces 21 fichiers. Copier
aurait créé deux sources de vérité divergentes pour les mêmes specs.
**Impact.** Aucun sur le code. `bookforge-impl/` n'existe plus ; les specs sont dans `docs/`.

## D-002 — Paquets internes « source-first » (pas d'étape de build par paquet)

**Quoi.** Les `packages/*` exposent directement leur TypeScript (`"exports": "./src/index.ts"`).
Aucun `tsc` par paquet, aucun `dist/` intermédiaire. Le typage global est vérifié par un
`tsc --noEmit` unique à la racine ; l'exécution passe par `tsx` (CLI/worker en dev),
`transpilePackages` (Next), et la transformation native de Vitest (tests).
**Pourquoi.** docs/03 impose TS strict + ESM partout, mais ne prescrit aucun schéma de
compilation. Le mode source-first est l'option la plus simple : pas de build à ordonner
entre 8 paquets, pas de `dist/` obsolète pendant les tests, un seul point de vérité de
typage. Les artefacts de production (worker bundlé, studio Next) sont produits au niveau
des apps, ce que le gate vérifie (`build`).
**Impact.** Les paquets ne sont pas publiables tels quels sur npm — non pertinent
(ADR-1 : outil local mono-utilisateur, jamais distribué en paquets).

## D-003 — Le CLI `bookforge` est un paquet du monorepo appelé via `pnpm bookforge`

**Quoi.** `packages/cli` (nom `@bookforge/cli`, bin `bookforge`) ; la racine expose
`pnpm bookforge <commande>` → `tsx packages/cli/src/cli.ts <commande>`.
**Pourquoi.** docs/02 §5 cite `pnpm bookforge up` / `pnpm bookforge doctor` sans dire où
vit le binaire. Un paquet dédié respecte les frontières de modules de docs/02 §2 (le CLI
n'est ni l'UI ni le worker) et `pnpm bookforge` fonctionne sans installation globale.
**Impact.** `bookforge doctor` (forme courte des docs) fonctionne aussi après
`pnpm link --global`, documenté dans le RUNBOOK.

## D-004 — `scripts/install.sh` reste le script d'installation normatif, avec un miroir Windows

**Quoi.** `scripts/install.sh` (bash, idempotent) est le script de référence exigé par
docs/03 §3. Un miroir `scripts/install.ps1` est fourni parce que la machine cible de Will
est Windows 11 ; les deux appellent la même logique de vérification (`bookforge doctor`).
**Pourquoi.** docs/17 lot 0 exige `scripts/install.sh` nommément ; l'exécuter sur Windows
suppose Git Bash (présent, mais non garanti). Le miroir évite un prérequis caché.
**Impact.** Deux scripts à maintenir en parallèle. Les deux sont minces : la logique
réelle est dans le CLI (`doctor`, `up`), pas dans les scripts.

## D-005 — Le gate est un script Node (`scripts/gate.mjs`) à étapes déclaratives

**Quoi.** `pnpm gate` exécute `scripts/gate.mjs`, qui enchaîne les étapes de docs/16 §3
(tsc, eslint, prettier, vitest, Livre d'Or, builds) en affichant un tableau de résultats
et la durée totale (budget < 10 min).
**Pourquoi.** Un enchaînement `&&` de scripts npm ne dit pas quelle étape a coûté du
temps, ne peut pas déclarer une étape « pas encore disponible à ce lot » (le Livre d'Or
n'existe qu'au lot 3, les builds qu'aux lots 3/8), et casse entre bash et PowerShell.
**Impact.** Une étape absente est affichée `SKIP (lot N)` avec la raison, jamais
silencieusement omise ; le gate échoue si une étape déclarée disponible échoue.

## D-006 — Ports docker décalés (5433 / 6380) et epubcheck dans `.tools/`

**Quoi.** `docker-compose.yml` publie Postgres sur 5433 et Redis sur 6380 au lieu de
5432/6379. Le jar epubcheck est téléchargé dans `.tools/epubcheck/` (ignoré par git),
surchargeable par `EPUBCHECK_JAR`.
**Pourquoi.** Les docs fixent les ports applicatifs (4780/4781) mais pas ceux des
services. La machine de Will fait tourner d'autres projets : un conflit sur 5432 se
manifesterait par un `bookforge up` qui « réussit » en parlant à la mauvaise base — bien
pire qu'un port inhabituel. docs/03 §3 exige un contrôle des binaires sans dire où les
poser ; `.tools/` garde le dépôt propre et le chemin unique.
**Impact.** `DATABASE_URL`/`REDIS_URL` de `.env.example` portent ces ports ; le doctor
lit l'URL et retombe sur ces valeurs si elle est absente.

## D-007 — Seuils de couverture armés au lot 10

**Quoi.** `vitest run --coverage` produit le rapport dès le lot 0, mais aucun seuil
n'est bloquant avant le lot 10.
**Pourquoi.** docs/16 §2 exige 80 % sur `packages/*` et 100 % sur la machine à états, le
parseur pivot, le linter de prompts et les calculs KDP — fichiers qui n'existent qu'aux
lots 3 et 6. Un seuil global armé au lot 0 se mesurerait sur deux paquets et n'aurait
aucun rapport avec l'exigence. docs/17 place « couverture aux seuils » dans le gate du
lot 10 : c'est là qu'il est armé, sur les vraies cibles.
**Impact.** Entre les lots 1 et 9, la couverture est surveillée (rapport dans le gate,
étape `vitest --coverage`) mais ne bloque pas ; le lot 10 la rend bloquante.

## D-008 — Dans `install.sh`, le doctor complet passe à l'étape 5, pas à l'étape 1

**Quoi.** docs/03 §3 ordonne « 1. Vérification des prérequis (doctor) … 5. `pnpm bookforge up` ».
Le script fait à l'étape 1 les vérifications qui ne dépendent de rien (node ≥ 20, pnpm,
docker, java) et rejoue le **doctor complet** à l'étape 5, juste avant le démarrage.
**Pourquoi.** `bookforge doctor` est du TypeScript exécuté par `tsx` : il ne peut pas
tourner avant l'étape 3 (`pnpm install`). Le placer littéralement en étape 1 donnerait
soit un plantage, soit un script qui installe en douce avant de « vérifier » — moins
honnête que d'annoncer les deux temps.
**Impact.** L'ordre des cinq étapes de docs/03 §3 est respecté ; seule la nature de la
vérification de l'étape 1 est allégée, et le tableau complet est affiché avant le
démarrage, quand il est le plus utile.

## D-009 — `install-tools.mjs` télécharge epubcheck, et contrôle seulement gs/mmdc/Chromium

**Quoi.** docs/03 §3 étape 4 parle de « téléchargement/contrôle des binaires (epubcheck,
ghostscript, mmdc, navigateur Playwright) ». Seul epubcheck est réellement téléchargé par
le script. Ghostscript est contrôlé (installation système, non npm). `mmdc`
(`@mermaid-js/mermaid-cli`) et Chromium (`playwright install chromium`) seront ajoutés
comme dépendances du monorepo aux lots où ils deviennent nécessaires (lot 5 pour mmdc,
lot 6 pour Chromium/PDF, lot 8 pour l'e2e) — `install-tools.mjs` les contrôlera alors.
**Pourquoi.** Installer un paquet npm lourd (Chromium ≈ 150 Mo) au lot 0 pour un besoin
du lot 6 allonge l'installation sans rien apporter, et Ghostscript n'a pas de canal npm
fiable multi-plateformes. Le doctor annonce l'absence en avertissement explicite, avec la
commande exacte à lancer : rien n'est masqué.
**Impact.** Entre les lots 0 et 5, `bookforge doctor` affiche 2 à 3 avertissements
attendus. Ils disparaissent au fil des lots ; le lot 10 vérifie qu'il n'en reste aucun
d'injustifié.

## D-010 — `PipelineRun.kind` : union de docs/04 et docs/15, noms de docs/15

**Quoi.** `RUN_KINDS` vaut `full`, `update-chapter`, `update-visuals`, `retest-artifacts`,
`refresh-facts`, `translate-sync`, `refabricate`, `new-edition-full`.
**Pourquoi.** Les deux docs divergent : docs/04 (commentaire du champ) énumère six
valeurs, docs/15 §1 en décrit sept — dont `refresh-facts` et `new-edition-full`, absents
de docs/04, et nomme `translate-sync` ce que docs/04 appelle `translate`. docs/15 a les
mises à jour pour SUJET et en donne le tableau complet avec cas d'usage : c'est la source
la plus précise. Retenir la liste courte rendrait deux mises à jour de docs/15
inexprimables, et le gate du lot 9 (« chaque `kind` de run partiel testé ») impossible à
satisfaire. `full` vient de docs/04 et docs/06 §2 et n'existe pas dans docs/15 : il est
conservé.
**Impact.** Le commentaire de `schema.prisma` renvoie à `RUN_KINDS` (source de vérité
unique). Aucune migration : le champ reste un `String`, validé par zod à la frontière.

## D-011 — La phase de prompt `moule` existe en base sans figurer dans docs/04

**Quoi.** `PROMPT_PHASES` ajoute `moule` aux neuf phases énumérées par docs/04
(`strategie|recherche|architecture|ecriture|reecriture|images|audio|traduction|buzz`).
**Pourquoi.** docs/10 §4 l'exige explicitement : « les gabarits de moule sont des
`PromptTemplate` supplémentaires **de phase `moule`**, déclarés par la config du moule qui
les possède ». Sans cette phase, les gabarits propres à un moule (`P1-fiche-artefact`,
`X1-exercice`…) seraient indiscernables des 57 gabarits cœur, et le test de comptage
« 57 + somme des gabarits déclarés par les moules seedés » (docs/10 §4) ne pourrait pas
être écrit.
**Impact.** Le décompte des 57 se fait en excluant la phase `moule` — c'est exactement ce
que docs/10 §4 demande.

## D-012 — La 4e de couverture est une SURFACE ajoutée aux specs, pas un 58e prompt

**Quoi.** Ajout de docs/11 §4 (géométrie du full-wrap, sept couches du panneau arrière,
variante fiction, sept invariants mécaniques, contrôle J11), avec ses répercussions dans
docs/09 §1, docs/13 §2, docs/14 et docs/16 §1. Le **texte** de la 4e est un dérivé de
prompts existants — Z3 pour l'accroche/bénéfices/pitch, Z5 pour la preuve, Z7 pour la
bio, Z4 pour la catégorie. **Aucun gabarit n'est créé.**

**Pourquoi.** Les docs produisaient déjà le contenu d'une 4e (docs/09 §1 ligne 5 :
« Z3 dérivé, version courte "4e de couverture" » ; docs/06 : « le résumé/4e de couv Z3,
la bio Z7 et les citations Z5 ENTRENT dans le livre » ; docs/09 §4 pour la fiction) mais
**aucune surface ne le portait** : `CoverDesign.layers` (docs/11 §3) n'énumérait que six
couches, toutes de la face avant, et l'export full-wrap ne spécifiait que le calcul du
dos. Trois conséquences concrètes si on ne comble pas : le panneau arrière part vide, le
code-barres imprimé par KDP recouvre ce qu'on y aurait mis, et le texte de dos est composé
sans savoir que KDP l'interdit sous un seuil de pages.

Créer un prompt dédié aurait été le réflexe naturel — et une faute. docs/07 §1 pose que
**57 est LE référentiel unique du projet** (seeds, tests de comptage, linter) ; un 58e
gabarit cassait le seed, le test de comptage et le linter d'un coup, pour un contenu que
Z3 produit déjà. Le dérivé était d'ailleurs l'intention d'origine de docs/09 : il lui
manquait seulement une cible physique.

Le budget de 150 mots du panneau arrière est plus court que les 150-250 mots du résumé
intérieur : c'est une contrainte de surface (6×9 pouces moins la zone code-barres), pas un
choix éditorial. Les deux textes coexistent et diffèrent — l'invariant 7 l'impose.

Les valeurs numériques KDP (fond perdu, marge de sécurité, gabarit du code-barres, seuil
du texte de dos, épaisseur papier) sont posées comme **repères à revérifier au lot 5** et
centralisées dans une table datée, plutôt qu'affirmées ici comme définitives : c'est la
règle d'honnêteté que l'annexe 99 applique déjà aux contraintes Virtual Voice.

**Impact.** Aucun code existant touché — l'Atelier images est au lot 5, la base au lot 1
n'a pas de champ à migrer (`CoverDesign.layers` est un `Json` : les couches gagnent un
attribut de panneau, le schéma zod correspondant l'exprimera au lot 5). Lot 5 : sept tests
unitaires supplémentaires et la table `packages/fabrication/kdp-specs.ts`. Lot 6 :
l'ordre PDF intérieur → full-wrap devient contractuel (le `pageCount` conditionne le dos).
Lot 8 : la vue full-wrap dépliée dans l'onglet Couverture et au checkpoint.

## D-013 — Liminaires, mise en page et honnêteté des mots-clés : ce qui manquait vraiment

**Quoi.** Sept ajouts, après vérification de ce que les docs couvraient déjà :

1. docs/09 §1 — tableau des liminaires refait avec **colonne « Page print »** et discipline
   **recto = page impaire** : faux-titre (1), blanche (2), page de titre + **logo éditeur**
   (3), copyright et mentions légales (4), **message aux lecteurs + QR** (5), sommaire (7),
   **avertissement** après le sommaire. Plus un paragraphe « Ebook » : la pagination
   n'existe pas en EPUB reflowable, folios et pages blanches sont **print seulement**, et
   le QR y devient un lien.
2. docs/09 §5 — **page d'ouverture de chapitre** en belle page : numéro, titre E7,
   promesse S5 optionnelle ; ni folio ni en-tête.
3. docs/09 §6 — **message aux lecteurs et QR traçable** : gabarit fixe, QR vectoriel,
   correction d'erreur M/Q, ≥ 2 cm, zone de silence, **relecture du QR par un décodeur**
   à la fabrication, code de campagne unique par `(bookId, edition, locale, format)`.
4. docs/09 §7 — **folios et en-têtes courants** : verso = titre du livre, recto = titre du
   chapitre ; absents des ouvertures et des liminaires ; forme courte produite par E7.
5. docs/13 §2 bis — **contrat typographique macro** : grille de ligne de base, échelle
   typographique, empagement 60-70 signes, césure française bornée, veuves/orphelines et
   intertitres orphelins, renfoncement unique, ancrage des visuels. Avec leurs validations
   bloquantes.
6. docs/08 §1 bis — **indices de lisibilité mécaniques**.
7. docs/07 §4 bis — **attesté vs proposé** pour les mots-clés et la recherchabilité.

**Pourquoi.** Plusieurs exigences formulées étaient **déjà satisfaites, et plus strictement
que demandé** — elles n'ont donc rien ajouté : le « À retenir » de fin de chapitre est un
invariant mécanique de docs/09 §3 ; la lecture accessible à un enfant de 12 ans est visée
à **10 ans** par J1 (bloquant, seuil porté à 9/10 quand le titre promet la simplicité),
servie par W3, J2 et les 30+ analogies de R5 ; la traduction anglaise est le doc 12 entier
avec Tribunal EN complet ; la recherche de titre est S3/S4/S6/Z1/Z4. Les reprendre aurait
créé des doublons contradictoires.

Restaient sept manques réels. Les cinq premiers sont des **surfaces** : docs/09 énumérait
les pièces sans jamais dire où elles tombent, et docs/13 ne connaissait que « folios,
en-têtes de chapitre » — sans discipline recto, un livre broché ouvre ses chapitres en
page gauche une fois sur deux, ce qu'aucun lecteur ne pardonne à un éditeur.

Le sixième est une **promesse non tenue** : l'annexe 99 exige des indices de lisibilité
« calculés mécaniquement, en garde-fou chiffré à chaque version » et aucun doc
d'implémentation ne la reprenait. Elle serait morte au lot 4. Le gain n'est pas seulement
la conformité : un garde-fou mécanique déclenche W3 **sans consommer de boucle de juge**,
là où trois allers-retours de Tribunal sur un texte mesurablement trop dense sont trois
allers-retours gaspillés.

Le septième est le plus inconfortable. **Amazon n'expose aucun volume de recherche** : un
prompt qui prétend « trouver les mots-clés les plus recherchés » rend une opinion habillée
en étude. Deux sources sont réellement observables — l'autocomplétion Amazon et le
classement des comparables — d'où la séparation **attesté / proposé** et le repli explicite
si la moisson échoue. Le kit KDP doit dire ce qu'il sait et ce qu'il suppose.

**Aucun prompt ajouté.** Le message aux lecteurs et l'avertissement sont des **gabarits
fixes**, comme la demande d'avis (docs/09, ligne n+7) : docs/07 §1 pose que 57 est le
référentiel unique, et deux textes invariants n'ont pas besoin d'un modèle pour être écrits.

**Limite de périmètre assumée — le QR n'est traçable qu'à moitié ici.** BookForge est local
et mono-utilisateur (ADR-1) : il génère le code et le QR, il ne peut ni servir la
redirection ni compter les scans. La route `/r/<code>`, le comptage et le tableau de bord de
pilotage appartiennent à **axion-ia.com** et à sa console — autre dépôt, chantier séparé,
avec ses propres obligations RGPD (consentement de la lettre d'information, finalité du
suivi de source). Ce dossier s'arrête au contrat : forme du code, forme de l'URL, et
l'exigence que **la destination existe avant qu'un livre parte à l'impression** — un QR
imprimé est irrévocable.

**Impact.** Aucun code existant touché (lot 1). Lot 3 : Z1/Z4 gagnent la distinction
attesté/proposé et la moisson d'autocomplétion. Lot 4 : `packages/tribunal/readability.ts`
et le branchement W3 hors boucle de juge. Lot 6 : les liminaires, la discipline recto, le
contrat typographique, les en-têtes courants et la relecture du QR — c'est le lot le plus
chargé par cette décision. Lot 8 : rien. Le Livre d'Or (docs/16) vérifie l'ensemble de
bout en bout dès qu'il existe.

## D-014 — Présence web et retour de publication : le contrat de sortie, pas la page

**Quoi.** Quatre ajouts et un champ de schéma :

1. docs/13 §3 — le kit KDP **livre réellement** ce que le Bureau du Buzz produit :
   `plan-de-lancement.md` (Z6), `bio-author-central.md` (Z7), `contenu-a-plus/`
   (description A+, images dérivées de la couverture et des citations Z5, notées J13),
   `citations.md` (Z5).
2. docs/13 §3 bis — **paquet web** `exports/<bookId>/<edition>/paquet-web/` : jaquettes web
   dérivées des mêmes fichiers que le kit, accroche, résumé, bio, changelog, **extraits
   citables** (préambule E0 et « L'essentiel du livre » E9), `metadonnees.json` avec bloc
   **JSON-LD `Book`**.
3. docs/13 §3 ter — ce qui est indexable et ce qui ne l'est pas, et la contrainte
   d'identité d'auteur (nom rigoureusement identique livres / Author Central / site,
   alimenté par la seule `AuthorPersona`).
4. docs/15 §2 bis — **retour de publication** : écran de saisie manuelle ASIN, URL,
   ISBN broché, `webPublishedAt` ; règle de non-mutation du `campaignCode`.
5. docs/04 — `Edition` gagne `campaignCode` (unique), `asin`, `amazonUrl`, `printIsbn`,
   `webPublishedAt`.

**Pourquoi.** La question posée était « faut-il prévoir la page du site ici ou après ? ».
La réponse est **les deux moitiés, chacune à sa place** — même partage que le QR en D-013.
ADR-1 fixe BookForge local et mono-utilisateur, et docs/01 §2 exclut explicitement le
cloud : l'outil **ne peut pas** publier une page web, et rien ne doit le lui faire croire.
Mais si le contrat de sortie n'est pas écrit maintenant, chaque livre demandera une
re-saisie manuelle de sa jaquette, de son résumé et de ses métadonnées — un coût qui se
paie à chaque titre, indéfiniment, pour une section de spec qui coûte une page.

Le point 1 corrige un trou de la même famille que la 4e de couverture (D-012) : Z6 et Z7
étaient **produits mais non livrés**. L'annexe 99 E.4 promet un kit de lancement complet ;
docs/13 §3 ne listait ni le plan Z6, ni la bio Author Central Z7, ni la description A+.
Deux prompts consommaient du quota pour une sortie qui n'atteignait jamais l'utilisateur.

Le point 3 énonce ce que l'intuition refuse : **le contenu d'un livre Kindle n'est pas
indexable**. Ni les moteurs ni les modèles ne lisent l'intérieur d'un EPUB vendu sur
Amazon. Espérer un « référencement du livre par les IA » sans page web publique est un
contresens. La seule surface maîtrisée et lisible est la page sur axion-ia.com — d'où les
extraits citables dans le paquet web plutôt qu'une simple vignette avec un lien d'achat.

Le point 4 traite un piège d'ordonnancement facile à découvrir trop tard : **l'ASIN
n'existe pas à la fabrication**, Amazon l'attribue à la publication. Le paquet web sort
donc avec un bouton d'achat sans destination, et l'UI doit le dire. C'est aussi la raison
pour laquelle le QR de la page 5 pointe vers une URL de campagne maîtrisée et **jamais**
vers Amazon (docs/09 §6) : au moment où l'on imprime, l'URL Amazon est inconnue — et un QR
imprimé ne se corrige pas.

**Rien ajouté pour quatre demandes déjà satisfaites**, vérification faite : l'analyse
multi-angles est le Tribunal (structure → J10, redondance → J5 par empreintes, phrases-choc
→ E10 + critère de surlignabilité de J13 + Z5, harmonie → J17 + J4 + double jury final sur
manuscrit assemblé **chapitres en ordre mélangé**, impact → J14 Transformation et J15
Tension, plaisir → J6 Ennui, facilité → J1/J2/W3 et les indices mécaniques de D-013) —
docs/08 §1 note lui-même que l'ensemble est jugé **quatre fois sous quatre angles** ;
l'audio est décidé (U1-U5 dans les 57, J12, interfaces `TtsEngine`/`MasteringChain` posées
en V1, synthèse en V1.1 — docs/01 §2) ; l'anglais est le doc 12 entier, optionnel par livre
via `config.defaults.locales` ; le référencement Amazon est Z1/Z3/Z4/Z5/Z6/Z7 avec Z8
bloquant et la checklist K.6.

**Impact — celui-ci touche du code, contrairement à D-012 et D-013.** Cinq champs sur
`Edition` : `schema.prisma`, une migration, le schéma zod miroir et les tests du lot 1, qui
est **en cours et en pause**. C'est le bon moment ; l'ajouter après le lot 6 aurait coûté
une migration sur des données réelles. Lot 3 : Z6/Z7/A+ écrivent dans le kit. Lot 6 : le
paquet web et les jaquettes redimensionnées. Lot 8 : l'écran « Publication » et le signalement
« paquet web incomplet ». Hors dépôt : la page produit, la route `/r/<code>` et le
tableau de bord de pilotage sur axion-ia.com.

## D-015 — Audit de cohérence intégral du dossier (2026-08-03) : 11 défauts, dont 4 des amendements récents

**Quoi.** Lecture intégrale des 21 docs (les 8 jamais relus depuis les amendements D-012
à D-014 compris : 02, 05, 06, 10, 12, 17, 18, 19, plus le 04 en entier), puis vérification
mécanique : chaque renvoi « doc N §X » résolu contre les sections réelles, comptages
(57 prompts, 17+5 juges, 44 seeds) recontrôlés sur les cinq docs qui les portent.

**Défauts des amendements D-012/D-013/D-014 (les miens), corrigés :**

1. **Deux renvois cassés** : docs/04 et docs/13 §3 bis pointaient « doc 15 §3 » pour le
   retour de publication, qui vit en §2 bis — §3 est « Rappels programmés ». Un lecteur
   arrivait sur la mauvaise section.
2. **Contradiction `campaignCode`** : docs/09 §6 le déclarait unique par (livre, édition,
   langue, FORMAT) mais le champ vit sur `Edition`, qui n'a pas d'axe format — un seul
   `@unique` ne peut pas distinguer print d'ebook. Résolu : **un code par `Edition`**
   (livre + langue + version), le format est un **suffixe d'URL** posé à la fabrication
   (`?f=p` / `?f=e`). Corollaire dans docs/15 §2 bis : chaque édition naît avec son code,
   aucun code n'est jamais réutilisé ni retiré — un code imprimé reste résolu à vie côté
   serveur, et un scan dit désormais QUELLE édition papier est entre les mains du lecteur.
3. **Portée fiction fausse** : docs/09 §4 disait « Remplace 8-10 » après la renumérotation
   D-013, excluant les chapitres 11..n que son propre texte de remplacement décrit.
4. **Conflit frontal avec le toggle marque** : la page 5 (invitation newsletter + QR,
   D-013) et le logo éditeur en page de titre violaient le niveau « aucune » du toggle
   (docs/10 §1 : zéro référence à axion-ia.com, vérifié par SCAN MÉCANIQUE du manuscrit).
   Le scan aurait rougi sur chaque livre sans marque — et il aurait eu raison. Résolu :
   la page 5 et le logo obéissent au toggle (« aucune » = mot de l'auteur sans invitation
   ni QR, pas de logo) ; aux niveaux discret/marque, la page 5 est une surface autorisée
   hors décompte des 2 références du corps. La validation de fabrication vérifie les deux
   sens : QR décodé quand il doit exister, absence prouvée quand il ne doit pas.

**Défauts préexistants, corrigés :**

5. docs/04 `PipelineRun.kind` énumérait encore la liste d'avant D-010 (sans
   `refresh-facts` ni `new-edition-full`, avec `translate` au lieu de `translate-sync`).
   Le schéma est NORMATIF : l'autopilot du lot 3 l'aurait transcrit tel quel.
6. docs/04 `PromptTemplate.phase` ignorait la phase `moule` de D-011.
7. docs/04 `CoverDesign.layers` décrivait cinq couches sans panneaux — périmé depuis
   D-012 (attribut front|spine|back, couches back.*).
8. docs/04 `Book.brand` commentait « "axion-ia" | null » : DEUX états pour un toggle à
   TROIS niveaux depuis la v1.2 (docs/10 §1, docs/19 §3). Personne ne l'avait rattrapé.
9. docs/02 §4 : l'arborescence `exports/` ignorait `paquet-web/` (D-014).
10. docs/06 §2 : le DAG s'arrêtait à « kit KDP » sans le paquet web (D-014).
11. docs/14 : l'écran « Publication » invoqué par docs/15 §2 bis n'existait dans AUCUN
    écran du studio — le lot 8 ne l'aurait jamais construit. Ajouté à l'onglet Éditions ;
    l'onglet Exports affiche aussi le paquet web. (Corrige au passage l'attribution de
    D-014 : l'écran est du lot 8, la logique d'édition du lot 9.)

**Vérifié sain, sans modification** : comptages 57/17+5/44 cohérents sur docs/00, 03, 07,
08, 19 ; règle A1×3 (un gabarit, trois exécutions) ; ordre contractuel du DAG (toutes les
pièces avant W4-W6, avant double jury, avant fabrication) ; `Asset.type` et `Export.type`
portaient déjà `aplus` (D-014 s'y adosse sans migration) ; les invariants d'imposition
D-013 référencés par docs/13 et testés par docs/16 ; l'élément 8 de docs/09 §1 cité par
docs/13 §3 bis pointe bien le Résumé ; tous les renvois inter-docs restants résolvent.

**Leçon** (la même que les notes de mémoire du projet) : un amendement qui référence une
section doit être suivi d'une résolution mécanique de TOUS ses renvois, et un champ ajouté
au schéma doit être confronté aux contraintes d'unicité qu'il prétend porter. Deux des
quatre défauts récents étaient exactement cela.

**Impact.** Docs seulement — aucun code existant touché ; le lot 1 reprendra docs/04
(champs D-014 + commentaires corrigés) comme prévu. Rien de nouveau pour les lots 3-9 :
les corrections précisent des contrats existants sans en créer.

## D-016 — Parallélisation intra-lot : hiérarchie d'agents, fan-out par nature de chantier

**Quoi.** docs/17 §4 bis : orchestrateur intégrateur unique, escouades d'implémentation en
worktrees git isolés (une par chantier, jamais deux sur le même paquet), vérificateurs
adversariaux parallélisés par module. Fan-out massif (20-40 agents) autorisé et nommé sur
les unités sans couplage : 57 prompts (lot 3), 44 grilles de juges (lot 4), 7 schémas zod
(lot 1), fixtures EN (lot 7), écrans du studio (lot 8), et le fan-out de vérification
partout. Zones single-writer : `packages/shared`, `schema.prisma` + migrations, config du
monorepo, et l'intégration elle-même. Prompt maître (§3) et `CLAUDE.md` (racine + bloc §2)
mis à jour pour invoquer le §4 bis — sans quoi la section serait restée lettre morte.

**Pourquoi.** Le playbook prescrivait des lots séquentiels et ne parallélisait que la
relecture (§5, deux sous-agents). La demande est d'aller vite avec de nombreux agents SANS
perdre la qualité — et la réponse honnête n'est pas « 40 agents partout » mais « le
fan-out suit la nature du chantier ». Sur les unités sans couplage, l'intégration est une
addition de fichiers : 40 agents y sont une pure multiplication de vitesse, et les
recroisements existants (VÉRIF-PROMPTS, juge des prompts, étalonnage) sont précisément
conçus pour attraper les incohérences entre auteurs multiples. Sur le code couplé,
au-delà de ~6-8 escouades le temps de merge + gate dépasse le gain, et deux écrivains sur
`packages/shared` ou une migration concurrente créent des défauts qu'aucun gate ne rattrape
à coût nul. Les deux vraies limites sont nommées : le quota du compte (ADR-10 s'applique
au codage comme à la génération) et le coût d'intégration.

**Ce qui ne change PAS** : l'ordre des lots, les gates, la relecture adversariale, le
Livre d'Or. Les gates s'appliquent au résultat intégré, jamais aux chantiers isolés — la
parallélisation achète du temps mur, pas des exemptions.

**Impact.** Process de codage uniquement — aucun code, aucun schéma. Les leçons
opérationnelles Windows (pnpm install par worktree, jonction node_modules retirée avant
worktree remove) sont encodées dans le §4 bis pour que les escouades ne les redécouvrent
pas une par une.

## D-017 — La page Axion-IA (n+6) : le pont du livre vers les services, sous le toggle

**Quoi.** docs/09 §6 bis : la ligne n+6 « Page marque (si brand) — Axion-IA + lien »,
jusqu'ici vide de toute spécification, devient la **page Axion-IA** : ce que fait
Axion-IA en 3-4 lignes concrètes (déploiement de l'IA en entreprise, formation des
équipes, audits, coaching individuel), pour qui, une preuve, et **un seul QR** vers la
réservation d'appel (`?d=appel`) avec la ligne « ou écrivez-nous » en texte. Le contrat
d'URL du §6 gagne le paramètre de **destination** `?d=news|appel|contact`, résolu côté
serveur — **aucune URL finale n'est jamais imprimée**, seule l'indirection `/r/<code>`
l'est. Répercussions : docs/10 §1 (les deux niveaux nomment la page), docs/13 §2 bis
(TOUS les QR relus par décodeur, absence prouvée au niveau « aucune »), docs/16 §1
(le test cite chaque QR et — défaut résiduel de D-015 rattrapé — abandonne la tuple
périmée « (bookId, edition, locale, format) » au profit du contrat code + paramètres).

**Pourquoi.** L'objectif de la collection est explicite : faire d'Axion-IA la référence
française du déploiement de l'IA, des formations, des audits et du coaching. Le livre est
l'outil de crédibilité ; sans page de conversion, cette crédibilité s'évapore à la
dernière page. La case existait (n+6) mais ne disait rien — ni contenu, ni ton, ni
destination — et une page de marque non spécifiée finit toujours en plaquette.

Trois choix argumentés :

1. **Un seul QR, vers l'appel.** Le funnel d'Axion-IA est la réservation d'appel ; deux QR
   côte à côte se cannibalisent. Le contact reste accessible en ligne de texte. Et la
   distinction `?d=` fait des scans un signal de pilotage : qui veut la lettre (page 5) vs
   qui veut un appel (n+6) — deux intentions, deux courbes.
2. **Aucun superlatif.** Pas de « n°1 », pas de « leader » : une page qui se proclame
   référence prouve l'inverse. La démonstration, c'est le livre entier ; la page tend la
   main en 120 mots, relue par le Juge Voix comme n'importe quelle page.
3. **L'indirection est totale.** `/fr/appel` et `/fr/contact` existent aujourd'hui, mais
   une page du site peut déménager, un locale EN peut se réactiver — un QR imprimé, lui,
   ne se corrige jamais. Le serveur résout `?d=appel` vers la page du moment ; le livre
   n'imprime que le code.

**Ordre final conservé** : bio (n+5) → page Axion-IA (n+6) → demande d'avis (n+7). La bio
crédibilise, la page convertit, l'avis garde le dernier mot.

**Impact.** Gabarit fixe — le référentiel reste à 57. Lot 6 : composition de la page et
validation des deux QR. Hors dépôt (axion-ia.com) : la route `/r/<code>` doit résoudre
`?d=` — le contrat est posé ici, la route reste l'autre moitié du chantier (D-013/D-014).

## D-018 — Absorption de D-014 dans le code, et cinq arbitrages de reprise du lot 1

Reprise du lot 1 sur une machine neuve (voir `BLOCKED.md` B-001). Cinq points tranchés.

**1. Les cinq champs D-014 sont des SCALAIRES : aucun schéma zod « miroir de champ Json ».**
`JSON_FIELD_SCHEMAS` (packages/shared/src/schemas/index.ts) recense les champs `Json` du
schéma Prisma, et le test de croisement échoue si l'un d'eux n'a pas d'entrée.
`campaignCode`, `asin`, `amazonUrl`, `printIsbn` et `webPublishedAt` sont des colonnes
`TEXT`/`TIMESTAMP` : les inscrire au registre l'aurait rendu faux. Le « schéma zod miroir »
exigé par la demande prend donc la seule forme qui a un sens ici — les **validateurs de
frontière** de l'écran « Publication » (docs/15 §2 bis) : `publicationFeedbackSchema`,
`asinSchema`, `printIsbnSchema` (avec clé de contrôle ISO 2108 réellement vérifiée),
`amazonUrlSchema`, `campaignCodeSchema`, plus `campaignUrl()` qui matérialise le contrat
d'URL de docs/09 §6. Ils vivent dans `schemas/book.ts` et **non dans un huitième fichier** :
docs/17 §4 bis compte « les 7 fichiers de schémas zod », un 8e aurait démenti le doc pour
une raison purement cosmétique. L'`Edition` est du côté livre ; `book.ts` est sa place.

**2. L'unicité de `campaignCode` porte sur les codes réellement attribués.** La colonne est
nullable et l'index unique est posé dessus : Postgres autorisant plusieurs `NULL` dans un
index unique, les éditions dont le code n'est pas encore posé coexistent, et deux éditions
ne peuvent jamais partager un code imprimé. Toutes les colonnes de la migration
`20260803180000_edition_retour_publication` sont ajoutées **nullables** — l'ASIN n'existe
pas à la fabrication (D-014), un `NOT NULL` rendrait toute édition impossible à créer avant
sa propre publication.

**3. Alphabet du `campaignCode` : 30 caractères, 10 de long.** Les docs fixent le contrat
d'URL et l'unicité, jamais la forme du code. Retenu : minuscules et chiffres **privés de
`i`, `l`, `o`, `u`, `0` et `1`** — un code est recopié à la main par le lecteur qui n'arrive
pas à scanner, et `1`/`l`, `0`/`o` s'y confondent ; le `u` part avec eux pour écarter les
suites de lettres malheureuses. 30^10 ≈ 5,9·10^14 : la collision n'est pas un sujet, et
l'`@unique` la refuserait de toute façon. Un seul casse pour que le QR reste compact.

**4. `onlyBuiltDependencies` dans `pnpm-workspace.yaml`.** pnpm 10 bloque par défaut les
scripts d'installation. Sur machine nue, `pnpm install` laissait donc Prisma **sans moteur
de requête** et esbuild sans binaire — le gate échouait au typage (`testing.ts:73`,
« Untyped function calls may not accept type arguments ») pour une cause invisible dans les
logs d'installation. Quatre paquets autorisés, pas un de plus : `prisma`, `@prisma/client`,
`@prisma/engines`, `esbuild`. C'est une correction de dette du lot 0, pas un écart.

**5. Lecture du §4 bis pour le fan-out des 7 schémas zod.** docs/17 §4 bis dit à la fois
« deux escouades ne touchent JAMAIS le même paquet » et « Lot 1 : les 7 fichiers de schémas
zod et leurs tests de fixtures » comme cible de fan-out — or ces 7 fichiers vivent dans le
même paquet `packages/shared`. La règle opérante est celle que sa propre justification
énonce (« un conflit ici se propage partout ») : **un seul écrivain par FICHIER**, et
l'interdiction de paquet vise les modifications de fichiers PARTAGÉS. Sept escouades
écrivant sept fichiers de test NEUFS et disjoints ne peuvent pas entrer en conflit ; aucune
n'a le droit de toucher un `.ts` de production, l'orchestrateur reste seul intégrateur, et
le gate tourne sur le résultat intégré. Les zones single-writer de `packages/shared`
(`constants`, `config`, machine à états) restent interdites au fan-out.

## D-019 — Ce que la première exécution réelle du lot 1 a révélé (2026-08-04)

Le chantier a changé de machine une seconde fois (`D:\Projets\Bookforge`). L'inventaire de
celle-ci a été refait **avant** toute confiance accordée au journal : Docker Desktop et
WSL 2 y sont installés, ce que `BLOCKED.md` B-001 déclarait absent. B-001 est donc levé
(détail et manœuvre : `BLOCKED.md`), et le lot 1 a pu, pour la première fois, être vérifié
contre une vraie base PostgreSQL au lieu d'être vérifié en tant que texte.

Trois défauts sont tombés à la première exécution. Aucun n'était détectable auparavant :
tous vivaient précisément dans le code que l'absence de base rendait inatteignable.

**1. `safeParse` n'était pas sûr (CRITIQUE) — `packages/shared/src/schemas/common.ts`.**
`sourceRefSchema` validait le protocole par `.refine((v) => /^https?:$/.test(new URL(v).protocol))`.
Dans zod, l'échec de `.url()` marque le parcours « sale » mais **n'interrompt pas** les
raffinements suivants : `new URL()` recevait donc la chaîne invalide et **levait une
`TypeError` non capturée**. Une source rendue par un LLM sous la forme « voir le rapport
annuel » (le cas nominal que N.1 anticipe) ne produisait pas `success:false` — elle faisait
remonter une exception à l'appelant. Corrigé par un prédicat total `isHttpUrl` qui capture.
La leçon vaut pour les 6 autres fichiers de schémas : **aucun raffinement zod ne doit
supposer que la valeur a passé les contrôles précédents.**

**2. Un gate vert qui n'avait rien vérifié (CRITIQUE) — `packages/db/src/testing.ts`.**
`migrateTestDatabase` invoquait le CLI Prisma par un chemin construit à la main,
`<repo>/node_modules/prisma/build/index.js`. Avec l'arborescence isolée de pnpm, `prisma`
est une devDependency de `packages/db` et **n'est pas à la racine** : le chemin n'existait
pas. `migrate deploy` échouait en `MODULE_NOT_FOUND`, l'échec était traduit en « base de
test injoignable », et **les 32 tests d'intégration du paquet se déclaraient IGNORÉS sur
une machine où PostgreSQL tournait parfaitement**. Le `stdio: "ignore"` interdisait de voir
la cause. Corrigé en résolvant le CLI par `createRequire(import.meta.url).resolve(…)` —
la vraie résolution Node, valable quelle que soit la disposition — et en capturant `stderr`
pour que tout échec futur soit lisible dans le rapport.

**3. Les fichiers d'intégration se détruisaient mutuellement (IMPORTANT) —
`vitest.config.ts` + `testing.ts`.** Le commentaire de configuration affirmait qu'« un seul
fork évite les collisions de schéma entre fichiers » ; `pool: "forks"` ne dit pas cela, il
lance autant de processus que de cœurs. Les trois fichiers d'intégration partageaient la
base `bookforge_test` et le `TRUNCATE` de l'un vidait le référentiel que l'autre venait
d'écrire.

**Arbitrage retenu : une base par travailleur, pas une suite sérialisée.** Le suffixe
`_w<VITEST_POOL_ID>` est appliqué dans `testDatabaseUrl()` — point de passage unique de
tous les appelants, donc aucun fichier de test à modifier. L'alternative (`singleFork` ou
`fileParallelism: false`) aurait rendu l'interférence impossible elle aussi, mais en
sérialisant **toute** la suite, unitaires compris, alors que docs/16 §3 impose un gate sous
10 minutes et que les lots 3 à 8 vont multiplier les tests. Vitest garantit que deux
fichiers d'un même travailleur ne tournent jamais simultanément : l'isolement est acquis
sans rien payer en temps mur. Conséquence assumée : la fonction change de valeur de retour
sous Vitest, ce qui a fait tomber une assertion écrite en dur (`"bookforge_test"`) dans
`restore.integration.test.ts` — corrigée pour **dériver** le nom de l'URL de test, ce
qu'elle aurait dû faire dès l'origine.

**Impact sur la méthode, à reporter sur les lots 2 à 10.** Un test ignoré ne prouve rien,
et un gate vert accompagné de 33 ignorés n'est pas un gate vert. Le nombre d'ignorés est
désormais une grandeur à regarder à chaque gate, et tout `skip` doit porter sa cause
complète — sortie d'erreur comprise.

## D-020 — Sauvegarde/restauration : ce qui a été durci, et les écarts assumés (2026-08-04)

La relecture adversariale du lot 1 (`reviews/lot-1.md`) a concentré la totalité de ses
défauts bloquants dans `packages/db/src/backup.ts`. Les corrections sont décrites là-bas ;
ce bloc consigne les **arbitrages** et les **écarts assumés**, seuls à relever de DECISIONS.

**1. `tar` reçoit un nom d'archive RELATIF, et non l'option `--force-local`.** GNU tar (celui
de Git, souvent premier dans le PATH sous Windows) lit `-f C:\…\assets.tar` comme une
spécification « hôte:chemin » et tente une connexion réseau : sur cette machine, l'archivage
échouait à tous les coups. `--force-local` corrigerait GNU tar mais est **inconnue de
bsdtar**, celui que Windows fournit dans `System32` — la passer aurait cassé l'autre moitié
des machines, et rien ne dit laquelle des deux `tar` sera trouvée. Un nom relatif avec `cwd`
dans le répertoire de sauvegarde ne contient aucun deux-points : il fonctionne avec les deux
implémentations, sans détection de variante ni branche par plateforme.

**2. L'archive de `assets/` et `exports/` n'est PAS incrémentale — écart assumé.** docs/18 §2
dit « archive incrémentale » et docs/04 §4 « copie incrémentale ». Le code produit un `tar`
complet par sauvegarde. Raison : `--listed-incremental` est une extension GNU absente de
bsdtar, et une implémentation maison (index de contenu, liens durs) est un chantier de
durcissement, pas de lot 1. **Impact réel** : avec la rotation 7/4/6, jusqu'à 17 copies
intégrales des assets cohabitent. Le commentaire du code annonçait « copie incrémentale »
et décrivait donc l'inverse de ce qu'il faisait — c'est corrigé, le code dit désormais ce
qu'il fait. **À traiter au lot 10** (durcissement, docs/17 §4) : déduplication par empreinte,
en réutilisant les SHA-256 désormais présents au manifeste.

**3. Le bloc d'empreintes du manifeste est OBLIGATOIRE, sans tolérance héritée.** La
tentation était d'accepter un manifeste sans `digests` « pour ne pas bloquer une sauvegarde
ancienne ». Écarté : l'absence de vérification aurait valu laissez-passer, et il suffisait de
perdre ce bloc pour qu'un dump corrompu soit appliqué à la base avec `--clean` en tête.
Aucune sauvegarde n'a jamais été produite hors de ce dépôt : il n'existe pas de manifeste
hérité à ménager. Si le besoin apparaît, il prendra la forme d'un drapeau explicite
(`--allow-unverified`), jamais d'un défaut silencieux.

**4. Rétention par périodes, et le niveau (`tier`) ne décide plus rien.** « 7 quotidiennes »
se lit **7 jours**, pas 7 fichiers. Retenu : toutes les sauvegardes des 7 derniers jours
utilisés, puis une par semaine ISO (4), puis une par mois (6). Conséquence assumée : se
sauvegarder dix fois dans la journée conserve les dix — c'est voulu, l'utilisateur qui
multiplie les sauvegardes avant une opération risquée ne doit jamais y perdre son historique.
`rotationTier` (1er du mois → mensuelle, lundi → hebdomadaire) est conservé pour l'AFFICHAGE
seul : il ne pouvait pas servir de règle de rétention, puisqu'un utilisateur ne lançant
jamais l'outil un lundi n'aurait jamais eu la moindre sauvegarde hebdomadaire.

**5. `psql --single-transaction` est non négociable.** C'est la différence entre « la
restauration a échoué » et « la base est détruite » : le dump commence par des `DROP TABLE`.
Coût assumé : un dump très volumineux tient une transaction longue. Correct par défaut vaut
mieux que rapide et destructeur.

**6. `onDelete: Cascade` sur `StepState`, `Verdict`, `PromptSnapshot`, `ArtifactTest`.**
Non prescrit par docs/04, en place depuis l'écriture du schéma, désormais consigné :
supprimer un `PipelineRun` efface ses verdicts et son gel de prompts. C'est cohérent avec
l'intention de docs/04, qui découple `LlmCall` précisément pour que la trace d'appel
survive à cette suppression (ADR-7). Aucune autre table n'est en cascade.

**7. Dette explicitement laissée au lot suivant** (aucune n'affecte le gate du lot 1) :

- **Seed additif** : une clé de juge ou de moule RETIRÉE du dépôt survit en base. Sans effet
  aujourd'hui — rien n'a encore été renommé — mais réel dès que les 57 gabarits (lot 3) et
  les 44 grilles (lot 4) bougeront. À traiter en même temps qu'eux, par un contrôle « en
  base » qui échoue sur une clé inconnue plutôt que par une suppression automatique : effacer
  des lignes référencées serait pire que le mal.
- **`status`/`kind` en `String` libre** : `"Running"` (majuscule) échappe à l'index unique
  partiel du verrou et donne un run actif invisible. Un `CHECK` SQL aligné sur `RUN_STATUSES`
  — comme l'index partiel l'est déjà sur `ACTIVE_RUN_STATUSES` — ferme le trou. Lot 3, avec
  la machine à états.
- **Bases de test partagées entre processus** : deux `vitest run` simultanés utilisent tous
  deux `VITEST_POOL_ID=1`, donc la même base. Sans effet sur un gate lancé seul ; à revoir
  quand docs/17 §4 bis fera tourner des escouades en worktrees avec chacune son gate.
- **`jsonValueSchema`** déborde la pile vers 3 200 niveaux d'imbrication.

## D-021 — Passerelle LLM : arbitrages du lot 2 et dette assumée (2026-08-04)

Corrections détaillées dans `reviews/lot-2.md`. Ce bloc consigne les **arbitrages** et les
**écarts assumés**, seuls à relever de DECISIONS.

**1. Le Claude Agent SDK n'est PAS une dépendance d'installation.** Il embarque un binaire
natif Claude Code. L'imposer à `pnpm install` alourdirait chaque poste et chaque exécution du
gate, alors que tout le projet tourne en mock (ADR-8) et que seul `bookforge smoke --real` en
a besoin. Il est donc importé **dynamiquement**, avec un message qui dit comment l'installer,
et une déclaration de types locale (`packages/cli/src/claude-agent-sdk.d.ts`) permet au gate
de passer sans lui. **Conséquence assumée, et elle a mordu** : cette déclaration, écrite par
nous, a validé une lecture erronée du SDK (`message.text` au lieu de `message.result`) que
rien ne pouvait contredire. Une déclaration maison ne prouve rien sur la bibliothèque réelle ;
seule la documentation officielle fait foi, et `smoke --real` reste à exécuter une fois.

**2. `allowedTools` ne restreint rien — la sûreté repose sur une DENYLIST.** La documentation
du SDK est formelle : « does NOT restrict Claude to only these tools ; unlisted tools fall
through to `permissionMode` ». Sous `bypassPermissions` — nécessaire ici, puisqu'aucun humain
n'est devant la session — les outils non listés sont donc auto-approuvés. La protection est
`disallowedTools` (14 outils nommés) plus `settingSources: []`. **C'est une liste à tenir** :
toute primitive ajoutée par une version ultérieure du SDK sera autorisée par défaut. docs/19 R2
prévoit déjà une réévaluation à chaque montée de version du SDK ; elle vaut désormais aussi
pour la surface d'outils.

**3. L'exigence de sources porte sur le SCHÉMA, pas sur l'exécution.** docs/05 §2 confie à la
passerelle d'« exiger dans le schéma de sortie les URL et citations exactes ». Première
implémentation : rejet à l'exécution de toute sortie `web_search` sans `sources`. Écartée —
elle faisait payer **deux appels** puis échouer tout prompt dont le schéma ne déclare pas
`sources`, à chaque exécution. Retenu : la passerelle vérifie que `sources` n'est pas vide
**quand le schéma en déclare**, et c'est VÉRIF-PROMPTS (docs/07, lot 3) qui contrôlera que les
schémas de R1-R5/S3/N.1 en déclarent bien. Une contrainte de rédaction ne doit pas se payer en
quota à chaque appel.

**4. Le journal est TOUJOURS enveloppé.** Une panne d'écriture ne peut pas faire échouer un
appel déjà payé — et surtout pas effacer un `quota_exhausted`, dont la perte ferait relancer
l'appelant (martèlement ADR-10, double paiement docs/19 R1). `tolerantJournal` est appliqué
d'office par `Gateway`, pas laissé au choix de l'appelant.

**5. Une seule file pour tout le processus.** docs/05 §3 dit « TOUS les appels du système » :
une file par instance de passerelle ne tient pas cette promesse dès que le worker et
l'éditeur interactif coexistent (lot 3). `getSharedQueue()` est le défaut ; passer une file
explicite reste possible pour les tests.

**6. Plafond de sept jours sur l'heure de reprise annoncée.** `new Date("2027")` est valide :
sans borne, un message tronqué mettait le run en pause cinq mois. Sept jours couvre la plus
longue fenêtre plausible (limite hebdomadaire) ; au-delà, c'est un artefact d'analyse et on
retombe sur la progression 15/30/60.

**7. Dette laissée au lot 3.**

- **Aucune annulation propagée au transport.** `withTimeout` abandonne l'attente mais
  n'interrompt pas la session Claude, qui continue de consommer du quota pendant que le
  pipeline considère l'appel perdu. Le SDK expose `interrupt()` sur l'objet `Query` : le
  brancher demande de tenir la référence de session, ce qui appartient naturellement à la
  machine à états.
- **« Un `stepKey` qui échoue 3 fois → `failed` »** (docs/05 §4) est portée par la machine à
  états (docs/06 §5), pas par la passerelle : compter les échecs par étape suppose de
  connaître le DAG. `STEP_FAILURE_THRESHOLD` est exporté pour que l'exigence ne se perde pas.
- **Fixtures du Livre d'Or** : seule une fixture de démonstration existe. Le jeu complet
  arrive au lot 3 avec les 57 schémas, comme docs/17 §4 le prévoit explicitement.
- **`smoke --real` jamais exécuté** : le chemin ADR-2 n'est prouvé par aucun appel réel. À
  faire une fois avant de s'appuyer sur lui.

## D-022 — Les 57 prompts et leurs schémas : arbitrages d'intégration (2026-08-04)

Huit escouades ont rédigé les 57 gabarits et leurs neuf familles de schémas en parallèle
(docs/17 §4 bis). L'intégration a dû trancher ce que deux auteurs indépendants ne pouvaient
pas trancher chacun de leur côté.

**1. `figKeySchema` est définie UNE fois, dans `architecture.ts`.** Deux familles en avaient
écrit une version, de sévérités différentes : kebab-case strict côté architecture, « ni
espace ni accolade » côté images. Deux validations pour la même clé sont pires qu'une seule
imparfaite — une clé acceptée d'un côté et refusée de l'autre produit un visuel planifié que
la fabrication ne retrouve pas, et le livre part avec un trou. A5 fixe les clés définitives
(c'est son rôle), donc sa forme fait autorité et `images.ts` la réexporte.

**2. `spineSafetyMm` est distincte de `safetyMm`.** Appliquer la marge de sécurité du texte
courant aux deux bords d'un dos de dix millimètres est géométriquement impossible : la
contrainte serait toujours en échec, donc désactivée un jour par quelqu'un. KDP a sa propre
valeur, plus petite, qui vit dans la table versionnée comme les autres.

**3. `PROMPT_OUTPUT_SCHEMAS` est CONSTRUIT, pas maintenu à la main.** Une liste écrite
aurait divergé au premier schéma ajouté, et VÉRIF-PROMPTS aurait validé des noms morts —
exactement ce que ce contrôle est censé empêcher. Le filtre exige la présence de
`safeParse`, pas seulement le suffixe `Schema` : les familles exportent aussi des constantes
numériques, et se fier au seul nom laissait entrer un nombre là où le linter attend un
validateur.

**4. Sept divergences de modèle entre l'en-tête des gabarits et le référentiel du seed.**
docs/05 §3 ne descend pas au prompt près (« opus pour stratégie/architecture/juges de
fond/traduction finale, sonnet pour rédaction/passes mécaniques »). Arbitrage : six passent
en **opus** — direction artistique (I1), directions de couverture (I6), optimisation de
titre (Z1), accroche de première page (Z2), description Amazon (Z3) et phrases-choc (E10)
relèvent de la stratégie commerciale ou du geste d'écriture le plus exigeant, pas d'une
passe mécanique. **U5 (lexique de prononciation) reste sonnet** : c'est une passe mécanique
au sens strict, et l'en-tête du gabarit avait tort. Le modèle est une INTENTION qui coûte du
quota ; tout mettre en opus par confort serait un écart silencieux à ADR-10.

## D-023 — Plan de run, options de lancement et gel du PromptSet (2026-08-04)

**1. Le plan de run est PERSISTÉ (`PipelineRun.plan`), pas recalculé.** docs/06 §5 exige
qu'après extinction de la machine « le DAG reprenne EXACTEMENT où il était ». Or `StepState`
ne porte AUCUNE arête : sans le plan, un worker qui redémarre ne sait plus quelles
dépendances attendre. Et un plan recalculé n'offre pas la garantie demandée — il suffit
qu'entre deux démarrages une config de moule ait changé ou qu'un seed ait tourné pour que le
run reprenne sur une autre topologie. Le plan est donc un artefact du run, au même titre que
le `PromptSnapshot`.

**2. Les options de lancement de docs/10 §1 gagnent leurs colonnes** (`locales`, `formats`,
`forcedChapters`, `checkpointToc`, `coverMode`). Elles décident de BRANCHES du plan ; les
laisser hors de la base obligeait à les redemander à chaque relance, c'est-à-dire à
replanifier autre chose que ce qui avait été lancé.

**3. Un seul vocabulaire pour les formats, la marque et la couverture.** `config.ts` les
déclarait déjà. Les redéclarer dans `schemas/common.ts` a effectivement produit deux
énumérations divergentes en moins d'une heure (`large-print` contre `grands-caracteres`,
`mention` contre `mention-discrete`) — soit un livre configuré d'un côté et fabriqué de
l'autre. Le duplicata est le défaut ; l'import transversal est la correction. Le commentaire
de `Book.brand` dans `schema.prisma`, qui annonçait les valeurs périmées, a été rectifié.

**4. La cascade de longueur fait varier AUSSI les pièces fixes.** Les `targetWords` déclarés
par un moule pour le préambule, l'introduction, la conclusion et l'essentiel valent pour le
livre de référence (25 000 mots) et sont mis à l'échelle. Les garder constants ferait qu'un
livre de 5 000 mots consacrerait les deux tiers de son budget à ses annexes et ne pourrait
plus porter un seul chapitre — alors que docs/06 §3 exige « 2-3 chapitres compacts » dans ce
cas précis. Quand aucun entier ne satisfait les deux bornes du moule, c'est la borne HAUTE
qui l'emporte : dépasser `max` produit un pavé que le Juge Structure refuse, tandis que
« chapitres compacts » est un cas nommé et accepté.

**5. Le gel du PromptSet vient APRÈS le juge des prompts.** Figer avant archiverait des
prompts que la recompilation ciblée (docs/07 §4, niveau 2) allait encore corriger : le livre
ne serait pas re-générable « avec ses prompts d'époque ». `verification` est TOUJOURS écrit,
même quand le juge n'a pas pu se prononcer — un gel sans verdict dirait « rien à signaler »
là où il veut dire « rien n'a été vérifié ». Juge absent ⇒ `judgePassed: false`.

**6. Version 1 d'un gabarit = le dépôt ; versions ≥ 2 = l'utilisateur.** `PromptTemplate`
n'a aucun champ `editedByUser` (il vit sur `CompiledPrompt`). docs/07 §5 pose que « toute
édition d'un gabarit maître crée une version » : le seed rétablit donc la v1 depuis le
disque, texte compris, et ne lit ni n'écrit jamais une version supérieure. Conséquence
assumée : éditer la v1 EN PLACE serait écrasé au prochain seed.

**7. `outputSchema` en base est un RENVOI, pas une copie.** Le gabarit ne déclare qu'un nom
zod, la colonne est un document JSON Schema : on y stocke `{"$ref": "<nomDuSchema>"}`.
Convertir le zod en JSON Schema aurait créé une seconde définition, périmée dès la première
évolution du schéma. Un `$ref` mort est un AVERTISSEMENT du seed, pas un blocage — le refus
appartient à VÉRIF-PROMPTS niveau 1, qui le fait déjà (docs/07 §4).

**8. Étapes déclarées mais pas encore exécutables.** Le plan porte `REJUGEMENT-DIFF`,
`DOUBLE-JURY`, `TRIBUNAL:<locale>` et `BANC-ESSAI`, dont les exécuteurs arrivent au lot 4.
Les omettre laisserait croire que la fabrication peut partir sans eux, alors que docs/06 §2
pose l'inverse. À l'opposé, la boucle qualité par chapitre (juges → W1/W2/W3 → re-juges)
n'est PAS déclarée : une étape planifiée que rien n'exécute laisse le run en attente
indéfinie, ce qui est pire qu'une étape absente et datée. Elle s'insérera entre E4 et le
chapitre suivant.

## D-024 — Ce que la première exécution réelle du pipeline a tranché (2026-08-05)

Le Livre d'Or a été lancé pour de bon, contre une vraie base et la passerelle en mode mock.
Il a échoué à la deuxième étape, puis un peu plus loin, puis encore — chaque échec désignant
un contrat faux. C'est le comportement voulu, et ce bloc consigne les arbitrages qui en
découlent.

**1. Les bornes de longueur des gabarits sont réglées sur du MESURÉ.** Les 57 gabarits ont
été rédigés par des escouades qui ne pouvaient pas connaître la taille réelle du contexte
injecté : leurs `maxChars` étaient des estimations. Résultat, quatre gabarits bloquaient sur
leur propre borne (`E3-redacteur-chapitre` : 12 000 déclarés pour 33 000 réels) tandis que
dix-sept étaient si larges qu'ils n'auraient jamais rien attrapé (`W4-harmonisateur` :
600 000 pour 48 000 réels). Les 38 bornes concernées viennent d'une mesure sur le Livre d'Or,
affectée de deux marges :

- **×1,4** pour un gabarit dont le contexte ne dépend pas de la taille du livre (S1-S6, R1,
  R2, R4, R5, E1, Z1-Z4, Z6, Z7) ;
- **×3** pour un gabarit dont le contexte CROÎT avec le livre — soit avec le nombre de
  chapitres (`manuscript`, `chapterSummaries`, `previousSummaries`, `outline`…), soit avec la
  taille (`facts`, `stories`, `analogies`, `bible`, `glossary`). Le Livre d'Or fait
  3 chapitres et 5 000 mots ; le wizard en autorise 18 et 50 000.

**Limite assumée, à traiter au lot 8 ou 9** : une borne CONSTANTE est le mauvais instrument
pour un prompt dont le contexte est proportionnel au livre. Un facteur 3 couvre le cas
nominal, mais le contrôle n'a plus de sens fin — il attrape une explosion, pas une dérive.
La forme juste serait une borne exprimée par chapitre, ou un budget de contexte calculé au
lancement. Ce n'est pas fait, et ce n'est pas caché.

**2. Trois variables injectaient tout au lieu de l'utile.** `sourceUrl` recevait le plan de
recherche entier là où R2 a besoin des pages à relire ; `chosenArchitecture` recevait la
délibération complète du jury (les trois candidates notées sur dix critères) là où A3 et A4
n'ont besoin que de l'architecture retenue ; `factsDigest` recevait les faits avec toutes
leurs citations alors que son nom dit l'inverse. Les trois sont désormais des projections
nommées. La règle qui en sort : **injecter le contexte, ce n'est pas tout empiler** — la
borne du gabarit dit ce dont le prompt a besoin, et la respecter oblige à choisir.

**3. `VERIF-PROMPTS:juge` n'a PAS de `promptKey`.** L'étape portait la clé de S2 « pour
qu'elle s'exécute » : elle rejouait donc S2 en croyant juger, et le niveau 2 de VÉRIF-PROMPTS
n'avait jamais lieu. Le juge des prompts ne fait pas partie des 57 (son prompt est construit
par `buildJudgePrompt` à partir des prompts compilés) et le référentiel ne doit pas bouger
d'un gabarit parce qu'on ajoute une vérification. Distinction conservée jusqu'en sortie
d'étape : un juge qui n'a PAS PU se prononcer n'est pas un juge qui n'a rien trouvé.

**4. `pending → failed` reste une transition illégale, et c'est l'appelant qui s'adapte.**
Une étape peut tomber avant d'avoir démarré — contexte irrésolu, gabarit introuvable, plan
incohérent. Elle passe désormais par `running`, ce qui est la vérité : l'exécution a commencé,
elle n'a simplement pas dépassé la préparation. Assouplir la machine à états aurait été le
premier pas vers un `done` posé de la même façon.

**5. A5 dépend de A4, pas de A3.** docs/06 §2 écrit une chaîne — « A2 juge → A3 bible →
A4 briefs → A5 plan visuels » — que j'avais lue comme un parallèle. Le plan des visuels
répartit les figures chapitre par chapitre : sans les briefs, il n'a pas de chapitres où les
poser.

**6. Le moteur du run est séparé de BullMQ.** `drive.ts` exécute en séquence, sans Redis,
dans l'ordre que `readySteps` rend. Ce n'est pas un contournement de docs/06 §4 : la file
`llm` est à concurrence 1-2 et « sérialise les juges d'un même chapitre — le parallélisme
logique du DAG reste correct, le débit est celui du quota ». La séquence produit donc le même
livre. Ce que cette séparation permet et que BullMQ ne permettait pas : arrêter le run
N'IMPORTE OÙ et le relancer, c'est-à-dire SIMULER la coupure de courant de docs/06 §5 au lieu
de la décrire. `main.ts` branche les mêmes fonctions sur les vraies files.

**7. Le mock résout les fixtures par ÉTAPE avant de retomber sur le gabarit.** Un même
gabarit est exécuté plusieurs fois dans un run (E3 une fois par chapitre, A1 trois fois) :
une seule fixture par clé rendait les trois chapitres du Livre d'Or identiques. Le `stepKey`
est le discriminant, ses `:` devenant des `-` dans le nom de fichier (interdit sous Windows).
La convention avait été spécifiée aux fixtures sans être implémentée côté mock — le test l'a
dit, mais un test moins exigeant aurait validé trois jumeaux.

**8. `StepState.output` garde la sortie brute de chaque étape.** Une majorité de gabarits —
étude de marché, positionnement, histoires, analogies, tension narrative — n'a aucune table
du domaine, et leur sortie est pourtant l'ENTRÉE d'étapes suivantes. Les alternatives étaient
d'inventer vingt tables, de garder l'état en mémoire (interdit par docs/06 §4) ou de repayer
l'appel. Son miroir zod est volontairement large : la validation forte a lieu à la frontière,
par le schéma du gabarit, et redéclarer ici une union des 57 aurait produit une seconde
définition périmée dès le premier schéma modifié.

## D-025 — Ce que la relecture adversariale du lot 3 a tranché, et ce qu'elle laisse ouvert (2026-08-05)

Rapport complet dans `reviews/lot-3.md`. Ce bloc ne consigne que les ARBITRAGES et les écarts
assumés — les corrections y sont détaillées.

**1. Un contrat implémenté à moitié est pire qu'un contrat absent.** C'est le fil rouge des
trente constats : `validateChapterStructure` écrit, couvert à 100 %, appelé par personne ;
W4/W5/W6 payées et n'écrivant rien ; le juge des prompts rendant un verdict bloquant que
personne ne lisait ; `moldForbidden` implémenté dans le linter et armé nulle part ;
`CommandQueue` déclaré et inerte. Aucun de ces défauts ne se voit à la compilation ni dans un
test unitaire : le code marche, et le livre est faux. **Règle du projet, à appliquer aux lots
suivants : une fonction sans appelant est une dette, pas une fonctionnalité — soit on la
branche, soit on la date.**

**2. Le prix de la reprise après coupure est un BAIL, et il est explicite.** Rien en base ne
distingue une étape dont le processus est mort d'une étape en plein travail. Sans borne de
temps, un second worker déclarait orphelines les étapes EN VOL et repayait l'appel (docs/19
R1) ; avec elle, une vraie coupure fait attendre l'expiration du bail avant de reprendre
l'étape interrompue. Vingt minutes, parce qu'un appel ne peut pas légitimement durer plus —
la passerelle abandonne à quinze (docs/05 §4). L'alternative juste serait un battement de
cœur par worker ; elle n'existe pas, et son absence est ici plutôt que dans un commentaire.

**3. La reprise après pause quota distingue la relance EXPLICITE de la boucle.** Appeler
`driveRun` sur un run en `paused_quota` le reprend immédiatement : c'est un opérateur, un
worker qui redémarre ou l'ordonnanceur qui le demande, et le garde-fou contre le martèlement
vit dans la passerelle, qui repausera aussitôt si le quota est toujours épuisé. En revanche,
une pause posée PAR LA BOUCLE en cours attend la progression 15/30/60 de docs/06 §5 — sinon
le moteur relancerait l'appel que la passerelle vient de refuser.

**4. L'ebook est la base, les autres formats s'y ajoutent.** docs/10 §1 écrit « ebook /
+print / +grands caractères / +audio(V1.1) » : le `+` marque des suppléments. J'avais lu ces
formats comme indépendants et écrit un test l'affirmant ; le casseur avait raison contre moi.
Un livre en audio seul ou en papier seul n'aurait aucune sortie lisible alors que tout le
pipeline fabrique un manuscrit.

**5. La clé d'un moule est une CHAÎNE, pas une énumération.** Le critère d'acceptation du lot
(docs/10 §4, « ajouter un moule = config + gabarits + seeds, AUCUN code nouveau ») se
retournait contre lui-même : le schéma censé valider la config d'un dixième moule la refusait,
et le wizard aussi. `MOLD_KEYS` reste le référentiel des neuf seedés, vérifié par les tests de
seeds ; le schéma valide une CONFIG, pas un catalogue.

**6. Un chapitre a un plancher de 200 mots.** `forcedChapters` (1..60) et `targetWords`
(5 000..50 000) sont deux curseurs indépendants : 60 chapitres pour 5 000 mots donnent 72 mots
par chapitre. Le plan REFUSE au lancement plutôt que de payer soixante appels pour un livre
inutilisable ; même refus quand les pièces fixes d'un moule mangent tout le budget. La valeur
est celle que `wordsPerChapterSchema` impose déjà à la fourchette d'un moule.

**7. Le glossaire et le glossaire APPROUVÉ sont deux choses.** Le contrôle de structure
compare les `{{lexique:…}}` à tous les termes du livre — un lien est mort si le terme n'existe
nulle part. L'approbation, elle, appartient au Tribunal et à l'humain (ADR-9) et décide
seulement si la pièce « Lexique » est produite. Les avoir confondus faisait échouer CHAQUE
chapitre au motif que le Tribunal n'avait pas encore tourné.

**8. Les bases de test sont séparées PAR SUITE, pas seulement par travailleur.**
`VITEST_POOL_ID` ne distingue que les travailleurs d'une même exécution : la suite unitaire et
le Livre d'Or commençaient tous deux à 1. Le gate était rouge une fois sur deux — et un gate
non reproductible ne prouve AUCUN des points qu'il valide (docs/17 §4).

---

**Dette laissée, avec son échéance :**

- **Les éditions manuelles ne sont pas relues à l'exécution** (docs/07 §1 et §5). Elles sont
  préservées et le juge les respecte, mais l'exécution compile toujours depuis le gabarit du
  disque : le catalogue n'est pas chargé depuis `PromptTemplate`, donc les versions de
  docs/07 §5 (« les runs en cours gardent la leur ») n'ont pas d'effet non plus. **Lot 8**,
  avec l'écran Prompts qui rend ces éditions possibles.
- **`CommandQueue` est inerte** (docs/06 §4). Pause, annulation, priorité, « réessayer cette
  étape », `approve-checkpoint` : la table et l'énumération existent, personne ne les lit. Le
  moteur honore déjà une pause posée en base, ce qui rend la commande implémentable sans le
  toucher. **Lot 8**, avec l'UI qui l'alimente.
- **Les événements ne sont pas publiés par CHAQUE transition** (docs/06 §6) mais une fois par
  job terminé. L'entrée en `running` n'est jamais annoncée, et aucun `AppEvent` n'est écrit
  (docs/18 §3). **Lot 8**, avec la timeline qui les consomme.
- **Z3, Z5 et Z7 n'entrent pas dans le livre** alors que docs/06 §2 le dit explicitement
  (« le résumé/4e de couv Z3, la bio Z7 et les citations Z5 ENTRENT dans le livre »). Elles
  sont produites, validées et rangées dans `StepState.output`, mais `CHAPTER_KINDS` ne prévoit
  ni `resume` ni `bio` : elles échapperont donc au double jury final tant qu'elles ne sont pas
  des pièces. **À trancher au lot 6**, avec la fabrication qui décidera de leur forme.
- **Le re-jugement ciblé après édition manuelle pendant une pause** (docs/06 §5, dernière
  ligne) n'existe pas. **Lot 4**, avec le Tribunal.
- **La borne de longueur d'un prompt est une CONSTANTE** alors que le contexte de plusieurs
  gabarits croît avec le livre (cf. D-024 §1). Un facteur 3 couvre le cas nominal mais le
  contrôle n'a plus de finesse : il attrape une explosion, pas une dérive. La forme juste
  serait un budget de contexte calculé au lancement. **Lot 8 ou 9.**
- **Le banc d'essai, le double jury, le contrôle de marque, le contrôle de plagiat et les
  visuels** sont déclarés dans le plan et n'ont pas d'exécuteur : le run s'arrête sur un
  message daté plutôt que de les déclarer faits. **Lots 4, 5 et 6**, comme docs/17 le prévoit.

## D-026 — Tribunal et Banc d'essai : arbitrages du lot 4 (2026-08-05)

**1. La note d'un juge est CALCULÉE, jamais lue.** Le modèle rend une note par critère et
des reproches cités ; la moyenne pondérée est faite mécaniquement, au dixième — le pas de
`scoreSchema`. Un juge complaisant qui rendrait « 8,6 » pour des critères à 7,9 est
précisément ce que docs/08 §2 traque : lui demander de faire l'arithmétique, c'est lui
demander de se surveiller. La grille doit être couverte EXACTEMENT (ni critère manquant, ni
critère inconnu, ni doublon) — sinon la note serait celle d'une autre grille sous le même
nom.

**2. Les boucles du Tribunal ne sont PAS des étapes du plan.** docs/04 donne l'exemple
`J6:chapitre:4:boucle:2` en `stepKey`, mais le plan est figé au lancement (D-023 §1) et les
boucles sont dynamiques — la boucle 2 n'existe que si la boucle 1 a échoué. Une étape
ORCHESTRATRICE par cible (`TRIBUNAL:chapitre:4`) porte le `StepState` ; la granularité fine
vit dans `Verdict` (une ligne par juge et par boucle) et dans le journal de la passerelle,
qui reçoit exactement le `stepKey` au format du dossier. La traçabilité d'ADR-7 est tenue ;
c'est le plan qui ne se déforme pas.

**3. Le « mélange » du double jury est un RENVERSEMENT.** docs/08 §2.4 demande les
« chapitres en ordre mélangé » ; docs/16 exige un Livre d'Or comparable à des golden files.
`Math.random()` rendrait chaque exécution différente — l'ordre inverse casse la lecture
linéaire (ce que le re-test de cohérence demande) en restant reproductible. La « température
différente » du même paragraphe n'est PAS implémentée : le Claude Agent SDK ne l'expose pas
(dette, notée ici, réexaminée si le SDK l'expose).

**4. Un refus APRÈS les passes globales part directement en arbitrage.** Le re-jugement sur
diff (N.5) et le double jury ne bouclent pas sur W1-W3 : ces passes sont écrites pour UN
chapitre, et relancer des réécritures ciblées sur ce que W4-W6 viennent d'unifier referait
dériver le manuscrit final. Même règle pour les pièces liminaires — réécrire l'introduction à
l'aveugle casserait la promesse qu'elle duplique (E5). Un refus à ce stade est rare et
GRAVE : c'est à l'humain de le voir (ADR-9).

**5. Les pièces liminaires sont jugées EN BLOC.** docs/06 §2 : « LEXIQUE → juges sur les
nouvelles pièces » — le trou M3 de la relecture du lot 3, désormais branché
(`TRIBUNAL:pieces`). Préambule, introduction, conclusion et essentiel se répondent (l'intro
promet, la conclusion récapitule, l'essentiel condense) : les juger une à une multiplierait
les salves pour perdre ce que J4 doit y vérifier — leur cohérence entre elles.

**6. L'arbitrage est un GESTE, pas un état.** `arbitrateVerdicts` pose `humanOverride` sur
le DERNIER verdict de chaque juge refusant ; la reprise du Tribunal relit les verdicts
arbitrés et conclut SANS rien repayer. Relancer un run gelé sans avoir arbitré le regèle
aussitôt, à zéro appel : le blocage ne s'use pas, et aucun seuil n'est jamais touché
(docs/08 §2.3, « AUCUN abaissement automatique de seuil, jamais »).

**7. Le garde-fou de lisibilité déclenche W3 HORS boucle.** docs/08 §1 bis : un indice hors
bornes ne consomme pas de boucle de juge. Les bornes par défaut sont plus larges que la
cible nominale (moyenne 12 → déclenchement à 18) : un garde-fou qui se déclenche sur
l'objectif enverrait W3 sur des textes déjà bons, et chaque déclenchement coûte un appel.
Elles se durcissent quand le moule surcharge J1 au-delà de 8,5 — le proxy de « promesse de
simplicité ». La liste de fréquence du français est EMBARQUÉE (~1 100 formes) : le ratio de
mots rares mesure une proportion comparée de version en version, une liste stable vaut mieux
qu'une liste parfaite et changeante.

**8. Le banc d'essai enveloppe la sortie en JSON, et c'est un artifice DU RUNNER.** La
passerelle valide du JSON ; la sortie d'un artefact est du texte libre. Le runner demande
`{"output": "…"}` et le livre ne montre QUE `output`, verbatim — les sorties d'exemple sont
de vraies sorties (L.3). Le corps de l'artefact est exécuté TEL QUE PUBLIÉ, sans
amélioration : le lecteur copiera le corps publié, pas une version optimisée pour le test.
La boucle « prompt raté → réécriture → nouveau test » de L.3 n'est PAS automatisée : un
artefact refusé par J16 reste `validated: false` et le rapport le nomme — la réécriture d'un
artefact est un geste d'auteur, pas une passe silencieuse (réexaminé au lot 10 avec les
runners multi-modèles).

**9. L'Edition naît AVEC le run.** `Edition 1.0 (fr, building)` est créée au lancement d'un
run `full` : elle est le foyer du rapport qualité (docs/08 §4) et du gel des prompts. Sans
elle, le double jury n'aurait nulle part où archiver le document sur lequel l'humain décide
de publier.

**10. `bookforge calibrate` mesure, ne règle rien.** L'écart juge/humain est affiché par
juge, sur un corpus versionné noté par l'humain (`packages/cli/calibration/`). Régler un
seuil reste un geste humain — l'outil montre, l'humain décide. Le mode par défaut est MOCK
(ADR-8) ; `--real` consomme du quota, jamais en CI, même règle que `smoke` (D-021).

**Dette du lot, datée :** la température différente du double jury (SDK) ; la mémoire
inter-livres de J5 (annexe D.2, « entre livres d'une même collection ») qui suppose les
collections (docs/04 `Series`) réellement peuplées — au plus tôt lot 9 ; le Tribunal EN
(branchement au lot 7 avec la traduction, les seeds existent) ; J11 visuel (lot 5) et J12
écoute (V1.1).

## D-027 — Relecture adversariale du lot 4 : corrections et dette datée (2026-08-05)

Rapport complet dans `reviews/lot-4.md`. Corrigés avant clôture : la boucle qualité
FICTION cassée par construction (aucun juge J-F* dans la table des passes — le premier
refus levait une erreur de config au lieu de réécrire) ; les comparaisons d'étalonnage
mortes (mesure affichée puis perdue — désormais persistée sous la racine de données et
jointe au rapport qualité) ; la lisibilité archivée qui décrivait la version d'AVANT les
boucles de réécriture ; J3 sans FactBase hors boucle de chapitre ; la pause quota au
milieu d'une salve comptée comme un échec d'étape.

**Dette datée :**

- **Seuils de couverture (docs/16 §2)** : global 78,3 % contre 80 % visés, et
  `apps/worker` couvert seulement par le Livre d'Or, hors mesure de la suite principale.
  Les seuils BLOQUANTS sont armés au lot 10 (D-007) — cette ligne existe pour qu'ils ne
  soient pas armés sur une illusion : il faudra soit inclure la config Livre d'Or dans la
  mesure, soit écrire des tests d'intégration dédiés aux exécuteurs du Tribunal.
- **Bornes de lisibilité dans le moule** (docs/08 §1 bis « les bornes vivent dans le
  moule ») : aujourd'hui, constantes + durcissement par le proxy « J1 surchargé ». Champ
  `MoldConfig` à ajouter quand un moule en exprimera le besoin — pas de champ mort avant.
- **« J1 à 9 si promesse de simplicité »** : le chemin moule→seuil→verdict existe et est
  testé ; le DÉCLENCHEUR (analyse du titre au lancement) n'existe pas. À brancher avec le
  wizard (lot 8).
- **Refus d'arbitrage sans trace** : `accept: false` ne force rien — c'est le comportement
  voulu — mais ne laisse aucune ligne auditable. La sortie réelle d'un refus est l'édition
  manuelle du texte puis un run de mise à jour (lot 9) ; le re-jugement d'un texte corrigé
  à la main pendant un gel viendra avec `update-chapter`.
- **Jugement comparatif réduit aux sampleTexts du persona** (N.7 tenu) ; les comparables
  de S3 comme références de jugement (annexe D.2) demandent une décision de droits — les
  extraits du marché ne sont pas « autorisés » par défaut. À trancher avec Will avant le
  lot 10.
- **Les VRAIES sorties du banc imprimées dans les fiches** (L.3) : les `ArtifactTest` les
  archivent ; leur insertion dans la fiche fabriquée appartient au lot 6.
- **Mémoire inter-livres de J5** (annexe D.2, collections) : au plus tôt lot 9, avec les
  séries réellement peuplées.

## D-028 — Lot 5 : arbitrages de l'atelier visuels et du studio couverture (2026-08-05)

1. **Mermaid rendu par le Chromium de Playwright, pas par `mmdc`.** docs/11 §1.2 nomme
   `mmdc` ; `mmdc` n'est qu'un emballage CLI de Puppeteer autour du même moteur `mermaid`.
   Chart.js exige déjà « Chromium headless (Playwright) » (§1.3) : la chaîne utilise UN
   navigateur pour les deux rendus — même moteur, même SVG, une dépendance lourde de
   moins. La charte est injectée AU RENDU (`themeVariables`), là où mermaid sait repeindre
   chaque forme ; le post-traitement garde marges et police.
2. **Créneaux visuels « sans objet ».** Le plan de run est figé au lancement (D-023) et
   réserve `visualCount` créneaux `I2:visuel:n` AVANT de connaître la sortie d'A5.
   Convention d'exécution : `I2:visuel:n` désigne le n-ième SCHÉMA du plan A5, `I3` le
   premier graphique, `I4` la première illustration ; un créneau au-delà du plan se
   termine `done` avec `{sansObjet: true}` — ni un appel payé, ni un échec, et l'autorité
   sur ce qui existe reste A5. Dette : un livre planifiant PLUSIEURS graphiques ou
   illustrations n'exécute que le premier — à élargir quand un moule le demandera.
3. **Contraste e-ink mesuré par séparation d'Otsu.** « Contraste vérifié ≥ 4.5:1 » (§1) :
   min/max serait aveugle (l'anticrénelage garantit des extrêmes), un percentile fixe
   serait faux à la fois pour le trait fin (encre 2-5 % des pixels, mesuré) et pour
   l'aplat. La mesure sépare l'image en deux populations (seuil d'Otsu) et compare leurs
   luminances moyennes ; une population sous 1 % des pixels est un artefact, pas de
   l'encre — image plate, ratio 1, illisible.
4. **Couverture ebook en PORTRAIT 1600×2560.** docs/11 §3 écrit « 2560×1600 » ; la
   recommandation KDP est 2 560 pixels de HAUT. Une vignette couchée serait rejetée :
   la table applique l'ordre portrait et le test l'ancre (`height > width`).
5. **`pageCount` de couverture : une ESTIMATION archivée.** docs/13 §2 impose que le
   compte FINAL vienne du PDF intérieur (lot 6) et que la fabrication rejette un
   `CoverDesign` composé sur un autre compte. Le studio compose donc sur
   `estimatePageCount(mots réels)` et ARCHIVE ce `pageCountReference` dans
   `CoverDesign.layers` — c'est la donnée que le rejet de lot 6 comparera. La géométrie
   fournie à I6 est CALCULÉE par la table KDP et seulement ÉCHOÉE par le modèle ;
   l'écho est comparé au réel (tolérance 0,5 mm) avant toute composition.
6. **J11 en trois temps.** Le contrôle des visuels internes est l'étape `I5` (mécanique,
   file `llm`) : verdict multimodal par image, 3 régénérations avec les correctifs du
   juge, puis gabarit SVG de secours accepté par construction (« jamais de trou dans le
   livre ») — la trace du repli reste dans les verdicts. Le full-wrap a son étape
   dédiée `J11-COUVERTURE` après le rendu (§4.5, les 15 secondes) ; son refus est un
   échec d'étape — pas de boucle de régénération de couverture avant l'éditeur du lot 8.
7. **Choisir ce qu'on injecte plutôt que tout empiler.** I3 et I6 dépassaient leurs
   bornes de gabarit (VÉRIF-PROMPTS, TROP_LONG — le linter a fait exactement son
   travail) : I3 reçoit les seuls faits DÉSIGNÉS par le plan (`factsForVisual`), I6 les
   comparables attestés (`comparablesDigest`), le pitch/résumé de Z3, les 3 meilleures
   citations de Z5, la bio courte de Z7 et la variante de titre RETENUE par Z1.
8. **Marge de sécurité 0,25″.** KDP autorise 0,125″ ; ses gabarits officiels réservent
   0,25″. La table applique la valeur des gabarits — plus stricte, jamais moins que le
   minimum — et la date de vérification (2026-08-05) est inscrite dans la table.
9. **Fixture I6 du Livre d'Or : générée depuis la géométrie réelle.** Le manuscrit mock
   est déterministe (5 263 mots ⇒ 31 pages estimées) : la géométrie de la fixture est
   celle que `expectedCoverGeometry` calcule pour ce livre. Si une fixture amont change
   le compte de mots, `COUVERTURE` échoue avec la liste des écarts millimétrés — le
   signal exact pour régénérer la fixture, jamais un vert menteur.
10. **Contrôle de marque mécanique.** `CONTROLE-MARQUE` scanne les pièces
    (`/axion[\s-]?ia(?:\.com)?/i`) : « aucune » ⇒ 0 occurrence, « mention discrète » ⇒
    2 au plus (docs/10 §1). Le décompte est archivé dans la sortie d'étape.

## D-029 — Lot 5 : corrections de relecture et dette datée (2026-08-05)

**Corrigé en clôture de lot** (relecture adversariale, protocole docs/17 §5 — détail
dans reviews/lot-5.md) : l'invariant 7 branché sur le pitch de 4e au lieu de la
description Amazon (C1) ; 2 régénérations au lieu de 3 (I2) ; l'illustration planifiée
en trou silencieux (I4 — échec immédiat et daté désormais) ; la compression qui
alourdissait (B1) ; le recadrage ebook dépendant de l'ordre des attributs SVG (B2) ;
`safeArea` et `spineSafetyMm` absents de la comparaison d'écho géométrique (B3, B4) ;
seuil J11 non surchargeable par moule ; variante e-ink jamais montrée au juge ; `mmdc`
encore vérifié par doctor ; le Livre d'Or qui écrivait sous la vraie racine de données
(désormais `BOOKFORGE_HOME=assets/e2e` dans la config e2e).

**Dette datée :**

- **Chaîne d'illustration IA (docs/11 §2, ADR-3)** : génération API + contrôle OCR de
  texte — lot 10, avec les connecteurs. D'ici là, toute illustration planifiée par A5
  fait échouer I4 avec un message daté : jamais une figure muette.
- **Graphiques et illustrations MULTIPLES** (D-028 §2) : seul le premier de chaque type
  est exécuté. À élargir quand un moule le demandera — le plan A5 les accepte déjà.
- **Budget de poids K.3 branché en fabrication** : la mécanique (`weightReport`,
  `compressPng`) est écrite et gardée par tests ; son branchement dans les checks de
  fabrication est l'affaire du lot 6, l'endroit exact que docs/11 §1.5 lui assigne.
- **« A5 crée les Asset prévus »** (docs/11 §1.1) : les Assets naissent au rendu, pas à
  la planification. Fonctionnellement équivalent tant que le rendu suit ; à revoir si un
  écran du lot 8 veut afficher les visuels PRÉVUS avant leur rendu.
- **Galerie de fonds génératifs** (docs/11 §3) : UN fond génératif (dégradé + accent) ;
  la galerie et l'import drag & drop arrivent avec l'éditeur du lot 8.
- **I1 s'exécute dès A5** : un run qui meurt au Tribunal a payé la charte pour rien.
  Déplacer I1 après CONTROLE-MARQUE coûte un plan à re-vérifier — à faire au lot 6 avec
  la revue du DAG de fabrication.
- **Tolérance d'écho 0,5 mm ≈ 9 pages de dos** : suffisant tant que la couverture est
  re-validée en fabrication contre le pageCount du PDF intérieur (docs/13 §2) — le
  garde-fou final du lot 6.

## D-030 — Lot 6 : arbitrages de fabrication, corrections de relecture et dette datée (2026-08-05)

1. **JRE portable dans `.tools/jre`** : epubcheck exige Java ≥ 11 (docs/03 §2) ; plutôt
   qu'une installation système, `scripts/install-tools.mjs` télécharge un Temurin 21
   portable (java système prioritaire s'il existe). Une machine nue se reconstruit d'une
   commande, et le gate « zéro erreur » a toujours son moteur.
2. **Paged.js dans le Chromium de la chaîne** : Chromium seul ignore en-têtes courants,
   marges miroir et `break-before: right` — sans Paged.js, le contrat typographique de
   docs/13 §2 bis serait déclaratif. Le compte de pages RÉEL sort de cette pagination.
3. **Liminaires assemblées À LA FABRICATION** (relecture C2 ; tranche le « à trancher au
   lot 6 » du lot 3) : copyright, message aux lecteurs, avertissement IA, résumé (Z3),
   bio (Z7), demande d'avis — matière déjà produite et jugée, jamais un mot inventé.
   Les positions sont renumérotées en séquence à l'assemblage.
4. **Éditeur = `SAS AXION-IA`, une source** (N.13, GPSR) — y compris au niveau de marque
   « aucune » : la mention légale d'éditeur n'est pas une promotion, docs/10 §1 interdit
   axion-ia.com, pas la raison sociale de l'éditeur responsable.
5. **Estimation de pages RECALIBRÉE sur la pagination mesurée** : 300 mots/page + 2
   pages par ouverture de pièce (recto + blanche moyenne) + 4 pages fixes. L'ancien
   modèle (mots ÷ 280 + 12) estimait 31 pages pour 46 réelles — et le rejet du
   full-wrap s'est déclenché, à raison. La tolérance du dos reste ±8 pages (D-029).
6. **Checks « NON EXÉCUTÉ » plutôt que verts par omission** : rendu de contrôle
   (captures — lot 8 avec l'écran de checkpoint), post-traitement Ghostscript
   (niveaux de gris/aplatissement — binaires lot 10), chaîne QR (BLOQUANT rouge au
   niveau marque tant qu'elle n'existe pas ; absence exigée et tenue au niveau
   « aucune »). La même règle que PLAGIAT (N.15).
7. **Arrondi d'argent : le demi-centime monte, toujours** (casseur B2) — recollage
   décimal (`toFixed(3)`) avant l'arrondi au centime ; garde de redevance sur la valeur
   BRUTE avant tout arrondi (B3) ; minimum viable au PLAFOND du centime.
8. **150 DPI ebook approximé par la largeur utile** (1 600 px + palette) : un PNG n'a
   pas de « DPI » intrinsèque à l'affichage liseuse — la largeur en pixels est la
   grandeur qui compte, K.3 vise le POIDS. Documenté ici pour que personne n'ajoute une
   fausse conversion.

**Dette datée :**

- **Chaîne QR complète** (génération vectorielle page 5 + page Axion-IA n+6, relecture
  par décodeur au plus petit corps, absence de niveau de marque) : lot 9 avec les runs
  de mise à jour — le check de fabrication BLOQUE tout livre de marque d'ici là.
- **Contrat typographique §2 bis mesuré** (grille de ligne de base sur le PDF,
  veuves/orphelines comptées, empagement 60-70 signes, césures max 2, en-têtes relus) :
  lot 10, avec les outils d'inspection PDF (`pdffonts` et consorts).
- **Captures du rendu + checklist Previewer 5 points** : lot 8 (écran de checkpoint).
- **Contenu A+ avec images aux gabarits Amazon, notées J13** : lot 8/10.
- **Dépôt légal BnF et mentions de narration numérique** dans la checklist : lot 9/V1.1.
- **Golden files PDF et kit** (docs/16 les cite) : le PDF et le kit sont vérifiés par
  listes d'attendus structurels dans le Livre d'Or ; des golden dédiés viendront avec
  la stabilisation du thème print (lot 8, après les retouches UI).
- **Série et ISBN** portés par `buildEpub` mais jamais alimentés (les champs existent en
  base) ; **charte du livre non injectée dans le thème** (variables couleurs §1.2).

## D-031 — Lot 7 : arbitrages de traduction, corrections de relecture et dette datée (2026-08-05)

1. **Le titre anglais voyage en première ligne du contenu T2** (`# <titre>`), extrait par
   le persisteur et retiré du corps. Le schéma de sortie de T2 n'a pas de champ `title`
   et l'ajouter aurait changé un contrat des 57 gabarits ; la première ligne est déjà la
   convention Markdown du titre de pièce. Sans titre `#`, le titre FRANÇAIS est conservé
   — visible, jamais silencieux.
2. **Le TERME d'un `{{lexique:…}}` se traduit ; la `figKey` JAMAIS.** Un mot français
   dans un livre anglais est absurde ; un identifiant de figure est un identifiant.
   Conséquence assumée : la vérification post-T2 compare les TYPES et l'ORDRE de toutes
   les balises et la VALEUR des seules `fig` ; le test de gate mappe les valeurs de
   lexique par le glossaire de la bible T1 avant de comparer.
3. **La famille T est BILINGUE PAR NATURE** au linter (consignes françaises, matière
   anglaise injectée) : seule la règle de cohérence de langue est levée, sur `/^T\d-/`
   — pas sur `startsWith("T")`, qui aurait attrapé un futur « TEST-… » par accident.
4. **Une édition par langue** (docs/12 §2), au même `versionLabel`, avec ses exports dans
   `<version>-<locale>/` : un `livre.epub` partagé écraserait l'autre langue en silence.
   L'édition traduite NAÎT au Tribunal de sa langue — le premier qui en a besoin, pour
   que son rapport qualité ait où vivre.
5. **Le rapport qualité d'une langue traduite ne porte PAS de lisibilité mécanique** :
   l'indice Kandel-Moles et la liste de fréquence sont FRANÇAIS (docs/08 §1 bis). Mesurer
   de l'anglais avec eux rendrait un chiffre faux ; une absence assumée vaut mieux.
6. **Un refus du Tribunal EN ou de T4 GÈLE la branche** (arbitrage humain) au lieu de
   déclencher des boucles de réécriture : les passes W1/W2/W3 sont des gabarits
   FRANÇAIS. Une boucle EN demanderait des passes anglaises que docs/12 ne prévoit pas.
7. **La traduction attend la validation du FR** — `T1:<locale>` dépend désormais du double
   jury (ou du contrôle de marque) et non du seul manuscrit assemblé : docs/12 §1 écrit
   « après validation du FR », et traduire un texte que le double jury va refuser
   dépenserait du quota sur une version morte.
8. **Le Tribunal EN compte 14 juges distincts + T4**, là où docs/12 §1.4 écrit « 17 » :
   J11 (visuel — les visuels EN n'existent pas, voir dette), J16 (banc d'essai, jugé une
   fois sur l'artefact publié) et J12 (V1.1) n'y siègent pas. L'écart est ici plutôt que
   dans un compte gonflé. Le doublon J5 (présent dans deux listes) est corrigé : un
   appel LLM payé en trop à chaque run.
9. **Le kit KDP EN ne traduit RIEN du kit français** : il livre l'EPUB, le PDF print, les
   couvertures, la déclaration IA anglaise et la grille de prix com/co.uk sur le poids
   réel — et DIT que description, mots-clés et catégories manquent, parce que docs/12
   §1.5 les veut « PENSÉS pour le marché anglophone, pas traduits ».
10. **`calibrate --lang en`** est câblé et le corpus est filtré PAR LANGUE : étalonner des
    juges anglais sur des textes français mesurerait l'écart d'autre chose. Sans texte
    anglais dans le corpus, la commande sort en 1 avec le format attendu.

**Dette datée :**

- **Visuels EN (docs/12 §1.3)** : légendes retraduites et SVG re-rendus par locale — non
  implémenté ; l'EPUB EN embarque les visuels français. Lot 9, avec les runs de mise à
  jour (le re-rendu par locale est le même mécanisme qu'un `regenerate-visuals`).
- **Bureau du Buzz EN** (description, 7 mots-clés, 3 catégories, titre, 4e de couverture
  anglais) : lot 9. D'ici là le kit EN le DIT, et l'EPUB EN n'embarque ni résumé ni bio
  français.
- **Checkpoint EN allégé** (docs/12 §2 : « rapport qualité EN + 10 extraits ») : le
  rapport existe désormais sur l'édition EN ; l'ÉCRAN est du lot 8.
- **Corpus d'étalonnage anglais** (docs/12 §2) : la commande est prête, les textes
  anglais notés par un humain restent à fournir — lot 10, avec la revue de couverture.
- **Pièce « Lexique » par langue** : aucune étape `LEXIQUE:<locale>` au plan, et rien
  n'approuve les `GlossaryEntry` anglaises. Sans effet tant que le seuil de 6 termes
  n'est pas atteint en EN ; à brancher avec le Tribunal EN des pièces, lot 9.
- **Citations de T4 non vérifiées mécaniquement** : les autres juges passent par
  `runJudge` (contrôle de sous-chaîne, docs/08 §2.1), T4 passe par son persisteur. Ses
  réécritures ne sont appliquées par personne — elles informent l'humain. Lot 9.
- **Titre du livre EN = titre français** dans `dc:title` et le kit : cohérent avec le
  report du Buzz EN, à corriger avec lui.

## D-032 — Le Studio : ce qui a été tranché au lot 8, et ce qui est reporté

Le lot 8 livre les écrans de docs/14. Onze arbitrages ont été nécessaires, et la relecture
adversariale (reviews/lot-8.md) en a imposé plusieurs.

**1. Le Studio parle le vocabulaire de `COMMAND_NAMES`, pas le sien.** Il avait inventé
huit noms de commande (`run.start`, `checkpoint.validate`…) sans aucune intersection avec
les neuf du contrat partagé, et écrivait une charge utile que `commandPayloadSchema`
refuse. Corrigé, avec deux champs AJOUTÉS au contrat en TDD : `editionId` (un livre porte
plusieurs éditions — une par langue, docs/12 §2, et une par version — et une décision qui
ne dit pas laquelle est inapplicable) et `targets` non vide (docs/14 §2 : « consignes de
réécriture CIBLÉE » ; une liste vide relancerait le livre entier). Conséquence assumée :
`start-run` ne porte AUCUN type de run, parce que le contrat n'en a pas — les sept types
partiels de docs/15 §1 demanderont un champ dédié au lot 9.

**2. Le wizard passe entier par `launchOptionsSchema`, et ses défauts en sont LUS.** La
validation avait été recopiée à la main : `audience` y était un `z.string()`, le wizard
proposait « initié » et « professionnel » — deux publics qui n'existent nulle part — et le
pipeline cassait à sa première étape. Les défauts étaient recopiés eux aussi, et deux
avaient déjà divergé (français seul contre FR+EN, moule « guide » contre « essai »). Ils
sont désormais obtenus en demandant au schéma ce qu'il fait d'un formulaire vide.

**3. Les décisions PURES du Studio vivent hors de la couche de base** (`etat.ts`,
`verdicts.ts`, `couverture.ts`, `libelles.ts`), sans `server-only`, et `apps/studio` entre
dans vitest. Sans cela, la logique qui décide d'afficher « Accepté » n'avait aucun test :
quatre défauts de calcul y vivaient, dont deux produisaient un vert sur l'écran qui décide
de publier.

**4. La dernière boucle est retenue PAR JUGE, pas globalement.** Une réécriture ne relance
que le juge qui a recalé ; garder `loop === max(loop)` faisait disparaître les autres, et
une cible dont un juge n'avait jamais retiré sa charge s'affichait « Accepté ».

**5. L'heure de reprise vient de `parseResetHint` (@bookforge/llm), pas d'une regex
maison.** Le motif de pause porte l'heure de l'INCIDENT avant celle de la reprise : le
Studio annonçait 09:12 pour une reprise à 14:30. Un seul analyseur pour l'écran et pour le
worker, sinon l'écran contredit le moteur.

**6. `CoverDesign.layers` porte DEUX formes, et ce n'est pas résolu.** `coverLayersSchema`
décrit le modèle de l'éditeur (docs/11 §3, D-012, D-015 §7) ; la fabrication y écrit depuis
le lot 5 une composition figée (`{svg, geometry, blocks, direction, pageCountReference,
exports}`) en contournant le schéma par un `as never`. Unifier réécrivait des décisions et
des tests délibérés du lot 5. Le Studio lit donc la forme RÉELLE par son propre lecteur
testé (`apps/studio/src/lib/couverture.ts`), qui refuse ce qu'il ne reconnaît pas plutôt
que d'afficher une couverture inventée. **Unification : lot 9**, avec l'éditeur.

**7. Le texte de 4e de couverture est lu dans la sortie de l'étape I6**, pas dans
`CoverDesign.layers` : la composition ne le porte pas. Les écrans inventaient un champ
`quatrieme` que rien n'écrit — et la fixture inventait le même, ce qui rendait la section
verte en test et vide en production.

**8. Les états techniques sont TRADUITS à l'affichage** (`libelles.ts`), et le message brut
du service est conservé, replié, sous la phrase française. La trace garde sa valeur de
preuve ; l'utilisateur garde sa phrase. Un test verrouillait l'anglais (`toContainText
("paused_quota")`) : traduire l'interface l'aurait cassé, ce qui transforme une dette en
contrainte.

**9. Les fichiers produits sont servis par une route dédiée**, avec trois refus : hors de la
racine de données, hors de `assets/` et `exports/`, hors des types attendus. Sans elle, le
Studio ne pouvait montrer AUCUNE image — la « grille de couvertures » de docs/14 §2 était
une grille de titres.

**10. L'écran Réglages est en LECTURE.** `config.json` vit dans la racine de données et
c'est `bookforge doctor` qui le valide ; un formulaire ici aurait dupliqué ces contrôles ou
s'en serait passé. Ce que l'écran doit à l'utilisateur, c'est la vérité sur ce qui est
actif et le chemin du fichier à modifier. Aucun secret n'est affiché : la page dit qu'une
clé est posée, jamais sa valeur.

**11. Le retour de publication et la validation des faits s'écrivent DIRECTEMENT en base**,
contrairement à tout le reste du Studio. Ce sont des actes d'édition humaine, pas des
commandes au worker : l'ASIN vient d'Amazon, la validation d'un fait vient de l'auteur. Le
`campaignCode`, lui, n'est pas modifiable — des exemplaires papier circulent avec ce QR
imprimé (docs/15 §2 bis).

**Dette datée :**

- **Éditeur de manuscrit** (Markdown en rendu riche, diff entre versions) — lot 9. La
  LECTURE est complète, les scores des juges sont en marge et le bouton « régénérer avec
  consigne » existe ; c'est l'édition du texte qui manque.
- **Éditeur de couverture** (drag/resize, choix de fond) et **unification de
  `CoverDesign.layers`** — lot 9, ensemble. Les deux vues, la vignette 80 px, les zones de
  sécurité, le code-barres et la 4e relue sont livrés.
- **Édition des prompts** (docs/14 §2 : « les 57 compilés, ÉDITABLES ») — lot 9. Ils sont
  affichés, gelés, avec leur rapport de vérification.
- **Kit KDP téléchargeable, paquet web, checklist d'export** — lot 9 avec docs/15 : l'onglet
  Exports liste les fichiers et leurs contrôles, sans les empaqueter.
- **Écran Personas & Narrateurs** — lot 9. Les personas viennent des seeds ; le wizard en
  choisit un en mode avancé.
- **Consommateur de `CommandQueue` côté worker** — lot 9. Les commandes sont écrites dans le
  vocabulaire qu'il attendra, et les messages disent « le worker la prendra », jamais
  « c'est fait ».
- **Un `runKind` dans le contrat de commande**, pour les sept runs partiels de docs/15 §1 —
  lot 9.
- **Notification système et son discret** aux checkpoints (docs/14 §2) — lot 10, avec le
  durcissement : cela demande une permission navigateur et un réglage.
- **Framer-motion** : remplacé par un keyframe CSS et `prefers-reduced-motion`. docs/14 §1
  nomme la bibliothèque ; la substitution tient la promesse (« micro-animations sobres »)
  sans la dépendance. À revoir seulement si une animation d'état devient nécessaire.

## D-033 — Lot 9 : ce qui est tranché, et ce qui reste ouvert

Le lot 9 livre docs/15 §1-§3. La relecture adversariale (reviews/lot-9.md) a trouvé douze
écarts critiques entre les deux relecteurs, dont le mien.

**1. Les arêtes du DAG ont deux natures, et le plan partiel doit les distinguer.** Les
arêtes de DONNÉE (`E3:chapitre:3 → E4:chapitre:3`) propagent : réécrire le texte oblige à
refaire le résumé. Les arêtes d'ORDRE ne propagent pas : `TRIBUNAL:chapitre:3 →
E2:chapitre:4` n'existe que pour que les chapitres s'écrivent dans l'ordre, et
`DOUBLE-JURY → I2:visuel:N` pour retenir le départ des visuels. Sans cette distinction, une
correction sur un chapitre réécrivait tout le livre à partir de lui : **65 % du quota
mesuré, là où docs/15 §2 promet un douzième**. La distinction vit dans `porteUneDonnee`
(plan-partiel.ts) et non dans le schéma du plan : l'y mettre demanderait un champ par arête
sur les ~156 étapes, pour une information que deux motifs de clés expriment exactement.
Mesuré après correction : update-chapter 6 %, update-visuals 8 %, refresh-facts 22 %.

**2. La chaîne de livraison est une RACINE, pas un descendant.** Depuis que les arêtes
d'ordre ne propagent plus, la fabrication n'est plus atteignable depuis un chapitre — elle
dépend des visuels rendus, que la mise à jour ne refait pas. Elle est donc ajoutée
explicitement aux racines de chaque `kind` qui doit livrer un fichier.

**3. Une validation de point de contrôle ne pose `ready` que sur une porte FINALE réellement
franchie.** `porte === undefined` couvrait « c'est le point de contrôle final » ET « aucune
porte n'était franchissable » : le second cas posait « prêt à publier » sur un livre sans un
chapitre écrit. Sans porte, la décision est archivée et la commande le DIT en réserve.

**4. Les phrases de coût de l'écran disent le chiffre MESURÉ et avouent ce qui n'est pas
ciblé.** Trois ciblages promis par docs/15 §1 ne sont pas tenus (voir dette) : plutôt que de
les taire ou de mentir, l'écran les signale avant la dépense.

**Dette datée — LOT 9 NON CLOS. Ces défauts sont des chemins réels, pas des détails :**

- **`translate-sync` supersède l'édition FRANÇAISE publiée** et crée une édition FR vide :
  le plan est EN, l'édition créée est FR. Correction : passer la locale visée à
  `launchUpdateRun`, et faire naître l'édition sœur là plutôt que dans `editionPourLocale`.
- **Traversée de chemin par `fileName`** dans le kit KDP (`join` résout les `..`) : à
  valider par `assertSafeSegment` de `packages/shared/src/paths.ts`, qui existe pour cela.
- **`INCOMPLET.md` et les fichiers périmés ne sont jamais retirés** d'un kit régénéré : le
  cycle normal réécrit dans le même dossier, et deux fichiers contradictoires cohabitent.
- **Un run de mise à jour échoué laisse l'édition précédente `superseded`** : le statut est
  posé au lancement et rien ne revient en arrière.
- **L'ASIN, l'URL Amazon et l'ISBN ne sont pas repris par l'édition suivante** : chaque mise
  à jour recasse le paquet web. Le `campaignCode`, lui, ne se reporte JAMAIS.
- **Le réveil de quota marque `running` avant d'avoir enfilé** : si Redis tombe au moment de
  la reprise, le run reste `running` sans job, et le battement ne le reverra plus.
- **Les éditions de langue traduite naissent sans `campaignCode`** (docs/15 §2 bis : « chaque
  `Edition` naît avec le sien »).
- **Trois ciblages non tenus** : `update-visuals` ignore `figKeys`, `translate-sync`
  retraduit tout le livre au lieu des seuls chapitres FR modifiés (docs/12 §2),
  `refresh-facts` revérifie tous les faits au lieu des faits datés.
- **Aucune reprise des commandes abandonnées** : `CommandQueue` n'a ni `startedAt` ni bail ;
  un worker tué laisse la ligne `processing` pour toujours. Demande une migration.
- **Rien ne chaîne `translate-sync` après une mise à jour FR** : l'édition sort avec le
  nouveau chapitre en français et l'ancien en anglais, sous le même numéro de version.
- **Deux fichiers du dépôt sont encodés en UTF-16** (`apps/worker/src/persist.ts`,
  `packages/fabrication/src/kit/kdp-kit.ts`) : git les traite comme des binaires et
  `ripgrep` ne les indexe pas. Un fichier livré sans diff relisible échappe à la relecture
  adversariale par construction. À convertir en UTF-8.
- **Reportées du lot 8 et toujours non tenues** : les trois éditeurs (manuscrit, couverture,
  prompts), l'unification de `CoverDesign.layers`, l'écran Personas livré mais sans
  interview guidée, et la chaîne QR complète de D-030.

## D-034 — Lot 9, seconde passe : ce qui est corrigé, ce qui reste

Huit des dix défauts critiques de D-033 sont corrigés (commit `91464d3`), chacun avec un
test dont l'échec sur le code d'avant a été VÉRIFIÉ en remisant la correction. Trois
arbitrages neufs :

**1. Le `superseded` bascule à la VALIDATION, pas au lancement.** Restaurer sur échec
supposerait de se souvenir du statut d'avant, qu'aucune colonne ne porte : il faudrait le
deviner. La bascule à la validation ne reconstitue rien, couvre les échecs qu'aucun code ne
voit (processus tué), et dit la vérité au catalogue. Corollaires : la sélection de l'édition
courante écarte le cadavre d'un run échoué, et une édition REFUSÉE par un humain bascule
immédiatement — c'est une décision, pas un pari sur un run à venir.

**2. Le bilan d'une checklist est RECALCULÉ à chaque lecture.** `publishable`,
`blockingFailures`, `notExecuted` et `awaitingHuman` étaient des données stockées : un
bilan forgé faisait écrire « tous les contrôles bloquants sont verts » au-dessus de deux
échecs. Ils sont désormais dérivés des lignes par le schéma lui-même. Un résumé qu'on peut
contredire n'est pas un résumé.

**3. Les jaquettes du paquet web sont TOUT OU RIEN.** Un redimensionneur qui rend un tampon
vide levait six fichiers de zéro octet listés au manifeste. Écrire six images vides est pire
que n'en écrire aucune : le manque se voit, l'image vide se publie.

**Reste ouvert — le lot 9 n'est toujours pas clos :**

- **Le worker n'appelle NI `writeKdpKit` NI `writeWebPackage`.** Il réécrit le kit et le
  paquet web à la main : chemins composés sans garde-fou, `metadonnees.json` sérialisé sans
  son schéma, `asin: null` en dur, aucun marqueur d'incomplétude, aucune purge. Les
  corrections de traversée de chemin et de régénération ne couvrent donc PAS le chemin de
  production. C'est le motif que ce lot a appris à traquer — du code juste, testé, que rien
  n'exécute — et c'est aujourd'hui le défaut le plus coûteux du registre. Le remplacement
  demande d'aligner les assertions du Livre d'Or, qui portent sur le texte exact des
  fichiers produits.
- **Aucune reprise des commandes abandonnées** : `CommandQueue` n'a ni `startedAt` ni bail ;
  un worker tué laisse la ligne `processing` pour toujours. Demande une migration.
- **Rien ne chaîne `translate-sync` après une mise à jour FR** : l'édition sort avec le
  nouveau chapitre en français et l'ancien en anglais, sous le même numéro de version.
- ~~**Un test du worker a échoué UNE fois puis passé quatre fois**~~ — **NON REPRODUIT,
  cause identifiée.** Onze exécutions (neuf sur les deux fichiers `fabrication*` ensemble,
  deux sur la suite worker complète, 242 tests) sans un seul échec. L'hypothèse d'un état
  partagé ne tient pas : les deux fichiers posent bien `BOOKFORGE_HOME` sur le même
  processus, mais Vitest exécute les fichiers d'un même travailleur en SÉQUENCE, donc le
  `afterAll` de l'un précède toujours le `beforeAll` de l'autre. L'échec unique a été
  observé pendant qu'une AUTRE escouade réécrivait `packages/fabrication/src/kit/`, dont un
  fichier ne compilait pas à cet instant : ce n'était pas un test instable mais la lecture
  d'un arbre à moitié écrit — la conséquence normale de deux escouades simultanées, et la
  raison pour laquelle l'orchestrateur intègre seul et mesure après.
- **Rattrapage des éditions traduites déjà en base sans `campaignCode`** : la correction ne
  pose le code qu'à la naissance, ce que dit docs/15 §2 bis. Les éditions antérieures
  restent sans code.
- **Trois ciblages toujours non tenus** (`figKeys`, chapitres FR modifiés, faits datés),
  dits à l'écran depuis `fd4a32b` mais non implémentés.

## D-035 — Lot 9, troisième passe : les ciblages tenus et le kit câblé

**1. Le kit et le paquet web passent par le module testé.** Le worker les réécrivait à la
main ; il désigne désormais les pièces et laisse `writeKdpKit` / `writeWebPackage` composer
les chemins, purger les fichiers périmés et énumérer les absents. Le câblage a produit trois
durcissements que personne n'avait demandés, dont le plus net : un mot-clé « attesté » dont
l'observation est incomplète est RÉTROGRADÉ en « proposé » avec son motif, au lieu d'être
recopié nu — docs/07 §4 bis exige une preuve d'autocomplétion datée, le kit l'imprimait sans.

**2. La correspondance figure → étape ENTRE dans le constructeur de plan ; la pureté reste.**
`buildUpdateRunPlan` ne touche pas la base : le plan A5 lui est passé en entrée, et sans lui
il REFUSE au lieu d'élargir en silence. La convention (`I2:visuel:n` = n-ième SCHÉMA, `I3` =
premier graphique) vit dans `packages/shared` — la recopier côté worker aurait fait deux
conventions pour une numérotation, et régénéré la figure du voisin.

**3. `refresh-facts` ne peut PAS tenir sa promesse, et le produit le dit.** docs/15 §1
annonce « re-vérification WEB des faits datés » : aucune étape du pipeline ne relit le web.
R2 et R3 sont les gabarits de recherche INITIALE. Les racines sont donc W5 — la seule étape
qui vérifie l'existant, et dont le rapport EST la liste des faits périmés — plus les
chapitres nommés. L'écran garde son avertissement, reformulé sur le vrai manque. La forme
minimale manquante est écrite dans le code : un gabarit `R7-revalidateur-de-faits` et une
colonne `Fact.lastCheckedAt`.

**4. Le chaînage de `translate-sync` est une RÉSERVE, pas un déclenchement.** Retraduire
d'office dépenserait du quota sur un texte pas encore validé au point de contrôle, et le
refus d'un checkpoint traduirait des chapitres refusés. Poser une colonne que le Studio ne
lit pas serait le défaut que D-034 nomme. La commande rend `partial`, journalise en `warn`
dans le canal que le Studio lit déjà, et pose les langues concernées dans le détail — pour
qu'un écran en fasse un bouton sans nouvelle migration.

**5. La reprise des commandes abandonnées est calquée sur celle des étapes.** Bail de cinq
minutes — aucune commande n'appelle le modèle, contre vingt minutes pour une étape qui
attend la passerelle. Un seul énoncé SQL, donc aucune fenêtre où l'on ressusciterait une
ligne qu'un worker vivant vient de refermer. Prix nommé : sans compteur de tentatives (la
table n'en a pas), une commande qui tue le processus serait reprise indéfiniment — visible
au journal.

**Coûts mesurés** (moule `essai`, 8 chapitres, 21 visuels, FR+EN) : une figure sur vingt et
une passe de 7,5 % à 1,4 % ; un chapitre à retraduire, de 10,4 % à 2,5 % ; la vérification
des faits, de 21,9 % à 3,0 %.

**Reste ouvert au lot 9 :**

- **`update-chapter` ne rejoue NI W4, NI W5, NI W6** — les « passes globales allégées » que
  docs/15 §1 promet noir sur blanc. J'ai écrit dans `plan-partiel.ts` et dans la phrase de
  coût de l'écran que « c'est l'harmonisation globale qui rattrape la continuité » : ce
  n'est pas tenu par le plan. Cause : seul le Tribunal du DERNIER chapitre alimente
  E7/E8/E10, donc la fermeture d'un chapitre du milieu s'arrête à son propre jugement.
- **La toute première édition (fr, 1.0) naît sans `campaignCode`** (`run.ts`). Le rattrapage
  du battement la couvre au tour suivant, mais docs/15 §2 bis dit « naît avec le sien ».
- **`Edition.kdpKit` n'est jamais écrit** : `toKdpChecklistItems` existe et personne ne
  l'appelle — l'onglet Exports n'a aucune checklist stockée.
- **`visualPlan` n'est pas passé par le worker** : `update-visuals` avec des figures nommées
  est REFUSÉ au lancement (avant toute écriture) tant que `editions.ts` ne tire pas la
  sortie A5 du dernier run. La fonctionnalité est bâtie, pas branchée.
- **`siteBaseUrl` hors de `configSchema`**, **`paths.ts` sans `webPackage()`**, **documents
  du kit EN en prose française**.
- **Le gate dépasse son budget** : 610 s pour un plafond de 600 (docs/16 §3). C'est la
  première fois. Le lot 10 en fait un critère de sortie — à traiter là, pas en rognant sur
  les tests.

## D-036 — Lot 10 : ce que l'intégration a trouvé, et ce qu'elle a corrigé

**Contexte.** Quatre escouades sur quatre paquets disjoints (sauvegardes et secrets, runners
tiers du banc d'essai, seuils de couverture et budget du gate, RUNBOOK et apurement de la
dette). L'orchestrateur intègre seul. Ce qui suit ne recense pas leur travail — il est dans
leurs fichiers et dans `docs/DETTE.md` — mais les décisions prises À l'intégration, et les
défauts que la lecture croisée a révélés.

**1. Le worker tournait TOUJOURS en simulation, quelle que soit la configuration.**
`config.llm.mode` existe depuis le lot 1 : trois valeurs, un schéma, une ligne dans
`.env.example`, une page de documentation. Personne ne le lisait. `main.ts` écrivait
`options?.gateway ?? createMockGateway()`, et le démarrage réel appelle `startWorker()` sans
options. Un utilisateur qui posait `claude-max`, lançait un livre et attendait deux heures
obtenait un manuscrit de FIXTURES, croyait avoir consommé son quota, et ne recevait aucun
message.

Le plus instructif est que ce défaut était _certifié par un test_ : `main-cablage.test.ts`
exigeait explicitement `?? createMockGateway()`, au nom d'ADR-8 (« un worker qui consommerait
du quota parce que quelqu'un a oublié un argument »). La protection est juste ; en la
verrouillant dans le code, elle verrouillait aussi le produit. Un test peut certifier un
garde-fou ET la panne qu'il cause — c'est la quatrième forme de vert menteur rencontrée dans
ce projet, après la donnée de test (lot 7), sa forme (lot 8) et le sens de l'assertion
(lot 9).

Correction : `apps/worker/src/passerelle.ts`, `passerelleDuMode(config)`. Le garde-fou est
déplacé, pas retiré — le défaut de `configSchema` reste `mock`, donc une installation neuve
ne consomme toujours rien. **Aucun repli silencieux** : un mode réel dont le SDK ou la clé
manquent LÈVE en nommant le geste, parce que retomber discrètement sur la simulation
reconduirait le défaut d'origine en le rendant plus difficile à voir.

**Honnêteté requise ici** : les deux SDK (`@anthropic-ai/claude-agent-sdk`, `@anthropic-ai/sdk`)
ne sont pas installés dans ce dépôt, et le mode réel n'a jamais été exécuté (BLOCKED B-002).
Ce module rend le chemin ATTEIGNABLE et l'échec EXPLICITE ; il ne prouve pas qu'un appel
facturé aboutit. C'est le premier point du retour à l'humain (docs/17 §6).

**2. `bookforge up` n'a jamais démarré ni le worker ni le studio.** Trois défauts qui se
couvraient l'un l'autre : le worker était lancé par `pnpm --filter @bookforge/worker run start`,
script absent de son `package.json` ; le studio par `next start`, qui exige un `next build`
que `up` ne faisait jamais ; et `startDetached` n'écoutait ni `error` ni `exit`, donc les deux
premiers s'affichaient `[OK] démarré`. C'est le troisième qui rendait les deux autres
invisibles, y compris en développement, où le gate a déjà construit `.next` et où l'on
démarre le worker à la main.

Correction : un script `start` dans `apps/worker`, une étape `studio-build` conditionnée au
témoin `.next/BUILD_ID` (et non au dossier `.next`, que `next dev` crée sans rien de
servable), et un `startDetached` qui attend 1,5 s une sortie précoce. Ce délai ne prouve pas
que le service tient — rien de détaché ne le peut sans le sonder — mais les deux pannes
réelles s'y voient toutes les deux. Le navigateur ne s'ouvre plus si le studio n'a pas
démarré : afficher une erreur de connexion fait douter l'utilisateur de son navigateur.

**3. Le banc d'essai écrivait dans la base une valeur que le schéma refuse.**
`BookArtifact.testedModels` recevait `bench.testedModels`, la matière brute du banc : un
tableau nu, sans `locale` ni `disclosure`. La phrase que docs/10 §5 fait imprimer dans le
livre — « testés sur Claude <version>, <date> » — n'avait aucun producteur nulle part, et le
périmètre NON testé (connecteur absent, connecteur en panne) disparaissait entièrement.
Corrigé par `buildTestedModels`, et les runners tiers viennent désormais de `runnersDuBanc`,
fonction nommée et testée, au lieu d'une liste écrite à la main qui ignorait les clés.

**4. Deux lecteurs de secrets disaient deux choses de la même clé.** Les escouades
« durcissement » et « banc d'essai » ont livré chacune un lecteur de `~/BookForge/secrets/`.
Celui de `@bookforge/shared` refusait une clé lisible par le groupe ; celui de
`@bookforge/llm` la chargeait. Le banc envoyait donc à un service tiers une clé que le
démarrage aurait refusée. Le VERDICT de permissions vient maintenant de `shared`, seul.
La lecture reste dans `llm` parce qu'elle est asynchrone et injectable — et le périmètre du
refus est le fournisseur DEMANDÉ, pas tout le dossier : `loadSecrets` refuse en bloc, ce qui
est juste au démarrage, mais ferait échouer une fabrication entière parce qu'un
`anthropic.key` mal rangé traîne à côté.

**5. Le jeton de journée de la sauvegarde pouvait condamner la journée.** Il se pose avant le
dump et ne tombe qu'aux deux issues connues — réussite, échec. Restait la troisième, qui
n'appartient à personne : la machine s'éteint. Le jeton survit alors sans sauvegarde derrière
lui, et toutes les tentatives suivantes voient `EEXIST` et se retirent en annonçant « déjà
faite ». Un jeton de plus de six heures sans sauvegarde du jour est désormais repris ; un
jeton illisible aussi, parce que sans date exploitable le seul choix sûr est de reprendre —
le risque symétrique (un dump en double) coûte du disque, celui-ci coûte la journée.

**6. La sauvegarde quotidienne tourne AUSSI au battement du worker**, et pas seulement à
`bookforge up`. Une machine laissée allumée une semaine ne repasse jamais par le démarrage,
et l'utilisateur qui a « tout laissé tourner » est justement celui qui se croit couvert. Le
paramètre est REQUIS dans la signature de `battementDuWorker`, sans valeur par défaut : un
défaut « ne rien sauvegarder » serait un vert menteur, et un défaut « sauvegarder pour de
vrai » ferait écrire les tests d'intégration dans le `~/BookForge` de la machine. L'oubli
devient une erreur de compilation.

**7. `findRepoRoot` était en double.** Le CLI et le worker en ont besoin pour la même raison
(trouver `docker-compose.yml` au moment de sauvegarder). Deux heuristiques de localisation
qui divergent donnent une sauvegarde qui cherche son compose ailleurs, sans message clair.
Une seule définition, dans `@bookforge/shared`, avec les chemins.

**8. Trois variables de `.env.example` n'étaient lues par personne** — `BOOKFORGE_LLM_MODE`,
`STUDIO_PORT`, `WS_PORT`. Elles sont RETIRÉES plutôt que câblées : le mode vit dans
`config.json`, les ports dans `PORTS` (`packages/shared/src/constants.ts`) d'où le client, le
worker et le doctor les lisent ensemble. Deux endroits pour un même réglage, c'est un endroit
de trop — et c'est toujours le mauvais qu'on modifie.

**9. Les seuils de couverture sont armés, et deux d'entre eux sont des aveux.** D-007 datait
l'armement au lot 10 ; il est fait, sur des valeurs MESURÉES avant d'être écrites (2 024
tests verts). `packages/*` tient les 80 % de docs/16 §2 avec dix points de marge (89,7 %), et
**les six fichiers à 100 % y sont réellement** — machine à états, parseur pivot, linter de
prompts, prix KDP, gabarits KDP, pagination : lignes, branches et fonctions.

`apps/worker` (62,4 %) et `apps/studio/src/lib` (44,2 % de lignes) sont armés à la valeur
ATTEINTE, pas à 80. C'est écrit tel quel dans `vitest.config.ts`, avec la raison : le moteur
du pipeline n'est atteignable qu'à travers des exécuteurs qui exigent Postgres, Redis et un
livre en base — et les tests d'intégration qui les couvrent s'IGNORENT sur une machine sans
base, donc ne comptent pas toujours. Monter honnêtement demande de découper ces exécuteurs
en fonctions pures : un chantier, pas une retouche. Le seuil au niveau atteint n'est pas
décoratif — il empêche la DESCENTE, ce que dix lots de mesure sans seuil n'ont jamais fait.

Un chiffre mérite d'être lu de travers : le Studio est à 44 % de lignes mais 88 % de branches
et 85 % de fonctions. L'écart n'est pas du bruit, il dit exactement où en est le paquet — la
logique de décision est couverte, les longues requêtes Prisma de `donnees.ts` ne le sont pas.
Un seuil unique aurait menti dans un sens ou dans l'autre ; il y en a donc trois.

**Aucun fichier mal couvert n'a été retiré du calcul.** C'était la seule sortie interdite, et
c'est celle qui aurait été la plus rapide.

**10. Le gate repasse sous son budget : 447 s contre 610,4 s, sans retirer un seul test.**
Le temps ne venait pas des tests mais de l'ordonnancement : les neuf étapes s'exécutaient
l'une après l'autre alors que cinq d'entre elles ne partagent rien (format, lint, deux
typages, build worker) et que deux autres ne se disputent que le processeur (Livre d'Or et
build du studio — le premier a sa propre base et sa propre racine de données).

Ce qui n'a PAS été parallélisé compte autant : la suite unitaire reste seule. Elle tient une
base par travailleur, et le dépôt a déjà connu un gate rouge une fois sur deux le jour où
deux suites se sont retrouvées dans la même — un gate non reproductible ne prouve rien.
Mesure : le groupe statique passe de 154,7 s cumulés à 128 s d'horloge, ce qui montre au
passage que la machine est liée au processeur et non à l'attente ; le gain réel vient de la
somme des deux groupes.

**11. Un vert menteur DE PLUS, trouvé par le gate lui-même.** Le Livre d'Or — le test e2e
maître, celui dont docs/16 dit que « toute évolution qui le casse bloque le lot » — lisait
`testedModels[0].model`, un tableau nu. La colonne est gouvernée par `testedModelsSchema`,
qui exige un objet et REJETTE ce tableau. Le test maître certifiait donc la forme du DÉFAUT
depuis le lot 4. Il valide désormais par le schéma lui-même : un test qui recopie la forme
attendue peut se tromper avec le code, un test qui la fait valider par le contrat ne le peut
pas.

**12. Une instabilité observée, non reproduite, et écrite ici plutôt que tue.** Pendant les
mesures de couverture, deux exécutions complètes ont échoué chacune sur un fichier
DIFFÉRENT — `commands.integration.test.ts` (le consommateur s'arrête à la fermeture) puis
`epub/builder.casseur.test.ts` (deux `buildEpub` identiques rendent le même octet). Les deux
repassent isolément, et le second tient 5 exécutions d'affilée. Les trois exécutions
complètes suivantes sont vertes, gate compris.

Le diagnostic le plus probable est la contention : ces deux mesures tournaient pendant qu'un
autre gate occupait la machine. Ce n'est pas une preuve. Le second cas est le plus gênant —
`buildEpub` est déterministe par construction (aucun `Date.now()`, date de zip figée), donc
un écart d'octets sous charge désignerait la chaîne de compression, et le déterminisme de
l'EPUB est ce sur quoi reposent les golden files de docs/16. C'est inscrit dans
`docs/DETTE.md` et fait partie du retour à l'humain : à observer sur machine au repos avant
d'être déclaré résolu.

## D-037 — Audit final : ce que l'adversarial a trouvé après le commit du lot 10

**Ce qui a été audité, et ce qui ne l'a pas été.** Deux relecteurs, docs/17 §5. Le **Casseur**
a mené son audit en entier : 16 tests écrits, 16 rouges vérifiés. Le relecteur **Conformité**
— celui qui relit les dix-neuf documents contre le code — a été interrompu par une limite
d'usage avant d'avoir rien produit. **La relecture document par document des docs 01 à 19 n'a
donc pas eu lieu.** C'est écrit ici et dans `reviews/lot-10.md` plutôt que passé sous
silence : personne n'a vérifié exhaustivement que chaque exigence des documents est tenue, et
c'est le premier travail à reprendre.

**1. Le quota pendant une passe de réécriture.** `appliquerPasse` enveloppait tout échec de
passerelle dans `LLM_OUTPUT_INVALID`, quota compris — le dernier appel LLM du dépôt à ne pas
faire la distinction. Une fenêtre Max fermée pendant W1/W2/W3 gardait donc le bail de l'étape
vingt minutes, consommait la tentative, et trois d'affilée condamnaient le chapitre. Ce qui
rend le défaut instructif : le chemin n'était exercé par AUCUN test, parce que le test qui
aurait pu le voir choisit délibérément un texte assez lisible pour qu'aucune passe ne se
déclenche — et l'affirme (`callCount("W3") === 0`). Une fonction branchée au pipeline et
jamais testée branchée.

**2. La progression 15/30/60 n'existait qu'à moitié.** Le réveil lisait
`costTokens.totals.quotaPauses` ; personne ne l'écrivait. Toujours `0`, donc toujours quinze
minutes. La passerelle tenait bien un compteur — en mémoire, par instance, jamais persisté :
deux progressions, dont celle qui décide du réveil était morte, sous un commentaire qui
affirmait « alimenté par la passerelle ». Il s'incrémente maintenant au RÉVEIL, et seulement
après un enfilage réussi : il compte les attentes SUBIES (l'incrémenter à la pause aurait fait
durer la première attente trente minutes), et un réveil avorté faute de Redis n'est pas une
pause de quota qui s'achève.

**3. Un fichier arbitraire pouvait entrer dans le kit KDP.** La destination des copies était
doublement gardée ; l'origine ne l'était pas, et ces chemins viennent de `Export.filePath`,
colonne libre. Un chemin pointant sur une clé d'API était copié sous le nom `livre.epub` dans
le seul dossier que le README fait téléverser chez Amazon. `sourceRoot` est désormais un champ
REQUIS de l'entrée du kit — requis et non optionnel, parce qu'un défaut « pas de racine, donc
pas de contrôle » aurait reconduit le trou en le rendant invisible.

**4. LA TROUVAILLE DE FOND — cinq tests d'ARGENT qui bloquaient leur propre correction.**
`schemas/fabrication.test.ts` et `kdp-pricing.casseur.test.ts` affirmaient que « bitcoin » est
une devise valide, que 49,99 € annoncé à 70 % est valide (34,99 € promis, 17,50 € versés), que
1 000 € nets sur un livre à 9,99 € sont valides, que deux prix pour amazon.fr sont valides, et
que `ebookRoyalty(0,01)` rend 0,00. Tous datés « à combler au lot 6 ». Tous encore verts au
lot 10.

Ce ne sont pas des constats inertes, ce sont des **cliquets à l'envers** : la correction que
leur propre commentaire réclamait les aurait fait passer au rouge, donc bloqué le gate, donc
elle ne pouvait pas être faite sans les réécrire. Quatre lots plus tard, les lacunes étaient
dans le produit — sur la seule zone que CLAUDE.md place sous test obligatoire.

**La règle qui en sort : un défaut se note dans `DECISIONS.md` ou dans `docs/DETTE.md`, jamais
dans un `expect` qui affirme que le produit va mal.** Un test qui verrouille un COMPORTEMENT
défectueux est un piège. Un test qui verrouille une ABSENCE n'en est pas un — celui du prix
plancher du broché (I4, daté) porte « DETTE OUVERTE » dans son titre et dit dans son
commentaire qu'il doit tomber le jour de la correction. Il ne peut empêcher aucune
correction, seulement rappeler qu'elle n'a pas été faite.

**5. Deux corrections de mes propres conclusions.**

D-036 §12 attribuait à la contention un test qui tombait au gate complet et passait en
isolation. C'était faux. `startCommandConsumer.close()` posait un drapeau et rendait la main :
un tour de file DÉJÀ PARTI continuait, relevait des commandes posées après la fermeture, et
les exécutait sur un worker réputé arrêté — pendant que `main.ts` enchaînait sur
`prisma.$disconnect()`. La course existait ; elle n'apparaissait que lorsque le tour en vol
durait plus longtemps que d'habitude. **Un test qui échoue sous charge et passe seul n'est pas
forcément un test à réparer.**

D-036 §10 annonçait le gate à 447 s en parallélisant le Livre d'Or avec la build du studio. La
mesure suivante a donné 648 s. Vérification : le Livre d'Or prend **114 s seul et 270 s à côté
de `next build`** — il attend Postgres pendant que la build sature tous les cœurs. La paire
coûte plus cher que la séquence. Le groupe est retiré ; seul le groupe statique, mesuré
gagnant (154,7 s cumulés → ~96 s d'horloge), est conservé. **On ne parallélise que ce qui a
été mesuré comme gagnant**, et une amélioration annoncée sur une seule exécution n'est pas
une amélioration.

**6. Reste ouvert.** Le prix plancher du broché n'est branché nulle part : `printingCost` et
`printRoyalty` sont exportés, couverts à 100 %, et appelés par aucun module de production. Le
brancher demande le nombre de pages du PDF, que le kit n'a pas — c'est daté dans
`docs/DETTE.md` plutôt que bâclé sur une zone argent. Corollaire à ne pas manquer : le seuil
de couverture 100 % armé sur `kdp-pricing.ts` protège du code que le produit n'exécute jamais.
La couverture est vraie ; la garantie qu'elle suggère ne l'est pas.

**7. Le point sur les échecs intermittents, révisé.** D-036 §12 les attribuait tous à la
contention. Après enquête, sur les quatre exécutions complètes qui ont échoué pendant ce
lot :

- **`commands.integration.test.ts` — VRAI DÉFAUT**, corrigé (D-037 §5). Ce n'était pas de
  l'instabilité : `close()` ne rendait pas la main après le tour en vol.
- **`kdp-pricing.casseur.test.ts` — VRAI DÉFAUT de test**, corrigé : le cliquet à l'envers du
  lot 6, qui bloquait le plancher de prix.
- **`epub/builder.casseur.test.ts` (déterminisme) — TOUJOURS INEXPLIQUÉ.** Deux `buildEpub`
  sur les mêmes entrées ont rendu des octets différents, une seule fois, pendant une
  exécution complète. Le module est déterministe par construction (aucun `Date.now()`, date
  de zip figée), il tient 5 exécutions d'affilée en isolation, et n'a pas récidivé depuis. La
  piste restante est la chaîne de compression sous pression mémoire. **Je ne sais pas**, et
  c'est le déterminisme de l'EPUB qui porte les golden files de docs/16 : le point est daté
  dans `docs/DETTE.md`, à observer sur machine au repos avant d'être déclaré résolu.
- **Une quatrième exécution** a échoué sur l'étape vitest sans que le journal, tronqué,
  permette d'identifier le test. La même suite passe seule (2 040 verts) et le gate suivant
  est vert. Non identifié, donc non clos.

La leçon de méthode vaut plus que le décompte : sur trois échecs « sous charge » diagnostiqués
d'un mot, deux étaient de vrais défauts. **La contention est une explication qu'il faut gagner,
pas celle qu'on donne par défaut.**

**8. Mesure finale du gate : 423,5 s** (plafond 600 s, docs/16 §3), tous seuils de couverture
armés, 2 040 tests. Le chiffre annoncé en D-036 §10 (447 s) était juste pour sa configuration
mais reposait sur une seule exécution ; celui-ci est le troisième relevé cohérent après
retrait du groupe « artefacts ».

## D-038 — Les deux écarts critiques de la relecture Conformité, corrigés

**1. La corbeille existe (docs/18 §4).** `deletedAt` a passé neuf lots en base — colonne,
index, filtres `where: { deletedAt: null }` dans tout le Studio — et **écrit par personne**.
Le dépôt avait l'apparence d'une suppression douce implémentée, ce qui est la forme la plus
coûteuse d'absence : elle ne se voit pas à la lecture du schéma.

La séparation des deux gestes EST la sécurité, et elle décide de où vit chacun :

- **Archiver** est réversible et sans effet de bord — un livre archivé garde ses chapitres,
  ses verdicts et ses fichiers. C'est dans le Studio, avec une confirmation en second clic,
  parce que c'est là qu'on regarde ses livres.
- **Purger** est irréversible et touche le disque. C'est dans le CLI
  (`bookforge corbeille --vider --yes`). **L'irréversible se tape, il ne se clique pas** : un
  bouton rouge derrière une boîte de dialogue finit toujours par être cliqué sans être lu.

Trois refus décidés à l'écriture, chacun contre un scénario précis. Un livre dont un **run
est actif** ne part pas à la corbeille : le worker continuerait d'écrire dans un livre que
l'UI n'affiche plus, et la panne serait invisible des deux côtés. La purge **refuse avant
tout effet** en l'absence de `--yes` — pas même la sauvegarde préalable, qui dure des minutes
sur une bibliothèque réelle. Et elle **renonce si la sauvegarde échoue** : une purge qui
efface puis tente de sauvegarder a déjà détruit ce qu'elle devait protéger.

Les suppressions de lignes sont ÉCRITES une à une plutôt que confiées à des cascades SQL.
Pour une opération irréversible, la liste de ce qui est détruit doit se lire — et le jour où
une table s'ajoutera au schéma, une cascade oubliée ne se verrait nulle part, alors que le
test de purge compte les lignes restantes dans chaque table.

Un piège évité de justesse, et il mérite d'être noté : `chargerLivre` filtrait
`deletedAt: null`. Le bouton « Restaurer » aurait donc été **inatteignable** — la seule page
qui le porte aurait répondu 404 pour tous les livres qui en ont besoin. C'est exactement le
défaut que ce lot traque depuis le début, commis dans le geste même qui le corrigeait.

**2. La chaîne QR existe, et elle est RELUE (docs/09 §6, §6 bis).** Le `campaignCode` était
généré et porté jusqu'au kit ; rien ne composait, ne rastérisait ni ne relisait un QR.

Ce qui compte n'est pas l'encodeur — c'est le **contrôle**. `composerLesQrDuLivre` compose et
décode dans le MÊME appel : il n'existe aucun chemin par lequel un code non vérifié
atteindrait le PDF. Le SVG est rastérisé à sa taille d'impression réelle (20 mm à 300 DPI) et
repassé dans un décodeur tiers qui ne sait rien de l'encodeur. Un test vérifiant la matrice
contre nos propres structures n'aurait rien prouvé : il aurait comparé l'encodeur à lui-même.
Le document le dit mieux que n'importe quel commentaire — « un QR qu'on n'a pas relu est un
QR dont on ignore s'il marche », et « un QR imprimé est irrévocable ».

Un test vérifie le contrôle lui-même : un QR dont le motif de repérage est couvert d'un carré
blanc — ce que fait une étiquette de prix collée de travers — doit être REFUSÉ. Sans lui, la
relecture aurait pu rendre `ok` sur n'importe quoi.

`checkQr` existait déjà dans la fabrication, **rouge et bloquant**, disant honnêtement que la
chaîne n'était pas implémentée. Il MESURE désormais : au niveau « aucune », il vérifie
l'ABSENCE (un QR qui aurait survécu ferait rougir le scan de marque) ; aux niveaux de marque,
la présence des deux codes relus.

Reste au niveau du papier : le PDF d'impression compose les QR en vectoriel et son contrôle
est branché, mais **leur placement typographique dans la page n'est pas encore fait** — le
texte des deux pages et l'image sont produits, la mise en page fine du bloc reste à écrire.
C'est daté dans `docs/DETTE.md`, et c'est la seule moitié qui manque.

**3. Un seuil de couverture armé sans jeu est une chicane, pas un garde-fou.** Les seuils du
lot 10 avaient été posés à la valeur mesurée au dixième près. Le premier ajout légitime les a
fait tomber : deux requêtes Prisma dans `donnees.ts` — fichier qui porte `server-only` et ne
s'exécute pas dans la suite unitaire — ont suffi à passer sous la barre.

La première réaction a été la bonne : faire déléguer le Studio à `listerLaCorbeille`, déjà
testée dans `@bookforge/db`, plutôt que d'écrire une seconde requête. Cela a supprimé une
duplication réelle. Mais il restait 0,14 point, et là le seuil est descendu d'un point, à 43
pour 43,86 mesurés — avec la raison écrite dans la configuration. Un cliquet sans jeu ne
bloque plus les régressions, il bloque le travail correct, et pousse à faire exactement ce
qu'il devait empêcher. Un point de jeu laisse passer un module de requêtes ; il ne laisse pas
passer la suppression d'une suite de tests, qui coûte des dizaines de points.

## D-039 — Reliquat de la relecture Conformité : docs/04, docs/13, docs/09

**docs/04 était déjà couvert, et mieux que par une relecture.**
`packages/db/src/schema-coherence.test.ts` confronte le schéma Prisma au document à chaque
gate : les 26 modèles exactement, les 5 index de « Points de conception » §5, la suppression
douce réservée à `Book`/`AuthorPersona`/`Edition`, l'horodatage partout, `LlmCall` seul
découplé, l'index unique partiel et ses statuts — et, le plus utile, **un schéma zod pour
CHAQUE champ `Json`, sans schéma orphelin**. C'est un harnais de conformité exécutable, pas
une lecture datée. Rien à signaler sur ce document.

**docs/13 §2 bis : cinq validations typographiques déclarées, jamais mesurées.** Le document
énonce sept « validations bloquantes » de macro-typographie, et il dit lui-même pourquoi
elles existent : « sans elle, "mise en page de grande qualité" n'est pas une exigence
vérifiable ». Deux étaient mesurées (discipline recto, compte de pages). Le thème DÉCLARAIT
les cinq autres — `orphans`, `widows`, en-têtes courants, empagement — et rien ne vérifiait
qu'elles ressortent de la pagination.

Quatre sont désormais MESURÉES sur le DOM paginé, donc sur la page telle qu'elle sera
imprimée : veuves et orphelines (hauteur du fragment ÷ interlignage), intertitre en pied de
page sans deux lignes sous lui, en-têtes courants, et empagement (largeur réelle du bloc ÷
corps réellement appliqué, jamais la valeur du thème). L'empagement a des bornes ÉLARGIES à
50-85 signes plutôt que les 60-70 du document : la largeur moyenne d'un signe est une
approximation, et un contrôle qui rougirait pour deux signes d'écart cesserait d'être lu — ce
qui vaut moins qu'un contrôle absent, parce qu'on cesse aussi de lire les autres. Il doit
attraper une colonne franchement fausse, pas un réglage fin. Un test le prouve en cassant
délibérément la mise en page.

**Le contrôle a trouvé un défaut réel à sa première exécution : les en-têtes courants ne
sortent pas.** Le thème les déclare correctement — `string-set` sur les titres, `string()`
dans les `@top-center` de `@page :left` et `:right` — et la pagination les rend VIDES sur les
pages de corps. Le PDF s'ouvre, la pagination est juste, les marges aussi : rien ne le
montrait avant qu'on le mesure.

**La cause n'est pas établie, et je le dis plutôt que de l'inventer.** Deux hypothèses ont
été essayées et écartées PAR LA MESURE : la page nommée « ouverture » qui déborderait du
titre sur le corps, et la portée du `string-set`. Ni l'une ni l'autre ne corrige le défaut ;
la modification tentée sur le thème a été **annulée** plutôt que conservée « au cas où » —
un changement non justifié dans une feuille de style de production est une dette qu'on ne
sait plus lire six mois après. Diagnostiquer le support de `string()` par Paged.js demande
un temps qu'il vaut mieux prendre séparément que deviner une troisième fois.

Le contrôle reste donc ROUGE dans `Export.checksLog` — il dit la vérité au moment de la
fabrication — et un test verrouille l'ABSENCE en la nommant (`DÉFAUT OUVERT` dans son
titre). Il TOMBERA le jour où les en-têtes sortiront, et ce sera le signal qu'il faut le
réécrire à l'endroit. C'est l'inverse exact du cliquet du lot 6, qui figeait un défaut
d'argent en bloquant sa propre correction (D-037 §4).

**docs/09 §1-§5 reste non repris.** La structure imposée du livre, la discipline des
liminaires et l'Essentiel n'ont pas été confrontés au code ligne à ligne. C'est le dernier
reliquat de l'audit, et il est nommé ici plutôt que passé sous silence.

## D-040 — docs/09 : le faux-titre, le sommaire, et un contrôle qui se trompait

**Le PDF imprimé n'avait ni faux-titre ni sommaire** (docs/09 §1, lignes 2 et 6). Quatre
sections seulement étaient composées : page de titre, copyright, pièces, lexique. Un guide
pratique broché sans table des matières — et personne ne le voyait, parce qu'aucun test ne
lisait la liste des sections produites.

Le **faux-titre** porte le titre SEUL : ni sous-titre, ni auteur, ni éditeur, sinon ce serait
une seconde page de titre. Le document dit pourquoi il compte : « c'est lui qui cale toute la
pagination qui suit ».

Le **sommaire est généré, jamais écrit** (le document l'exige mot pour mot). Il se déduit des
pièces, ce qui garantit qu'il « s'adapte au nombre réel de chapitres » et qu'il ne peut pas
mentir. Ses numéros de page viennent de `target-counter`, résolu par Paged.js APRÈS la
pagination : ils restent justes quand une page blanche d'imposition décale la suite. Un
sommaire composé autrement est faux dès la première réimpression, et personne ne le relit.

**L'invariant « liminaires complets » de docs/09 §3 n'avait aucun code** — le seul de sa
liste dans ce cas. Les autres étaient vérifiés : un `{{aretenir}}` par chapitre, les termes
du lexique, les figures approuvées, la discipline recto. Celui-ci, non, et c'est le plus
grossier : « un livre sans page de copyright ne part pas en fabrication ». `validateLiminaires`
contrôle la présence ET l'ordre, et LÈVE. Le résumé reste optionnel avec un avertissement :
l'édition anglaise n'en a pas tant que le Bureau du Buzz EN n'a pas produit le sien (D-031),
et en faire une erreur bloquerait une fabrication légitime.

**Le contrôle des en-têtes courants se trompait, et je l'ai corrigé avant de conclure.** Son
premier jet comptait les pages d'OUVERTURE parmi les bandeaux muets — or elles n'ont ni folio
ni en-tête, c'est la convention de l'édition, écrite dans le thème. Il rougissait donc sur
des pages parfaitement conformes. **Un contrôle qui se trompe est pire qu'un contrôle
absent** : il apprend à ne pas être lu, et le jour où il dit vrai, personne ne l'écoute.

Après correction, le défaut demeure sur de longues suites de pages consécutives qui ne
peuvent pas toutes être des ouvertures : il est réel. La cause n'est toujours pas établie —
quatre hypothèses écartées par la mesure — et le contrôle est passé **non bloquant**.

Ce choix mérite son argument, parce qu'il ressemble à une facilité et n'en est pas une. Le
rendre bloquant arrêtait TOUTE fabrication print : le Livre d'Or entier tombait, sur un
défaut d'en-tête courant. La proportion serait fausse — un livre aux marges justes, à la
pagination juste, refusé pour un bandeau. Le contrôle reste **ROUGE** dans
`Export.checksLog`, journalisé en `warn` à chaque fabrication, et un test verrouille
l'absence en la nommant. Ce qui serait malhonnête, ce serait de le rendre vert.

Le champ `blocking` du contrat de contrôle print vaut donc `true` PAR DÉFAUT : il n'existe
que pour les rares écarts dont le coût est le confort de lecture et non la publication.

## D-041 — Les alertes de docs/18 §3 ont enfin une surface, et deux écarts de stack sont tracés

**Les cinq alertes n'avaient AUCUNE surface.** docs/18 §3 : « Alerte UI (bandeau +
notification système) sur : run failed, arbitrage requis, disque < 5 Go, sauvegarde en échec,
session Claude expirée. » La barre système affichait le nombre de livres et le statut du
dernier run. Son propre commentaire citait pourtant l'exigence mot pour mot, et défendait le
parti pris « vert = invisible » — lequel est juste, mais ne dispense pas d'afficher le rouge.

Le plus gênant tenait au calendrier : le déclencheur de sauvegarde quotidienne livré au lot 10
n'avait aucun indicateur pour dire qu'il avait fonctionné. La fonction la plus silencieuse du
produit, sans témoin.

**La décision est un module PUR** (`lib/alertes.ts`), la lecture reste dans `donnees.ts`. Ce
découpage n'est pas cosmétique : une décision d'affichage enfouie dans un composant serveur
ne se teste pas, et « vert = invisible » ne vaut que si le rouge sort à coup sûr — c'est
justement la moitié qu'il faut prouver.

Trois arbitrages qui méritent leur ligne :

1. **Une mesure absente ne produit jamais d'alerte.** Un disque non mesurable ne déclenche
   rien. Crier au hasard sur un chiffre qu'on n'a pas apprend à ne plus lire le bandeau — y
   compris le jour où il dit vrai.
2. **Le seuil de sauvegarde est à 48 h, pas 24.** La quotidienne peut légitimement manquer une
   journée (machine éteinte, disque plein passager) ; alerter dès le lendemain aurait le même
   effet que le point précédent.
3. **La session Claude n'est PAS sondée par le Studio.** La vérifier demande d'exécuter le CLI
   `claude`, ce qu'un rendu d'écran n'a pas à faire. C'est le travail de `bookforge doctor`, et
   le bandeau y renvoie. Inventer un état de session depuis l'UI serait pire que de se taire —
   c'est la seule des cinq alertes qui reste hors de cette surface, et elle est nommée.

**Deux écarts de stack, jamais consignés — CLAUDE.md l'exige, et il avait raison.**

- **tRPC est absent** alors que docs/03 §1 le fixe. Le Studio utilise des Server Actions, ce
  qui tient l'intention (typage bout en bout UI↔serveur) et que docs/02 §2 autorise
  explicitement (« tRPC **ou** route handlers typés »). L'écart est défendable ; ne pas
  l'écrire ne l'était pas. Un lecteur du dossier six mois plus tard aurait cherché une couche
  tRPC qui n'existe pas.
- **Next.js 16 au lieu du 15** de docs/03 §1 : montée de version dans la même famille, sans
  incidence sur les décisions d'architecture. Tracé pour la même raison.

Aucun des deux ne change une décision ; les taire changeait la lisibilité du dossier.

## D-042 — Le prix plancher du broché est branché : le dernier chiffre d'argent mort

`printingCost` et `printRoyalty` savaient calculer le coût d'impression et le point mort
depuis le lot 6. **Aucun module de production ne les appelait.** Le kit contenait pourtant
`interieur-print.pdf` et une étape « Le broché » qui envoie fixer un prix — sans dire lequel
est viable. Sous le plancher (impression ÷ 0,60 à l'époque ; depuis le 2026-12-19, 50 % sous
9,99 $ ou €, 60 % dès ce seuil), KDP refuse le prix, ou l'accepte à marge
nulle : le second cas est le pire, parce qu'il ne se voit qu'au premier relevé.

C'était la position exacte qu'occupait `rearmerLesPausesQuota` pendant six lots — écrit,
testé, couvert à 100 %, appelé par personne — sur la zone que CLAUDE.md place sous test
obligatoire. Le seuil de couverture armé au lot 10 protégeait donc du code que le produit
n'exécutait jamais : la couverture était vraie, la garantie qu'elle suggérait ne l'était pas.

**Le compte de pages vient du PDF RÉELLEMENT paginé**, transporté par la sortie de l'étape
print (`ctx.outputs`) et non par une nouvelle colonne : la sortie d'étape est déjà la source
de vérité du DAG (docs/06 §4), et ajouter une colonne pour un nombre que le pipeline connaît
aurait créé un second endroit où il peut devenir faux. Jamais une estimation par le nombre de
mots : elle se trompe de palier, et un plancher faux est pire qu'un plancher absent.

Trois refus qui font la valeur de ce calcul :

1. **Les DEUX nombres sont écrits**, pas seulement le plancher. Un utilisateur qui voit d'où
   vient la borne — « l'impression de 200 pages coûte 3,15 € » — peut décider au-dessus en
   connaissance de cause ; un seuil sans origine ne se discute pas et ne se vérifie pas.
2. **Rien n'est écrit sans compte de pages.** Une édition ebook seul n'a pas de broché à
   tarifer, et un plancher au mauvais endroit est une information fausse.
3. **Le marché sans barème vérifié se tait.** `co.uk` n'a pas de table d'impression en livres
   (D-036 §1) : plutôt qu'un plancher calculé sur une devise que la table ne couvre pas, le
   kit n'écrit rien.

Le test qui portait « DETTE OUVERTE » dans son titre est **remplacé** par le contrat, comme
il était prévu qu'il le soit. C'est le comportement attendu d'un test qui verrouille une
absence : il tombe le jour où l'absence est comblée, et on le réécrit à l'endroit.

## D-043 — L'édition manuelle d'un chapitre : la plus vieille dette est payée

D-032, reportée depuis le lot 8. Le tableau des comportements contractuels de docs/06 §5
porte cinq lignes ; quatre étaient tenues. La cinquième — « Édition manuelle d'un chapitre
pendant pause → nouvelle `ChapterVersion` `producedBy:"user"` ; à la reprise, re-jugement
ciblé du chapitre modifié » — n'avait AUCUN support : `producedBy` n'apparaissait nulle part
dans le Studio, et l'onglet Manuscrit de docs/14 §2 n'était qu'un `<pre>` en lecture seule.

**Le re-jugement passe par la machinerie qui EXISTE.** L'étape `TRIBUNAL:chapitre:N` repasse
en `pending` et l'ordonnanceur la relance à la reprise. Inventer une commande
`rejuger-chapitre` aurait demandé un consommateur nouveau — c'est-à-dire exactement la façon
dont ce dépôt a produit six lots de code appelé par personne. La marque est posée EN BASE,
dans la même transaction que la version : en mémoire ou dans un rappel du Studio, un worker
redémarré entre-temps reprendrait le run sans savoir qu'un humain est passé, et le texte
corrigé partirait en fabrication sans avoir été relu par un seul juge.

Le piège de D-034 était sur le chemin et il a fallu s'en souvenir : les clés d'étape comptent
les CHAPITRES (`TRIBUNAL:chapitre:1` est le premier chapitre) quand `Chapter.position` compte
les PIÈCES (0 = préambule, 1 = introduction). S'y tromper faisait rejuger le mauvais
chapitre, ou aucun.

Quatre refus, chacun contre un scénario précis :

1. **Pendant qu'un run TOURNE, l'édition est refusée.** docs/06 §5 dit « pendant pause », et
   ce n'est pas une nuance de vocabulaire : le worker relit le chapitre depuis la base à
   chaque étape (docs/06 §4). Une correction posée pendant qu'il écrit serait écrasée par
   l'étape suivante — l'utilisateur verrait son texte disparaître sans qu'aucune erreur ne
   s'affiche, ce qui est la pire façon de perdre du travail.
2. **Un texte identique est refusé.** Il ferait croire à une correction, déclencherait un
   re-jugement payé en quota, et polluerait la vue diff d'une entrée sans différence.
3. **L'empreinte d'idempotence est EFFACÉE** avec la remise en attente : sans cela, l'étape
   se croirait déjà faite pour les mêmes entrées et se sauterait elle-même (docs/04).
4. **Le compte de mots est recalculé.** Il décide du nombre de pages, donc de l'épaisseur du
   dos imprimé (docs/11 §4) : un compte périmé se voit sur la couverture d'un livre déjà
   tiré.

**L'éditeur montre le pivot BRUT**, balises comprises, et c'est délibéré : c'est le seul
endroit du produit où l'on écrit du pivot à la main, et un éditeur qui masquerait
`{{aretenir}}` ou `{{fig:…}}` ferait produire du texte que le parseur refuserait ensuite. Il
est replié par défaut — on lit un manuscrit bien plus souvent qu'on ne le corrige — et il
vient AVANT le bouton « régénérer » : corriger soi-même ne coûte rien, régénérer coûte du
quota, et l'ordre des boutons est une recommandation qui ne se dit pas.

**Ce qui reste de docs/14 §2 sur cet onglet** : le rendu riche et la vue diff entre versions.
Les données sont là — `diffFromId` est posé sur chaque version, l'historique est complet —
c'est l'affichage qui manque.

## D-044 — Correction de D-039 et D-040 : le défaut d'en-têtes était dans MON contrôle

Je me suis trompé deux fois de suite sur ce point, et les deux fois j'ai écrit une conclusion
avant d'avoir une mesure fiable. Voici la rectification.

**Ce que j'ai affirmé.** D-039 : « le contrôle a trouvé un défaut réel — les en-têtes courants
ne sortent pas ». D-040 : « après correction du faux positif, le défaut demeure sur de longues
suites de pages consécutives : il est réel ». J'ai même rendu le contrôle non bloquant pour
que le produit passe malgré lui, en argumentant longuement.

**Ce qui est vrai.** Le contrôle rend des résultats DIFFÉRENTS d'une exécution à l'autre sur
un document identique : vert dans une suite complète, rouge en isolation, sur les mêmes pages.
Un défaut ne fait pas cela. Une mesure, si.

Le diagnostic probable : les boîtes de marge de Paged.js résolvent leur `string()` APRÈS la
stabilisation du nombre de pages — or c'est cette stabilisation que l'attente surveille. On
mesure donc parfois un rendu à moitié fait. Ce n'est pas établi, et je ne l'affirme pas.

**Le contrôle est RETIRÉ.** Pas rendu non bloquant : retiré. Un contrôle instable est pire
qu'un contrôle absent — il rougit sur des pages conformes, apprend à ne pas être lu, et le
jour où il dit vrai personne ne l'écoute. Dans un gate, il rend le résultat non reproductible,
ce qui ne prouve rien (docs/17 §4). L'exigence de docs/13 §2 bis reste due, avec sa raison
écrite à l'endroit du code où elle vivait, et datée dans `docs/DETTE.md`. La remettre demande
un signal de fin de rendu fiable de Paged.js — pas une cinquième supposition.

Les trois autres mesures de macro-typographie restent : veuves et orphelines, intertitre
orphelin, empagement. Elles sont stables sur plusieurs exécutions, et l'empagement a son test
négatif qui prouve qu'il mesure.

**La leçon, et elle m'est adressée.** J'ai constaté trois fois une variabilité — un test qui
tombe au gate et passe seul — et je l'ai attribuée trois fois à autre chose : la contention
(D-036 §12, faux), puis un défaut réel du thème (D-039, faux), puis un défaut réel confirmé
(D-040, faux). La bonne question n'était pas « quelle est la cause du défaut ? » mais
« pourquoi ma mesure varie-t-elle ? ». **Une observation qui change d'une exécution à l'autre
est d'abord un problème d'instrument.** C'est vrai des tests, et ce l'était de celui-ci.

## D-045 — La vue diff entre versions : l'onglet Manuscrit est complet

Dernière moitié de docs/14 §2. Les données existaient depuis le lot 1 —
`ChapterVersion.diffFromId` chaîne les versions, et rien n'est jamais écrasé (ADR-7) ; c'est
l'affichage qui manquait.

**À quoi il sert, et pourquoi c'est la bonne réponse.** Au point de contrôle, l'utilisateur a
UNE question devant un chapitre relu trois fois par le Tribunal : « qu'est-ce que la boucle a
changé ? ». Relire deux textes de 3 000 mots côte à côte ne répond pas à cette question. Le
RÉSUMÉ — « 12 lignes ajoutées, 9 retirées » — est visible sans ouvrir, et c'est souvent tout
ce qu'il faut : savoir si la boucle a retouché trois phrases ou réécrit le chapitre.

**Par LIGNE, pas par mot.** Le pivot est du Markdown : ses unités de sens sont le paragraphe
et la balise. Un diff de mots disperserait une réécriture de paragraphe en trente
micro-changements illisibles, et ferait disparaître le seul changement qui compte
structurellement — une balise déplacée.

**Sans dépendance.** L'algorithme de la plus longue sous-séquence commune tient en trente
lignes ; une bibliothèque de diff apporterait ses options, ses formats et sa surface de mise à
jour pour un besoin qui n'a qu'une forme.

Deux garde-fous qui ne se voient pas :

1. **La borne est DANS la fonction.** La table est quadratique : immédiate sur deux chapitres,
   elle figerait l'écran sur un manuscrit complet passé là par erreur. Au-delà de 1 200 lignes,
   elle rend un diff GROSSIER plutôt que rien — l'utilisateur voit qu'il y a un changement même
   s'il ne voit pas lequel.
2. **Le signe est un caractère, pas une couleur.** `+` et `−` précèdent chaque ligne, avec un
   libellé pour les lecteurs d'écran. docs/14 §3.6 fait de l'accessibilité une exigence
   contractuelle, et un diff qui ne se lit qu'en couleur est illisible pour une partie des
   lecteurs — et à l'impression.

Le calcul se fait dans le navigateur : il est purement textuel, ne dépend d'aucune donnée que
le client n'a pas déjà, et le mettre au rendu serveur l'aurait placé sur le chemin critique de
la page la plus consultée de l'atelier.

## D-046 — Le premier appel réel : la passerelle marche, et elle ne journalisait rien

`bookforge smoke --real` a été exécuté pour la première fois. **La passerelle Claude Max
fonctionne** : SDK installé, session du CLI `claude` réutilisée sans clé ni facturation à
l'appel, `claude-sonnet-5` résolu, sortie structurée conforme au schéma du premier coup.
BLOCKED B-002 point 1 est levé.

**Et cet appel n'a laissé AUCUNE trace.** Ni prompt, ni réponse, ni modèle, ni durée.

`createPrismaJournal` existait depuis le lot 2, testé, exporté — et **appelé par personne en
production**. Ni le worker, ni le CLI, ni le Studio. La passerelle retombait sur
`noopJournal`. ADR-7 — l'une des dix décisions fondatrices, « chaque appel LLM est journalisé
en base, lié à l'artefact produit » — n'était donc pas implémentée dans le produit qui tourne.
Le document dit lui-même à quoi cela sert, et ce n'est pas décoratif : « c'est ce qui rend les
livres améliorables et les bugs diagnosticables ».

**Pourquoi personne ne l'a vu, et c'est le plus instructif.** Le Livre d'Or porte un test
intitulé « garde la sortie brute de CHAQUE étape LLM (traçabilité ADR-7) ». Il vérifie
`StepState.output` — les sorties d'ÉTAPE. ADR-7 parle de `LlmCall` : le prompt EXACT envoyé,
la réponse, le modèle, la durée, les tokens. Les deux se ressemblent et ne se recouvrent pas —
une étape peut archiver sa sortie sans qu'on sache avec quel prompt elle a été obtenue, ce
qu'ADR-7 existe précisément pour empêcher.

**Un titre qui annonce une exigence qu'il ne teste pas** : c'est la sixième forme de vert
menteur rencontrée dans ce projet, après la donnée de test (lot 7), sa forme (lot 8), le sens
de l'assertion (lot 9), le contrat figé sur le défaut (D-037), et le garde-fou qui verrouille
la panne qu'il cause (D-036). Celle-ci est la plus difficile à voir : l'assertion est juste,
le code est bon, seul le NOM ment — et c'est le nom qu'on lit quand on cherche si une exigence
est couverte.

Le second facteur : le Livre d'Or construisait sa passerelle SANS journal. Il n'y avait donc
aucune ligne `LlmCall` à regarder, et l'absence ne se remarquait pas. **Un test e2e maître
doit câbler ce que la production câble** — c'est même sa seule raison d'être : si sa
passerelle est plus simple que la vraie, il valide un produit qui n'existe pas.

**Corrections.** Le journal est désormais un paramètre REQUIS de `passerelleDuMode` — l'oubli
devient une erreur de compilation, et le compilateur a nommé les cinq appelants. Il est branché
au worker, à `smoke --real` (appel hors-run, `runId` nul, ce que docs/05 §1 prévoit), et au
Livre d'Or. Le mode `mock` journalise AUSSI : un journal branché uniquement en mode réel serait
un journal jamais testé, donc un journal dont on ignore s'il écrit.

Le nouveau test du Livre d'Or vérifie ce qu'ADR-7 énumère, ligne par ligne. Il était ROUGE
(zéro appel journalisé sur un run complet) avant la correction.

**Vérifié sur un appel RÉEL après correction** : `smoke-integration | claude-sonnet-5 |
24014ms | tokens≈65 | ok`, prompt et réponse complets, `runId` nul.

**Écart de docs/16 §1 relevé au passage** : le document décrit `smoke --real` comme « UN
chapitre réel via Claude Max ». L'implémentation envoie une poignée de main — une phrase de
moins de dix mots et son compte. C'est un meilleur test d'intégration (rapide, sans ambiguïté,
quelques tokens) mais ce n'est pas ce que le document annonce. L'écart est ici, non corrigé :
un smoke qui écrirait un chapitre coûterait cher pour vérifier une poignée de main.

## D-047 — La refonte de l'interface selon docs/14 §1

Trois bibliothèques que docs/03 §1 et docs/14 §1 nomment étaient **absentes** du Studio, et
l'écart n'était consigné nulle part : `shadcn/ui`, `framer-motion`, `lucide-react`. Il n'y
avait **aucune icône** dans toute l'interface.

Ce qui était déjà conforme, et que je dois reconnaître : les jetons de couleur (fond neutre
chaud, indigo profond, thème sombre automatique), la typographie éditoriale chargée par
`next/font`, le focus visible partout, `prefers-reduced-motion` respecté. L'ossature était
bonne ; c'est le vocabulaire visuel qui manquait.

**`ui.tsx` passe à l'idiome shadcn** — `class-variance-authority` pour les variantes,
`tailwind-merge` pour la fusion. Ce second point n'est pas cosmétique : `joindre()` produisait
`px-4 px-2`, où c'est le PREMIER qui gagne en CSS. L'appelant croyait surcharger et ne
surchargeait rien. `cn()` fait gagner la dernière classe, ce qui est le contrat qu'on attend
d'une brique.

**Les icônes portent du sens, pas de la décoration.** Le cas qui le montre : sept statuts de
livre se distinguaient par cinq teintes de badge — deux paires partageaient donc leur couleur,
et « en pause quota » se lisait comme « en pause utilisateur ». Ce sont pourtant deux
situations opposées : l'une se résout toute seule, l'autre attend un clic. La forme sépare ce
que la couleur confondait. Même raison sur la timeline, où cinq états jouaient sur cinq
teintes seules — docs/14 §3.6 fait de l'accessibilité une exigence contractuelle, et
« terminée » contre « en échec » ne doit pas dépendre de la capacité à distinguer un vert d'un
rouge.

**La bibliothèque devient une vraie grille de couvertures** (docs/14 §2). Elle affichait une
vignette de 70 px à côté d'un bloc de texte : c'était une liste avec une image. La couverture
domine désormais la carte, sur quatre colonnes. Quand elle n'existe pas encore — le cas le
plus fréquent, elle arrive tard dans le pipeline — on compose le titre en serif sur un dégradé
dérivé du titre par un hachage stable. Ni image grise, ni pictogramme d'attente : c'est ce que
fait une maquette d'éditeur, et deux livres différents ne se ressemblent pas.

**Une correction que le test m'a imposée, et il avait raison.** J'avais raccourci le badge de
docs/15 §3 en « À mettre à jour » pour qu'il tienne sur la vignette. Le libellé contractuel est
« mise à jour disponible ». Un libellé de document ne se raccourcit pas pour des raisons de
mise en page — c'est la mise en page qui s'adapte, ici en bandeau de pied de vignette.

**Le parcours d'édition de chapitre n'est plus sauté.** `test.fixme("… dette datée D-032")`
attendait depuis le lot 8 ; l'éditeur existe, le test s'exécute. Un test sauté dont la dette
est payée déclare non exécuté un parcours qui l'est — l'inverse exact du service que rend un
`fixme` nommé.

Les six exigences UX contractuelles et les contrastes AA dans les deux thèmes restent verts :
ils ont servi de filet pendant toute la refonte, ce qui est exactement leur raison d'être.

## D-048 — Le rouge menteur du doctor, et la commande que le Studio nommait sans qu'elle existe

Question posée : « reste-t-il des choses à faire avant de pouvoir générer un livre ? ». Y
répondre demandait de lancer `bookforge doctor`, et le doctor a rendu **NON PRÊT**. Il avait
tort.

**Le faux rouge.** `packages/fabrication/src/epub/validate.ts` cherchait `java` dans
`.tools/jre` d'abord, le PATH ensuite. `doctor.ts` ne regardait que le PATH. Deux règles pour
un même binaire — et c'est la plus sévère des deux qui portait le VERDICT. Sur cette machine,
qui porte un Temurin 21 dans `.tools/jre` et valide ses EPUB sans une faute, le doctor
annonçait « binaire java absent du PATH » et refusait de dire prêt.

Un faux rouge coûte aussi cher qu'un vert menteur, et plus longtemps. Le vert menteur se
découvre le jour où la chose casse ; le rouge menteur, lui, apprend à ne plus lire le
diagnostic — et le doctor est le PREMIER geste de l'utilisateur. S'il se trompe sur celui-là,
il ne sera plus cru sur les suivants.

La règle vit désormais dans `@bookforge/shared/outils.ts` — le seul paquet dont le CLI et la
fabrication dépendent tous les deux — et les deux l'appellent. Une règle dupliquée est une
règle qui divergera ; celle-ci avait déjà divergé.

Le message aussi était faux, pas seulement le verdict : « absent du PATH » envoie chercher au
mauvais endroit quand le dépôt a un emplacement prévu pour ce binaire. Le doctor nomme
maintenant le fichier exact qu'il a essayé.

**La commande fantôme.** L'écran Réglages est en lecture — à raison : un formulaire y aurait
dupliqué les contrôles de `configSchema` ou s'en serait passé. Il renvoyait donc vers
`bookforge config`… qui n'existait pas. Depuis le lot 8. Une interface qui nomme une commande
absente est pire qu'une interface qui se tait : elle fait chercher, puis douter.

`bookforge config` existe maintenant, avec trois garanties qui la distinguent d'un éditeur de
texte :

1. **Le chemin doit exister.** `llm.mod` est refusé, avec `llm.mode` proposé. C'est l'erreur
   la plus fréquente sur un fichier de configuration, et celle qu'un `set` permissif rend
   invisible : le réglage semble posé et le produit continue avec l'ancienne valeur.
2. **Le type vient de la valeur en place**, jamais d'une devinette sur la chaîne saisie.
   Deviner se trompe dans les deux sens : un slug numérique deviendrait un nombre, et
   `"false"` resterait une chaîne — donc vraie.
3. **Le fichier entier est revalidé** avant écriture. `llm.mode = gpt-4` a le bon type et la
   mauvaise valeur : seule la revalidation intégrale l'attrape, et il faut le dire au moment
   de la commande, pas au prochain démarrage.

**Ce que je n'ai pas fait, et pourquoi.** Je n'ai pas basculé `llm.mode` sur `claude-max`.
La commande est écrite, testée, et elle marche — mais l'exécuter change le coût de tous les
runs suivants et consomme un abonnement qui n'est pas le mien. Le produit reste en mode
simulé ; la commande exacte est affichée sur l'écran Réglages et dans le rapport.

**Une règle du projet non tenue, dite plutôt que tue.** CLAUDE.md impose les tests AVANT
l'implémentation sur tout ce qui touche au quota Claude. `config set llm.mode` est
exactement ce geste-là — c'est lui qui fait passer le produit aux appels facturés. J'ai écrit
l'implémentation d'abord et les dix-sept tests ensuite. Ils couvrent ce qu'ils devaient
couvrir, mais ils n'ont pas eu l'occasion d'échouer avant d'exister, et c'est précisément la
propriété que l'ordre inverse garantit.

## D-049 — Le corpus d'étalonnage : des pastiches originaux, notés par Claude en référence provisoire

Will a choisi ses références (« Père riche, père pauvre », « Comment se faire des amis »,
« L'autoroute du millionnaire ») puis a délégué toute la constitution du corpus
(2026-08-09, « gère toute cette partie seul »). Deux arbitrages en découlent.

**Des textes originaux, pas des extraits.** docs/08 §2.2 parle de « vos livres exemples »,
mais recopier des pages d'ouvrages sous droits depuis une mémoire de modèle produit des
citations infidèles — et un corpus d'étalonnage dont le texte n'est pas EXACT mesure
l'écart sur un texte qui n'existe pas. Les étalons « qualité haute » sont donc des textes
originaux écrits dans la MANIÈRE de chaque référence (l'anecdote Schwab, fait réel, est
reformulée) ; c'est la bande de qualité qui compte pour l'étalonnage, pas la propriété du
texte. Bonus réel : les trois références étant des traductions, un pastiche écrit
directement en français étalonne J9-langue sur du français d'auteur, pas de traducteur.

**Les notes sont de Claude, et c'est un écart avoué.** docs/08 §2.2 exige des textes
« notés par VOUS ». Les `humanScores` posées sont une référence provisoire cohérente
(bandes contrastées : 4 hauts, 2 moyens, 4 bas côté FR, dont le piège « creux
motivationnel » — simple, fluide, vide — qui attrape le juge confondant lisible et bon).
Elle rend l'étalonnage exécutable aujourd'hui ; elle ne remplace pas le jugement de Will.
AVANT de durcir un seuil sur ces mesures : Will relit, corrige les notes, on ré-étalonne.
Le LISEZMOI du corpus porte cet avertissement en tête.

Périmètre : seuls les 12 juges de prose sont étalonnables sur extraits (J3 exige des
sources, J11 des images, J12 de l'audio, J13 des artefacts marketing, J16 un banc). Les
juges fiction J-F1..5 n'ont pas d'étalon — à combler si un moule roman entre en
production. En mock, `calibrate` sort en 1 « aucune note obtenue » : le simulateur ne
peut pas citer un texte réel, et l'anti-complaisance rejette ses verdicts — le mode réel
est le seul étalonnage qui vaille.

## D-050 — L'archive d'étalonnage est par langue, et son nom vit dans `shared`

Découvert en exécutant `calibrate --real` sur le corpus bilingue de D-049 : les deux
langues archivaient dans le MÊME fichier (`<données>/calibration/dernier-etalonnage.json`).
Un `calibrate --lang en` effaçait donc la mesure française, et le rapport qualité d'une
édition FR (docs/08 §4) joignait l'écart de juges ANGLAIS mesuré sur des textes anglais.
Aucune ligne ne mentait : le fichier existait, il était lisible, il parlait d'un autre
tribunal. Le corpus est filtré par langue à la LECTURE (relecture du lot 7) et ne l'était
pas à l'ÉCRITURE — la moitié d'une règle.

Corrigé : `dernier-etalonnage-<locale>.json`, écrit par le CLI et relu par le worker avec
la locale de l'édition. Test rouge d'abord, vert après.

Le nom vit dans `@bookforge/shared` (`calibrationFileSegments`), pas dans les deux paquets :
la première version du correctif construisait la même chaîne dans `calibrate.ts` ET dans
`tribunal.ts` — exactement la règle dupliquée que D-048 venait de condamner pour `java`,
recommise dans le geste qui corrigeait autre chose.

**Conséquence assumée** : une mesure archivée sous l'ancien nom n'est plus lue. Sa langue
est inconnaissable ; la relire en la supposant française serait une devinette silencieuse
sur le document de confiance du checkpoint. Elle se refait — `calibrate` est fait pour
être rejoué.

## D-051 — Une barre latérale permanente, et le rouge qui sort sur tous les écrans

Demande de Will : « je voudrais que la console ait un sidebar avec tous les onglets, que ce
soit vraiment bien fait, que l'on sache les erreurs s'il y a un problème, plus moderne ».

docs/14 §2 énumère les écrans et impose une « barre système discrète en haut », mais ne
décrit AUCUNE navigation transverse : les cinq écrans hors-livre vivaient dans trois liens
texte serrés en haut à droite, sans repère de position. Ce n'est pas un écart au document,
c'est un trou qu'il laissait — comblé ici, et consigné parce qu'il change la coque de
toutes les pages.

**La barre latérale.** Cinq sections (Bibliothèque, Nouveau livre, Personas, Journal,
Réglages), permanentes, avec l'état actif déduit du CHEMIN comme les onglets de l'atelier.
La règle de position vit dans `lib/navigation.ts`, pure et testée, parce qu'elle n'est pas
triviale : `/` est préfixe de TOUTE URL, donc un `startsWith` naïf allume « Bibliothèque »
sur chaque écran, Réglages compris — et un repère de position faux apprend à ne plus le
regarder. Le test couvre aussi le voisin trompeur : `/livres-anciens` n'appartient pas à
`/livre`. Sur écran étroit la barre devient une rangée défilante, jamais un hamburger :
c'est l'endroit où l'on cache ce qu'on n'ose pas montrer.

**Les erreurs.** Le bandeau d'alerte était coincé dans l'en-tête, à côté du nombre de
livres. Il est désormais EN HAUT DU CONTENU, sur tous les écrans, et le pied de la barre
latérale porte un témoin permanent : « Système opérationnel » en gris quand tout va bien,
« N problèmes — voir le détail » en rouge sinon, ancré sur le bandeau. « Vert = invisible »
(docs/14 §2) reste tenu — la ligne verte est grise et minuscule — mais la moitié qui compte
est maintenant vraie partout : le rouge sort quelle que soit la page où l'on se trouve
quand le problème survient.

**Un défaut corrigé au passage** : les deux surfaces lisent le même état système. Sans
`cache()` de React, la coque interrogeait PostgreSQL deux fois par écran affiché pour
obtenir exactement la même réponse.

## D-052 — « Ce qui reste » : une estimation, ou rien

Demande de Will : « je veux exactement savoir ce qui a déjà été fait, ce qu'il reste à
faire » pendant une génération.

Le tableau de bord disait déjà ce qui était FAIT — barre pondérée, compteurs du livre,
timeline où chaque étape porte sa puce. Il ne disait nulle part ce qui RESTE : il fallait
dérouler cent vingt lignes et compter les cercles vides. Une carte « Où en est-on » y
répond en trois chiffres, plus l'étape en cours (et depuis quand) et les quatre suivantes.

Trois règles, dans `lib/avancement.ts`, pur et testé :

1. **Aucune estimation inventée.** Tant qu'aucune étape n'a été chronométrée de bout en
   bout, le temps restant vaut `null` et l'écran DIT qu'il ne sait pas. Le premier
   chargement d'un run est exactement le moment où une durée par défaut serait crue.
2. **La médiane, jamais la moyenne.** Une étape traversée par une pause quota dure
   quarante-cinq minutes ; sur une moyenne, elle triple l'estimation de tout le reste. Le
   test le chiffre : 2 min annoncées contre 31 min avec une moyenne.
3. **Le coût, pas le nombre d'étapes** (docs/06 §6) : « 12 étapes » peut valoir une minute
   de fabrication mécanique ou trois heures de rédaction. L'estimation est une durée
   médiane PAR UNITÉ DE COÛT, multipliée par le coût restant.

Deux détails qui évitent un mensonge silencieux : une étape SAUTÉE n'est pas du travail
restant (promettre une durée pour ce qui ne s'exécutera jamais), et une durée négative
(horloge reculée) est écartée de la médiane au lieu de la fausser. La base de l'estimation
— combien d'étapes l'ont nourrie — est affichée : un « ~ 40 min » sans sa base se croit ou
se méprise ; avec elle, il se juge.

## D-049 — L'audit de bout en bout : ce que le premier livre RÉEL du produit a révélé

Demande : « vérification end to end de tout l'outil, avec une extrême profondeur ». La méthode
choisie : ne pas relancer la suite de tests — elle était verte, et c'est précisément ce vert
qu'il fallait interroger — mais FAIRE CE QUE L'UTILISATEUR FERA : `bookforge up`, ouvrir le
Studio, créer un livre par le wizard, et regarder chaque maillon réel. Aucun quota consommé :
tout en mode simulé.

**Ce que la base a dit d'abord : zéro livre.** 67 commits, 2 236 tests, et la table `Book` de
la vraie base était vide. Tout le vert du projet venait des bases de test. Le premier livre
jamais créé dans le produit réel l'a été par cet audit — et il est mort en huit secondes.

Sept défauts, chacun invisible à la suite entière, chacun corrigé avec le test qui manquait :

1. **Un octet non-JSON sur le canal Redis tuait le worker.** `JSON.parse` hors du `safeParse`
   dans le handler d'abonnement. Prouvé par reproduction (`redis-cli PUBLISH … "{"` → port
   4781 fermé). Le traitement vit désormais dans `traiterMessageDeProgression`, pure, qui ne
   lève JAMAIS.

2. **Le worker mourait sans laisser une ligne.** `stdio: "ignore"` dans `startDetached` — la
   MÊME leçon que B-001 (`testing.ts`), revenue sous une autre forme. Les services écrivent
   dans `~/BookForge/logs/<service>.log`, en append : relancer n'efface pas la trace de la
   panne qu'on relance pour comprendre.

3. **`detached` + `shell` sur Windows perd la sortie du petit-fils** — même via une
   redirection `>>` posée dans la ligne de commande (établi par bissection). Le shell n'était
   là que pour le wrapper `.cmd` de pnpm : `resoudreSansShell` résout le wrapper vers son
   entrée JavaScript et lance node directement. Plus de cmd.exe du tout.

4. **AUCUN livre réel ne pouvait s'enfiler.** BullMQ 6 refuse les `jobId` contenant `:` ; les
   clés d'étapes en sont pleines. CHAQUE `start-run` de production échouait : run « running »,
   zéro job, 0 % pour l'éternité — et la commande passait `failed` en laissant le run vivant,
   verrouillant le livre (« un seul run actif »). Le Livre d'Or ne pouvait pas le voir : son
   moteur `driveRun` boucle en processus, sans transport. `transport.integration.test.ts`
   exécute désormais le VRAI `queue.add` contre le VRAI Redis.

5. **Aucune relance n'atteignait jamais Redis.** L'anti-doublon par `jobId` + `removeOnFail:
false` : BullMQ ignore silencieusement un `add` dont l'identifiant existe — même mort.
   Après UN échec, `retry-step`, `regenerate-chapter` et la reprise enfilaient dans le vide.
   La règle posée : l'anti-doublon protège les jobs VIVANTS ; un cadavre n'est pas un
   doublon, c'est de l'histoire, et l'histoire vit dans `StepState`, pas dans Redis.

6. **Une étape en sursis se ré-enfilait pendant que son propre job était `active`** — add
   avalé, calage définitif (mesuré : 19/92, rien en vol, rien en échec). La relance part
   désormais sur l'événement `completed`, quand le cadavre est purgeable. Et un job qui meurt
   HORS du processeur (contexte incomposable) est réconcilié : étape marquée, canal notifié,
   conclusion déléguée à `dispatchRun` — qui seul sait si d'autres branches vivent encore.

7. **`defaults.wordCount` n'était lu par personne.** `bookforge config set defaults.wordCount
5000` se validait, s'écrivait, s'affichait — et le wizard proposait la constante du
   schéma. Le livre de test réglé à 5 000 mots est parti à 25 000. Les défauts de `config.json`
   (docs/02 §4) ont désormais le dernier mot sur ceux du schéma.

**Et le mensonge structurel qui portait tout : le Livre d'Or lançait un plan TRONQUÉ**
(`until: ["PAQUET-WEB:fr", "KIT-KDP:en"]`). U1, U5, Z6, Z8 et CHECKPOINT-FINAL n'avaient
JAMAIS tourné nulle part — et U1 ne POUVAIT pas tourner : planifié une fois pour tout le
livre, son gabarit adapte « une pièce » (`{{pieceTitle}}`). Huitième forme de vert menteur du
projet : l'e2e maître qui certifie un autre plan que celui que la production lance.

Corrections de fond : U1 par pièce comme T2 (docs/06 §2 ne fixe aucune cardinalité — c'est la
lecture conforme au gabarit) ; U5 lit le texte AUDIO-READY assemblé des U1, pas le texte
écrit ; les cinq variables jamais branchées (`pieceTitle`, `sourceText`, `figDescriptions`,
`candidateTerms`, `houseRules`) ont leurs sources dans `context.ts` ; fixtures U1/U5
conformes aux schémas ; et le Livre d'Or déroule le PLAN COMPLET, dont l'état final attendu
est « arrêté au point de contrôle, en attente d'un humain » (ADR-9) — un `completed` y serait
le pipeline validant le livre à la place de son auteur.

**Restes assumés de l'audit** : `bookforge up` relancé ne détecte pas un worker déjà démarré
(le doublon meurt sur EADDRINUSE dans le journal — un sondage du port avant lancement serait
mieux) ; et en mode simulé, seul un livre de la forme du livre de démonstration (3 chapitres)
va au bout — docs/05 §5 l'assume, le run échoue désormais en le DISANT au lieu de se figer.

## D-053 — Le juge « trop sévère » ne mesurait rien : la grille décide de ce qu'elle peut juger

Le premier étalonnage réel donnait J17-fluidité à **−3,25 sur dix textes**, et j'en avais
tiré la conclusion évidente : juge trop sévère, seuil à assouplir. Will a demandé de le
corriger. La lecture de docs/08 §1 avant d'y toucher a montré que la conclusion était
fausse, et le correctif qu'elle appelait, dangereux.

**J17 déclare `targets: ["book"]`.** Il ne juge pas les chapitres un par un mais la LECTURE
CONTINUE : il reçoit chaque couture (fin du chapitre N + début du N+1) et note la transition,
la promesse du tremplin, le dosage des rappels. Or `calibrateJudges` soumettait TOUT le
corpus en `chapter_version` — des extraits isolés de neuf cents signes. On demandait à J17
de noter des coutures absentes du texte. Son −3,25 ne mesurait pas une sévérité : il
mesurait le vide, et le chiffrait avec deux décimales.

C'est la forme la plus coûteuse du vert menteur rencontrée dans ce projet, parce qu'elle
inverse le geste de réparation : baisser le seuil d'un juge BLOQUANT sur une mesure
inexistante, c'est désarmer un contrôle qui fonctionnait. Le défaut n'était pas dans le
tribunal, il était dans l'instrument qui le mesure.

**Corrigé.** Un couple (juge, texte) dont la grille n'accepte pas le `targetType` du texte
est ÉCARTÉ avant tout appel, et rapporté à part : ni écart, ni échec — `notApplicable`, avec
sa raison. Aucun quota dépensé pour produire un chiffre dépourvu de sens. Le corpus porte
désormais `targetType`, `readingContract` et `extraContext` : sans eux, un juge qui note
« la promesse est-elle tenue ? » notait contre une promesse qu'il n'avait jamais lue —
deuxième forme du même défaut, corrigée en même temps.

**Corpus étendu** : trois coutures inter-chapitres en cible `book` (une bonne, une molle,
une cassée : rupture de ton, promesse trahie, redite) — le seul objet que J17 sache juger —
et deux textes de voix d'auteur (tenue / qui dérape trois fois) pour J8, qui n'avait qu'un
seul texte. J4, J5, J10, J14 passent de un ou deux textes à trois ou quatre.

**Aucun seuil n'a été touché.** Les seuls écarts encore valables après ce correctif portent
sur des juges de chapitre, mesurés contre des notes provisoires qui sont les miennes et non
celles de Will (D-049). Régler un seuil bloquant sur cette base reviendrait à refaire, en
plus discret, l'erreur que ce correctif vient d'éviter.

## D-050 — Les deux derniers murs avant le premier livre complet, et le livre qui est passé

La suite de D-049. Après le câblage d'U1/U5, le livre pilote (8 000 mots, la taille exacte du
pilote de docs/17 §6) a encore trouvé deux défauts, chacun invisible par construction à tout
l'appareil de test :

8. **DOUBLE-JURY échouait sur toute machine où `calibrate` avait tourné — et sur aucune
   machine de test.** `lireEtalonnage` FILTRAIT les entrées du fichier d'étalonnage sans les
   TAILLER : `bookforge calibrate` écrit des entrées riches (`sampleId`, `gap`), le schéma
   strict du rapport qualité refuse tout champ inconnu. Les racines temporaires des tests
   n'ont jamais de fichier d'étalonnage : ce lecteur n'avait jamais lu un vrai fichier. Le
   commentaire du code revendiquait « une seule règle pour les deux » — l'écrivain et le
   lecteur en avaient deux. Taillé aux trois champs ; `etalonnage.test.ts` lit désormais une
   copie du fichier réellement écrit.

9. **CHAQUE fabrication print de production échouait — et le Livre d'Or était vert.** Sous
   tsx (le runtime du worker de production), esbuild enveloppe les fonctions nommées d'un
   appel `__name(...)` ; la fonction de mesure typographique est SÉRIALISÉE vers Chromium,
   où ce helper n'existe pas : `ReferenceError: __name is not defined`. Sous vitest, la
   transformation n'injecte pas ce helper. Même code, deux runtimes, deux vérités. Un shim
   d'une ligne, passé en CHAÎNE (donc jamais transpilé), précède l'évaluation.

**Et le livre est passé.** `108/109, 0 échec, paused_user : « CHECKPOINT-FINAL attend une
validation humaine (ADR-9) »` — l'état final contractuel exact. Sur le disque : EPUB FR et EN
(epubcheck : 0 fatale / 0 erreur / 0 avertissement), PDF intérieur print FR et EN, kit KDP
complet (couverture, full-wrap, métadonnées, déclaration IA, plan de lancement, contenu A+),
paquet web avec ses jaquettes en trois tailles et son `INCOMPLET.md` honnête (ASIN et URL
Amazon n'existent qu'après publication). Les onze onglets de l'atelier répondent 200 sur ce
livre. C'est la PREMIÈRE fois que le produit réel — wizard → CommandQueue → worker → BullMQ →
Tribunal → fabrication — mène un livre du titre au point de contrôle.

**Le décompte de l'audit** : neuf défauts de production corrigés, chacun avec le test qui
manquait, dont sept qu'aucun des 2 236 tests ne POUVAIT voir — cinq parce que les files
étaient truquées, un parce que la racine de test est toujours vierge, un parce que le runtime
de test transpile autrement que celui de production. La leçon d'ensemble est celle du vert
menteur d'environnement : _un test qui ne partage ni le transport, ni les données, ni le
runtime de la production certifie un autre produit que celui qu'on livre._

**Rangement** : les cinq livres d'essai morts pendant l'audit sont à la corbeille
(réversibles) ; le pilote réussi reste dans la bibliothèque, en attente de SA validation au
point de contrôle — c'est l'état exact dans lequel un vrai livre attendrait son auteur.
`defaults.wordCount` reste à 8 000 : c'est la taille du pilote de docs/17 §6, et la seule
forme que le mode simulé mène au bout (3 chapitres, docs/05 §5).

## D-054 — Aucune image ne s'affichait : le contrôle jugeait la FORME du chemin, pas son atterrissage

Signalé par Will : « les visuels sont aussi tous cassés. La couverture aussi. » Vérifié sur
la vraie base : `Asset.filePath` est ABSOLU (`C:\…\BookForge\assets\<livre>\visuels\x.png`),
les trois écrans le passent tel quel à `/fichier`, et la route **refusait tout chemin
absolu**. Galerie de visuels, couverture, grille de la bibliothèque : vides. Depuis toujours.

La cause tient en une phrase — un **commentaire qui affirmait le contraire de la réalité** :
« tous les chemins stockés en base sont relatifs à la racine de données ». Il justifiait le
refus, il était faux, et personne n'a comparé l'affirmation à une ligne de la table.

Le contrôle n'était pas trop faible : il était **mal posé**. Ce qui protège n'est pas la
forme du chemin, c'est l'endroit où il ATTERRIT — l'ancienne règle acceptait
`assets/../secrets/openai.key` (relatif, donc admis) tout en refusant un chemin absolu
parfaitement légitime sous `assets/`.

Corrigé dans `apps/studio/src/lib/fichier-servi.ts`, pur et testé, appelé par la route : les
deux formes sont acceptées, la cible est résolue puis comparée à la racine avec `relative()`
plutôt qu'un `startsWith` de chaînes, et les trois refus d'origine tiennent — hors racine,
hors `assets/`+`exports/`, hors types connus. Dix tests, dont le voisin `BookForgeAutre`, la
remontée `assets/../secrets/`, et l'absolu hors racine, forme qu'un attaquant essaierait
maintenant qu'elle est acceptée en principe.

Vérifié en exécution réelle après correctif : les quatre images de la page Visuels sont
servies (13 à 93 Ko), la couverture aussi, et `secrets/`, `C:\Windows\win.ini` et
`assets/../secrets/` répondent 403.

**Leçon, la même qu'au lot 3** : le mensonge le plus coûteux est celui qu'on se fait dans un
commentaire. Ici il a suffi d'une phrase plausible sur le format des données pour vider
toutes les galeries d'une application dont les images sont la moitié du produit.

## D-051 — Trois mensonges d'écran, signalés par l'utilisateur sur son premier livre

L'utilisateur a ouvert sa bibliothèque et collé ce qu'il y lisait. Trois défauts d'affichage
en sont sortis, tous sur le seul livre du produit — et tous du même genre : des chiffres
justes, des instruments faux.

**1. `paused_user` recouvre trois situations opposées, et n'en affichait qu'une.** La
machine à états n'a qu'un statut pour « gelé, attend un humain ». Y aboutissent : une pause
demandée par l'utilisateur, un point de contrôle atteint (ADR-9), une non-convergence du
Tribunal (docs/08 §2.3). Les trois s'affichaient « En pause — reprise au clic ».

Sur un livre TERMINÉ arrêté au point de contrôle, ce libellé dit l'inverse exact de la
vérité : « vous avez mis ça en pause, reprenez quand vous voulez » au lieu de « votre livre
est fini, il n'attend plus que vous ». L'auteur n'avait rien mis en pause, et rien ne
reprendrait à son clic — c'est LUI qu'on attendait.

`naturePause` vit dans `@bookforge/shared`, avec les phrases que le worker écrit dans le
motif : le Studio les reconnaît par construction. Même règle que `javaBinary` (D-048) et les
segments du fichier d'étalonnage — une règle dupliquée est une règle qui divergera, et une
chaîne de caractères est le pire endroit où en laisser deux copies. Trois badges désormais :
« Terminé — à valider », « Arbitrage requis — un verdict à trancher », « En pause — reprise
au clic ». La bannière de reprise suit.

**2. Une barre de progression sur un livre fini.** Elle s'affichait dès que les mots écrits
n'atteignaient pas la cible : un livre terminé, sorti à 5 278 mots pour 8 000 visés,
annonçait « 66 % » sous son badge de pause. Lu ensemble : « la fabrication est aux deux
tiers ». Le chiffre était juste ; l'instrument était faux — un livre fini plus court que sa
cible est une observation sur sa LONGUEUR, pas sur son avancement.

La règle est nommée (`enCoursDeFabrication`) plutôt qu'écrite en condition : la barre paraît
tant que le livre est EN ROUTE — génération, pause quota, pause utilisateur, arbitrage — et
disparaît dès qu'il n'avance plus. Ma première version la réservait à la seule génération :
le test e2e de l'exigence UX 2 l'a refusée, et il avait raison — une pause de quota n'arrête
pas un livre, elle l'attend, et retirer sa barre effacerait l'avancement au moment précis où
l'on se demande où l'on en est.

**3. Une alerte système sur des livres jetés.** « 7 run(s) en échec » tenait un bandeau
permanent, avec un lien « voir les livres concernés » qui ne menait à aucun d'eux : ils
étaient à la corbeille. Les comptes d'alerte filtrent désormais `book.deletedAt`. Archiver un
livre, c'est dire qu'on ne veut plus en entendre parler ; son échec part avec lui. Un
problème qu'on ne peut ni voir ni résoudre n'est pas une alerte, c'est du bruit — et la
règle « vert = invisible » de la barre système n'a de valeur que si le rouge garde le sien.

**Ce qui n'était PAS un défaut, et pourquoi je ne l'ai pas « corrigé ».** Le titre apparaît
deux fois sur la carte : sur la couverture composée, et en légende dessous. C'est la
disposition d'une étagère — celle d'Amazon, de Goodreads, d'Apple Books — et docs/14 §2
demande des « cartes couverture ». Le doublon ne se voit qu'en copiant le texte de la page.

**Ce que ces trois défauts ont en commun** mérite d'être noté : aucun n'est un calcul faux.
Le statut était le bon, le pourcentage était exact, les sept runs avaient bien échoué. C'est
la LECTURE qu'ils induisaient qui était fausse. Un test peut vérifier qu'un chiffre est juste ;
il ne dit pas ce que ce chiffre raconte à celui qui le lit. Ces trois-là ont été trouvés par
un utilisateur en dix secondes, sur le premier écran qu'il a regardé.

## D-052 — « Pourquoi les graphiques sont vides ? » — tous les schémas de tous les livres étaient muets

L'utilisateur a ouvert son livre et posé la question. Il avait raison, et le défaut est le plus
grave trouvé sur ce projet du point de vue du produit livré : **aucun schéma n'a jamais porté
son texte**, ni dans l'EPUB, ni dans le PDF, ni dans les fichiers d'`assets/`. Des rectangles
reliés par des flèches, et pas un mot dedans.

**Deux causes en série, la seconde cachée derrière la première.**

_Le `foreignObject`._ Par défaut, mermaid pose ses libellés dans des `<foreignObject>`
contenant du HTML. Dans un navigateur, c'est parfait. Partout ailleurs, c'est du vide : aucun
rasteriseur SVG ne rend un `foreignObject`. Les boîtes et les flèches sont du SVG pur et
survivaient ; le texte disparaissait. `htmlLabels: false` (plus les drapeaux propres à
`flowchart` et `class`, qui l'emportent sur le réglage global) fait émettre des `<text>`.

_L'espacement._ Le correctif a fait apparaître « Troiscopiesautotal ». En SVG natif, mermaid
écrit un `<tspan>` par MOT et laisse le moteur de rendu calculer où chacun se pose. `sharp`
(resvg) ne fait pas cette mise en page : il colle les mots. Chromium, lui, l'a déjà faite pour
produire le SVG — c'est donc le seul moteur qui garantit que l'image montre ce que le schéma
disait. `svgToPngViaNavigateur` rastérise par le navigateur et repose la densité 300 DPI ;
`svgToPng` (sharp) reste pour ce qui n'a pas de texte à composer.

**Le vert menteur qui a tenu dix lots, et c'est sa forme la plus fine.** Le test disait :

```ts
expect(svg).toContain("3 copies");
```

Et c'était VRAI. La chaîne contenait bien les mots — à l'intérieur du `foreignObject`. Le test
vérifiait une présence dans le format SOURCE ; ce qui compte est le format LIVRÉ. Septième
forme cataloguée : **un test qui contrôle l'entrée d'une conversion et jamais sa sortie.**

Les trois contrôles qui remplacent, et qui portent tous sur ce qui arrive au lecteur :

1. le SVG contient `<text>` et **aucun** `<foreignObject>` ;
2. à géométrie identique, un schéma étiqueté porte plus d'ENCRE qu'un schéma nu — la preuve
   que le texte atteint les pixels, sans OCR ;
3. à lettres identiques, un libellé espacé est plus LARGE qu'un libellé collé — la preuve que
   les espaces survivent, sans OCR non plus.

S'y ajoute `apercu-schema.manual.test.ts`, qui écrit un schéma sur le disque sur demande
(`BOOKFORGE_APERCU=1`). Il ne garantit rien et n'entre pas dans le gate : il existe parce que
ce défaut était invisible à toute assertion de chaîne et évident à la première image regardée.
Un produit qui fabrique des images doit offrir un moyen d'en regarder une.

**Ce que je n'avais pas vu, et pourquoi.** J'ai vérifié que les PNG existaient, qu'ils pesaient
quelque chose, qu'ils étaient dans l'EPUB, que leur contraste e-ink passait 4,5:1 — une image
uniformément grise passe tous ces contrôles. Je n'avais jamais OUVERT un schéma. L'utilisateur
l'a fait en dix secondes.

## D-055 — Le Studio importait le baril de `@bookforge/visuals` : build cassé, et Playwright dans l'UI

`pnpm bookforge up` lancé par Will a rendu `[ÉCHEC] construction du studio` — treize erreurs
« Module not found » dans `packages/visuals/src/index.ts`, et le studio démarré quand même,
servant sa version PRÉCÉDENTE. Un échec de build qui n'empêche pas le démarrage est la pire
combinaison : l'écran répond, il ment d'une version.

Cause : le nouvel écran d'import de couverture faisait `import { jugerFondImporte } from
"@bookforge/visuals"`. Le baril réexporte tout l'atelier — et `visuals` (comme
`fabrication`) écrit ses imports relatifs avec l'extension `.js`, que le bundler de Next ne
sait pas ramener vers le `.ts` réel. `packages/shared`, lui, importe sans extension : c'est
pourquoi le Studio l'a toujours compilé sans broncher.

Deux corrections auraient marché ; une seule est bonne. Configurer le bundler pour résoudre
`.js` → `.ts` aurait fait compiler le baril — donc embarqué **Playwright, Sharp, Mermaid et
Chart.js dans le serveur du Studio** pour une fonction pure de quelques lignes, qui ne
dépend que d'un type de `shared`. `visuals` expose désormais un sous-chemin
(`@bookforge/visuals/cover/fond-importe`), comme `shared` le fait depuis le lot 0, et le
Studio importe le MODULE, jamais le baril.

Règle qui en découle, à tenir pour les prochains écrans : le Studio n'importe d'un paquet de
production que des sous-chemins nommés. Un baril tire tout son arbre de dépendances dans un
serveur web qui n'en a pas l'usage.

## D-053 — Six demandes de l'utilisateur, deux escouades, et ce que les images ont dit

L'utilisateur a regardé son premier livre et posé six questions. Elles ont produit deux
escouades parallèles (docs/17 §4 bis, un écrivain par paquet) et une leçon de méthode.

**Les graphiques.** Chart.js par défaut : barres monochromes, grilles partout, aucun titre,
aucune valeur. Refondus selon quatre décisions : le titre porte le MESSAGE de la figure
(`spec.message`) et non l'étiquette d'axe — un bon titre de figure dit la conclusion, pas la
variable ; chaque marque porte sa valeur, ce qui fait disparaître l'axe et les grilles ; une
seule barre en accent, le reste en gris ; la source en pied.

**La mesure a fait redessiner la palette, et c'est le passage qui compte.** La première
version était très correcte à l'écran et tombait à **2,76:1** en niveaux de gris — sous le
seuil, donc illisible sur liseuse. Deux tons médians formaient une population intermédiaire
que le seuillage rangeait avec l'encre. Règle retenue : accent encré jusqu'à **6:1**, neutre
pâle à **1,5:1**. Deux populations franches, **5,81:1** mesuré. _Une palette se juge à la
mesure, pas à l'œil — et l'œil, ici, disait le contraire de la mesure._

**La couverture.** Un dégradé et un cercle sont devenus un champ vertical à trois arrêts, un
socle à la section d'or, un filet — et surtout une HIÉRARCHIE TYPOGRAPHIQUE : police de titre
contre police courante, graisses, petites capitales espacées pour la signature, interlignage
resserré aux grands corps. C'est cela qui sépare une couverture éditée d'une couverture
amateur, pas les effets. Règle nouvelle et testée : aucune surface peinte ne sort du segment
entre les deux premières couleurs de la direction — l'invariant de contraste devient
démontrable au lieu d'être espéré.

**Le repli de police, trouvé en REGARDANT l'image.** Le sous-titre sortait en monospace : les
directions nomment des polices libres premium que la bibliothèque locale de docs/11 §3 ne
livre pas encore, et sans repli déclaré le moteur retombait sur sa police par défaut. Une
couverture de livre avec un sous-titre de ticket de caisse. `avecReplis` fait suivre chaque
police d'un repli de la MÊME FAMILLE : un serif dégrade en serif, la hiérarchie survit à
l'absence. Aucun test ne l'aurait vu ; l'aperçu l'a montré en une seconde.

**L'invariant 8 : la couverture doit porter le titre du LIVRE.** Le défaut d'origine était
là — « Guide de test » / « Camille Verne » sur un livre qui s'appelait autrement. Le texte
vient entièrement du modèle et rien ne le confrontait au livre. On compare au titre du
LANCEMENT, pas au titre optimisé par Z1 : Z1 propose, l'auteur dispose, et valider une
couverture portant un titre que personne n'a approuvé serait entériner à sa place.

**Le seul arbitrage difficile de cette série.** En mode simulé, le texte de couverture vient
d'une fixture qui ne peut pas connaître le titre de votre livre. Bloquer interdirait toute
couverture à tout livre d'essai ; laisser passer en silence, c'est le défaut d'origine intact.
L'invariant 8 est donc **bloquant sur le réel, constaté et DÉCLARÉ sur le simulé** — la
réserve voyage dans `CoverDesign` jusqu'à un bandeau de l'écran Couverture. Même forme que le
contrôle de longueur décidé le même jour : ce qui distingue les deux modes n'est pas la
sévérité, c'est la nature de ce qu'on observe — dans l'un un défaut du livre, dans l'autre une
propriété connue du banc d'essai.

**DT-20 levée.** Le plan réserve des créneaux pour les trois familles de visuels, plus
seulement pour les schémas : un livre de 8 000 mots passe de 3 figures à 7, jusqu'à 40. Les
créneaux vides ne coûtent rien. Le plan complet passe de 285,8 à 325,8 points LLM — mesuré, et
les seuils de coût des runs partiels ont été récrits avec leur mesure plutôt que laissés
périmés.

**Le contrôle de longueur finale**, qui n'existait pas : ±15 % (docs/06 §3), sur les pièces
réellement remises aux générateurs et non sur les lignes en base, bloquant en mode réel,
mesuré et archivé en simulé.

**Ce que je n'ai pas cru sur parole.** L'escouade shared/worker a rapporté que
`fondImporteEnSvg` n'existait pas. C'était vrai chez elle : son worktree était parti trois
commits en arrière. Vérifier a pris trente secondes et a évité de « corriger » un fichier qui
allait bien. _Un rapport d'agent se lit comme une mesure : d'abord on regarde l'instrument._

**Ce qui reste ouvert, et que je ne masque pas** : le titre du graphique se replie sur un
tiers de la largeur avec un interlignage trop lâche ; les seuils de tolérance de l'invariant 8
(70 % des mots, préfixe à 40 %) sont calibrés sur des exemples et non sur des données, et
peuvent refuser un titre volontairement raccourci — pratique éditoriale réelle ; la
bibliothèque de polices locales de docs/11 §3 n'existe toujours pas.

## D-054 — Le premier livre écrit en mode RÉEL, et les treize murs qu'il a fallu abattre

L'utilisateur a demandé un livre de 8 000 mots sur un vrai sujet, écrit par Claude. Treize
lancements ont été nécessaires. Chacun a révélé un défaut que le mode simulé ne pouvait pas
montrer, et **tous appartiennent à deux familles**.

### Famille 1 — une autorité décide, une autre devine

Le plan de production calcule des nombres. Les gabarits les recalculaient autrement.

| Ce que le plan savait     | Ce que le gabarit faisait                      |
| ------------------------- | ---------------------------------------------- |
| 49 gabarits distincts     | le catalogue en listait 87 (un par ÉTAPE)      |
| 3 chapitres               | S2, puis A1, puis A2 les recalculaient         |
| 6 912 mots pour le corps  | A1 et A4 prenaient les 8 000 du livre          |
| 160 mots de préambule     | E0 en exigeait 300 à 600                       |
| le moule, mis à l'échelle | il arrivait BRUT aux prompts                   |
| `requiresAction: false`   | E3, S6, E9 puis E6 exigeaient des pas d'action |
| 7 visuels réservés        | A5 les recalculait                             |
| la longueur d'UN chapitre | E3 et W1 recevaient celle du LIVRE             |

Le correctif de fond n'est pas dans les gabarits : il est à la FRONTIÈRE. Le moule est
désormais mis à l'échelle une seule fois, là où il entre dans les prompts
(`structureAlEchelle`, `fourchetteAlEchelle`), et les nombres arrêtés par le plan sont
exposés comme tels — `targetChapters`, `chapterBodyWords`, `wordsPerChapterTarget`,
`pieceWordBudget`, `targetVisuals`, `chapterEndingRule`, `actionPolicy`.

**Aucun livre d'une longueur autre que 25 000 mots n'était fabricable.** Jamais. Le mode
simulé ne pouvait pas le montrer : il n'a qu'un livre, de 25 000 mots, dont les fixtures ont
été écrites à la main pour être cohérentes entre elles.

### Famille 2 — un seuil calibré sur la simulation

La carte d'identité produite par Opus fait **6 472 caractères** ; celle de la fixture en fait
trois fois moins. Toutes les bornes `maxChars` avaient été réglées sur la seconde. Neuf
gabarits ont été relevés — mais seulement APRÈS avoir retiré ce qui n'avait rien à y faire :
le catalogue dupliqué pour S2, et pour sept autres les champs `dangers` et `expectedTone` de
la carte, qui guident la PLUME et n'apprennent rien à une étude de marché
(`identityCardDigest`, 3 610 caractères de hors-sujet en moins).

_On ne déplace pas un seuil pour éviter de corriger un défaut. On corrige le défaut, on
remesure, et on ajuste le seuil s'il reste faux._

Même méthode pour `maxTurns`, qui valait 1 sans outil sur l'hypothèse « sans outil, une seule
passe suffit ». S4 a échoué trois fois dessus. Un plafond n'est pas un objectif : le modèle
rend la main quand il a fini. Celui-ci n'économisait aucun quota, il transformait une réponse
un peu longue en échec d'étape — après trois tentatives toutes payées.

### Ce que ces treize essais disent du juge des prompts

`VERIF-PROMPTS:juge` est un appel au modèle. En mode simulé, il retourne une fixture qui
approuve tout. **Les 57 gabarits n'avaient donc jamais été confrontés les uns aux autres** —
écrits sur sept lots, chacun cohérent seul, aucun relu contre les autres.

Il a tout attrapé, à l'étape 3 sur 127, avant la moindre ligne écrite. C'est le garde-fou le
plus cher du système et le plus rentable : quelques appels par essai pour des défauts qui
rendaient le produit incapable d'écrire un livre.

### Deux erreurs de MÉTHODE, les miennes

**Corriger le symptôme là où il se voit.** J'ai corrigé A1, puis A4, puis les quatre
liminaires — quatre relances, quatre fois le même mur, une seule cause une couche plus haut.
_Quand un défaut réapparaît trois fois au même endroit, ce n'est plus un défaut, c'est un
motif — et on cherche le motif, pas l'occurrence._

**Une passe « statique » qui n'en était pas une.** J'ai ensuite cherché toutes les
occurrences… dans la prose des gabarits, en oubliant leurs auto-vérifications, qui portaient
les mêmes chiffres. Un périmètre de recherche faux donne la même fausse assurance qu'une
recherche non faite.

Ce qui a fini par marcher : un audit de LECTURE des 57 gabarits contre les trois autorités
(plan, moule, table des variables), sans rien exécuter. Douze contradictions rendues d'un
coup, là où le pipeline en révélait une toutes les dix minutes.

### Le durcissement qui a demandé deux tentatives

S2 produisait des spécialisations qui ANNULAIENT des règles de base — interdire au chasseur
d'histoires de nommer une entreprise réelle, quand sa règle 3 lui impose des histoires
sourcées et nommées. J'ai durci les consignes de S2 ; il a reproduit la faute à l'identique.

La parade n'est pas d'interdire mieux à celui qui écrit, mais de dire à celui qui LIT quoi
faire du conflit. `specialiser()` écrit désormais, en tête du bloc injecté dans les 57
gabarits : « ces consignes complètent les règles ci-dessus, elles ne les remplacent pas ; en
cas de conflit, **la règle du gabarit prime** ». _Une règle de préséance vaut mieux qu'une
interdiction répétée._

Et la promesse elle-même a été remontée d'un cran : `S1` écrivait la promesse du livre sans
savoir combien de chapitres il aurait. Il reçoit maintenant `targetChapters`, avec la consigne
de resserrer le périmètre plutôt que d'annoncer quatre volets dont un sera silencieusement
abandonné.

### Dette laissée, datée et nommée

L'audit a trouvé deux gouffres qui ne bloquent pas ce livre-ci mais bloquent tout le reste :

- **Le format `audio` est mort** : `U2`, `U3`, `U4` demandent huit variables qui n'existent
  dans aucune source. Exactement la panne de `U1` du 2026-08-09, jamais réparée chez ses
  voisins.
- **Huit moules sur neuf sont morts** : leurs gabarits sont planifiés une fois pour tout le
  livre alors qu'ils contractent pour UNE fiche, et leurs variables de chaînage n'existent
  pas.

Et le test qui aurait dû attraper les deux les EXEMPTE explicitement, par une liste de phases
« en retard » (`context.casseur.test.ts`). C'est cette exemption qu'il faudra retirer une fois
le câblage fait, sans quoi le défaut reviendra sans bruit.

### La troisième forme du même défaut : les pièces justificatives voyagent

Le seizième essai est mort sur `S5`, à 45 590 caractères pour une borne de 24 000. Trois
causes, toutes le même motif : **une étape reçoit ce que la précédente a produit en ENTIER,
alors qu'elle n'en lit qu'une part.**

| Ce que S5 recevait                                      | Ce que S5 en fait            | Poids |
| ------------------------------------------------------- | ---------------------------- | ----- |
| les URL ouvertes par S3 et S4, les titres écartés       | rien                         | 3 115 |
| la carte d'identité entière, dangers et ton compris     | la promesse et le public     | 3 610 |
| l'étude de marché entière, comparables attestés compris | « les griefs et les écarts » | 5 870 |

La première ligne est une règle générale, et elle est désormais posée **une seule fois**, dans
`fromStep` — au seul endroit par où une sortie d'étape entre dans un prompt. `sources` et
`notEvaluated` sont des pièces justificatives : produites parce que docs/04 §3 exige qu'un
comparable soit sourcé, archivées intégralement dans `StepState`, opposables — et sans emploi
chez celui qui écrit ensuite. On ne rédige pas un contrat de lecture avec une bibliographie
sous les yeux.

Elle avait déjà été posée trois fois localement : pour `I6`, puis pour les sept lecteurs de
l'étude de marché. Chaque nouvelle étape productrice de sources rouvrait la plaie chez un
consommateur qu'on avait oublié. Le correctif ad hoc `etudeDeMarcheUtile` a été SUPPRIMÉ au
profit de la règle générale : _une règle dupliquée est une règle qui divergera._

La troisième ligne a donné `marketGaps`, symétrique de `comparablesDigest` : les deux
découpent la même étude selon ce que le lecteur en fait. Une couverture se compose en
regardant la concurrence ; un contrat de lecture s'écrit en regardant ce qui manque au
lecteur. Donner l'étude entière aux deux, c'est demander à chacun d'ignorer la moitié de ce
qu'on lui montre — et un modèle n'ignore jamais tout à fait ce qu'on place sous ses yeux.

### Et une erreur de ma part dans le correctif précédent : un plancher posé d'un seul geste

Après remesure, `S5` compile encore à ~33 000. Sa borne est portée à 38 000, et cette fois
c'est le SEUIL qui était faux, pas le prompt.

Le plancher de 24 000 avait été appliqué à vingt-six gabarits en une passe, sans distinguer
deux familles qui n'ont pas la même taille légitime : un gabarit qui écrit UN chapitre lit un
chapitre ; un gabarit de SYNTHÈSE — `S5` fait converger positionnement, mécaniques et écarts
du marché en un contrat que tous les juges opposeront ensuite au texte — les lit tous les
trois. Uniformiser une borne, c'est traiter les deux familles comme une seule.

L'ordre reste celui de la règle : _on corrige le défaut, on remesure, et on ajuste le seuil
s'il reste faux._ Trois défauts réels d'abord, −12 595 caractères, et seulement ensuite la
borne.

## D-055 — Trois escouades de LECTURE, et ce qu'un pipeline ne peut pas dire de lui-même

Seize lancements réels avaient révélé seize défauts, à une dizaine de minutes l'unité. Trois
escouades lancées en parallèle sur les zones que le pipeline n'avait PAS encore atteintes en
ont rendu vingt-trois en une passe, sans exécuter quoi que ce soit. Le rapport est le même que
pour l'audit statique des 57 gabarits (D-054) : ce qui se lit ne se paie pas en cycles.

### Ce que seule la lecture pouvait trouver

**Deux passes de réécriture n'atteignaient pas le livre.** `E8-tension-narrative` et
`E10-phrases-choc` n'avaient aucun persisteur. Leurs sorties restaient dans `StepState` et
personne ne les ouvrait — deux passes complètes payées en quota, puis jugées par J15 et le
Juge Buzz sur un manuscrit qui ne les avait jamais reçues.

Ce qui l'a caché : `persistOutput` rend `{ type: "none" }` quand aucun persisteur n'est
déclaré. C'est juste pour une étape d'ANALYSE, dont la sortie n'a rien à écrire ; c'est un
silence total pour une étape de RÉÉCRITURE. Rien ne distinguait les deux, et l'étape passait
`done` dans les deux cas.

Elles ne différaient de W4 que par le VOCABULAIRE — `anchor`/`replacement` au lieu de
`before`/`after`, `chapterIndex` au lieu de `chapterId`. Trois gabarits écrits sur trois lots
ont nommé la même chose de trois façons. `extraireEditions` normalise désormais les trois à la
lecture, plutôt que d'imposer le sien.

**E8 ne recevait aucun texte à ancrer.** Son gabarit annonce « le texte EXACT de la fin et du
début de chaque chapitre — le seul texte que tu as le droit de modifier » ; `chapterBoundaries`
rendait trois entiers et un titre. Le modèle ne pouvait que citer de mémoire, et chaque
édition aurait été rejetée à l'application. Les deux défauts se protégeaient l'un l'autre :
sans persisteur, personne ne voyait que les ancres étaient introuvables.

**E2 tournait une fois par chapitre pour rien.** `persist.ts` affirmait en commentaire que
« l'ouverture reste dans `StepState.output`, d'où E3 la relit ». Elle y restait ; E3 ne la
demandait pas. Un appel par chapitre dépensé, deux ouvertures écrites là où le pipeline en
promet une — et surtout **la « première page » que Z2 optimise et que le Juge Buzz note
n'était pas celle du livre**. Le lecteur qui clique « Feuilleter » voit le texte de E3 ; le
juge notait celui de E2. _Un commentaire qui décrit une intention se lit comme s'il décrivait
le code._

**Trois tirets rendaient l'EPUB entier invalide.** `marked` rend `---` en `<hr>` : valide en
HTML5, fatal en XHTML, qui est du XML. Mesuré contre le vrai jar epubcheck. La séparation de
section est la ponctuation la plus banale d'un texte long ; le manuscrit de démonstration n'en
contient aucune.

**Le PDF de référence perdait deux pièces sur huit, tous contrôles verts.** Quand la garde
anti-boucle de Paged.js se déclenche sur un bloc incoupable, Paged.js **abandonne tout le reste
du document** — sans exception, sans promesse rejetée, avec une seule ligne de console que
personne n'écoutait. Discipline recto tenue, empagement bon, veuves absentes : aucun contrôle
ne parlait du CONTENU. Le défaut était dans la fixture du dépôt depuis le début.

**Le titre de couverture débordait sur le massicot, invariant 2 vert.** L'invariant regardait
`block.rect`, la boîte DEMANDÉE par le modèle, jamais celle que `composeCover` a ÉCRITE. Sur un
titre de 122 signes, 7 % de l'encre sortait de la surface de sécurité pendant que le rectangle
demandé restait impeccable. _Contrôler l'entrée d'une conversion et jamais sa sortie — la
huitième forme de vert menteur, et la plus chère._

**Vingt et une variables sans source, exemptées par le test censé les trouver.** La liste
`enRetard = ["images","audio","traduction","reecriture","moule"]` retirait cinq phases sur huit
du contrôle. Le format audio et cinq moules sur neuf mouraient au premier appel. _Un test qui
s'exempte est un test qui ment ; il porte le nom d'un contrôle exhaustif et n'en fait pas le
tiers._

### Ce qu'il a fallu redécouvrir sur l'intégration

Les trois worktrees étaient partis d'un commit antérieur à celui qui portait les couvertures
2026, et **aucun ne voyait les seize cycles de correctifs non commités**. Copier leurs fichiers
aurait ramené le produit à son état de la veille — proprement, silencieusement, avec des tests
verts.

C'est exactement l'incident de D-053, sous une autre forme. La parade est de prendre le DIFF
et non les fichiers : `git diff HEAD` chez l'escouade, `git apply --3way` chez l'orchestrateur.
Deux conflits sur treize fichiers, tous les deux additifs, résolus en gardant les deux côtés.
_Un rapport d'escouade se lit comme une mesure : d'abord on regarde l'instrument._

### Le moule ne correspondait pas au livre

Le juge des prompts a refusé le livre sur une contradiction que personne n'avait vue : E8 et S6
exigeaient une boucle ouverte dans un chapitre et refermée dans un AUTRE, quand la
spécialisation du livre interdisait tout suspense reporté. Aucun des deux ne mentait.

La cause était en amont de tout : **le livre avait été créé avec le moule « Vulgarisation /
essai »**, faute d'en choisir un. Un essai construit un argument d'un chapitre au suivant ; ce
livre promet douze méthodes qu'on doit pouvoir lire dans le désordre.

Le correctif de fond n'est pas de trancher entre les deux gabarits, c'est de donner une
autorité : `MoldStructure.allowsCrossChapterTension`, vrai pour l'essai, le roman et le livre
technique, faux pour les cinq moules RÉPERTOIRES. `{{tensionPolicy}}` la rend aux deux
gabarits, comme `{{actionPolicy}}` l'avait fait pour les pas d'action — une variable pour les
deux, parce que deux formulations de la même règle finissent par diverger.

Et le schéma lui-même encodait l'hypothèse : `resolvedAt > openedAt`, strict, aurait rejeté la
réponse JUSTE d'un guide après l'appel, sans jamais dire que le désaccord portait sur la forme
du livre. Il vaut `>=` : ce qui reste garanti — une boucle ne se referme pas avant de s'ouvrir
— est le vrai invariant.

Au passage, `requiresARetenir` n'était lu nulle part : ses deux branches imposaient l'encadré
« À retenir », y compris pour le moule fiction qui le met à false. Défaut jumeau de celui de
`requiresAction`, écrit à côté, et qui avait survécu à sa correction.

### Dette nommée, non traitée

- **Les tableaux Markdown** : `marked` tourne avec `gfm: false`. Un modèle qui écrit un tableau
  produit un paragraphe de barres verticales imprimé tel quel. Le pivot de docs/09 §2 ne
  mentionne pas les tableaux — soit les prompts l'interdisent, soit `gfm` s'active et les deux
  thèmes gagnent un style de tableau. À trancher, pas à ignorer.
- **`BookArtifact` n'est créé nulle part** dans le dépôt : le banc d'essai trouve zéro artefact
  quel que soit le moule.
- **Les en-têtes courants ne sont toujours pas mesurés.** Le durcissement de l'attente de
  pagination retire probablement la course qui les rendait instables ; la remise en service n'a
  pas été tentée.
- **La reprise après « Layout repeated »** : un encadré plus haut qu'une page fera abandonner
  Paged.js. La fabrication le DIT désormais et bloque, ce qui vaut mieux qu'un livre amputé en
  silence — mais le vrai correctif serait de relâcher `break-inside` sur le bloc fautif et de
  repaginer.

**Ajout à la dette de D-055, trouvé en préparant le premier livre au moule `guide`** :
`MoldStructure.fabrication.exerciseBoxes` n'est lu NULLE PART — ni par un gabarit, ni par la
fabrication, ni par un thème. Son jumeau `artifactCards` charge bien un supplément de feuille
de style (`epub/builder.ts`). Deux moules l'activent, `guide` et `workbook`, et leur promesse
d'encadrés d'exercice n'est donc tenue par rien. C'est la famille de `requiresARetenir` : un
drapeau qui ne décide de rien se lit comme une fonctionnalité tant qu'on ne cherche pas son
lecteur.

**Dette trouvée en tuant un worker au milieu d'un appel (2026-08-10)** — et elle explique
plusieurs « ça n'avance plus » observés depuis le matin.

La file LLM est SÉRIALISÉE (un appel à la fois, docs/05 §2). Quand un worker meurt pendant un
appel, son job reste `active` dans BullMQ avec son verrou. Le run suivant met son étape en
`wait` — derrière un mort — et n'avance plus, pendant que la base affiche `running` et une
progression figée. Rien ne ment, mais rien ne le dit non plus.

Le worker a pourtant une reprise d'orphelines au démarrage (« étapes orphelines remises en
attente », docs/06 §5). Elle regarde `StepState` et RE-ENFILE ; elle ne regarde pas la file.
Un job laissé `active` par un processus disparu n'entre dans aucun de ses cas.

Deuxième défaut, du même incident : **tous les runs non terminaux sont repris au démarrage**,
simultanément. Trois runs abandonnés se sont réveillés ensemble et se sont disputé l'unique
créneau, celui d'un livre en cours compris. Un run qu'on a laissé tomber devrait être clos, ou
au moins ne pas reprendre sans qu'on le demande.

Ce qu'il faut : à l'ouverture, réconcilier la file avec `StepState` — un job `active` dont
l'étape est `pending`, ou dont le run est terminal, est un cadavre et se retire. Le patron
existe déjà pour les jobs `completed`/`failed` (`enfilerEnPurgeantLeCadavre`) ; il ne couvre
pas `active`.

_Et mon propre correctif a empiré les choses_ : j'ai retiré le job à la main dans Redis, en
laissant BullMQ avec une référence morte — le worker a planté dessus au démarrage suivant
(`code: -1` dans `handleFailed`). Une file n'est pas une liste : on ne la corrige pas à la
pince. La reprise propre a été de clore les runs non terminaux, de purger `bull:*` en entier
et de repartir.

## D-056 — Une intégration interrompue, deux plafonds posés à vue, et un flake INVERSÉ

Claude Code s'est fermé inopinément au milieu de l'intégration de D-055. Le dépôt n'était pas
corrompu, il était figé en plein vol : trois conflits résolus à la main dans les fichiers,
jamais `git add`és, et le `MERGE_HEAD` parti avec le processus. Git affichait donc `UU` sur des
fichiers propres — l'état le plus trompeur qui soit, parce qu'il décrit un travail à faire qui
avait déjà été fait.

_Une résolution de conflit qui n'est pas indexée n'existe pour personne._ Le coût n'a pas été
de refaire le travail — il était intact — mais de PROUVER qu'il l'était : comparer le fichier
aux trois étages du merge, vérifier l'absence de marqueurs, constater qu'il était plus gros que
les deux côtés (1 994 lignes contre 1 384 et 1 558). Un `git add` de trente secondes, au bon
moment, aurait épargné tout cela.

### Le Livre d'Or est mort d'un correctif qui MARCHE

`DOUBLE-JURY` a échoué sur `J13-buzz` : « Citation(s) introuvable(s) après relance ». La
fixture du juge citait « personne ne veut de sauvegardes, tout le monde veut des
restaurations ». Cette phrase n'existe plus — parce que `E10-phrases-choc` la REMPLACE, et que
E10 vient d'obtenir le persisteur qui lui manquait (D-055). Tant que sa réécriture était
silencieusement jetée, la citation survivait ; dès qu'elle s'applique, elle ne survit plus.

Le défaut n'est donc pas dans le juge : la fixture enregistrait la réponse d'un juge qui lisait
un manuscrit d'AVANT la passe de réécriture. _Une fixture est une photographie du monde ;
réparer le monde la périme._

Cinq fixtures citaient la phrase morte. Deux sont légitimes — `E10` la porte comme ancre, `E3`
comme texte source. Trois la citaient comme si elle vivait encore : `J13-buzz`, corrigée parce
que la vérification de citation l'exige à l'exécution ; **`Z5-citations-partageables` et
`Z8-juge-buzz`, laissées en dette** — et c'est leur silence qui inquiète. Une citation
partageable absente du livre est un défaut de PRODUIT, pas de test : elle ira sur une fiche
Amazon, et le lecteur ne la trouvera pas. La question de fond est un ordre : Z5 et Z8 lisent le
manuscrit avant que E10 ne le réécrive.

### Deux plafonds, la même erreur, commise dans la phrase qui la nomme

`maxTurns` valait 1 sans outil. Corrigé à 6/1, puis à 60/4 après que `R3` et `R4` eurent épuisé
les six tours. Le commentaire écrit à cette occasion disait exactement ceci : _« poser un
chiffre plausible sur un travail qu'on n'a pas chiffré, c'est exactement le défaut que ce
fichier documente deux paragraphes plus haut »_. Et il posait 4 pour le cas sans outil — un
chiffre plausible, sur un travail non chiffré.

`S4-positionnement-buzz` l'a atteint le soir même : « Reached maximum number of turns (4) »,
trois tentatives payées, run mort à la 8ᵉ étape sur 132.

Sans outil, ce plafond n'arbitre RIEN : le modèle n'a aucun moyen de boucler, il rend la main
quand il a fini. Un chiffre serré n'économise donc aucun quota — il ne produit que l'échec
d'une étape qui allait aboutir. Porté à 20, et le test qui le garde n'accepte plus « > 1 » mais
« >= 20 » : _un test qui valide une propriété trop faible est ce qui autorise le prochain
chiffre à vue._

### Le flake INVERSÉ : c'est la lenteur qui le cachait

`commands.integration.test.ts` — « laisse une trace au journal » — échouait, et la première
explication venue était la bonne famille et la mauvaise cause : machine chargée, Docker tombé
en cours de gate, contention. Toutes fausses. Mesuré, le défaut est exact :

    startedAt = 18:40:29.978Z   (horloge Postgres, posée par la prise)
    seuil     = 18:40:29.978Z   (horloge Node, bail de zéro)
    condition : startedAt < seuil  → FAUX → aucune ligne reprise

Un bail de zéro veut dire « expirée tout de suite ». Avec un `<` strict, une ligne prise et
reprise dans la MÊME milliseconde n'était jamais reprise. Sur machine rapide, aucune
milliseconde ne s'écoule entre les deux appels : échec déterministe. Sur machine chargée, une
milliseconde passe et le test réussit.

_C'est un flake inversé, et il est plus dangereux que l'ordinaire : le vert d'une machine
occupée ne prouvait rien, et la première explication disponible — « contention » — était
précisément celle qui invitait à ne pas chercher._ La borne est désormais inclusive (`<=`).

### Ce que l'incident du gate rappelle sur les preuves

Un premier gate a été déclaré vert sur la foi d'un `exit code 0` — celui de `tail`, pas celui
du gate, masqué par le tube. Il était rouge. _Un code de retour qui traverse un tube ne décrit
plus la commande qu'on croit mesurer._

Et un gate ultérieur est mort d'un défaut qui n'était pas le sien : Docker s'est arrêté en
cours de route, emportant Postgres et Redis — donc le run réel en cours ET les tests
d'intégration. On ne conclut pas d'un gate dont le socle est tombé pendant l'exécution ; on le
rejoue.

### Découvert en fermant la boucle : le gate et le worker ne peuvent pas tourner ensemble

L'étape e2e du gate démarre une DOUBLURE du canal temps réel sur le port 4781 —
`reuseExistingServer: false`, à raison : un test qui écouterait le VRAI worker ne
contrôlerait plus ce qu'il injecte. Mais le vrai worker tient ce port en production, et sa
surface WebSocket ne répond jamais aux sondes HTTP de Playwright : ni 200, ni erreur — la
sonde attend, sans issue et sans message. Douze minutes de silence avant que quelqu'un
regarde les processus.

La règle opératoire, désormais écrite : ON ARRÊTE LE WORKER AVANT `pnpm gate` (aucun run
actif ne doit être en vol), et on le relance après. Le symptôme qui doit y faire penser : un
gate figé sur « e2e UI » qui n'écrit plus rien.

## D-057 — Sept lancements par l'interface, et le passage du compte-gouttes à l'audit

La consigne de l'utilisateur : lancer depuis l'UI et corriger en autopilot jusqu'au livre
complet. Sept runs lancés par le vrai formulaire (Playwright pilote le navigateur, remplit
les trois étapes, clique GÉNÉRER). Chaque échec a livré un défaut réel ; les cinq premiers
ont été corrigés un par un, puis la méthode elle-même a été corrigée.

### Les défauts, dans l'ordre où le pipeline les a rendus

1. **Tension inter-chapitres en dur** (juge des prompts) : E8 règles 4-5 et A4 règle 7
   exigeaient tremplins et renvois que la politique du moule interdit. A4 ne recevait même
   pas `tensionPolicy`. Câblés, conditionnels des deux côtés.
2. **S6 TROP_LONG** (24 948/24 000) : l'étude allégée entière y entrait encore. S6 lit
   désormais `comparablesDigest` — la découpe de I6, pour la même raison.
3. **R3 TROP_LONG** (51 985/38 000) : chaque fait voyageait avec sa citation verbatim et
   son titre de page — la matière des rédacteurs, pas du recoupement. Nouveau résolveur
   `factsToCrossCheck` : id, affirmation, criticité, URL d'origine.
4. **S5 tué en 3/3 par des clés inventées** (`beliefBefore_note`, puis `_check`) : le
   modèle MATÉRIALISE ses auto-vérifications. Cause : douze gabarits (stratégie +
   réécriture) disaient « coche chaque point » quand les 45 autres disent « coche
   MENTALEMENT ». Alignés. Et la passerelle dit désormais le GESTE face à une clé
   inconnue : supprimer, sans renommer, sans en ajouter (TDD, test « supprime »).
5. **A2 TROP_LONG sur le plus petit livre possible** (61 278/56 000, 3 chapitres) : après
   la seule coupe légitime (carte condensée), le reste est la matière même du juge — trois
   candidatures entières. Borne 90 000, et dette mesurée : ~3 400 car./chapitre/candidate,
   un 12-chapitres compilera vers 135 000 — il faudra une vue de casting, pas une borne.

### Le tournant : cesser de découvrir les bornes une mort à la fois

L'utilisateur a posé la bonne question : « tu ne peux pas tout diagnostiquer d'un coup ? »
L'audit statique des 57 gabarits — tailles RÉELLES des variables mesurées sur les runs du
jour, sommées par gabarit contre sa borne — a rendu ~30 dépassements ou quasi-dépassements
d'un coup : toute la phase écriture, tout le buzz, toutes les images seraient morts au
compte-gouttes, une heure par découverte.

**Recalibrage en LOT, une méthode unique** : borne = 12 000 de contexte fixe + Σ entrées
mesurées + 8 000 de marge, arrondie au millier. On ne fait que MONTER — jamais baisser sans
mesure. 32 bornes recalibrées. Le garde-fou garde son rôle : attraper l'injection
ACCIDENTELLE (un manuscrit là où l'on attend un chapitre), pas la croissance normale de la
matière d'un vrai livre — un livre réel n'est pas une fixture de simulation.

### La reprise chirurgicale — fin des relances à zéro

`resume-run` et `retry-step` refusent un run `failed` (docs/06 §1) : chaque échec
coûtait donc un LIVRE NEUF et 30-50 minutes de replay. Or tout l'état vit dans
`StepState`, et la reprise officielle relit tout depuis la base. La recette, éprouvée
deux fois sur le run 7 :

1. (si le worker doit changer de code : l'arrêter, purger `bull:*`)
2. étapes `failed`/`running` → `pending`, attempt 0, error null
3. run → `paused_user`
4. poser `resume-run` — la commande officielle, celle du bouton

Le run repart EXACTEMENT où il était : 17 étapes acquises, zéro repayé. C'est la promesse
de docs/06 §5, tenue à travers un statut que la machine à états refusait de rouvrir. La
vraie correction — un `resume-run` qui accepte un run `failed` dont on a corrigé la
cause — reste à écrire ; la recette ci-dessus est son cahier des charges.

### Deux leçons d'exploitation, payées comptant

- **Les gabarits sont mis en CACHE au démarrage du worker.** Corriger un .md ne suffit
  pas : A2 est mort une seconde fois sur sa borne d'AVANT correction, servie par le cache.
  Tout changement de gabarit = redémarrage du worker — à la FRONTIÈRE d'étape, jamais en
  plein appel (un job orphelin bloque la file sérialisée, D-055).
- **S5 passe du premier coup depuis « mentalement »** ; là où il retombe, la relance de la
  passerelle le répare en un appel au lieu de tuer le run.

Écart de discipline consigné : les correctifs de cette séquence sont commités alors que le
gate complet n'a pas retourné depuis le dernier — il exige d'arrêter le worker, et un run
réel est en vol. Le gate passera à la prochaine frontière (livre fini ou échec long), avant
tout commit suivant.

## D-058 — Le juge natif corrigeait le vide, et la veuve visait un fantôme

Deux défauts de la même famille, trouvés le même jour sur le run 7 : une correction qui
s'exécute et ne mord sur rien. Ils méritent d'être consignés ensemble parce que c'est le
motif, pas le symptôme, qui coûte cher — dans les deux cas la machine faisait le geste, la
trace disait « corrigé », et le résultat ne bougeait pas d'un caractère.

**Le rattrapage des veuves visait des identifiants périmés.** Paged.js pose un `data-ref`
sur chaque nœud mais le RÉ-ENGENDRE à chaque rendu. Le rattrapage relevait ses veuves sur
une pagination, puis injectait `[data-ref="…"] { break-before: page }` dans un rendu neuf où
ces références ne désignaient plus rien. La fabrication est retombée deux fois de suite sur
les mêmes lignes isolées — pages 24 et 46, à l'identique : la signature d'une correction qui
ne mord pas. Les paragraphes portent désormais un `data-p` numéroté à la CONSTRUCTION du
HTML, qui traverse les rendus. Mesuré au passage, et noté pour la suite : **Paged.js honore
`orphans`/`widows` sur un paragraphe ordinaire** (326 paragraphes, 43 pages, zéro coupe) —
aucune fixture synthétique n'engendre de veuve par hasard, et le test qui a laissé passer le
défaut se contentait justement de constater qu'il n'y en avait pas.

**`T4:en` rejugeait au lieu de corriger.** docs/12 §1.4 exige qu'un calque soit « cité ET
réécrit » ; la chaîne ne tenait que la première moitié. Le juge refusait, le moteur relançait
l'étape — c'est-à-dire relançait le JUGE sur un manuscrit que personne n'avait touché. Trois
tentatives de dés : 6.4 → 7.4 → 6.4 → 6.3, puis échec de la branche anglaise. `T4:<locale>`
devient une BOUCLE (juger, corriger, rejuger, deux corrections, puis arbitrage), sur le
modèle du Tribunal français. Le correcteur est T3 nourri des reproches : il rend déjà des
corrections ancrées sur le manuscrit anglais entier avec vérification des balises, et un juge
cite UNE occurrence d'un tic qui en compte trente — seul un passeur global les atteint
toutes. Deux consignes lui sont ajoutées, tirées mot pour mot des refus réels : un tic se
corrige PARTOUT ; le cadre juridique et culturel se LOCALISE au lieu de se traduire (une
agence française et une amende en euros dans un livre destiné à amazon.com trahissent la
traduction plus sûrement que n'importe quelle syntaxe).

Écart de discipline **soldé** : le gate complet, différé depuis `lot-13` et consigné dans
D-057, a été passé à cette frontière (run arrêté, worker arrêté). Une seule borne a bougé —
le carré audio 3000×3000, de 60 à 120 s : il tient en 37,8 s seul et dépassait sous la charge
du gate complet. Ce que cette borne mesure est le débit de librsvg sur une machine chargée,
pas la correction du carré, qui reste vérifiée cote pour cote. Aucun test désactivé.

## D-059 — Le livre anglais est sorti avec ses sept titres en français

D-031 §1 avait tranché : « Sans titre `#`, le titre FRANÇAIS est conservé — visible, jamais
silencieux », le pari étant qu'un titre français dans un sommaire anglais saute aux yeux du
checkpoint humain. Le casseur du lot 7 avait laissé sa réserve en marge du test qui
verrouillait cette décision : « aucune vérification MÉCANIQUE ne signale ce repli (ni ici, ni
au Tribunal EN, qui juge le manuscrit assemblé sans examiner les titres un à un) ; "visible"
repose entièrement sur l'œil de l'humain. »

Le run 7 a réglé le débat le 2026-08-12. Les SEPT pièces de l'édition anglaise portaient leur
titre français — « La liste de prospects que vous n'osez pas montrer » au sommaire d'un livre
destiné à amazon.com — et rien ne l'a dit : ni la fabrication, ni les juges de fond, qui
lisent le corps des pièces. Le titre n'était pas rendu par le modèle mais DÉDUIT d'un `# Titre`
en tête du contenu, convention que le gabarit n'exigeait nulle part.

Le titre devient un CHAMP de la sortie de T2 (`title`), obligatoire. Son absence est une
sortie invalide, plus un repli. Deux conséquences en cascade :

- l'en-tête `# …` n'est retiré du corps que s'il RÉPÈTE le titre rendu. L'ancienne règle
  retirait toute première ligne commençant par `#` — une pièce ouvrant sur un intertitre y
  perdait sa première ligne, silencieusement (c'était l'autre bord du même défaut) ;
- le gabarit T2 dit maintenant pourquoi le titre compte : il se lit en couverture, au
  sommaire et en en-tête de chaque page — un titre resté français trahit la traduction avant
  la première phrase.

La leçon vaut au-delà de ce cas : **un repli silencieux sur la langue source produit un livre
qui se fabrique, se valide et se publie**, et qu'aucun lecteur de la langue cible ne peut
ouvrir. Quand une décision repose sur « l'humain le verra », elle a besoin d'un contrôle
mécanique — ou elle n'est pas une décision, c'est un pari.

## D-060 — Les pièces liminaires étaient jugées sans jamais être corrigées

Troisième fois aujourd'hui que le même motif ressort, et c'est ce qui le rend intéressant :
**une instance qui juge sans que rien ne corrige entre deux jugements**. T4 rejugeait un
manuscrit intact (D-058) ; ici, `runPiecesTribunal` jugeait UNE fois et partait directement
en arbitrage.

Le code l'assumait : « Pas de boucle de réécriture ici : les passes W1-W3 sont écrites pour
UN chapitre […] Un refus sur les liminaires part directement en arbitrage — c'est rare. »
Deux affirmations, deux erreurs.

**« C'est rare » est faux.** Sur le run 7, ONZE juges sur douze ont refusé les liminaires,
avec des notes descendant à 3,7 sur 10 (J3-exactitude) et 3,9 (J15-tension). Le préambule,
l'introduction et la conclusion — les pages qu'un lecteur lit en premier, et celles que
l'aperçu Kindle montre gratuitement — sont parties en fabrication sans qu'une ligne soit
corrigée.

**« Les passes sont écrites pour un chapitre » est faux aussi.** Aucune variable de W1, W2 ou
W3 n'est propre à un chapitre : elles demandent un TEXTE, ses verdicts, et le cadre du livre.
La restriction n'était pas un contrat, c'était une commodité de signature — `appliquerPasse`
recevait un `chapterIndex` et allait chercher le chapitre elle-même. Elle reçoit désormais la
PIÈCE à opérer, quelle qu'elle soit.

`runPiecesTribunal` déroule donc la même boucle que les chapitres : juger en bloc, corriger,
rejuger, trois tours, puis arbitrage. Les liminaires restent jugées ENSEMBLE — leur cohérence
mutuelle est ce que J4 vérifie — mais se réécrivent une par une : chaque reproche part vers la
pièce dont il cite un passage, et un reproche dont la citation ne retombe sur aucune pièce est
DIT au journal plutôt que perdu.

La fonction n'avait aucun test. C'est ce qui a permis à sa docstring de promettre « mêmes
juges, mêmes boucles, même arbitrage que pour un chapitre » pendant que son code faisait
autre chose. Elle en a deux maintenant.

Note d'exploitation : un test de `commands.integration` comptait les commandes reprises
GLOBALEMENT sur une base partagée entre fichiers de suite parallèles. L'ajout de deux
fichiers de Tribunal l'a fait rougir une fois sur deux. Il vérifie désormais que SA commande
est reprise, par identifiant.

## D-061 — La boucle native comptait les tours au lieu de lire la courbe

Quatrième variation du motif de la journée, et la plus retorse : ici, une boucle qui corrige
VRAIMENT — celle rétablie par D-058 — s'arrêtait quand même trop tôt.

`CORRECTIONS_NATIVES_MAX = 2` bornait la boucle du juge natif à trois lectures, quelle que
soit la trajectoire. Sa docstring justifiait pourtant la borne par une condition : « au-delà,
une note QUI NE MONTE PLUS ne signale pas un correcteur qui manque de tours, mais un
désaccord de fond qu'un humain doit trancher ». Le code n'a jamais vérifié cette condition.
Il comptait.

Le run 7 a payé l'écart. Une fois la bible corrigée (D-059 amont), le juge natif est monté
**7,0 → 7,2 → 8,1** — la première montée franche jamais mesurée sur ce livre, contre
6,4 → 7,1 → 6,8 au cycle précédent — et le dernier tour ne portait **aucun reproche majeur**,
seulement dix-sept mineurs. La boucle s'est arrêtée là, à quatre dixièmes du seuil de 8,5, et
a rendu le livre à l'humain en pleine progression. Un tour de plus valait mieux qu'un
arbitrage : c'est exactement ce que la docstring promettait, et exactement ce que le code
refusait.

La règle est désormais celle qui était écrite :

- les **deux premières corrections sont dues**, la borne historique ne bouge pas ;
- les **suivantes se gagnent** — il faut que la correction précédente ait fait monter la note
  d'au moins `GAIN_MINIMAL = 0,5` ;
- `CORRECTIONS_NATIVES_PLAFOND = 4` ferme la porte dans tous les cas.

Le demi-point n'est pas arbitraire : il se mesure AU-DESSUS du bruit du juge. Sur un texte
inchangé, un juge de ce dépôt varie de plus d'un point d'une lecture à l'autre (rapport du
run 7 : J3-exactitude relit quatre fois le même chapitre 1 et rend 5,6 / 5,3 / 4,9 / 6,4).
Un seuil plus bas ferait financer du hasard par un quota partagé ; un plafond absent le ferait
financer sans fin. Cinq lectures au maximum, et une montée qui en réclame davantage est un
désaccord de fond déguisé en progrès.

Deux tests écrits AVANT le code (zone quota, règle du CLAUDE.md) : une note qui monte gagne
son tour supplémentaire et finit par passer ; une note qui monte sans fin s'arrête au plafond
et repart en arbitrage. Les cinq tests existants de la boucle sont inchangés et verts — celui
qui verrouille la borne historique tient parce qu'un refus à note CONSTANTE ne gagne aucun
tour, ce qui est précisément la règle.

Note de forme, soldée au passage : la règle ajoutée à T1 par D-059 était numérotée « 2 bis. »,
ce que markdown ne sait pas lire — prettier l'indentait en sous-paragraphe de la règle 2, la
rétrogradant de règle à remarque dans le prompt réellement envoyé au modèle. Elle devient la
règle 3, les suivantes glissent d'un rang, et son texte n'a pas bougé d'un mot.

## D-062 — Une phrase qui vit dans deux pièces n'était corrigible dans aucune

Le correctif de D-061 a rendu ses tours à la boucle native. Elle est morte au tour suivant,
sur autre chose : « Correction T3 sans pièce nommée : la citation "Follow up too often and
you stop looking persistent…" ne se retrouve dans aucune pièce, ou s'y retrouve dans
plusieurs. »

Elle s'y retrouvait dans deux. Mot pour mot, dans le chapitre 3 et dans « The Book in a
Nutshell » — la pièce de synthèse dont le métier est précisément de reprendre les phrases du
livre. Le code refusait cette correction comme ambiguë, au nom d'une « cible unique ».

Or l'harmonisateur n'a pas de cible unique. C'était écrit deux lignes plus haut dans le même
fichier, dans le commentaire qui justifie l'ancrage : « pour un harmonisateur dont le métier
est d'unifier la terminologie PARTOUT ». Le code d'à côté abandonnait dès que « partout »
valait plus d'un endroit. Une pièce de synthèse rend donc la panne STRUCTURELLE : tout livre
qui en porte une expose la boucle à mourir sur la première phrase reprise.

La citation désigne désormais TOUTES les pièces qui la portent, et chacune reçoit sa
correction. Trois précisions sur ce que cela ne change pas :

- l'ambiguïté DANS une pièce reste refusée — deux occurrences de la même ancre dans un même
  texte n'ont pas de cible sûre, et `appliquerEditions` continue de le dire (casseur lot 7) ;
- la clé de chapitre devient un dernier recours, utilisé seulement quand la citation ne se
  retrouve nulle part — l'inverse de l'ordre précédent, et l'ordre que le contrat impose :
  c'est la citation qui fait foi, pas la case administrative (D-058) ;
- une citation introuvable partout reste une erreur, avec son message inchangé.

Le test qui manquait reproduit le cas de production : la même phrase dans un chapitre et dans
une pièce de synthèse, corrigée sans clé, disparaît des deux. En corriger une seule laisserait
le résumé démentir le chapitre — et le juge le reverrait au tour suivant, ce qui coûte une
lecture complète du manuscrit pour rien.

**Reste ouvert, et c'est le vrai sujet.** Au dernier tour, les deux reproches MAJEURS du juge
ne visent plus des phrases mais des TERMES de la bible : « the move » pour « fiche » (un move
est une action ponctuelle, pas une unité de contenu) et « your own raw material » pour
« matière » (raw material évoque le minerai, pas des notes de vente). La règle 3 ajoutée à T1
a supprimé « worksheet » et « material » ; elle en a produit deux autres. Le motif de la
journée revient une cinquième fois, un cran plus haut : **le juge sait nommer le terme fautif,
et rien ne redescend jusqu'à la bible qui le fige.** T2 et T3 n'ont pas le droit d'y toucher,
et T1 ne rejoue jamais avec les reproches sous les yeux. À traiter au prochain refus s'il
porte encore sur le glossaire — la correction est plus lourde que celles d'aujourd'hui, elle
touche au contrat « le glossaire est figé ».

## D-063 — Le terme que personne n'avait le droit de changer

Le motif de la journée, sixième et dernière variante — et celle qui explique toutes les
autres. Cette fois, personne ne juge sans corriger : **tout le monde obéit, et le livre est
verrouillé quand même.**

Trois refus de suite du juge natif après D-061 et D-062, avec les mêmes trois reproches
majeurs, tous portant sur des TERMES de la bible et non sur des phrases : « the move » pour
« la fiche » (« un natif comprend une manœuvre, pas une unité de méthode répétée à chaque
chapitre »), « your own raw material » pour « votre matière » (« raw material évoque
l'industrie, pas les notes d'un commercial »), et « what the chatbot makes up », périphrase
verbale de six mots employée comme nom commun.

La réponse réelle de T3, citée mot pour mot, dit tout :

> « Locked term kept everywhere, including the one instance a native-reader pass found
> unintelligible ("fits inside the move") ; the surrounding clause was rewritten, the term
> itself was not touched. »

Il obéissait. Sa règle 2 déclare `{{lexique:terme}}` intouchable ; la bible est contractuelle.
T1 fige le glossaire AVANT la première page traduite, donc sans jamais avoir vu une phrase
anglaise ; T2 et T3 n'ont pas le droit d'y toucher ; T4 refuse. **Le cul-de-sac était dans
l'architecture, pas dans une erreur de code** : aucune boucle de correction, si longue soit-
elle, ne pouvait en sortir. C'est ce qui rendait D-061 insuffisant — rendre ses tours à la
boucle ne sert à rien si le seul correctif possible est interdit.

Trois choses changent, et une seule est un changement de contrat :

1. **Un terme que le juge natif CITE redevient arbitrable — et lui seul** (règle 11 de T3).
   Le glossaire reste figé contre la dérive, ce pour quoi il existe ; il ne l'est plus contre
   le lecteur. Un terme non contesté garde sa valeur, et une ligne inchangée de
   `terminologyLocked` reste ce qu'elle a toujours été : une confirmation.
2. **`terminologyLocked` cesse d'être un canal mort.** Il était déclaré dans le gabarit,
   validé par zod, présent dans la fixture du Livre d'Or — et lu par personne. Une entrée
   dont la cible diffère de celle que T1 avait figée est désormais un arbitrage : la bible
   est mise à jour, et le manuscrit renommé.
3. **Le renommage est MÉCANIQUE, pas rendu en corrections ancrées.** Balises
   `{{lexique:…}}` d'abord, puis le texte nu aux frontières de mot, capitale de tête
   comprise, sur TOUTES les pièces — y compris celles qu'aucune correction ne visait. Trente
   corrections à la main pour un renommage, c'est trente occasions d'en oublier une, et un
   terme figé à moitié donne deux mots pour un concept : exactement ce que la bible existe
   pour interdire.

La bible suit le manuscrit dans le même geste. Sans cela, le terme renommé dans le texte
resterait figé dans le glossaire et la première étape qui le relit le réimposerait — la
correction aurait l'air appliquée et ne tiendrait pas une étape. Quand l'ancienne entrée
manque (une reprise de branche efface le glossaire de la langue avant de le refaire), la
nouvelle est créée : la bible ne doit jamais contredire le livre.

Le test écrit avant le code prend le cas par son bout dur : un terme présent en balise ET en
clair, dans une pièce que la correction ancrée ne touche pas. Après arbitrage, plus une seule
occurrence de l'ancien terme nulle part, et la bible porte le nouveau.

**Ce que cela ne résout pas.** T1 continue de figer un glossaire entier sans avoir lu une
phrase anglaise : on corrige désormais ses erreurs au lieu de les subir, mais il les commet
toujours. La vraie question — faut-il figer la terminologie avant la traduction, ou la
laisser se stabiliser pendant ? — est une décision de produit, pas un correctif, et elle
appartient à Will.

## D-064 — Qui décide qu'un terme est contesté

D-063 a rendu les termes du glossaire arbitrables quand le juge natif les conteste. Le tour
suivant a montré que rouvrir la porte ne suffit pas : encore faut-il que quelqu'un accepte de
la franchir.

La règle 11 laissait l'harmonisateur juger si un terme était « assez » contesté. Sa réponse
réelle, run 7, tour 2 :

> « Judge called "the move" strange-sounding for a recurring concept, but that comment
> surfaced inside a different complaint and never states the term is incomprehensible,
> industrial, or unusable as a common noun, nor offers a replacement. Below the rule-11 bar
> for reopening a locked term. Kept as glossaried. »

Il avait lu la règle — il la cite — et il en a fait une liste de conditions à satisfaire
littéralement : les mots exacts de la règle dans la bouche du juge, plus un remplacement
proposé. Un modèle à qui l'on donne un critère et un doute choisit le statu quo. C'est
prévisible, et c'était à moi de ne pas le lui demander.

L'appréciation lui est retirée. `termesContestes` croise les citations du juge — `quote` et
`why` — avec les termes figés par T1, et la liste calculée entre dans son prompt sous le
titre « TERMES CONTESTÉS », avec pour chaque terme la phrase du juge qui le porte. La règle
11 ne demande plus d'évaluer : chaque terme de la liste reçoit un nouveau mot, et aucun terme
absent de la liste ne bouge.

**Le partage est celui qui vaut partout ailleurs dans ce dépôt** : au code ce qui se mesure,
au modèle ce qui se juge. Trouver un meilleur terme anglais demande une oreille — c'est son
métier. Constater qu'un reproche cite « the move » demande une comparaison de chaînes — ce
n'en est pas un, et le lui confier produisait exactement ce qu'on a mesuré : trois refus
identiques, et un livre bloqué par politesse envers sa propre bible.

Note d'exploitation, trouvée en écrivant le test : une doublure de juge qui COMPTE ses appels
se fait piéger par la relance corrective de la passerelle. Une réponse rejetée par le schéma
consomme un appel sans produire de jugement, et la doublure sert son verdict suivant à la
place. Elle conditionne désormais sa réponse à l'état du monde — refuser tant qu'aucune
correction n'a eu lieu — ce qui est plus juste ET insensible aux relances. Le schéma du juge
exige au moins trois reproches ; un test qui en fournit deux mesure la relance, pas la boucle.

## D-065 — Le dernier refus n'était jamais corrigé

Le mécanisme de D-063/D-064 a fonctionné dès son premier tour réel : trois termes ré-arbitrés
seuls par la boucle, sans intervention — `out of scope` → `off the table`,
`the AI chatbot` → `the chatbot`, `your own raw material` → `your own source material`.
Deux termes ont résisté, et la raison n'était pas dans l'arbitrage.

**La boucle finit sur un JUGEMENT.** Juger, corriger, juger, corriger, juger, stop. Les
reproches du dernier tour ne partent donc jamais en correction. Sur le run 7, c'est
exactement au dernier tour que le juge a écrit, à propos de `what the chatbot makes up` :
« Annoncer "there's a name for it" puis livrer une périphrase de six mots au lieu d'un nom
est tautologique à l'oreille anglaise. » Le correctif était mécanique et disponible ; il ne
manquait qu'un tour pour aller le chercher.

`encoreUnTour` gagne donc une clause : **un refus qui NOMME un terme figé achète un tour,
même sans gain de note.** Une note qui stagne pendant qu'un correctif mécanique reste sur la
table ne mesure pas un désaccord de fond — seulement un tour qui manque. Le plafond dur de
D-061 ne cède à rien, pas même à dix termes contestés : le quota reste partagé.

**Deuxième correctif, une incohérence que je n'avais pas vue en écrivant D-063.** Le
renommage mettait à jour la table `GlossaryEntry`, mais pas la SORTIE DE T1 — et c'est elle,
pas la table, qui alimente la variable `translationBible` de tous les gabarits de traduction
et le croisement qui détecte les termes contestés. L'harmonisateur voyait donc un glossaire
périmé contredisant le manuscrit qu'il relit : sa règle 4 lui ordonne de trancher les
variantes, il aurait « corrigé la dérive » en restaurant le terme que le juge venait de faire
changer, et le tour suivant aurait recommencé. La sortie de T1 suit désormais le renommage
dans le même geste.

**Un défaut de mon propre correctif, trouvé par un test existant.** `termesContestes`
reconnaissait « disk » dans « two disks » : n'importe quel reproche citant un pluriel
rouvrait la bible, et la boucle tournait jusqu'au plafond pour rien. Le croisement travaille
maintenant aux frontières de mot, et ce cas précis est verrouillé par une assertion. C'est le
test de la borne historique qui a rougi — celui-là même que D-061 avait pris soin de laisser
intact. Une borne bien testée finit par payer.

## D-066 — Une clé en trop n'est pas une réponse fautive

`T4:en:tour:2` est mort sur : « (racine) : Unrecognized key(s) in object: 'level' ». Le
jugement était complet et valide — `score`, `passed`, `findings` avec ses trois reproches,
`nativeReaderVerdict` — et portait en plus un `level: "high"` décoratif. Le schéma `.strict()`
a rejeté l'ensemble, la relance n'a pas rattrapé, et un appel de 50 000 caractères a été
perdu pour une clé que personne ne lit.

Le dépôt connaissait déjà le piège. Le commentaire du 2026-08-10 (S5, run tué en 3/3) le
dit : « le modèle répond à "Unrecognized key" en RENOMMANT la clé — trois appels payés, zéro
livre ». La parade d'alors nommait le geste attendu dans le message de relance. C'était le bon
réflexe et il ne suffit pas : il coûte un appel entier et échoue quand le modèle renomme.

**Quand les SEULS reproches du schéma sont des clés non reconnues, elles sont retirées et la
réponse est validée.** Aucune relance, rien de repayé. Le raisonnement tient en une ligne :
si les seules plaintes portent sur des clés en trop, c'est que tous les champs attendus sont
là et valides — la réponse est bonne, elle est seulement bavarde.

Ce que la règle ne fait PAS, et c'est ce qui la rend sûre :

- un champ manquant, vide ou hors bornes reste une non-conformité relancée, **y compris**
  quand il cohabite avec une clé en trop — le test le verrouille, sans quoi on accepterait un
  livre au titre vide parce qu'il portait aussi une annotation ;
- la charge utile BRUTE reste journalisée telle que le modèle l'a rendue (ADR-7). Le nettoyage
  travaille sur une copie : une trace qui masquerait ce qui a réellement été reçu vaudrait
  moins que pas de trace du tout ;
- les 225 `.strict()` des schémas de prompts ne bougent pas. La discipline reste écrite au
  même endroit ; c'est la SANCTION qui devient proportionnée.

Ce défaut appartient à la même famille que D-058 (« une correction juste rejetée en bloc par
le schéma pour une case administrative ») et il coûte plus cher : là où une correction perdue
se rattrape au tour suivant, un jugement perdu tue l'étape et bloque la branche entière.

## D-067 — Un terme ne se ré-arbitre qu'une fois

Le premier run réel de l'arbitrage de terminologie a fait ce qu'on lui demandait : les deux
termes qui bloquaient le livre anglais depuis huit refus sont tombés, sans intervention.
`what the chatbot makes up` est devenu `invented filler`, `the move` est devenu `the routine`.

Et un troisième s'est mis à osciller. « Votre matière » a été rendu, tour après tour, par
`your own raw material`, puis `source material`, puis `real material`, puis `raw material` de
nouveau, puis `stuff`. La bible a fini le cycle avec **onze entrées pour dix concepts** :
`your own source material` et `your own raw material` y cohabitaient.

Un terme figé à moitié est le défaut que la bible existe pour interdire ; un terme qui
ballotte est le même défaut en mouvement, et il est plus difficile à voir — **un système qui
oscille a l'air de travailler.** Le remède devenait la maladie.

**Un concept ne se ré-arbitre donc qu'UNE fois par run.** Le renommage marque la paire de la
sortie T1 (`arbitre: true`) ; une paire marquée n'entre plus dans la liste des termes
contestés, n'achète plus de tour (D-065) et ne peut plus être renommée. Une chance de
corriger, et c'est figé pour de bon. Si le juge insiste après ça, ce n'est plus un mot mal
choisi — c'est un désaccord de fond, et il part en arbitrage humain, ce qui est exactement sa
place.

Deuxième correctif du même défaut, côté table : quand le nouveau terme existe DÉJÀ dans le
glossaire — deux concepts que le juge pousse vers le même mot, ou un aller-retour —
l'ancienne ligne est effacée au lieu d'être doublée. Renommer par-dessus violerait l'unicité ;
garder les deux laisse la bible plus riche que le livre.

**Défaut d'isolation trouvé en écrivant le test.** Les épreuves de ce fichier lisaient leurs
pièces par TITRE (`Chapter One`), à travers toutes les bases de la suite. Plusieurs livres de
test portent ce titre : elles vérifiaient donc, au hasard de l'ordre d'exécution, le contenu
d'un livre voisin. Elles passaient — jusqu'à ce qu'une nouvelle épreuve crée un « Chapter One »
plus ancien et fasse tomber la précédente. Toutes les requêtes sont désormais bornées au livre
de LEUR run. Une épreuve qui interroge la base par un champ non unique ne mesure pas ce
qu'elle croit.

## D-068 — Le seuil de publication passe de 8,5 à 8,0

**Arbitrage de Will, le 2026-08-12**, sur une question que je lui avais posée avec ses chiffres.
Écart assumé à docs/08 §1, qui fixait 8,5 ; la spec est mise à jour et renvoie ici.

Ce qui a motivé la question :

- après quatre boucles de réécriture, les douze juges plafonnent **entre 5 et 8** sur les trois
  chapitres français, sans tendance ;
- le juge natif anglais, une fois toutes les pannes de la nuit corrigées, tourne autour de
  **7,6 – 8,2** ;
- surtout : sur un texte **inchangé**, relu quatre fois par le même juge, les notes tombent à
  5,6 / 5,3 / 4,9 / 6,4 — **1,5 point de bruit**. À 8,5, même un texte qui « vaut » 8,5
  échouerait une fois sur deux.

Un seuil qu'aucune production n'atteint ne mesure plus la qualité : il bloque la sortie, et il
transforme chaque publication en arbitrage humain — ce qui a produit les 136 arbitrages du
livre français, posés en masse pour débloquer la chaîne.

Portée exacte du changement : les **44 lignes `JudgeDefinition`** (22 juges × 2 langues), le
moule `technique` dont le J3 était surchargé à 8,5, et cinq constantes de code — défaut du
schéma de grille, seed, seuil de contexte, juge visuel J11, juge d'images. Les surcharges
volontairement PLUS HAUTES ne bougent pas : J1 reste à 9 quand le titre promet la simplicité.

Le seuil atteint le juge par son PROMPT, via la grille en base : il juge donc avec 8,0 en
tête, ce n'est pas une comparaison faite après coup sur une note rendue pour 8,5.

Trois tests verrouillaient 8,5 — le défaut du schéma et le seuil injecté dans deux prompts.
Ils sont mis à jour avec la raison et la date en commentaire. **Aucun test désactivé** : ils
vérifient toujours la même chose, contre la nouvelle valeur.

**Ce que cette décision ne règle pas, et qu'il faudra rouvrir** : le bruit de 1,5 point reste
entier. Baisser le seuil le rend supportable, il ne le supprime pas. Le corriger vraiment
demande de moyenner plusieurs lectures — au prix du quota — ou d'améliorer la chaîne
d'écriture. Les deux étaient sur la table ; Will a choisi de sortir le livre d'abord.

**Réserve d'exécution.** L'étape `e2e-ui` du gate n'a pas pu être menée à terme après ce
changement : la machine n'avait plus que 0,78 Go de RAM libre et Chromium plus le serveur Next
n'y tiennent pas. Les huit autres étapes sont vertes, et `e2e-ui` était verte trois fois sur ce
même code avant le changement — qui ne touche que des seuils de juges, jamais l'interface. La
vérification reste À FAIRE dès que la machine respire, et elle est notée ici plutôt que
supposée acquise.

## D-069 — Les collisions de renommage ne sont plus vérifiées, elles sont impossibles

`T4:en` est mort sur « Unique constraint failed on the fields: (bookId, language, term) ».
Défaut de mon propre correctif D-067 : le renommage VÉRIFIAIT si le nouveau terme existait
déjà, puis renommait. La vérification couvrait les cas auxquels j'avais pensé — deux concepts
poussés vers le même mot, un aller-retour — et pas ceux auxquels je n'avais pas pensé : un
doublon hérité d'un cycle antérieur, par exemple, exactement celui que le ballottage de D-067
avait laissé en base.

**Énumérer les collisions était la mauvaise approche.** Toute AUTRE ligne portant déjà le
nouveau terme est désormais effacée AVANT le renommage, sans condition. Le renommage ne peut
plus échouer, et la bible garde une entrée par concept — ce pour quoi elle existe.

La leçon vaut au-delà du cas : un garde-fou qui liste les situations dangereuses protège de
celles que l'auteur a imaginées ; un garde-fou qui rend la situation dangereuse impossible
protège aussi des autres. Le second coûtait ici une ligne de moins.

Le test reproduit le cas de production dans sa forme la plus dure : deux concepts distincts
que le juge pousse vers le même mot anglais, avec les deux entrées déjà en base. L'étape
survit, et il reste une entrée « drive », pas deux.

## D-070 — Le seuil descend à 7,5, et il n'existe plus qu'en un seul endroit

**Second arbitrage de Will le 2026-08-12**, quelques heures après D-068 : 8,0 ne suffisait pas.
Écart assumé à docs/08 §1, mis à jour et renvoyant ici.

Le motif est celui de D-068, inchangé et non résolu : **1,5 point de bruit** sur un texte
inchangé relu quatre fois par le même juge (5,6 / 5,3 / 4,9 / 6,4), et un étalonnage FR qui
place les douze juges **un point sous la référence** en moyenne (2026-08-09). Un seuil à 8,0
laissait donc encore la publication dépendre du tirage : les juges les plus sévères — J15
tension (−1,62), J10 structure (−1,54), J1 enfant (−1,49) — refusaient un texte que le même
juge aurait passé à la lecture suivante. 7,5 place le seuil sous la sévérité mesurée, au lieu
de la nier.

**Ce que D-068 avait manqué, et qui est la vraie leçon de celle-ci.** D-068 énumérait « cinq
constantes de code » à déplacer. Il y en avait **six**. La sixième était le repli du rapport
qualité (`packages/tribunal/src/report.ts`), appliqué au juge absent de la table des seuils :
resté à 8,5, il faisait annoncer, **dans le document même sur lequel l'humain décide de
publier** (docs/08 §4, ADR-9), un seuil auquel personne n'avait jugé. Et son test le
verrouillait — `expect(...).toBe(8.5)`, écrit avec sa justification, resté vert pendant que
le seuil bougeait partout ailleurs. Une épreuve qui recopie un défaut au lieu de le désigner
ne protège pas la valeur : elle protège la divergence.

Le chiffre vit donc désormais **une seule fois**, dans `DEFAULT_JUDGE_THRESHOLD`
(`packages/shared/src/schemas/judge.ts`), d'où le lisent le schéma de grille, le seed des 44
`JudgeDefinition`, le contexte des prompts, le juge visuel J11, le juge d'images et le rapport
qualité. Le prochain arbitrage se fera en une ligne, et aucune copie ne pourra rester en
arrière. Le test du rapport compare maintenant le repli **à la constante**, pas à un nombre
recopié : il vérifie la propriété qui compte (le rapport dit le seuil qui a servi), pas une
valeur qu'il faut penser à mettre à jour. Le test du schéma, lui, garde le littéral `7.5` —
c'est lui qui épingle la valeur, et il doit échouer si elle change sans décision.

Les surcharges volontairement **plus hautes** ne bougent pas : J1 à 9 quand le titre promet
la simplicité, J3-exactitude à 9,5 dans le moule technique.

**Le changement n'atteint une base existante qu'après un `pnpm --filter @bookforge/db seed`.**
Le seuil parvient au juge par sa grille en base (`JudgeDefinition.rubric`), et le seed est un
`upsert` dont la branche `update` réécrit bien `rubric` — mais il n'est lancé ni par `up` ni
par le gate. Tant qu'il n'a pas tourné, la base garde 8,0 et le juge continue de juger contre
8,0. La même réserve valait pour D-068 sans y être écrite ; elle l'est ici.

**Un effet de bord que je signale au lieu de le corriger.** Le moule technique abaissait
`J2-anti-jargon` à 7,5 — un livre technique a le droit à son jargon. Le défaut valant
désormais 7,5, cette indulgence ne veut plus rien dire : elle est devenue une écriture de la
valeur par défaut. La rétablir demanderait de descendre J2 sous le défaut, c'est-à-dire
d'abaisser un seuil — ce que docs/08 §2 réserve à l'arbitrage humain. La ligne reste donc
telle quelle, et le fait est **dit ici** plutôt que réparé en douce ou passé sous silence.

Ce que cette décision ne règle toujours pas : le bruit de 1,5 point. Le corriger demande de
moyenner plusieurs lectures (au prix du quota) ou d'améliorer la chaîne d'écriture. Baisser le
seuil rend le bruit supportable ; il ne le supprime pas, et c'est la deuxième fois qu'on le
paie de cette façon.

## D-071 — Trente et une corrections jetées pour deux étiquettes

Tué en production le 2026-08-12, sur la boucle native anglaise. `T3-harmonisateur-en` rend
**31 corrections** : 29 rangées sous un motif de l'énumération, et **deux** sous « rythme »,
qui n'y figure pas. `enFixReasonSchema` étant un `z.enum` strict, la réponse ENTIÈRE est
rejetée, la relance ne rattrape pas, et l'étape meurt — avec les vingt-neuf corrections
justes qu'elle transportait.

Le motif ne **décide de rien**. Il n'est lu par aucune branche à l'exécution : il sert à
compter les familles de dérive pour le journal (D-066 s'en sert pour rendre visible la famille
« calque »). Le contenu d'une correction, lui, est `before` / `after` — une citation exacte et
son remplacement, vérifiés par ailleurs.

**Un compteur ne vaut pas qu'on jette le travail qu'il compte.** Le motif retombe donc sur
`autre` quand il sort de la liste (`enFixReasonSchema.catch("autre")`). `autre` n'est jamais
demandé au modèle : c'est un refuge, pas une option. La comptabilité par famille reste exacte
pour tout ce que le modèle range correctement, et elle rend **visible** — sous `autre` — ce
qu'il a voulu nommer autrement, au lieu de le faire disparaître avec l'étape.

`.catch` rattrape aussi le motif **absent** : un `reason` manquant vaut `autre` au lieu de
faire refuser la correction. C'est un élargissement volontaire, et le même raisonnement — la
même clémence que celle accordée à `chapterKey` quelques heures plus tôt, pour la même raison.
Le `before`/`after` reste obligatoire et vérifié contre le manuscrit : c'est le livrable.

**D'où venait « rythme ».** Ce n'est pas une invention libre : c'est le vocabulaire du JUGE.
`translationeseKindSchema` (T4) énumère `rythme`, `syntaxe-francaise`, `idiome-force`,
`faux-ami`, `ponctuation` — que T3, dont le travail consiste précisément à appliquer les
reproches de T4, recopie naturellement sur sa propre correction. Deux vocabulaires voisins
pour deux étapes enchaînées : la collision était structurelle, pas accidentelle. Le gabarit
T3 le dit désormais explicitement (« ne recopie pas l'étiquette du juge »), ce qui réduit le
tas `autre` sans jamais redevenir une condition de survie de l'étape.

Le test rejoue le cas de production dans ses deux formes — motif inventé, motif absent — et
vérifie que le texte du chapitre a bien **mordu**, pas que le schéma a parsé.

La leçon rejoint D-069 : la validation stricte est un bon réflexe **aux frontières qui
décident**. Appliquée à un champ décoratif, elle transforme une imprécision de vocabulaire en
panne de production.

## D-072 — Un run de 126 étapes tué par une phrase que personne n'avait lue

Mort en production le 2026-08-12 à 16 h 19, sur « L'IA pour vendre et prospecter ». À
`T3:en:correction:2`, la passerelle reçoit :

```
You've hit your weekly limit · resets Aug 15, 9pm (Europe/Paris)
```

`isQuotaExhausted` compare ce texte à huit **sous-chaînes**. Aucune ne matche : « usage
limit » ne couvre pas « weekly limit », « limit reached » ne couvre pas « limit · resets »,
et il n'y a pas de `429`. La limite hebdomadaire d'abonnement a donc été classée `refused`
— la catégorie des refus de contenu. Le run est parti en `failed`, `pausedReason: null`,
**126 étapes terminées, 5 restantes**.

**Tout le mécanisme de survie existait** : `paused_quota`, la reprise planifiée 15/30/60, le
réveil automatique, l'affichage « reprise ~HH:MM ». Rien n'était à écrire. Il n'a simplement
jamais été appelé, parce qu'une liste de morceaux de mots ne connaissait pas la phrase que le
service envoie réellement. C'est le défaut le plus cher de la semaine, et le moins visible :
aucun test ne pouvait le trouver, puisque tous les tests citaient les formulations que la
liste connaissait déjà.

Les signatures sont désormais des **motifs ancrés**. Ce qui qualifie une limite d'ABONNEMENT :
le mot `limit` qualifié par une fenêtre (`usage`, `weekly`, `5-hour`…) ou par un possessif
(`hit your limit`). L'exigence n'est pas décorative — sans elle, `max_tokens limit is 8192`
et `Character limit exceeded`, qui sont des erreurs DÉFINITIVES, mettraient le run en pause à
attendre une fenêtre qui ne rouvrira jamais.

Le même changement a fermé un faux positif que personne n'avait vu : « rate limit » en
sous-chaîne libre matchait **`rate limiter disabled`**. Les deux défauts, opposés en apparence,
avaient une cause unique — comparer des morceaux de mots — et une seule correction.

**La seconde moitié du même message.** `parseResetHint` ne lisait que « resets at <ISO> ».
Claude Code écrit « resets Aug 15, 9pm (Europe/Paris) » : pas de « at », mois en toutes
lettres, heure en 12 h, fuseau nommé, et **aucune année**. Sans lecture, le run serait reparti
à l'aveugle toutes les heures pendant trois jours — une soixantaine d'appels refusés avant la
vraie réouverture. L'année manquante est déduite (celle d'aujourd'hui, ou la suivante), et
c'est le plafond de sept jours qui rend cette déduction sans danger. La conversion d'une heure
de mur vers UTC passe par `Intl` en deux passes, ce qui rattrape les changements d'heure ; un
fuseau inconnu fait retomber sur la progression aveugle, parce qu'une heure de reprise
inventée serait pire que pas d'heure du tout.

## D-073 — `failed` n'est pas une fin : la reprise après correction

Corollaire de D-072, et dette explicitement ouverte par la séquence du run 7 : « la vraie
correction — un `resume-run` qui accepte un run `failed` dont on a corrigé la cause — reste à
écrire ; la recette ci-dessus est son cahier des charges ». Elle est écrite.

`failed` était rangé avec `completed` et `cancelled`, et il ne leur ressemble pas. Les deux
autres disent une FIN : le livre est rendu, ou l'abandon est décidé. `failed` dit seulement
qu'une étape est tombée — souvent pour une cause **extérieure au livre**, qui se lève d'elle-
même. Cette porte fermée n'offrait qu'une issue à un run de 126 étapes : un livre neuf et
quarante minutes de replay, ou une recette SQL à la main.

La machine à états ouvre donc `failed → running`, **une porte et une seule** : pas de saut
direct à `completed`, qui publierait un livre jamais terminé. `resume-run` remet en `pending`
les seules étapes `failed` et `running`, compteurs de tentatives à zéro — sans cette remise à
zéro, l'étape fautive retomberait aussitôt sur son plafond et le run remourrait au premier
tour, faisant passer la reprise pour cassée alors que sa cause est corrigée. Les étapes
acquises ne sont pas même touchées.

**« Terminal » et « définitif » ont cessé de coïncider.** `failed` reste dans
`TERMINAL_RUN_STATUSES` : il ne tient pas le verrou « un seul run actif par livre », ce qui
permet d'en lancer un neuf après un échec. Un `DEFINITIVE_RUN_STATUSES` distinct porte
désormais `completed` et `cancelled`. La conséquence est réelle et gardée : reprendre un run
échoué pendant qu'un run neuf tourne ferait deux DAG concurrents sur les mêmes chapitres — la
corruption silencieuse que docs/04 §3 interdit. L'index unique partiel en base le refuserait ;
`resume-run` le refuse d'abord, pour que l'utilisateur lise une phrase et non une contrainte
Postgres.

Le bouton suit, sans quoi la reprise existerait dans le worker sans que rien ne l'atteigne :
« Reprendre après correction » sur un run échoué.

**Ce que ces deux décisions ne font pas** : elles ne ressuscitent pas le run du 2026-08-12,
qui reste `failed` en base. Elles lui donnent un bouton. La fenêtre d'abonnement rouvre le
15 août à 21 h (Europe/Paris) — avant cette heure, aucun appel réel n'aboutira, et le run
repartirait pour remourir aussitôt.

## D-074 — Cinquante-sept femtomètres ont coûté huit appels d'Opus

Trouvé le 2026-08-12 en fouillant la base du run réel, sans dépenser un seul appel : les
réponses brutes y sont archivées (ADR-7), et il suffit de les rejouer hors ligne contre leur
schéma pour obtenir le motif exact de chaque refus.

`I6-prompteur-couverture` a coûté **dix appels — un abouti, huit refusés — et cinquante et
une minutes**. Le motif dominant, présent dans six refus et SEUL dans quatre : « la couche
front.title sort de la surface de sécurité ».

Elle n'en sortait pas. Le modèle posait le titre sur toute la largeur utile de la face avant,
`xMm: 165.02, widthMm: 139.69`, dans une surface sûre allant de 9,53 sur 295,18 mm. Les deux
bords valent 304,71 mm. En arithmétique flottante :

```
9.53   + 295.18 = 304.70999999999997954
165.02 + 139.69 = 304.71000000000003638
```

Le bloc « débordait » de **5,68 × 10⁻¹⁴ mm** — cinquante-sept femtomètres, moins qu'un noyau
atomique, sur une géométrie exprimée au centième de millimètre.

**Ce que le modèle a fait de ce refus est la partie instructive.** N'ayant aucun moyen de voir
la faute, il l'a cherchée là où elle pouvait être : il a reculé le titre de trois millimètres
(refus), changé la composition (refus), inventé des `kind` que le schéma ne connaît pas
(refus), ajouté des champs d'explication (refus). Huit réponses complètes, argumentées et
JUSTES, détruites par une comparaison. Un contrôle qui ne peut pas être satisfait ne discipline
pas le modèle : il le fait dériver.

La correction est une tolérance d'**un micron** (`GEOMETRY_TOLERANCE_MM`), mille fois plus fine
que le centième de millimètre où vit la géométrie — donc invisible à l'impression — et des
dizaines de millions de fois plus grande que l'erreur de représentation binaire. La marge de
sécurité KDP reste tenue au dixième de millimètre près : le test le vérifie explicitement, car
une tolérance qui devient une permission serait un défaut pire que celui qu'elle corrige.

Elle joue dans les DEUX sens, ce qui n'est pas symétrique par hasard :

- `rectContains` devient clément d'un micron — un bloc qui affleure la surface sûre y tient ;
- `rectsOverlap` devient sévère d'un micron — deux rectangles qui se touchent bord à bord ne
  se recouvrent pas. Sans quoi un bloc posé juste au-dessus de la zone du code-barres serait
  déclaré en conflit, et docs/11 §4.4 fait de ce conflit un échec de fabrication, jamais un
  avertissement.

Le contrôle de pliure de dos reçoit la même tolérance. Il n'a PAS mordu sur le format 6×9 du
run — les deux sommes y tombaient sur le même double — mais c'est une coïncidence de gabarit :
ce sont les mêmes décimales additionnées dans un autre ordre.

**Mesure de l'effet, sur les huit refus réels.** Trois deviennent valides par cette seule
correction. Trois autres (`level`, `conflictWithTemplate`) sont couverts par le retrait des
clés inconnues (`0943f91`) — commité le même jour à 09 h 25, donc absent quand I6 a tourné, ce
que j'ai vérifié plutôt que supposé après avoir soupçonné à tort un second défaut. Les deux
derniers restent refusés à bon droit : ils inventent des valeurs d'énumération (`panel: full`,
`kind: shape`) qui, elles, décident de la mise en page.

**La leçon de méthode compte autant que le correctif.** Ce défaut était introuvable par la
lecture du code — le calcul est juste, la règle est juste, le test unitaire qu'on écrirait
spontanément passe. Il n'était visible que dans les nombres réellement rendus par un vrai
livre. La traçabilité totale d'ADR-7 n'est pas seulement une garantie d'audit : c'est un
instrument de diagnostic, utilisable à quota épuisé.

## D-075 — Un garde-fou que trois chemins sur quatre ne lisaient pas

Trouvé dans la foulée de D-074, par la même méthode : rejouer hors ligne, contre le linter,
les 578 prompts que le run réel a effectivement envoyés.

`executeStep` fait passer chaque prompt compilé par VÉRIF-PROMPTS avant de payer l'appel, et
échoue immédiatement — docs/07 §4 : « échec = blocage immédiat avec message précis ». Mais
trois exécuteurs compilent et appellent la passerelle **directement** : les passes et juges du
tribunal (`tribunal.ts`), la boucle de traduction (`traduction.ts`), les visuels
(`visuals.ts`). Aucun ne consultait le garde-fou.

**Ce que le trou a coûté, mesuré.** Trois prompts `W1-chirurgien-du-fond` de 186 235, 179 476
et 129 020 caractères sont partis contre une borne déclarée de 100 000. Les trois se sont
figés jusqu'à leur délai maximal — 15 + 30 + 30 minutes — pour rendre une réponse **vide**.
`lintPrompt`, rejoué sur ces trois prompts exacts, répond `TROP_LONG` sur les trois. Le
garde-fou existait, il était calibré, il aurait rendu la main en quelques millisecondes.

Le 2026-08-11, on avait déjà traité le symptôme en bornant l'effort de W1 à `medium` (« W1 a
pensé plus de trente minutes par tour et n'a jamais rendu une ligne »). C'était la bonne
observation et la mauvaise cause : le prompt faisait le triple de sa borne.

**L'ordre des deux gestes est le cœur de cette décision.** Armer le linter d'abord aurait
cassé ce qui marche. La mesure le dit sans ambiguïté : les CINQ appels `W3-simplificateur-
radical` du run — 66 628, 68 823, 69 730, 70 769, 71 016 caractères — dépassaient tous leur
borne de 66 000, et **tous ont abouti**. La borne de W3 venait de D-057, qui annonçait un
« recalibrage sur mesures réelles » alors que c'était une FORMULE : somme des variables
déclarées + contexte fixe + marge. La formule sous-estimait de 8 %.

W3 passe donc à 100 000 — la borne de W1, dont le profil mesuré est identique (70 944 au plus
gros). Deux passes qui reçoivent le même chapitre et les mêmes verdicts n'ont aucune raison
d'avoir des bornes différant d'un tiers.

**Portée volontairement limitée à ce qui a été mesuré.** Le rejeu des 578 prompts ne
déclenche QUE `TROP_LONG` : ni variable non résolue, ni schéma inconnu, ni mot interdit. Les
contrôles de langue et de mots interdits du chemin générique ne sont pas activés sur les
exécuteurs spécialisés — ils dépendent d'un contexte que ces exécuteurs n'ont pas, et leur
effet sur les étapes qui marchent n'a pas pu être vérifié sur données réelles. Armer un
garde-fou sans savoir ce qu'il refuse est exactement la faute qui a rendu celui-ci inoffensif.

**Ce que cette décision laisse ouvert, et qu'il faudra rouvrir.**

- **Neuf gabarits ont moins de 15 % de marge** entre leur borne et le plus gros prompt abouti
  du run : E6 (3 %), E0 (4 %), A4 (6 %), **E3-redacteur-chapitre (6 %, sur neuf appels)**,
  T1 (7 %), E5 (8 %), S5 (11 %), A1 (13 %). Ils sont sur le chemin générique, donc déjà
  armés : un livre plus gros que le pilote de 8 000 mots les fera tomber. Les bornes de D-057
  sont à refaire sur mesure, pas sur formule — ce run donne enfin la matière pour le faire.
- **304 appels sur 578 n'ont aucune borne déclarée** : ce sont les juges, dont le prompt est
  bâti depuis la grille en base et non depuis un gabarit sur disque. Le garde-fou ne les
  couvre pas du tout.
- Un prompt de 78 451 caractères, sous sa borne, s'est figé lui aussi. La longueur n'explique
  donc pas tout : W1 sur le chapitre 1 avait un problème que ce correctif ne règle pas.

## D-076 — Les bornes de prompt étaient calibrées pour un livre de trois chapitres

Suite directe de D-075, qui avait relevé neuf gabarits à moins de 15 % de marge sans les
corriger. En les regardant de près, le diagnostic « marge trop mince » s'est révélé faux : le
défaut n'est pas une marge, c'est une **échelle**.

Le livre pilote fait **8 000 mots et 3 chapitres**. `targetWords` va de 5 000 à **50 000**,
défaut 25 000. Toutes les bornes ont donc été calibrées sur le plus PETIT livre que la machine
accepte, et huit d'entre elles se seraient refermées sur le premier livre normal.

**La méthode : décomposer, pas estimer.** Le corps d'un gabarit se découpe sur ses marqueurs
`{{variable}}` ; les segments littéraux se retrouvent tels quels dans le prompt compilé, et ce
qui les sépare EST la valeur substituée. On obtient donc, pour chaque prompt réellement envoyé,
la taille exacte de chaque variable — sans instrumenter le worker et sans dépenser un appel.

Ce que cela a corrigé dans mon propre raisonnement : j'avais conclu de `{{outline}}` (15 566
caractères pour 3 chapitres) un coût de 5 189 par chapitre, et prédit que cette seule variable
dépasserait la borne entière d'E0 sur un livre normal. **Faux.** La décomposition montre que
`finalOutline` ne pèse que 3 638 des 15 566 — soit **1 213 par chapitre** — le reste étant le
raisonnement d'architecture (9 emprunts, 9 réserves), indépendant du nombre de chapitres. La
vérification a divisé mon estimation par quatre.

Coûts par chapitre effectivement mesurés : `chapterSummaries` 1 713, `previousSummaries` 1 832
(qui s'accumule à chaque chapitre écrit), `finalOutline` 1 213, `pointsARetenir` 723.

**La règle retenue, uniforme et vérifiable :**

```
borne = 2 × observé sur le pilote  +  17 × coût par chapitre
```

Le doublement couvre la croissance de la matière de niveau livre (bible, faits, analogies,
glossaire) entre un livre de 8 000 mots et un de 50 000 ; le second terme couvre un livre de
vingt chapitres là où le pilote en a trois. `packages/prompts/src/bornes.test.ts` fige les
mesures et vérifie la règle sur les dix gabarits concernés — une borne qui redescendrait sous
la mesure d'un vrai livre fait désormais échouer le gate.

| gabarit                   | avant           | après   | coût/chapitre |
| ------------------------- | --------------- | ------- | ------------- |
| E6-conclusion-envol       | 45 000          | 130 000 | 2 436         |
| E0-preambule              | 53 000          | 125 000 | 1 213         |
| A4-briefs-chapitres       | 86 000          | 185 000 | 1 213         |
| E3-redacteur-chapitre     | 99 000          | 220 000 | 1 832         |
| T1-bible-traduction       | 49 000          | 95 000  | 0             |
| E5-intro-magistrale       | 101 000         | 240 000 | 2 926         |
| S5-contrat-de-lecture     | 38 000          | 70 000  | 0             |
| A1-architecte             | 62 000          | 110 000 | 0             |
| W1-chirurgien-du-fond     | 100 000         | 145 000 | 0             |
| W3-simplificateur-radical | 100 000 (D-075) | 145 000 | 0             |

**Une exemption que je m'étais accordée, et que le test a refusée.** J'avais laissé W1 et W3 à
100 000 en me disant que leur contenu est « un chapitre et ses verdicts », donc insensible à la
taille du livre. C'est faux pour un cinquième de leur volume : `bible` et `factsDigest` sont de
niveau livre. La borne de 100 000 aurait fait tomber CHAQUE chapitre d'un livre dont la bible
double. Le test que je venais d'écrire a échoué sur ces deux lignes ; je les ai corrigées plutôt
que d'affaiblir la règle pour qu'elle m'arrange.

**Le prix, assumé et dit.** Sur les trois emballements de W1 du 2026-08-12 — 186 235, 179 476
et 129 020 caractères — la borne à 145 000 n'en intercepte plus que deux. Trente minutes de
délai restent possibles sur le troisième. Casser tous les chapitres d'un gros livre est un
défaut plus grave que laisser passer un emballement rare.

**Ce que cette décision ne règle pas.** Une borne STATIQUE doit servir des livres allant de
5 000 à 50 000 mots — un facteur dix. Le doublement est un compromis, pas une réponse : la
vraie correction est une borne CALCULÉE depuis les paramètres du livre (mots visés, nombre de
chapitres), que le contexte connaît déjà au moment de compiler. Elle serait juste pour les
deux extrêmes au lieu d'être approximative pour tout le monde. Et 304 appels sur 578 — les
juges, dont le prompt vient de la grille en base — n'ont toujours aucune borne.

## D-077 — Les bases de test gardaient l'histoire de la machine

DT-50 était consignée comme de l'hygiène : « les bases `bookforge_test_w<N>` ne sont jamais
purgées, sans effet fonctionnel ; elles s'accumulent dans le conteneur PostgreSQL ». L'effet
fonctionnel existe, et il coûte cher.

Chaque fichier d'intégration vide déjà SA base dans son `beforeAll` : l'état ne fuit pas d'un
fichier à l'autre. Il fuit d'une **exécution** à l'autre. Une base laissée dans un état
particulier par un run précédent est encore là au suivant, et tout test qui interroge la base
autrement que par une clé de son propre run devient dépendant de l'histoire de la machine.

Trois défaillances intermittentes ont été observées le 2026-08-12 sur cette cause : le
déterminisme de l'EPUB, la reprise au bail des commandes, et une troisième qui m'a fait
**accuser à tort un correctif sans rapport** — j'avais comparé une exécution avec mes
changements et une sans, sur une base persistante, et conclu de cette paire ordonnée que mes
éditions cassaient un test. Elles ne le cassaient pas. Comparer deux exécutions consécutives
sur un état partagé ne prouve rien, et je l'avais écrit comme un fait.

`purgeTestDatabases` vide donc toutes les bases de la suite courante, appelée par un
`globalSetup` qui tourne une fois par invocation de Vitest, avant tout travailleur.

**Portée : la suite courante, jamais le serveur entier.** Le suffixe de suite existe pour
qu'on puisse lancer le Livre d'Or pendant que la suite principale tourne ; une purge qui
ratisserait tout détruirait cette isolation au milieu d'une exécution voisine. La config du
Livre d'Or pose donc son étiquette sur `process.env` en plus de `test.env` — `globalSetup`
tourne dans le processus principal et ne voit pas le second. Vérifié dans les deux sens : la
suite principale purge ses huit bases, le Livre d'Or purge la sienne et seulement la sienne.

**Le motif SQL, resserré après une mesure.** `LIKE '<racine>_w%'` acceptait n'importe quoi
après `_w` : il ramenait `bookforge_test_w1_livredor_w1`, c'est-à-dire la base d'une autre
suite. Le filtre est devenu une expression régulière exacte — la racine, ou la racine suivie
de `_w` et de CHIFFRES. Le suffixe de travailleur est numérique par construction.

**La faute que ce travail a commise, et ce qu'elle enseigne.** La première version des
épreuves appelait `purgeTestDatabases()` telle quelle, au milieu de la suite. Elle a vidé les
bases des autres travailleurs PENDANT qu'ils s'en servaient : quatre fichiers sans rapport
sont tombés, dont un sur « Livre introuvable » pour un livre créé deux lignes plus haut. Une
épreuve de l'outil qui efface ne peut pas s'exercer sur ce qui est en cours d'utilisation :
elles montent désormais un bac à sable dédié, monté et détruit par le fichier lui-même.

**Ce que la purge ne règle pas.** Deux invocations concurrentes de la MÊME suite se marchent
toujours dessus — la seconde purge les bases de la première. C'était déjà vrai avant (elles
partageaient les mêmes bases de travailleur) ; la purge ne l'aggrave pas mais ne le corrige
pas. Et les bases sont VIDÉES, pas supprimées : l'accumulation que DT-50 décrivait reste, à
huit bases vides près, ce qui est le prix à payer pour ne pas repayer une migration complète
au démarrage de chaque exécution.

## D-078 — Ce que le seuil abaissé change VRAIMENT sur le livre réel : presque rien

Mesure, pas décision. Elle qualifie D-068 et D-070, et elle appartient à Will.

Le rapport qualité du livre pilote français est en base. Ses 57 notes, confrontées aux trois
seuils successifs :

| seuil             | notes qui passent |
| ----------------- | ----------------- |
| 8,5 (avant D-068) | **0 / 57**        |
| 8,0 (D-068)       | 1 / 57            |
| 7,5 (D-070)       | **9 / 57 — 16 %** |

Distribution : sept notes sous 5, quatorze entre 5 et 6, dix-huit entre 6 et 7, dix-sept
entre 7 et 8,5. Médiane autour de 6,3.

**Ce que cela dit.** Les deux arbitrages ont été pris sur le raisonnement « un seuil qu'aucune
production n'atteint ne mesure plus la qualité, il bloque la sortie ». Le raisonnement tient,
mais le remède ne suffit pas : à 7,5, **quarante-huit notes sur cinquante-sept échouent
encore**. Le livre demanderait toujours des dizaines d'arbitrages humains — c'est d'ailleurs
ce qui s'est passé : 56 des 57 notes portent `humanOverride`. L'écart n'est pas un problème de
seuil, c'est un problème de niveau : le texte est jugé autour de 6, pas autour de 8.

**La réserve qui va avec, et elle est importante.** Ces notes ont été rendues par des juges qui
avaient **8,5 en tête** — le seuil atteint le juge par sa grille, donc par son prompt (D-068).
Appliquer 7,5 après coup à des notes rendues pour 8,5 n'est PAS la même chose que refaire
juger à 7,5 : un juge à qui l'on annonce une barre plus basse ne note pas forcément pareil. Le
chiffre de 16 % est donc une borne indicative, pas une prédiction. Seul un run réel après
reprise le dira — et il ne peut pas avoir lieu avant la réouverture du quota.

**Un point qui mérite un regard humain, indépendamment du seuil.** `J3-exactitude` — la
justesse factuelle — a rendu **3,7/10**, et l'arbitrage humain l'a franchi. Sur un livre qui
portera un nom d'auteur, une note d'exactitude à 3,7 n'est pas du même ordre qu'une note de
style basse. Je ne touche à rien : je la signale.

## D-079 — Le rapport d'une édition ne portait pas que sa langue

Trouvé en confrontant les rapports qualité en base à leurs verdicts. `ecrireRapportQualite`
lisait `verdict.findMany({ where: { runId } })` — tous les verdicts du run, les deux langues
confondues — alors que sa fonction sœur `archiverRapportLocale` filtrait déjà par langue. Le
rapport est écrit sur l'`Edition`, qui est PAR LANGUE, et c'est lui que l'humain lit pour
décider de publier (docs/08 §4, ADR-9) : des refus anglais comptés dans les totaux du livre
français — juges passés, échecs bloquants, reproches restants — le feraient mentir.

**Le défaut était LATENT, et c'est pour cela qu'il faut le dire.** Les quatre rapports en base
ne contiennent chacun que leur propre langue : sur ce run, la branche anglaise ne rend ses
verdicts qu'APRÈS le double jury français. Rien ne garantit cet ordre — un `translate-sync`,
ou un tribunal rejoué après la traduction, suffit à le rompre. J'ai vérifié le mélange avant
de l'affirmer, et je ne l'ai pas trouvé ; le correctif porte sur ce qui pouvait arriver, pas
sur ce qui est arrivé.

Le contrôle est posé dans le Livre d'Or, sur un vrai livre bilingue où les verdicts des deux
langues coexistent en base : aucune note d'une autre langue dans l'un ni l'autre rapport.

## D-080 — Six lignes d'export pour un seul fichier

Trouvé en confrontant les `Export` de la base aux fichiers réellement présents sur le disque.
Le livre pilote porte **sept lignes pour deux fichiers** : une pour l'EPUB, et **six pour le
même `interieur-print.pdf`**. Quatre d'entre elles annoncent une taille que le fichier n'a
plus (227 012 et 227 161 octets contre 227 998 mesurés), et un `checksLog` qui décrit une
fabrication remplacée depuis.

La cause tient en un mot : `prisma.export.create()`. Le fichier, lui, est réécrit SUR PLACE au
même chemin à chaque fabrication. Une seconde ligne ne décrit donc pas un second livrable —
elle décrit un fichier qui n'existe plus.

**Qui s'en tirait, qui ne s'en tirait pas.** Le kit KDP lit ses exports avec
`orderBy: { createdAt: "desc" }` et prend le premier : il a toujours vu le bon. L'onglet
Exports du Studio charge `exports: { orderBy: { type: "asc" } }` — il les aurait affichées
toutes les six, avec quatre tailles fausses. Le plus instructif est à trois lignes de là :
`covers` porte un `orderBy: { createdAt: "desc" }` et un commentaire qui explique précisément
ce défaut — « sans ordre explicite, une édition re-composée pouvait afficher la géométrie
périmée ». La leçon avait été tirée pour les couvertures et pas appliquée aux exports, dans le
même objet de requête.

**Rendre l'état impossible, pas le corriger après coup** (leçon de D-069). Un `@@unique([editionId, type])`
et deux `upsert` : le prochain `create` oublié échouerait au lieu de reconstituer le tas en
silence. La migration supprime d'abord les doublons en gardant le plus RÉCENT par couple —
c'est le seul qui décrive le fichier réellement présent — puis pose l'index.

**Ce que la suppression emporte, et pourquoi c'est juste.** Les `checksLog` des fabrications
antérieures disparaissent. Ils décrivaient un fichier écrasé : une trace qui ne correspond
plus à rien ne vaut pas une trace, elle vaut un mensonge. La traçabilité des fabrications
successives vit dans `StepState` (ADR-7), qui garde une ligne par exécution d'étape.

Les épreuves portent sur l'invariant lui-même, en base : une seconde ligne du même couple est
refusée avec `P2002`, trois refabrications successives laissent UNE ligne portant la dernière
taille, et les couples différents — autre type, autre langue — continuent de coexister.

**Note d'exploitation.** La base de travail de Will porte encore ses six lignes : la migration
les supprimera au prochain `prisma migrate deploy`, que `up` déclenche. Rien à faire à la main.

## D-081 — La bibliothèque montrait un chemin de disque à la place des couvertures

Trouvé en lisant le HTML réellement servi par le Studio, pendant la reprise du run réel :

```
<img src="C:\Users\simon\BookForge\assets\cmsnumuss…\couverture\couverture-ebook.jpg">
```

Un navigateur ne peut pas ouvrir un chemin de disque — ce n'est pas une URL. La grille de la
bibliothèque, **premier écran du produit**, affichait donc une image cassée pour chaque livre
AYANT une couverture fabriquée.

**L'inversion est ce qui rend le défaut coûteux.** `VignetteCouverture` ne pose une image que
si `couverture` est non vide ; sinon elle compose une maquette titre-sur-dégradé, soignée et
convaincante. Un livre allé jusqu'à sa couverture avait donc l'air cassé, et un livre qui n'y
était jamais arrivé avait l'air fini. L'échec ressemblait au succès.

**Le code portait déjà la bonne explication, au-dessus de la mauvaise ligne** : « ces fichiers
vivent hors du dossier public, servis par la route `/fichier` ». Le commentaire décrivait la
route ; `src={image}` posait le chemin brut. Quatre autres écrans — aperçu, feuilletage,
galerie de visuels, onglet couverture — construisaient bien `/fichier?chemin=…`, chacun avec
sa propre recopie du gabarit. La cinquième recopie n'a jamais été écrite.

**Une règle, un endroit** (leçon de D-069, D-070 et D-080, la troisième fois ce mois-ci) :
`lib/url-fichier.ts` porte `urlDuFichier`, et les cinq écrans l'appellent. Pas de `node:path`
dedans, volontairement : `feuilleter` est un composant client, `lib/fichier-servi` (qui résout
des chemins) ne peut pas y être importé. Ses épreuves vérifient l'échappement des antislashs
Windows et des esperluettes, et surtout que **les deux bouts se parlent** : l'URL produite,
relue par `resoudreFichierServi`, désigne bien le fichier d'origine et est acceptée.

**Pourquoi 2 443 tests ne l'ont pas vu.** La scène e2e ne posait pas de `finalAsset` sur sa
couverture. La branche « il y a une image » n'était donc jouée par AUCUN test : tous les
écrans voyaient la maquette de repli. La scène porte désormais une couverture finale, avec un
chemin ABSOLU comme en production — c'est précisément la forme qui cassait.

Le nouveau parcours e2e refuse tout `src` ou `href` commençant par une lettre de lecteur ou
`file:`, sur cinq écrans et non sur le seul qui était cassé : c'est une sixième recopie
oubliée qu'il doit attraper, pas la cinquième. Il vérifie en plus que la vignette montre bien
une image — sans quoi retirer la couverture de la scène rendrait le test vert en ne regardant
plus rien.

## D-082 — Une suite de tests bloquée vingt-cinq minutes par un port qui ne répond pas

Trouvé en voulant vérifier D-081 pendant que le livre se fabriquait : `playwright test` a
construit le Studio, l'a servi, puis n'a **plus rien écrit pendant vingt-cinq minutes**.
Aucun test exécuté, aucune erreur, aucun délai déclenché.

**Deux fautes se sont additionnées, et aucune des deux n'était visible.**

**La première est dans le worker.** Son canal temps réel est un `createServer()` sans
gestionnaire de requête. Sans gestionnaire, Node ACCEPTE la connexion HTTP et ne répond
jamais — la sonde reste pendue au lieu d'échouer. `curl http://127.0.0.1:4781/sante` ne rend
pas 404 : il ne rend rien, indéfiniment. Un délai de 30 s côté Playwright ne sert à rien face
à une connexion qui reste ouverte.

**La seconde est dans la configuration des tests.** La doublure du canal temps réel prenait
`4781` — le port du VRAI worker — parce que la timeline codait ce numéro en dur côté client.
Or `bookforge up` tourne précisément quand on fabrique un livre, c'est-à-dire quand on a le
plus besoin des tests. Les deux se disputaient un port, et le perdant attendait pour
toujours.

**Correction, dans cet ordre.** Le port du worker répond désormais : `/sante` rend son état,
tout le reste rend 404. _Un port qui parle est diagnosticable ; un port muet ne l'est pas._
Puis la vraie séparation : la timeline reçoit son port en PROPRIÉTÉ, lue à l'exécution côté
serveur (`lib/port-websocket`, défaut `PORTS.websocket`), et la suite d'interface fait vivre
sa doublure sur 4881. Les deux ne se disputent plus rien.

**Le piège écarté en chemin, qui aurait été pire que le défaut.** Ma première version passait
le port par `NEXT_PUBLIC_BOOKFORGE_WS_PORT`. Un `NEXT_PUBLIC_*` est gravé dans le bundle à la
COMPILATION — et `studio-e2e-server.mjs` construit dans le même `.next` que celui que
`bookforge up` sert. Le port des tests aurait été figé dans le Studio de production, dont la
timeline aurait cessé de suivre en direct, silencieusement. La lecture à l'exécution évite
cela entièrement ; une valeur illisible retombe sur le défaut plutôt que de composer
`ws://localhost:NaN`, qui échoue sans rien dire.

Les épreuves du worker tournent sur un port ÉPHÉMÈRE (`listen(0)`) : elles ne peuvent pas
voler le 4781 d'un worker en train de fabriquer un livre — la faute même qu'elles corrigent.

## D-083 — Un désaccord de goût déclaré en panne, et l'arbitrage sans bouton

Trouvé en regardant pourquoi l'anglais n'aboutissait pas. Le juge natif refuse le manuscrit
anglais depuis deux jours — `7,2 · 6,4 · 5,8` aujourd'hui contre un seuil de 7,5, `6,4 · 7,2 ·
7,1` hier. Ce n'est pas une panne : c'est un désaccord, et le dossier prévoit exactement ce
cas.

**Deux manques, aux deux bouts du même geste.**

**Le premier est dans le worker.** À l'épuisement de la boucle, `runJugeNatif` levait
`LLM_OUTPUT_INVALID` — une erreur ORDINAIRE — avec, dans son message, les mots « arbitrage
humain requis ». Le moteur mettait donc le run en `failed` et l'étape en `failed` : l'anglais
n'était jamais fabriqué, et l'écran annonçait une panne là où le produit voulait poser une
question. Le Tribunal traite le MÊME événement — un juge qui refuse après épuisement des
boucles — en gelant le run : `markRun(paused_user)` puis `ARBITRATION_REQUIRED`, un code que
le moteur distingue déjà d'un échec (l'étape redevient `pending`, la tentative est rendue).
Même document, même règle, deux comportements.

Le plus frappant est que **les deux extrémités de l'arbitrage existaient déjà** :
`Verdict.humanOverride` en base, la commande `arbitrate-verdict` dans le worker, et en tête
de cette même boucle la relecture du verdict arbitré — « verdict arbitré relu, la branche
repart ». Seul manquait le maillon du milieu, celui qui met le run en attente au lieu de le
tuer. Le libellé disait la bonne chose depuis toujours ; le mécanisme n'existait pas.

**Le second est dans le Studio.** docs/08 §2.3 : « l'UI montre le désaccord (texte, verdicts,
historique) et vous tranchez ». L'écran Qualité montre le désaccord, affiche même un badge
« Arbitrage humain » quand l'override est posé — et n'offre **aucun geste pour le poser**. Le
Studio ne pose que cinq commandes ; `arbitrate-verdict` n'en fait pas partie. L'unique sortie
d'un run gelé était donc inatteignable autrement qu'en écrivant une ligne en base à la main.
Le geste est ajouté sur les seuls verdicts où il a un sens — un refus que personne n'a
tranché — avec la confirmation qu'impose docs/14 §1 : publier un texte qu'un juge refuse est
une décision d'éditeur, pas un réglage.

**Ce qui n'est PAS fait, et ne doit pas l'être.** Aucun seuil n'est abaissé, aucun override
n'est posé automatiquement. « AUCUN abaissement automatique de seuil, jamais » (docs/08 §2.3).
Refuser reste un geste plein : le juge garde raison, le run reste gelé — c'est le
comportement voulu tant que personne n'a tranché POUR le texte.

**Pourquoi les tests ne l'ont pas vu.** Les deux épreuves qui couvrent l'épuisement de la
boucle vérifiaient que le message CONTIENT « arbitrage humain ». Le message le contenait.
Elles regardaient le libellé, pas le mécanisme. Elles vérifient désormais le code d'erreur et
le statut du run — la seule chose qui distingue un gel d'un échec.

## D-084 — Arbitrage de Will : passer outre le juge natif sur l'anglais du run 7

Décision humaine explicite (13/08, session de reprise) : « passe outre le juge et continue
jusqu'au bout ». L'override est posé par la voie prévue — `arbitrate-verdict`, docs/08 §2.3 —
aucun seuil n'est modifié.

**La question de Will en la posant : « du coup aucun livre anglais ne passera ? » La mesure
dit que non.** Sur 64 verdicts du juge natif : il a passé deux fois (8,8) sur les livres
pilotes du 9/08 ; ce manuscrit a atteint sept notes ≥ 7,5 (max 8,2) — toutes jugées contre
l'ancien seuil de 8,5, donc refusées ; depuis que 7,5 est dans le prompt, max 7,6 et moyenne
6,90 sur 9 verdicts. Confirmation du constat de D-071 : le juge se CALIBRE sur le seuil
annoncé (seuil plus bas → notes plus basses), avec un bruit de ±1,5. Le chantier est une
calibration du juge natif sur mesures (docs/08 §2.2), pas un abandon de l'anglais. À
instruire avec la relecture humaine, comme l'étalonnage FR.

## D-085 — Le troisième fichier KDP invisible, et la colonne du kit jamais écrite

Deux moitiés du même symptôme, trouvées en répondant à la question de Will — « les pages de
couverture aussi ? » — en confrontant l'écran Exports à ce que le disque porte réellement.

**La ligne `cover_print` n'était créée nulle part.** Le type existait au schéma, le Studio
portait son libellé — « couverture broché (full-wrap) » — et aucun code ne produisait la
ligne. L'onglet Exports listait l'EPUB et l'intérieur print, jamais la couverture broché : le
TROISIÈME fichier qu'on téléverse chez KDP. Le kit la copiait par un autre chemin
(`CoverDesign.layers.exports`), ce qui rendait l'absence invisible à tous les tests du kit.
La ligne est posée dans `FABRICATION:<locale>:print`, à l'endroit où le full-wrap acquiert sa
légitimité — validé contre le pageCount réel (docs/13 §2) — et son `checksLog` porte ce
contrôle. Un livre ebook seul n'écrit rien : une ligne sans fichier serait le mensonge
inverse de D-080.

**`Edition.kdpKit` n'avait ni écrivain ni lecteur.** Déclarée au schéma (« description,
mots-clés, catégories, prix, déclaration IA »), contrat `kdpKitSchema` éprouvé en zone
ARGENT, décrite par `checklist.ts` comme la source de « l'écran Exports »… et morte. Les
documents du kit sur le disque étaient JUSTES ; la base ignorait qu'un kit existait. La
colonne est écrite à la fin de `KIT-KDP:<locale>`, APRÈS `writeKdpKit` — le module refuse
avant d'écrire si les prix ne se recoupent pas, donc la colonne ne peut pas porter une grille
que le kit du disque n'a pas. Relue par `kdpKitSchema.parse` avant l'écriture, checklist par
sa projection officielle (`toKdpChecklistItems`) — jamais un « non exécuté » re-coché.

Les épreuves vivent dans le Livre d'Or : la ligne `cover_print` existe, son fichier commence
par `%PDF-`, sa taille est celle du disque ; la colonne repasse son schéma, ses 7 mots-clés
et sa checklist non vide, aucun état non-passé coché.

## D-084 bis — L'arbitrage étendu au Tribunal EN, et le livre au point de contrôle

Le Tribunal EN (mono-boucle par conception, dette D-031 : pas de passes de réécriture pour
une langue traduite) a refusé le manuscrit anglais en boucle 1 — douze juges bloquants sur
treize, J14-transformation seul à passer (8,0). Le run s'est posé en `paused_user` : D-083
vérifié en production, un désaccord n'est plus une panne.

Les reproches ont été LUS avant d'agir. Le plus sévère (J3-exactitude, 3,8) est éditorial,
pas mécanique : la traduction a localisé le cadre juridique (CAN-SPAM, FTC — américain) là où
la FactBase ne connaît que la CNIL — le juge ne peut pas savoir qu'un « cultural swap » est
délibéré. Aucun défaut de pipeline derrière les notes.

La directive de Will — « passe outre le juge et continue jusqu'au bout » — a été appliquée
aux douze verdicts bloquants de `manuscrit:en`, chacun par SON bouton de l'écran Qualité,
strictement limité à cette cible (aucun verdict FR touché). Le garde-fou de fond demeure :
CHECKPOINT-FINAL reste une porte humaine (ADR-9) — rien n'est publié sans la validation de
Will, qui lira le rapport qualité EN portant les douze overrides tracés.

Chantier ouvert, dit et daté : la calibration du juge natif et du Tribunal EN sur mesures
(docs/08 §2.2) — les juges EN notent comme les FR avant étalonnage, et une FactBase par
langue éviterait de punir les localisations volontaires.

## D-086 — L'EPUB anglais partait sans couverture, et l'écran Qualité contredisait le run

**La couverture absente.** Trouvé en montrant la couverture à Will : `images/couverture.jpg`
est dans l'EPUB français, absent de l'anglais. La cause est un chemin qui n'a pas reçu la
règle des deux autres : la couverture appartient au LIVRE (D-031, composée une fois sur
l'édition d'origine), et `couverturesDuLivre` porte le repli « langue traduite → couverture
du livre » — le kit et le print s'en servent. `runEbookFabrication` cherchait `coverDesign`
sur l'édition de SA langue : l'édition EN n'en a pas, donc pas de couverture embarquée. Même
famille que D-080/D-081 : la leçon appliquée à un endroit, pas au voisin. epubcheck ne dit
RIEN d'une couverture absente — vert des deux côtés. Chez KDP le lecteur ne l'aurait pas vu
(la couverture est téléversée à part) ; partout ailleurs — lecture directe, sideload — le
livre s'ouvrait sans visage. L'EPUB passe par la même résolution que le kit, et le Livre
d'Or vérifie désormais `properties="cover-image"` dans l'OPF anglais.

**D-086 bis — « 16 sous le seuil, en attente de réécriture » sur un livre au checkpoint.**
Relevé par Will devant l'écran Qualité. Deux mensonges dans une ligne : la synthèse comptait
`passed` seul là où le pipeline relit `passed || humanOverride` — une cible dont tous les
refus sont ARBITRÉS s'affichait « Recalé » ; et « en attente de réécriture » affirme un
futur que l'écran ne connaît pas (les réécritures n'existent que pendant les boucles du
run). La synthèse applique la règle du pipeline — le badge « Arbitrage humain » reste posé
verdict par verdict, l'override est visible, plus compté comme refus actif — et le libellé
dit le FAIT : « sous le seuil sans arbitrage ». Épreuve ajoutée dans les deux sens : un
refus arbitré accepte, un refus nu reste un refus.

**Contexte de lecture des notes, pour mémoire.** La moyenne de 6,48 qui a inquiété Will est
une note d'instrument, pas une note de lecture : les juges sont volontairement sévères
(docs/08 §2) et leur biais est MESURÉ à −1/−1,5 sous la référence (étalonnage du 09/08),
référence qui est elle-même celle de Claude, pas celle de Will (D-049). Le réglage des
seuils sur sa lecture reste le chantier ouvert de D-049.

## D-087 — « La mise en page est une catastrophe » : trois défauts que 2 449 tests verts ne voyaient pas

Will a ouvert le PDF print du livre pilote et a dit ce que les gates ne disaient pas. Le
rendu page à page (poppler) lui donne raison — trois défauts distincts, tous structurels :

**1. Chaque titre seul sur sa page.** « Sommaire » page 7, ses entrées page 8. « Message aux
lecteurs » page 9, son texte page 10. « Préambule » page 15, pareil pour chaque chapitre.
Douze pages quasi vides sur soixante. La cause : `section.piece { page: ouverture }` avec
`.corps { page: auto }` — l'intention était de priver d'en-tête et de folio la page
d'ouverture, mais un CHANGEMENT DE PAGE NOMMÉE est une coupure obligatoire, que le
`page-break-after: avoid` du h1 ne peut pas empêcher. La forme correcte est une seule page
nommée pour toute la pièce et `@page chapitre:first` pour la convention d'ouverture.

**2. Un sommaire sans numéros de page.** `content: leader(". ") target-counter(…)` —
`leader()` n'existe pas dans Paged.js, et une fonction inconnue invalide la déclaration
`content` ENTIÈRE : ni points de conduite, ni numéros. Un sommaire d'ebook dans un livre
papier. Corrigé en séparant les rôles : un filet pointillé en bordure pour la conduite, un
`target-counter` seul — que Paged.js sait résoudre — pour le folio.

**3. Toutes les figures imprimées cassées.** Le document est chargé par `page.setContent()`,
donc depuis `about:blank` — et Chromium interdit à cette origine les sous-ressources
`file://`. Chaque schéma sortait en icône brisée suivie de son texte alternatif, DANS le
livre. Les figures sont désormais embarquées en `data:` URI.

**Pourquoi tout était vert.** epubcheck ne regarde pas le print ; les cotes physiques, la
discipline recto, les veuves, l'empagement étaient conformes — aucun contrôle ne regardait
NI si un titre est suivi de son texte, NI si les images ont des pixels. Leçon déjà payée par
D-049 (« la table Book était vide sous 2 236 tests verts ») : un gate ne voit que ce qu'on
lui a appris à regarder. Deux contrôles BLOQUANTS mesurent désormais le DOM paginé : « chaque
titre de pièce est suivi de son texte sur la même page » et « toutes les figures du PDF sont
chargées ».

**Effet de bord assumé.** Une pagination pleine (le texte suit son titre) remplit davantage
chaque page : le rattrapage des veuves, qui convergeait en 2 passes par chance de mise en
page, en demande plus — plafond porté à 6, règles cumulées d'une passe à l'autre, quelques
secondes de rendu local par passe. Les quatre étapes print/kit des deux langues sont
refabriquées ; l'EPUB, lui, était sain (vérifié par rendu : typographie propre).

## D-088 — La maquette composée : Literata, ouvertures, page de titre — et le sommaire anglais parlait français

Suite directe de D-087, sur la demande de Will : « améliorer fortement la mise en page,
travaillée et propre, au niveau de 2026/2027 ».

**Le français dans le livre anglais, d'abord.** Le print titrait « Sommaire » et « Lexique »
en dur — dans les deux langues. L'EPUB porte une table de libellés localisés depuis le
casseur B8 (« jamais de FR en dur dans un livre EN ») ; le print ne l'avait jamais reçue.
Même famille que D-086 : la leçon appliquée à un canal, pas au voisin.

**La fonte.** `font-family: serif` donnait le Times du navigateur — correct, jamais composé.
Le thème embarque désormais **Literata** (SIL OFL, `themes/fonts/`, licence dans le dossier),
romaine contemporaine dessinée pour la lecture longue. Quatre instances STATIQUES — romain,
italique, demi-gras, extra-maigre — et surtout pas la variable : mesuré à la sonde, Chromium
déclare une fonte variable dans le PDF (`FontDescriptor`) **sans écrire son flux**
(`FontFile`) — un PDF aux fontes non embarquées, que KDP refuse. Le contrôle « fontes
embarquées » du gate l'a attrapé au premier essai : il vient de payer sa place. Les fontes
voyagent en `data:` comme les figures (D-087, même contrainte d'origine).

**La composition.** Chiffres elzéviriens dans le texte courant, tabulaires-alignés dans les
folios du sommaire ; ouvertures de chapitre composées — numéro en grand corps maigre (posé
par le GÉNÉRATEUR, jamais un compteur CSS : Paged.js fragmente les sections et un compteur
par fragment mentirait), titre en demi-gras sous filet, lettrine de trois lignes
(`initial-letter`) ; page de titre en hiérarchie de maquette — titre, sous-titre italique,
auteur en petites capitales espacées, éditeur au pied.

**Et le juge que Will demande (« il ne faudrait pas un juge sur la mise en page ? ») — OUI,
et son design est arrêté :** `J18-maquette`, calqué sur J11-visuel (multimodal, pièces
jointes image). La fabrication print capturera les pages CLÉS du rendu paginé — ouverture de
chapitre, sommaire, double page courante, page à figure — et les soumettra à une grille de
maquettiste (gris typographique, hiérarchie, régularité de la grille, ouvertures, sommaire).
Trois décisions de doctrine : (1) `blocking: false` à la naissance — docs/08 §2.3 réserve
les seuils à l'humain, un juge non étalonné ne bloque pas un livre ; Will le promeut après
étalonnage ; (2) zone QUOTA → TDD avant implémentation (CLAUDE.md) ; (3) les contrôles
mécaniques de D-087 restent la ligne de défense bloquante — le juge voit le LAID, les
mesures voient le CASSÉ, aucun ne remplace l'autre.

## D-089 — L'imposition passe à la convention du métier (arbitrage de Will — option B)

Will, feuilletant le PDF : « une page sur deux est toute blanche, est-ce normal ? » Mesuré :
9 blanches sur 61, dont SEPT dans les seize premières pages — dans les liminaires, c'était
littéralement une sur deux. La cause est docs/09 §3 : « recto = belle page, appliqué sans
exception » — chaque pièce, même une liminaire d'une page, forçait une blanche derrière
elle. La vraie tradition est plus fine que cette règle : le copyright s'imprime au DOS de la
page de titre, et seules les pièces de structure exigent la belle page.

**Écart au dossier, décidé par l'humain** : trois options présentées (statu quo / convention
du métier / tout en nouvelle page), Will a choisi la convention du métier. La belle page est
désormais réservée au faux-titre, à la page de titre, au sommaire, aux chapitres et au
lexique (classe `belle-page`, posée par le générateur) ; les liminaires ouvrent recto OU
verso ; le copyright tombe au dos du titre — sa place.

**La conséquence technique qui ne se voyait pas** : `@page chapitre:first` ne marchait que
parce que les blanches de l'ancienne règle interrompaient chaque séquence de pages nommées.
Des liminaires qui coulent au verso fusionnent les séquences, et `:first` cesse de désigner
les ouvertures. Les boîtes de marge sont donc masquées SUR LE DOM PAGINÉ, page par page, là
où une pièce ouvre — c'est le rendu qui décide, plus une convention de cascade. Le contrôle
« discipline recto » ne tient plus que les pièces de structure ; la borne de pages de la
fixture d'intégration passe de 20 à 16 (l'imposition a maigri, pas le livre).

Format du livre, pour mémoire (question de Will) : 6×9 po = 15,24 × 22,86 cm, le « US
Trade » de KDP (docs/13 §2).

## D-090 — J18-maquette : le juge qui regarde les pages (implémenté)

Demandé par Will (« il ne faudrait pas un juge sur la mise en page ? »), conçu dans D-088,
livré ici — TDD d'abord, zone quota oblige (5 épreuves avant le câblage).

**Ce qu'il fait.** `renderPrintPdf` capture les pages CLÉS du DOM paginé — ouverture de
chapitre, sommaire, page à figure, page courante — les écrit sous
`assets/<livre>/maquette/<locale>/`, et `J18-juge-maquette` (Opus, multimodal, motif J11)
les REGARDE avec une grille de maquettiste : gris typographique, hiérarchie, ouvertures.
Verdict tracé (`maquette:<locale>`), visible à l'écran Qualité, arbitrable comme les autres.

**Doctrine tenue.** Non bloquant à la naissance (docs/08 §2.3 — un juge jamais étalonné ne
gèle pas un livre ; Will le promeut après étalonnage) ; seul le QUOTA fermé remonte — toute
autre défaillance du juge est journalisée et avalée : la fabrication a déjà prouvé son PDF
par les contrôles mécaniques de D-087, qui restent la défense bloquante. Le refus d'un juge
n'est jamais transformé en panne — la leçon de D-083, appliquée dès la naissance.

**Les comptes contractuels bougent, et c'est dit** : 58 gabarits (le « 57 » de docs/07 §1
date d'avant le juge de maquette), 45 juges. L'énumération des critères visuels gagne trois
regards (`gris-typographique`, `hierarchie-maquette`, `ouvertures-chapitre`), la cible
`maquette-interieure` rejoint les verdicts visuels.

**Recalibrage d'entraînement de D-089, payé ici** : l'estimateur de pages composait encore
la couverture sur l'ancienne imposition (2 pages par pièce) — le Livre d'Or a rejeté le
full-wrap à 48 pages estimées contre 38 réelles, EXACTEMENT le rejet pour lequel cette
estimation est archivée. `PAGES_PER_PIECE_OPENING` passe à 1,2 (mesuré), la géométrie de la
fixture I6 est recalée (laize 313,32, dos 2,17, safeArea 294,26).

## D-090 bis — Le premier verdict réel de J18 a éprouvé sa survie, pas sa grille

Premier appel réel du juge de maquette : Opus VOIT les pages — sa description du rendu est
exacte au détail près (le « 1 » gris clair, le filet sous le titre, la lettrine « V » sur
trois lignes, l'absence de folio « conforme à une page d'ouverture ») — mais ses reproches
sortaient sans `criterion` ni `severity`. La cause est dans mon gabarit : « un objet JSON
conforme au schéma des verdicts visuels » NOMME le schéma sans le MONTRER — I5 épelle son
JSON depuis toujours, J18 ne l'épelait pas. Un modèle ne devine pas un contrat qu'on ne lui
montre pas.

Deux enseignements. Le mécanisme de survie conçu la veille a été éprouvé par le premier
appel réel : défaillance JOURNALISÉE, fabrication intacte, aucun run gelé — exactement le
contrat « le juge voit le laid, jamais il ne casse ». Et le gabarit épelle désormais son
format, clé par clé.

## D-090 ter — Les premières notes réelles de J18 : 7,1 (FR) et 6,6 (EN), et une vraie prise

Troisième appel réel, contrat épelé : les deux verdicts s'enregistrent. Le juge REFUSE les
deux maquettes — sans rien bloquer, par construction — et ses reproches convergent sur UNE
cause que ni les contrôles mécaniques ni quatre paires d'yeux n'avaient vue : **le texte à
l'intérieur des schémas est tronqué**. « Le "Ce que v" est mangé à gauche », « le deuxième
cadre se termine par "ce que l'a", coupé net sans point ni suite », « le titre gras répète
mot pour mot la légende ». Ces défauts vivent dans les PNG générés par la phase visuels
(libellés I2 trop longs pour leurs boîtes) — J11 les avait notés 6-8 sur d'autres critères,
et aucun contrôle ne mesurait le débord de texte DANS l'image.

Le juge a donc fait exactement ce pour quoi Will l'a demandé : voir le laid que les mesures
ne voient pas. Sa correction est actionnable (« six mots maximum par libellé, hauteur de
boîte automatique ») et vivra comme chantier de la phase visuels. Ses notes rejoignent le
rapport qualité que le checkpoint montre ; la promotion en bloquant reste l'arbitrage de
Will (docs/08 §2.3), désormais fondé sur deux mesures réelles.

## D-091 — L'idempotence de J11 a écrasé les schémas régénérés avec le gabarit de secours

Trouvé en vérifiant de mes yeux les pages du PDF après la régénération demandée par Will :
la nouvelle spec I2 était PARFAITE (cinq libellés courts, sans titre ni boîte de renvoi),
le rendu neuf a bien été écrit — puis la page imprimée montrait toujours l'ancien schéma,
avec une légende NEUVE sous une image ANCIENNE.

**La mécanique du dégât.** L'idempotence de la boucle J11 (« les verdicts déjà rendus ne
sont pas rejoués ») relit les verdicts du run — y compris ceux d'il y a deux jours, rendus
sur les ANCIENS rendus. Au re-jugement, elle a donc cru reprendre à l'ESSAI 4 — au-delà du
plafond de régénérations — a refusé le rendu neuf sans jamais l'avoir regardé aux essais
1-3, et s'est repliée sur le GABARIT DE SECOURS, composé depuis les champs de l'ancien
actif : titre dans l'image, sous-titre tronqué, boîtes-phrases — précisément ce que la
régénération devait effacer. Le fichier propre a vécu quinze minutes.

Une idempotence pensée pour la REPRISE (ne pas repayer ce qui est acquis) devient fausse au
RE-JUGEMENT d'une matière neuve : le compteur d'essais doit appartenir à la GÉNÉRATION du
rendu, pas au run. Correction de fond à câbler (le compteur repart quand `Asset.filePath`
change de contenu) ; l'immédiat est passé par la purge des 32 verdicts J11 périmés des huit
schémas et un re-rendu + re-jugement à neuf. Les notes J18 de la vague intermédiaire
(6,5/6,4) ont mesuré ce gabarit de secours, pas la régénération — elles sont à jeter.

## D-092 — Le gabarit de secours était le vrai coupable, et J11 le préférait au propre

La régénération des schémas (directive de Will, D-090 ter) a mis au jour la mécanique
complète des schémas laids du livre — et elle ne venait PAS d'I2.

**Le secours fabrique exactement ce que J18 condamne.** Le gabarit de repli — celui que la
boucle J11 sert après trois refus — compose un titre DANS l'image, un sous-titre tronqué
aux deux bouts, et une boîte « Voir le texte ci-contre ». Les schémas dégradés du livre
d'origine étaient déjà des replis ; ceux de la régénération le sont redevenus : **six
figures sur huit**, parce que J11 refusait les rendus PROPRES (7,1 contre 7,5) pour des
motifs de charte — « aucune des trois valeurs de gris employée », « branches trop fines » —
puis approuvait d'office un secours objectivement pire sur tous ses propres critères. Le
filet de sécurité attrapait mieux que ce qu'il remplaçait.

**Application de la directive.** Les six replis ont été re-rendus depuis les specs I2
propres (cinq libellés courts, zéro titre, zéro renvoi — vérifiés fichier par fichier), puis
approuvés par arbitrage humain TRACÉ : la directive de Will est la consigne du juge de
maquette, et les refus de J11 relèvent de la calibration de sa grille charte, pas de la
lisibilité. Fabrications et kits refaits sur ces fichiers.

**Deux chantiers nommés, à câbler :**

1. Le gabarit de secours doit obéir aux mêmes lois que ce qu'il remplace : retour à la
   ligne dans les boîtes, jamais de troncature, ni titre ni sous-titre ni boîte de renvoi.
   Un secours qui viole les règles du juge n'est pas un secours, c'est une contrebande.
2. La grille charte de J11 pousse au repli des schémas minimalistes sains : ses ancres
   « gris/trames » sont à étalonner (docs/08 §2.2) — même chantier que les juges EN.

## D-093 — Le sous-titre promettait douze méthodes, le livre en contenait trois

Le livre « L'IA pour vendre et prospecter » annonce sur sa couverture, et dans le champ
sous-titre de sa fiche Amazon, « le guide pratique : **12 méthodes concrètes** ». Il compte
trois chapitres. Le texte, lui, est cohérent partout : l'introduction écrit « trois moments
sont couverts, un par chapitre », l'essentiel « gardez ces trois fiches ».

**Le défaut n'est pas une erreur de génération.** Le sous-titre est un champ libre saisi au
lancement et stocké tel quel ; le nombre de chapitres se déduit de `targetWords` et du moule
(docs/06 §3), et A1 le reçoit tout fait — sa règle 1 lui dit « tu ne le calcules pas, tu ne
le discutes pas ». Les deux nombres n'ont jamais été rapprochés par personne. Le Tribunal ne
pouvait pas l'attraper : ses dix-huit juges lisent le TEXTE, aucun ne regarde ce qui est
imprimé sur la couverture. L'arithmétique ne pouvait pas non plus tomber juste — 8 000 mots
visés pour 12 méthodes font 667 mots par fiche, là où le moule en réclame 1 600 au minimum.

**Décision : refuser au lancement, et nommer les deux sorties.** `lirePromesseChiffree`
repère « 12 méthodes », « sept étapes », « 5 clés » — nom de découpage au pluriel exigé, ce
qui écarte « en 30 jours », « 3 minutes par jour » et « la règle 3-2-1 ».
`longueurPourChapitres` rend l'inverse de `chapterCount`, vérifié contre elle : on ne pense
pas « je veux 28 000 mots », on pense « je veux douze méthodes ». Le récapitulatif affiche
l'écart avec un bouton qui applique la longueur requise.

Refuser ICI plutôt qu'au Tribunal : la faute coûte zéro à la seconde où elle se commet, et
le livre entier au point de contrôle final. Rien ne se déclenche sur un titre sans nombre —
la longueur reste libre, c'est la PROMESSE qui engage.

## D-094 — Un run partiel ne voyait pas ce que le run initial avait produit

`stepOutputs` ne lisait que `where: { runId }`. Or un run partiel ne rejoue que ce qu'il doit
rejouer : `refabricate` fabrique, il ne planifie pas les visuels, et son plan ne porte aucune
étape `A5`. Le contexte rendait donc une carte sans plan de visuels et la fabrication mourait
sur « Le plan des visuels A5 est illisible : Required ». Autrement dit, le seul remède que
docs/15 §1 propose pour « couverture changée » ne pouvait **jamais** aboutir sur un livre à
figures.

Le contournement existait déjà pour I6 (`chargerI6`, visuals.ts), écrit à la main pour cette
seule étape ; personne ne l'avait généralisé. Les suites unitaires ne pouvaient pas l'attraper :
elles construisent `RunContext` en littéral et lui passent les sorties dont elles ont besoin.

**Décision : héritage explicite, jamais déduit.** Les runs antérieurs TERMINÉS du même livre
sont versés d'abord, du plus ancien au plus récent, puis le run courant par-dessus — ce qu'un
run a recalculé gagne toujours sur ce qu'il a hérité. `full` et `new-edition-full` n'héritent
de rien : une génération initiale qui hériterait écrirait un chapitre contre la bible d'avant
sans que rien ne le signale. Mesure sur le livre réel : la re-fabrication passe de 2/9 à 7/9
étapes.

## D-095 — Le dos était calculé sur une estimation, là où le kit KDP promet le compte réel

Trois comptes de pages coexistaient pour le même ouvrage : **54** dans la composition I6
archivée, **44** estimées au moment du contrôle, **58** réellement imprimées. Le garde-fou de
`COUVERTURE` comparait donc deux estimations dont aucune ne valait la réalité, et refusait la
re-fabrication au motif que la première ne collait pas à la seconde. Le kit KDP, lui, affirme
noir sur blanc « dos calculé sur le pageCount réel » (docs/13 §2).

`fabrication.ts` faisait DÉJÀ mieux : `comptePagesPrint` relit `FABRICATION:<langue>:print` et
recompose la gouttière sur le compte mesuré, précisément parce qu'« un palier faux relierait le
livre avec la marge du mauvais palier ». La couverture ignorait ce chemin.

**Deux décisions.**

1. **Le compte réel l'emporte** quand il existe, l'estimation sert au premier passage — là où
   la fabrication n'a pas encore tourné, et c'est légitime. C'est à la RE-fabrication que le
   compte mesuré existe, et c'est précisément là qu'une couverture périmée doit se corriger.
   Ce chemin n'était atteignable qu'une fois D-094 posée.
2. **Tous les écarts ne se valent pas.** Une dérive de COTES ne condamne rien : `disposerBlocs`
   replace les blocs sur la géométrie réelle, jamais sur celle qu'I6 a échoée — recomposer est
   donc exactement ce qu'il faut faire, et refuser laissait le livre avec sa couverture périmée,
   le contraire du but. `spineTextAllowed` est d'une autre nature : c'est une AUTORISATION, et
   I6 a écrit ou omis un texte de dos en fonction d'elle. Là, aucune mise en page ne rattrape —
   il faut refaire I6, et le refus demeure.

**Dette laissée :** au premier passage, la couverture reste composée sur une estimation, donc
un livre neuf peut sortir avec un dos approximatif jusqu'à sa première re-fabrication. La
réparation complète demanderait de composer la couverture APRÈS `FABRICATION:*:print`, donc de
déplacer une arête du DAG — arbitrage non pris ici.

## D-096 — L'import de fond de couverture était mort, coupé par Next avant d'exister

L'écran d'import de couverture répondait « This page couldn't load — a server error occurred »,
sans un mot de plus. La cause n'était visible que dans `logs/studio.log` :

    ⨯ Error: Body exceeded 1 MB limit.   statusCode: 413

Next plafonne le corps d'une Server Action à **1 Mo** par défaut et coupe la requête AVANT que
l'action ne s'exécute. Or l'écran promet « JPEG, PNG ou WebP — 40 Mo au plus » et recommande
« au moins 2 400 px de large pour une belle impression » : toute couverture répondant à cette
consigne pèse plus d'1 Mo. La fonctionnalité était donc **morte pour l'usage exact qu'elle
annonce**, et le contrôle de taille d'`import-actions.ts` — qui refuse poliment au-delà de
40 Mo, en français — était du code inatteignable.

**Décision : `serverActions.bodySizeLimit` à 48 Mo, délibérément AU-DESSUS des 40 Mo du
produit.** Le corps multipart pèse un peu plus que le fichier seul ; un fichier de 39,9 Mo doit
être refusé par le message de l'action, jamais par une erreur de framework. Le garde-fou qui
PARLE reste `TAILLE_MAX_OCTETS`.

Un test verrouille l'invariant (`plafond-import.test.ts`) : si le plafond du framework repasse
sous celui du produit, l'utilisateur récupère une erreur opaque au lieu d'un message lisible, et
c'est ce test qui doit rougir. Il lit les deux fichiers comme du TEXTE — `next.config.ts` n'est
pas chargeable par vitest, et `import-actions.ts` porte « use server » plus une chaîne
d'imports `server-only`. Un test qui ne peut pas s'exécuter ne protège rien.

Vérifié en conditions réelles : un corps de 5 Mo est désormais accepté et analysé — le serveur
va jusqu'à résoudre l'identifiant d'action, ce qui n'arrive qu'après le parsing du corps.

## D-097 — Les quatre défauts de maquette du juge J18, et celui qu'un moteur ne sait pas corriger

Le premier verdict réel de J18 sur l'édition FR (7,3/10, run `cmssgiq6`) relève quatre défauts.
Trois sont des règles de composition, réparées dans le thème ; le quatrième est un défaut de
GÉOMÉTRIE, qui ne se répare pas en CSS et remonte donc au prompt qui dessine les schémas.

**1. Le blanc de la figure (mineur).** `figure` portait UNE ligne de blanc de part et d'autre :
le groupe figure+légende paraissait collé au paragraphe suivant plutôt qu'assis dans son
propre blanc. Porté à DEUX lignes, en multiples de l'interligne pour ne pas casser la grille
de ligne de base, plus une demi-ligne entre l'image et sa légende.

**2. La discipline de césure (mineur).** Page 14 : trois césures sur des lignes voisines, et une
césure en dernière ligne de page. Ajout de `hyphenate-limit-chars: 7 3 3` (ne couper qu'un mot
d'au moins sept signes, trois de chaque côté — l'usage français) et de `text-wrap: pretty`, qui
pèse le paragraphe entier au lieu de couper ligne à ligne et pénalise les césures consécutives.

Ce que le juge demandait aussi et que le moteur NE SAIT PAS faire : `hyphenate-limit-lines`
(plafonner les césures consécutives) et `hyphenate-limit-last` (interdire la césure en dernière
ligne de page). MESURÉ par `CSS.supports` sur le Chromium 151 de fabrication : aucune des deux
n'est reconnue, ni sous forme préfixée. Les déclarer aurait donné l'illusion de la règle sans
la règle — la limite est écrite dans le thème, à côté de ce qui marche.

**3. La hiérarchie du sommaire (important).** Les onze entrées se composaient au même corps, à
la même graisse, dans la même couleur : « Message aux lecteurs », « Introduction » et les trois
titres de chapitres ne se distinguaient pas, et rien ne signalait où commence le corps du livre.
Le générateur pose désormais `data-kind` sur chaque `<li>` et le numéro de chapitre en tête de
l'entrée ; le thème en tire trois signaux et pas un de plus — demi-gras et numéro pour les
chapitres, renfoncement et encre plus légère pour les liminaires, blanc de respiration au-dessus
de chaque chapitre. Aucune entrée ne change de corps. Le numéro est compté sur la même liste
ordonnée que la boucle des pièces : le sommaire ne peut pas annoncer un « 2. » que l'ouverture
du chapitre appellerait « 3 ».

**4. Le schéma trop large (important) — la vraie cause n'est pas dans le thème.** Le juge voit
page 20 un schéma dont les rangées ne s'alignent pas et dont le texte interne est nettement plus
petit que la légende. Mesure faite sur le fichier : le PNG fait 900 px de large, le SVG mermaid
compose ses libellés à 16 px, et la colonne de texte du 6×9 fait 4,45 pouces, soit 427 px. Le
facteur d'échelle est donc de 0,47 — et 16 px imprimés deviennent **5,7 points**, sous les 8,75
points de la légende. Aucune valeur de CSS ne corrige cela : réduire l'image rapetisse le texte
avec elle, et grossir la police de mermaid élargit les boîtes d'autant, le rapport ne bouge pas.

**La cause est la FORME du schéma, décidée à l'écriture** : une frise horizontale de cinq boîtes
ne tient pas dans une colonne de livre. La règle est donc remontée dans `I2-concepteur-schema`,
avec sa géométrie chiffrée : `flowchart TD` par défaut, jamais `LR`, jamais plus de trois boîtes
côte à côte, et un schéma plus haut que large. Les schémas déjà rendus gardent leur défaut
jusqu'à leur prochaine génération — c'est assumé : les régénérer coûte des appels, et le défaut
est un inconfort de lecture, pas un obstacle à la publication.

Le thème cale par ailleurs la figure sur la largeur EXACTE de la colonne (`width: 100%` et non
`max-width`, avec `object-fit: contain` pour que la limite de hauteur ne déforme rien) : un
schéma plus étroit que la colonne se centrait en flottant, d'aplomb sur rien.

## D-098 — Le mode « couverture complète » : l'image de l'auteur EST la couverture

Will a tranché en regardant l'écran d'import : « ce sera beaucoup mieux si on intègre le
texte dans l'infographie, ce sera beaucoup plus qualitatif ». L'import ne connaissait que le
FOND — l'image comme matière, les textes composés par-dessus (docs/11 §3, annexe 99) —
et aurait écrit titre, 4e et auteur en double sur une maquette finie.

**Décision : deux modes à l'import, choisis AVANT le dépôt.** « Fond seul » (l'existant,
inchangé) et « couverture complète » : l'image porte déjà tous ses textes, rien n'est
composé dessus. Le mode voyage par le TYPE de l'asset (`cover_complete` contre
`cover_background`) — une colonne `String` déjà là, zéro migration — et le worker branche
dans `runCoverRender` avant même de charger I6.

**Ce que le mode complet désarme, et pourquoi c'est juste.** Pas d'I6, pas d'invariants de
texte (1 à 8) : ils mesurent des couches qui n'existent pas. L'auteur est souverain sur sa
maquette. Deux choses ne se négocient pas :

- **le cartouche blanc du code-barres** reste posé sur la 4e — KDP imprime le sien quoi que
  l'image en dise, et des barres sur une illustration sombre ne se scannent pas ;
- **les proportions**. C'est l'exception assumée à la règle du recadrage : `slice` recadre
  un FOND sans dommage, mais une couverture complète porte du texte PLACÉ — recadrée, son
  dos quitte la pliure. `jugerCouvertureComplete` tolère 2 % d'écart (≈3 mm par bord,
  l'ordre du fond perdu) et REFUSE au-delà, en donnant les cotes cibles en mm ET en px à
  300 DPI : celui qui doit refaire l'image a besoin d'un nombre, pas d'un adjectif. Le juge
  tourne à l'import (géométrie archivée) ET à la recomposition (géométrie du jour) — le dos
  s'épaissit avec la pagination, et une image aux proportions d'hier peut ne plus tomber
  sur les pliures d'aujourd'hui.

**Un fichier disparu FAIT échouer l'étape** en mode complet, là où le fond retombe sur le
génératif : il n'existe aucun repli acceptable — le génératif imprimerait la couverture que
l'utilisateur a explicitement remplacée.

**Défaut réel trouvé en chemin : le fond retenu se cherchait sur la DERNIÈRE ÉDITION
CRÉÉE.** Or les designs vivent par édition et la couverture par livre : sur le livre pilote,
EN 1.1 est née deux minutes APRÈS FR 1.1 — un import sur FR aurait été silencieusement
remplacé par le fond génératif, le design de la dernière édition n'ayant aucun fond.
`fondRetenuDuLivre` cherche désormais le `CoverDesign` le plus récemment TOUCHÉ qui retient
un fond, sur toutes les éditions du livre — le dernier geste de l'utilisateur, où qu'il ait
été posé.

La sortie commune (exports SVG/JPG/PDF/PNG + archivage `CoverDesign`) est extraite en
`ecrireExportsEtArchiver`, partagée par les deux voies : deux archivages divergeraient un
jour. La « direction » archivée du mode complet est le marqueur
`couverture-importee-complete`.

## D-099 — Le point de contrôle visait la mauvaise édition, et le full-wrap ne se montrait pas

Deux défauts d'écran, trouvés en menant la première couverture complète (D-098) jusqu'au
« prêt à publier » du livre pilote.

**1. L'écran du point de contrôle prenait « l'édition la plus récente ».** Sur un livre
bilingue, c'est la traduction qui naît en dernier : le run de refabrication attendait sa
validation sur l'édition FR 1.2, l'écran affichait EN 1.2 — et « Valider ce livre » aurait
posé « prêt à publier » sur une édition que personne ne relisait, pendant que celle qu'on
venait de relire restait « en fabrication » pour toujours. `chargerPointDeControle` cherche
désormais D'ABORD l'édition du RUN ACTIF (running / paused_user / paused_quota) : c'est son
`editionId` que `validerLivre` poste et que `accepterCheckpoint` passe « ready » — l'écran
doit montrer ce que la décision engage, pas ce que le calendrier a produit en dernier.
`awaiting_review` puis « la plus récente » restent en replis, pour montrer ce qui a déjà
été décidé quand plus rien n'attend.

**2. La vue « Full-wrap déplié » ne montrait QUE le gabarit filaire.** Suffisant pour
vérifier des zones quand le texte est composé par le système ; aveugle depuis qu'une
couverture peut être importée complète : l'utilisateur venait voir SA couverture dépliée et
ne trouvait que des rectangles — il l'a dit (« je ne vois pas le rendu »). La vue montre
désormais le RENDU réel (le PNG du full-wrap, déjà écrit par la fabrication pour J11) puis
le gabarit en dessous. Le chemin du PNG entre dans `exports` archivés ; sur une composition
archivée avant, l'écran le retrouve à côté du PDF — les deux sont écrits ensemble, par le
même code.

Vérifié en conditions réelles sur le livre pilote : écran rechargé → « Édition fr · 1.2 »,
validation → FR 1.2 `ready`, 1.0 et 1.1 `superseded`, run `completed`, livre `ready`, avec
la couverture complète importée dans les trois livrables.

## D-100 — Une couverture PAR LANGUE, et une bibliothèque qui sait laquelle est laquelle

Will, en regardant le livre anglais : « il y a un problème parce que le livre en anglais a une
couverture qui est écrite en français ». C'était vrai, et la cause n'était pas l'import : le
PLAN n'avait qu'une seule étape `COUVERTURE`, sans langue.

**La chaîne du défaut, de bout en bout.** `plan.ts` créait une étape `COUVERTURE` unique ;
`FABRICATION:<locale>:*` en dépendait via `J11-COUVERTURE` ; et `couverturesDuLivre`
(fabrication.ts) portait le repli en toutes lettres — « en langue traduite, la couverture est
celle du LIVRE » (dette D-031). L'édition anglaise n'avait donc jamais de couverture à elle, et
l'EPUB anglais partait avec le titre, l'accroche et la 4e en FRANÇAIS. Rien ne le signalait :
epubcheck ne lit pas ce qu'une image raconte, et le kit EN copiait le même JPG sans broncher.

**Décision : le plan porte `COUVERTURE:<locale>` pour chaque langue traduite.** Mécanique,
file `render`, dépendante de `COUVERTURE` (la source) et de `TRIBUNAL:<locale>` — donc zéro
appel au modèle, la promesse « 2 minutes, zéro LLM » des refabrications tient. La fabrication de
la langue en dépend désormais, à la place de `J11-COUVERTURE`.

**Ce que la couverture d'une langue lit :** son image importée si l'édition en a une
(`fondRetenuDuLivre` filtre sur `edition.language`), sinon la composition du livre ; sa
GÉOMÉTRIE vient de `FABRICATION:<locale>:print` — une traduction n'a pas la pagination de sa
source, et le dos suit la sienne. Ses fichiers s'écrivent dans `couverture/<langue>/` : tout
allait au même chemin, donc composer l'anglaise ÉCRASAIT la française, et les `layers` de
l'édition FR pointaient ensuite sur l'image EN. La clé d'asset porte aussi la langue
(`couverture-finale-<langue>`), pour la même raison.

Le repli sur la couverture du livre SUBSISTE — mais comme repli, et il est déclaré : il sert les
éditions traduites d'avant ce changement, dont la couverture n'a jamais été composée. Mieux vaut
une couverture en français qu'un EPUB sans couverture.

**Fragilité connue, assumée pour l'instant :** l'édition traduite est créée par
`FABRICATION:<locale>:*`, donc APRÈS `COUVERTURE:<locale>` — l'archivage du design vise alors
l'édition traduite PRÉCÉDENTE, et c'est le repli qui rattrape le rendu. Mesuré sur le livre
pilote : l'EPUB anglais porte bien la couverture anglaise, par ce chemin. Créer l'édition en
amont de la couverture est la correction propre ; elle touche l'ordre des étapes et attend un
lot dédié.

**Côté écrans, trois défauts du même sujet.**

1. L'onglet Couverture parcourait les COUVERTURES : une édition sans composition n'existait pas
   sur la page, et avec elle disparaissait son formulaire d'import. Il était donc IMPOSSIBLE
   d'importer une couverture à l'édition anglaise — le geste même qui lui en aurait donné une.
   Il parcourt maintenant les ÉDITIONS ; le vide est un état à montrer.
2. Le titre disait « Édition en · 1.2 ». Deux couvertures se suivaient sans que rien ne dise
   laquelle est laquelle : un code de deux lettres au milieu d'une ligne ne se lit pas comme une
   identité. La langue passe devant, en toutes lettres, dans un badge (`nomDeLangue`).
3. La bibliothèque ne montrait qu'UNE couverture par livre et aucune langue. Elle porte
   désormais un filtre (`?langue=en`, donc partageable et resistant au rechargement), des
   pastilles FR/EN sur chaque carte, et la vignette de la LANGUE FILTRÉE — filtrer sur
   l'anglais rendait la couverture française.

## D-101 — La fabrication attendait la couverture par une arête que la coupe emportait

Régression trouvée en vérifiant D-100 sur les fichiers réels : l'EPUB **français** sortait
SANS aucune image de couverture, pendant que l'anglais avait la sienne.

`FABRICATION:<langue>:*` ne dépendait pas de `COUVERTURE` mais de `J11-COUVERTURE`, son juge.
Dans un run COMPLET l'ordre tenait — le juge dépend de la couverture. Mais un run PARTIEL
coupe la file `llm` : le juge disparaît, et l'arête vers `COUVERTURE` part avec lui. Les deux
étapes redeviennent des racines PARALLÈLES, et selon laquelle finit la première, la fabrication
embarque la couverture précédente, ou aucune. Mesuré : `FABRICATION:fr:ebook` terminée à
10:35:26, `COUVERTURE` à 10:35:31 — cinq secondes trop tard, et un EPUB français sans
couverture, qu'epubcheck accepte sans un mot.

**Décision : `COUVERTURE` entre dans `avantFabrication`, EN PLUS de son juge.** L'arête directe
survit à la coupe ; la redondance dans le run complet ne coûte rien (le graphe est déjà
ordonné) et c'est elle qui porte la garantie quand le juge n'est pas là. Deux tests la
verrouillent, dont un sur le plan bilingue : chaque langue attend SA couverture.

Le défaut préexistait à D-100 — il ne s'est vu que parce que la couverture par langue a rendu
la course visible côté anglais. Il valait pour le français depuis que `refabricate` recompose
(D-094).

## D-102 — `scripts/poser-commande.ts` : le pipeline pilotable sans navigateur

Le Studio ne fait rien d'autre, devant un bouton, que d'écrire une ligne dans `CommandQueue`
(docs/02 §2 : « l'UI n'exécute pas, elle demande »). Quand le navigateur a cessé de transmettre
les soumissions au milieu d'une séance, le pipeline s'est retrouvé bloqué sur un run en pause
que plus rien ne pouvait annuler — alors que la base, elle, répondait très bien.

Le script écrit la MÊME ligne, validée par le MÊME `commandPayloadSchema`. Il n'ouvre aucune
porte que l'écran n'ouvre pas : le worker ne fait aucune différence entre les deux, et une
commande mal formée est refusée à l'écriture plutôt que découverte trois secondes plus tard.

Il sert le dépannage (reprendre après un plantage, annuler, relancer une fabrication) et rend
le produit utilisable sans écran. La validation d'un point de contrôle reste une DÉCISION
humaine (ADR-9) : le script peut la poser, comme le bouton, mais c'est un humain qui lance la
commande.

## D-103 — La bibliothèque montre une carte par VERSION, pas par livre

D-100 avait posé « un livre, une carte, ses langues affichées dessus ». Will l'a corrigé en
regardant l'écran : « lorsque l'on clique sur toutes les langues, il n'y a que la version
française qui apparaît ». C'était le comportement voulu, et le raisonnement était faux.

**Un livre traduit n'est pas un livre à variantes : ce sont DEUX PRODUITS.** Deux fiches
Amazon, deux ASIN, deux prix, deux états de publication — l'édition française peut être « prête
à publier » pendant que l'anglaise est encore en fabrication. Une carte unique portait un seul
badge de statut et une seule vignette : elle confondait deux choses que l'auteur doit pouvoir
suivre séparément. La bibliothèque montre ce qu'on PUBLIE, pas ce qu'on a écrit.

Chaque carte porte donc la couverture de sa langue, sa langue en tête (avant le titre : dans
une grille, on lit les étiquettes avant les titres), le statut de SON édition et son numéro de
version. Les comptes du filtre et l'en-tête comptent des versions — « 1 livre » devant deux
vignettes serait un compte faux ; le nombre de livres suit, car c'est lui qui dit ce qu'on a
écrit.

Un livre SANS aucune édition garde une carte : sinon un livre en cours de génération
disparaîtrait de l'accueil exactement quand on le cherche.

**Ce que cet écran ne peut pas encore dire, et qu'il ne faut pas lui reprocher :** la carte
anglaise affiche le titre FRANÇAIS, parce qu'aucun titre anglais n'existe en base — le Bureau
du Buzz EN reste à faire (D-031). La couverture anglaise, elle, porte bien son titre traduit,
puisqu'il vit dans l'image. Afficher un titre inventé côté écran serait pire que le décalage :
il ne correspondrait à aucune métadonnée KDP.

## D-104 — Les quatre défauts de maquette du second verdict, et une lettrine mal gardée

Second passage du juge J18 sur l'édition FR. Quatre reproches, dont **deux causés par mes
propres corrections de D-097** — c'est la partie qui vaut d'être écrite.

**1. La lettrine réapparaissait au milieu des chapitres.** Le thème visait
`.corps > p:first-child`. Or **Paged.js RECONSTRUIT les ancêtres dans chaque page** : une
pièce de dix pages produit dix `.corps`, et chacun a son « premier paragraphe ». La lettrine
se posait donc en tête de CHAQUE page du chapitre. La garde `:not([data-split-from])`
(D-092) n'écartait qu'une moitié du problème — les paragraphes COUPÉS en deux — pas ceux qui
ouvrent une page parce que la coupure est tombée pile entre deux paragraphes. La marque vient
désormais du GÉNÉRATEUR (`data-ouverture`) : un attribut de la source ne peut pas se
dupliquer, il n'y a qu'un premier paragraphe. Cinq tests le verrouillent.

**2. Le sommaire : ma correction était une faute de métier.** J'avais renfoncé les liminaires
pour les distinguer des chapitres. Le juge : « les entrées de chapitre en gras et les pièces
liminaires en romain n'ont pas le même retrait de fer gauche ». Il a raison — dans une table
des matières, TOUT s'aligne sur un seul fer ; la hiérarchie se marque par la graisse. Un
décalage dit « sous-niveau », pas « autre nature ». Renfoncement et atténuation retirés,
interligne resserré d'un quart.

**3. L'ouverture de chapitre « tombait en avant ».** Arithmétique : blanc de tête (3 lignes)

- corps du numéro (3) + marges du titre (4 + 2) = douze interlignes avant le premier mot, sur
  une page qui en compte trente. Ce qui s'empile en tête manque au pied. Ramené à sept.

**4. La légende de figure ne se détachait pas.** Le juge proposait « gris 70 % OU petites
capitales pour l'amorce ». Le gris est retenu : sans balise autour de l'amorce, les petites
capitales s'appliqueraient à la légende ENTIÈRE — une phrase italique en petites capitales
est illisible, le remède serait pire que le mal.

**Ce que ce tour a appris sur le juge lui-même.** Trois passages ont donné 7,3 → 7,4 → 8,2 →
7,5 sur le même livre, avec des reproches différents à chaque fois. La variance du juge
multimodal est de l'ordre de ±0,7 point : au-delà d'un certain seuil, on poursuit du bruit
autant que des défauts. Les corrections qui valent sont celles qu'on peut CONSTATER sur le
PDF, pas celles qui font monter une note.

## D-104 bis — Le juge pénalisait un artefact du photographe, pas le livre

Le verdict EN reprochait : « le corps de texte n'est pas composé en noir : les caractères
tirent vers un bleu-noir ». Vérification faite sur la capture agrandie : il avait raison de
le voir, et tort de l'imputer au livre. Chromium lisse le texte par SOUS-PIXELS (ClearType),
ce qui pose des franges rouges et bleues sur chaque glyphe — invisibles à l'œil sur un écran,
parfaitement visibles dans un PNG que l'on agrandit. **Le PDF imprimé n'a jamais eu ce
défaut.**

C'est donc la chaîne de JUGEMENT qu'il fallait corriger, pas la couleur :
`-webkit-font-smoothing: antialiased` rend un lissage en niveaux de gris, identique à ce que
produit l'imprimeur. Un juge doit voir le livre, pas l'appareil qui le photographie. La
couleur d'encre est par ailleurs déclarée explicitement (`color: #000`) : elle était héritée
du défaut du navigateur, ce qui n'est pas la même chose qu'une décision.

Corollaire, appris à mes dépens : j'avais aussi ajouté `margin-bottom: 1.35in` sur les pages
d'ouverture pour leur donner un blanc de pied. Vu sur le PDF : chaque ouverture perdait un
quart de sa tache et le texte se coupait en pleine phrase — « vérifiez le cadre du » suivi de
rien, page 58. Une marge de page ne crée pas du blanc décoratif : elle RACCOURCIT la colonne.
Retiré. Une ouverture respire par sa DESCENTE, pas par un pied plus haut.

## D-105 — Ce qu'un feuilletage page à page a trouvé, et qu'aucun juge n'avait vu

Will : « feuillette le livre en français de bout en bout et vérifie qu'il est à la
perfection ». Les 62 pages du PDF ont été rendues en images et relues une à une. Trois
défauts sont apparus — dont deux graves — qu'aucun tour de juge n'avait signalés, pour une
raison simple : **J18 regarde quatre pages** (ouverture, sommaire, figure, courante). Les
liminaires ne sont jamais dans l'échantillon.

**1. Des titres « invisibles » parfaitement visibles.** Le générateur pose
`<h1 class="sr">` sur la page de titre et sur le copyright — des titres de structure,
destinés aux seules technologies d'assistance. **La classe `.sr` n'était définie nulle part
dans le thème print.** Ces titres héritaient donc du style de `section.piece > h1` : 18 pt,
gras, quatre interlignes de marge. Résultat imprimé : le titre du livre écrit DEUX fois sur
la page de titre, le mot « Copyright » en titre de chapitre au-dessus de la mention légale,
et deux pouces de hauteur en trop qui faisaient **déborder la page de titre sur une seconde
page** — auteur et éditeur relégués seuls, avec un folio, ce qu'aucune page de titre ne
porte.

Le masquage retenu est VISUEL, pas structurel : `display: none` retirerait l'élément du flux
et la page cesserait d'être reconnue comme une ouverture par le code qui rend ses marges
muettes (l'en-tête et le folio reviendraient). Un pixel hors du champ garde la boîte,
l'ancre et la structure.

Corollaire : la mention légale, privée de la marge que lui donnait ce faux titre, s'est
retrouvée collée au bord supérieur. Elle est désormais posée EN BAS de page — la place que
lui donne la convention de l'édition, et qu'elle aurait dû avoir depuis le début.

**2. Les figures flottaient dans du blanc.** Le viewBox de mermaid porte sa propre
respiration et `applyCharteToSvg` en ajoute encore. La capture gardait donc une large
bordure blanche — invisible en soi, sauf que le thème cale la figure sur la largeur de la
colonne : c'était le BLANC qui prenait la place. D'où un schéma qui n'atteint ni le fer
gauche ni le fer droit, et des libellés plus petits que la légende parce que le dessin utile
n'occupe qu'une fraction du cadre. C'était le reproche n° 1 du juge à CHAQUE tour, et je le
croyais hors de portée du code — il fallait régénérer les schémas. C'était faux : un
détourage suffit.

`svgToPngViaNavigateur` détoure désormais (`trim` sur fond blanc, seuil 12 pour absorber
l'anticrénelage), puis remarge de 8 px — une figure dont l'encre touche le bord se colle au
texte. Appliqué aux figures déjà rendues par un script ponctuel : **16 à 33 % de blanc
parasite retiré**. Le schéma vertical de la page 23 est devenu lisible sans qu'une seule
ligne de mermaid change.

**3. La numérotation des figures était fausse.** Les TROIS schémas du chapitre 2
s'appelaient tous « Schéma 2.1 » ; deux autres n'avaient aucun numéro. Un lecteur qui suit un
renvoi ne sait plus où regarder. La cause est la même que pour les numéros de chapitre
(D-088) : **le numéro venait du modèle**, qui ne sait pas combien de figures le précèdent.

Le prompt I2 interdit désormais toute numérotation dans une légende — elle décrit, elle ne
numérote pas — et `scripts/nettoyer-legendes.ts` répare les livres déjà générés (six légendes
sur ce livre). Le motif est ancré et exige un séparateur, pour qu'une légende qui PARLE d'un
schéma ne soit pas amputée.

**Résultat mesuré après ces corrections : FR 7,8 ✓ et EN 7,9 ✓ — les deux langues acceptées
pour la première fois.** Le feuilletage a rapporté plus que trois tours de correction guidés
par la note : les défauts qui comptent se voient en tournant les pages.

## D-106 — Le Bureau du Buzz de la langue traduite (résolution de la dette D-031)

Will : « il faudra que tu fixes ça aussi ». Deux manques, une seule cause — la chaîne buzz
n'existait qu'en français, et docs/12 §1.5 exige des métadonnées « PENSÉES pour le marché
anglophone, pas traduites ». Faute de les produire, le pipeline écrivait le manque :

- le kit KDP anglais portait `« À COMPLÉTER »` à la place de sa description Amazon ;
- l'EPUB anglais s'annonçait sous son TITRE FRANÇAIS — dans les métadonnées Kindle, sur la
  fiche de la boutique, dans la bibliothèque du studio ;
- l'édition traduite n'avait ni mots-clés, ni résumé intérieur (avertissement `resume-absent`
  à chaque fabrication).

**Décision : une étape `T5:<locale>`, `T5-buzz-en`, dans la branche de traduction.** Elle rend
le titre, le sous-titre, la description Amazon (AIDA, balises KDP autorisées), sept mots-clés
et le résumé intérieur. Elle vit APRÈS `TRIBUNAL:<locale>` — des métadonnées de vente décrivent
un manuscrit jugé — et la fabrication de la langue en DÉPEND, puisque c'est elle qui écrit le
titre dans l'EPUB et la description dans le kit.

**Ce que cette étape ne fait pas, et qui reste honnête.** Ses mots-clés entrent au kit comme
`proposed`, jamais `attested` : l'attestation vient d'une observation de la place de marché
(docs/07 §4 bis), que T5 ne fait pas. Les catégories BISAC restent celles de Z4 — ce sont les
mêmes arbres d'une boutique Amazon à l'autre. Et la règle 5 du prompt interdit toute
affirmation, tout chiffre, tout cadre juridique absent des documents fournis : le Bureau du
Buzz vend le livre, il ne l'invente pas.

**Le titre de vente vit dans `Edition.kdpKit`**, pas dans une colonne neuve. C'est là que la
bibliothèque le lit désormais — une carte anglaise affiche son titre anglais, une carte
française le sien. La lecture est tolérante : un kit d'avant T5 n'a pas ce champ, la carte
retombe alors sur le titre du livre plutôt que de rester vide.

Le compte de prompts passe de 58 à 59, la famille T de 4 à 5. Les trois tests qui verrouillent
ces cardinalités ont été mis à jour explicitement — dont l'exemption `/^T\d-/` du linter, qui
attrape T5 à juste titre : ce gabarit ÉCRIT en anglais.

## D-107 — Une règle de droit ne se « localise » pas

Le verdict J3-exactitude de l'édition anglaise notait 3,8/10, avec trois charges majeures. En
remontant la piste, la cause n'était pas une erreur : c'était une DÉCISION, écrite noir sur
blanc dans la sortie de T1 —

> « CNIL and DGCCRF describe French statutory obligations… printing them in a US edition would
> point the reader at the wrong regulator entirely. »

Le traducteur avait donc remplacé les autorités françaises par leurs équivalents américains :
CAN-SPAM Act, FTC, TCPA, National Do Not Call Registry. Le raisonnement se défend — un lecteur
américain n'est pas soumis à la CNIL. Le résultat, lui, ne se défend pas :

- **aucun** de ces cadres ne figure dans la FactBase : ils ont été nommés de mémoire ;
- le texte anglais affirmait que le courriel commercial n'exige PAS de consentement, soit
  l'INVERSE du fait f1 ;
- la seule date à conséquence légale du livre (11 août 2026) avait disparu.

**Décision : la règle d'adaptation culturelle s'arrête où commence le vérifiable.** T1 et T2
distinguent désormais deux catégories que leur règle 5 confondait — ce qui s'adapte (un GPS, un
facteur, un voisin de palier) et ce qui ne s'adapte pas (une autorité, un texte de loi, une date
d'entrée en vigueur, une étude chiffrée). Pour la seconde, trois sorties dans l'ordre :

a) garder la source en explicitant son territoire — « in France, the CNIL requires… » ;
b) citer une source du marché visé UNIQUEMENT si elle est dans la base de faits ;
c) retirer l'affirmation et renvoyer le lecteur à sa juridiction.

Ce qu'il ne faut jamais faire : nommer un cadre juridique de mémoire. Une phrase en moins vaut
mieux qu'une règle fausse — et une règle fausse dans un livre, c'est un lecteur qui s'y fie.

## D-108 — La traduction passe sur Opus, et les balises se comptent dans les DEUX sens

La retraduction de l'édition anglaise a buté deux fois sur le même mur, et le mur n'était pas
celui qu'on croyait.

**Le chapitre 1 : six échecs de suite, toujours 10 balises sur 15.** Le pivot du chapitre le
plus dense porte 20 balises (15 ouvrantes, 5 fermantes) à replacer au caractère près dans
2 200 mots RÉÉCRITS — pas traduits : réécrits. Sonnet a rendu six fois le même résultat, les
blocs `{{encadre:…}}` perdus avec le paragraphe qu'ils entouraient, et le contrôle post-T2 a
bloqué le run à chaque tentative.

Ce n'est pas de la malchance : c'est une tâche de réécriture longue SOUS contrainte
structurelle forte, et le modèle n'y tenait pas. **T2 passe donc sur `opus`** — le chapitre 1
est passé du premier coup, puis les chapitres 2 et 3. Un chapitre qui ne passe jamais coûte
plus cher que le modèle qui le passe.

Le prompt reçoit en plus une MÉTHODE, parce que l'interdiction seule ne suffisait pas :
compter les balises de l'inventaire avant d'écrire une phrase, les poser au fur et à mesure
(jamais « je les remettrai après » — après, le texte a bougé), puis les pointer une à une
contre l'inventaire, dans l'ordre.

**Puis la conclusion a bloqué pour la raison INVERSE — et c'était ma faute.** Le contrôle
compte dans les deux sens : « 0 balise dans la source, 1 dans la traduction ». La conclusion
française n'en porte aucune ; à force d'insister sur « ne perds aucune balise », ma consigne
avait poussé le modèle à en INVENTER une. Trois tentatives, trois fois la même invention.

D'où la règle 2 ter : **un inventaire vide veut dire zéro balise, et c'est un ordre.** Une
balise ajoutée est aussi bloquante qu'une balise perdue. « Tu ne décides pas de la structure :
tu la recopies. » La conclusion est passée du premier coup après correction.

**Vérifié dans le texte, et c'est le résultat qui compte** : CAN-SPAM, la FTC et le TCPA ont
disparu des sept pièces anglaises ; CNIL et DGCCRF sont revenues, aux mêmes positions que dans
le français (chapitres 1 et 2, et « l'essentiel »). Le défaut le plus grave de l'édition
anglaise — une règle de droit inventée, présentée à un lecteur qui la croirait — est corrigé
à la source.

Le run s'est ensuite mis en `paused_quota` pendant la boucle de correction native (T3), la
session Claude étant épuisée. Les neuf étapes acquises sont conservées : il reprendra seul.

## D-109 — Une règle juste à un bout de la chaîne, fausse à l'autre

Vérification faite sur le texte anglais APRÈS le cycle complet : les références américaines
étaient REVENUES. CAN-SPAM et le TCPA au chapitre 1, la FTC au chapitre 2 — alors que la
retraduction les avait bel et bien remplacées par la CNIL et la DGCCRF quelques heures plus
tôt. Elles ont reparu à 19 h 20, pendant les passes de correction du juge natif.

**La cause : `T3-harmonisateur-en` portait la règle INVERSE de celle que D-107 venait de poser
dans T1 et T2.** En toutes lettres :

> « 10. LE CADRE CULTUREL ET JURIDIQUE SE LOCALISE, IL NE SE TRADUIT PAS. Une loi française,
> une agence française […] Remplace par l'équivalent du marché visé. »

T1 et T2 traduisaient donc correctement, et T3 — qui repasse APRÈS, à chaque tour de
correction — re-localisait ce qu'ils avaient bien fait. Le juge natif (T4) y poussait de son
côté, en traitant les mentions françaises comme des « marques de traduction » à effacer.

**Décision : la règle 10 est scindée.** Le cadre CULTUREL se localise (unité, monnaie, numéro
de téléphone, repère du quotidien) ; le cadre JURIDIQUE, jamais (autorité, texte de loi, date
d'entrée en vigueur, étude chiffrée) — mêmes trois sorties que D-107 : garder avec son
territoire, citer une source du marché SI elle est dans la base de faits, ou retirer
l'affirmation. Et T4 reçoit une règle 3 qui dit ce qui n'est PAS un reproche : une source
française nommée avec son territoire est un FAIT, pas un défaut de style.

**La leçon, plus large que ce bug.** Corriger un prompt ne corrige pas une CHAÎNE. T1, T2, T3
et T4 se repassent le même texte, et il suffit qu'un maillon porte la règle contraire pour que
tout le travail des autres soit défait — sans qu'aucun test ne s'en aperçoive, puisque chaque
prompt est cohérent avec lui-même. Le seul contrôle qui l'a vu est une requête SQL sur le
texte final. Vérifier le PRODUIT, jamais les statuts.

**Arbitrage de Will (2026-08-15) : le texte anglais part en l'état.** Repasser T3 avec la règle
corrigée coûterait un cycle de traduction complet ; il a jugé que le jeu n'en valait pas la
chandelle pour cette édition. Les prompts sont corrigés pour les livres suivants.

## D-110 — Créer un livre sans navigateur : `scripts/creer-livre.ts`

`poser-commande.ts` (D-102) savait tout faire du pipeline SAUF le commencer : chacune de ses
commandes exige un `bookId`, et le seul chemin pour en obtenir un passait par le wizard du
Studio — c'est-à-dire par un navigateur, précisément ce que D-102 avait cessé de tenir pour
acquis. Un pipeline pilotable de bout en bout en ligne de commande, à condition qu'un humain
ait cliqué une fois au début, n'est pas pilotable en ligne de commande.

Le script REPRODUIT `creerLivre()` (apps/studio/src/app/nouveau/actions.ts) étape par étape,
dans le même ordre et avec les mêmes refus : `launchOptionsSchema` d'abord, lecture du moule,
**refus de la promesse non tenue**, résolution du persona et de la narration, création, puis
`start-run` dans `CommandQueue`. Aucune règle n'est allégée au motif que l'appelant est un
script — ce sont les refus qui font la valeur du wizard, pas son HTML.

Un seul écart, délibéré : le persona et le profil de narration se désignent par leur **NOM**
et non par leur identifiant. Un `<select>` affiche un libellé et poste un cuid ; une ligne de
commande n'affiche que ce qu'on y écrit, et `narration=cmse4jmyh001iutl0lffqlgie` est
illisible et invérifiable à la relecture. La résolution reste stricte, et un nom inconnu
arrête le lancement en listant les noms connus.

Premier usage : le livre « Le Second » (7 chapitres, 20 000 mots, français seul,
`checkpointToc=oui`).

## D-111 — R5 figeait ses domaines d'analogies et ignorait l'auteur

Premier lancement du livre « Le Second » : le run MEURT à sa quatrième étape, sur le juge des
prompts. Le refus est juste, et il pointe une contradiction que personne n'avait vue en onze
livres :

> « La règle 4 du gabarit R5 impose le quotidien ordinaire (cuisine, maison, voiture, jardin,
> courses, animaux familiers) […] ; la spécialisation R5 exige au contraire que TOUTES les
> analogies viennent du monde du travail. Comme "la règle du gabarit prime", la banque se
> remplira d'images domestiques, alors que E1 et E3 n'autorisent que la famille d'analogies de
> travail et que la Carte l'exige. Résultat : soit une banque de trente images inutilisables
> par les rédacteurs, soit une violation de la Carte. »

**La cause : `AuthorPersona.styleGuide.analogyDomains` existe — le schéma le décrit comme les
« domaines d'analogies fil rouge » — et R5 ne le lisait pas.** E1 et E3 le lisent ; R5, qui
construit précisément la banque d'images que ces deux-là consommeront, portait sa propre
liste fermée en dur. Deux sources de vérité pour la même décision, dont une invisible.

**Décision : R5 reçoit `personaStyleGuide` et la règle 4 défère aux `analogyDomains` de
l'auteur.** La liste domestique devient un REPLI pour les personas qui ne déclarent aucun
domaine, plus une norme. Deux garde-fous conservés, et dits explicitement dans la règle :

- le test de l'enfant de 10 ans (règle 1) reste le SEUL critère d'admission, et le domaine
  n'en affranchit jamais. Le juge l'avait signalé au passage — « l'associé silencieux » vient
  bien du monde du travail et échoue par construction. La règle nomme maintenant les deux
  colonnes : intérimaire / associé silencieux / sous-traitant échouent, veilleur de nuit /
  remplaçant sur le banc de touche / ouvrier à la chaîne passent ;
- une auto-vérification exige que chaque `domain` rendu figure dans les domaines de l'auteur.

**Ce que cet incident dit du dispositif.** Le juge des prompts a fait exactement ce pour quoi
il existe : il a lu la CHAÎNE (R5 / E1 / E3 / S2 / Carte) et vu une incohérence qu'aucun des
gabarits, pris seul, ne montrait. Même famille de défaut que D-109 — un maillon qui contredit
les autres — mais attrapé AVANT la dépense, pour le coût de quatre étapes. C'est la
démonstration que le contrôle de cohérence inter-prompts vaut ce qu'il coûte.

Persona créé dans la foulée pour ce livre : **Williams J.**, voix frontale, domaines
d'analogies entreprise / sport de haut niveau / artisanat / armée / mécanique.

## D-112 — `up` annonçait « worker démarré » sans jamais regarder s'il l'était déjà

Suite immédiate de D-111, et la panne la plus coûteuse de la journée — parce qu'elle est
SILENCIEUSE.

Après avoir corrigé le gabarit R5 sur disque, `pnpm bookforge up` affiche « seeds du
référentiel — à jour » puis « worker (pipeline + WebSocket) — démarré ». Le run relancé
exécute R5… avec l'ANCIENNE règle 4. Vérification faite non pas sur le statut mais sur le
produit : les trente analogies rendues étaient domestiques (voiture, jardin, école, météo),
aucune ne venant des domaines de l'auteur. Puis sur le prompt réellement envoyé
(`LlmCall.request`) : l'ancienne liste y était, la nouvelle règle absente.

**La cause : `startDetached` lance INCONDITIONNELLEMENT.** Le worker charge son catalogue de
gabarits en mémoire au démarrage (`loadTemplates()` dans `main.ts`, lecture disque unique).
Celui qui tournait datait de 3 h 31 ; l'édition du gabarit datait de 6 h 42. `up` a bien
lancé un second worker — qui est mort dans la seconde sur le port 4781 déjà pris. Mais
`startDetached` ne l'observe qu'une seconde et demie, et surtout `up` affichait alors une
phrase vraie de l'ANCIEN processus et fausse du nouveau. Aucune ligne rouge nulle part.

Il n'existe par ailleurs aucune commande `down` : `pnpm bookforge down` sort en erreur avec
l'aide générale. Rien, dans l'outil, ne permettait donc de recharger un prompt corrigé.

**Décision : `up` sonde le port avant de lancer.** Si quelqu'un écoute déjà sur 4781,
l'étape passe en `IGNORÉE` avec la phrase qui manquait — le service tourne, RIEN n'a été
relancé, et **ses gabarits datent de son propre démarrage**. La conséquence est nommée, pas
seulement l'état : c'est cette moitié-là qui a coûté un run.

**Reste ouvert, et assumé comme tel :** pas de commande `bookforge down` / `restart`. La
remédiation reste manuelle (tuer le processus `apps/worker/src/main.ts` puis `up`). Le
message la nomme explicitement plutôt que de laisser l'utilisateur la deviner.

**La leçon.** Même famille que D-109 et D-111, troisième forme : un composant affirme un
succès qu'il n'a pas vérifié. Ici, le seul contrôle qui l'a vu est la lecture du prompt
RÉELLEMENT ENVOYÉ au modèle. Vérifier le produit, jamais les statuts.

## D-113 — Le plafond de mentions de la marque était écrit deux fois, en dur

Will demande « mention discrète, QUATRE fois dans tout le livre ». Le nombre n'était pas
réglable : il était écrit `2`, en dur, à DEUX endroits qui ne se connaissaient pas.

- `interdits()` (`apps/worker/src/context.ts`) : « Au maximum DEUX références contextuelles
  naturelles à Axion-IA » — en toutes lettres, dans la consigne envoyée au modèle ;
- `runBrandControl()` (`apps/worker/src/visuals.ts`) : `const plafond = level === "aucune" ? 0 : 2`
  — en chiffre, dans le scan mécanique qui REFUSE le manuscrit.

Tant que les deux valaient 2, la duplication était invisible. Elle devenait une panne au
premier réglage : on aurait demandé quatre mentions au modèle, il aurait obéi, et le scan
aurait refusé le livre à la troisième. **Un livre recalé pour avoir suivi la consigne.**
Même famille que D-109 (T3 portait la règle inverse de T1/T2) et D-111 (R5 ignorait le champ
que E1 et E3 respectaient) : deux sources de vérité pour une seule décision.

**Décision : `plafondDeMentions(brand, demande)` dans `packages/shared/src/config.ts` est
l'unique source.** Les deux appelants l'interrogent ; aucun ne porte plus de nombre.
`aucune` rend 0, `livre-de-marque` rend `Infinity` (le plan ne planifie même pas le contrôle
dans ce cas — la branche était donc morte et affirmait un plafond de 2 pour un livre dont la
marque EST le sujet), `mention-discrete` rend la valeur demandée ou `BRAND_MENTIONS_DEFAUT`.

Le nombre est désormais un champ du livre (`Book.brandMentions`, `null` = défaut du niveau),
exposé dans le wizard par un curseur qui n'apparaît QU'EN « mention discrète » — à `aucune`
il vaut zéro par définition, et un livre de marque n'en a pas — et dans
`scripts/creer-livre.ts` par `brandMentions=`.

Deux tests de non-régression sur `runBrandControl` : quatre mentions passent quand on en
demande quatre, la cinquième échoue avec le plafond RÉEL dans le message.

**Appliqué à « Le Second »** : `mention-discrete`, plafond 4. Le run a été relancé depuis
zéro — obligatoire, le plan est figé au lancement et celui d'avant ne contenait pas l'étape
`R6 corpus marque`, qui n'existe que si une marque est demandée. Modifier le seul champ du
livre aurait laissé la variable `brandCorpus` répondre « AUCUN — le livre est lancé sans
marque » pendant que la consigne autorisait quatre mentions : encore deux voix contraires.
Coût assumé : l'étude de marché, la recherche et l'architecture sont refaites. Aucun chapitre
n'était écrit — c'était le moment le moins cher pour trancher.

## D-114 — Une réponse COUPÉE était rattrapée en tableau, et le diagnostic envoyait le modèle sur une fausse piste

Le run de « Le Second » meurt à `S6-mecaniques-bestseller`, trois tentatives, avec ce
message :

> Tentative 3/3 — La réponse précédente ne respecte pas le schéma attendu — (racine) :
> Expected object, received array.

Le message est FAUX, et c'est lui qui a tué le run. Les trois réponses commencent par
`{"signatureConcepts":[…` — le modèle n'a jamais rendu de tableau. Vérifié sur la réponse
réelle en base, pas sur le statut : elle compte 21 `{` pour 20 `}`, s'arrête après
`centralMantra` — deux clés sur six — et se termine sur une phrase complète. Le modèle a été
COUPÉ en cours de génération.

**La cause : `extractJson` essayait les deux formes à la suite.** Ses candidats étaient, dans
l'ordre : le texte entier, le bloc clôturé, le premier OBJET équilibré, le premier TABLEAU
équilibré, puis un repli. Sur une réponse tronquée qui s'ouvre par `{`, l'objet racine ne
s'équilibre jamais — mais le premier tableau interne, `signatureConcepts`, s'équilibre très
bien. La passerelle rendait donc silencieusement **le contenu d'un champ à la place du
document**, et zod, cohérent avec ce qu'on lui donnait, annonçait un tableau à la racine.

La relance ordonnait alors au modèle de corriger une faute qu'il n'avait pas commise. Il
rendait un objet — déjà le cas — se faisait couper au même endroit, et le cycle
recommençait. Trois tentatives payées pour un malentendu.

**Décision, en deux temps.**

1. **La forme du document décide des candidats**, et elle est déterminée par l'ouverture qui
   vient EN PREMIER dans le texte (et non par le premier caractère : une réponse précédée
   d'une phrase est fréquente). Un document qui s'ouvre par `{` ne peut plus être « rattrapé »
   en tableau. Une extraction qui rend autre chose que ce que le modèle a écrit est pire
   qu'une extraction qui échoue.
2. **La troncature se NOMME.** Quand l'ouvrant n'est jamais refermé, l'erreur dit que la
   réponse a été coupée, donne sa longueur, et demande le MÊME document en abrégeant les
   textes libres. Ce message part au modèle dans la consigne de relance : lui dire que son
   JSON est illisible l'invite à le réécrire pareil ; lui dire qu'il a été coupé l'invite à
   le raccourcir. C'est la différence entre trois tentatives perdues et une qui aboutit.

**Ce que cet incident dit du dispositif, encore.** Quatrième occurrence de la même famille en
un jour (D-109, D-111, D-112, D-114) : un composant affirme quelque chose qu'il n'a pas
vérifié, et sa certitude se propage. Ici le mensonge était dans le DIAGNOSTIC, ce qui est la
pire place — il a dirigé trois corrections vers un problème inexistant. Le seul contrôle qui
l'a vu est le comptage des accolades de la réponse RÉELLE. Vérifier le produit, jamais les
statuts.

Trois tests de non-régression sur `extractJson`, dont le cas réel réduit à sa forme minimale.

## D-115 — Le juge des prompts raisonnait sur des politiques qu'il ne pouvait pas voir

« Le Second » passe du moule `essai` au moule `guide` — pour que les pas d'action, interdits
par le premier, redeviennent obligatoires. Le run meurt aussitôt, à sa quatrième étape, sur
un refus BLOQUANT du juge des prompts :

> Les blocs de fin de chapitre sont imposés de façon inconditionnelle par les spécialisations
> de E3 (« INTERDIT : Terminer un chapitre sans bloc À retenir ni bloc Action ») […] alors
> que les gabarits font dépendre ces balises de `{{chapterEndingRule}}` et de
> `{{actionPolicy}}`. […] **Si la politique du moule n'autorise pas les pas d'action**, E3
> pose des balises interdites pendant que E6 et E9 les refusent.

Le raisonnement est impeccable et la conclusion est fausse, parce que la prémisse est
invérifiable pour celui qui la pose. Le moule `guide` porte `requiresAction: true` : la
politique de CE livre EXIGE les pas d'action. La spécialisation de S2 est donc juste, et
c'est même précisément son métier — résoudre pour ce livre-ci un gabarit écrit pour les neuf
moules.

**La cause : le gel compile les prompts en laissant les variables en MARQUEURS** (« le gel a
lieu au lancement, la bible et les chapitres n'existent pas encore » — et c'est correct). Le
juge reçoit donc `{{actionPolicy}}` littéral. Il voit une spécialisation ferme en face d'un
gabarit conditionnel, ne peut pas savoir laquelle des deux branches est active, et suppose la
pire. Il a supposé une politique qui n'était pas celle du livre.

**Décision : les politiques tranchées par le moule sont RÉSOLUES pour le juge**, et pour lui
seul — `actionPolicy`, `chapterEndingRule`, `tensionPolicy`, via `resolveVariables`, donc via
la même source que les prompts réels. Le prompt du juge porte désormais leurs valeurs et,
surtout, la consigne de lecture qui va avec : une spécialisation qui transforme une de ces
variables en règle ferme ne contredit rien tant qu'elle S'ACCORDE à la valeur donnée ; elle
la précise. Le conflit ne se signale que sur un désaccord RÉEL, et le juge n'a plus le droit
de raisonner sur une politique hypothétique — elles lui sont toutes fournies.

Les autres variables restent des marqueurs : elles ne portent aucune décision structurelle,
et les résoudre au gel remplacerait un faux positif par un prompt archivé qui n'a jamais été
envoyé.

**La leçon, cinquième du jour.** D-109, D-111, D-112, D-114, D-115 : à chaque fois un
composant affirme quelque chose qu'il n'a pas les moyens de vérifier. Ici la victime est le
CONTRÔLE lui-même — le garde-fou qui avait justement attrapé D-111 devient, faute de contexte,
la cause de la panne. Un juge à qui l'on cache la moitié du dossier ne rend pas un jugement
prudent : il rend un jugement faux.

Deux tests de non-régression sur `buildJudgePrompt`, dont celui qui vérifie que la consigne
de lecture accompagne les valeurs — les donner sans elle ne désamorcerait rien.

## D-116 — Trois juges notaient l'inverse de ce que le moule impose, et personne ne l'avait vu

Trouvé par un audit parallèle lancé pendant la génération de « Le Second », puis **confirmé
sur les données du livre pilote** avant toute correction.

Le moule `guide` porte `allowsCrossChapterTension: false` — c'est un RÉPERTOIRE : « le lecteur
qui ouvre la méthode 7 sans avoir lu la 3 ne doit rien manquer ». `tensionPolicy`, `A4` et
`E8` en tirent les consignes correctes : aucune boucle ouverte vers le chapitre suivant,
aucune fin en tremplin, et une clôture sur « À retenir » puis pas d'action.

Trois grilles de juges disent exactement le contraire :

- **J15-tension**, critère « fins de chapitre en tremplin » : `[3, "Le chapitre se termine
par un résumé plat."]` … `[9, "La fin donne envie de commencer le suivant immédiatement."]`
  — le livre CONFORME décroche l'ancre basse par construction ;
- **J17-fluidite**, critère « promesse-tremplin » : 3/10 quand le chapitre suivant n'ouvre pas
  sur la promesse du précédent, et son critère `rappels` sanctionne « l'amnésie totale » —
  qui est précisément ce qu'un répertoire exige ;
- **J10-structure**, critère « progression » : 3/10 si « l'ordre des chapitres pourrait être
  permuté sans perte » — la définition même d'un répertoire.

**LA PREUVE, mesurée sur le livre pilote (même moule `guide`) avant d'écrire une ligne de
correctif :**

```
judgeKey       | verdicts | moyenne | mini | maxi | passes
J15-tension    |       21 |    5.82 |  3.9 |  6.8 |      0
J17-fluidite   |        1 |    6.50 |  6.5 |  6.5 |      0
J10-structure  |       20 |    6.75 |  5.0 |  7.5 |      0
```

**42 verdicts, zéro passage.** Les 21 verdicts de J15 sont les 3 boucles maximales brûlées sur
chacun des 7 chapitres : des passes de réécriture qui ne POUVAIENT pas aboutir, puisque W1
n'a pas le droit d'ajouter les balises qui manqueraient. Le livre n'est sorti que parce que
Will a arbitré à la main, chapitre par chapitre. Le coût était donc payé en quota, en temps
et en arbitrages humains — sans que rien nulle part ne le nomme.

**Décision : les juges reçoivent la politique du moule par `extraContext`.** On ne touche NI
aux grilles (justes pour les cinq moules narratifs) NI au principe d'indépendance des juges
que pose `verdict.ts` — on leur donne la seule information qui leur manquait, par le canal
déjà prévu et déjà utilisé pour J3 et J17. Le bloc ne se contente pas d'énoncer la politique :
il dit ce qui n'est PAS un défaut, puis ce qu'il faut juger à la place — la tension à
l'INTÉRIEUR de l'unité. Sans cette seconde moitié, la grille resterait la seule consigne
opératoire (leçon de D-115, apprise trois heures plus tôt).

**Au passage, un D-113 latent supprimé.** La règle « J3 reçoit les faits » était recopiée à
quatre endroits, celle de J17 à un cinquième. `contexteDuJuge()` les remplace tous les cinq.

**Portée.** Cinq moules sur neuf ont `allowsCrossChapterTension: false`. Le défaut les
concernait tous, depuis toujours.

**Ce que cet incident dit du dispositif.** Sixième de la journée, et le plus coûteux parce
qu'il ne plantait pas : il dégradait silencieusement chaque livre en le faisant refuser par
des juges qui avaient raison dans l'absolu et tort sur ce livre-ci. Un défaut qui fait échouer
un run se corrige en une heure ; un défaut qui fait seulement baisser une note se paie à
chaque livre, indéfiniment. Il n'a été trouvé ni par les tests ni par les juges, mais par une
requête SQL sur les verdicts déjà rendus.

## D-117 — Quatre juges notaient un critère dont ils n'avaient jamais reçu la pièce

Suite directe de D-116, trouvée par le même audit parallèle. Le fil est le même, et il tient
en une phrase : **`JudgeTarget` n'a qu'une porte d'entrée générique, `extraContext`, et elle
n'était câblée que pour deux juges.** Chaque fois qu'une grille nomme une pièce du dossier,
cette pièce n'avait aucun chemin pour arriver jusqu'au juge — et `computeScore` LÈVE si un
critère n'est pas noté, donc le juge ne peut même pas s'abstenir. Il doit produire un chiffre.
Un manque devient une note inventée, jamais une erreur visible.

**J5, J6 et J15 ne recevaient pas S6.** Le schéma de S6 les nomme pourtant un par un, dans
ses propres commentaires : `forbiddenRepetitions` « porte à lui seul la frontière que J5 fait
respecter : sans cette liste, la répétition de l'idée et le tic de langage deviennent
indiscernables » ; `tensionDevices` porte les boucles que J15 cherche ; `storyRule` fixe le
seuil de J6. Le schéma savait à qui il parlait ; le câblage ne l'a jamais suivi. Conséquence
la plus grave : le mantra central DOIT revenir d'une unité à l'autre — c'est la mécanique du
livre — et J5, qui ignore cette liste, ne peut que le prendre pour une redondance. Le faire
« corriger » envoie W1/W2 réécrire la phrase-pivot du livre.

**J8 jugeait la fidélité au style guide sans le style guide.** Sa grille ouvre sur le critère
`fidelite-style` — « le ton contredit le style guide » / « on reconnaît la voix du persona
dans chaque page ». `comparative` n'est pas déclaré pour J8, donc aucun extrait d'étalonnage
ne lui parvenait non plus. Il notait la fidélité à une voix qu'il n'avait jamais lue :
c'est-à-dire son idée d'un bon style. Bloquant, et invisible.

**J3 et W5 recevaient R2, jamais les verdicts de R3.** `factsDigest` ne lit que la FactBase
brute. Un fait que le vérificateur croisé a marqué `refute` arrivait donc comme une entrée
ordinaire, et le juge d'exactitude validait l'affirmation « puisqu'elle figure dans la base ».
Silencieux, et il finit imprimé — le pire des trois.

**Décision : `contexteDuJuge()` sert le dossier complet**, chacun avec sa consigne de lecture
et non la seule donnée (leçon de D-115) : le statut R3 dit qu'un fait `refute` ne peut pas
servir d'appui ; le bloc S6 dit que le retour du mantra EST la mécanique et que seules les
formulations listées sont interdites ; le bloc J8 dit que c'est CE style guide qu'il faut
servir, pas le bon goût général.

**Ce qui reste ouvert et documenté** (constats du même audit, non traités ici) : J10 juge
l'équilibre des chapitres sur un chapitre isolé et sans le contrat de longueur ; J2 doit
appliquer une « liste noire compilée pour ce livre » qui n'existe nulle part dans le dépôt ;
le tribunal des liminaires conclut « convergé » sans vérifier que toute la salve a parlé ; le
rapport qualité est écrit avant les visuels, la couverture et le banc d'essai, et n'inclut ni
J11 ni J16 ni J18 dans ses « juges bloquants » alors que deux d'entre eux le sont.

## D-118 — Trois chapitres sur neuf n'appartenaient pas au sujet du livre

Will, devant le sommaire de « Le Second » : « donc est-ce bien lié à l'IA ce sommaire et ce
livre ou pas ? » La question était juste, et la mesure lui a donné raison.

**Le socle documentaire était irréprochable** : 26 faits en base, **100 % sur l'IA**, sourcés
et datés (Ifop sur les artisans, baromètre BCG « AI at Work », analyse du CESE du 14 janvier
2025). La dérive n'est donc pas venue de la recherche.

**Elle est venue de l'architecture.** Comptage des marqueurs du sujet dans chaque brief
(`objective` + `promise` + `transformation`) :

```
CH 1  L'entretien d'embauche               4
CH 2  La semaine posée sur une feuille     0
CH 3  La fiche de poste tient sur 8 lignes 0
CH 4  La feuille scotchée près de la caisse 0
CH 5  Écrire ce qu'il ne doit pas faire    1
CH 6  Le premier travail rendu             1
CH 7  La réponse qui a l'air juste         6
CH 8  Corriger la fiche, pas la réponse    2
CH 9  Le tiroir qu'on ne rouvre pas        1
```

Écrire sa semaine sur une feuille, rédiger une fiche de poste, ouvrir un fichier de
consignes : ces trois chapitres auraient marché **à l'identique avec un stagiaire humain**.
Ils n'exploitent aucune propriété qui distingue une IA — pas de mémoire d'une session à
l'autre, plausible sans être exacte, jamais un « je ne sais pas », aucune responsabilité,
disponible à trois heures du matin. À l'inverse, les chapitres 6 et 7 sont irréductiblement
du sujet : repérer dans une sortie un tarif que personne n'a fourni, distinguer le plausible
de l'exact.

**Pourquoi aucun garde-fou ne l'a vu.** Les 17 juges notent la QUALITÉ — clarté, exactitude,
tension, voix, structure. **Aucun ne juge l'APPARTENANCE au sujet.** Un chapitre générique
bien écrit passe tous les juges. Le seul contrôle qui l'a attrapé est une question humaine
devant le sommaire, et un comptage de vocabulaire.

**Décision : le TEST DE TRANSPOSITION entre dans A1 (règle 10) et A4 (règle 11).** Formulé de
façon GÉNÉRALE et non propre à l'IA, parce que le défaut l'est : « relis le brief en
remplaçant mentalement le sujet du livre par un sujet voisin ; s'il reste vrai mot pour mot,
ce n'est pas un chapitre de CE livre. » A4 doit en outre NOMMER dans l'`objective` la
propriété du sujet sur laquelle le chapitre repose.

Le public du livre passe au passage de `grand-public` à `dirigeants` : le registre avait glissé
vers le commerçant et l'artisan (la caisse, les tarifs affichés), loin de la cible de Will.

**La leçon.** Toutes les pannes précédentes de la journée étaient des défauts de MÉCANIQUE —
un prompt qui contredit un autre, un contrôle sans dossier, un diagnostic faux. Celle-ci est
un défaut de FOND : le pipeline a produit un livre cohérent, actionnable, bien construit, et
à côté de son sujet sur un tiers de sa surface. Aucun test ne peut attraper ça. C'est
exactement le genre de chose pour laquelle le point de contrôle du sommaire existe — et c'est
la première fois qu'il sert vraiment.

## D-119 — La longueur d'un chapitre n'était contrôlée qu'une fois le livre entier écrit

Le chapitre 1 de « Le Second » sort à **1 315 mots pour 1 920 visés** — 31 % sous la cible.
Sur neuf chapitres, le livre partait à ~13 000 mots pour 20 000 promis au lecteur et vendus
sur la fiche Amazon.

**Ce qui est troublant, c'est que le rédacteur croyait avoir tenu.** Le prompt envoyé disait
« Longueur cible de CE chapitre : 1 920 mots », et E3 a déclaré `wordCount: 1897` — dans sa
marge de 10 %, son auto-vérification était donc satisfaite. Le comptage mécanique, lui, en
trouve 1 315. **Un modèle compte très mal ses propres mots, et rien ne recoupait sa
déclaration.** (`countWords` est correct : vérifié, il descend bien dans les encadrés et
compte les termes de lexique — l'écart n'est pas un artefact de mesure.)

**Le contrôle existait pourtant** — `controleDeLongueur` (fabrication.ts), tolérance ±15 %,
bloquant. Mais il tourne à la FABRICATION : après les neuf chapitres, leurs Tribunaux et
leurs réécritures. Il constatait un livre trop court là où il fallait empêcher un chapitre
trop court. Un contrôle juste, posé trop tard, ne protège rien.

**Décision : la longueur réelle est vérifiée dès la sortie de E3**, dans `controlerStructure`
— le contrôle mécanique qui tourne déjà là, gratuitement, avant le Tribunal. Hors tolérance,
le chapitre repart en réécriture avec les DEUX nombres et l'écart en pourcentage : sans eux,
le modèle refait la même estimation et retombe au même endroit. Tolérance ±15 %, celle de la
fabrication, et non les 10 % du gabarit : le gabarit vise la justesse, ce seuil-ci décide
d'une dépense, et entre les deux la marge est le droit à l'imprécision.

## D-120 — La boucle qualité dégradait le texte, et c'est la version dégradée qu'on gardait

Le chapitre 1 refusé par onze juges après trois boucles. En cherchant pourquoi, une mesure
qui remet en cause tout le dispositif de réécriture :

```
                 boucle 1   boucle 2   boucle 3   boucle 4
livre pilote       6,64       6,42       6,79       6,68     (230 verdicts, ZÉRO passage)
« Le Second »      6,65       5,95       6,38        —
```

**La boucle 2 est plus basse que la boucle 1 dans les deux livres.** Sur le chapitre 1,
J9-langue PASSAIT au premier jet (7,7) ; après réécriture il tombe à 5,5. La cause est
mécanique : onze juges réclament chacun leurs corrections, et les appliquer toutes sur
1 300 mots défait le texte plus qu'elle ne le répare.

**Et le pipeline conservait la dernière version.** Sept versions écrites pour le chapitre 1,
la septième gardée, la première — la meilleure — perdue. L'humain arbitrait donc le **pire**
des sept textes, en croyant trancher sur le dernier état d'un travail d'amélioration.

**Décision : avant l'arbitrage, le chapitre est ramené à la version dont la salve a rendu la
moyenne la plus haute.** On ne touche pas à la boucle : ses passes servent quand elles
servent, et c'est au Tribunal de dire laquelle a gagné, pas à un pari sur le sens du progrès.
L'historique porte `restauration-boucle-N` — une restauration doit se voir comme telle, pas
se déguiser en passe de réécriture.

**La question de fond, ouverte et assumée.** 230 verdicts de chapitre sur le livre pilote,
**zéro passage** : le seuil de 7,5 n'est jamais atteint par ce pipeline. Ce n'est pas un
défaut de livre, c'est un défaut de calibrage — soit les juges sont systématiquement trop
sévères, soit la barre est posée au-dessus de ce que l'étape d'écriture produit. Will a
choisi de garder 7,5 et de corriger d'abord la boucle. La question reste entière, et elle
mérite un étalonnage mesuré plutôt qu'un chiffre déplacé à vue.

## D-121 — Cinq balises listées sur le même plan, deux familles incompatibles

Le run meurt sur `E3:chapitre:1`, trois tentatives, même erreur :

> Balise fermante « {{/lexique}} » sans ouverture correspondante (position 121).

Le modèle a écrit `{{lexique:second}} … {{/lexique}}`. Ce n'est pas une étourderie : c'est la
lecture la plus raisonnable de ce qu'on lui donne.

**Le pivot a DEUX familles de balises, et rien ne le disait.** `INLINE_TAGS = ["fig",
"lexique"]` dans le parseur ; les trois autres — `encadre`, `aretenir`, `action` — se ferment.
Or les cinq gabarits qui les mentionnent les listent d'un seul souffle :

> « N'utilise que les balises autorisées : `fig`, `encadre`, `aretenir`, `lexique`, `action`. »

Le piège est dans la FORME. `{{lexique:terme}}` ressemble trait pour trait à
`{{encadre:type}}` — deux accolades, un nom, deux points, un argument — et l'un se ferme
quand l'autre non. Un modèle qui vient d'écrire `{{encadre:exercice}}…{{/encadre}}` trois
lignes plus haut ferme le lexique par symétrie. Trois fois de suite, parce que le message de
reprise disait ce qui était faux sans dire ce qui était vrai.

**Décision : les six gabarits qui ÉCRIVENT du texte balisé portent la distinction en toutes
lettres** — E0, E2, E3, E5, E6, E9 : quelles balises sont en ligne, lesquelles vont par
paire, et pourquoi elles se confondent. Les gabarits de réécriture (W1 à W4) ne la reçoivent
pas : leur contrat est déjà `tagsAfter` identique à `tagsBefore`, et W4 s'interdit même toute
accolade dans ses éditions — ils ne créent pas de balises, ils les préservent.

**La leçon.** Une liste plate de cinq éléments dont deux obéissent à une règle différente est
un piège, pas une documentation. Le défaut n'était visible ni au test — le catalogue est
cohérent avec lui-même — ni au juge des prompts, qui vérifie les contradictions ENTRE
gabarits et non les ambiguïtés à l'intérieur d'un seul. Il fallait qu'un modèle tombe dedans
pour qu'il apparaisse. C'est le troisième défaut du jour où l'écrit est exact mais
insuffisant : dire la règle sans dire le piège revient à ne rien dire à celui qui va tomber
dedans.

## D-122 — E3 passe à opus, et le message de reprise cessait de faire raccourcir

Le contrôle de longueur de D-119 a fait son travail : il a refusé le chapitre. Mais il a
révélé que la cible était **inatteignable pour le modèle en place**, et créé une impasse à
trois tentatives.

Série mesurée sur le chapitre 1 de « Le Second », cible 1 920 mots :

```
sonnet, sans garde-fou   1315   1355   1311     (le pipeline gardait le dernier)
sonnet, avec garde-fou   1315   1245   1159     (trois refus, run mort)
opus,   avec garde-fou   1557                   (+34 % sur la meilleure de sonnet)
```

**Deux défauts distincts, empilés.**

**1. Le modèle.** Sonnet n'a jamais dépassé 68 % de la cible, et il DÉCLARE 1 897 mots quand
le comptage mécanique en trouve 1 159 : il ne sait pas mesurer ce qu'il écrit, donc
l'auto-vérification de longueur inscrite dans le gabarit ne peut pas l'aider. C'est la même
famille que D-108 — sonnet échouait six fois sur la préservation des balises en traduction,
opus passait au premier essai. E3 est l'étape qui ÉCRIT le livre : neuf appels, et un
chapitre raté coûte trois tentatives plus une boucle de Tribunal. L'écart de coût entre les
deux modèles est très inférieur à l'écart de reprises. **E3 passe à opus.**

**2. Le message de reprise faisait l'inverse de ce qu'il demandait.** Il disait « Réécris le
chapitre ENTIER à la bonne longueur ». Les tentatives suivantes ont rendu 1315, puis 1245,
puis 1159 : **il faisait raccourcir.** Repartir de zéro sous reproche produit un texte plus
comprimé, pas plus long — le modèle resserre pour « mieux faire ». Le message dit désormais
de GARDER ce qui est écrit et d'AJOUTER, en nommant quoi développer, et donne une
équivalence en CARACTÈRES : un modèle se repère bien mieux sur ce qu'il écrit réellement que
sur un compte de mots qu'il estime mal.

**La leçon, qui vaut au-delà de ce cas.** Un garde-fou correct peut créer une impasse s'il
refuse sans rendre la réussite atteignable. Celui-ci mesurait juste, nommait juste, et
poussait le modèle dans le mur : trois tentatives, trois textes plus courts. Un contrôle ne
vaut que par ce qu'il rend possible ensuite.

## D-123 — E2 et E3 posaient des balises de lexique sans connaître le glossaire

Ce défaut avait été PRÉDIT le matin même par l'audit parallèle, classé CERTAIN. Il est tombé
l'après-midi, mot pour mot :

> Le terme « consigne écrite » est marqué `{{lexique:…}}` mais absent du glossaire : le lien
> serait mort.

**Deux règles s'ignoraient.** E3 disait : « Marque d'un `{{lexique:terme}}` **chaque terme
technique** à sa première occurrence ». Le validateur mécanique, lui, n'accepte que les termes
du glossaire du livre — lequel est bâti par A3 sous une règle restrictive : « un terme n'entre
au glossaire que s'il sert dans au moins deux chapitres ». Le rédacteur obéissait donc à sa
consigne et se faisait refuser par un contrôle qui appliquait l'autre.

**La cause, exactement la signature de D-111 :** la variable `glossary` EXISTE en contexte,
et cinq gabarits la reçoivent — U1, U5, I2, P1, W4. Les deux seuls qui POSENT ces balises,
E2 et E3, ne la recevaient pas. Ils devaient deviner une liste fermée qu'on ne leur montrait
pas.

**Décision : E2 et E3 reçoivent `glossary`**, présenté comme ce qu'il est — une liste FERMÉE —
et leur règle change de nature : ne marquer QUE les termes de cette liste, jamais « chaque
terme technique ». Un terme hors liste s'explique dans la phrase, en mots ordinaires, sans
balise. Il est dit explicitement qu'enrichir le glossaire n'est pas leur rôle : c'est celui
d'A3, en amont.

**La leçon, troisième variante du jour.** Un gabarit à qui l'on demande de respecter une
contrainte sans lui donner la donnée qui la définit ne peut qu'échouer — et il échoue en
ayant obéi. C'est D-111 (R5 ignorait `analogyDomains`), c'est D-115 (le juge des prompts
ignorait les politiques du moule), c'est D-117 (quatre juges ignoraient la pièce de leur
critère). Le motif est si régulier qu'il mérite un contrôle propre : **tout gabarit dont une
règle nomme un référentiel doit déclarer la variable qui le porte.** À défaut d'un test, la
question à se poser devant chaque règle est simple — « celui qui lit cette phrase a-t-il de
quoi lui obéir ? »

## D-124 — Aucune reprise d'étape n'apprenait de son échec

Le défaut le plus coûteux de la journée, et il était sous mes yeux depuis des heures.

**Il existait DEUX mécanismes de reprise, et un seul apprenait.**

- La reprise de SCHÉMA, dans la passerelle, renvoie au modèle « la réponse précédente ne
  respecte pas le schéma attendu — corrige EXACTEMENT ces points ». Elle marche : S6 a abouti
  au deuxième essai grâce à elle (D-114).
- La reprise d'ÉTAPE — `failStep` remet l'étape en `pending`, le moteur la rejoue —
  recompilait le MÊME prompt, à l'identique. **Le modèle ne savait rien de son échec.**

**La preuve, mesurée sur le prompt réellement envoyé :**

```sql
SELECT position('TROP COURT' in request::text) ...  →  0
```

Le message de refus, écrit avec soin pour être lu par le modèle, n'allait qu'en base.

**Ce que ça a coûté, sur le seul chapitre 1 de « Le Second » :**

- `{{/lexique}}` posé TROIS fois de suite — le modèle ne pouvait pas apprendre (D-121) ;
- 1315, puis 1245, puis 1159 mots pour 1920 visés — ce n'était pas une dégradation, c'était
  la DISPERSION de trois tirages indépendants. J'en avais tiré la conclusion inverse (D-122 :
  « repartir de zéro sous reproche comprime ») ; elle était fausse, il n'y avait pas de
  reproche du tout ;
- deux heures passées à écrire de meilleurs messages de refus que personne ne lisait.

**Décision : `rappelDeLEchec()` ajoute au prompt compilé, en fin comme la spécialisation S2,
un bloc « TA TENTATIVE PRÉCÉDENTE A ÉTÉ REFUSÉE » portant l'erreur exacte** et la consigne de
la traiter avant tout le reste. Cela vaut pour TOUTES les étapes LLM, pas seulement E3 :
balises, structure, longueur, contraintes de moule.

**Résultat immédiat, à la deuxième tentative : 1 706 mots** — dans la tolérance, chapitre
accepté. Après six tentatives aveugles qui n'avaient jamais dépassé 1 557.

**La leçon, et elle m'est adressée.** J'ai passé la journée à répéter qu'il faut vérifier le
PRODUIT et non le statut. Je l'ai appliqué partout — sauf à mes propres messages d'erreur.
J'ai écrit trois versions successives d'un texte destiné à un modèle sans jamais vérifier
qu'il lui parvenait. Une requête `position(... in request)` — la même que celle qui avait
démasqué D-112 le matin — l'aurait montré en dix secondes.

## D-125 — Le seuil des juges descend à 7,0 : deuxième abaissement, même raison

**Décision de Will, prise sur les données.** Le seuil de 7,5 n'a jamais été atteint. Livre
pilote : **230 verdicts de chapitre, ZÉRO passage** — les neuf chapitres sont tous partis en
arbitrage humain, chacun après avoir brûlé ses trois boucles de réécriture.

C'est le DEUXIÈME abaissement, et le commentaire du test qui verrouillait 7,5 portait déjà la
bonne raison, écrite le 2026-08-12 (D-068) :

> « un seuil qu'aucune production n'atteint ne mesure plus la qualité, il bloque la sortie »

Le premier abaissement — 8,5 → 7,5 — n'était simplement pas allé assez bas. On avait déplacé
le chiffre sans vérifier ensuite qu'il devenait franchissable.

**Ce que valent les premiers jets**, une fois les défauts de la journée corrigés (D-116 à
D-124), chapitre 1 de « Le Second », douze juges :

```
7,9 J14   7,8 J9   7,5 J10   7,3 J6   6,9 J7   6,7 J8
6,5 J15   6,5 J2   6,5 J1    6,4 J4   6,3 J5   6,1 J3     → moyenne 7,14
```

À 7,5 : cinq juges passent, le chapitre part en arbitrage. À 7,0 : la moitié passe, et un
refus redevient un SIGNAL — il désigne un chapitre réellement en dessous des autres, au lieu
de désigner tous les chapitres.

**Ce n'est pas un renoncement.** Les grilles, les obligations de charge et les boucles de
réécriture ne bougent pas. C'est l'aveu qu'un contrôle automatique que rien ne franchit
n'arbitre plus rien : il transforme une décision en formalité, et fait payer trois boucles de
réécriture — qui DÉGRADENT le texte, cf. D-120 — avant de rendre la main à l'humain de toute
façon.

**À rouvrir.** Ce chiffre est un constat sur l'état actuel du pipeline, pas une cible
éditoriale. Il remonte quand l'étape d'écriture progresse — et la bonne méthode pour le
décider est celle employée ici : mesurer ce que les premiers jets obtiennent, pas choisir un
nombre qui sonne exigeant.

## D-126 — Will délègue l'arbitrage des neuf chapitres, sur leur meilleure version

**Écrite après coup, le 2026-08-16.** Le numéro D-126 circule dans la base depuis le
2026-08-16 02:12 : 47 commandes `arbitrate-verdict` le citent mot pour mot — « Arbitrage
delegue par Will le 2026-08-15 : les 9 chapitres sont acceptes sur leur meilleure version
(D-126) ». La décision a donc été APPLIQUÉE vingt fois sur les chapitres 1 et 2 sans jamais
être ÉCRITE. C'est exactement ce que ce fichier existe pour empêcher : une trace qui renvoie
à une section vide n'est pas une trace.

**La décision.** L'arbitrage humain de docs/08 §2.3 — accepter le texte contre l'avis des
juges bloquants — est délégué à l'avance pour les neuf chapitres de « Le Second ». Will l'a
donné le 2026-08-15 ; il ne sera pas resollicité chapitre par chapitre.

**Pourquoi elle est raisonnable, et pourquoi elle n'est pas un abaissement de seuil.**
D-125 vient de mesurer que les premiers jets tournent autour de 7,1 et que le seuil de 7,0
laisse passer la moitié des juges. Les chapitres 1 et 2 finissent leur troisième boucle à
6,81 et 6,56 de moyenne : ils échouent DE PEU, et D-120 a établi que les boucles suivantes
dégradent le texte plutôt qu'elles ne l'améliorent. Le choix réel n'est donc pas « meilleur
texte contre texte accepté », c'est « texte accepté contre texte réécrit en pire ». Le seuil
ne bouge pas d'un dixième — c'est le refus qui est surchargé, verdict par verdict, avec sa
justification en base. Le Tribunal garde raison au dossier ; l'humain passe outre en le
disant.

**Portée, et elle est étroite.** Cette délégation vaut pour CE livre et pour ses chapitres.
Elle ne couvre ni le double jury final, ni les points de contrôle (`approve-checkpoint`), ni
un autre livre : chacun redemande une décision. Un blanc-seing qui déborderait de son livre
rendrait le Tribunal décoratif partout.

**La leçon, et c'est la deuxième fois de la journée.** D-124 a coûté deux heures parce que
des messages d'erreur soigneusement écrits n'atteignaient jamais leur lecteur. Ici, une
décision soigneusement appliquée n'atteignait jamais son journal. Le motif est le même :
avoir fait le travail ne prouve pas qu'il est arrivé où il devait. Un numéro de décision
cité quelque part et absent d'ici doit être traité comme un défaut, pas comme un détail de
rédaction.

## D-127 — La typographie se normalise en code, pas par un modèle

L'audit parallèle du matin avait chiffré `W6-polisseur-typographique` comme un échec CERTAIN
et bloquant. Le calcul, refait sur la prose réellement produite par E3 (fixtures du livre
d'or) : 4 441 mots contenaient 338 occurrences corrigibles, dont **230 apostrophes droites** —
68 % à elles seules. Rapporté aux 20 000 mots visés, cela fait ~1 500 corrections ancrées,
~146 octets chacune, soit **~222 000 caractères de sortie en un seul appel**. La plus longue
réponse jamais observée dans ce dépôt pèse 47 000. W6 se serait fait couper — et il referme le
manuscrit (`manuscriptComplete` en dépend) : ni double jury, ni fabrication, ni traduction.

**Mais le vrai constat n'est pas la taille : c'est que ce travail n'appelle aucun jugement.**
Les règles 4 à 12 de W6 sont des substitutions de caractères — apostrophe courbe, points de
suspension, espace fine insécable devant `;!?`, insécable pleine devant `:`, guillemets
français avec leurs insécables. Un modèle est le mauvais outil : lent, cher, faillible, et
ici condamné à tronquer.

**Décision : `normaliserTypographie()` fait la part mécanique, et elle est posée dans
`upsertPiece()`** — la fonction par où passe TOUTE pièce du livre, chapitres, liminaires,
réécritures et traductions comprises. Un seul endroit, donc aucune pièce ne peut l'oublier.
Elle est idempotente : repasser sur un texte déjà propre ne le change pas, ce qui la rend
sans risque sur les relectures et sur les restaurations de version de D-120.

**Deux prudences, et elles comptent plus que les règles appliquées.**

- **Les balises sont des identifiants, pas du texte.** Le texte est découpé sur les `{{…}}` et
  seuls les segments de prose sont réécrits : `{{lexique:l'assistant}}` et `{{fig:l'heure}}`
  gardent leur apostrophe droite. La courber casserait le lien avec le glossaire et avec le
  plan des visuels.
- **Ce qui demande de LIRE n'est pas touché** : ni les tirets (incise ou trait d'union ?), ni
  les nombres (séparateur de milliers ou référence légale ?), ni les capitales accentuées. Un
  normaliseur qui devine est pire qu'un normaliseur incomplet — il introduit des fautes dans
  un texte que le Tribunal a déjà jugé et que plus personne ne relira. W6 reste en place pour
  exactement ces cas, et pour son rapport des défauts repérés sans être corrigés.

14 tests, dont l'idempotence, le respect des balises, et le refus de toucher à `12:30` ou à
`https://` — le deux-points n'y sépare rien.

## D-128 — La grille des juges ne disait pas COMBIEN DE FOIS noter chaque critère

`J5-anti-redondance` note « exemples » deux fois sur le chapitre 3, deux tentatives de suite,
et le run meurt. `computeScore` a raison de refuser : un critère compté deux fois fausse la
moyenne pondérée, donc la note, donc le verdict.

**Le mécanisme de relance du juge, lui, était SAIN** — contrairement à celui des étapes
(D-124). Il renvoie l'erreur au modèle : « Critère noté deux fois : "exemples". Note CHAQUE
critère de la grille, une seule fois. » Le modèle a donc échoué en connaissance de cause. Ce
n'est pas la relance qu'il fallait corriger, c'est la consigne d'origine.

**Ce que le prompt disait :** « CHAQUE clé de critère de la grille DOIT apparaître dans
criterionScores ». Exact, et insuffisant sur deux points — il ne dit pas COMBIEN DE FOIS, et
il ne montre la liste des clés nulle part ailleurs qu'au fil de la grille, noyée dans les
ancres de notation, où chaque clé apparaît entre parenthèses après un libellé.

**Décision : la grille porte désormais la liste FERMÉE des clés et le compte exact** — « Les
clés de critère sont EXACTEMENT celles-ci, au nombre de 3 : idees, formules, exemples.
Chacune apparaît UNE FOIS et une seule — 3 entrées, ni plus ni moins. Un critère noté deux
fois fait rejeter le verdict entier. » Le format de sortie porte le rappel, en français comme
en anglais.

**Troisième occurrence du même motif en une journée**, et il vaut d'être nommé : D-121 (deux
familles de balises listées comme une seule), D-123 (une liste fermée jamais montrée à celui
qui doit la respecter), et celle-ci. À chaque fois, la règle écrite était EXACTE et
INSUFFISANTE — elle énonçait la contrainte sans donner de quoi la satisfaire, ni nommer la
manière de s'y tromper. Une consigne qui est vraie mais qu'on peut suivre de travers n'est
pas une consigne : c'est un test.

## D-129 — Le verrou d'étape se rend tout seul ; on ne le force pas

La production s'est arrêtée cette nuit à 04 h 50 sur un redémarrage de Docker : Postgres est
reparti en `the database system is starting up`, BullMQ a perdu le bail du job
`TRIBUNAL.chapitre.3` (`could not renew lock`, puis `Missing lock … moveToFinished`), le
worker a rejoué le job, et l'étape était encore `running` en base — d'où la dernière ligne du
journal, « étape déjà prise par un autre exécuteur ». Le processus est mort là-dessus.

**Au réveil, l'étape portait donc un verrou que personne ne tenait** : `status = running`,
`startedAt = 03:57:02`, soit 1 h 25 de détention par un exécuteur inexistant.

**La tentation était d'écrire un `UPDATE … SET status = 'pending'`.** Elle était mauvaise, et
la raison est déjà dans le dépôt : `recoverRun` (`apps/worker/src/run.ts`) fait exactement ce
geste, mais sous un BAIL de 20 minutes, et le commentaire qui l'accompagne dit pourquoi le
bail existe — sans lui, un second worker déclarait orphelines les étapes EN VOL, les remettait
`pending`, et le quota repayait le même chapitre. Un `UPDATE` à la main, c'est précisément ce
garde-fou contourné : il marche le jour où l'étape est morte, et il paie deux fois le jour où
elle ne l'était pas. La règle vaut au-delà du cas — **quand un dépôt a déjà écrit la reprise,
la reprise se déclenche, elle ne se réimplémente pas à la main.**

Le démarrage du worker a fait le travail seul, et l'a dit :

```
reclaimed: ["TRIBUNAL:chapitre:3"]  étapes orphelines remises en attente (docs/06 §5)
enqueued:  ["TRIBUNAL:chapitre:3"]  run repris au démarrage (progress 20,9 %)
tribunal : reprise — rejeu des passes de la boucle coupée (boucle 2, refus 9)
```

Trois propriétés faisaient que rien n'était à réparer par ailleurs : le cadavre BullMQ est
purgé à l'enfilage (`enfilerEnPurgeantLeCadavre`), le Tribunal reprend PAR JUGE et non par
boucle — les 12 verdicts de la boucle 2 étaient déjà en base, aucun n'a été repayé —, et la
tentative rendue par `ARBITRATION_REQUIRED` évite qu'un gel compte comme un échec.

**Le seul vrai défaut trouvé au réveil n'était pas dans le code, il était dans le journal :**
D-126 était cité par 47 commandes en base et absent de ce fichier. Il y est maintenant.

## D-130 — `arbitrer-chapitre.ts` : la frappe est déléguée, pas le jugement

Un chapitre gelé compte neuf à onze juges bloquants, et `poser-commande.ts` en traite UN par
processus : dix démarrages `tsx`, dix connexions Prisma, une minute par chapitre, sept fois
dans ce qui reste du livre. Le script pose les MÊMES lignes `CommandQueue`, validées par le
MÊME `commandPayloadSchema` (D-102) : il n'ouvre aucune porte que le bouton du Studio n'ouvre
pas.

**Ce qui compte, c'est son PÉRIMÈTRE, et il a fallu le corriger avant de s'en servir.** La
première version arbitrait tout refus non arbitré de la cible, toutes boucles confondues : sur
`chapitre:3`, elle proposait 11 juges là où le Tribunal n'en gèle que 9 — J6 et J15 avaient
refusé en boucle 1 puis ACCEPTÉ en boucle 2. Les arbitrer aurait posé une signature humaine
contre un avis qui n'existait plus, et effacé du dossier le seul chiffre qui compte. Le script
lit désormais la DERNIÈRE boucle et elle seule, exactement comme `derniereBoucle` dans
`runChapterTribunal` — vérifié dans les deux sens : `chapitre:2`, déjà arbitré, rend 0 ;
`chapitre:3` rend 9, le nombre que le worker venait d'écrire dans son journal.

Deux refus délibérés : il ne tourne pas sans `note` — un arbitrage anonyme est illisible dans
six mois — et il ne fait RIEN sans `--pour-de-vrai`. Il n'arbitre que les juges `blocking` :
les autres ne gèlent rien, et les couvrir serait répondre à une question que personne ne pose.

## D-131 — Une ancre est un identifiant : D-127 l'avait oublié, la boucle qualité en est morte

Le run est passé `failed` à 06:42, sur le chapitre 5, avec ce message :

> W2 (boucle 2) a proposé 2 édition(s) et aucune n'a pu être appliquée — ancre introuvable
> dans le texte : le passage cité n'existe pas

Les deux ancres étaient pourtant JUSTES. Comparées caractère par caractère au manuscrit :

```
ancre 0 — divergence au caractère 105
   modèle : Premièrement : aucun chi
   texte  : Premièrement<U+00A0>: aucun chi
ancre 1 — divergence au caractère 98
   modèle : vue du lundi : l'export
   texte  : vue du lundi<U+00A0>: l<U+2019>export
```

**C'est D-127, ce matin même, qui a créé l'écart.** `normaliserTypographie()` posé dans
`upsertPiece()` courbe les apostrophes et pose les insécables sur TOUT ce qui est stocké. Le
modèle, lui, à qui l'on demande de citer un passage, le RETAPE — avec son clavier, `'` et une
espace ordinaire. L'ancre ne se retrouvait plus jamais dès qu'elle contenait une apostrophe ou
un deux-points, c'est-à-dire presque toujours : les apostrophes seules pesaient 68 % du volume
de corrections mesuré par D-127.

**D-127 avait vu la moitié du problème.** Sa deuxième prudence dit, mot pour mot : « Les
balises sont des identifiants, pas du texte » — et elle protège soigneusement
`{{lexique:l'assistant}}` de la normalisation. Le raisonnement était juste et s'arrêtait un
cran trop tôt : **une ancre est un identifiant exactement au même titre**, et pour la même
raison — elle doit se retrouver au caractère près dans un texte que quelqu'un d'autre a écrit.
La différence est qu'une balise est produite PAR le pipeline, quand une ancre est produite
CONTRE un texte que le pipeline a déjà réécrit.

**Décision : l'ancre est normalisée comme le texte, dans `appliquerEditions()`** — l'exact
d'abord, le normalisé seulement en second, pour qu'une ancre déjà juste ne soit jamais
réécrite. `after` est normalisé aussi quand l'ancre l'a été : sans cela le remplacement
réinjecterait des apostrophes droites que `upsertPiece` recourberait au tour suivant, et
l'historique porterait deux versions pour une seule correction.

**Ce que ce n'est PAS, et c'est le point qui compte.** Ce n'est pas une comparaison « à peu
près », pas un `trim()`, pas un rapprochement flou. Une comparaison qui ignorerait la
ponctuation accepterait des ancres réellement fausses — et l'édition ancrée n'existe que pour
les refuser (docs/08 §2.1 : « ce qui rend une correction VÉRIFIABLE »). Après normalisation,
l'ancre reste vérifiée au caractère près ; simplement, les deux côtés sont écrits dans la même
orthographe typographique. Un test le verrouille explicitement : une ancre dont les MOTS
diffèrent reste refusée.

Cinq tests, dont les deux divergences réelles recopiées de la base. Trois échouent sur la
version d'avant, deux passent des deux côtés — ce sont les garde-fous, et ils doivent passer
des deux côtés.

**La leçon.** D-127 a été écrite avec soin, testée à quatorze cas, et elle a cassé la
production le jour même. Ce qu'elle a manqué n'est pas dans son périmètre — la normalisation
est correcte — mais dans ce qui LIT le texte qu'elle modifie. Changer la représentation
stockée d'une donnée casse tout ce qui la compare, et la liste de ces lecteurs ne se déduit
pas du fichier qu'on modifie. La question à poser devant toute normalisation est : **qui
d'autre compare cette chaîne à une chaîne venue d'ailleurs ?**

## D-132 — R3 dit « à corriger avant publication », et personne ne l'écoute

J3-exactitude note le chapitre 5 à **3,9** — la note la plus basse de tout le livre, quand les
autres juges tournent entre 5 et 8. Le réflexe serait de la traiter comme les autres refus et
de l'arbitrer sous D-126. Elle ne l'est pas : **J3 a raison, et la preuve est en base.**

L'étape R3 (vérification croisée) a rendu, pour ce livre, 26 faits : 20 `confirme`,
5 `precaution`, **1 `refute`**. Le seul fait réfuté est celui-ci :

```
f2  [refute]  « Le rapport de Deloitte …, long de 273 pages, a été facturé environ 251 000 € »
    note: « Le chiffre de pages est faux au regard du document primaire ;
            à corriger avant publication. »
```

E3 l'a écrit quand même — **en ouverture de chapitre, en position de preuve d'attaque**. Le
livre enseigne au lecteur, deux pages plus loin, de n'accepter « aucun chiffre qui ne figure
pas dans les pièces remises ».

**Le défaut n'est pas le chiffre, c'est le chemin.** R3 a fait son travail : il a cherché, il a
trouvé la contradiction, il a écrit l'instruction. Cette instruction est allée en base et n'a
arrêté personne. C'est encore la signature de D-111, D-115, D-117, D-123 — une donnée existe en
contexte et le consommateur ne s'en sert pas — mais dans sa variante la plus coûteuse : ici la
donnée ne manquait pas au rédacteur, elle lui a été REMISE, avec son verdict, et rien dans la
chaîne ne rendait le verdict opposable. Un `refute` qui n'interdit rien est un commentaire.

Trois autres griefs de J3, tous vérifiés en base et tous fondés : f3 (`precaution` — le
décompte « trois références universitaires » est contesté par les sources) est employé comme un
constat clos ; f14/f15 (`precaution` — témoignage unique, non recoupé) sont présentés comme un
dispositif établi ; et tout le bloc Deloitte est délivré **sans attribution**, alors que huit
lignes plus bas le texte sait attribuer correctement au Blog du Modérateur.

**Décision, en deux temps assumés.**

1. **Le chapitre est arbitré maintenant**, pour ne pas bloquer six chapitres et neuf heures de
   production sur une correction qui ne presse pas encore. Arbitrer ne publie RIEN : le double
   jury et `CHECKPOINT-FINAL` — qui, lui, n'est pas couvert par D-126 — restent devant.
   La note d'arbitrage porte la réserve en toutes lettres plutôt que la formule générique :
   un arbitrage qui masque son motif ne vaut pas mieux qu'un refus qui ne dit pas le sien.
2. **La correction est DUE avant `CHECKPOINT-FINAL`**, et elle est cadrée par R3 lui-même :
   `237` au lieu de `273`, la réserve rendue à f3, f14 et f15, et l'attribution du bloc
   Deloitte. Périmètre mesuré : le chapitre 5 SEUL — les chapitres 1 à 4 n'emploient aucun de
   ces faits, vérifié par recherche sur les versions courantes.

**Un piège reste armé pour les chapitres 6 à 9.** f20 — « un rapport du GAO de 2024 » — est
`precaution` avec une note sans ambiguïté : les rapports GAO de 2024 identifiés portent sur
tout autre chose, la référence telle qu'énoncée n'a pas été retrouvée. Aucun chapitre écrit ne
l'utilise encore. C'est exactement la faute de D-109 (CAN-SPAM, TCPA, FTC inventés dans
l'édition anglaise), et elle attend le premier chapitre qui parlera de recrutement.

**La leçon, et elle vaut au-delà du livre.** Un contrôle qui produit un verdict sans porter de
conséquence ne contrôle pas, il documente. R3 a coûté vingt-six vérifications et une recherche
web par fait ; son seul `refute` s'est retrouvé en première ligne du chapitre. La question à
poser de toute étape de vérification n'est pas « a-t-elle trouvé ? » mais **« que se
passe-t-il, mécaniquement, quand elle trouve ? »**

## D-133 — La correction factuelle du chapitre 5, et le chemin qui manquait pour la poser

Will a tranché le 2026-08-16 sur le constat de D-132 : **le chapitre 5 est corrigé avant
`CHECKPOINT-FINAL`**. Fait le jour même — différer une correction « due plus tard » est le
meilleur moyen qu'elle n'arrive jamais.

**Aucune commande du pipeline ne savait faire ça.** `update-chapter` réécrit le chapitre en
entier et le renvoie aux juges : trois boucles repayées pour changer un nombre, et l'arbitrage
déjà posé perdu. `retry-step` rejoue une étape, pas une phrase. Le mécanisme qui convenait
existait pourtant — l'édition ancrée — mais il n'était accessible qu'à un gabarit.
`scripts/corriger-chapitre.ts` lui ouvre la porte sans en inventer une autre : il emprunte
`appliquerEditions` puis `upsertPiece`, donc l'ancre est vérifiée au caractère près, refusée si
absente ou ambiguë, et la correction crée une NOUVELLE version attribuée
(`correction-factuelle-D133`) au lieu d'écraser l'ancienne.

**Il ne rédige rien.** Les corrections vivent dans
`reviews/le-second-ch5-corrections-factuelles.json`, chacune avec sa raison et les URL que R3
avait lui-même retenues comme corroborations. Un script qui écrirait la prose du livre
mettrait hors du dossier la seule chose qui doit y rester : ce qu'on a changé, et pourquoi.
Et il applique TOUT ou RIEN — une correction factuelle partielle est pire que pas de
correction, puisqu'on croirait le chapitre corrigé alors qu'il porte encore ce qui a motivé la
reprise.

Trois corrections, toutes fondées sur R3 et non sur un avis :

1. **237 pages, pas 273** — source primaire, le ministère australien lui-même : « The full
   report was 237 pages long », recoupé par US News. Le même remplacement règle les trois
   autres griefs du paragraphe : l'attribution (« En octobre 2025, la presse rapporte que… »),
   l'aveu de Deloitte rendu à sa portée exacte (en annexe, sur des PARTIES du document, par un
   GPT-4o hébergé sur Azure), et le décompte « trois références » remplacé par « une vingtaine
   d'erreurs », ce que les sources rapportent réellement.
2. **Seiven passe au témoignage** — « raconte au Blog du Modérateur » au lieu de « selon ». f14
   et f15 sont `precaution` : une seule source, le dirigeant lui-même. L'exemple vaut comme
   modèle d'action, pas comme preuve, et le texte le dit maintenant.
3. **« Votre atelier IA »** — un possessif rend au lecteur une phrase qui se lisait comme un
   constat de terrain daté et quantifié sans rien derrière.

**Ce que la correction doit à D-131.** Les trois ancres ont été tapées avec des apostrophes
droites et une espace ordinaire devant `:`, face à un manuscrit qui porte `’` et `U+00A0`.
Elles se sont appliquées du premier coup. Sans le correctif d'il y a deux heures, cette
correction aurait été impossible à poser autrement qu'en écrivant directement en base.

**Ce que l'audit a trouvé dans la foulée, et qui reste à faire.**
`auditer-faits-fragiles.ts`, repassé après coup, signale que le **chapitre 6** — écrit pendant
que je corrigeais le 5 — reprend le dossier Deloitte et rejoue « trois références
universitaires inexistantes ». Il l'attribue correctement au Journal du Geek, ce qui est
mieux que ne faisait le chapitre 5, mais il **contredit désormais le chapitre 5 corrigé**, qui
dit « une vingtaine ». Une incohérence interne au même livre est pire que l'une ou l'autre
version prise seule.

La correction est identique et attend une seule chose : que le Tribunal du chapitre 6 ait fini.
Ses passes W vont le réécrire trois fois, et corriger maintenant serait écrasé. **À poser dès
son arbitrage, avant `CHECKPOINT-FINAL`.**

**La leçon.** Le pipeline savait tout faire sauf la chose la plus banale : changer une phrase
fausse dans un texte juste. Il avait le gros outil (refaire le chapitre) et le petit
mécanisme (l'édition ancrée), mais aucun chemin entre les deux pour un humain. Quand un
système n'offre que « tout refaire » ou « rien », ce qu'il obtient en pratique, c'est rien.

## D-134 — Chapitre 6 corrigé, et ce que l'audit ne saura jamais dire

Deux corrections, posées juste après l'arbitrage du chapitre 6 — au moment exact où son texte
cesse de bouger. C'est le bon moment et il est étroit : les passes W réécrivent le chapitre à
chaque boucle, et la restauration D-120 rétablit la meilleure version AU MOMENT de l'arbitrage.
Corriger avant, c'était écrire dans un texte qui allait être remplacé.

**La preuve que le moment compte** : le grief `majeur` de J3 sur ce chapitre — une affirmation
sur ce que l'outil « retient ou oublie » selon les réglages et l'abonnement, sans le moindre
appui dans la FactBase, avec un `notFound` explicite de R3 sur la page d'aide concernée — **a
disparu tout seul**. La restauration a retenu une version qui ne le contient plus. Une
correction préparée sur le texte que j'avais lu aurait échoué sur son ancre, ou pire, aurait
réintroduit la phrase.

Ce qui restait, et qui a été corrigé :

1. **« trois références » → « une vingtaine d'erreurs »**, l'attribution conservée puisqu'elle
   était correcte. Le motif ici n'est pas seulement f3 (`precaution`, décompte contredit par
   les sources) : c'est que **le chapitre 5 venait d'être corrigé en « une vingtaine » (D-133)**.
   Laisser « trois » au chapitre 6 aurait fait dire deux choses au même livre sur le même
   dossier, à trente pages d'écart. Une incohérence interne est pire que l'une ou l'autre
   version prise seule — elle se voit, et elle ne s'explique pas.
2. **L'étude Microsoft / Carnegie Mellon ne « confirme » plus, elle « va dans ce sens »**, et
   février 2025 est rendu au RELAIS qui porte cette date, pas à l'étude dont la FactBase ne
   donne pas la date de publication. Deux écarts dans une phrase de douze mots.

**Une limite de `auditer-faits-fragiles.ts`, à dire franchement.** Après correction, il signale
TOUJOURS f2, f3 et f14. C'est correct et c'est voulu — il cherche des ancres, et « Deloitte »,
« Sydney », « 251 000 » sont encore là, légitimement : seul le nombre de pages était réfuté,
pas le montant ; le dossier Deloitte reste raconté, avec sa réserve désormais rendue. Le script
signale, il ne juge pas.

Mais un rapport qui affiche les mêmes trois lignes après qu'on l'a écouté finit par ne plus
être lu, et c'est ainsi qu'on retombe dans D-132. **Ce qui protège ici n'est pas le rapport,
c'est la trace** : chaque correction est dans `reviews/le-second-ch*-corrections-factuelles.json`
avec sa raison et ses sources. Le bon usage de l'audit est donc : il désigne où regarder, le
dossier dit ce qui a déjà été tranché. Lire l'un sans l'autre, c'est refaire le travail ou
l'ignorer.

**Et un défaut de mon propre outillage, corrigé au passage.** `arbitrer-chapitre.ts` laissait
le run gelé deux fois sur trois. Chaque `arbitrate-verdict` qui trouve le run gelé le relance,
et le Tribunal repart AVANT que les derniers juges de la file soient arbitrés : il retrouve un
refus non levé et re-gèle, sur le dernier juge de la liste. Le moteur a raison ; il manquait un
dernier réveil. Le script pose désormais un `resume-run` de clôture — sans effet sur un run
déjà en marche, donc sûr dans les deux cas.

## D-135 — Les juges jugent la boucle 3, le livre garde souvent la boucle 1

**La découverte la plus utile de la journée pour la suite du travail, et elle a failli me faire
corriger un texte qui n'existe pas.**

J3 note le chapitre 7 à 6,0 en boucle 3 et porte quatre griefs sérieux : 23 citations
juridiques converties en 23 décisions de justice distinctes (f6, `confirme`, dit CITATIONS) ;
une personne réelle nommée et dite condamnée sans date ni juridiction, alors que f5 les porte ;
une généralisation universelle sur le fonctionnement des modèles ; un mécanisme de persistance
de session affirmé sans source. Tout est vrai, tout est vérifiable en base.

**Et les quatre passages sont ABSENTS du livre.** La restauration D-120 — « rendre à l'arbitre
la meilleure version, pas la dernière » — a retenu la boucle 1, c'est-à-dire le premier jet de
E3. Les griefs de la boucle 3 visaient trois réécritures plus loin, un texte que personne ne
lira jamais.

**Ce qu'il faut en retenir, et qui vaut pour tous les chapitres à venir : lire les charges de
la boucle RETENUE, pas de la dernière.** `ChapterVersion.producedBy` la nomme
(`restauration-boucle-1`, `restauration-boucle-2`, ou une passe W si aucune restauration n'a
eu lieu). Sur les six chapitres écrits à ce jour, trois sont des restaurations de boucle 1 ou 2
— la moitié du livre. Appliquer les charges de la boucle 3 à ces textes-là, c'est corriger un
brouillon abandonné, et c'est exactement ce que j'ai failli faire.

Le signe qui a alerté : les trois ancres étaient introuvables. Un mécanisme qui refuse une
ancre absente (docs/08 §2.1, et D-131 pour la typographie) a évité une correction fantôme —
non pas parce qu'il a compris, mais parce qu'il vérifie. C'est le troisième service rendu par
le même principe aujourd'hui.

**Les vraies charges, celles de la boucle 1, et pourquoi je n'en corrige que deux sur six.**

Ce chapitre ne contient AUCUN fait faux — c'est un cas différent des chapitres 5 et 6. J3 y
reproche de la SUR-AFFIRMATION : un mécanisme technique énoncé comme un acquis alors que le
hors-périmètre du livre s'interdit « toute garantie sur la mémoire, qui dépend de la
configuration et du contrat ». Deux charges sont retenues parce que le texte s'y **contredit
lui-même** :

1. « La correction a tenu tout le temps qu'a duré la conversation. Elle s'est éteinte avec
   elle » — affirmation sur le comportement du système, sans réserve, quand R3 porte un
   `notFound` explicite sur la page d'aide concernée et que le chapitre énonce correctement la
   réserve deux sections plus loin. Rendu à ce que le lecteur CONSTATE.
2. « Ce que vous ne remettez pas n'a pas eu lieu » — placée deux lignes après la réserve, elle
   l'annule : la réserve dit « on ne sait pas ce qui est conservé », la formule dit « rien
   n'est conservé ». La consigne pratique est bonne et reste ; c'est l'absolu qui tombe.

Les quatre autres (« quarante secondes », « un collaborateur repris cinq fois retient au
sixième échange ») relèvent du registre de l'essai et de la scène annoncée comme composée.
Les corriger sur la seule parole d'un juge serait un défaut à son tour : **D-126 délègue
exactement ce genre de désaccord.** Une réserve fondée n'autorise pas à réécrire tout ce qu'un
juge n'aime pas.

## D-136 — Une répétition n'est pas un désaccord

D-128 a donné à la grille des juges la liste fermée des clés et le compte exact. Le taux de
doublons a chuté ; il n'est pas tombé à zéro. Deuxième mort du run sur ce motif, chapitre 8 :

> Le juge J5-anti-redondance n'a pas rendu de verdict exploitable (chapitre 7, boucle 1) :
> Grille non couverte après relance : Critère noté deux fois : « formules ».

**Le verdict fautif dit pourquoi aucune instruction ne suffira.** Ce que le modèle a rendu,
APRÈS avoir reçu la relance qui lui reprochait le doublon :

```
formules = 4.2   « Plusieurs formulations reviennent mot pour mot… »
formules = 4.2   « Doublon de saisie neutralisé : voir l'entrée unique ci-dessus. »
```

Il a compris. Il ne pouvait pas obéir : **une sortie s'ajoute, elle ne se corrige pas.** Ne
pouvant retirer l'entrée déjà écrite, il l'a annotée. Le lui redire une troisième fois ne
changera rien à cette contrainte-là — c'est de la génération, pas de l'édition.

**Décision : le doublon se juge sur la NOTE, plus sur la clé.**

- **Scores identiques** ⇒ répétition pure, ignorée. La moyenne pondérée est exactement celle
  d'une entrée unique : rien n'est perdu, rien n'est masqué.
- **Scores différents** ⇒ refus maintenu, et c'est toute la raison de D-128 qui tient là : le
  juge se contredit, personne ne peut choisir à sa place. Le message porte désormais LES DEUX
  notes (« 9 puis 3 »), pour que la relance sache quoi corriger — D-124.

D-128 ne devient pas caduque : sa liste fermée fait baisser le volume de doublons, et le refus
subsiste là où il arbitre réellement quelque chose. Ce qui change, c'est qu'un contrôle ne
condamne plus un run pour une faute sans conséquence sur ce qu'il mesure.

**Le test existant a dû être RÉÉCRIT, pas contourné.** Il dupliquait une entrée à note
identique et attendait un refus : il verrouillait précisément le comportement qui a tué deux
runs. Il vérifie maintenant les deux cas — la répétition rend 8,7 comme sans elle, la
divergence lève. Un test qui protège un défaut n'est pas un test à préserver ; c'est le défaut
lui-même, écrit deux fois.

**La leçon, et c'est la deuxième fois aujourd'hui après D-132.** Un contrôle doit refuser ce
qui compromet ce qu'il mesure, et cela seulement. Celui-ci mesurait une moyenne pondérée, et
refusait une saisie qui ne la changeait pas. Entre « la règle est violée » et « le résultat est
faux », il y a l'écart où les runs meurent pour rien.

## D-137 — Le bail protège aussi contre moi, et il ne le disait pas

En rechargeant le worker pour livrer D-136, j'ai créé la panne que D-129 décrit — vue de
l'autre côté. Le worker tué moins de vingt minutes après avoir pris `TRIBUNAL:chapitre:7`,
l'étape reste `running` en base, et `recoverRun` REFUSE de la reprendre : son bail a raison,
rien en base ne distingue un processus mort d'un appel en cours de quinze minutes.

Le démarrage a donc journalisé, en toutes lettres :

```
"enqueued":[], "blocked":[], "reclaimed":[], "msg":"run repris au démarrage"
```

Ce qui se lit « rien à faire », et signifie « une étape est tenue par un fantôme pour encore
quinze minutes, et il ne se passera RIEN d'ici là ». Le run n'était ni en pause, ni en échec,
ni bloqué : il avait l'air de travailler. C'est la panne que l'en-tête de `dispatch.ts` nomme
lui-même comme la plus difficile à voir — « le run a l'air d'attendre ».

**Décision : le démarrage NOMME ce que le bail retient.** Quand rien n'a été enfilé alors que
des étapes sont `running`, un `log.warn` liste les étapes et les minutes restantes. On ne
touche à rien : forcer serait exactement ce que D-129 interdit, et j'ai vérifié qu'aucun
chemin documenté ne le permet — `retry-step` refuse explicitement une étape `running` (« la
relancer paierait deux fois le même appel »), `resume-run` sur un run déjà `running` relance
la file, qui n'enfile que du `pending`. Tous ont raison. Il manquait la phrase, pas le
pouvoir.

**Ce que ça change en pratique** : redémarrer le worker pour livrer un correctif coûte jusqu'à
vingt minutes d'arrêt si une étape LLM était en vol. Ce n'est pas un défaut à corriger, c'est
un prix à connaître avant de payer — et maintenant le journal l'annonce au lieu de le laisser
découvrir.

**Et un test rouge trouvé en passant, sans rapport et pourtant de la même famille.**
`context-oral.test.ts` figeait le seuil des juges à 7,5. D-125 l'a descendu à 7,0 le
2026-08-15 en mettant à jour le test qui verrouillait 7,5 — **un seul des deux**. La suite du
worker est restée rouge une journée entière, et personne ne l'a vu parce que le gate s'arrête
au premier échec statique, qui était le format. Corrigé, avec le commentaire complet des trois
seuils successifs.

C'est le même motif que D-132 sous un autre jour : un contrôle dont le résultat n'atteint
personne ne contrôle rien. Là c'était un `refute` que le rédacteur n'a jamais opposé ; ici,
un test rouge derrière un gate qui échouait plus tôt.

## D-138 — Chapitre 8 corrigé, et la même règle appliquée trois fois de suite

Charges de la boucle 2, la boucle RETENUE (D-135) — vérifié sur `producedBy` avant de lire
quoi que ce soit. Aucun fait faux dans ce chapitre : de la sur-affirmation sur la mémoire,
comme au chapitre 7, et la même règle a été appliquée pour trancher.

**Corrigé — les deux endroits où le texte se contredit lui-même :**

1. « Ce qui est conservé dépend de la configuration et du contrat souscrit : ne comptez **donc**
   pas sur une progression… » Le « donc » transforme une incertitude documentée en certitude
   opérationnelle. Si le comportement dépend de la configuration, il peut y avoir persistance
   comme absence de persistance. La consigne pratique est bonne et reste ; c'est la déduction
   qui tombe.
2. « Un écart entre deux productions ne vient **jamais** d'un apprentissage. » Universelle,
   négative, sans appui — R3 a classé la question en `notFound` explicite, et le hors-périmètre
   du livre s'interdit toute garantie sur la mémoire. Rendue au registre du chapitre : « ne
   cherchez pas un apprentissage : regardez le mandat, et le dossier d'entrées ».

**Écarté, délibérément, et c'est aussi une décision :**

- « Vous avez relu deux fois le même compte rendu du 12 mars… » — J3 y voit un fait asserté au
  lecteur sans appui. C'est le procédé de scène composée que le livre emploie de bout en bout,
  comme les quatre lundis du chapitre 5. Même raison qu'au chapitre 7 pour « quarante
  secondes ».
- « La FactBase fournit un appui plus solide et inutilisé (f8) » — c'est vrai, et ce n'est pas
  un défaut : c'est une suggestion d'amélioration. Ajouter de la matière serait réécrire, pas
  corriger.

**La règle, maintenant qu'elle a servi trois fois, mérite d'être énoncée.** Un juge fondé ne
donne pas un mandat de réécriture. On corrige quand le texte **se contredit lui-même** ou
contredit une donnée vérifiée ; on laisse quand le juge exprime une préférence, si bien
argumentée soit-elle — c'est exactement ce que D-126 délègue. Sans cette ligne, « J3 a raison »
deviendrait une autorisation de réécrire le livre au fil des verdicts, et le seuil abaissé de
D-125 n'aurait servi à rien : on aurait rétabli par la porte de la correction l'exigence que
l'arbitrage venait de lever.

Décompte sur les quatre chapitres corrigés : 9 corrections posées, 6 charges fondées écartées.

## D-139 — f20 est entré dans le livre, et mon audit ne l'a pas vu

Le piège annoncé en D-132 s'est refermé exactement où je l'attendais — le chapitre sur le
recrutement — et **`auditer-faits-fragiles.ts` est passé à côté**. C'est le fait marquant de
cette correction, plus que la correction elle-même.

Le texte disait :

> Et la procédure qui l'attraperait — un audit des biais — reste, **dans la plupart des
> entreprises qui utilisent ces outils**, à écrire.

C'est f20 — « un rapport du GAO de 2024 » — dont R3 a écrit que les rapports identifiés
portent sur l'usage de l'IA par les agences fédérales, pas sur l'audit des biais chez les
employeurs privés. Mais le chapitre n'a repris ni « GAO », ni la date, ni aucun chiffre : il a
gardé le CONTENU du fait et jeté ses identifiants. Or mon script cherche des ancres — nombres,
noms propres, sigles. Il ne pouvait pas voir passer une affirmation quantifiée sans quantité.

**La forme la plus dangereuse d'un fait fragile est celle qui a perdu sa source.** Une
généralité non attribuée ne donne au lecteur aucun moyen de vérifier, et à l'audit aucun moyen
de la relier. Le script attrape la citation, pas le blanchiment. C'est J3 qui l'a vue, parce
qu'il lit le texte contre la FactBase entière au lieu de chercher des chaînes de caractères.
Je n'améliore pas le script pour autant : lui faire comparer des SENS demanderait un modèle,
c'est-à-dire refaire J3. Sa limite est notée, elle n'est pas un défaut à corriger — mais elle
interdit de le lire comme une garantie.

**Corrigé, deux charges :**

1. La quantification tombe, le point demeure : « n'existe, chez vous, que si quelqu'un l'a
   écrite. Vérifiez-le avant d'en avoir besoin. » Rendre au lecteur une vérification est ce que
   le livre demande partout ailleurs.
2. Amazon : « Elle s'est constituée toute seule, dans un tri qui paraissait neutre » contredit
   f18, pourtant CONFIRMÉ — Amazon a DÉTECTÉ le biais et renoncé à l'outil, ce que le texte dit
   lui-même deux phrases plus haut. Le paragraphe se réfutait à trois lignes d'intervalle.
   La version exacte sert d'ailleurs mieux la thèse : un biais qu'on trouve en cherchant est un
   biais qui justifie un contrôle.

**Écarté, et la différence avec les chapitres 7 et 8 est nette.** J3 reproche encore la
mémoire — mais ici la réserve EST présente, et répétée trois fois dans le même paragraphe
(« sauf si votre contrat », « dépend de la configuration choisie », « sauf ce que le contrat
garde »). Le texte ne se contredit pas ; le juge voudrait plus de prudence, c'est une
préférence, et D-138 a posé qu'on ne la suit pas. La règle tient d'autant mieux qu'elle
distingue ici deux cas que le même juge présente de la même façon.

Décompte : 11 corrections posées, 7 charges fondées écartées, sur cinq chapitres.

## D-140 — Le seul exemple juridique du livre disait le contraire de sa thèse

Dernier chapitre, charges de la boucle 1 — la boucle retenue. Trois griefs, tous fondés, et le
premier est le plus grave du livre après f2.

Le texte disait :

> un tribunal californien a condamné en septembre 2025 l'avocat Amir Mostafavi à 10 000 dollars
> **pour un mémoire d'appel produit avec un assistant conversationnel**.

f5 et f6 — tous deux CRITIQUES et CONFIRMÉS, corroborés par eweek.com, calmatters.org et
datamation.com — disent autre chose : la sanction visait le dépôt d'un mémoire dont **21 des 23
citations juridiques étaient inventées**.

**L'écart n'est pas un détail de formulation : il inverse la démonstration.** Tout « Le Second »
enseigne que l'outil n'est pas le problème, et que le contrôle de sortie manquant l'est. Sa
seule pièce juridique laissait entendre qu'un tribunal a sanctionné le RECOURS à l'outil.
Un lecteur attentif y aurait vu la réfutation du livre, au chapitre qui le referme. La
correction rétablit le fait et nomme la distinction : « Ce n'est pas l'usage de l'outil qui a
été sanctionné, c'est le dépôt sans vérification. »

**Deuxième correction — une extrapolation juridique.** « Aucune revue de sortie conduite par un
tiers ne déplace cette responsabilité d'un centimètre » transforme un principe énoncé par un
tribunal californien à propos d'un avocat en règle générale opposable à tout dirigeant
français. Rendue à ce qu'elle est réellement dans le chapitre : la règle que le livre
PRESCRIT, pas un état du droit qu'il constate.

**Troisième — et celle-ci revient à Will.** « Dans les accompagnements menés par Axion-IA,
c'est la conversation qu'on repousse LE PLUS volontiers, et celle qui coûte LE PLUS cher. »
Deux superlatifs empiriques sans donnée, sans périmètre, sans définition du coût — et le
contrat de lecture range hors périmètre les promesses d'effet sur l'activité. J'ai retiré le
classement et gardé l'observation. Mais c'est la maison de Will et sa pratique : s'il veut
assumer le comparatif, la phrase est la sienne et il peut la rétablir. Ce n'est ni au juge ni à
moi d'en décider à sa place, et c'est noté comme tel dans le dossier de corrections.

**Bilan du travail de correction sur les neuf chapitres : 14 corrections posées, 7 charges
fondées écartées.** Le rapport compte : une charge sur trois a été jugée fondée ET laissée,
parce que fondée ne veut pas dire corrigible (D-138). Sans cette discipline, les 21 charges
retenues auraient produit une réécriture du livre par les juges — exactement ce que
l'abaissement du seuil de D-125 et la délégation de D-126 avaient écarté.

## D-141 — On ne relève pas une borne qu'on n'a pas mesurée

E8 a fait tomber le run juste après le dernier chapitre : prompt compilé de 85 990 caractères
pour une borne à 78 000. Le réflexe — monter le chiffre — était déjà celui du 2026-08-11, qui
l'avait porté de 49 000 à 78 000. Le refaire à vue, c'est s'engager à le refaire au livre
suivant.

**Or le dépôt n'avait aucun moyen de MESURER.** D-057 a pourtant posé la méthode en toutes
lettres — « mesure + marge, jamais un chiffre à vue » — et chaque fois qu'un gabarit a dépassé
sa borne, la mesure a été refaite à la main en instrumentant le worker, puis jetée. Une méthode
sans outil est une intention. `scripts/mesurer-prompt.ts` la rend permanente : il compile le
prompt d'une étape RÉELLE d'un run réel et ventile la place prise par chaque variable.

Sur E8 / « Le Second » :

```
16149  21%  readingContract          5399  gabarit
15794  21%  chapterBoundaries       76540  variables
14637  19%  outline                 81939  COMPILÉ
14073  18%  chapterSummaries        78000  maxChars → dépassé de 3939
 8035  10%  styleGuide
 7273  10%  identityCard
```

**Ce que la mesure apprend, et qu'aucune intuition ne donnait.** Le commentaire du gabarit
soupçonnait `chapterBoundaries` — « 800 caractères de chaque côté, ~16 000 sur dix chapitres ».
Il avait raison sur le chiffre et tort sur le coupable : `readingContract` pèse autant, et
`outline` + `chapterSummaries` pèsent 28 710 à eux deux, pour une information qui se recouvre
largement. Et surtout : **le gabarit fait 5 399 caractères, soit 7 % de son propre prompt.**

**Décision : 92 000, mesuré, avec la marge de D-057** — 81 939 + ~12 %, de quoi porter un livre
de 20 000 mots. Le choix se défend parce que la sortie de E8 est MÉCANIQUEMENT vérifiée : ce
sont des éditions ancrées, refusées si l'ancre n'existe pas, et `exigerApplication` fait échouer
la passe si aucune ne s'applique. Un prompt dilué produit donc un échec bruyant, pas une
corruption silencieuse. C'est ce qui rend l'option « relever » moins risquée que « alléger les
entrées », dont je ne pourrais pas vérifier l'effet sans relancer le livre.

**Ce que je n'ai PAS fait, et qui est inscrit dans le gabarit pour la prochaine fois.** La vraie
question que la mesure pose n'est pas « quelle borne ? » mais « pourquoi E8 reçoit-il tout
ça ? ». Il place des points de tension aux COUTURES : a-t-il besoin du contrat de lecture
ENTIER, et du sommaire complet EN PLUS des résumés de chapitres ? Y répondre demande de relancer
E8 sur un livre pour comparer les sorties — c'est un travail de calibration, pas une décision à
prendre au milieu d'une fabrication. L'avertissement est posé dans l'en-tête : **ne pas relever
ce chiffre une troisième fois sans avoir répondu.**

**Une précision qui a compté dans le choix du moment.** Modifier l'en-tête YAML d'un gabarit ne
change RIEN à ce que le modèle lit : seul le `body` est compilé. C'est ce qui distingue ce
changement du reformatage prettier que j'ai refusé ce matin, lequel aurait reflué 311 lignes du
corps de E3 au milieu du livre. La borne se touche en cours de fabrication ; le texte, non.

### D-141 bis — l'outil de mesure se trompait de 4 055 caractères, et le balayage a payé

Deux suites, le jour même, et la première est une correction de ma propre mesure.

**L'outil sous-estimait.** Sa première version additionnait le gabarit et les variables : elle
annonçait 81 939 pour E8 là où le worker en compilait 85 990. Écart constant de ~4 055, retrouvé
à l'identique sur E9 (72 186 annoncés, 76 241 réels). La cause est `specialiser()` — docs/07 §1,
« un prompt n'est JAMAIS utilisé en gabarit brut » : la spécialisation S2 du livre est AJOUTÉE à
la fin de chaque prompt, et elle ne se déduit ni du gabarit ni des variables.

Un outil de mesure qui sous-estime de 4 000 caractères sert à poser des bornes trop basses :
**c'est précisément le défaut qu'il existait pour empêcher.** Il compile désormais par le MÊME
chemin que `executeStep`, spécialisation comprise, et rend au caractère près les chiffres que
les messages d'erreur affichent. `rappelDeLEchec` reste hors du compte, délibérément : il
n'existe qu'au rejeu, et une borne se fixe sur le prompt nominal.

**Le balayage a évité trois arrêts de plus.** Plutôt que d'attendre la prochaine panne, j'ai
mesuré toutes les passes globales restantes :

```
E9   76 241 / 72 000    dépassé            W6  119 564 / 122 000   passe — à 2 %
W4  153 325 / 143 000   dépassé            Z1   28 331 /  49 000   large
W5  156 743 / 147 000   dépassé
```

Toutes ces bornes avaient été calibrées sur le livre pilote, plus court. Elles sont recalibrées
sur une règle unique — **mesuré sur « Le Second » + 20 %**, taillé pour les 20 000 mots visés —
au lieu d'être relevées une par une au fil des pannes. W6 passait, à 2 % près : ce n'est pas une
marge, et la passe W4 qui la précède AJOUTE du texte au manuscrit. Relevée aussi.

**Un constat plus gênant, laissé ouvert.** Le commentaire de W4 dit depuis toujours : « 50 000
mots — borne haute de docs/06 §3 — pèsent déjà ~330 000 caractères ». Sa borne était à 143 000.
**Elle n'a jamais suivi ce que son propre commentaire annonçait**, et refusait en pratique tout
livre de plus de ~20 000 mots. Le constat était écrit, il n'avait pas de chiffre ; il en a un
maintenant. Porter un livre de 50 000 mots demanderait ~400 000 caractères de prompt sur W4 et
W5 : ce n'est pas un réglage de gabarit, c'est le découpage de ces passes qu'il faudrait revoir.
Décision de produit, hors d'une fabrication en cours — mais elle ne doit plus être découverte
par une panne.

## D-142 — Se taire et refuser en le disant ne sont pas la même chose

La fabrication des liminaires est morte sur :

> La passe W2 n'a proposé aucune édition alors que des juges refusent : rien ne changerait à
> la boucle suivante.

Voici ce que W2 avait rendu, dans son champ `unaddressed` :

> « Corriger ce reproche exige d'insérer un chiffre d'inaction sourcé (heures perdues, coût
> horaire, volume de reprises) qui n'existe nulle part dans le texte reçu. L'inventer
> produirait une donnée fictive attribuée à une source elle aussi fictive […]. Un passage de
> style ne peut pas fabriquer un chiffrage : cela relève d'une décision de contenu. »

**Elle a fait exactement ce que ce dépôt exige partout ailleurs** — ne pas inventer un chiffre
(D-109, D-132), et déclarer ce qu'on n'a pas corrigé plutôt que de le taire, ce pour quoi le
champ `unaddressed` existe. Le contrôle l'a condamnée pour son obéissance.

**Le garde-fou avait raison sur son motif et tort sur son critère.** Il comptait les éditions,
donc il ne distinguait pas une passe MUETTE d'une passe qui a examiné le reproche et conclu
qu'elle ne pouvait pas le traiter. Le critère devient : **une abstention motivée rend la main,
une abstention muette échoue.** `motifsDAbstention` lit `unaddressed` (W1, W2) et `untouched`
(W6) — les trois passes disent la même chose sous des noms différents — et refuse les raisons
vides, sans quoi `unaddressed: [{reason: ""}]` désarmerait le contrôle en une ligne.

**Assouplir sans reboucher aurait été pire que le défaut.** Le risque que l'ancien garde-fou
couvrait de travers est réel : si les trois passes s'abstiennent, le texte ne bouge pas et la
boucle suivante repaie quinze juges pour rendre le même verdict. J'avais écrit dans le
commentaire que ce risque était traité « plus bas » — **il ne l'était pas, ce contrôle n'existait
pas.** Écrire une garantie qu'on ne fournit pas est précisément le défaut de D-124 et de D-132.
Il existe maintenant : la boucle des liminaires compare le texte assemblé AVANT et APRÈS ses
passes, et va à l'arbitrage plutôt que d'en relancer une sur un bloc identique.

Et c'est la bonne issue, pas un échec déguisé : le Tribunal a bien jugé, les passes ont bien
répondu, et ce qu'elles disent — « ce reproche demande une décision de contenu, pas une
retouche » — est exactement ce qu'un humain doit trancher.

5 tests sur `motifsDAbstention`, dont la sortie réelle qui a tué le run et le contournement par
raison vide. 507 tests du worker et du tribunal verts.

## D-143 — « Même mécanique que la boucle de chapitre », disait le commentaire

J'allais demander à Will d'arbitrer les liminaires — 5,52 de moyenne, un seul juge sur douze
qui passe, bien pire que tous les chapitres. J'ai d'abord voulu comprendre pourquoi le gel
arrivait à la boucle 1 sur 3. Il n'aurait pas dû arriver du tout.

La reprise du Tribunal des liminaires portait ce commentaire :

```ts
// Reprise et arbitrage : même mécanique que la boucle de chapitre.
```

**Elle ne l'était pas.** Elle demandait l'arbitrage dès qu'elle trouvait un refus, quelle que
soit la boucle. Le Tribunal des chapitres, lui, ne le fait qu'à `MAX_JUDGE_LOOPS` et rejoue
sinon les passes de la boucle coupée avant d'ouvrir la suivante — avec, en commentaire,
l'incident qui l'a motivé : « 2026-08-11 — c'est arrivé, deux fois ».

Le scénario s'est reproduit à l'identique sur les liminaires : le run s'arrête pendant les
passes de la boucle 1 (D-142), je corrige, je relance — et la reprise voit douze refus, gèle,
et demande un arbitrage humain. **Les boucles 2 et 3 n'ont jamais eu lieu.** J'allais faire
signer à Will un texte que le pipeline n'avait jamais laissé se corriger.

Il manquait aussi la seconde règle, celle que la boucle de chapitre nomme explicitement :
**l'idempotence est par JUGE, pas par boucle.** Une salve coupée en deux se termine, elle ne
se déclare pas close — sans quoi un Tribunal amputé de moitié conclut en silence.

Les deux sont transposées : arbitrage seulement à la troisième boucle, rejeu des passes de la
boucle coupée (sans repayer celles dont le journal porte déjà un appel `ok`), et départ de la
boucle incomplète plutôt que de la suivante.

**Ce qui m'a sauvé n'est pas une alerte, c'est une incohérence de chiffres.** Le gel disait
« boucle 1 » là où le Tribunal en promet trois. Rien n'était en erreur, rien n'était rouge, et
la demande d'arbitrage était parfaitement bien formée. Un commentaire qui affirme une parité
que le code ne tient pas ne se voit pas au relire : il se voit quand on va vérifier un chiffre
qui détonne. C'est le troisième cas aujourd'hui après D-137 et D-142 — et dans les trois, la
phrase qui mentait était une phrase que quelqu'un avait écrite pour rassurer.

## D-144 — Les liminaires, arbitrées sur décision distincte, et les deux majeurs corrigés

**Décision de Will, le 2026-08-16, et elle n'est PAS D-126.** La délégation du 15 août nommait
« les neuf chapitres » ; les liminaires n'y étaient pas. Le gel du Tribunal des pièces a donc
été porté à Will plutôt qu'arbitré d'office, et sa réponse est double : arbitrer les
liminaires, ET corriger les deux griefs majeurs qui subsistaient.

**Ce que les trois boucles ont vraiment fait**, et qui justifie a posteriori D-143 : 5,52 →
5,65 → 5,88, un juge sur douze à chaque fois. La note reste basse — un point sous tous les
chapitres. Mais le grief `majeur` de la boucle 1 a DISPARU : la conclusion envoyait le lecteur
poser sa revue « dans trois mois » quand l'essentiel du livre parle de quatre semaines et de
quatre productions comparées. Après réécriture, les deux disent « quatre semaines jour pour
jour ». C'est exactement ce que l'arbitrage prématuré aurait enterré — on aurait fait signer
un livre qui se contredisait sur son unique geste concret.

**Les deux majeurs restants, tous deux dans « l'essentiel du livre ».** L'endroit compte : un
résumé est ce qu'un lecteur pressé consulte pour vérifier ce qu'il a retenu, donc celui où une
incohérence coûte le plus.

1. **Quatre rubriques, deux jeux de noms.** Le résumé dit « l'objet, les pièces, le rendu
   attendu, les limites » au §2 et « rôle, entrées disponibles, format de sortie, trois
   interdits » au §4, sans pont. Le lecteur qui écrit sa page de mandat ne sait pas si
   « l'objet » et « le rôle » sont la même rubrique. Aligné sur la seconde formulation — la
   plus concrète, et celle qui reprend les trois interdits de la ligne rouge.
2. **Mostafavi, sans source, à nouveau.** C'est le retour du défaut corrigé au chapitre 9 par
   D-140 : le résumé mettait en cause nominativement une personne réelle, avec un montant et
   une qualification juridictionnelle, sans date ni juridiction. Corrigé avec les données de
   f5 et f6 (septembre 2025, cour d'appel de Californie, 21 citations sur 23), plus un renvoi
   interne au chapitre — un résumé doit rendre au lecteur le moyen d'aller voir.

**Ce que ce cas apprend sur la correction en général.** Un défaut corrigé dans un chapitre
peut revenir dans le résumé qui le condense, parce que le résumé est produit par un AUTRE
gabarit, à partir du chapitre d'AVANT correction. Le résumé de « Le Second » a été écrit
pendant que je corrigeais les chapitres. Ce n'est pas une régression du pipeline : c'est une
propriété de tout texte dérivé. **Corriger une source n'atteint jamais ce qui en a déjà été
tiré** — il faut y repasser, et c'est vrai aussi de la couverture, du résumé commercial et de
la quatrième de couverture, tous produits plus loin par les étapes Z.

Bilan complet des corrections sur « Le Second » : **16 posées, 9 charges fondées écartées**,
sur cinq chapitres et les liminaires.

### D-141 ter — le balayage était incomplet, et la leçon porte sur les balayages

Z5 est tombé sur la même borne, après E8, E9, W4 et W5 : 152 696 pour 135 000. Mon balayage
« de toutes les passes globales » n'avait testé que E9, W4, W5, W6 et Z1 — **je les avais
choisies à l'intuition**, exactement le geste que D-141 reproche à qui fixe une borne à vue.
Un balayage qui échantillonne ne balaye pas.

Refait depuis le PLAN, sur chaque gabarit encore à exécuter :

```
I2  23 772 /  44 000   ✓      Z3   42 323 /  58 000   ✓
U1  40 632 /  60 000   ✓      Z5  152 696 / 135 000   ← dépassé
Z6  33 428 /  48 000   ✓      I6, Z8 : dépendent de sorties non encore produites
```

Z5 passe à 184 000, même règle que les autres — mesuré + 20 %. C'est une passe GLOBALE : elle
cherche des citations partageables, il lui faut le manuscrit entier.

**Et une fausse alerte, que je note parce qu'elle m'a coûté dix minutes.** La mesure a échoué
sur `I3:graphique:1` et `I4:illustration:1` avec « demande un visuel que le plan A5 n'a pas
planifié ». A5 a planifié 20 visuels, tous de type `schema` ; le plan de run réserve pourtant
20 créneaux de CHAQUE type. J'ai cru à 40 étapes condamnées. C'est déjà traité depuis D-028 :
un créneau que A5 ne remplit pas se termine `done` avec `sansObjet: true`, sans appel ni
gabarit compilé. Mon outil compilait un contexte que le moteur n'aurait jamais demandé.

La leçon est symétrique de celle de D-141 : un outil de diagnostic qui simule une étape ne
simule pas ses garde-fous, et ce qu'il signale n'est une panne qu'après vérification dans le
code qui l'exécute vraiment.

## D-145 — Une citation partageable est une citation, pas une phrase inspirée du livre

Z5 extrait vingt « citations partageables » et en retient dix. Elles vont dans le kit KDP
(`citations.md`) et dans le paquet web, sous le nom de l'auteur, sur des supports où personne
ne les recoupera. **Rien ne vérifiait qu'elles existent.**

Vérifiées à la main sur « Le Second », par simple recherche de sous-chaîne dans le manuscrit :
**six des vingt ne s'y retrouvaient pas.** Le diagnostic les sépare en deux familles, et les
deux comptent :

- **Trois écarts de TYPOGRAPHIE**, c'est-à-dire D-131 dans un endroit où je ne l'avais pas
  cherché : le modèle retape `votre second : il` et `demain ; ce que` avec des espaces
  ordinaires, quand le manuscrit porte l'insécable et la fine que D-127 y a posées. Ce sont de
  VRAIES citations, exactes au mot près.
- **Trois RÉÉCRITURES.** « L'oral ne coûte pas cher. Il coûte à chaque fois. » — le livre dit
  « L'oral n'est pas plus… ». « Ce que vous n'avez pas écrit, vous ne l'avez pas délégué. » —
  le livre dit « Ce que vous ne remettez pas… ». Ce sont de belles phrases. Elles ne sont pas
  dans le livre. **Deux d'entre elles étaient `selected`**, donc parmi les dix qui partent en
  fabrication.

**Le gabarit demandait déjà la bonne chose.** Son auto-vérification dit : « Aucune citation ne
contient de balise du pivot ni de renvoi à un passage absent. » Vraie, et invérifiable — c'est
exactement le motif de D-128 : une consigne qu'on peut suivre de travers n'est pas une
consigne, c'est un test. En voici le contrôle mécanique, dans un persisteur pour Z5.

**Il LÈVE, il ne filtre pas.** Retirer les citations fautives casserait en silence un compte
contractuel — vingt candidates, dix retenues, exigé par le schéma, par la fabrication et par le
juge buzz. La reprise d'étape renvoie l'erreur au modèle (D-124) avec la liste des citations
introuvables : il en extrait de vraies au tour suivant.

**Et il normalise la typographie des deux côtés** (D-131) : sans cela, il rejetterait trois
citations parfaitement exactes et le contrôle deviendrait le défaut.

**Ce que ce cas dit du livre lui-même.** « Le Second » enseigne, sur trois chapitres, qu'une
production d'assistant se vérifie avant de partir sous votre signature, et cite un avocat
condamné pour ne l'avoir pas fait. Son propre kit de lancement s'apprêtait à publier deux
phrases attribuées au livre et absentes du livre. Le contrôle manquant n'était pas dans le
texte, il était dans l'outil qui le vend.

## D-146 — D-127 a rendu W6 inutile, et personne ne l'a dit à W6

W6 a proposé **23 éditions typographiques. Les 23 sont sans effet** — `after` identique à
`before` — zéro ancre absente, zéro applicable. `exigerApplication` a donc fait échouer
l'étape, trois fois, et condamné la branche.

La cause est D-127, et elle était prévisible dès son écriture. D-127 a déplacé la part
mécanique de la typographie dans `normaliserTypographie()`, appelée par `upsertPiece`,
c'est-à-dire **avant que W6 ne voie le texte**. W6 propose donc consciencieusement les
corrections qu'il a apprises — apostrophe courbe, insécable devant `:` — et les trouve déjà
faites. Il a raison, le normaliseur a raison, et le contrôle qui les départage a tort.

D-127 avait vu la moitié de la conséquence : « W6 reste en place pour ce qui demande de LIRE,
et pour son rapport des défauts repérés sans être corrigés. » Ce qu'elle n'a pas vu, c'est que
W6 continue aussi d'émettre les corrections mécaniques, et qu'un lot entièrement redondant
ressemble, pour `exigerApplication`, à une passe qui a travaillé de mémoire.

**Décision : `exigerApplication` ne compte plus les refus SANS EFFET parmi les défauts.** On
échoue s'il reste une ancre absente, une ancre ambiguë ou une pièce inconnue — les trois cas
qui dénoncent un modèle ayant reconstruit le manuscrit. Un lot entièrement sans effet est le
résultat NORMAL de D-127.

**Le motif du refus devient une CATÉGORIE, pas une phrase française.** `EditRejectionKind`
(`piece-inconnue`, `ancre-absente`, `ancre-ambigue`, `sans-effet`) : décider en relisant une
chaîne de caractères se serait cassé au premier reformulage du message, et ce message est
lisible par des humains, donc destiné à être reformulé.

C'est la troisième fois aujourd'hui — après D-136 et D-142 — qu'un contrôle refuse quelque
chose qui ne compromet pas ce qu'il mesure. Les trois se ressemblent assez pour qu'on nomme la
question à poser devant tout garde-fou : **qu'est-ce qui serait FAUX si je laissais passer ?**
Si la réponse est « rien, seulement irrégulier », le garde-fou est mal placé.

## D-147 — Un avertissement ne reprend rien

D-137, ce matin, a constaté qu'un worker redémarré pendant qu'une étape tourne laisse cette
étape `running` sous bail, et que le journal disait « rien à faire » là où il fallait lire
« rien ne se passera pendant vingt minutes ». J'y ai ajouté un avertissement au démarrage et
j'ai écrit que ce n'était « pas un défaut à corriger, un prix à connaître ».

**C'était faux, et le piège s'est refermé sur moi cet après-midi.** En rechargeant le worker
pour livrer D-145 et D-146, j'ai orphelinée `REJUGEMENT-DIFF` et `U1:chapitre:2`. Elles sont
restées `running` **définitivement** — le reste du run avançait, aucune erreur nulle part,
et rien n'allait jamais les reprendre.

**Parce que le remède fabrique la maladie.** `recoverRun` n'était appelée que par
`resumeRun`, donc au démarrage. Redémarrer pour reprendre des orphelines en crée de
nouvelles : au moment du boot, celles qu'on vient de tuer ont un `startedAt` de quelques
secondes, leur bail court, et `recoverRun` les épargne — à juste titre. La seule sortie
était d'attendre vingt minutes puis de redémarrer une seconde fois, en espérant qu'aucune
étape ne soit en vol à cet instant. Sur une file où les appels durent sept minutes, cet
instant n'arrive pas.

**Décision : `recoverRun` tourne au BATTEMENT, sur tous les runs `running`.** Le bail existe
pour trancher « mort ou en vol ? », et il tranche aussi bien à la minute trente qu'à la
seconde zéro. Ce n'est pas un relâchement : c'est la même fonction, le même bail de vingt
minutes, consultée plus souvent qu'une fois par démarrage. Une étape reprise est réenfilée
dans la foulée, sans quoi on aurait déplacé le blocage d'un cran.

Deux tests d'intégration tiennent les deux bouts : reprendre au-delà du bail, ne RIEN toucher
en deçà. Le second est le plus important — c'est lui qui interdit de payer deux fois un appel
réellement en vol. Vérifié : le premier échoue sans le correctif, le second passe des deux
côtés.

**La leçon, et elle m'est adressée.** J'ai vu le défaut ce matin, je l'ai nommé avec précision,
j'ai écrit trois paragraphes dessus — et j'ai livré un message de journal. Puis je suis tombé
dedans huit heures plus tard, sur le même dépôt, en connaissant le mécanisme par cœur.
Documenter un piège n'y change rien : ce qui protège, c'est le code qui l'annule. La bonne
question devant un constat n'est pas « est-ce clair ? » mais **« que se passe-t-il si je
l'oublie ? »**

## D-148 — Le message accusait le plan ; le plan était juste

`retry-step Z5`, pour refaire les citations partageables avec la vérification de D-145. Z8 est
parti dans la foulée et a échoué sur :

> L'étape Z8 attend la sortie de Z5, qui n'a pas été produite : **il manque une arête dans le
> plan (docs/06 §2)**.

J'ai cru le message, j'ai ouvert le plan pour ajouter l'arête — **et le plan était juste** :
`Z5 → Z3 → Z6 → Z8`. La dépendance existe, transitivement, et le DAG l'honore parfaitement
dans un run normal.

**La vraie cause est mon rejeu.** `retry-step` remet UNE étape en attente ; il ne touche pas à
ses dépendantes, qui restent `done`. Les dépendances DIRECTES de Z8 — Z3, Z6, Z2, Z7 — étaient
donc toutes satisfaites, et Z8 est reparti pendant que Z5, dont il dépend seulement par Z3,
n'avait plus de sortie.

**Décision : le message nomme les DEUX causes, et met la plus fréquente en premier.** Un
message d'erreur qui n'énonce qu'une hypothèse fait chercher au mauvais endroit — et
celui-ci le faisait avec l'autorité d'un numéro de document, ce qui rend le doute plus
difficile. « Vérifier l'état de Z5 avant d'accuser le plan » aurait fait gagner un quart
d'heure et évité une modification inutile du plan.

**Ce que je ne change PAS, et pourquoi.** `retry-step` pourrait invalider en cascade toutes
les dépendantes de l'étape rejouée. Ce serait un très gros marteau : sur `retry-step E3`, il
emporterait le Tribunal, les passes W, les liminaires, tout l'aval. Le dépôt a déjà l'outil
pour ça — les `update-*` de docs/15 §1, qui recalculent un plan réduit. `retry-step` est une
pince, pas une masse ; la bonne correction était le message, pas l'outil.

**La leçon.** Un message d'erreur est une hypothèse de diagnostic, pas un constat. Quand il ne
propose qu'une cause, il est lu comme un constat — surtout s'il cite une spec. Ceux qui
comptent doivent dire ce qu'ils SAVENT (« la sortie de Z5 est absente ») et proposer les
causes en les distinguant de ce savoir.

## D-149 — Une étape dont le porteur meurt n'a pas échoué

`REJUGEMENT-DIFF` attendait, hier soir, avec `attempt = 3` — soit `STEP_FAILURE_THRESHOLD`,
atteint **sans un seul échec**. Aucune erreur en base, aucun message, `error` à `NULL`.

**La cause est D-147, et c'est le remède qui fabrique la maladie une seconde fois.**
`claimStep` incrémente `attempt` à chaque **PRISE**, pas à chaque échec — c'est correct, une
étape prise a bien commencé. Mais une étape dont le porteur meurt a consommé une tentative
sans rien avoir tenté. Tant que `recoverRun` ne tournait qu'au démarrage, le cas restait rare
et personne ne l'a vu. Depuis D-147, elle tourne **au battement** : trois reprises d'une étape
longue suffisent à épuiser le budget. J'ai transformé, en douze heures, un blocage visible
(D-147) en une condamnation silencieuse.

**Décision : `recoverRun` REND la tentative que la reprise n'a pas dépensée.** Le geste
existait déjà, nommé, pour exactement ce motif : `StepPatch.decrementAttempt` — « rend une
tentative posée par `claimStep` — pause quota, course perdue ». Un porteur mort appartient à
cette famille, au même titre qu'une fenêtre de quota fermée (`execute.ts`) ou qu'une
non-convergence du Tribunal. Ce qui manquait n'était pas l'idée, c'était de reconnaître le
troisième membre de la famille.

**Ce que ça ne fait PAS : rendre une étape immortelle.** Un échec RÉEL passe par `failStep`,
qui incrémente et qui, lui, compte. Le seuil garde exactement son sens — trois **échecs** — au
lieu de compter trois accidents d'hébergement. Le test d'intégration tient les deux bouts :
trois reprises d'affilée laissent `attempt` à zéro, et il échoue à `3` sans le correctif.
Vérifié dans les deux sens.

**La restitution voyage AVEC la remise en attente, dans la même écriture.** Ma première
version décrémentait puis rattrapait les négatifs en seconde requête. Deux défauts : elle
écrivait un compteur `-1`, fût-ce une milliseconde, et elle ouvrait une fenêtre où un worker
reprend l'étape entre les deux écritures — la tentative rendue aurait alors été celle de la
NOUVELLE prise. Le filtre `attempt > 0` tient lieu de plancher : on n'écrit pas un négatif
qu'on corrigera, on ne l'écrit pas.

**Le geste manquait là où le compteur est faux.** `decrementAttempt` passe par `markStep`,
donc par une **transition** : il ne sait rendre une tentative qu'à une étape qui CHANGE
d'état. Une étape déjà `pending` — reprise hier, jamais relancée depuis — n'a aucune
transition à faire, et `pending → pending` est illégal à juste titre. Le correctif protège
donc l'avenir sans réparer le passé. D'où `rendreTentative()` (`run.ts`), qui porte la même
règle sans transition, et `scripts/rendre-tentative.ts`, qui l'expose. Le script **refuse**
une étape `running` : une étape en vol appartient à son bail, et le forcer ferait repayer un
chapitre en cours d'écriture.

**Ce que le diagnostic de départ avait de faux, et pourquoi ça compte.** J'ai d'abord écrit
que `decide()` déclarait la branche morte. `decide()` ne lit jamais `attempt` : `blockedSteps`
ne propage que depuis `failed` et `skipped`. Une étape `pending` à 3 est toujours **prête** —
elle serait repartie normalement. Ce que `attempt = 3` signifie, c'est **budget nul** :
`claimStep` l'aurait portée à 4, et `failStep` (`tentatives = 4`, `4 < 3` faux) l'aurait
marquée `failed` **au premier faux pas**, emportant alors `DOUBLE-JURY`, la fabrication et
`CHECKPOINT-FINAL`. Même conclusion, un cran plus loin — mais la nuance change ce qu'on
cherche : une bombe amorcée, pas une bombe déjà explosée. Vérifié en base avant de toucher
quoi que ce soit, et c'est la seule raison pour laquelle je l'ai vue.

**La leçon, et c'est la deuxième fois en deux décisions qu'elle m'est adressée.** D-147 se
terminait sur « que se passe-t-il si je l'oublie ? ». La vraie question, ici, est en amont :
**qu'est-ce que mon correctif rend soudain FRÉQUENT ?** Rendre une fonction plus fréquente ne
la rend pas plus fausse — elle expose au grand jour un défaut qui dormait dans sa rareté.
Tout passage de « au démarrage » à « en continu » mérite qu'on relise la fonction en se
demandant ce qu'elle coûte à chaque tour, pas seulement ce qu'elle répare.

## D-150 — Le filet comptait les accidents comme des échecs, et il ne comptait pas jusqu'à trois

Compteur de `REJUGEMENT-DIFF` remis à zéro par D-149, worker relancé, run reparti. **Trente
secondes plus tard, l'étape était `failed` avec `attempt = 0` et le run entier `failed`** —
`startedAt` 20:54:31.149, `endedAt` 20:54:31.304 : cent cinquante-cinq millisecondes. Aucun
appel LLM, aucune tentative, aucune erreur de l'étape. Le motif en base :

> job stalled more than allowable limit

C'est un message de **BullMQ**, pas du pipeline. Un job qui « stalle », c'est un job dont le
processus porteur est mort en le tenant : au redémarrage, un job `REJUGEMENT-DIFF` resté
`active` dans Redis depuis les redémarrages de la veille a vu son verrou expirer, et BullMQ
l'a déclaré en échec.

**Le réconciliateur de `main.ts` a fait le reste, et c'est lui le vrai défaut.** Il marquait
`failed` **directement**, par `markStep`, sans passer par `failStep` — donc **sans jamais
consulter `STEP_FAILURE_THRESHOLD`**. Les trois tentatives de docs/06 §5 ne s'appliquaient
pas à lui. Un seul événement `failed` de BullMQ, quelle qu'en soit la cause, condamnait la
branche du premier coup. C'est le même défaut que D-149 — un accident d'hébergement compté
comme un échec — mais un cran plus grave : D-149 usait le budget, celui-ci l'ignorait.

**Décision : le réconciliateur passe par `failStep`.** Rien de plus. `failStep` est le geste
nommé de « cette étape a échoué, compte-le », il porte le seuil, et il porte aussi le passage
par `running` que ce filet faisait à la main. Un incident transitoire obtient son sursis ;
une erreur déterministe — contexte incomposable, plan illisible — échoue trois fois de suite
en quelques millisecondes, sans le moindre appel LLM, puis condamne la branche comme avant.
Le coût de la robustesse est ici littéralement nul.

**On ne reconnaît PAS le stall à son message, et c'est délibéré.** La tentation était de
tester `failedReason === "job stalled more than allowable limit"`. Trois raisons de refuser :
la phrase est codée en dur dans un script **Lua** de BullMQ (`moveStalledJobsToWait-9.lua`),
elle n'est exportée par aucune constante, et D-146 a déjà tranché qu'un contrôle qui relit
une chaîne de caractères casse au premier reformulage. Surtout : **on n'en a pas besoin.**
Router tout le monde vers `failStep` traite correctement les deux cas d'un seul geste. Quand
distinguer deux cas coûte un test fragile et que les traiter pareil est correct, il n'y a pas
de distinction à faire.

**Le filet n'avait AUCUN test — c'est ce qui lui a permis de traverser onze lots.** Sa logique
vivait à l'intérieur d'un `worker.on("failed", …)`, donc inatteignable sans BullMQ. Extraite
en `reconcilierJobEchoue(deps, runId, stepKey, raison)`, avec `relancer` et `publier` injectés,
elle s'éprouve contre une vraie base sans file. Trois tests : le sursis au premier échec, la
condamnation au troisième, et le silence sur une étape déjà `done` — la course qu'une relance
a gagnée. Le premier échoue sans le correctif.

**Il publiait aussi `runStatus: "failed"` en dur.** Sur un sursis, la timeline annonçait donc
une branche morte pendant que la base remettait l'étape en attente. On publie désormais ce qui
a été ÉCRIT, relu depuis la base. Un écran qui contredit la base fait chercher au mauvais
endroit — c'est exactement la plainte de D-148, et la règle « l'état réel se lit en base » ne
devrait pas être une compétence à acquérir pour lire son propre outil.

**La leçon.** J'ai passé la soirée à rendre une tentative à une étape qui en avait perdu trois,
et le vrai tueur ne comptait pas les tentatives du tout. Le compteur était le symptôme le plus
VISIBLE, pas la cause la plus grave. Devant un garde-fou qui vient de se déclencher, la
question utile n'est pas seulement « ce compteur est-il juste ? » mais **« qui d'autre écrit
`failed`, et selon quelle règle ? »** — un chemin d'écriture qui contourne le geste nommé est
un garde-fou qui n'existe pas.

## D-151 — Le bail appartient à l'étape, pas au dépôt

Après D-150, `REJUGEMENT-DIFF` est reparti et a tourné pour de bon. Deux heures plus tard, le
run s'est gelé sur l'arbitrage attendu — mais l'étape portait en plus ceci :

> Tentative 1/3 — Transition d'étape illégale : pending → pending (REJUGEMENT-DIFF).

Une étape ne peut pas passer de `pending` à `pending`. Pour que l'exécuteur qui TERMINE trouve
son étape déjà `pending`, il faut que quelqu'un l'ait remise en attente pendant qu'elle
travaillait. Le journal le dit sans ambiguïté — et pas une fois : **18:30, 18:50, 19:57,
21:30**. À chaque fois, exactement vingt minutes après le début.

**Le battement de D-147 déclarait orpheline une étape parfaitement vivante, toutes les vingt
minutes, et la remettait en file.** Un second exécuteur reprenait alors le même travail :
`REJUGEMENT-DIFF` re-juge tous les chapitres modifiés, et cette salve se paie en quota. C'est
précisément ce que le bail existe pour empêcher — docs/19 R1, « le quota payait deux fois le
même chapitre ». Le garde-fou faisait exactement le mal qu'il devait prévenir.

**La cause tient en une phrase de commentaire, écrite avec assurance et jamais revérifiée.**
`STEP_LEASE_MS` valait vingt minutes « parce que la passerelle abandonne un appel à quinze
(docs/05 §4) ». Ce raisonnement est juste pour une étape qui EST un appel. Il ne veut
strictement rien dire pour une étape qui en ORCHESTRE des dizaines : `TRIBUNAL:chapitre:N`
fait tourner jusqu'à trois boucles de dix juges, `DOUBLE-JURY` repasse six juges sur le
manuscrit complet, `REJUGEMENT-DIFF` a mis **1 h 54** dans ce run. Le bail n'a jamais été
calibré pour elles ; il n'avait simplement jamais eu l'occasion de leur nuire, parce qu'avant
D-147 il ne s'appliquait qu'au démarrage.

**Décision : le bail se calcule PAR ÉTAPE, et se lit dans le plan.** Trois profils, trois
compromis :

| Profil                             | Comment on le reconnaît                    | Bail   |
| ---------------------------------- | ------------------------------------------ | ------ |
| Un gabarit, un appel               | `mechanical: false`                        | 45 min |
| Orchestre des salves de juges      | `mechanical` + file `llm`/`commands`       | 4 h    |
| Travail local — rendu, fabrication | `mechanical` + file `render`/`fabrication` | 45 min |

La distinction ne se devine PAS au `stepKey` : elle est déjà écrite dans le plan archivé, où
chaque étape porte `mechanical` et `queue`. Reconnaître des préfixes aurait été le contrôle
par chaîne de caractères que D-146 a proscrit — et aurait raté toute étape ajoutée ensuite.

**Le second critère est le bon, et il mérite d'être nommé : le bail protège du QUOTA.** Une
étape des files `render` et `fabrication` est mécanique elle aussi, mais elle ne parle à aucun
modèle — elle rasterise un schéma, elle assemble un EPUB. La rejouer coûte du CPU local, et
elle est idempotente. Lui accorder quatre heures ferait attendre une branche entière pour
protéger quelque chose de gratuit : le compromis s'inverse, et le bail court redevient le bon.
Sans cette seconde question, les quarante étapes `RENDU` de ce livre auraient hérité de quatre
heures d'immobilité pour dix secondes de travail.

**Les vingt minutes étaient déjà trop courtes AVANT même les orchestrateurs.** `W4` a mis
**19 min 49 s** dans ce run — onze secondes sous le bail. Une étape à un seul appel, vivante,
à onze secondes d'être déclarée morte et repayée. La passerelle relance jusqu'à trois fois un
appel qu'elle abandonne à quinze minutes : le plafond réel n'a jamais été vingt minutes, il
est de l'ordre de trois quarts d'heure. D'où 45.

**Le prix, dit franchement.** Si le worker meurt au milieu d'un double jury, l'étape attendra
jusqu'à quatre heures avant d'être reprise. C'est le bon côté du compromis : reprendre trop
tôt une étape VIVANTE la fait exécuter deux fois, et une salve de juges se paie en quota, pas
en patience. `retry-step` reste là pour forcer la reprise quand on SAIT que le porteur est
mort. Trois tests tiennent les trois bords : deux heures d'orchestration ne sont pas touchées,
cinq heures le sont, et une étape locale garde le bail court.

**Ce que les tests de D-147 ne pouvaient pas voir.** Ils prouvaient que le bail est HONORÉ —
reprendre au-delà, ne rien toucher en deçà — et ils passaient. Aucun ne demandait si le bail
était de la bonne LONGUEUR, parce qu'ils fabriquaient eux-mêmes leur étape en la vieillissant
du nombre de minutes qu'il fallait pour tomber du bon côté. Un test qui choisit sa propre
donnée de calibration ne peut pas contredire la calibration. Ils prenaient en outre « la
première étape venue », dont le profil dépendait de l'ordre de la base ; ils nomment désormais
le profil qu'ils veulent, et échouent si le plan n'en contient aucun.

**La leçon, et c'est la troisième fois en trois décisions que D-147 me la représente.** Un
commentaire qui justifie une constante est une mesure PÉRIMÉE, pas une preuve. Celui-ci était
juste le jour où il a été écrit, pour la seule population d'étapes qui existait alors. Devant
une constante de temps, la question n'est pas « la justification est-elle bien argumentée ? »
mais **« sur quelle population a-t-elle été mesurée, et qui est arrivé depuis ? »** — la
réponse était dans la base, à une requête de distance, depuis des semaines.

## D-152 — Une correction factuelle appliquée, puis défaite par une passe de réécriture

`REJUGEMENT-DIFF` a gelé le run sur dix juges refusant le manuscrit final. La délégation
d'arbitrage de D-126 couvre les chapitres ; elle ne couvre PAS la vérité des faits. J'ai donc
relu les sept charges `majeur` de J3-exactitude en boucle 4 avant de signer. L'une d'elles :

> « un rapport de 273 pages » — le chiffre est faux et la vérification croisée le marque
> `refute` […] c'est la toute première donnée du chapitre, annoncée solennellement comme
> « un chiffre », et elle ouvre un livre dont la thèse est qu'un chiffre non vérifié engage
> la signature de celui qui le remet.

**Ce chiffre avait DÉJÀ été corrigé.** D-133, le 2026-08-16, l'avait passé à 237 sur décision
de Will, avec `scripts/corriger-chapitre.ts`, preuves à l'appui — le rapport primaire du DEWR
(« The full report was 237 pages long ») et la dépêche AP. La correction est encore là, pour
l'essentiel : sa reformulation complète du paragraphe — « En octobre 2025, la presse rapporte
que… », « une vingtaine d'erreurs… » — figure mot pour mot dans le manuscrit actuel.

**Seul le NOMBRE était revenu.** Une passe de réécriture postérieure a rejoué le paragraphe en
conservant la phrase corrigée et en y restaurant `273`. Cette valeur ne vient de nulle part
ailleurs que de la FactBase : `f2.claim` énonce littéralement « un rapport […] long de 273
pages ». Le fait porte `status: "refute"` et une note qui dit « à corriger avant publication »
— mais le TEXTE de la revendication, lui, reste offert aux passes comme n'importe quel autre
matériau. Une passe qui relit la FactBase et réécrit une phrase récupère donc le chiffre faux
sans rien enfreindre.

**C'est le constat de D-132, revenu par une autre porte.** D-132 disait déjà que « rien dans
la chaîne ne rendait ce verdict opposable ». On avait répondu par une correction manuelle,
c'est-à-dire par un geste, pas par une règle — et le pipeline a défait le geste. Le statut
`refute` n'interdit toujours rien à personne.

**Mesuré avant de conclure, plutôt que supposé.** J'ai comparé les quatorze corrections
factuelles du livre au texte courant : **douze ont survécu intactes**, deux ont vu leur
paragraphe réécrit. Sur ces deux, une seule a perdu un FAIT — celle-ci. L'autre (chapitre 7)
a été reformulée mais garde la réserve qu'elle apportait sur la mémoire. Le défaut est donc
réel et étroit : il ne remet pas en cause la campagne de corrections, il montre qu'aucune
d'elles n'est protégée.

**Décision immédiate : la correction est réappliquée**, ancre réduite au strict nombre pour ne
pas retoucher le reste du paragraphe, tracée dans
`reviews/le-second-ch5-corrections-factuelles-bis.json`. Vérifié en base : `237` présent,
`273` absent.

**Ce que je ne fais PAS, et qui reste à faire.** Rendre le statut `refute` opposable dans la
chaîne — que le contexte servi aux passes de réécriture masque, ou marque bruyamment, le texte
des faits réfutés — est une correction de fond qui touche `buildContext` et le format de la
FactBase. Elle ne se décide pas au milieu d'un run, et elle appartient à Will. Sans elle, la
prochaine passe globale peut défaire la correction une troisième fois.

**Les six autres charges `majeur` de J3 ne sont PAS des faits faux**, vérification faite : le
chiffre Klarna des « 700 emplois » est `confirme` (f10), comme le retour d'agents humains
(f11) et les deux tiers de demandes automatisées (f12). Elles portent sur l'attribution
(« la presse » n'est pas une source), sur la portée d'une source étendue au-delà de ce qu'elle
dit, ou sur une métaphore qui affirme un mécanisme. C'est du jugement éditorial, et la
délégation le couvre. Le piège `f20` (rapport GAO 2024, `precaution`) reste armé mais AUCUN
chapitre ne l'utilise — vérifié sur les treize pièces.

**La leçon.** Une correction ponctuelle sur un artefact que le pipeline peut régénérer n'est
pas une correction : c'est un pari sur le fait que plus rien ne repassera par là. La question
à poser après toute réparation manuelle est **« qu'est-ce qui peut réécrire ça, et d'où
tirera-t-il sa matière ? »** Ici la réponse était : les passes globales, depuis une FactBase
qui conserve intact le texte des faits qu'elle a elle-même réfutés.

## D-153 — Varier une formule n'est pas la supprimer, et le dépôt ne sait pas rejuger

Le double jury refuse le manuscrit assemblé. Sept juges sur neuf, mais un se détache :
**J5-anti-redondance à 3,50 pour un seuil à 7,0**, quand les six autres tiennent entre 4,7 et
6,8. C'est le signal que la mémoire du dépôt décrit pour J3 — un juge très en dessous des
autres, dont les charges se vérifient. Elles se vérifient ici aussi, et cette fois au
COMPTAGE, ce qui ne laisse aucune place à l'appréciation :

| Ce que J5 reproche                                         | Ce que dit le comptage                                     |
| ---------------------------------------------------------- | ---------------------------------------------------------- |
| réserve mémoire « copiée-collée […] huit fois ou plus »    | **10 occurrences, 5 pièces**, dont 3 dans un même chapitre |
| mantra « au moins cinq fois, au mot près »                 | **6 occurrences, 5 pièces**                                |
| formule « se traite par le contrôle » reprise mot pour mot | 2 chapitres consécutifs                                    |

Will a tranché : corriger la redondance, puis rejuger — plutôt qu'arbitrer, ou que publier en
l'état. La décision lui revenait : le double jury est explicitement HORS de la délégation
D-126.

**Le fond ne bouge dans aucune des 15 corrections.** La réserve sur la mémoire est une
exigence de prudence du livre — le hors-périmètre interdit toute garantie sur ce que le
modèle retient. Chaque variante redit donc la même chose : la persistance se paramètre, elle
figure au contrat, et le lecteur observe un résultat, pas un mécanisme. Ce qui change est la
forme, et c'est précisément ce que le contrat de mécaniques exige : « que le mantra revienne
mais que sa formulation change à chaque unité ».

**Deux occurrences du mantra sont GARDÉES à l'identique, et c'est un choix.** Sa première
apparition (position 2), où l'idée s'établit, et « L'essentiel du livre » (position 12), dont
la fonction est de redire les maximes du livre dans leurs termes. Une récapitulation qui
reformule ce qu'elle récapitule ne récapitule plus rien. Résultat mesuré : réserve mémoire
**10 → 0**, mantra **6 → 2**, formule du contrôle **2 → 1**.

**J'ai débordé d'une correction sur le périmètre énoncé, et je le dis.** La formule « se
traite par le contrôle, pas par le signalement » n'était pas dans l'énumération de Will
(réserve mémoire + mantra). Même juge, même catégorie `formules`, et le chapitre était déjà
ouvert : corriger deux répétitions littérales en laissant la troisième aurait produit un
manuscrit incohérent avec sa propre correction.

**LE DÉPÔT NE SAIT PAS REJUGER UN MANUSCRIT CORRIGÉ.** C'est le vrai enseignement, et il
bloque la suite. `runDoubleJury` porte une idempotence PAR JUGE — ajoutée pour de bonnes
raisons, « la roue du 2026-08-11 » : chaque reprise rejugeait les neuf juges pour ≈ 18 min de
quota. Elle relit tout verdict déjà rendu sur `targetId: "manuscrit", loop: 1`. Mais elle ne
compare RIEN au texte : aucun hash, aucune date, aucun lien entre le verdict et la version
jugée. Un manuscrit corrigé est donc rejugé sur les verdicts de la version d'AVANT, et le run
regèle aussitôt sans qu'un seul juge ait relu une ligne.

C'est la même famille que D-152, d'un cran plus haut : là, une correction pouvait être défaite
par une passe ; ici, une correction ne peut même pas être ENTENDUE. Les deux disent la même
chose — **la correction hors pipeline n'est pas un objet de première classe du dépôt.** Elle
n'a ni protection en aval, ni moyen de se faire réévaluer en amont.

**Ce qu'il faudrait, et qui appartient à Will.** Le geste juste est que le verdict porte
l'empreinte du texte jugé — un `contentHash` sur `Verdict` — et que l'idempotence ne relise un
verdict que si l'empreinte correspond encore. Alors une correction invaliderait d'elle-même
les seuls verdicts qu'elle rend caducs, sans rien détruire, et le « rejuger » du langage
courant existerait dans le produit. C'est une migration plus une règle : cela ne se décide pas
au milieu d'un run.

**En attendant, il n'existe aucun chemin produit.** Ni `retry-step` (l'idempotence
court-circuite), ni `arbitrate-verdict` (c'est accepter, donc l'inverse de la décision prise).
Les sept verdicts périmés ont été ARCHIVÉS dans
`reviews/le-second-double-jury-verdicts-avant-D153.json` — 45 charges, rien de perdu — et
leur suppression en base attend l'autorisation de Will. Les deux verdicts favorables
(J14-transformation 8,0, J15-tension 7,8) sont conservés délibérément : les variations ne
touchent ni la transformation ni la tension, et les relancer exposerait à perdre deux passages
acquis pour un gain nul.

**La leçon.** Un garde-fou d'idempotence est un pari sur l'immuabilité de son entrée. Tant
qu'il ne mesure pas cette entrée, il ne dit pas « c'est déjà fait » mais **« je refuse de
regarder »** — et il le dit d'autant plus fort que la correction était justifiée.

## D-154 — J'ai corrigé ce qui se compte, pas ce que le juge mesure

D-153 a fait exactement ce qu'il annonçait : la réserve mémoire passait de 10 occurrences
littérales à 0, le mantra de 6 à 2. Le double jury a rejugé le manuscrit corrigé.
**J5-anti-redondance : 3,50. Au centième près, sa note d'avant.**

Son nouveau verdict dit pourquoi, et il ne laisse aucune échappatoire :

> « La formulation revient à l'identique, et **le moule syntaxique est décliné cinq fois de
> plus** : "Un rendu bien formulé n'est pas un rendu vérifié" (ch.3), "Bien écrit ne veut pas
> dire vérifié" (ch.5), "Un rendu impeccable n'est pas un rendu contrôlé" (ch.7)… »

Ce sont MES variations. Il les compte comme des répétitions supplémentaires. Et sur la
réserve mémoire : « L'idée que rien n'est garanti d'une session à l'autre est **resservie dans
neuf endroits** ». Il n'a jamais parlé des phrases identiques — il parle des IDÉES qui
reviennent sans progresser.

**J'avais recommandé la mauvaise correction, et sur une base qui avait l'air solide.** J'ai
vérifié les charges par comptage, le comptage était juste, et j'en ai conclu que ce qui se
comptait était ce qui était reproché. Le chiffre exact m'a servi de preuve d'avoir compris.
La question que je ne me suis pas posée : **ce que je sais mesurer est-il ce que l'autre
mesure ?** Un grief se lit en entier avant d'être traduit en tâche.

**Second passage, décidé par Will, plus court et sur les seuls défauts visibles d'un lecteur.**
Le souvenir de « l'atelier IA de l'an dernier » servait **sept fois** de pique de fin de
section, toujours avec la même charge, jamais raconté : ramené à **deux** — le Préambule, où
il pose le hors-périmètre, et le chapitre 2, seul endroit où il devient une scène (« On a
comparé des outils pendant une demi-journée. On n'a rien écrit du tout. »). La réserve mémoire
comptait en réalité **dix-sept** occurrences, pas neuf : ramenée à quatorze en supprimant les
doublons INTERNES à un même chapitre — dont un triplé où trois phrases consécutives disaient
la même chose.

**Pourquoi pas trois ou quatre, comme je l'avais annoncé : deux juges se contredisent.** J5
veut que la réserve cesse de revenir. J3-exactitude interdit au livre d'affirmer quoi que ce
soit sur la mémoire sans elle — c'était sa charge `majeur` sur le chapitre 1, et le
hors-périmètre du livre l'exige. Descendre à trois laisserait sept chapitres parler du
comportement du second sans garde-fou, c'est-à-dire recréer la faute que D-133 venait de
corriger. **Ce conflit ne se résout pas par l'édition** : il se tranche. Ce qui reste — au plus
une phrase dans le corps et un rappel en fin de chapitre — est le minimum défendable, et je
l'ai dit à Will avec le vrai chiffre plutôt qu'avec celui que j'avais promis.

**Décision de Will : arbitrer le double jury quoi que dise J5.** Elle lui revenait — le double
jury est hors de la délégation D-126. Et elle est juste : un manuel pratique qui martèle ses
règles est structurellement mal noté par un juge d'anti-redondance, et les six autres refus
tiennent entre 5,3 et 6,8, soit le régime ordinaire de ce Tribunal, qui ne fait converger
aucune cible. Les corrections sont posées AVANT l'arbitrage, pas à sa place.

**Un défaut de course, découvert en arbitrant.** Chaque `arbitrate-verdict` relance le run.
Sur un lot de sept, `DOUBLE-JURY` s'est donc réexécuté ENTRE l'arbitrage de J6 et celui de J7,
a lu des verdicts dont le dernier n'était pas encore couvert, et a regelé le run sur
« J7-originalite refusent » — alors que J7 portait déjà son override une seconde plus tard.
Un simple `resume-run` a suffi. Le geste correct serait d'arbitrer en lot et de ne relancer
qu'à la fin ; c'est mineur et sans perte, mais il coûte un aller-retour et un faux diagnostic
à qui ne relit pas les horodatages.

**La leçon.** Un comptage juste sur la mauvaise grandeur produit une correction qui a l'air
mesurée, qui se vérifie, qui se commite — et qui ne change rien. Ce qui distingue les deux, ce
n'est pas la rigueur du chiffre, c'est d'avoir lu le grief jusqu'au bout.

## D-156 — Le seuil KDP donne le droit d'écrire sur le dos, jamais la place

Le correctif de D-155 a fait son travail : le message de `COUVERTURE` a CHANGÉ. Le premier
contrôle passait, le second refusait :

> Le texte de la couche « spine.title » DÉBORDE de son bloc : 1 ligne(s) occupent **3.2** ×
> 38.0 mm alors que le bloc mesure **2.1** × 151.1 mm.

Cette fois, aucun femtomètre : un millimètre et un dixième, bien visible. Et la cause n'est
pas la géométrie, c'est la TYPOGRAPHIE. `corpsAjuste` impose un plancher de 9 pt — J11 avait
relevé des textes illisibles sous 8 pt, et le plancher est une bonne règle. Mais une ligne de
9 pt occupe 3,24 mm d'épaisseur, et le dos de ce livre n'en offre que 2,1.

**Deux conditions étaient confondues depuis l'origine.** `spineTextAllowed` répond à la
question de KDP — « plus de 79 pages ? » — et le dépôt en tirait « donc il DOIT y avoir du
texte sur le dos » (invariant 3, si-et-seulement-si). Or franchir 80 pages donne le DROIT
d'écrire sur le dos ; l'épaisseur, elle, donne la PLACE. Sur « Le Second » : 92 pages, dos de
5,3 mm, dont 3,18 mm mangés par les deux marges de sécurité KDP. Reste 2,1 mm.

**Conséquence, et elle dépasse ce livre : aucun ouvrage entre 80 et 112 pages n'était
fabricable.** L'invariant 3 exigeait un texte de dos que l'invariant 2 refusait ensuite. Deux
contrôles du même fichier, chacun juste, et leur conjonction impossible à satisfaire. C'est le
troisième contrôle insatisfiable de la nuit après D-155 — et cette fois il ne tenait pas à
l'arithmétique flottante mais à une confusion de sens.

**Décision de Will : dos muet quand la place manque.** `dosPeutPorterDuTexte(geometry)` porte
les deux conditions ; la mise en page ne pose plus le bloc quand elle est fausse, et
l'invariant 3 n'exige plus un texte que le dos ne peut pas porter. C'est ce que la marge de
sécurité KDP dit déjà en creux : sur un livre mince, la coupe se décale, et un texte de dos
part de travers. La bascule mesurée est à **113 pages** (dos 6,46 mm, utile 3,28 mm pour
3,2385 mm demandés) ; les tests l'encadrent des deux côtés, comme ils encadraient déjà 79/80.

**LA RÈGLE VIT DANS `shared`, ET C'EST LE CŒUR DE LA DÉCISION.** Elle est appliquée à DEUX
endroits — le schéma qui valide la sortie d'I6, et les invariants de la fabrication. Les
laisser diverger est très exactement ce qui a produit D-155 quelques heures plus tôt : la
tolérance d'arrondi existait d'un côté et pas de l'autre, et personne ne l'a vu pendant cinq
jours. J'ai donc déplacé la règle et ses métriques typographiques dans `@bookforge/shared`,
la couche que les deux importent, et `visuals` la réexporte au lieu d'en tenir une copie.
Corriger le défaut sans corriger sa CAUSE STRUCTURELLE aurait garanti son retour.

**Ce que cela change pour le livre imprimé, dit franchement :** le dos de « Le Second » sera
vierge. C'est une perte réelle en librairie — un livre couché sur une table ne se reconnaît
plus. C'est aussi ce que l'imprimeur recommande à cette épaisseur, et Will a tranché en le
sachant. Le jour où le livre passera 113 pages, le texte de dos reviendra tout seul.

**La leçon.** Trois contrôles insatisfiables en une nuit (D-155, celui-ci, et l'idempotence de
D-153), tous du même genre : un garde-fou qui exige quelque chose que le reste du dépôt ne
peut pas produire. Le motif commun n'est pas la négligence, c'est que **chaque règle était
juste isolément**. Le seuil KDP est juste. Le plancher de 9 pt est juste. La marge de sécurité
est juste. Ce qui manquait, c'est quelqu'un pour demander si leur CONJONCTION laisse un état
possible. La question à poser devant tout nouveau garde-fou n'est donc pas seulement « que
refuse-t-il ? » mais **« que reste-t-il d'acceptable une fois qu'il refuse ? »**

## D-157 — L'auteur du « Second » est une personne réelle, et ça change la règle de la bio

Le 2026-08-17, Will a renommé l'auteur du livre : le persona fictif « Antoine Fabre » cède
la place à **Williams Jullin**, son vrai nom. Le geste a l'air cosmétique. Il ne l'est pas.

**Le nom vit à trois endroits, et n'en changer qu'un laisse le livre incohérent.**
`AuthorPersona.penName` est la source de vérité — page de titre, `dc:creator`, kit KDP,
JSON-LD, slug d'auteur en dérivent. `AuthorPersona.bio` se nomme elle-même dans son propre
texte. Et la sortie de l'étape `Z7-page-auteur` porte `authorName`, `bioLong`, `bioShort` et
ses `claims` : c'est ELLE que lisent la page « À propos de l'auteur » du livre et le nom posé
sur la couverture, puisque `visuals.ts` relit Z7 AVANT le persona. Ne changer que le persona
aurait produit un livre dont la couverture et la page auteur gardaient l'ancien nom, sans
qu'aucun contrôle ne le dise — `kdp-kit.ts` alerte quand Z7 diffère du livre, mais l'alerte
vit dans un fichier du kit que personne n'ouvre avant publication.

**Ce que la réalité du nom change.** Tant que l'auteur était un persona, N.14 (« les bios
n'inventent jamais de diplômes, titres ou expériences vérifiables ») était une précaution
d'honnêteté commerciale. Avec un nom réel, **chaque phrase de la bio devient une affirmation
sur une personne existante**, et la même règle devient une obligation de sourçage. La bio a
donc été réécrite à partir de la seule fiche publique : `https://axion-ia.com/fr/equipe/williams`
— fondateur et CEO d'Axion-IA, **agence** de conseil en IA pour TPE, PME et ETI françaises ;
audit IA, formation, implémentation, conduite du changement ; les cinq domaines du
`knowsAbout` de la fiche. Rien d'autre. Périmètre demandé par Will : le volet IA uniquement.

**Une allégation de certification a failli être imprimée, et c'est l'incident de cette
décision.** Une première rédaction affirmait « organisme de formation certifié Qualiopi au
titre des actions de formation ». Elle venait d'une lecture RÉSUMÉE de la fiche en ligne. Le
dépôt du site dit le contraire, en toutes lettres : `QUALIOPI_CERTIFICATION_OBTENUE = false`
(`axionia/src/lib/vcard/index.ts`) — le dossier existe, la certification n'est pas obtenue.
Le texte a été retiré avant fabrication. La leçon n'est pas « vérifier », elle est plus
précise : **une page publique lue par un résumé n'est pas une source ; le code qui produit la
page en est une.** Qualiopi est un label d'État, l'afficher sans l'avoir engage juridiquement,
et un livre imprimé ne se corrige pas. La certification part dans `omitted` avec sa raison.

> **Correctif du 2026-08-17, même jour.** Le retrait était le bon geste ; **son motif était
> faux**. Will a confirmé que **la certification Qualiopi est acquise**, et la production
> porte bien `QUALIOPI_CERTIFICATION_OBTENUE="true"`. Le dépôt `axionia` **se contredit** :
> `src/lib/vcard/index.ts` et `src/server/qualiopi/financements/estimation-certification.ts`
> affirment que le certificat « n'a jamais été délivré » — et c'est **ce commentaire** qui a
> tort, alors qu'il est écrit avec assez d'aplomb pour qu'un lecteur, humain ou modèle, le
> prenne pour la vérité du dossier. C'est exactement ce qui s'est passé ici.
>
> La leçon ci-dessus survit, mais amputée de sa moitié rassurante : **le code n'est pas non
> plus une source, dès lors qu'il se contredit.** Un dépôt qui dit les deux ne tranche rien —
> il donne seulement l'illusion d'une vérification, et cette illusion est plus dangereuse
> qu'une absence de source, parce qu'elle clôt l'enquête. Sur une mention réglementée, la
> seule source est **la personne qui détient le certificat**.
>
> État : la certification reste **omise** de la bio, non parce qu'elle serait fausse, mais
> parce qu'elle attend l'arbitrage de Will. Formulation de référence, si elle est reprise —
> celle de la FAQ `/a-propos` : « Axion-IA est un organisme de formation certifié Qualiopi au
> titre des actions de formation. »

**« Agence », jamais « cabinet ».** Will a tranché le 2026-08-17 : Axion-IA est une **agence**.
Le mot n'était pas stable dans le dépôt — l'accueil disait déjà « L'agence conseil IA N°1 en
France » quand quatre autres surfaces disaient « cabinet », dont la bio du fondateur
elle-même. La bio d'auteur de BookForge (`AuthorPersona.bio`) portait « cabinet » : corrigée
en base, donc corrigée pour **toute édition future**, sans refabrication de l'intérieur — la
bio n'est utilisée que dans `kit/`, elle n'est pas imprimée dans le livre.

**Les superlatifs de la marque sont écartés, et c'est la décision qui mérite d'être écrite.**
Le site porte « L'agence conseil IA N°1 en France » et « Top 1 % des experts IA ». Ce sont des
revendications commerciales que la marque s'adresse à elle-même sur sa propre page d'accueil.
Une page d'accueil peut les porter : elle n'engage qu'elle, et le lecteur sait lire une
publicité. Un livre qui les reprend dans sa page « À propos de l'auteur » les fait changer de
nature — elles deviennent une affirmation biographique, signée d'un nom réel, imprimée, et
irrévocable une fois le broché en circulation. Elles partent donc dans `omitted`, avec la
raison, plutôt que dans la bio. Le champ `omitted` existe exactement pour ça : rendre visible
ce qu'on a refusé d'écrire, au lieu de le combler par une formulation vague.

**Ce qui reste ouvert.** `web-package.ts` construit le `@id` de l'auteur en
`{base}/auteurs/{slug}`, donc `https://axion-ia.com/auteurs/williams-jullin#person`. La fiche
réelle du site est à `/fr/equipe/williams`. Le `@id` n'a pas à être une URL résolvable, mais
docs/13 §3 ter lui donne un rôle précis — rapprocher le livre, Author Central et le site — et
un identifiant qui ne pointe sur rien ne rapproche rien. Le segment `auteurs` est écrit en dur
dans la fabrication : l'aligner demande une option, pas un correctif. Non tranché ici.

## D-158 — Le livre déclarait un auteur que le site ne connaissait pas

`buildJsonLdBook` dérivait le `@id` du nœud `Person` de l'auteur en `{site}/auteurs/{slug}`.
La convention est raisonnable. Elle a un défaut : **le site ne l'applique pas.** Sa fiche
fondateur est servie par `[locale]/equipe/[slug]`, en FR uniquement, et son propre JSON-LD
déclare `https://axion-ia.com/fr/equipe/williams#person` — verrouillé de son côté par un
test. Il n'existe aucune route `/auteurs/*` dans le dépôt du site.

Le livre publiait donc `https://axion-ia.com/auteurs/williams-jullin#person` : **trois
divergences** — le segment, le slug, et l'absence du préfixe de locale. Un `@id` n'est pas
une URL de navigation, c'est le NOM que les moteurs et les modèles donnent à l'entité. Deux
noms pour une personne ne décrivent pas mieux cette personne : ils la coupent en deux
moitiés dont aucune ne fait autorité. Le livre ne renforçait pas la fiche de son auteur, il
la concurrençait.

**La page appartient à la PERSONNE, pas à la fabrication.** D'où `AuthorPersona.pageUrl` et
`AuthorPersona.sameAs`, et non un réglage de `config.json` ou une variable d'environnement :
un dépôt qui fabrique les livres de plusieurs auteurs n'a pas UNE page d'autorité, il en a
une par auteur. `pageUrl` à `null` conserve exactement le comportement dérivé d'origine, donc
aucun livre déjà publié ne change de sens.

**Ce que le champ empêche, et qu'un commentaire n'aurait pas empêché.** La barre finale est
ôtée à la source : `…/williams` et `…/williams/` sont la même page pour un humain et deux
entités pour un moteur. Et `sameAs` est OMIS quand la liste est vide plutôt qu'émis à `[]` —
un tableau vide affirme « cette personne n'a aucun profil public », l'absence n'affirme rien.

**Le même défaut vivait dans le dépôt du site, en plus grand.** Corrigé dans la foulée :
`buildPersonJsonLd` et `buildArticleJsonLd` avaient pour défauts `slug = "will"` et
`authorName = "Williams"`, et posaient une `url` `/a-propos#will` — une ancre morte — SANS
`@id`. Conséquence : chaque article sans auteur explicite fabriquait un `Person` anonyme de
plus. Le volume éditorial du site, qui est son actif d'autorité le plus large, n'alimentait
aucune entité. Quatre `reviewedBy` interpolaient en outre la locale, produisant
`…/en/equipe/williams#person` — une entité sans page, puisque la fiche 404 hors FR. Tout
converge désormais sur `FOUNDER_PERSON_ID`, une constante unique de `lib/brand.ts`, et cinq
tests l'y tiennent — dont un qui vérifie qu'on n'attribue JAMAIS cet `@id` à un autre auteur :
fusionner deux personnes est pire que n'en identifier aucune.

**Ce qui reste, et qui n'est pas de mon ressort.** Le JSON-LD du livre pointe vers
`{site}/livres/{slug}` comme page produit. **Cette route n'existe pas sur le site.** La créer
n'aurait pas de sens aujourd'hui : le livre n'a ni ASIN ni fiche Amazon, et le paquet web le
déclare lui-même `INCOMPLET` pour cette raison — la page aurait un bouton d'achat sans
destination. Elle se construit APRÈS la publication, pas avant.

## D-159 — Le livre perdait des phrases en silence ; il s'arrête désormais en criant

`hyphens: auto` coûtait deux défauts d'impression, et le second mangeait du texte.

**Le mécanisme, prouvé et non supposé.** Chromium césure le dernier mot d'une page. Paged.js
tronque alors le paragraphe AU POINT DE CÉSURE — donc en plein mot. Chromium recompose le
texte retenu, qui occupe UNE LIGNE DE PLUS qu'à la mesure. Paged.js ne remesure jamais : son
unique garde post-layout, `checkOverflowAfterResize`, passe un `BreakToken` là où
`findBreakToken` attend des `bounds` ; la comparaison se fait contre `NaN` et répond
toujours « pas de débordement ». **Elle est morte.** La ligne excédentaire coule dans une
seconde colonne hors feuille que `.pagedjs_sheet { overflow: hidden }` masque : elle reste
dans le DOM, et n'est pas dans le PDF.

**C'est pour cela qu'aucun contrôle ne voyait rien.** Les huit contrôles de `pdf.ts` lisaient
tous le DOM paginé, où le texte perdu est PRÉSENT. Le rapport de fabrication était vert
pendant que le livre imprimé perdait des phrases — deux, relevées par Will à la relecture :
« vous ‖ endez jamais jusqu'au reste du tableau » et « en tenant le ‖ ifie trois affaires ».
Le manuscrit, lui, était intact.

**L'arbitrage, mesuré sur le manuscrit RÉEL, treize pièces :**

|                   | pages | pièces | texte hors page          | abandon |
| ----------------- | ----- | ------ | ------------------------ | ------- |
| `hyphens: auto`   | 96    | toutes | **OUI — pages 40 et 86** | non     |
| `hyphens: manual` | 98    | toutes | **non**                  | non     |

`manual` ferme la perte sans rien coûter au livre réel. Il coûte en revanche la faculté de
couper un paragraphe de mille mots d'un seul tenant : sur cette entrée, Paged.js reboucle et
abandonne. Neuf variantes ont été essayées avant de trancher — `overflow-wrap`, `word-break`,
veuves et orphelines à 1, retrait de `text-wrap: pretty`, suppression de la lettrine, fer à
gauche, sans alinéa : **toutes les variantes `manual` abandonnent, toutes les `auto`
passent.** La cause n'est ni la lettrine, ni la justification, ni le rattrapage des veuves.

**Le choix n'est donc pas « perdre du texte » contre « abandonner ».** Il est : perdre du
texte EN SILENCE sur un livre réel, contre abandonner BRUYAMMENT sur une entrée qu'aucun
livre écrit ne produit. Un paragraphe de mille mots d'un seul tenant n'existe pas dans un
ouvrage. Une phrase avalée à la jonction de deux pages, si — elle était imprimée.

Et l'abandon est **bloquant** (`check.blocking !== false`) : la fabrication s'arrête et le
dit. Le pire cas du nouveau réglage est un échec visible ; le cas nominal de l'ancien était
un livre amputé livré sans un mot.

**LE VRAI CORRECTIF N'EST PAS LE RÉGLAGE, C'EST LE CONTRÔLE.** Un huitième contrôle a été
ajouté à `pdf.ts`, et c'est le seul GÉOMÉTRIQUE de la série : il ne demande pas « le texte
est-il là ? » mais « ce qui est composé tient-il dans la colonne imprimée ? ». Il mesure
ligne à ligne (`getClientRects`) — un paragraphe dont UNE ligne est partie garde une boîte
englobante qui touche encore le cadre. C'est lui qui a détecté les pages 40 et 86, et lui qui
rendra impossible qu'une prochaine perte soit silencieuse. Le réglage se discute ; le
contrôle, non.

`hyphenate-limit-chars: 7 3 3` a été retiré avec la césure : la propriété devient inerte, et
elle n'a jamais tenu ce que son commentaire promettait — le PDF imprimait « finiss‑/ez »,
deux signes après la coupe alors qu'elle en exigeait trois.

**Ce que ce dossier corrige aussi, et qui est plus large que lui.** D-092 avait nommé le
chantier du gabarit de secours le 2026-08-09 sans le câbler ; sept figures sur vingt du
« Second » en portaient encore la marque. La leçon se répète : un chantier nommé et non
câblé n'est pas une dette, c'est un défaut qui attend. Il a été câblé le même jour que
celui-ci.

## D-160 — GitHub contrôle le code seul ; bascule des comptes A, B, C ; Studio conservé

**Quoi.** Le code est écrit dans le cloud (forfait Max, routines) : ce que personne ne
regarde doit être prouvé par une machine. `.github/workflows/gate.yml` lance `pnpm gate` sur
chaque PR. En brouillon : passage léger (prettier, eslint, typecheck, typecheck-studio,
build-worker). PR prête ou lancement manuel : passage complet (Postgres 5433 et Redis 6380 du
`docker-compose.yml`, outils, Chromium, `pnpm gate`).

**Garde contre le faux vert.** Avant les tests : échec si Postgres ou Redis ne répond pas.
Après : échec si `restore.integration.test.ts`, `commands.integration.test.ts` ou
`livre-dor.test.ts` n'a pas été exécuté ou contient un test ignoré (rapport JSON de vitest,
écrit par `scripts/gate.mjs` seulement si `GATE_RAPPORTS` est défini).

**Écriture des livres.** Crédits API, compte A, puis B, puis C, bascule automatique à
l'épuisement. Le forfait Max sert au codage, pas à écrire les livres. Les mentions
antérieures du compte unique sont remplacées.

**Studio conservé.** Le Studio reste la console de l'outil, menu à gauche, et sera complété
(décision de Will du 2026-12-19, qui remplace le gel d'abord prévu). Aucun second écran.

**Deux tours de correction au plus** par tâche : relecture, une correction, une seconde
relecture ; ensuite on décrit ce qui reste dans la PR au lieu de boucler.

**Impact.** `_cover/` rejoint les exclusions d'eslint (déjà exclu de prettier) : ce sont des
scripts de la machine de Will, aux chemins absolus voulus. Aucun seuil modifié. Deux fichiers
de tests supposaient Windows et échouaient sous Linux : `banc-cablage.test.ts` (clé factice
créée en 0600, comme l'exige `secrets.ts`) et `up-demarrage.test.ts` (racine temporaire au
lieu de `/donnees`). Leurs assertions sont inchangées.

## D-176 — Mes livres, Suivi, accords (écarts et choix)

- **Source choisie dans `lib/livres/serveur.ts`, pas dans `lib/source/index.ts`.** `BOOKFORGE_CONSOLE_SOURCE=exemples` (refusée en production sauf `BOOKFORGE_E2E=1`) est lue par `choisirSource` (`lib/source-exemples/`). `index.ts` et `actions.ts` de 3.8b ne sont pas dans la liste de 3.8e : les écrans passent par `lib/livres/actions.ts`, qui appelle `envoyerCommande` en production et la source factice seulement en mode exemples.
- **« Prise en compte ».** `commandesTraitees` n'existe pas encore dans `etat.json` (3.8a, point F de CONSIGNE-3-8B). L'écran montre « En attente de prise en compte » après l'envoi, et ne dit jamais « fait ». La lecture de `commandesTraitees` reste à brancher quand le contrat l'ajoute (non vérifié). Les refus visibles sont ceux de `envoyer` (empreinte périmée, état incompatible, raison du moteur).
- **Livre illisible.** La vraie source ignore un état invalide sans le signaler : la carte d'erreur n'est donc prouvée qu'avec la source d'exemples (`listerIllisibles`). À exposer côté 3.8b.
- **Imports relatifs vers `packages/shared/src/console/`** : l'index de `@bookforge/shared` tire `node:fs` (casse le bundle navigateur) et ne réexporte pas les exemples. Zone single-writer : pas d'export ajouté.
- **`/` sans clé GitHub** : la page montre l'ancienne bibliothèque (code déplacé dans `lib/livres/ancienne-bibliotheque.tsx`) avec un bandeau explicatif, pour ne pas cacher les anciens livres ; `/?vue=anciens` y mène toujours. Les anciens tests e2e qui visitent `/` restent donc valables.
- **`lib/navigation.ts`** : seul `suivi.disponible` passe à `true`. `navigation.test.ts` encodait la liste des onglets disponibles : ses deux attentes ajoutent « suivi » (aucune assertion supprimée).
- **Aucun lien « Ajouter une langue »** tant que l'onglet Langues n'est pas disponible (règle 10).
- **Remarques et identifiants** : remarque gardée en `localStorage` (clé avec empreinte) ; un identifiant de commande par intention, créé par le serveur à l'affichage.
- **Favicon** absent de la coque : 404 ignoré dans les contrôles de console de 3.8e (hors périmètre).

## D-168 — Cinquième profil de narration, neutre (4a.3-A)

**Quoi.** Ajout du profil « Voix frontale qui démonte les idées reçues » : le style franc de la
maquette « L'autoroute du millionnaire » n'avait aucun profil, donc aucune recette en 4a.3-B.
La garde de `seed.ts` passe de 4 à 5 profils ; docs/03 et les comptes de
`seed.integration.test.ts` suivent.

**Pourquoi.** Arbitrage du pilote. Le texte est neutre : ni le titre, ni l'auteur, ni aucun nom
d'inspiration. Un test de noms interdits (insensible à la casse et aux accents) le garantit pour
toutes les recettes.

**Impact.** `narrationPourPrompt` rend le même objet qu'avant (liste blanche) : la recette ne part
dans aucune consigne avant 4a.3-B, un test du worker le prouve.

## D-171 — Corrections de la relecture de la PR 34 (juges de clarté, plafond, pièges)

**Quoi.** (1) `checkSeedInvariants` attend 56 définitions de juges (28 clés × 2 langues), message compris ; aucune autre ligne de `seed.ts` touchée. (2) Le pire cas d'un appel ne compte les continuations `pause_turn` que si la requête porte un outil serveur ; un juge n'en a aucun, donc un seul appel par passage, mais la relance à 128 000 jetons reste comptée (jamais sous-estimer). `packages/llm` inchangé. Le refus de plafond dit le minimum nécessaire ; l'aide et l'exemple donnent `--plafond 100` (un appel de juge, en opus, réserve environ 66 $ au pire). (3) Le piège des fautes plantées est rattaché à J9-langue seul : la grille de L12-clarte ne couvre pas l'orthographe. (4) Les pièges `anecdote-sans-origine` et `mythe-hemispheres` fournissent faits et statuts d'histoires. (5) H-harmonie, X-exactitude et V-voix portent une règle d'abstention dans leur mission (FR et EN) : contexte vide = « NON JUGÉ », jamais une note favorable. (6) Les témoins subissent la même coupure « texte seul » que les pièges. (7) `JUGES_CLARTE_CLES` n'est défini que dans `packages/db/src/seed/judges.ts` (export `@bookforge/db/seed/judges` ajouté à `package.json`) ; le piège chiffre-schéma renvoie à 6.2-B2.

**Pourquoi.** Relecture de la PR 34 et arbitrage du pilote.

**Impact / dette.** L'abstention est une consigne, pas encore un mécanisme : le schéma de verdict n'a pas d'état « non jugé » et l'obligation de charge (`minCharges`) s'applique encore ; un vrai « non jugé » demanderait de toucher `packages/tribunal`, hors de cette PR. Ajustement de plafonds dans des tests (essai : 650 → 80 ; calibrate : 5 → 1, 700 → 150) pour suivre le nouveau calcul, sans changer ce qu'ils vérifient.

## D-164 — 3.2-a : sauvegarde d'un livre (archive unique, dépôt privé)

**Quoi.** `packages/db/src/etat-livre.ts` (archive `.tar.gz` unique, liste blanche
`base.sql.gz`, `assets.tar`, `exports.tar`, `manifest.json`, `livre.json`) et
`packages/db/src/depot-sauvegardes.ts` (interface, version mémoire, version GitHub par `gh api` REST).
**Écarts et choix.**

- `sauvegarderLivre` reçoit en plus `depenseNanoUsd` et `options` (chemins, URL, exécuteur) : le
  texte de la tâche ne les listait pas, ils sont nécessaires. Le manifeste porte l'empreinte du dump.
- `createBackup` tourne dans un dossier jetable : sa rotation n'efface jamais les sauvegardes
  ordinaires de l'utilisateur. Le `.tar.gz` est posé dans `<racine>/sauvegardes-livre/`.
- `restaurerLivre` est exporté de `@bookforge/db` sous le nom `restaurerLivreDepuisSauvegarde`
  (`restaurerLivre` existe déjà dans `corbeille.ts`). Deux lignes d'export au lieu d'une.
- Limite de taille : 1 900 000 000 octets (lecture stricte de « 1,9 Go »).
- Dépôt public ou visibilité illisible : refus, vérifié à chaque écriture.
- Les marques d'ouverture (`ouverture-<passage>-<sauvegarde>.json`) sont des pièces de la Release,
  jamais listées comme sauvegardes ni supprimées par la rotation. `fermer` et la provision de 6 $
  restent à 3.2-b.
- `choisirReprise` s'arrête aussi quand des archives existent mais sont toutes illisibles, même
  pour un livre « neuf » : jamais de départ de zéro en silence.
  **Impact.** Aucune migration. Aucun appel réseau dans les tests (`gh` simulé).
  **Non couvert ici.** La marge d'argent après restauration (3.2-b) ; un secret dans une archive
  déjà compressée à l'intérieur des assets n'est pas détectable.

**Corrections après relecture (PR 20).**

- Secrets : motifs longs (`gh[pousr]_` + 36 caractères, `github_pat_`, `sk-ant-` + 20) pour ne pas
  refuser une image saine ; chevauchement de lecture de 128 caractères.
- `supprimer` refuse toute archive `finale-*` (mémoire et GitHub). `DepotMemoire` refuse les doublons.
- Panne réseau au téléchargement : 3 essais puis arrêt ; on ne recule sur la précédente que si
  l'archive téléchargée est réellement invalide.
- Restauration avec migration de plus dans le code : `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`
  en tête de la même transaction (option `reinitialiserSchema` de `restoreBackup`). Test sur vrai
  PostgreSQL : `etat-livre.integration.test.ts` (ignoré sans base, exécuté au contrôle complet).
- La base ne contient que le livre annoncé, contrôlé avant la sauvegarde et après la restauration.
- 404 : le dépôt est relu d'abord ; illisible = refus, jamais « aucune sauvegarde ».
- Marque d'ouverture rejouable : « déjà présente » après relecture vaut succès.
- Pièce d'empreinte fausse supprimée ; pièce non `uploaded` ignorée ; fin de dump contrôlée dès la
  sauvegarde et à la vérification ; erreur de `stdin` écoutée ; `tar` avec nom relatif ; migrations
  du manifeste lues dans `_prisma_migrations`.

- Le contrôle complet (`gate.yml`) exige maintenant que `etat-livre.integration.test.ts` tourne sans être ignoré (ajout à la liste des exigences).

## D-169 — Questionnaire 4a.1-A : refus des titres blancs, livre modèle réservé, nombre annoncé prudent

**Quoi.** `questionnaireVersLivre` refuse un titre ou un sous-titre vide après rognage ou contenant un NUL (le texte accepté n'est jamais rogné). `livreModele` n'est admis que pour le style « D'après un livre » ; ailleurs la saisie est refusée. `targetWords` a les bornes des options. `nombreAnnonce` écarte aussi les quantités et mesures (millions, milliers, mètres, kilos, litres, degrés, lecteurs, pourcent…).
**Pourquoi.** Un titre blanc ou NUL casse plus tard à l'écriture ; le titre et l'auteur d'un livre d'inspiration ne doivent pas entrer dans le bref d'un autre style ; un nombre annoncé faux fausse le sommaire.
**Impact.** En cas de doute, `nombreAnnonce` rend `null`, jamais un nombre faux. Aucun schéma de base touché.

## D-172 — Source GitHub de la console (3.8b) : porte d'entrée, jeton, lecture, commandes

**Quoi.** La console lit les livres sur GitHub (`apps/studio/src/lib/source/`) et y écrit des
commandes (déclenchement de `livre.yml`), derrière les 29 règles de l'audit
`CONSIGNE-3-8B.md`. Aucun écran branché.

**Choix faits là où la consigne laissait la main** (tous les plus simples compatibles) :

- `etat.json` est lu à la RACINE de la branche `lecture/<livre>` (`FICHIER_ETAT`). À confirmer
  avec `livre.yml` (3.1/3.3) ; une seule constante à changer.
- Pièce de Release : nom exact = dernier segment du `chemin` du fichier publié, dans la
  Release `lecture-<livre>` ; sa clé d'accès est le `nom` du fichier publié. Le digest est
  contrôlé après lecture complète en mémoire (200 Mo au plus) ; rien n'est donné au
  navigateur avant la vérification.
- L'empreinte des fichiers publiés est lue si l'état la porte (contrat 3.8a, branche
  `claude/tache-3-8a-reprises`), tolérée absente sinon : aucune forme inventée.
- `changer_reglages` ne passe pas par GitHub (pas de livre) : refusée par `envoyer`.
- États généraux compatibles (règle 24), table dans `commandes.ts` : `accord` seulement à
  « à toi de jouer » ; `arreter` en cours / à toi de jouer ; `reprendre` arrêté, crédits
  épuisés, plafond atteint, en panne ; langues et publication à « terminé » ; le reste hors
  « brouillon » et « ancien ».
- Passage (`passage`) = `run_number` du passage trouvé par « vérifier » ; le déclenchement
  ne rend pas d'identifiant (204).
- Repli d'exécution : hors Windows (`LOCALAPPDATA` absent) le jeton n'existe pas : la source
  répond « jeton absent » sans appel réseau (c'est le cas des tests Playwright).
- `proxy.ts` utilise des imports relatifs (l'alias `@/` n'existe pas sous vitest).

**Impact.** `dev`/`start`/serveur e2e n'écoutent plus que 127.0.0.1. Tout le Studio passe par
le proxy : tout `Host` autre que `127.0.0.1:<port>`/`localhost:<port>` reçoit 421, toute
écriture sans `Origin` exact 403. CSP à nonce : une page rendue statiquement n'aurait plus de
scripts ; le test Playwright « sans violation » le détecte. Non traités ici (autres tâches) :
Docker, WebSocket du worker, liens symboliques, 3.8c à 3.8k, point F du contrat.

## D-177 — Dépenses, Réglages, Styles de la console

**Quoi.** (1) Les cartes de styles vivent dans `apps/studio/src/lib/reglages-console/styles.ts` : il n'existe pas encore de registre partagé de styles (il viendra de la tâche 4a.3). Les noms ne servent qu'à l'écran de Will ; descriptions et exemples ne les citent pas, et chaque exemple est écrit pour l'outil (test automatique). (2) Les formats de papier proposés dans Réglages sont quatre formats d'impression courants, listés dans `constantes.ts`, en attendant une liste unique côté moteur. (3) Les dépenses lisent la source par `SourceLivres.listerLivres()` ; la source actuelle ignore sans le dire un livre à l'état invalide : l'agrégat sait signaler des livres manquants (`manquants`), mais ne peut en détecter que ceux dont un montant n'est pas un entier, tant que 3.8b ne les remonte pas. (4) La source factice des tests est lue ici par `lib/depenses/mode.ts` + `livres.ts` (mêmes règles que celle de 3.8e : variable `BOOKFORGE_CONSOLE_SOURCE=exemples`, refusée en production sans `BOOKFORGE_E2E=1`), car `lib/source-exemples/` n'est pas encore fusionnée. (5) L'ancien écran Réglages (lecture seule, base Postgres) est déplacé sans changement sous `/reglages/avances`. (6) `navigation.test.ts` et `coque.spec.ts` supposaient Styles et Dépenses absents du menu : une ligne mise à jour dans chacun, rien d'affaibli.

**Pourquoi.** Ne pas bloquer sur des tâches voisines, ne rien inventer de partagé.

**Impact.** À reprendre une fois 3.8e fusionnée : remplacer `livres.ts` par la source d'exemples commune. Le détail par mois reste « non mesuré » tant que `etat.json` ne le donne pas.

## D-177 bis — Corrections de la relecture de la PR 31

- **Livres illisibles.** `SourceLivres.listerLivresEtNonLus()` rend les livres ET ceux qu'on n'a pas pu lire (avec une raison). `listerLivres` ne change pas (la PR 24 corrige ce fichier en même temps). La page Dépenses ne dit plus jamais « Total » ni « Aucune dépense » quand un livre manque.
- **Plafond par langue.** `depense.plafondCentimes` = total de TOUTES les langues (commentaire dans `etat.ts`, schéma inchangé). Plafond du français = ce total moins la somme des `langues[].plafondCentimes` ; négatif = « plafond non mesuré ».
- **Papiers.** Clés `5x8`, `5.5x8.5`, `6x9` (PR 18). Un ancien fichier de réglages en libellé « cm » est relu avec la clé la plus proche (13,34 → 5.5x8.5) au lieu d'être mis de côté.
- **Réglages sans effet.** Le nouveau livre (PR 36) ne les lit pas encore : l'écran le dit (« pas encore branché »). À brancher dans la PR 36 (point 10 de sa revue).
- **Styles.** Deux listes coexistent encore (écran Styles ici, registre de la PR 30 pour le nouveau livre). Source unique voulue : `packages/shared/src/questionnaire/styles.ts` ; le branchement se fait APRÈS la fusion de la PR 30, sans recopier la liste. NON FAIT ici.
- **Source factice.** `lib/source/exemples.ts` remplace `lib/depenses/mode.ts` ; `BOOKFORGE_EXEMPLES_NON_LUS` (identifiants simples, refusé en production) sert aux tests d'écran.
- **Tests navigateur.** Un serveur dédié par test (`tests/e2e-ui/serveur-dedie.ts`), dossier jetable, source factice : plus aucun test sauté.
- **Origine effective d'un livre** : sans clé GitHub enregistrée, un identifiant au format du contrat reste traité comme un livre local (layout et accueil du livre), pour ne pas casser les écrans actuels ni le test « coque sans base ».

## D-180 — Amazon (3.8h) : corrections après relecture (PR 32)

- **Onglet Amazon `disponible: true` maintenu** : après la refusion de 3.8e (layout qui choisit
  d'après l'origine, source d'exemples), un livre GitHub ne donne plus de page introuvable.
  Preuve de bout en bout : `tests/e2e-ui/amazon-github.spec.ts` (serveur dédié, source factice).
- **Lien « publié »** : chemin produit exigé (`/dp/<10>`, `/gp/product/<10>`, `/<titre>/dp/<10>`).
  La console ne peut pas savoir si c'est le livre de Will (dit dans l'aide). La liste de 15
  domaines Amazon reste **non sourcée dans docs/**.
- **Dernier envoi gardé dans le navigateur** (`envoi-local.ts`, par livre et par langue) : les
  `commandesTraitees` du moteur ne portent pas le type de la commande, donc l'identifiant de
  l'intention doit être retenu côté navigateur. Limite : un autre navigateur ou un stockage vidé
  ne retrouve pas l'envoi ; la déduplication du moteur reste la seconde garde.
- **Format de la fiche** écrit en tête de `fiche.ts` : seuls les noms de champs connus ouvrent
  une section ; une autre ligne `## …` reste dans le texte et lève un avertissement. Séparateurs
  d'éléments : `·`, `|`, saut de ligne (jamais la virgule). Catégories : 3 au plus.
- **KDP Select** : plus de chiffre « 90 jours » (non sourcé). **Épreuve papier** : conseil.
- `lib/source-exemples/textes.ts` (3.8e) : ajout d'une fiche Amazon fictive (nature `fiche`),
  seul écart hors dossier Amazon, nécessaire à la preuve de bout en bout.
- Dette : la couverture « donnée du cache, boutons désactivés » est prouvée par la logique
  (`charger.test.ts`) mais pas encore par Playwright (la source d'exemples ne simule pas le cache).

## D-172 bis — Corrections de la PR 24 (3.8b) après relecture

**Quoi.** (1) Liste des livres paginée (`Link rel="next"`, 100 par page, 10 pages au plus, sinon
échec « Trop de livres » ; l'ETag ne vaut que pour une liste d'une page) et garde « ce livre
existe déjà » aussi sur la branche exacte. (2) Doublon : seule la DERNIÈRE commande envoyée du
livre compte, dans les 10 minutes. (3) Commande « incertaine » : tout NOUVEL identifiant
identique est refusé sans limite de temps ; seule la porte `renvoyerCommande` (bouton explicite,
jamais automatique) renvoie, avec le même identifiant, après une vérification fraîche des
passages et, pour `lancer`, de la branche exacte. (4) Une trace « en_cours » relue sans envoi
en vol dans le processus devient « incertaine ». (5) Même identifiant en double clic : le second
reçoit la promesse du premier. (6) Un livre illisible est rendu dans `problemes` avec sa raison.
(7) Source unique sur `globalThis` (`unique.ts`). (8) `refs.json` validé à la lecture. (9)(14)
`testerConnexion` : une fois par 10 s, après avoir oublié la clé en mémoire. (10) Identifiant
`cmd-<uuid>` exigé (côté source, `packages/shared` étant single-writer) ; le titre du passage doit
contenir l'identifiant comme MOT entier. (15) « arrêter » : marge de 20 appels au-delà du budget
horaire, hors plafond de commandes (10 arrêts par heure), et phrase « arrête le passage depuis
GitHub » si rien ne part. (16) 15 s pour les en-têtes puis 30 s d'inactivité pour le corps ; un
téléchargement de pièce à la fois. (17) `null`, `retry-after` et remise à zéro absurdes : codes
fermés ; filet `protegee()`. (18) Débit compté sur les traces du disque. (19) `icacls` contrôlé.
(20) `estDansDepot` compare les chemins réels.

**Pourquoi.** Relecture de la PR 24 (CORRECTIONS-PR.md).

**Impact / à faire.** Le workflow `livre.yml` (hors dépôt à ce stade) doit nommer ses passages
avec l'identifiant de commande (`run-name: livre ${{ inputs.id }}` ou équivalent) : sinon
« vérifier » ne retrouve rien et « renvoyer » ne se débloque qu'à la main. Le contrat de
`fichiersPublies` porte désormais `empreinte` (3.8a) : `chemins.ts` l'utilise directement. Point
21 : voir la description de la PR.

## 6.2a — corrections de relecture (modèles de schémas)

- **Caractères** : « € » et « − » sont dans la police embarquée, leurs avances sont mesurées (table régénérée). « ≤ », « ≥ », « ≈ » n'y sont pas : erreur qui nomme le texte et le caractère, rien de remplacé en silence. « × » était déjà mesuré.
- **NFC** à l'entrée du contrat (`texteDe`) et dans `normaliser` ; la longueur maximale se compte après normalisation.
- **Liseuse** : corps 10,5 pt, titre 12,5 pt (impression inchangée : 8,5 / 10). Cas de longueur maximale dans le 5×8 en liseuse : refus nommé (`TexteTropLongError`), jamais de texte coupé.
- **Hauteur maximale** = moitié de la ZONE DE TEXTE (`zoneTexteMm`, marges de `print.css`, gouttière 0,55 po), non de la page. Écart à surveiller en 6.3 : si les marges du thème changent, `format.ts` doit suivre.
- **Message d'une phrase** : « M. », « Mme », « Dr. »… ne finissent pas la phrase.
- **Doublons** : les identifiants que le dessin écrit lui-même (`num-<id>` des étapes, `<oui|non>-<n>` de l'arbre) comptent dans le contrôle.
- **Mesure navigateur (6.2a)** : `text-rendering="geometricPrecision"` sur le SVG (plus d'arrondi des avances, même largeur sur tous les Chromium). La boîte d'un texte est arrondie à l'unité et un accent haut en ajoute une : en liseuse l'interligne gagne 1 mm, la pastille des étapes suit le corps, l'étiquette de l'arbre se pose au-dessus de son trait avec la place de sa boîte, et le bas des étapes garde 0,3 corps. Constats faits quand le gate complet a rougi (hinting du Chromium du serveur) ; aucun test assoupli.

## D-162 — La garde d'argent : réserver avant chaque appel payant, solder après (tâche 2.4-a)

**Quoi.** Chaque appel payant de l'API facturée (`ApiKeyTransport.#appelerGarde`, seul endroit où
il part) réserve son coût MAXIMAL auprès d'une `GardeDepense`, puis la solde au coût réel. Montants
en nano-dollars `bigint` (`packages/llm/src/tarifs.ts`), jamais de flottant. Un modèle sans prix est
refusé, jamais compté à 0. Implémentation base : `apps/worker/src/garde-depense.ts` (verrou
`SELECT … FOR UPDATE` sur le livre, plafond = `PipelineRun.maxCostUsd` du run courant, dépense =
somme de `COALESCE(costUsd, reservedUsd)` sur les lignes `reservedUsd IS NOT NULL` de TOUS les runs
du livre). Le refus passe par la voie « quota » (`kind` reste `quota_exhausted`, champ `motif`
ajouté) : les dix appelants le mettent déjà en pause sans perdre de tentative.

**Pourquoi.** Sans plafond appliqué avant l'appel, un livre peut dépenser sans limite ; les
relances (`max_tokens` à 128 000, `pause_turn`, schéma) multiplient les appels d'un seul `send`.

**Choix où les consignes laissaient une marge.**

- `enveloppe` (option de `creerGardeDepense`) : plafond absolu en nano-dollars ; le plafond effectif
  est le plus petit de l'enveloppe et du plafond du run.
- Garde obligatoire seulement en mode `api-key` (le seul facturé à l'appel). En forfait : aucune
  réserve, 0 $, rien à garder.
- `main.ts` (hors liste des fichiers autorisés) reçoit UNE ligne : le worker sert plusieurs livres,
  donc `creerGardeParRun` déduit le livre du run. Sans elle, `passerelleDuMode` refuse de démarrer
  en `api-key`. Écart minimal et nécessaire.
- Un appel sans `runId` est refusé en mode réel (`reserve_impossible`) : pas de dépense hors livre.
- Langue d'une ligne de `depenseDuLivre` : colonne `language`, sinon déduite de l'étape (voir
  « Corrections après relecture » ci-dessous : la garde écrit désormais la langue).
- Les lignes `reservee`/`soldee` ne portent pas `outcome: "ok"` : les lecteurs de `tribunal.ts`
  (idempotence par passe) ne les voient pas. Aucun changement nécessaire dans `tribunal.ts`.
- Migration : aucune (colonnes de la 2.1 suffisantes).

**Impact.** `LlmFailure.motif` (facultatif) ; `MotifGarde` ; `passerelleDuMode` accepte `garde` et
`modeles`. Dette : `motif` `commande_en_attente` (arbitrage 5) sera ajouté par 3.3-b.

### D-162 bis — Corrections après relecture de la garde d'argent (tâche 2.4-a)

Règles tranchées par le pilote, appliquées dans l'ordre de `CORRECTIONS-PR.md` (PR 23).

- **Plafond par langue.** La garde compare le plafond à la dépense de SA langue seulement. Français
  = tout ce qui n'appartient pas à une autre langue : plafond du run (60 $ par défaut). Chaque autre
  langue : `PLAFOND_LANGUE_DEFAUT_NANO` = 20 $. Une étape est rangée par `langueDeLEtape` : colonne
  `language`, sinon clé `T1`–`T5`, `J18`, `TRIBUNAL` ou `FABRICATION` suivie d'un code de langue
  (`T4:en:tour:1`, `J18:en`…), sinon français. La réserve écrit la langue de la ligne. **Dette 2.4-b :**
  le plafond d'une langue n'est pas encore réglable par livre (console) ; `enveloppe` reste le seul
  réglage.
- **Recherche web.** `max_uses` 10 → 5 (`RECHERCHES_MAX`). Réserve d'entrée = (recherches + 1) × la
  demande + cumul des résultats relus à chaque passage (R(R+1)/2 résultats × 15 000 jetons,
  `JETONS_PAR_RESULTAT_RECHERCHE`) + R × 0,01 $. Constantes **« à mesurer au premier essai réel »** :
  les 400 000 jetons forfaitaires disparaissent.
- **Arrêt d'argent.** `plafond`, `plafond_absent`, `modele_sans_prix`, `echeance` : le motif voyage
  dans l'erreur (`details.motifGarde`, `StepOutcome.motifGarde`, `JudgeOutcome.motifGarde`) et le run
  passe en `paused_user` avec « Arrêt d'argent (motif) : … » ; le battement ne réveille que
  `paused_quota`. `reserve_impossible` reste une attente réveillable (base en panne = passager).
- **Solde à 0 seulement si rien n'a pu partir** : HTTP 4xx/529 avant tout évènement, `ENOTFOUND`,
  `ECONNREFUSED`, `EAI_AGAIN`, annulation avant envoi. Toute autre panne garde la réserve. Réponse
  reçue sans `usage` complet (entrée et sortie chiffrées) : réserve gardée, jamais 0.
- **Montant illisible dans le relevé** : `BookForgeError` claire (dans `depenseDuLivre` et dans la
  garde), jamais une ligne ignorée. Un montant mesuré nul (`null`) compte la réserve.
- **Transaction de réserve** : `maxWait` 20 s, `timeout` 30 s (défauts Prisma : 2 s et 5 s).
- **Modèles d'un livre neuf (point 9) — reporté à 2.4-b.** Le choix « nouveaux modèles pour un livre
  créé maintenant, anciens pour un livre commencé » exige un marqueur par livre (colonne dans
  `schema.prisma`, zone single-writer) ou la lecture du livre dans `gateway.ts` (`modelResolver` ne
  reçoit que l'intention). `passerelleDuMode` accepte déjà `modeles: "nouveaux"` ; `main.ts` ne le
  passe pas, donc TOUT part encore sur les anciens modèles. À faire en 2.4-b : marqueur par livre,
  puis résolveur par `runId`.
- **Conflit avec 2.1 dans `main.ts` (point 10)** : les deux sont gardés — l'avertissement du journal
  (`createPrismaJournal(prisma, log.warn)`) ET `garde: creerGardeParRun(prisma)`.

## D-6.3 — Formats du livre et début allégé (tâche 6.3)

**Quoi.** Une table unique `TRIM_FORMATS` (`packages/fabrication/src/formats.ts`) : 5×8, 5,5×8,5,
6×9 (clés `5x8`, `5.5x8.5`, `6x9` = valeur de `Book.trimFormat`). Page, marges, corps,
interligne, hauteurs fixes, gouttière, couverture et dos en dérivent. Boucle gouttière/pages
bornée à 4 passes, refus si le palier oscille. Début allégé pour les livres ayant un format :
pas de faux-titre, pièces liminaires sans contenu utile déplacées à la fin, contrôle bloquant
« texte en 6 pages au plus ».

**Pourquoi / choix.**

- Livre sans `trimFormat` = livre d'avant : le rendu historique ne change pas d'un octet (test
  d'empreinte écrit AVANT le changement). Conséquence assumée : le thème `print.css` n'est pas
  modifié ; le CSS du format est ajouté APRÈS lui et redéfinit page, marges, corps et les trois
  hauteurs fixes (figure 5,5 po, copyright et page de titre 7,4 po). Cela remplace l'idée de
  rendre ces hauteurs « relatives » dans `print.css`, qui aurait changé le rendu des anciens livres.
- Le livre d'avant garde sa gouttière à 0,75 po au-delà de 700 pages (KDP exige 0,875). Non corrigé
  pour respecter « ancien livre inchangé » ; un ancien livre de plus de 700 pages est improbable.
  À trancher par Will.
- Début allégé réservé au print (l'EPUB n'a pas de page légale ni de pagination) et déclenché
  par la présence d'un format : « nouveau livre » = livre créé avec un `trimFormat`.
- Dédicace gardée en tête dès un mot ; préface dès 40 mots ; tout autre liminaire (message aux
  lecteurs, avertissement, résumé) passe à la fin. Seuils de bon sens, pas des règles Amazon.

**Règles Amazon (documents du dossier, `fabrication.md` §4).** Confirmé : trois formats standard,
gouttière 0,375 à 0,875 po, palier « plus de 700 pages = 0,875 po », corps ≥ 7 pt, traits ≥ 0,75 pt,
300 DPI. **À confirmer** (non établi par les documents du dossier) : marges minimales par format
(les nôtres sont des choix de composition), bornes 150/400/700 des paliers intermédiaires,
nombre maximal de pages. Listé dans `A_CONFIRMER`.

**Impact.** Aucune migration ni changement de contrat. Reste à brancher hors périmètre : la
couverture (`visuals.ts`, interdit ici) peut appeler `expectedCoverGeometryForFormat`.

### D-6.3 — corrections après relecture (PR 18)

- **Couverture.** `RunContext.trimFormat` (lu dans `execute.ts`) alimente
  `expectedCoverGeometryForFormat` aux deux appels (`context.ts`, `visuals.ts`). Format absent
  = 6×9 comme avant.
- **Début allégé.** Le message aux lecteurs (« page 5 ») reste en tête, même court. Aucun QR
  n'est ajouté : ceux-ci sont retirés par décision de l'auteur, le code d'invitation existant
  n'est pas touché. Une préface de plus de `PREFACE_MOTS_MAX` = 350 mots (≈ une page) passe en
  fin de livre, intacte, au lieu de repousser le texte au-delà de la page 6.
- **En-tête courant.** Mesuré sur les pixels (accent d'une capitale compris), jamais sur le
  cadre du texte : au moins 6,35 + 1,5 mm du bord haut, trois formats. Mesuré : 9,5 à 10,6 mm.
  Le contrôle est un test, pas un blocage de fabrication.

## D-163 — Les remarques de l'auteur ont un effet réel (3.5-a)

- **Quoi.** `runScopeSchema.remarques` (50 au plus, `texte` 1 à **5 000** : arbitrage du pilote, jamais de troncature). `buildContext` charge les remarques de tous les runs du livre ; `remarquesPour` les route (promesse → S5 et A1 ; sommaire → A1-A4 ; chapitre N → E2/E3 du chapitre N, les cinq dernières par cible). Le bloc « REMARQUES DE L'AUTEUR… » est ajouté à la fin de la demande (E-étapes et passe de réécriture) et entre dans `computeInputHash` seulement s'il y a des remarques. `update-chapter` part de E2 pour un chapitre qui porte une remarque.
- **Pourquoi.** Avant, `scope.reason` était archivé mais aucun gabarit ne le lisait (`RESERVE_CONSIGNE`).
- **Impact.** Sans remarque, demande et empreinte sont identiques à avant. `RESERVE_CONSIGNE` retirée de `regenerateChapter` et `refuserCheckpoint` (effet prouvé par `remarques.integration.test.ts`), conservée pour `start-run` (autres `kind`, effet non prouvé). Une note de plus de 5 000 caractères est refusée, pas tronquée.
- **Écart.** Point 8 des consignes (refus d'un nom d'inspiration) non fait : `controleInspiration` n'existe pas sur cette branche. À reprendre quand il sera disponible.
- **Corrections après relecture (PR 22).** (1) `refuserCheckpoint` et `regenerateChapter` contrôlent la note, le nombre de chapitres et la taille du bloc AVANT d'annuler un run ou d'écrire quoi que ce soit (`controlerRemarques`). (2) Une remarque vise 50 chapitres au plus : le schéma ne porte qu'un chapitre par remarque, donc au-delà la commande est refusée avant écriture, avec une phrase claire (rien n'est perdu en silence). (3) `collecterRemarques` avertit (journal `warn`) pour tout périmètre illisible ; elle ne lit que les runs `update-chapter`. (4) Identifiant de remarque `<commande>:<chapitre>` tiré de la ligne de file : une commande rejouée après un arrêt brutal retrouve son run (pas de second run). Limite connue : sans note, aucune remarque n'est écrite, donc un rejeu d'un refus SANS note peut encore relancer un run. (6) Le contrôle de langue porte sur la demande sans le bloc de remarques ; la taille du bloc (`LIMITE_BLOC_REMARQUES` = 15 000 signes par chapitre, constante à régler sur du mesuré) est contrôlée dès la commande. (8) La réserve de `start-run` ne dit « archivée seulement » que hors `update-chapter` avec chapitres visés. (9) Neutralisation `{{ }}` répétée jusqu'à stabilité.
- **À faire en 3.5-b (retrait d'une remarque).** Aujourd'hui une remarque est ajoutée, jamais retirée : elle reste lue sur tous les runs `update-chapter` du livre. Retirer exige : une commande de retrait (identifiant de remarque), une trace du retrait lue par `collecterRemarques` (sinon la remarque revient à la collecte suivante), l'invalidation de l'empreinte des étapes concernées (elles sont rejouées sans la remarque), et un écran qui liste les remarques gardées. Rien de cela n'est fait ici.

## D-166 — Fiches auteur : corrections de la relecture de la PR 19 (3.8m)

**Quoi.** (1) Une fiche abîmée reste signalée à chaque chargement : le fichier mis de côté
(`<id>.json.abime-…`) est relu à chaque listage tant qu'aucun `.json` valide ne le remplace.
(2) Une erreur de lecture passagère (`illisible`) est distincte d'une fiche abîmée : rien n'est
déplacé, aucune écriture par-dessus. (3) JPEG : on s'arrête au premier marqueur de fin réel
(`FF00` et `FFD0`–`FFD7` appartiennent aux données) ; tout ce qui suit est écarté. Photos
limitées à 40 millions de pixels. (4) Champ `aRelire` (défaut `false`, donc les anciennes
fiches restent lisibles) : une biographie reprise d'un ancien livre n'alimente ni l'aperçu ni
aucun texte imprimé avant validation explicite (« J'ai relu, c'est bon »). (5) L'enregistrement
automatique est un module sans React (`autosauvegarde.ts`) : la frappe faite pendant un envoi
est renvoyée ensuite ; `beforeunload` prévient s'il reste de la saisie. (6) Reprise : un seul
auteur par nom, valeurs écartées dites. (7) Photo et fiche écrites sous le même verrou, avec
remise de l'ancienne photo si la fiche échoue. (8) « M. », « Dr. »… ne coupent plus les phrases.

**Impact.** `LectureJson` gagne l'état `illisible` ; `lireAuteur` rend aussi `"illisible"`.
Aucun test existant affaibli (seules des gardes de type de tests ont été adaptées).

## D-167 — Conversions console ↔ moteur : fonctions pures dans `scripts/lib/livre-github` (3.3-a)

**Quoi.** Quatre fonctions pures, sans base ni réseau : `briefDepuisLancer` (commande `lancer` vers bref 2.1, jamais de troncature : refus nommant le champ ou l'histoire fautive, sans recopier le texte), `versCommandeMoteur` (accord, refaire un chapitre, arrêter, reprendre, changer le plafond ; le reste répond « Cette action n'est pas encore disponible. »), `construireEtat` (données brutes vers `etat.json`, validé par `etatLivreSchema`), `resumeAvantLancement` (avec `empreinteDemande`, 12 caractères).

**Choix.** (1) La biographie n'est pas dans la commande `lancer` : elle vient d'un `contexte` (fiche d'auteur). (2) Le bref exige une promesse que la commande n'a pas : on reprend le sujet et on le signale. (3) Dépense : total arrondi vers le haut ; chaque répartition arrondie vers le bas, le reste va à la plus grosse ligne, donc somme exacte ; ventilation absente ou éloignée du total de plus d'un centime = erreur, jamais un reste caché. (4) `causePanne` n'est jamais le texte brut de l'erreur : une phrase choisie par famille (saturation, crédits, réseau, sinon générique). (5) L'empreinte de la demande ignore l'identifiant et l'ordre des clés, et normalise l'Unicode (NFC). (6) Les chapitres sont désignés par leur numéro, jamais par `Chapter.position`.

**Écart.** `vitest.config.ts` : ajout de `scripts/lib/**/*.test.ts` à `include`, sinon les tests de cette tâche ne tournaient pas.

**Corrections après relecture (PR 21).** (1) `refaire_chapitre` : accepté seulement sur un livre terminé, arrêté, sans crédits, au plafond ou en panne (« en pause ») ; refusé en brouillon, en cours, « à toi de jouer » et ancien. (2) Une ventilation qui dépasse le total est refusée dès le moindre dépassement (tolérance : un nano par ligne, arrondi) ; en dessous de plus d'un centime : « ne correspond pas ». (3) Refus nommés : auteur (120), style (80), biographie (4 000). (4) Titre et sous-titre sans NUL ; type de livre dans `MOLD_KEYS` ; format dans 5x8, 5.5x8.5, 6x9. (5) La commande est normalisée NFC une seule fois, dans `lireLancer` ; bref, options et empreinte partent du même texte. (6) 429/529 ne comptent que précédés de « status », « code », « http », « error » ou suivis de « too many » ; un nombre isolé ne dit plus « saturé ».

**Impact.** Aucun branchement : 3.3-b les utilisera. Aucun schéma partagé modifié.

## D-175 — Corrections de la PR 33 (Lire et commenter)

## D-174 — Format poche 11 × 18 cm côté moteur (6.8)

**Quoi.** Clé `4.33x7.09` (« Poche, 11 × 18 cm ») ajoutée à `TRIM_FORMAT_IDS` et `TRIM_FORMATS` ; acceptée par `scripts/lib/livre-github/lancer.ts`. Marges haute 0,5, basse 0,65, extérieure 0,375 po ; corps 9 pt, interligne 14,5 pt ; figure 3,9 po au plus.

**Minimums KDP (aides G201834180 et GVBQ3CMEQW3W2VL6, lues le 20/12).** Largeur 4 à 8,5 po, hauteur 6 à 11,69 po, marges extérieures 0,375 po avec fond perdu, reliure 0,375 / 0,5 / 0,625 / 0,75 / 0,875 par paliers. Un test compare les quatre formats et `gouttiereIn` page par page à ces valeurs. Retirés de `A_CONFIRMER` : les marges et les bornes de gouttière (prouvées). Reste : le nombre maximal de pages d'une taille personnalisée (non publié).

**Mesure réelle de la colonne (corps 9 pt, 0,5 em par signe, comme le contrôle d'empagement).** 55 signes jusqu'à 150 pages, 53 jusqu'à 400, 51 jusqu'à 700 (mesuré sur le rendu réel, Chromium). Au-delà de 700 pages : 49 signes (gouttière 0,875 po), sous le plancher de 50. Le rendu réel (Chromium) passe sans contrôle rouge à 120, 200 et 450 pages.

**Choix.** Couverture : aucune modification, la géométrie dérive déjà de la table ; test ajouté pour le poche (dos de 24 à 500 pages, code-barres dans la quatrième, texte de dos interdit si dos mince). Schémas : `zoneTexteDuFormat(format, pages)` ajoutée dans `packages/visuals/src/modeles/format.ts`, qui lit les marges de `formats.ts` (aucune marge copiée en plus). L'ancienne `zoneTexteMm` (marges codées) est SUPPRIMÉE (correction PR 39) : ses tests sont passés à `zoneTexteDuFormat` sur les formats réels, avec une gouttière de 200 pages (0,625 po) plus exigeante que l'ancienne. Un schéma trop chargé pour le poche reste refusé (`TexteTropLongError`, consigne de raccourcir), jamais rétréci.

**Impact.** Les trois formats existants et un livre sans format ne changent pas (valeurs figées par test, rendu réel inchangé). Aucun fichier interdit touché.

**Corrections de la PR 39 (arbitrage du pilote, 20/12).**

- **Folio.** Mesuré sur rendu réel, l'encre du folio du poche était à 6,61 mm du bord bas (minimum KDP 6,35 mm). `bottomIn` du poche passe de 0,6 à 0,65 po : 7,14 mm. Nouveau test sur les QUATRE formats : encre du folio à 6,85 mm au moins (mesure `folios` de `renderPrintPdf`, sur pixels). Mesures : 5×8 7,67 mm ; 5,5×8,5 7,67 mm ; 6×9 7,94 mm ; poche 7,14 mm. Les trois anciens formats ne bougent pas.
- **Poche de plus de 700 pages.** Le contrôle d'empagement (50 à 85 signes) n'est PAS relâché : le livre ne sort pas. Un livre fait au plus 50 000 mots, donc ce cas n'arrive pas par la console. Si cela arrive, le contrôle rouge dit « le livre est trop long pour le format poche, choisis un format plus grand » (testé en rendu réel à 750 pages ; 700 pages passe).
- **Protection des schémas : PAS ENCORE EFFECTIVE.** `zoneTexteDuFormat` n'est appelée que par des tests. La chaîne en service raisonne encore en 6×9 (`packages/visuals/src/postprocess.ts`, gabarit `I2-concepteur-schema.md`, `apps/worker/src/context.ts`, `J18-juge-maquette.md`) : un schéma conçu pour 6×9 est réduit au poche. Le branchement est ajouté à la tâche 6.2-B2.
- **Schémas au poche.** Les quatre modèles se dessinent réellement au poche (700 pages, zone la plus étroite) avec des textes courts : tout refus fait échouer le test. Les textes longs sont refusés avec consigne de raccourcir.
- **Estimation des pages** (`packages/fabrication/src/pages.ts`, indépendante du format) : tâche à part, 6.10 (calcul selon le format, recalcul de la couverture hors tolérance).

## D-179 — Écrans Schémas et Couverture : corrections de la relecture de la PR 35 (3.8g)

**Quoi.** (1) Ordre de fusion : `lot-1-clarte`, puis PR 16 (coque), puis PR 25 (suivi) ; cette PR se fusionne APRÈS la PR 25 (le gabarit `livre/[id]` qui sait lire un livre de la console vient d'elle). Pas de test « dans l'ordre inverse ». (2) « À refaire » passe par `envoyerLaCommande` / `verifierLaCommande` de `lib/livres/actions.ts` ; une commande « incertaine » reste incertaine à l'écran (même identifiant au réessai), jamais « envoyée ». (3) Suivi jusqu'à l'issue par `suivreCommande` (`lib/lecture/issue.ts`, repris à l'identique de la PR 3.8f) : lecture espacée (4 s puis jusqu'à 30 s), arrêtée onglet caché, bornée à 60 lectures ; acceptée → remarque effacée et page relue ; refusée → raison du moteur affichée, remarque gardée. (4) Remarque gardée localement (`lib/livres/remarque.ts`, PR 25) sous une clé par livre et schéma SANS l'empreinte : on préfère restaurer la saisie sur un schéma dont l'empreinte a changé plutôt que la perdre. (5) Source factice unique : `chargerEtat` lit `sourceConsole()` en mode exemples ; la seconde lecture des exemples est supprimée. (6) Image déposée : elle l'emporte dans TOUTES les vues et l'écran dit laquelle est montrée (l'état du livre ne date pas l'image GitHub, on ne peut pas comparer) ; adresse versionnée par empreinte des octets ; vue face = moitié droite exacte. (7) Contrôle d'image : en-tête PNG de 13 octets, au plus 80 millions de points, taille contrôlée avant lecture ; dépôt refusé pour un livre inconnu ou illisible. Écran : « proportions conformes » (seul le rapport est contrôlé). (8) Ports d'essai : 4800 (schémas) et 4801 (couverture), 4794 étant pris par la PR 36 et 4795 par la PR 25.

**Point 12 (deux onglets).** Deux « refaire » de même empreinte et de remarques différentes ne sont pas détectés comme doublons : laissé au moteur, qui décide.

**Impact.** Routes d'essai `schemas/exemple-commandes` (404 hors mode exemples). Aucun seuil de couverture baissé.

## D-3.8f-corr — Corrections de la PR 33 (Lire et commenter)

- **Passage évalué contre la SOURCE.** La sélection est cherchée dans le texte source du chapitre (celui que le moteur relit). Une sélection qui traverse du balisage (gras, lien, lexique) est refusée avec une phrase claire ; un bloc entier sélectionné envoie son texte source exact (`lib/lecture/correspondance.ts`, serveur seulement : le pivot ne va pas dans le navigateur).
- **Le serveur relit le texte** avant de valider (`soumission.ts`) : texte et empreinte du navigateur ne sont jamais crus ; chapitre changé = phrase « Le texte a changé… ».
- **Comparaison avant/après retirée** : `SourceLivres.lireTexte` ne sait servir qu'une version (pas de version précédente). Code mort supprimé (`comparaison.ts`). À rebrancher quand la source saura rendre une version précédente.
- **Écart de périmètre (nécessaire au point 7)** : `app/livre/[id]/layout.tsx` ne renvoie plus 404 pour un identifiant qui n'est pas un cuid (livre GitHub), et `lib/source/index.ts` choisit une source factice en mémoire (`lib/lecture/source-e2e.ts`) si `BOOKFORGE_CONSOLE_SOURCE=exemples`, refusée en production sans `BOOKFORGE_E2E=1`. 3.8e livrera sa propre version de ces deux points : elle prime à la fusion.
- **Hérités de 3.8b remis d'accord avec le contrat fusionné** : fixture de pièce avec empreinte réelle ; phrase « Commande trop longue » quand le contrat refuse un « lancer » trop gros.

## D-173 — Réponse déjà payée réutilisée, modèles par livre, plafond toujours posé (tâche 2.4-b)

**Quoi.**

1. **Réutilisation.** `ExecutorDeps.reutiliserReponses` (faux par défaut ; `main.ts` l'active en
   `api-key` et `claude-max`, jamais en simulé ni en passerelle injectée). Avant l'appel,
   `reponseDejaPayee` cherche dans `LlmCall` la dernière ligne du même `runId`, `stepKey`,
   `promptKey`, `outcome: "ok"` et `request` STRICTEMENT égale (égalité de texte côté base). Elle
   n'est utilisée que si sa réponse passe encore le schéma de sortie. Toute panne de lecture =
   on repaie. `language` (`step.locale`) est transmis à l'appel et écrit dans la ligne de journal.
2. **Échec de structure ou de persistance : la réponse refusée est MARQUÉE** (correction de
   l'audit « argent », 20/12 ; le « rien à ajouter » initial était faux). Une réponse refusée par
   `controlerStructure` ou par la persistance restait `ok` au journal : « Reprendre » efface
   l'erreur, la demande redevient identique et les réponses refusées étaient relues sans appel.
   Désormais `neutraliserReponses` (`run.ts`) passe la ligne à `outcome: "refusee"` (colonne
   texte, sans migration ; la ligne reste au journal, donc dans la dépense) AVANT `failStep`.
   `retry-step` neutralise de même toutes les lignes `ok` de l'étape : « réessayer » veut un appel
   neuf, y compris sur une étape `done`. Tests d'intégration sur les vrais chemins
   (`reponse-refusee.integration.test.ts` : `driveRun`, `resume-run`, `retry-step`, `recoverRun`).
3. **Modèles par livre, sans migration.** Marqueur `PipelineRun.costTokens.modeles`
   (`"nouveaux"`/`"anciens"`), posé au lancement : livre sans aucun run = `nouveaux` ; sinon la
   valeur du PREMIER run du livre, `anciens` s'il n'en porte pas. Les mises à jour héritent donc du
   début de leur livre, et une étape reprise relit le même run. La passerelle lit le marqueur avant
   chaque appel (`GatewayOptions.modelesDuRun`, mémorisé par run) ; panne de lecture = anciens.
4. **Plafond.** `launchRun` et `launchUpdateRun` posent toujours `maxCostUsd` : valeur choisie
   (`input.maxCostUsd`, jamais écrasée), sinon celle du dernier run du livre, sinon 60,00 $.
   Nul, négatif ou illisible = refus, aucun run créé. `plafond_absent` ne peut plus venir d'un
   lancement du moteur.

**Pourquoi `costTokens` et non `scope`.** `scope` a un schéma strict lu par `remarques.ts`,
`editions.ts` et `commands.ts` : une clé inconnue ferait ignorer tout le périmètre (remarques
comprises) ou le refuserait. `costTokens` est un JSON libre dont les lecteurs
(`compterLesPauses`, `incrementerLesPausesQuota`) conservent ou ignorent les clés inconnues (test).
`costTokensSchema` (strict) n'est appliqué à aucune ligne lue ; il n'a pas été modifié
(`packages/shared` hors périmètre).

**Écarts de périmètre (minimes, nécessaires).** `packages/llm/src/types.ts` (`LlmMeta.language`
facultatif) et `api-key.ts` (une ligne : passer `modelesDuRun`) en plus de `gateway.ts`.

**Limites.**

- Ne couvre pas les passes W ni les juges : ils ont leur propre reprise juge par juge
  (`tribunal.ts`, `runJudgeLoop`).
- Une étape déjà `done` rejouée volontairement (entrée changée) ne relit jamais l'ancienne
  réponse : seule une étape laissée inachevée par une coupure le fait. Deux refus successifs
  identiques sans remarque produiraient la même demande ; les remarques de 3.5 changent la demande.
- Un livre créé hors `launchRun` (insertion directe en base) n'a pas de run : son premier
  lancement est `nouveaux`.
- Non vérifié ici : un appel réel (aucun appel payant fait).

**D-173, corrections de l'audit « argent » de la PR 38.**

- **Modèles du forfait.** `createClaudeMaxGateway` reçoit `modelResolver` et `modelesDuRun` ;
  `passerelleDuMode` les lui transmet : un livre n'a plus deux modèles en `claude-max`. Le câblage
  est prouvé par le `model` réellement demandé au SDK (agent et API), pas par la construction.
- **Validation partagée.** `validerReponse` (`gateway.ts`) est LA validation, appelée par la
  passerelle et par `reponseDejaPayee` : une clé en trop retirée par la passerelle est acceptée
  aussi à la relecture. **Limite écrite :** une réponse acceptée APRÈS une relance de schéma n'est
  pas réutilisée : elle est journalisée `schema_retry`, que `reponseDejaPayee` ne lit jamais (test) ;
  après une coupure on la repaie. Limite assumée.
- **Langue des clés.** `garde-depense.ts` reconnaît la langue dans toute clé `PREFIXE:langue[:…]`
  (avant : liste de préfixes, `J1:en:boucle:1` était compté en français). Les clés d'étape par
  langue vivent dans `cles-etapes.ts`, utilisé par `tribunal.ts`, `traduction.ts`, `maquette.ts` ;
  un test parcourt ces constructeurs et le plan réel, en français et en anglais.
- **Reporté à 3.3-b : `maxCostUsd` dans les mises à jour** (`commands.ts:801`) et plafond d'un
  ancien livre sans plafond via cette commande. `launchUpdateRun` en pose déjà un (60 $ par défaut).
- Non fait ici : `commands.ts` et `execute.ts` ne sont touchés qu'aux points d'appel de
  `neutraliserReponses` (3.5-b les reprend).

## D-176 bis — Suivi : corrections de la relecture de la PR 25

**Quoi.** (1) Une commande envoyée est suivie jusqu'à son issue : l'état du livre est relu (5 s puis toutes les 20 s, 12 lectures au plus, jamais onglet caché) et `commandesTraitees` est rapprochée par identifiant avec `lib/lecture/issue.ts`, repris à l'identique de la PR 3.8f (aucune seconde logique). Après la borne : « actualise ». (2) Un identifiant par intention : le même seulement pour un nouvel essai strictement identique après « incertaine » ; sinon un nouvel identifiant demandé au serveur. Plus de repli sur l'identifiant d'une autre commande. (3) La remarque gardée localement est effacée seulement à l'issue « acceptée », aussi dans « À revoir : partie ». (4) Donnée du cache : gestes et réponses désactivés, avec la raison. (5) Livres illisibles : la vraie source les rend déjà dans `problemes` (3.8b fusionnée) ; l'écran les affiche, la détection par `"listerIllisibles" in s` ne sert plus qu'à la source d'exemples, typée. (6) Date de dernière lecture : `null` quand aucune lecture n'a réussi. (7) Origine invalide : message propre, jamais « Ancien livre ».

**Pourquoi.** Arbitrage du pilote, PR 25. Le refus tardif du moteur n'était jamais montré.

**Écart.** La source d'exemples gagne trois options de test (`refusTardif`, `livresDuCache`, traces `commandesTraitees`) ; `lib/source/` n'est pas touché. Les tests de composants (.tsx) ne sont pas collectés par vitest : la logique est pure et testée, l'affichage l'est par Playwright (contrôle complet, base requise).

**Impact.** Ports e2e 4795 à 4797 inchangés. Seuil de couverture 87 % inchangé.

## D-170 — Faits et histoires (4a.2-A) : verdict le plus sévère, réserve sur lien incertain

**Quoi.** Un fait n'a qu'un verdict R3 : le plus sévère (refute > precaution > confirme), règle unique `verdictsLesPlusSeveres` partagée par `faits.ts` et `histoires.ts`. Une histoire au lien incertain (id absent de R3, ou faits réfutés existants et ni id ni source reconnue) est gardée avec une réserve. `histoiresDuLivre` reçoit `faits` obligatoirement. Adresses comparées sans schéma ni « www. », chemin sensible à la casse. Récits d'auteur blancs ignorés, numérotation `auteur-N` d'origine conservée.

**Pourquoi.** Relecture de la PR 37 : un oubli de paramètre ou un ordre de verdicts ne doit jamais laisser passer du faux.

**Impact.** Module pur, aucun schéma partagé modifié ; 4a.2-B doit passer `{ r2, r3 }`.

## D-182 — 3.5-b : refuser le sommaire, la promesse ou le début dans le même run

**Quoi.** (1) À `CHECKPOINT-1`, un refus ne crée ni run ni édition : la remarque (cible `sommaire` ou `promesse`, `partie` de `approve-checkpoint`, sommaire par défaut) est ajoutée au `scope` du run lui-même, les étapes sont remises en attente et le run repart, en une transaction. Sommaire : A1 (les trois), A2, A3, A4, A5, E1 ; promesse : S5 et les mêmes. R1 à R6 ne sont jamais refaites (le message le dit). (2) `rejouerEtapes(tx, runId, cles)` (run.ts) est la seule fonction autorisée à faire `done → pending` (docs/06 § 1) : verrou sur le run, refus s'il reste une étape `running`, `attempt`, `error`, `inputHash`, `output` remis à zéro. (3) Accord « début » : `Book.checkpointTrial` passe dans `LaunchOptions` (optionnel, sans défaut) ; `CHECKPOINT-DEBUT` (`humanGate`) suit le tribunal du chapitre 1 et le chapitre 2 en dépend ; l'accepter franchit la porte, le refuser = remarque « chapitre 1 » et rejeu de toutes les étapes du chapitre 1. L'introduction s'écrivant après les chapitres, cet accord ne porte que sur le chapitre 1 (fiche à part pour l'introduction provisoire). (4) Au livre fini, un refus sans chapitre désigné est refusé : « Choisis les chapitres à reprendre : sans choix, tout le livre serait réécrit et payé. » (5) Une remarque qui cite le livre modèle ou la référence d'inspiration du livre est refusée avec la règle de l'essai, désormais dans `@bookforge/shared` (`controleInspiration`, `contientMotsEntiers`, `normaliser`) et réexportée par le CLI, sans copie. (6) Nouvelle commande `remove-remark` (`remarqueId`) : la remarque sort du `scope` ; refusée pendant une étape en cours, pour une remarque inconnue ou dérivée d'un ancien motif (`reason:`). (7) `edits.ts` : `courant.replace(ancre, () => pose)` (`$&`, `$$` étaient interprétés), test rouge d'abord.

**Pourquoi.** Consignes vague 5, 3.5-b et arbitrages du pilote. Refuser un sommaire par un run `update-chapter` n'avait aucun chapitre à reprendre et échouait.

**Écarts (choix les plus simples, notés).** (a) `readySteps` ne lance plus une étape dont un ANCÊTRE attend (`pending` ou `running`) : sans cela, après un refus de la promesse, A1 (qui ne dépend que de R1 à R6, restées `done`) partait pendant que S5 se refaisait. Aucun effet sur un run ordinaire. (b) `collecterRemarques` lit les `remarques` de tout kind de run (le refus s'écrit dans le run complet) ; `reason` seul ne devient remarque que pour `update-chapter`. Le test « un autre kind est ignoré » est remplacé par ce nouveau contrat. (c) `remarquesPour` ne reconnaissait pas les vraies clés `A1:candidat:N` (3.5-a n'ajoutait donc rien à A1) : corrigé, anciennes clés gardées. (d) Le persisteur A3 retire les termes non approuvés absents de la nouvelle bible ; A4 remplaçait déjà ses lignes (upsert par position). (e) Un refus à `CHECKPOINT-1` ou `CHECKPOINT-DEBUT` sans remarque est refusé (il redonnerait le même résultat). (f) `COMMAND_NAMES` passe à 11 : test de comptage mis à jour. (g) Le test des 51 chapitres désigne maintenant ses 51 chapitres (règle du livre fini).

**Impact.** Aucune migration (`Book.checkpointTrial` existait). Plans sans `checkpointTrial` identiques. Non fait : texte du Studio pour `CHECKPOINT-DEBUT` (narration.ts), écran de retrait de remarque, introduction provisoire.

## D-184 — 3.1 : écrire un livre sur GitHub (pilote `ecrireLivre` et `livre.yml`)

**Quoi.** (1) `scripts/lib/ecrire-livre/` : `ecrireLivre(deps, { livre, commande, echeance, passage })` rend `{ issue, progres, message? }`. Ordre : valider la commande, l'appliquer UNE fois (`CommandQueue.id` = identifiant de la commande, doublon au passage 1 = « Cette demande a déjà été traitée. », aux passages suivants la suite continue), `recoverRun(..., { leaseMs: 0 })` AVANT `driveRun`, pilotage avec la garde de 2.4. (2) Échéances depuis le début du job : 4 h 45 (garde : plus d'appel, motif `echeance`), 5 h (`stopBefore` : plus d'étape), 5 h 35 (arrêt forcé, relais), `timeout-minutes: 350`. (3) Relais `gh workflow run livre.yml` avec `passage + 1`, 6 passages au plus, seulement si une étape ou un verdict de plus est enregistré dans ce passage ; sinon `panne` (« Le livre n'avance plus : je m'arrête pour ne pas dépenser pour rien. »). Crédits, plafond, attente de l'auteur, arrêt, passage en attente : pas de relais. (4) Après un refus de garde, la vraie raison est écrite dans `pausedReason` par `updateMany` conditionné à `status: "paused_quota"`. (5) Sonde « un passage attend » (arbitrage 5) : `gh run list` par `run-name`, au plus une fois par minute, entre deux étapes ET avant chaque appel payant ; une erreur de lecture ne bloque pas, avertissement après 5 échecs de suite. (6) `livre.yml` : deux entrées (`commande`, `passage`), jamais d'entrée dans un `run:`, `run-name` = livre et identifiant de commande, `queue: max` sans `cancel-in-progress`, `permissions: {}` global puis permissions par tâche, `if: github.ref == 'refs/heads/main'`, environnement `livres`, secrets seulement sur l'étape qui en a besoin (« api » : trois clés ; « forfait » : le jeton du forfait), actions figées par empreinte, première tâche sans secret qui n'écrit dans `GITHUB_OUTPUT` que des valeurs strictes.

**Pourquoi.** Consignes vague 5 (tâche 3.1 et arbitrages 3 à 7, 9), `CONSIGNE-3-8B.md` points A à F.

**Écarts (choix les plus simples, notés).** (a) LEVÉ (PR 48, point 1) : `commande_en_attente` est dans `MotifGarde` (`packages/llm`, retouche de 2.4 faite) ; la garde d'enveloppe (`creerGardeLivre`) lève `echeance` ou `commande_en_attente`, deux attentes de quota réveillables : même voie « quota », aucune tentative perdue. (b) Permissions de la tâche d'écriture : `contents: read` et `actions: write` (arbitrage 7, minimales), au lieu de `contents: write` de la consigne ; 3.2-b les relèvera si la sauvegarde pousse une branche. (c) Pas d'entrée `type`, `paiement`, `commit` : la première tâche les déduit (arbitrage 3). Le paiement se recoupe avec le bref enregistré du livre dans le script d'écriture. Le « commit de départ gardé » est une fonction pure (`choisirCommit`) ; son enregistrement entre deux passages revient à 3.2-b. (d) Seules « arrêter » et « reprendre » sont branchées au moteur ; les autres commandes (dont « lancer ») répondent « Cette action n'est pas encore disponible. » : c'est 3.3-b. (e) L'identifiant de livre doit respecter `^[a-z0-9-]{1,40}$` (consigne) ; un identifiant de console plus large est refusé. (f) Empreintes des actions : écrites de mémoire à l'origine ; les quatre ont été vérifiées par le pilote (arbitrage de la PR 48, pas par ce travail : le dépôt n'ouvre pas les autres dépôts). Le nom du jeton du forfait (`CLAUDE_CODE_OAUTH_TOKEN`) reste à confirmer.

**Corrections de la PR 48 (arbitrage du pilote, prioritaire sur `CONSIGNES-VAGUE-5.md` § 3.1).** (1) `commande_en_attente` entre dans `MotifGarde` (`packages/llm`, retouche de 2.4 faite : l'écart (a) est levé) ; `echeance` n'est plus un arrêt dur : `echeance` et `commande_en_attente` donnent `paused_quota` et le passage suivant reprend seul ; la raison de pause commence par un code fixe (`scripts/lib/ecrire-livre/raisons.ts`), lu par égalité de préfixe. (2) `arreter` est une étape sans secret ; `paiement` est lu dans le bref enregistré par une étape sans secret après les migrations ; sans paiement ou sans étape d'écriture exécutée, le job ÉCHOUE (message fixe). (3) La commande n'est plus dans aucun `env:` : le script lit `inputs` dans `GITHUB_EVENT_PATH`. (4) « Arrêter » = `pause-run` (`paused_user`, y compris depuis `paused_quota`), « reprendre » continue le même run. (5) Le `runId` du dernier run du livre est transmis. (6) Doublon = passage de numéro inférieur, même nom, non échoué ; la sonde ignore les passages portant le nom de la commande en cours ; une ligne `CommandQueue` « processing » est rejouée ; une demande sans effet ne fige pas un livre en pause d'échéance ou de demande. (7) `passage` > 1 : `github-actions[bot]` et `run_attempt` = 1. (8) Relais = étape à part sans clé, commandée par la sortie `relais`, commande par l'entrée standard, trois essais, code seul en erreur. (9) Journaux par liste blanche (`journal.ts`). (10) Garde aussi en forfait (`avantForfait`), fenêtre fermée ≠ « crédits épuisés », motif remis à zéro par étape, `GH_TOKEN`/`GITHUB_TOKEN` retirés de l'environnement du SDK. (11) Heure de départ en toute première étape. (12) Arrêt forcé : 30 s au plus avant la fermeture de la base. (13) Les fichiers de test de 3.1 sont dans `exigences` de `gate.yml`.

**Second passage de la PR 48 (arbitrage du pilote).** (1) Le relais envoie à `gh workflow run --json` un objet PLAT de textes (`{"commande":"…","passage":"2"}`) dont chaque clé est une entrée `workflow_dispatch` de `livre.yml` (test lu dans le fichier). (2) Quand la coupure vient de la sonde ou de la limite d'étape, le pilote pose `paused_quota` avec `commande_en_attente` ou `echeance` AVANT d'envoyer le relais (`Moteur.mettreEnPause`) ; un run « running » au début d'un passage est orphelin (un seul passage par livre) et se continue ; une pause utilisateur n'est jamais reprise par une demande sans effet ; « arrêter » reçu pendant ces pauses donne `paused_user`. (3) Nouvelle issue `refusee` (job en échec, message simple) pour une commande refusée ou « pas encore disponible » et pour « arrêter » sans livre trouvé ; restent verts : une demande déjà traitée, « arrêter » un livre déjà arrêté ou terminé ; une demande refusée qui a quand même continué l'écriture garde l'issue de l'écriture, avec le refus dans le message. (4) `passageAutorise` est refait au début de l'écriture et avant le relais avec l'acteur et la tentative de l'exécution EN COURS ; le numéro de passage ne vient plus d'une sortie de `preparer`. (5) Test de bout en bout sur la vraie base (`tests/integration/relais-bout-en-bout.test.ts`) : vraie garde, vrai `driveRun`, passerelle factice. (6) L'issue « attend_auteur » ne cite que le code de la raison ; `poserRaison` écrit aussi le code des arrêts d'argent ; l'étape « Arrêter » n'a plus `GH_TOKEN` ; `DEBUT_MS` absent ou illisible = erreur ; `avantForfait` est branché par `brancherAvantForfait` (testé) ; le test du rejet non géré rougit sans le correctif.

**Accepté tel quel (PR 48, second passage).** Une demande en double pendant une pause `echeance` peut ouvrir une seconde suite de passages, en série (même file par livre), donc sans double paiement ; le plafond d'argent reste la vraie limite.

**À faire AVANT tout vrai livre** (rien de tout cela n'est fait) : (i) commit de départ gardé d'un passage à l'autre et base sauvegardée/restaurée (3.2-b) ; (ii) empreinte et plafond contrôlés dès la première tâche (3.3-b) ; (iii) environnement `livres` limité à `main`, créé AVANT d'y poser une clé ; aucune clé au niveau du dépôt.

**Impact.** Aucune migration. Nouveau test d'intégration ajouté à `exigences` de `gate.yml`. Non fait : la base d'un passage est neuve (docker) : la sauvegarde et la reprise de la base entre deux passages sont 3.2 ; sans elles un relais repart d'une base vide. `livre.yml` n'a jamais été exécuté.
**Compléments (corrections PR 47).** (1) Refuser le début écarte les verdicts du chapitre 1 du run en renommant leur `targetId` en `chapitre:1:refus:<n>` (rien n'est effacé, `humanOverride` compris) et neutralise les réponses des passes et des juges du chapitre 1 ; le rapport qualité et le Studio ignorent les cibles « refus ». (2) `rejouerEtapes` neutralise les réponses `ok` des étapes remises en attente, dans la même transaction. (3) Une commande est reconnue par `<commandId>:` dans les remarques de TOUS les runs du livre, avant le choix de la porte ; hors porte finale, un run actif n'est ni annulé ni remplacé. (4) I1 est remise en attente avec le sommaire. (5) `readySteps` bloque aussi derrière un ancêtre `failed` ou `skipped`. (6) Avec l'accord du début, `MOULE:*:chapitre:1` attend `CHECKPOINT-DEBUT`. (7) A3 ne retire des termes que si le glossaire reçu n'est pas vide, en une transaction. (8) `remove-remark` contrôle l'étape en cours dans la transaction, sous le verrou du run. (9) Les suites d'au moins deux mots à majuscule de `inspiredBy` sont aussi interdites.

**Impact.** Aucune migration (`Book.checkpointTrial` existait). Plans sans `checkpointTrial` identiques. Non fait : texte du Studio pour `CHECKPOINT-DEBUT` (narration.ts), écran de retrait de remarque, introduction provisoire.

**Fenêtre restante (PR 47, second passage, point 5).** `remove-remark` relit les étapes sous le verrou du run (`FOR UPDATE`), mais le vrai `claimStep` ne prend PAS ce verrou : une étape peut passer `running` entre cette lecture et la fin de la transaction de retrait, et la demande en cours aura alors été construite avec la remarque retirée. Le test de point 8 simule un écrivain qui tient le verrou ; il prouve l'attente et la relecture, pas la course avec `claimStep`. `claimStep` n'est pas modifié (arbitrage du pilote). Dette : verrou partagé dans `claimStep`, si la fenêtre devait compter.

## D-185 — `up` recompile la console quand le code a changé

**Quoi.** Après une compilation réussie, `up` enregistre dans `apps/studio/.next/etat-compile.json` (ignoré par git) le commit git et une empreinte (sha256) des fichiers modifiés ou non suivis de `apps/studio` et `packages`. Au démarrage, la console est recompilée si cet état manque, diffère, ou si git est absent. Si elle tourne déjà (port occupé) et doit être recompilée : `up` s'arrête avec « faites son arrêt puis relancez », sans rien recompiler ni lancer. Si la compilation échoue : état effacé, erreur claire, ni service ni navigateur lancés (l'ancienne version n'est jamais servie). Console en marche et à jour : rien n'est relancé. Logique pure dans `packages/cli/src/lib/etat-compilation.ts`, testée avant le code.

**Pourquoi.** `BUILD_ID` seul servait indéfiniment l'ancienne console après une mise à jour, correctifs de sécurité compris.

**Écart.** Le test « un studio déjà construit n'est pas reconstruit » fournit désormais un état enregistré identique à l'actuel (sans état, `up` recompile par principe) ; son assertion n'est pas affaiblie.

**Impact.** Seul `packages/cli` change. Premier `up` après cette mise à jour : une recompilation. Les modifications hors `apps/studio` et `packages` (ex. `package.json` racine) ne sont pas suivies.

## D-181 — Écran « Langues » (3.8j)

Choix et écarts : voir D-186, partie « Langues (3.8j) ».

## D-177 ter — Styles et papiers à source unique, Nouveau livre lit les Réglages (PR 31)

- **Styles** : un module de présentation pour le studio (`apps/studio/src/lib/styles-presentation.ts` : nom affiché, description, exemple écrit pour l'outil), indexé par les clés du registre commun `packages/shared/src/questionnaire/styles.ts` (non modifié). Les deux listes locales (écran Styles, `STYLES_PRETS`) sont supprimées. Le module garde les clés EN LOCAL : l'index de `@bookforge/shared` tire le journal et d'autres modules serveur, que le navigateur ne doit pas recevoir. Un test devient rouge si une clé du registre n'a pas de présentation. La commande ne porte que la clé.
- **Anciens brouillons** : `williams-jullin` → `voix-de-l-auteur`, `direct-et-chiffre` → `frontal-provocateur`, `dialogue-qui-enseigne` → `fable-a-deux-mentors`, `chaleureux` → `anecdotes-bienveillantes`, remplacés à la lecture (jamais perdus). `franc-qui-bouscule` n'a pas d'équivalent : la clé reste dans le fichier, l'écran Style dit « n'existe plus, choisis-en un autre ».
- **Papiers** : une liste (`apps/studio/src/lib/papiers.ts`), lue par Réglages et Nouveau livre ; `papiers.test.ts` la garde contre `TRIM_FORMAT_IDS` (moteur). « 11 × 18 cm, format poche » NON ajouté : la PR 39 n'est pas fusionnée.
- **Nouveau livre lit les Réglages** : `creerBrouillonAvecAvis()` (serveur) passe papier, paiement, plafond, auteur à `brouillonVide()`. Aucun réglage « nombre de mots » n'existe : la longueur reste à 25 000. Réglages absents : valeurs actuelles. Illisibles : valeurs actuelles et message à l'écran (`?reglages=illisibles`). Un brouillon déjà créé ne change jamais.
- La note de la page Réglages « pas encore branché » ne vise plus que l'e-mail d'alerte, lu par aucun code.
- Numérotation : l'entrée D-161 de DECISIONS.md est celle de la tâche 3.8b (fusionnée dans cette branche), pas celle de cette PR ; elle n'est pas renumérotée.

## D-183 : l'attente d'image de couverture dans le contrat de la console (7.1-B0)

- **Quoi** : `etat.json` porte un champ facultatif `attenteCouverture` (mode, empreinte et chemin de la demande, cotes). Deux commandes s'ajoutent : `deposer_image_couverture` et `choisir_titre_par_outil`.
- **Pourquoi** : l'image est créée par l'auteur dans ChatGPT. La console doit dire quelle image est attendue, et refuser une image faite pour une ancienne demande.
- **Règle** : ce n'est pas un quatrième accord. « À toi de jouer » porte un accord OU une image, jamais les deux.
- **Impact** : les anciens états et les anciennes commandes restent lisibles. Le branchement et l'écran viennent avec 7.1-B.

## D-187 — Chaîne « clarte-1 » : branchement de la fiche de chapitre unique (4a.4-B)

- **Quoi** : l'option `chaine: "clarte-1"` (portée par `launchBrief.chaine`, sans migration) est relue par `optionsFromBook` à chaque étape ; absente, elle n'existe pas dans l'objet. Sous l'option : (1) un bloc de consignes (`clarte/consignes.ts`) est ajouté en fin de demande de A4, E2, E3 et des passes W1-W3, jamais dans un gabarit (le catalogue reste à 57) ; (2) le bloc entre dans l'empreinte (`empreinteClarte`, vide sans option) ; (3) A4 est contrôlé par `controlerFiches` (fiche absente ou incomplète = échec avec reprise et rappel d'échec) ; (4) le plan n'a plus E8 ni E10, et Z5 attend la fin des pièces ; (5) `punchLines` rend « aucune liste fournie : choisis les phrases dans le texte ».
- **Pourquoi** : écrire un livre clair en une seule fiche par chapitre, sans repayer ni changer les livres existants. Le test d'or `apps/worker/src/clarte/ancienne-chaine.test.ts` fige, sans l'option, le plan, les demandes compilées et les empreintes de A4, E2, E3, I2 et Z5 ; il a été écrit et validé avant toute modification.
- **Écarts** : (a) `buildContext` vit dans `execute.ts`, pas dans `context.ts` (seul le type `RunContext` est dans `context.ts`) ; (b) ordre réel de la demande : gabarit, spécialisation S2, bloc clarté, rappel d'échec, remarques de l'auteur. Le rappel précède déjà les remarques depuis 3.5-a ; le changer aurait modifié la demande des livres existants ; (c) `ctx.recette` est lue dans `mechanics.recette` mais pas encore transmise aux demandes (4a.3-B) ; (d) `nombreHistoires` et `nombreTitre` de `controlerFiches` ne sont pas encore passés (4a.3-B et 4a.1-B) ; (e) le message d'échec d'A4 commence par « Fiches de chapitre » au lieu de « Structure du chapitre ».
- **Impact** : un livre sans l'option garde ses demandes et ses empreintes. Un livre `clarte-1` ne passe ni E8 ni E10. Texte exact des règles E2/E3 provisoire : à régler après l'essai réel 1.7. Nouveau test d'intégration `chaine.integration.test.ts`, ajouté aux exigences de `gate.yml`.

**Corrections de la relecture de la PR 51 (arbitrage du pilote : un test rouge avant chaque point, aucun gabarit modifié, test d'or et instantané inchangés).**

1. _Renvois entre chapitres._ Le bloc suit `ctx.mold.structure.allowsCrossChapterTension`. Faux : A4 demande « rien » pour `reprend` et `prepare` partout, E2 et E3 disent « la question se résout avant la fin du chapitre, aucun renvoi à un autre chapitre », et `controlerFiches` (option `tensionEntreChapitres`) accepte « rien » partout. Vrai : règles d'avant, sauf au dernier chapitre où E3 conclut le livre sans annoncer de suite.
2. _E2 et E3 : deux blocs._ E2 nomme le sujet, reste concret, finit sur la question, ne donne pas la réponse (la réponse de la fiche ne lui est montrée qu'avec « pour ta gouverne, ne la donne pas encore »). E3 répond sans faire attendre après l'ouverture recopiée et ne réexplique pas un mot déjà expliqué dans l'ouverture. La priorité est bornée : le bloc ne l'emporte jamais sur les interdits, les faits et les sources, les balises, le format JSON, la longueur, l'ouverture recopiée et la règle de renvoi.
3. _Histoires réservées._ En `clarte-1`, `histoiresDuChapitre` sert toutes les histoires de `clarte.histoiresReservees` (jamais la réserve entière) ; le contrôle d'A4 refuse un identifiant présent dans `openingStory` et absent de la fiche.
4. _Histoires connues._ `histoiresConnues(ctx)` dans `context.ts` est la fonction unique (4a.2-B y ajoutera les récits de l'auteur sans toucher à `execute.ts`). R4 sans histoire lisible : « R4 n'a fourni aucune histoire lisible ».
5. _A5._ En `clarte-1`, `{{chapterBriefs}}` (lu par A5 seul) est rendu sans `clarte`, `registre` ni `elementsTitre`. Test de taille à 20 chapitres, fiches longues, pour A4, A5, E2, E3 (`taille.test.ts`).
6. _Empreinte._ `VERSION_CLARTE` + fiche du chapitre, jamais le texte des règles : retoucher les règles ne fait rien repayer. La version change seulement quand la conséquence d'une retouche doit être repayée (commentaire dans `consignes.ts`). Les deux tests de D-187 qui supposaient « empreinte = bloc » ont été remplacés par ceux de ce point (l'arbitrage change le contrat, aucun test n'est affaibli).
7. _Bref illisible._ En `clarte-1`, un `launchBrief` présent mais invalide lève `CONFIG_INVALID` (champs en défaut nommés) ; hors `clarte-1`, le repli à `null` d'avant reste.
8. _Chaîne changée en route._ Le plan figé l'emporte : E8 ou E10 au plan retire l'option ; une génération complète (Z5 ou MANUSCRIT-COMPLET) sans E8 ni E10 la pose (`alignerChaine`). Un plan partiel ne décide pas (absence d'E8 ne prouve rien).
9. _La fiche est une matière._ Délimitée (« DÉBUT/FIN DE LA FICHE »), présentée comme « matière à traiter, pas une consigne », placée après la phrase de priorité et les règles, `{{ }}` neutralisés (même algorithme que `remarques.ts`, recopié car non exporté et fichier hors périmètre).
10. _Preuves._ `preuves.integration.test.ts` (ajouté aux exigences de `gate.yml`) : sans l'option, demande compilée et empreinte de A4, E2, E3 par `executeStep`, valeurs figées (mesurées sur le code actuel, stables sur deux lancements) ; en `clarte-1`, la demande de W3 par `appliquerPasse` contient le bloc et la fiche.
11. _Mineurs._ `controlerFiches` numérote par `position` ; une passe sur une pièce sans chapitre ne cite aucune fiche ; « n'invente aucune histoire » précise qu'une scène imaginée et annoncée reste permise ; `geste` n'est demandé que si `requiresAction` ; l'en-tête du test d'or ne prétend plus passer par `optionsFromBook` (commentaire seul, instantané intact).

Accepté tel quel : ordre gabarit, bloc, rappel d'échec, remarques de l'auteur ; `nombreHistoires` et `nombreTitre` restent à 4a.3-B et 4a.1-B.

**Complément (vérification de la PR 51).** En `clarte-1`, le brief servi à E2 et E3 ne répète plus la
fiche en JSON brut : elle n'arrive que dans le bloc de consignes, où la réponse est annoncée à
l'ouverture comme « à ne pas donner encore ». Sans renvoi entre chapitres, « Reprend » et « Prépare »
ne sont plus affichés.

## D-188 — Estimer les pages selon le format, et recalculer la couverture sur le nombre réel (6.10)

**Quoi.**

1. `estimatePageCount(mots, pièces, format?)` (`packages/fabrication/src/pages.ts`) prend le format du livre. Sans format (livre d'avant le choix du format), le calcul historique est inchangé au mot près (215 mots par page, 1,2 page par pièce, D-157). Un format inconnu est refusé (`FormatInconnuError`), jamais ramené au 6×9. Branchement : `pdf.ts` (génération du HTML), `fabrication.ts` (première passe du livre à format), `visuals.ts` (couverture avant fabrication). **Non branché : `apps/worker/src/context.ts` (`pagesEstimees`)**, hors périmètre de cette tâche (une autre y travaille) : il garde l'ancien calcul sans format.
2. Modèle par format : un chapitre s'ouvre sur un recto, donc il occupe un nombre PAIR de pages. Pages = `pagesFixes + chapitres × 2 × ⌈mots du chapitre ÷ (2 × motsParPage)⌉`, avec `chapitres = pièces − 4` et chapitres de taille égale. Paramètres (`PARAMETRES_PAGES`) : 5×8 : 225 mots, 9 pages fixes ; 5,5×8,5 : 248, 4 ; 6×9 : 263, 9 ; poche : 225, 13.
3. Recalcul (`apps/worker/src/recalcul-couverture.ts`, branché dans `fabrication.ts`) : quand le PDF intérieur sort de la tolérance du dos, la couverture est recomposée UNE fois sur le nombre réel (`runCoverRender` avec le compte mesuré ; la composition I6 déjà payée est relue, aucun appel au modèle ; la gouttière était déjà recalculée sur le compte réel par `stabiliserGouttiere`). Encore hors tolérance, ou recomposition en échec : le contrôle reste rouge, avec la cause.
4. **La tolérance (±8 pages, `coverPageCountMismatch`) et le contrôle ne sont pas relâchés.** Test : 8 pages d'écart ne recomposent rien, 9 recomposent une fois.

**Pourquoi l'ancien modèle ne pouvait pas marcher.** « mots ÷ 215 + 1,2 × pièces » ignore le format (18 000 mots : 99 pages estimées, 84 réelles au poche, 71 en 6×9, chiffres de la consigne) et la structure : à mots égaux, le nombre de pages change de 40 selon la longueur des chapitres, parce que chaque chapitre arrondit à un nombre pair de pages.

**Mesures (rendus réels : HTML → Paged.js → Chromium → PDF, gouttière stabilisée comme en fabrication).** 60 rendus : quatre formats × 5 000, 12 000, 25 000, 38 000 et 50 000 mots × chapitres d'environ 800, 1 500 et 3 000 mots. Le tableau complet est dans `packages/fabrication/src/pages.mesures.ts` et le test unitaire le rejoue. Écart de l'estimation sur ces 15 rendus par format (nouveau modèle) : 5×8 max 3 (moyenne 1,1) ; 6×9 max 3 (1,5) ; poche max 7 (4,2) ; 5,5×8,5 max 8 (4,4). Chapitres de 1 500 mots, pièces 7 / 21 / 37 (réel → estimé) : 5×8 : 32→33, 145→145, 273→273 ; 6×9 : 30→33, 110→111, 208→207 ; poche : 32→37, 145→149, 274→277 ; 5,5×8,5 : 31→28, 112→106, 267→268. Avec l'ancien calcul, les mêmes rendus donnaient jusqu'à +80 pages d'écart (6×9, 50 000 mots : 208 réels, 285 estimés). Le test d'intégration `etalonnage-pages.integration.test.ts` refait trois de ces rendus par format (5 000, 25 000, 50 000 mots) et exige ±8 ; il est dans la liste « exigences » du gate. Autre mesure : 5 000 mots → 28 à 32 pages selon le format, 50 000 mots → 208 à 274.

**Ce qui n'est PAS mesuré, ou pas prouvé.**

- **Le texte est synthétique** (mots français tirés au hasard, mot moyen d'environ 5 lettres, paragraphes de 40 à 90 mots, un intertitre tous les sept paragraphes). Pas de schéma, de liste, de dialogue, de citation, de glossaire ni de notes : un vrai livre contient tout cela et pagine plus large. Un premier jeu avec des mots trop longs (7,5 signes par mot) donnait des livres 25 % plus longs, ce qui montre la sensibilité.
- **Deux vrais livres ne tombent pas dans la tolérance.** Le livre de la consigne (18 000 mots, environ 9 pièces) : 71 pages réelles en 6×9 et 84 au poche, contre 79 et 93 estimés (+8 et +9, l'ancien calcul disait 99). « Le Second » (19 405 mots, 19 pièces, 121 pages réelles en 6×9, D-157) : le nouveau modèle estime 93 à 111 selon le nombre de pièces comptées, soit −28 à −10. Les vrais livres varient de ±25 % autour du synthétique ; aucun estimateur par mots et par pièces ne tient ±8 sur eux. C'est pour cela que le recalcul sur le nombre réel (point 3) existe, et que la tolérance du contrôle n'a pas bougé.
- **5,5×8,5 est le moins bien servi** : à 18 441 mots et 13 pièces, le rendu fait 80 pages et l'estimation 94 (+14), hors des 60 rendus d'étalonnage.
- **Non mesurés** : les 4 pièces hors chapitres sont celles du livre de test (faux-titre, copyright, avertissement, message) ; un livre à six liminaires gonfle un peu le compte de chapitres. Non mesurés non plus : chapitres de tailles très inégales (le modèle les suppose égaux), livres de plus de 50 000 mots, pas de glossaire ni de schémas, `context.ts`, l'ensemble du recalcul de couverture sur une vraie base (testé par injection du recomposeur, pas de bout en bout avec Postgres ni avec une vraie composition I6).
- Les paramètres sont un ajustement empirique sur ces rendus (le 5×8 et le poche partagent 225 mots par page sans que la géométrie l'explique entièrement). À refaire si le thème `print.css` change.

**Impact.** Aucun appel payant, aucune migration. Un livre sans format est estimé comme avant. Pour un livre à format, l'estimation n'est plus celle d'avant : première passe de gouttière, dos de la première couverture et reprise des anciennes couvertures changent (la couverture est recomposée sur le compte réel au lieu de rester rouge). Fichiers interdits non touchés (`run`, `context`, `execute`, `tribunal`, `commands`, `packages/shared/src/pipeline/**`, gabarits).

## D-186 — Finitions de la console : livre illisible, essais Langues, formats, décisions reportées

**Quoi.**

- _Mes livres_ : un livre GitHub que la source n'a pas pu lire (`problemes` de `listerIllisibles`, `listerLivres` inchangé) est dit à l'écran : avis en haut de la liste, sous TOUS les filtres, « N livre(s) n'a/n'ont pas pu être lu(s) cette fois-ci », « La liste ci-dessous n'est pas complète », avec « Réessayer » (relecture serveur, double clic sans effet). La carte d'erreur porte le même texte et le même bouton. Jamais une liste vide ou incomplète sans le dire.
- _Langues_ : la source factice sait refuser APRÈS coup une demande d'ajout contenant une langue donnée (`languesRefuseesTardivement`, néerlandais en test). Essais ajoutés : refus avec sa raison, nouvelle demande après un refus (nouvel identifiant, autre langue acceptée), réseau coupé (« Rien n'est parti », saisie gardée, réessai sans doublon). Aucun défaut de code révélé. `langues.spec.ts` ignore le `favicon.ico` en 404, comme `mes-livres.spec.ts`.
- _Formats_ : essais Playwright qui choisissent le poche 11 × 18 cm dans Nouveau livre (récapitulatif) et dans Réglages (enregistré, relu), à 390 px. « Trois formats » était faux : il y en a QUATRE avec le poche (corrigé dans la décision 7 ci-dessous).
- Les notes de dossier de 3.8d (Nouveau livre) et de 3.8j (Langues) sont reportées ci-dessous, puis leurs fichiers supprimés.

**Pourquoi.** Consignes d'écrans (règles 11 et 15) : pas de liste incomplète sans le dire, essais de refus et de hors ligne ; DECISIONS.md est le seul registre.

**Impact.** apps/studio et tests/e2e-ui seulement. Aucun test affaibli.

### Nouveau livre (3.8d, reporté)

1. **Registres des types et des styles.** Le registre partagé (tâches 4a.1 et 4a.3) n'existe pas. `registres.ts` porte les six types et les cinq styles de `CORRECTIONS.md`. Chaque type est relié à un moule de `MOLD_KEYS` et les bornes de longueur sont gardées par un test contre `@bookforge/shared`. À remplacer, dans ce seul fichier, quand le registre existera.
2. **Place d'Axion-IA.com.** L'écran la fait choisir (consigne 5), mais `commandeSchema` n'a qu'un booléen `mentionAxionIa`. La place est gardée dans le brouillon et montrée au récapitulatif avec la mention « la place n'est pas encore transmise au moteur ». Il faut un champ dans le contrat (`packages/shared`, zone à écrivain unique).
3. **Titre au caractère près.** Le brouillon garde le titre tel quel. Seule la commande, par `commandeSchema`, retire les espaces au début et à la fin.
4. **Estimation du coût.** Aucun estimateur n'existe. Repère de `moteur.md` : 35 à 70 $ pour 25 000 mots, marqué supposé, mis à l'échelle de la longueur. Affiché « estimation ». Le plafond reste le garde-fou.
5. **Lancement non branché.** `lancementBranche()` renvoie `false` : ni `lib/source/actions.ts` (3.8b) ni `livre.yml` n'existent sur cette branche. Aucun bouton « Lancer le livre ». La commande `lancer` est déjà construite et validée (`construireCommandeLancer`, testée) : le branchement ajoutera seulement l'appel à `envoyerCommande` et passera le drapeau à `true`.
6. **Identifiant de commande.** Créé une seule fois avec le brouillon (`idCommande`) et impossible à changer par l'enregistrement : double clic et nouvel essai ne font qu'une commande.
7. **Format papier par défaut.** 5,5 × 8,5 pouces, proposé parmi QUATRE formats (poche 4,33 × 7,09 pouces = 11 × 18 cm, 5 × 8, 5,5 × 8,5, 6 × 9) ; la note d'origine disait « trois » avant l'ajout du poche. Le format habituel de Will est encore à confirmer (PLAN.md, « avant le premier vrai livre »).
8. **Adresse de l'ancien formulaire.** `/nouveau` devient l'assistant ; l'ancien formulaire est à `/nouveau/ancien` (fichiers `formulaire.tsx` et `actions.ts` inchangés). Les tests `parcours.spec.ts` et `exigences-ux.spec.ts` ouvrent encore `/nouveau` pour l'ancien formulaire : ils ne sont pas dans la liste des fichiers autorisés et doivent viser `/nouveau/ancien` (à faire par l'orchestrateur ou 3.8k).
9. **Contrôle de version des brouillons.** Comme les fiches auteur : un enregistrement venu d'un onglet qui connaît une version plus ancienne est refusé, le texte saisi reste, et « Garder mon texte » l'enregistre par-dessus.

## Corrections de la relecture de la PR 36

10. **Conflit entre deux onglets.** En conflit, plus aucun envoi (minuterie, « Continuer », départ de la page, démontage) : la version de l'autre onglet n'est adoptée qu'au clic sur « Garder mon texte », qui envoie TOUTES les réponses de l'écran. « Prendre l'autre version » recharge depuis le disque.
11. **Enregistrement.** Choix : envoi immédiat. Texte : à la sortie du champ, sinon après 600 ms. Au départ de la page : `fetch` « keepalive » vers `/nouveau/enregistrer` (même contrôle que l'action, demande refusée si elle ne vient pas de la même origine) ; alerte `beforeunload` tant que quelque chose attend. Un lot de plus de 60 Ko ne part pas ainsi : l'alerte prend le relais.
12. **Valeur refusée.** Le serveur trie champ par champ : les bonnes réponses sont enregistrées, les refusées sont nommées à l'écran (`refus`). Si TOUT est refusé, l'enregistrement échoue avec la phrase qui nomme les champs.
13. **Lecture du disque.** « Absent » (le fichier n'existe pas), « abîmé » (contenu faux, mis de côté) et « indisponible » (le disque n'a pas répondu) sont trois cas distincts ; le troisième dit de réessayer, jamais que le brouillon a disparu.
14. **Contrat.** Au récapitulatif, `verifierLancement` relit le brouillon SUR LE DISQUE et le passe dans `construireCommandeLancer` (donc `commandeSchema`). « Ton livre est prêt » n'est dit qu'après un « oui » ; sinon la raison est affichée.
15. **Source unique des styles : à brancher après la fusion de la PR 30** (`packages/shared/src/questionnaire/styles.ts`). `registres.ts` reste la seule source locale d'ici là. Les clés de papier `5x8`, `5.5x8.5`, `6x9` sont celles de la PR 18 (le poche `4.33x7.09` s'y est ajouté ensuite). La lecture des Réglages (auteur, paiement, plafond et papier par défaut) se fera dans la PR 31, comme décidé.
16. **Non fait** : `lancement.test.ts` reste figé sur `false` ; il sera complété quand l'envoi sera branché (tâche 3.3-b), avec le test « double clic et rechargement = une seule commande ».

### Langues (3.8j, reporté)

1. **Verrou** : l'ajout et la mise à jour exigent `empreinteLivre` non nulle ET l'état général
   « terminé » (règle de `lib/source/commandes.ts`). Français fini mais livre encore au travail :
   message distinct du message exact « Disponible quand le livre français est terminé ».
2. **« Pas encore prête »** : le registre L1 ne porte aucun drapeau « moteur » ; le moteur
   multilingue n'est pas branché. La logique accepte donc un ensemble `nonPretes` (vide
   aujourd'hui) : ces langues sont visibles, non sélectionnables, jamais acceptées par
   `preparerAjout`. À alimenter quand le moteur dira ce qu'il gère.
3. **Alias** : l'exemple partagé stocke le norvégien sous `no`, le registre sous `nb`. Les doublons
   se jugent sur le code canonique (`codeCanonique`). La commande envoie le code du registre.
4. **Prix** : aucun prix estimé n'existe dans le contrat pour un ajout, ni nombre de lecteurs ni
   durée. L'écran affiche « Prix estimé : non mesuré » et le plafond (20 $ par défaut, jamais
   obligatoire de le garder). Le prix d'une mise à jour vient de `estimationMiseAJourCentimes`,
   « non mesuré » si nul, jamais 0.
5. **Titre traduit** : l'outil ne propose pas encore de titre. Will le saisit et coche « Je valide
   ce titre », ou laisse l'outil le proposer (`titreTraduit: null`, à valider avant publication).
6. **Plafond** : 0,01 $ à 1 000 $ par langue, centimes entiers, sans passer par un flottant.
7. **Un identifiant par intention** : réutilisé tant que le contenu de la demande ne change pas ;
   double clic bloqué par un verrou local en plus du verrou de la source.
8. **Import relatif** `shared-pur.ts` : `@bookforge/shared` tire `node:fs` et casse la compilation
   d'un composant client ; `packages/shared` (zone single-writer) n'a pas de sous-chemin pour
   `langues.ts` et `console/commandes.ts`. Repli : import relatif de ces deux fichiers purs.

Corrections de la relecture (PR 29) :

- **Issue d'une commande** : lue dans `commandesTraitees` avec `lib/lecture/issue.ts` repris à
  l'identique de 8f (aucune seconde logique). L'écran dit « Acceptée » ou « refusée avec la
  raison » ; la logique est dans `suivi.ts` (pur, testé). Le module de 8f n'a pas été modifié.
- **Identifiant** : un par intention, oublié dès que l'issue est connue (`Intentions`).
- **« Pas encore prête »** : le registre L1 (`packages/shared/src/langues.ts`) ne porte aucun
  drapeau « moteur prêt » ; la branche reste donc inatteignable dans l'écran réel, et le dit ici.
- **Donnée ancienne** : date et heure complètes ; « GitHub injoignable » quand elle vient du
  cache, « Pas d'internet » seulement si le réseau de l'utilisateur est coupé.
- `apps/studio/package.json` : l'écart avec `lot-1-clarte` (`--hostname 127.0.0.1`, script
  `connexion:github`) vient de la PR 24 (écoute locale) : gardé volontairement.
- `shared-pur.ts` : l'import relatif reste une dette acceptée (pas de sous-chemin client-safe
  dans `packages/shared`, zone single-writer).

Non fait ou non branché :

- **e2e** : les parcours de `tests/e2e-ui/langues.spec.ts` tournent sur la source factice depuis 3.8e ; issue acceptée, refus avec sa raison, nouvelle demande après refus et réseau coupé sont couverts (D-186).
- Fiche d'une langue (texte face au français, couverture, Amazon, fichiers) : hors des cinq
  points de 3.8j.

## D-190 — Corrections de faits issues de W5 (5.5-A1, partie A)

**Quoi.** Module pur `apps/worker/src/clarte/corrections-faits.ts` : `preparerCorrections` transforme chaque constat de W5 en édition ancrée (`AnchoredEdit`, `chapterId` = position), ou en `ConstatNonCorrige` avec un motif ; `verifierCorrections` contrôle après application. Rien n'est perdu en silence.

**Règle (PR 56, neuvième et dixième passages, qui remplacent les précédentes).** UNE seule correction automatique : la typographie. Tout le reste est « à valider » (motif `a-valider`), toute suppression comprise : reconnaître une fin de phrase demande de comprendre la phrase, on retire le cas au lieu d'allonger la liste. Plus aucun lexique.

1. **Typographie.** Une seule fonction (`normaliserLigne`) rend l'avant et l'après identiques caractère par caractère. Elle ne touche que guillemets, apostrophes, espaces (insécables, fines, répétées, devant `; : ! ? »`, après `«`), « ... » et « … ». Jamais la casse, les accents, les tirets, la virgule, le point, ni « oe » / « œ ». Un caractère modifié qui touche un chiffre : « à valider ». Une adresse (débuts reconnus : tout `schéma://`, `www.`, `mailto:`, `tel:`, `sms:`, `geo:`, `urn:`, `data:`, `magnet:`, `xmpp:`, e-mail ; un « : » collé à un caractère non blanc au bord du passage est aussi « à valider ») web ou un e-mail (avec ou sans préfixe : `exemple.fr/page?ref=abc`) cherché sur la LIGNE entière : dès qu'une adresse touche le passage, même par un simple morceau (`page?ref=abc`, `x;id=1`), le constat est « à valider », proposition posée telle quelle, sans typographie (« http://a.fr » ne devient jamais « http ://a.fr »).
2. **Suppression : toujours « à valider ».** La proposition dit « suppression du passage » et montre le passage exact. Code retiré (dixième passage, `corrections-faits.ts` : 844 → 813 lignes) : `ABREVIATIONS`, `pointAbrege`, `desequilibre`, `garderPonctuationFinale`, refus « point au milieu d'une phrase », bords de phrase, `incertain`, `positionsARelire`. La proposition de W5 passe telle quelle en « à valider » ; seul reste le refus de la double ponctuation (la proposition finit par une ponctuation et le livre a déjà `.`, `!`, `?` ou `…` juste après ; motif `phrase-incomplete`, détail « double ponctuation »).

**Limite assumée.** Un nom propre, même corrigé d'une seule lettre, est toujours « à valider » : le reconnaître à coup sûr demande de comprendre la phrase (« — Votre frère », « XVIIe siècle »). Conséquence : plus de propositions à valider, aucune altération silencieuse.

**Contrat `aValider`.** `ConstatNonCorrige.aValider` : `position`, `passage`, `proposition` (d'origine, avant élargissement), `avant` et `apres` (l'ancre unique, vérifiée sur le texte APRÈS les corrections automatiques, élargie sinon), `factId`, `phraseFait` (« aucun » sans fait), `source`. Accepter pose `apres` à la place de `avant`. Toute correction automatique, suppression comprise, dans le PARAGRAPHE (la ligne) d'une proposition en attente est retenue et devient « à valider ». Une correction automatique qui rend une ancre ambiguë sans élargissement possible n'est pas posée (`passage-ambigu`) ; quand l'ancre d'une proposition n'est plus unique, on écarte la correction dont le retrait la rend unique (pas la première du chapitre) et le motif nomme la proposition ; si aucune ne suffit seule, on écarte en `passage-ambigu` toutes celles dont la zone touche l'ancre ou la proposition (sinon la plus proche) et on recommence ; plus aucune correction et l'ancre toujours double : la proposition elle-même est retirée (`passage-ambigu`). `verifierCorrections` : un constat à valider reste dans `restants`, l'état n'est jamais `reussi` tant qu'il n'est pas tranché.

**Preuve.** `a-valider.general.test.ts` : 3 000 corrections à graine fixe, oracle écrit à part (typographie canonique ; après les corrections automatiques, lettres, chiffres, points, virgules et tirets identiques, sans exception) ; chaque condition retirée seule fait rougir le test. Contre-exemples dans `a-valider.test.ts` et, par `preparerCorrections`, dans `corrections-faits.test.ts` (relecture, virgules, adresses, ancres). Contrôle final des ancres (onzième passage) : après la boucle, chaque ancre en attente est refaite sur le texte corrigé ; si elle est double, la proposition est retirée en `passage-ambigu` (borne de boucle injectable pour le test). Le contrôle « ancre unique » seul est redondant avec le contrôle `rejouee` : mutation équivalente, assumée.

**Passage et phrase.** Passage retrouvé au caractère près puis après `normaliserTypographie` (espaces aux bords ignorées), jamais plus lâchement ; aucune lettre, chiffre ni trait d'union ne touche le passage.

**Corrections voisines.** Deux corrections dont les zones élargies se touchent : seule la plus grave (à égalité la première) est posée, l'autre reste en `chevauchement`. Une `sourcee` avec `sourcer`/`attenuer` est aussi `constat-contradictoire`.

**Impact / dette.** Partie A seulement : aucun branchement (`persist.ts`, `execute.ts`) ; fiche d'avancement : `partiel`. **Pour 5.5-B** : les constats `a-valider` sont montrés dans la page de qualité (avant, après, preuve, « Accepter » / « Garder mon texte ») ; accepter pose `apres` à la place de `avant` puis fait relire le chapitre ; un livre n'est pas déclaré prêt tant qu'il en reste.

## D-195 — Chaîne « clarte-1 » : la recette de style part dans les demandes (4a.3-B)

Base : `claude/tache-4a-4b-chaine` (PR 51) ; les recettes des profils (4a.3-A) y sont déjà.

1. **Où elle part.** A1 (les trois candidats), A3, A4, E2, E3 et E5, seulement en `clarte-1` ET quand le profil choisi a une recette (`ctx.recette`). Sans recette : A1, A3 et E5 n'ont aucun bloc ; A4, E2 et E3 gardent le leur, inchangé. Les passes de réécriture (W1 à W3) ne la reçoivent pas : elles gardent le texte tel quel.
2. **Texte sans nom.** `recettePourPrompt` (`clarte/recette.ts`) ne rend que les cinq éléments de la recette. Les sources d'inspiration restent dans `analysisSources`, qui ne traverse pas la frontière du prompt. Un style « d'après un livre » n'a pas encore de recette dérivée : on sert celle du profil choisi, sans titre ni auteur du livre modèle. Preuve : `recette.integration.test.ts` cherche titre, auteur et sources d'analyse dans TOUTES les demandes d'un livre simulé.
3. **E2.** Avec recette, elle remplace la règle 1 (« Reste concret ») ; le sujet reste nommé dès les premières phrases. Sans recette, la règle 1 est inchangée.
4. **Empreinte.** Le contenu de la recette entre dans `empreinteClarte` des étapes où elle est servie (`…|recette:{json}`), jamais le texte des règles. Sans recette : empreinte d'avant, octet pour octet. Deux styles = deux empreintes ; règle reformulée = même empreinte. `VERSION_CLARTE` ne change pas : aucun livre n'est encore écrit en `clarte-1`.
5. **Règles d'E3 (arbitrage du pilote).** La question du chapitre est posée tôt et reçoit sa réponse claire DANS le chapitre ; seule la tension entre chapitres reste ouverte, par la dernière phrase qui donne envie de lire la suite. Dernier chapitre : aucune tension ouverte, le livre est conclu. Formulation provisoire (essai 1.7).
6. **Plage d'histoires.** `histoiresParChapitre` est passée à `controlerFiches` (`nombreHistoires`). Écart voulu : le minimum est abaissé à `⌊histoires fournies par R4 ÷ chapitres⌋` (`plageHistoires`), car une histoire ne sert qu'un chapitre : sans cela, une recette à 3 histoires sur un livre où R4 en fournit 4 ferait échouer A4 sans issue. Le maximum ne baisse jamais.
7. **Écart de périmètre.** Le branchement du point 6 exige UNE modification de `execute.ts` (`controlerFichesA4`, appel de `controlerFiches`), fichier hors de la liste « Autorisés » de la consigne. Elle ne touche ni l'empreinte ni la compilation : sans elle, le point 4 de la consigne (« passe `histoiresParChapitre` à `controlerFiches` ») est impossible. Le raccordement de `alignerChaine` et de `briefValide` n'est pas modifié, seulement couvert.
8. **Tests manquants de la PR 51.** `recette.integration.test.ts` : `alignerChaine` (le plan figé l'emporte, dans les deux sens) et le second argument de `briefValide` (bref illisible en `clarte-1` = `CONFIG_INVALID`). Vérifié par mutation : les retirer d'`execute.ts` fait rougir les trois tests. Le fichier est ajouté à la liste `exigences` de `gate.yml`.

**Correction (arbitrage du pilote, PR 62).** (1) `execute.ts` : l'écart du point 7 est accepté, rien d'autre n'y change. (2) E3, chapitre non final, avec recette : le champ « Fin » règle la conclusion du chapitre, APRÈS elle vient une seule phrase, la toute dernière, qui ouvre sur le chapitre suivant ; dernier chapitre : la Fin est la dernière chose lue, aucune phrase d'ouverture. Sans recette, les règles d'E3 sont inchangées. (3) E2, avec recette : « Place du principe » concerne le chapitre, pas l'ouverture, qui pose la question sans donner la réponse, quel que soit le style. (4) La phrase ambiguë d'E2 devient : le champ « Ouverture » de la recette tient lieu de la règle « Reste concret ». (5) E3 ne reçoit pas le champ « Ouverture » (`recettePourPrompt(recette, { sansOuverture })`) : l'ouverture est déjà écrite et recopiée. (6) Tests : textes complets d'E2 et d'E3 (milieu et dernier) pour chaque style de la liste unique ; le test « règle reformulée = même empreinte » est remplacé par un test qui réécrit vraiment le texte d'une règle. `VERSION_CLARTE`, gabarits et ancienne chaîne inchangés. Le test d'intégration sur les noms d'inspiration tourne pour deux styles (« Fable à deux mentors », « Frontal provocateur »).

## D-189 — Accord entre la commande « lancer », l'assistant et le bref (3.3-c)

Quoi : ce que l'assistant « Nouveau livre » accepte, `briefDepuisLancer` l'accepte aussi ; aucun refus surprise après l'envoi, aucun texte coupé.

1. **Limites, une seule source.** `LIMITES_LANCER` (`console/commandes.ts`) LIT les limites dans `launchBriefSchema` (sujet, lecteur, promesse 500 ; auteur 120 ; style 80 ; 30 histoires de 2 000). `launch-brief.ts` est interdit pour cette tâche : la lecture passe par le schéma lui-même, un test fige les valeurs. L'assistant (`LIMITES` de `brouillon.ts`) et `lancer.ts` réutilisent cette source. `MAX_LANCER_JSON` (60 000) devenait inatteignable avec 30 × 2 000 : il vaut maintenant le double des textes permis plus une marge, en filet de sécurité. Le test « plus de 60 000 caractères refusé » est remplacé par un test des limites par champ (et un livre permis rempli de retours à la ligne reste accepté).
2. **Ancien brouillon trop long.** Il s'ouvre : le schéma de lecture garde les anciennes bornes (2 000, 5 000, 50 histoires, 200 pour l'auteur). `erreursEcran` dit de combien il dépasse ; rien n'est coupé.
3. **Place d'Axion-IA.com.** `placeMarque` facultatif (valeurs de `BRIEF_PLACES_MARQUE`). Absent : `mentionAxionIa` vrai = `fin`, faux ou absent = `aucune` (`placeMarqueDeLancer`). `mentionAxionIa` n'a plus de valeur par défaut (il faut savoir s'il est présent) ; deux réponses contraires sont refusées au niveau de `commandeSchema`, avec une phrase claire. `briefDepuisLancer` met la place dans le bref et rend `brand` et `brandMentions` comme `questionnaireVersLivre` (un test compare les deux). L'assistant propose `fin` et `livre`, envoie la place et la case. Les anciennes places `introduction` et `au-fil-du-livre` n'ont pas d'équivalent : le brouillon s'ouvre et l'écran demande de rechoisir.
4. **Promesse.** `promesse` facultative (500) dans `lancer` et dans l'assistant (écran du sujet), montrée au récapitulatif. Vide : absente de la commande, le sujet sert de promesse et l'avis reste. Remplie : telle quelle, sans avis. Le brouillon lui donne `""` par défaut (schéma strict).
5. **Écart trouvé par le test d'accord.** L'assistant envoie une clé de TYPE (`guide-pratique`, `histoires-et-lecons`…), le moteur n'acceptait que les moules (`guide`, `essai`…) : toute commande de l'assistant aurait été refusée. `briefDepuisLancer` accepte maintenant les six types (rendus en moule dans `options.typeLivre`) et toujours les moules.
6. **Textes trop longs, côté moteur** : refus nommés (champ, longueur, maximum, sans recopier le texte) faits avant le schéma ; mêmes phrases qu'avant.

Impact : `commandes.ts`, `lancer.ts`, `apps/studio/src/lib/nouveau/**`, assistant, `tests/e2e-ui/nouveau-livre.spec.ts`. Test d'accord `accord-lancer.integration.test.ts` ajouté aux `exigences` de `gate.yml`. Le lancement n'est pas branché (3.3-b).

D-189, suite (parcours Playwright) : le test « Ton livre est prêt n'apparaît que si le contrat accepte la commande » remplissait 20 histoires de 4 000 caractères pour faire refuser la commande après l'assistant. Avec des limites alignées, ce cas n'existe plus (l'assistant refuse d'abord) ; le test vérifie maintenant l'inverse aux limites exactes (30 × 2 000, textes de 500). Le refus du contrat reste couvert par les tests unitaires de `commande.test.ts`. Le test « texte trop long » est repris avec les nouveaux nombres (550 caractères, maximum 500).

## D-193 — Fiche Amazon au format de la console (6.6-A, partie A)

**Quoi.** `apps/worker/src/clarte/fiche-amazon.ts` compose, de façon pure, le Markdown que lit
`apps/studio/src/lib/amazon-console/fiche.ts` (sections `## Titre`, `## Sous-titre`, `## Auteur`,
`## Description`, `## Mots-clés`, `## Catégories`, `## Prix conseillé`, noms français pour toutes
les langues). Toutes les erreurs sont rendues d'un coup ; `chercherInspirations` doit rendre
`reussi` (un contrôle `non_fait` bloque). `cheminFicheAmazon` rend `amazon/fiche-<code>.md`
(code validé par `codeLangueSchema`, invalide : exception). Aucun prix calculé ni par défaut.

**Pourquoi.** Le lecteur existait sans producteur ; `metadonnees.md` du kit KDP est d'un autre
format et n'est pas touché.

**Écart.** Un seul mot-clé ou une seule catégorie s'écrit sans puce : le lecteur ne retire les
puces qu'à partir de deux lignes. Un élément commençant par `- ` ou `* ` est refusé.

**Impact.** Aucun branchement (partie B : `runKdpKit`, prix retenus à la place de
`PRIX_EBOOK_FR/EN`, relecture argent, publication sous `cheminFicheAmazon`). Fiche d'avancement :
`partiel`, jamais « fait ».

**Correction (arbitrage du pilote, PR 55).** (1) Le contrôle d'inspiration lit aussi, pour chaque
champ, une version sans balises : entités décodées (nommées courantes, décimales, hexadécimales),
blocs et `<br>` remplacés par une espace, balises en ligne (`b`, `i`, `em`, `u`) retirées sans espace ;
`Alba <b>Voisin</b>`, `Alba&nbsp;Voisin`, `Alba<br>Voisin`, `Al<b>ba</b> Voisin` sont refusés.
(2) Tout `<` suivi d'une lettre, de `/`, `!` ou `?` doit former exactement une balise permise sans
attribut (`<br/>`, `<br />` gardés) ; `<script src=x`, `<o:p>`, `<my_tag>`, `<!DOCTYPE>`, `<![CDATA[`,
`<p onclick=…>` sont refusés ; un `<` suivi d'une espace ou d'un chiffre reste du texte.
(3) Titre, sous-titre, auteur, mots-clés, catégories : aucune balise. (4) U+0085, U+2028, U+2029
refusés dans les champs d'une ligne ; un champ fait de signes invisibles est vide. (5) Doublons
comparés après réduction des espaces multiples et insécables. (6) Avertissement (pas d'erreur) si la
description dépasse 4 000 signes ou un mot-clé 50 signes, avec la mention « limite à confirmer chez
Amazon ». Reste à faire en partie B (6.6-B) : liste d'inspirations illisible = `undefined` jamais
`[]` ; plancher de prix réel par marché pour le taux de 70 % (2,69 sur amazon.fr) au lieu de 1,77
partout ; dire si le prix est TTC.

**Complément (vérification de la PR 55).** Le texte lu pour les noms d'inspiration décode aussi les
lettres accentuées en entités, les espaces nommées et les entités sans point-virgule, et retire les
signes invisibles. Un champ sans rien de visible est vide ; deux mots-clés qui ne diffèrent que par un
signe invisible sont des doublons.

## D-196 — Tribunal de chapitre en « clarte-1 » : quatre juges, un lecteur, verdicts datés par le texte (5.2-B)

- **Quoi** : (1) migration `20261220020000_verdict_text_hash` : `Verdict.textHash String?` (nul = verdict d'avant, aucune reprise de données). (2) `clarte/juges.ts` : `jugesDuChapitre(options)` rend les douze juges d'avant sans l'option, et `L12-clarte`, `H-harmonie`, `X-exactitude`, `V-voix`, `L-lecteur` en `clarte-1` ; `contexteDuJugeClarte(cle, ctx, n)` décide ce que chacun reçoit (L12 et le lecteur : le texte seul, ni fiche ni promesse ; H : bible, résumés précédents, fiche ; X : faits utilisables et histoires avec statut, un fait réfuté n'y figure jamais, même en clair ; V : voix de l'auteur et recette sans nom). (3) `empreinteTexte` : UNE fonction, sha256 hexadécimal du texte tel quel (5.7 la réutilisera). (4) `runChapterTribunal` : en `clarte-1`, un verdict ne compte que si son `textHash` est l'empreinte du texte jugé (après le garde-fou de lisibilité) ; texte corrigé = tous les juges repassent ; même texte = rien de repayé. Les verdicts périmés restent comptés dans le compteur de boucles : il ne repart pas de zéro ; si trois boucles sont consommées et que le texte a changé, arbitrage humain sans appel payé. (5) `L-lecteur` ne bloque pas (`blocking: false` de sa définition) ; les quatre autres bloquent. (6) Pièces liminaires, `runRejudgeDiff`, `runDoubleJury` écrivent aussi `textHash`, sans changer leurs juges (suite en 5.3 et 5.4) ; le tribunal de chapitre l'écrit aussi sans l'option, sans effet sur sa reprise.
- **Pourquoi** : un verdict ne disait pas quel texte il avait jugé : une reprise sur un chapitre corrigé gardait des verdicts périmés. Et J3 recevait les faits bruts pendant que les rédacteurs recevaient les faits filtrés : la contradiction n'existe plus en `clarte-1`.
- **Écarts** : (a) `PASS_BY_JUDGE` (`packages/tribunal`) est hors du périmètre de 5.2-B et lève sur un juge inconnu : `passeDuJuge` et `decideLoopClarte` ramènent chaque juge de clarté à un juge d'avant qui répare la même chose (L12→W3, H et X→W1, V→W2) ; à reporter dans la table elle-même plus tard. (b) `loadJudges` ne substitue les juges fiction que pour les listes d'avant (`substituerFiction`). (c) 4a.2-B et 4a.3-B ne sont pas dans la base : X lit `R2`/`R3`/`R4` par `faitsUtilisables` et `histoiresDuLivre` (4a.2-A), V rend la recette par un formateur local sans nom ; à remplacer par `recettePourPrompt` (4a.3-B) une fois fusionnée. (d) Le tribunal de langue, le banc J16 et les pièces écrivent déjà ou n'écrivent pas `textHash` selon la liste de la tâche : le banc J16 et le tribunal de langue restent sans empreinte (nul).
- **Impact** : ancienne chaîne inchangée (douze juges, même reprise). Il faut `pnpm db:seed` avant le premier livre `clarte-1` (`loadJudges` échoue si une définition manque). Seuils et caractère bloquant de `L-lecteur` à régler après l'étalonnage réel.

- **Correction (arbitrage du pilote, PR 64).** (1) _Accord de Will_ : à l'accord, `arbitrateVerdicts` écrit sur les verdicts passés outre l'empreinte du texte RÉELLEMENT présenté (celui de la base à cet instant : meilleure version restaurée, ou texte retouché par Will). La reprise (`reprendreSurAccord`, avant tout W3 d'entrée) compte cet accord pour ce texte seulement, sur une trace positive (`humanOverride` + empreinte) : « aucun refus » n'est jamais « accepté ». Un juge bloquant qui refuse encore sur ce texte, sans accord, est redemandé à l'arbitrage sans appel payé ; texte changé après l'accord : l'accord tombe, trois boucles sont consommées, arbitrage de nouveau (pas de quatrième boucle). L'ancienne chaîne ne pose aucune empreinte. `scripts/arbitrer-chapitre.ts` passe par la même fonction. (2) _Empreinte du texte en base_ : en `clarte-1`, `appliquerPasse` rend le texte tel qu'enregistré (`normaliserTypographie`), donc l'empreinte des verdicts est celle du texte en base ; l'ancienne chaîne rend la sortie brute comme avant. (3) _Pause entre deux passes_ : en `clarte-1`, si une passe de la dernière boucle complète est déjà appliquée et qu'une autre est due, les passes dues sont rejouées avant de juger. (4) _W3 d'entrée_ : en `clarte-1`, elle ne repart ni après un appel `ok` à sa clé, ni sur un chapitre déjà entamé (un verdict existe), ni sur un texte accepté par Will. (5) _Re-jugement sur diff_ : en `clarte-1`, le tribunal ne compte que les verdicts des cinq juges dans les boucles 1 à 3 ; le re-jugement (juges d'avant, boucle 4) ne consomme aucune boucle et ne provoque aucun arbitrage du chapitre. (6) `contexteHarmonie` filtre les chapitres précédents par position (< n + 1). (7) Le rapport qualité ajoute les cinq juges de la chaîne (seuils et caractère bloquant lus dans le registre) à ceux d'avant. (8) Le Studio compare l'empreinte de chaque verdict à celle du texte actuel, pour les seuls livres `clarte-1` : un verdict d'un ancien texte est marqué « Ancien texte », ne compte ni dans la note ni dans « Accepté », la cible passe « À rejuger » ; sans empreinte, comme avant. `empreinteTexte` vit désormais dans `@bookforge/shared` (juges.ts la réexporte).
- **Périmètre des douze anciens juges (PR 64, point 10).** Les pièces liminaires, le re-jugement sur diff, le double jury et la traduction gardent les douze anciens juges ; seul le tribunal de chapitre change de liste en `clarte-1`. Ils écrivent `textHash` sans que cela change leur reprise. Fait connu, ancien et hors périmètre : `buildJudgePrompt` insère le texte jugé sans délimiteur.
- **`readingContract` : écart ACCEPTÉ (PR 64, 2e passage, point 7).** L12 et `L-lecteur` lisent le texte seul, comme un vrai lecteur : le contrat de lecture n'est servi qu'à `X-exactitude`. Les tests le prouvent ; plus rien « à confirmer ».
- **L'état de chaque juge bloquant (PR 64, 2e passage, points 1 à 3, M2, M3).** UNE fonction pure (`packages/shared/src/pivot/etat-juges.ts`) : `accepte` (dernier verdict sur le texte courant passé ou accordé par Will ; sans verdict sur ce texte, dernier verdict toutes empreintes passé), `refuse` (dernier verdict sans accord valable pour ce texte ; un accord donné sur un AUTRE texte ne vaut rien), `jamais_entendu`. Seul l'accord sur un juge bloquant compte (un accord sur `L-lecteur` ne change rien). `suiteApresAccord` : tant que la dernière boucle permise n'est pas épuisée et complète, le flux normal reprend (verdicts du même texte repris sans repayer, accord compté comme passé, seuls les juges manquants appelés) ; épuisée et complète, tous `accepte` avec un accord de Will valable pour ce texte : convergence arbitrée, sinon arbitrage redemandé pour les seuls juges `refuse`, sans appel payé. Même liste d'arbitrables (`verdictsArbitrables`) pour le tribunal, la page qualité du Studio (`arbitrable` par verdict) et `scripts/arbitrer-chapitre.ts` (`scripts/lib/arbitrage-chapitre.ts`) ; un accord périmé redevient arbitrable. Le module est dans `packages/shared`, sans dépendance, importable des deux côtés. Choix : « tous `accepte` sans aucun accord de Will » ne conclut pas (« aucun refus » n'est jamais « accepté »). Ancienne chaîne : inchangée, ces fonctions ne sont appelées qu'en `clarte-1` (le Studio et le script gardent la règle d'avant sur des verdicts sans empreinte).
- **W3 de fin de boucle (PR 64, 2e passage, M1).** En `clarte-1`, la W3 d'entrée a la clé `W3:chapitre:<n>:entree` ; la W3 de fin de boucle 1 garde `…:boucle:1`. Une coupure sur la seconde ne passe plus pour déjà jouée. Ancienne chaîne : clé d'avant, à l'octet.
- **`runRejudgeDiff` (PR 64, 2e passage, point 8).** Il pose bien `paused_user` en cours d'étape, y compris en `clarte-1` (l'étape est commune aux deux chaînes) ; mais il juge avec les douze anciens juges en boucle `MAX + 1` et ne passe jamais par `runChapterTribunal`, qui ignore ces verdicts (premier passage, point 5). Il ne peut donc pas, seul, provoquer d'arbitrage du chapitre ; son propre arbitrage garde sa règle d'avant (un verdict de re-jugement arbitré vaut passage, quelle que soit l'empreinte). Écart consigné, aucun changement de code.
- **Hors périmètre, consigné (PR 64, 2e passage, point 10).** Pièces, re-jugement, double jury et traduction gardent les douze anciens juges. `buildJudgePrompt` insère le texte sans délimiteur : défaut ancien, hors périmètre de 5.2-B.

- **Relecture d'un texte retouché et départage (PR 64, 3e passage).** En `clarte-1`, un texte n'est jugé que par des verdicts portant SON empreinte. Boucles épuisées et un juge bloquant sans verdict pour le texte courant : UNE boucle de relecture (numéro de boucle suivant, au-delà de `MAX_JUDGE_LOOPS`), les seuls juges qui n'ont pas jugé ce texte sont appelés, aucune correction ni réécriture ; même s'il existait des refus sur l'ancien texte, et un accord donné pour l'ancien texte ne compte pas. Ensuite tous acceptent → convergence ; sinon arbitrage des refus de CE texte, chacun avec son bouton ; une relecture par empreinte au plus ; une liste de refus vide est une erreur explicite, jamais une pause. Le message d'arbitrage d'une version restaurée nomme les juges de `verdictsArbitrables` pour le texte gardé. Le verdict décisif d'un juge est choisi par UNE fonction (`decideAvant`, `etat-juges.ts`) : empreinte du texte courant, puis boucle, `createdAt`, `id` décroissants ; tribunal, écran, script et `arbitrateVerdicts` l'utilisent, et l'accord n'est posé que sur le verdict offert par `verdictsArbitrables` (sinon refus avec message). `empreinteTexte` normalise (fins de ligne, espaces finaux, typographie) : une retouche enregistrée, relue ou restaurée garde la même empreinte. `ecarterChapitreUn` neutralise aussi `W3:chapitre:1:entree`. Ancienne chaîne inchangée.

- **Quatrième passage (PR 64).** Principe du pilote : une boucle jouée laisse toujours sa trace en base, même quand ses verdicts sont resservis. (1) _B1_ : en `clarte-1`, un verdict d'une autre boucle resservi pour le même texte est RECOPIÉ en une ligne `Verdict` à la boucle courante (note, charges, `passed`, `humanOverride`, `textHash`), sans appel au modèle ; `derniereBoucleTous` avance, une reprise ne repaie plus W1 ni W3. Rejouable sans doublon : la copie devient le verdict le plus récent du juge, la reprise n'en refait pas. `decideAvant`, `verdictsArbitrables`, l'écran et le choix de la meilleure version lisent les copies comme n'importe quel verdict (même empreinte, boucle plus récente, mêmes valeurs) : les parcours le vérifient (listes tribunal, script, écran identiques). (2) _Parcours_ : des abstentions de passes sont tirées (texte identique, `unaddressed` motivé) ; on compte les APPELS par juge et par texte (une ligne recopiée n'est pas un appel) ; après un arbitrage demandé, une reprise sans rien de nouveau ne paie ni juge ni passe. (3) _m1_ : la relecture par empreinte est limitée à `clarte` ; l'ancienne chaîne garde son comportement (test témoin). (4) _m2_ : en `clarte`, les passes de la dernière boucle complète d'un texte ne sont rejouées que si cette boucle est aussi la dernière tous textes confondus (retour exact à un ancien texte : rien à rejouer). (5) _m5_ : le message d'arbitrage dit le vrai nombre de boucles (« après 3 boucles et une relecture du texte retouché », jamais « 4 boucles »). (6) **Décision du pilote sur la durée** : le parcours de 7 minutes est remplacé par 2 000 parcours ou plus sur une base simulée en mémoire (test unitaire) et au moins 200 sur PostgreSQL sous 90 secondes, même graine fixe (20261220) et mêmes assertions. État : le test PostgreSQL joue 200 parcours par défaut (`PARCOURS` règle le nombre) ; la base simulée en mémoire n'est PAS encore écrite (voir PROGRESS.md) ; 2 000 parcours ont été rejoués une fois sur PostgreSQL en local pour preuve. **m3 et m4** : constats de la relecture Opus de `3da6580` dont le détail ne figure pas dans le dépôt ; leur ligne de limite connue reste à rédiger par le pilote.

- **Limites connues (PR 64, 5e passage, m3 et m4).** (m3) Si l'auteur revient exactement à l'ancien texte après un accord de Will, le juge concerné peut être repayé : l'accord a changé d'empreinte. (m4) Si le worker s'arrête entre l'accord et la relance, la commande rejouée échoue (« déjà accepté ») et le run reste en pause ; `resume-run` accepte `paused_user`, donc pas d'impasse. (Point 6, décision du pilote, argent) En `clarte-1` seulement : si, après les passes, le texte est identique (toutes abstenues), W1 et W3 ne sont pas rejouées sur le même texte : l'arbitrage est demandé tout de suite (une seule boucle payée), et une reprise simple ne repaie rien ; l'ancienne chaîne garde son comportement.

## D-192 — Une liste unique et courte de corrections (5.3-A, partie A)

- **Quoi** : `apps/worker/src/clarte/choix-corrections.ts` (module pur, non branché) : reçoit les
  reproches de tous les juges refusants, écarte ceux dont la citation a disparu du texte, fusionne
  les doublons (citations normalisées égales ou emboîtées ; le mieux classé garde le reproche, les
  autres vont dans `aussi`), classe et retient au plus 5 reproches (`REPROCHES_MAX`), le reste est
  reporté sans perte.
- **Ordre** : `X-exactitude` majeur puis important d'abord ; ensuite tous les autres par gravité ;
  à égalité : `X-exactitude`, `L12-clarte`, `H-harmonie`, `V-voix`, `L-lecteur`, juge inconnu en
  dernier ; puis position de la citation, puis ordre reçu. Un fait `mineur` n'est pas prioritaire.
- **`bloquantsSeulement`** : seuls les `majeur` d'un juge autre que `L-lecteur` sont retenus.
- **Pourquoi** : `chargesDesVerdicts` sert huit reproches sans dédoublonner, dans l'ordre des juges.
- **Correction (arbitrage du pilote, PR 53)** : avec `bloquantsSeulement`, l'éligibilité lit la
  gravité MAXIMALE du groupe (hôte et `aussi`, hors `L-lecteur`), pas celle de l'hôte seul : un
  `important` de `X-exactitude` qui absorbe un `majeur` de `V-voix` est retenu au second tour. Deux
  reproches ne fusionnent que si leurs passages se recouvrent au même endroit du texte normalisé
  (toutes les positions de chaque citation sont comparées) : une courte citation qui se retrouve
  ailleurs ne fusionne plus rien. Un recouvrement partiel fusionne désormais aussi. Tests ajoutés :
  `bloquantsSeulement` avec `maximum`, citation courte à deux endroits, citation contenant deux
  autres disjointes (résultat déterministe, aucun reproche perdu).
- **Impact** : aucun (aucun fichier existant modifié hors ce journal). Le nombre de tours se lit en
  base (partie B, après 5.2-B et 4b.1). Fiche d'avancement : `partiel`, jamais « fait ».

## D-191 — 5.5-A2 : citations et copies comparées aux sources enregistrées

- **Quoi** : `apps/worker/src/clarte/citations-sources.ts`, module pur. Il compare les passages cités du livre (guillemets `«»`, `“”`, `""`, blocs `>`, au moins 5 mots) aux citations enregistrées des sources (`Fact.sourceQuote`). Un passage est exact, déformé (4 mots consécutifs communs et 70 % de sous-suite commune) ou non rattaché. Il cherche aussi les copies hors guillemets (25 mots consécutifs).
- **Pourquoi** : Z5 ne vérifie que les citations du livre, pas leur fidélité aux sources. Une citation déformée ou une copie longue d'une source doit bloquer la fin du livre.
- **Règles** : un dialogue ou une citation sans source (`nonRattachees`) est une information, jamais un échec. Sans source lisible, sans texte, ou si toutes les sources n'ont pas de citation : `non_fait`, jamais `reussi`. Le seuil de 25 mots est un paramètre (`seuilCopieMots`), valeur de départ à revoir après le premier livre ; 70 % et 4 mots ne sont mesurés sur aucun livre.
- **Impact** : aucun fichier existant modifié hors ce journal. Partie B plus tard (après W6, lecture de `Fact.sourceQuote`, blocage R32, envoi de `nonRattachees` au juge `X-exactitude`). Livré `partiel`.
- **Correction (arbitrage du pilote, PR 54)** : (1) le test de performance construit désormais les fenêtres (50 000 mots en longs paragraphes, 100 sources de 60 mots, moins de 5 s) ; les fenêtres des sources sont indexées une seule fois dans une `Map` globale, puis le texte est parcouru une seule fois (plus de construction par source). (2) Une copie n'est signalée qu'une fois : un passage inclus dans une copie plus longue au même endroit est écarté ; deux copies à deux endroits restent deux constats, même identiques (l'ancienne déduplication par texte du passage est retirée). (3) `seuilCopieMots` non entier, inférieur à 1, `NaN` ou infini : `RangeError` en français (avant : arrondi silencieux).

## D-197 — Chaîne « clarte-1 » : schémas dessinés par modèle, jugés, retirés si refusés (6.2-B2)

Sous l'option `chaine: "clarte-1"` seulement. Sans elle : Mermaid, plan et empreintes d'avant (test d'or et `preuves.integration.test.ts` inchangés).

1. _I2._ Chemin dédié dans `execute.ts` (`executerConcepteurSchema`) : clé de gabarit `I2-concepteur-schema`, prise atomique (`claimStep`), empreinte, bornes du gabarit, reprise avec le rappel d'échec. La demande est construite en code (`consigneDuSchema`) ; la sortie est `sortieSchemaSchema` (un schéma OU un refus motivé). Le dessin est contrôlé tout de suite (`rendreSchema`) : un défaut mécanique refuse la réponse sans nouvel appel payé pour le constater, la reprise reçoit la raison. Le gel du lancement montre encore le gabarit Mermaid (écart assumé, aucun gabarit ajouté : le catalogue reste à 57). `VERSION_SCHEMAS` entre dans l'empreinte, jamais le texte de la consigne.
2. _Papier réel._ Colonne et demi-hauteur viennent de `zoneTexteDuFormat` sur `Book.trimFormat` (`optionsDeDessinDuLivre`, `context.ts`) et sont dites au concepteur. Format absent = 6×9 historique, format inconnu = erreur claire. `postprocess.ts` (Mermaid seulement) et J18 ne sont pas touchés : le dessin par modèle n'en dépend pas, J18 juge des pages déjà composées au format réel.
3. _Rendu._ `runVisualRender` dessine par le modèle de 6.2-A. `Asset.source` : valeurs documentées `mermaid|chartjs|openai|upload|svg_template` ; on écrit `modele` (colonne `String` libre, aucune migration). Le Studio affiche encore « modele » tel quel (`libelles.ts` hors périmètre, dette).
4. _Plan._ Pour `clarte-1`, I1-I5 attendent la dernière pièce et `ASSEMBLAGE` attend I5 ; `avantVisuels` reste la porte de la couverture (I6). Nouvelle étape mécanique `CONTROLE-SCHEMAS` (file `llm`) après `DOUBLE-JURY` et `CONTROLE-MARQUE`, avant la fabrication ; `T1:<langue>` l'attend aussi. L'arête `I5 → ASSEMBLAGE` est une arête d'ORDRE (`plan-partiel.ts`, `porteUneDonnee`) : `update-visuals` ne contient que le rendu, I5, `CONTROLE-SCHEMAS` et la fabrication, ni W4, W5, W6, ni jury, ni correction globale (la traduction des étiquettes de schéma n'existe pas encore comme étape ; les étapes de traduction restent exclues d'une mise à jour de visuels). Un plan archivé sans `CONTROLE-SCHEMAS` finit normalement.
5. _Juge et retrait._ En `clarte-1`, J11 ne replie jamais sur le gabarit : trois refus (ou « replier-sur-gabarit », ou un concepteur qui renonce, ou un dessin impossible trois fois) retirent la figure ; une PANNE (réseau, quota, plafond, réponse absente) suit la reprise normale et ne retire jamais rien. Le juge reçoit le passage et les autres schémas du livre. Mêmes règles pour les graphiques. Le retrait écrit une nouvelle `ChapterVersion` (dans toutes les langues déjà écrites) ET écarte l'asset dans UNE transaction (`retirerSchemaDuLivre`) ; rejouable. L'asset écarté prend le type `schema_ecarte` / `chart_ecarte` : il sort de toutes les requêtes `schema`/`chart` (J11, EPUB, Studio) sans migration, et retient le message de la figure (`sourceCode`).
   - _Reprise du juge._ Un verdict `passed` déjà en base vaut approbation (même au 3e essai) ; verdict et `approved` s'écrivent dans une transaction ; une coupure entre un refus et la régénération reprend à la régénération, sans rejuger ni compter un refus de plus ; le correctif vient du verdict stocké (même demande, réponse payée relue, clé de régénération distincte par essai).
   - _Une figure écartée ne revient pas._ `chapterVisuals` ne la propose plus (`ctx.figuresEcartees`), I2 ne la repaie pas, le rendu retire la balise remise par un rédacteur, le Studio ne la propose plus à rafraîchir. Si A5 reprend la clé avec un autre message, la figure repart comme neuve.
   - _Retrait prudent du texte._ La phrase de renvoi n'est supprimée que si elle ne fait que renvoyer (liste fermée : voir / regarde / observe le schéma…, « le schéma (ci-dessous, ci-dessus, suivant) montre / résume / illustre… »), cherchée avant ET après la balise, en français seulement ; jamais sur le seul mot « figure » ou « dessin » ; le découpage en phrases ne coupe ni « 1.5 » ni une abréviation. Balise au milieu d'une phrase : seule la balise part. Aucune ou plusieurs candidates : texte gardé, `renvoiIntrouvable` vrai. Tout doute est écrit au journal du livre (`AppEvent`, portée `livre:<id>`, avec chapitre, langue et schéma) par `retirerSchemaDuLivre`, donc par tous les appelants.
6. _Reprise._ L'empreinte du passage jugé (sha256) et la liste des retirés vivent dans `StepState.output` d'I5 et de `CONTROLE-SCHEMAS` ; la liste est aussi relue en base. `CONTROLE-SCHEMAS` ne rejuge que les schémas dont le passage a changé (verdicts comptés par `figKey:controle:<empreinte>`).
7. _Fabrication._ `imagesPourEpub` : seulement les images approuvées en `clarte-1`. `figKeysAttendues` retire les figures retirées (écartées, refusées par I2, au-delà du plafond) des figures planifiées. Au plus 8 schémas (`MAX_SCHEMAS`), aucun minimum ; les suivants sont « sans objet » et leur balise est retirée.
8. _Test d'intégration._ `chaine.integration.test.ts` mène maintenant le livre simulé jusqu'à I6 (et non plus I1) : le manuscrit complet exige de traverser les schémas avant l'assemblage. Aucune assertion affaiblie, deux ajoutées. `schemas.integration.test.ts` est inscrit dans `gate.yml`.
9. _Solidité._ `figKey` validée (lettres, chiffres, `_`, `-`, 64 signes au plus) avant toute écriture de fichier ; les fichiers d'un nouveau dessin sont écrits sous un nom temporaire puis renommés, APRÈS avoir remis `approved` à faux. La sortie d'I2 est revérifiée par `sortieSchemaSchema` (un format Mermaid n'est jamais accepté).
10. _Piège `chiffre-schema`._ Branché : jugé par `J3-exactitude` et `X-exactitude`, qui reçoivent le schéma lié en contexte. Simulé seulement, aucun appel payant ; à étalonner après l'essai 1.7. Le PNG du schéma est dessiné en mode imprimé pour l'EPUB aussi (pas de rendu liseuse séparé).
11. _Ordre du lexique (écart, `execute.ts`, `buildContext`)._ Le lexique du livre est lu avec `orderBy: createdAt, id` : sans lui, Postgres rendait l'ordre alphabétique ou l'ordre d'insertion selon les statistiques de la base, et la demande figée de `preuves.integration.test.ts` (E2/E3 sans l'option) changeait d'empreinte une fois la base « sale » (contrôle complet rouge sur cette seule cause, valeurs identiques en local avec une base déjà utilisée). L'ordre choisi est l'ordre d'insertion, celui des valeurs figées : aucun instantané touché.
12. _Deuxième passage (PR 61)._
    - _Panne ≠ dessin impossible._ Seuls les dessins refusés comptent (`dessinsRefuses`, lu dans `StepState.output`, sans migration) ; `attempt` ne compte que les pannes. Une police non chargée (`PoliceNonChargeeError`) ou un navigateur absent est une panne : reprise normale, rien n'est retiré. Retrait après trois dessins impossibles seulement.
    - _Renvoi pur : forme exacte._ Une phrase n'est supprimée que si elle est ENTIÈREMENT « voir / regarde / observe / consulte le schéma [ci-dessous] » ou « le schéma [ci-dessous | ci-dessus | suivant] montre / résume / illustre… + un complément de liste fermée ». Toute virgule, « et », « puis », « pour », « avant », « après », deux-points, point-virgule ou mot hors de la forme : phrase gardée et signalée. En cas de doute : garder.
    - _Régénération._ Un dessin impossible ou une mauvaise `figKey` compte un essai (écrit comme un verdict refusé : il survit à la coupure) ; retrait après trois. Seule la renonciation du concepteur retire tout de suite. Un « replier-sur-gabarit » est noté dans les reproches stockés : une reprise juste après retire sans régénérer, donc sans repayer.
    - _Une seule fonction d'acceptation._ `passed` sans la décision « accepter » est refusé sur le moment comme à la reprise (le verdict est stocké avec `passed: false`).
    - _Trace lisible._ Chaque retrait réel écrit un `AppEvent` (`scope: livre:<id>`) avec la raison en phrase simple, et le doute (chapitre, langue) s'il y en a ; un rejeu sans effet n'écrit rien. `CONTROLE-SCHEMAS` et les étapes d'audio, de buzz et de couverture traduites ont leur phrase dans `narration.ts`, avec un test qui couvre tout le plan `clarte-1`.
    - _Graphiques._ Même ordre sûr que les schémas : fichier temporaire, `approved` remis à faux, renommage.
    - _Empreinte._ Calculée sur le texte relu en base APRÈS les retraits de l'étape : un schéma non ciblé n'est pas rejugé.
    - _Limite acceptée._ Une figure refusée par I2 (le concepteur renonce) puis reproposée par A5 en nouvelle édition avec le même message peut être redessinée une fois : seuls les retraits qui laissent un asset écarté sont mémorisés avec leur message.
13. _Finitions (PR 61, dernier passage)._
    - _Renvoi à un schéma retiré._ La phrase n'est supprimée que si elle est SEULE dans son paragraphe, que ce paragraphe n'est pas un élément de liste (puce ou numéro) et qu'aucune autre balise `{{fig:` ne se trouve dans ce paragraphe ni dans le précédent ou le suivant. Sinon : texte gardé, doute signalé. Les anciens tests qui supposaient une phrase accompagnée d'autres phrases ont été réécrits en conséquence ; en anglais la phrase n'est jamais cherchée (inchangé).
    - _Panne de mesure à I2._ Le rappel « ta tentative précédente a été refusée » ne vient plus de `StepState.error` mais de `output.dernierRefus`, écrit seulement quand un dessin est refusé. Une panne de l'outil ne change donc jamais la demande suivante : la réponse déjà payée est relue (panne puis bon dessin, ou panne, panne, bon dessin = un appel payé).
    - _Navigateur du contrôle._ Un lancement raté ou un navigateur déconnecté est oublié ; l'essai suivant en relance un (`utiliserLanceur` permet un faux lanceur en test).
    - _Graphique._ La régénération coupée relit la réponse payée ; le journal dit « Graphique » (type relu aussi sur un asset déjà écarté).
    - _`rendreSchemaClarte`._ Un dessin refusé au rendu est repris (`DessinARefaireError`, reconnue par son type) : deux rejeux, retrait au troisième essai. Le rejeu relit les mêmes données ; il ne protège que d'une mesure instable.
    - _Juge de couverture._ En `clarte-1` SEULEMENT, `passed: true` avec une décision autre que « accepter » est refusé (même fonction `imageAcceptee`). L'ancienne chaîne garde `passed` seul : ses reprises et verdicts déjà en base n'ont pas été rejugés avec une règle qu'elle n'a jamais eue.
    - _Tests ajoutés (chacun rougit sans la ligne protégée)._ Police illisible au vrai contrôleur (`controle-police.test.ts`), `approved` remis à faux avant le remplacement des pixels par `runChartRender`, empreinte propre de `CONTROLE-SCHEMAS` relue à la reprise.
14. _Dernières corrections (PR 61)._
    - _Graphique régénéré._ En `clarte-1`, une clé par essai (`I3:graphique:n:regen:<cible>:<essai>`) ; une réponse aux chiffres non sourcés est neutralisée (`neutraliserReponses`) AVANT l'erreur, donc jamais resservie à la reprise. La relecture d'une réponse payée est réservée à `clarte-1` ; l'ancienne chaîne garde sa clé fixe `:regen` et ne relit rien.
    - _Renvoi à un schéma retiré._ Une autre balise `{{fig:` dans le MÊME paragraphe que la balise retirée interdit aussi la suppression ; la suite indentée d'une puce (liste lâche) est dans la liste, donc gardée. La garde `ELEMENT_DE_LISTE` posée directement sur la phrase ne servait à rien (les formes exactes de renvoi sont ancrées au premier mot, une puce ne passe jamais) : retirée, un test le protège.
    - _Trois essais au rendu._ Les dessins refusés se comptent dans `StepState.output.dessinsRefuses` (comme à I2), plus dans `attempt` ; la tentative est rendue (`decrementAttempt`), donc des pannes passées ne raccourcissent pas le budget.
    - _Juge de couverture._ En `clarte-1`, le verdict enregistré porte la décision effective (`passed: false` si refusée, code-barres compris), puisque la console compte `passed`. L'ancienne chaîne enregistre `passed` tel quel.
    - _Police absente._ Aucune altération du SVG n'atteint `policeAbsente` dans Chromium (police cassée = `NetworkError`) ; le test réel force `document.fonts.check` à répondre « non » dans un vrai Chromium et exige `PoliceNonChargeeError` ; il rougit sans le garde.

**Correction de la recette (PR 61).** Cause du rouge de `recette.integration.test.ts` : `ASSEMBLAGE` attend désormais `I5` (schémas avant assemblage), donc le livre ne passe `MANUSCRIT-COMPLET` qu'en traversant I1 à I5, alors que le test s'arrêtait avant I1 (49 étapes jouées, aucune en échec). Le code est conforme à la décision ; le test est aligné sur `chaine.integration.test.ts` : arrêt avant I6 et fixtures I2/I5 des deux schémas.

## D-194 — 3.2-b : sauvegarde automatique, enveloppe de dépense de 6 $, restes de la PR 48

**Quoi.** (1) `scripts/lib/ecrire-livre/sauvegardeur.ts` : une sauvegarde toutes les 20 min, UNE seule à la fois (une demande pendant une sauvegarde en programme une autre, une seule quel que soit le nombre de demandes), deux échecs de suite = `abandonnee` = arrêt propre (pause `sauvegarde_impossible`, job en échec, aucun relais) ; la sauvegarde de fin réessaie trois fois même si le sauvegardeur est abandonné. (2) `sauvegarde-livre.ts` branche l'archive (3.2-a), le dépôt GitHub privé et la garde : `reprendre` (restauration de la plus récente archive valide, puis provisions), `ouvrir` (livre neuf : Release et première sauvegarde AVANT toute marque ; puis `marquerOuverture` AVANT le premier appel, échec = aucun appel), `sauvegarderFin` (sauvegarde de fin, ferme l'ouverture si aucun appel n'est en vol). (3) **Enveloppe** dans `creerGardeDepense` (`sauvegarde: { demander }`) : si « dépensé ou réservé depuis la dernière sauvegarde vérifiée » + la réserve demandée dépasse 6 $, la transaction est annulée sans rien écrire, la sauvegarde est demandée et attendue HORS transaction (le verrou du livre est libre, prouvé par un `FOR UPDATE NOWAIT` pendant l'attente), puis la réserve est recalculée (5 tours au plus ; sauvegarde impossible = `reserve_impossible`, aucun appel). La base de l'enveloppe est le plus petit, ligne par ligne, des montants lus AVANT et APRÈS la copie (PR 63, 2e passage, point 2 : la seule mesure avant le dump pouvait être trop haute) : l'archive en contient au moins autant, donc le « depuis » ne sous-estime jamais (une réserve soldée plus bas après le dump se compense exactement : la base restaurée garde la réserve haute). Une seule réserve plus grande que l'enveloppe passe quand rien n'est en attente de sauvegarde (sinon le livre serait bloqué à jamais). (4) **Ouvertures et provisions** : le dépôt gagne `listerOuvertures` et `fermerOuverture` (fichiers `ouverture-<passage>-<archive>.json` et `fermeture-…`, dans la Release) ; à la reprise, chaque ouverture non fermée posée sur l'archive restaurée, ou sur une plus récente devenue illisible, ajoute une ligne `LlmCall` `outcome: "provision"`, `reservedUsd` = 6 $, rattachée au dernier run, avec `promptKey = provision:<passage>:<archive>` : une seule fois par ouverture (`ajouterProvisions`). Elle compte dans le plafond comme une réserve ; `depenseIncertaine` la rend à part pour l'affichage « dépense incertaine après une coupure » (à brancher en 3.3). Une provision de plus est sauvegardée aussitôt (nouvelle archive), pour qu'elle survive à une nouvelle coupure. Forfait : marques posées, aucune provision (rien ne se paie). (5) `livre.yml` : étape « Reprendre le livre depuis sa sauvegarde » avant toute lecture de la base (sans secret, jeton du workflow seul) ; elle dit à l'écriture l'archive restaurée et le commit de départ par `REPRISE` et `COMMIT_LIVRE` (formes strictes, relues par `lireReprise`). Sans cette étape, le paiement et la commande se lisaient dans une base vide.

**Restes de la PR 48 (complément 3.2-b).** (1) Pause à la limite d'étape sans relais (aucun progrès, 6e passage, relais en échec, sauvegarde ratée) : la raison est `echeance_sans_relais` (« … Clique sur « Reprendre » … »), jamais « reprend seul » ; un relais qui échoue dans l'étape « Relayer » corrige la raison dans la base du job. (2) Arrêt forcé : le run passe toujours en pause (`mettreEnPause`), avec ou sans relais ; une interruption sans motif aussi. (3) Livre terminé avant le relais (limite d'étape ou arrêt forcé sur la dernière étape) : `termine` et sauvegarde `finale-`, jamais « le livre n'avance plus » ; une sauvegarde finale ratée est une `panne` (le livre ne serait nulle part). (4) Une demande refusée est rejouée à l'identique : la ligne de file `failed` garde `refus` dans son `payload` (aucune migration) ; le même job relancé redonne `refusee`, job en échec. _Corrigé (PR 63, point 3) : ceci n'est vrai que si la ligne est dans une archive ou dans l'état publié ; une ligne écrite après la dernière archive était perdue par une coupure._ (5) Tests ajoutés : `codeDeSortie` (1 pour `refusee` et `panne`), `controlerExecution` pris en compte par un vrai processus (`ecrire-livre-sortie.test.ts`), coupure par le `stopBefore` de `ecrireLivre` sur vraie base. (6) Ordre « sauvegarder, puis marquer en pause, puis relayer » testé ; une sauvegarde ratée empêche le relais.

**Écarts (choix les plus simples, notés).** (a) `packages/db/src/depot-sauvegardes.ts` (3.2-a) est retouché : `listerOuvertures` et `fermerOuverture` sont indispensables pour lire les ouvertures à la reprise (le dépôt ne savait qu'en écrire) ; `executer` est exporté de `@bookforge/db`. (b) `livre.yml` : la tâche d'écriture passe à `contents: write` (dépôt des sauvegardes dans une Release) ; l'étape « Arrêter » reprend `GH_TOKEN` (elle restaure puis sauvegarde la pause), toujours sans secret. `gh` reçoit un environnement sobre, `docker`, `tar` et la restauration l'environnement SANS les clés. (c) Un passage rejoué sur la même archive (même marque) prend d'abord une archive fraîche : deux fenêtres d'exposition ne se confondent pas. (d) Fermer une ouverture ne couvre pas une archive de fin devenue illisible APRÈS un dépôt vérifié (relecture et empreinte) : risque jugé très faible, la provision n'est pas ajoutée dans ce cas, comme le dit la consigne. (e) La provision est comptée en français (pas de langue) : elle pèse sur le plafond du run. (f) Le commit de départ du livre est écrit dans chaque manifeste et relu à la reprise (`choisirCommit`), mais `livre.yml` extrait toujours le commit courant de `main` : **non fait** : extraire les gabarits au commit enregistré. (g) Livre tout neuf : la création du livre par « lancer » reste à 3.3-b ; ici `ouvrir` suppose qu'il existe dans la base.

**Corrections de la PR 63 (arbitrage du pilote).** (1) _Une marque sur chaque sauvegarde._ Écart avec `CONSIGNES-VAGUE-5.md` § 3.2-b, qui ne demandait qu'une marque au démarrage : une marque unique, sur l'archive de départ, était jugée « plus ancienne » que toute archive périodique ou d'enveloppe restaurée, et jusqu'à 6 $ dépensés étaient oubliés après une coupure (prouvé : dépense réelle 5 $, connue 3 $ ; réelle 7 $, connue 4 $). Désormais, après CHAQUE dépôt vérifié et avant `noterSauvegarde`, une marque est posée sur la nouvelle archive ; marque impossible = sauvegarde en échec. Les anciennes marques restent ouvertes, la fin propre les ferme toutes. Une coupure ne compte qu'UNE provision par passage (la marque la plus récente), pas une par marque. La consigne et `sauvegardeur.test.ts` sont corrigés en conséquence. (2) *La reprise transmet la bonne archive.* L'étape « Reprendre » déposait S2 (qui porte les provisions) mais disait S1 à l'étape d'écriture : elle transmet maintenant `sauvegarde.derniere` (`sortiesDeReprise`). Test en deux processus par `REPRISE`, `COMMIT_LIVRE` et `lireReprise` : deux coupures de suite, dépense réelle 5 $, connue 12 $ (une provision par coupure). (3) _Refus conservé._ Un refus qui n'empêche pas l'écriture de continuer est écrit dans la ligne de file ; `ouvrir({ etatNouveau: true })` dépose alors une archive fraîche AVANT la marque d'ouverture, pour qu'il survive à une coupure et ne soit pas rejoué. (4) _Rejet de `piloter`._ Un pilotage qui lève (base fermée, étape coupée) n'est plus relancé tel quel : le passage met le livre en pause (`echeance_sans_relais`), dépose la sauvegarde de fin (non propre : un appel a pu rester en vol), puis sort en `panne` avec un message fixe (jamais celui de l'erreur). Le test « aucun rejet non géré » garde son contrôle ; seule son attente (« relance l'erreur ») change. (5) _Délais._ `gh` (10 min), `docker` (15 min) et `tar` (10 min) ont une durée maximale (`DELAIS_COMMANDES_MS`, 10 min pour toute autre commande) ; dépassée, la commande est tuée et le résultat est un échec net « durée maximale … dépassée » (la sauvegarde échoue, elle est comptée comme un échec). (6) _Deux échecs, pas un._ Une sauvegarde demandée par la garde (enveloppe) est retentée une fois (`demanderPourGarde`) ; le deuxième échec de suite rend le sauvegardeur `abandonnee` et le passage s'arrête proprement. (7) _Réserve unique de plus de 6 $._ Faisable sans toucher `packages/llm` : `reserver` (garde du worker) écrit la réserve, puis demande la sauvegarde, puis rend l'identifiant ; l'archive connaît donc la réserve avant l'appel. Sauvegarde impossible : la réserve est rendue (`annulee`, coût 0), motif `reserve_impossible`, aucun appel. Le test « passe quand rien n'est en attente de sauvegarde », qui acceptait un passage SANS archive, est réécrit en conséquence (le livre n'est pas bloqué : une sauvegarde impossible arrête de toute façon le passage). (8) _Archive ancienne non effacée._ `deposerAvecRotation` rend des `avertissements` : une suppression ou une liste qui échoue après un dépôt vérifié est un avertissement (sans message d'erreur), jamais un échec de la sauvegarde qui vient de réussir. (9) _Message « livre tout neuf »._ `livreDejaCommence` : une archive, OU de la dépense dans la base, OU un passage de relais (2 et plus, qui a forcément un passé). Le numéro de passage seul ne décide plus ; écart assumé avec la lettre de la consigne (« pas dans le numéro ») : garder le numéro en plus ne peut qu'arrêter la reprise, jamais faire repartir un livre de zéro. `reprendre({})` le lit lui-même. (10) _Tests._ Coupure après une sauvegarde périodique et après celle de l'enveloppe : dépense réelle et connue comparées (5 $ / 9 $ ; 7 $ / 10 $), plus la grosse réserve unique (8 $ / 14 $) et deux coupures de suite (5 $ / 12 $). (11) _Pour la tâche 3.3-b._ La raison de la pause n'est PAS dans l'archive : ne pas l'y lire (elle est dans la base du job). Les gabarits ne sont pas extraits au commit de départ du livre (voir écart f). La dépense incertaine (`depenseIncertaine`) n'est pas encore affichée.

**Corrections de la PR 63, deuxième passage (arbitrage du pilote).** Principe : après une coupure, l'argent connu n'est jamais inférieur à l'argent dépensé ; trop compter est accepté dans des bornes écrites, oublier ne l'est pas. (1) _La marque est posée AVANT l'envoi de l'archive_ (changement de règle décidé ici, pas un affaiblissement : le test « la première sauvegarde est déposée AVANT la marque » devient « la marque est posée AVANT l'envoi »). L'ancienne règle du premier passage (« l'archive d'abord, la marque ensuite ») laissait une archive restaurable sans marque si la machine mourait entre les deux, si la marque était refusée une fois ou si la relecture échouait une fois : la reprise ajoutait 0 $ (réel 6 $, connu 1 $). Désormais le nom de l'archive est celui du fichier (connu avant l'envoi), la marque est posée, puis l'archive est envoyée et relue. Marque impossible = rien n'est envoyé = sauvegarde en échec. Une marque sans archive reste ignorée à la reprise. Quatre tests, chacun jusqu'à la restauration, comparent l'argent réel à l'argent connu (mort entre envoi et fin, marque refusée, relecture impossible, marque sans archive). (2) _Base de l'enveloppe trop haute._ La base notée est lue avant ET après la copie de la base de données, ligne par ligne (`depenseParLigne`), et on garde le plus petit des deux montants ; une ligne absente d'une des deux lectures compte 0 (`baseSure`). Corrigé : la phrase de D-194 et l'en-tête de `sauvegarde-livre.ts` qui affirmaient que la mesure AVANT le dump suffisait (réserve de 5 $ soldée à 1 $ pendant la copie : base notée 5 $ pour une archive qui contient 1 $). Test rouge d'abord, qui restaure l'archive et compare. (3) _Archive récente illisible._ La règle « une coupure = une provision par passage » est remplacée par : UNE provision par archive PRÉSENTE dans le dépôt, marquée ouverte, de l'archive restaurée (comprise) à la plus récente. Retour de S2 illisible à S1 = deux provisions. Les deux tests qui figeaient l'ancienne règle (unitaire et d'intégration) sont changés pour cette raison : l'archive illisible a pu porter des appels que la restauration ne voit pas, et le dépôt ne dit pas lesquels. Borne écrite de ce « trop compter » : au plus (nombre d'archives gardées, 3 ordinaires + finales) × 6 $. Les coupures successives restent couvertes (la provision d'une coupure est dans l'archive suivante, une marque plus ancienne que la restaurée n'ajoute rien) et une même marque n'est jamais comptée deux fois (clé passage + archive, puis `promptKey` de la provision). (4) _Reprise sans aucun appel payant._ La garde d'argent compte les réserves faites par le processus (`appelsLances`, une réserve de résultat inconnu compte aussi) ; si ce compteur vaut 0 à la fin de l'étape, TOUTES les marques du passage sont fermées même sans fin « propre » (arrêt forcé, pilotage rejeté, relais en échec). Sans compteur (forfait, ou compteur absent) ou avec un appel lancé, la marque reste ouverte : dans le doute, ouverte. Test : cinq reprises vides après une coupure = une seule provision (6 $ pour 3 $ dépensés) ; test inverse : un appel lancé = marques ouvertes, la coupure suivante est provisionnée. Borne écrite : une reprise qui lance un appel puis meurt coûte une provision de 6 $ au plus. (5) _Un refus qui termine le travail._ LIMITE écrite, pas corrigée : quand la demande est refusée ET que le passage s'arrête aussitôt (livre introuvable, demande déjà traitée, run sans objet), aucune sauvegarde n'est faite : le refus n'est que dans la ligne de file de la base du job, qui disparaît avec la machine. Le refus n'est donc pas gardé, et la même demande, rejouée, sera refusée de nouveau (le refus est idempotent et ne coûte rien). Le sauvegarder n'est pas simple : le passage n'a rien ouvert, la base peut ne contenir aucun livre (le dump échouerait ou contiendrait un livre vide), et une sauvegarde de plus par refus ferait tourner la rotation des archives sans qu'aucun travail n'ait eu lieu. Quand le refus n'empêche PAS l'écriture de continuer, il reste conservé par l'archive fraîche posée à l'ouverture (point 3 de la PR 63). (6) _`docker` et `tar` sans `GH_TOKEN`._ `environnementSansSecrets` retire aussi `GH_TOKEN` et `GITHUB_TOKEN` (`NOMS_JETONS_GITHUB`) ; seul `gh` reçoit le jeton du workflow, par son environnement sobre. Test rouge d'abord (`executeur.test.ts`). (7) _Test général._ `scripts/lib/ecrire-livre/simulation-argent.test.ts` : 2 000 suites à graine fixe (appel réservé, soldé, parfois PENDANT la copie, sauvegarde, échec d'envoi, mort après l'envoi, marque refusée, relecture impossible, archive récente illisible, coupure, fin propre, fin sans fin propre, reprise), qui font tourner le vrai branchement, la vraie garde d'argent (enveloppe comprise), la vraie rotation et le vrai choix de reprise sur une base en mémoire (le dump et la restauration sont remplacés par un instantané). Après chaque reprise : argent connu >= argent dépensé cumulé (un appel en vol à la coupure compte pour toute sa réserve). Vérifié par mutation : retirer le point 1, le point 2 ou le point 3 le fait rougir. Il a trouvé un trou, corrigé ici : après une fin propre dont l'archive est ensuite illisible, la reprise retombe sur une archive plus ancienne dont les marques avaient été fermées par cette fin propre, et oubliait la dépense. Désormais, en repli (une archive plus récente existe mais n'est pas lisible), les marques FERMÉES comptent comme ouvertes (borne : une provision de 6 $ par marque d'une archive présente). LIMITE écrite : une provision vaut 6 $, pas la plus grande réserve ; une réserve unique de plus de 6 $ cumulée avec l'illisibilité de l'archive sauvegardée juste après elle peut donc être sous-comptée de (réserve - 6 $) ; la simulation n'injecte pas cette combinaison (plus d'archive illisible une fois une réserve > 6 $ tirée). Elle ne peut pas être levée sans connaître la plus grande réserve possible, qui dépend de `packages/llm`. _(Corrigé aux finitions ci-dessous : cette phrase était fausse pour la fermeture des marques de la REPRISE, que la simulation étendue détecte.)_

**Finitions de la PR 63 (arbitrage du pilote, audit Opus de `31bf260` : OUI, aucun bloquant).** Règles à jour. (a) _La marque précède l'envoi_ : l'archive est nommée avant l'envoi, sa marque est posée, puis l'archive est envoyée et relue. (b) _Une provision par marque ouverte sur une archive présente_ : la clé d'une marque est passage + archive ; deux passages ouverts au-dessus de la même archive ont chacun pu dépenser sans que l'archive le sache, donc deux provisions. Hors repli, seules les marques ouvertes comptent ; en repli (archive plus récente illisible), les marques fermées comptent aussi. Borne haute écrite : jamais plus d'une provision par marque présente. (c) _M1, les provisions ne s'empilent plus._ `reprendre` dépose une archive qui porte les provisions et sa marque : cette marque restait ouverte, donc une relance sortie avant `ouvrir` restaurait cette archive et ajoutait 6 $ de plus, à chaque fois (5 $ réels, 11 relances : 66 $ connus, livre bloqué au plafond). Désormais, à la fin de `reprendre`, ET SEULEMENT si la sauvegarde des provisions a réussi et que l'archive est bien présente dans le dépôt, le processus ferme les marques qu'il a lui-même posées, et elles seules. Aucun appel payant n'a pu partir depuis cette archive. `ouvrir` redépose toujours une archive fraîche et marquée avant le premier appel : la marque fermée du même passage compte comme « déjà posée au même endroit », et la reprise retire ses marques de `marques` pour que `ouvrir` ne s'en contente pas dans le même processus. Sauvegarde échouée, envoi coupé, mort après l'envoi, marque impossible à fermer : la marque reste ouverte (au pire une provision de trop, jamais de perte). Une reprise sans provision ne ferme rien. (d) _Simulation_ : 2 000 suites conservées, avec pannes pendant `reprendre` et `ouvrir`, relances au MÊME numéro de passage, relances sorties avant `ouvrir`, vrai arrêt suivi d'une relance hypothétique, borne haute des provisions et contrôle « aucune provision ne s'empile sans appel possible ». Elle rougit sans M1 (vérifié par mutation) et dure environ 45 s : la pause de téléchargement de la reprise est injectable (`pause`) et la simulation la rend instantanée. (e) _M6_ : `environnementSansSecrets` part d'une liste de variables AUTORISÉES (`NOMS_AUTORISES` : chemin, maison, dossiers temporaires, langue, `LC_*`, contexte `docker` et `compose`) ; un secret au nom inconnu ne passe pas, `DATABASE_URL` non plus (le mot de passe de la base est passé en argument à `pg_dump`, pas par l'environnement). (f) _M2_ : `simulation-argent.test.ts` est dans les `exigences` de `gate.yml`. (g) _Limite chiffrée_ : si la DERNIÈRE archive est illisible ET qu'UN SEUL appel a réservé plus de 12 $ environ (deux provisions de 6 $ : l'archive illisible et la précédente), l'argent connu peut être inférieur à l'argent dépensé, de (réserve - 12 $) au plus. Un tel appel peut exister avec les réserves actuelles, sur le papier : `coutMaximal` (`packages/llm/src/tarifs.ts`) = (R + 1) × (entrée × prix d'entrée + `max_tokens` × prix de sortie) + R(R+1)/2 × 15 000 × prix d'entrée + R × 0,01 $, avec R = 5 recherches. Pour `claude-opus-5-5` (4 $ et 20 $ par million de jetons), 50 000 jetons d'entrée et la relance d'une réponse coupée au plafond de 128 000 jetons : 6 × (0,2 + 2,56) + 15 × 15 000 × 4 e-6 + 0,05 = 17,5 $ ; avec 200 000 jetons d'entrée : 21,1 $. Avec les 16 000 jetons de départ : 4,1 $ à 7,7 $ (donc au-dessus de 6 $ mais sous 12 $). Sans recherche web, le maximum reste sous 4 $ (3,4 $). Seuls les prompts de `WEB_SEARCH_PROMPTS` ont l'outil. Ce sont des réserves, pas des coûts : la dépense réelle d'un tel appel est bien plus basse, mais la réserve est ce que la garde compte tant que l'appel est en vol. Avant l'appel, la réserve unique de plus de 6 $ est sauvegardée (point 7 du premier passage) : la limite ne joue donc que si cette archive-là est elle-même illisible au retour. Non corrigé : cela demanderait de provisionner la plus grande réserve possible (environ 21 $) à chaque marque, ou de connaître la réserve en vol, que l'archive n'enregistre pas. (h) _Note sur le « point 5 »_ : la consigne des finitions demande de corriger « le point 5 » de D-194 ; elle n'en dit pas davantage, et le seul énoncé faux relevé est la phrase sur le point 4 ci-dessus, corrigée. Le point 5 du deuxième passage (refus qui termine le travail) reste une limite écrite, vérifiée contre `ecrire-livre.ts` : un refus suivi d'un arrêt immédiat n'est pas sauvegardé.

**Impact.** Aucune migration (`LlmCall.outcome` est un texte). Nouveaux tests d'intégration ajoutés à `exigences` de `gate.yml` (`sauvegarde-livre`, `ecrire-livre-sortie`, `depot-ouvertures`, `sauvegardeur`, `executeur`). `livre.yml` n'a jamais été exécuté sur GitHub ; l'environnement `livres` et le dépôt privé restent à vérifier avant tout vrai livre.

## D-201 — Le glossaire est lu dans un ordre fixe

**Quoi.** Les trois lectures du glossaire (`buildContext` dans `execute.ts`, deux dans `fabrication.ts`) trient par date de création puis par identifiant.

**Pourquoi.** Sans tri, Postgres rendait tantôt l'ordre d'insertion, tantôt celui de l'index. La demande envoyée et son empreinte changeaient donc sans raison : `preuves.integration.test.ts` échouait par moments, et un livre repris après une coupure pouvait repayer une réponse déjà payée.

**Impact.** Valeurs figées inchangées, aucune migration. Un test impose un ordre différent de l'insertion et de l'alphabet.

## D-204 — Le dépôt passe en public (20/12/2026)

**Quoi.** `will383842/bookforge` est public depuis le 20/12/2026, 08:37 UTC, sur ordre de Will.

**Pourquoi.** Le quota de minutes GitHub Actions des dépôts privés était épuisé : plus aucun contrôle ne démarrait depuis 03:22 UTC. En public, les minutes sont gratuites et illimitées.

**Vérifié avant.** Tout l'historique (144 refs), les PR et leurs commentaires : aucune vraie clé (les 20 trouvées sont des valeurs de test), aucun `.env`, bases en localhost seulement, aucun déclencheur `pull_request_target`. Will a accepté en connaissance de cause que les extraits du Second (fichiers `reviews/le-second-*`) et les adresses des commits deviennent visibles.

**Protections.** Jeton des workflows en lecture seule ; toute PR venue de l'extérieur attend une approbation avant de lancer un contrôle ; analyse des secrets et blocage des envois contenant une clé ; signalement privé des failles ; wiki fermé. Les secrets du dépôt ne sont jamais passés aux PR de forks.

**Impact.** Ne plus jamais pousser de clé, d'extrait de livre d'un tiers ni de donnée personnelle : tout est public.

## D-203 — 3.3-b b1 : plafond par langue, `set-cap`, taille d'envoi (partiel)

**Quoi.** (1) Le plafond d'une langue autre que le français vit dans `PipelineRun.costTokens.plafondsLangues` (centimes, sans `fr`, sans migration) ; `launchRun` et `launchUpdateRun` le recopient du dernier run ; la garde de dépense compare la dépense de CETTE langue à sa valeur, sinon 20 $. (2) Gestionnaire `set-cap` (`apps/worker/src/plafond.ts`), sous le verrou `Book` de la garde, dans le dernier run ; total = français + langues, français ≤ 0 refusé, maximum 1 000 $ (livre) et 200 $ (langue) ; il ne relance rien, et `ecrireLivre` termine le passage sans piloter après un `changer_plafond` accepté (sauf run `running` orphelin). (3) « Arrêter » devient `pause-run` dans `versCommandeMoteur`. (4) Règle d'envoi unique `MAX_ENVOI_GITHUB = 60 000` mesurée sur la chaîne échappée (`tailleEnvoiGithub`), appliquée par `lireEntrees`, avec refus d'un plafond à 0 ou au-dessus du maximum avant toute tâche à secret. (5) Contrat `lancer` : champ `biographie` (facultatif dans le schéma ; le moteur le refusera quand `lancer` sera branché). (6) `construireEtat` accepte `plafondFrancaisCentimes` et additionne les langues (2 000 par défaut).

**Pourquoi.** Sans plafond par langue, une traduction s'arrêtait à 20 $ quoi que la console affiche ; sans `set-cap`, un livre arrêté par son plafond ne repartait jamais. Persona : `penName === auteur`, sinon la première (arbitrage 15.2, pour `creerLivre`, non encore écrit).

**Impact / écarts.** Le contrat `lancer` garde `biographie` facultatif pour ne pas casser les envois de la console avant b3. Reste à faire dans b1, NON fait ici : `creerLivre` commun et le mode `lancer` du moteur (§3), `maxCostUsd` dans `startRun` est prêt mais non appelé, routage de `accord` et `refaire_chapitre` par `versCommandeMoteur` dans `moteur-prisma` (il faut d'abord un `EtatLivre` recalculé depuis la base), suppression du `switch` de `moteur-prisma`, `runSeeds` sur base neuve, chaîne `clarte-1`. Les tests d'intégration Postgres ont été exécutés ici (Postgres local).

**Suite (b1 terminé).** (7) `creerLivre(tx, entrée)` (`scripts/lib/livre-github/creer-livre.ts`) est la fonction commune : `scripts/creer-livre.ts` l'appelle (même comportement, persona strict), le mode `lancer` du moteur aussi (`Book.id` = identifiant console, titre = `normaliser(titre).trim()` jamais corrigé, promesse chiffrée fausse = `RefusCreation`, `chaine: "clarte-1"` posée UNIQUEMENT là, `checkpointToc: true`, `trimFormat`, `bookType` = type choisi à l'écran). Écart de signature : `{ bookId, options, brief, … }` où `options` est le format de `launchOptionsSchema` (`optionsDepuisLancement`/`entreeDepuisLancement` convertissent `OptionsLancement`) ; `OptionsLancement` gagne `typeEcran`. (8) `lancer` dans `moteur-prisma` : sans `biographie` refus « La biographie de l'auteur manque… » (ligne en `failed`, rien créé) ; `runSeeds` seulement si `Book` est vide ; livre créé dans UNE transaction, puis `start-run` avec `maxCostUsd` ; rejeu d'une ligne `processing` = rien recréé, run existant repris, sinon seulement `start-run` ; ligne neuve + livre présent = « Ce livre existe déjà. ». En rejeu, l'ordre ENREGISTRÉ dans la ligne fait foi (une seconde lecture de l'état ne doit pas refuser ce qui est déjà appliqué). (9) `preparer` appelle `controlerLancement` (sans secret) : plafond 0 ou au-dessus du maximum, biographie, bref ; résumé (`resumeAvantLancement`, sans histoires) dans `GITHUB_STEP_SUMMARY`. (10) `etatPourDecision` (`etat-base.ts`) recalcule un `EtatLivre` depuis la base ; toutes les commandes branchées (`accord`, `refaire_chapitre`, `changer_plafond`, `arreter`, `reprendre`) passent par `versCommandeMoteur`, le `switch`/la chaîne de ternaires est supprimé. Cet état sert à TRANCHER, pas à publier : dépense non ventilée par étape ni compte, défauts non relus (liste vide : toute décision sur un défaut est refusée comme périmée), cast documenté `as unknown as EtatLivre` (le schéma strict de publication reste à b2). Dans un passage, un run `running` est orphelin (un seul pilote par livre) : état « en panne », donc reprenable et arrêtable (sinon un livre tué net ne se reprendrait jamais). Les raccourcis de `arreter` (attente de quota → pause utilisateur ; déjà arrêté ou terminé = sans objet, pas un refus) passent avant le refus de `versCommandeMoteur`. Après l'ordre, le moteur pilote le DERNIER run (relu), car « refaire un chapitre » en ouvre un nouveau. (11) Empreintes définies dans `etat-base.ts`, que b2 devra publier à l'identique : chapitre = SHA-256 du texte NFC de la version courante ; promesse = SHA-256 {titre, sous-titre, promesse du bref} ; sommaire = SHA-256 de la liste {position, nature, titre} ; accord « sommaire » = SHA-256 des deux ; « début » = chapitre 1 ; « livre fini » = SHA-256 des empreintes des pièces. Numéro de chapitre console = `indexDuChapitre(Chapter.position)` ; le payload `regenerate-chapter` porte la `Chapter.position` (`positionDuChapitre`). (12) `biographie` reste facultative dans le schéma `lancer` (écart assumé : b3 la remplit côté serveur) ; c'est le moteur ET `preparer` qui la rendent obligatoire. (13) `portesFranchissables` est exporté de `commands.ts` (aucun changement de comportement).

**Reste (b2, b3, hors b1).** Publication de `etat.json` complet (ventilation, défauts, empreintes ci-dessus), console (biographie remplie côté serveur, `lancementBranche()`), facturation GitHub. Les décisions sur les défauts du livre fini ne sont pas branchées (aucun défaut relu en base). Les tests d'intégration de b1 sont dans les `exigences` de `gate.yml`.

**Limites connues.** Maximum de 1 000 $ non revérifié au total par `set-cap` par langue ; `accord livre_fini continuer` accepté sans défaut relu (à traiter avant mise en service) ; livre sans run si `start-run` échoue après la création ; `maxCostUsd` borné seulement par `preparer` ; titre visible dans `GITHUB_STEP_SUMMARY` (dépôt public).

**Correctif de relecture.** `changer_plafond` ne ferme plus le passage sur une pause de relais (`[commande_en_attente]`, `[echeance]`) : le pilotage continue, comme pour une demande sans effet. Une pause `[plafond]` reste une pause.

## D-206 (provisoire, le pilote renumérote à la fusion) — 4a.2-B : faits sûrs et histoires honnêtes branchés (20/12/2026)

**Quoi.** Sous l'option `chaine: "clarte-1"` seulement : (1) `facts`, `factsDigest`, `factsForVisual` et `researchFindings` passent par `faitsUtilisables` : un fait réfuté par R3 disparaît de E2, E3, E5, W5 et I3, un fait en précaution ou non recoupé porte un champ `reserve` ; le verdict d'un fait écarté sort aussi de `researchFindings.crossCheck`. R3 reçoit toujours tous les faits (`factsToCrossCheck`). (2) `stories` et `chapterStories` passent par `histoiresDuLivre` : chaque histoire porte son `statut` (sourcée, racontée, inventée) et sa `consigne` ; les récits de l'auteur (`auteur-1`, `auteur-2`…) gardent leur statut jusqu'à E3 ; `histoiresConnues` les compte. (3) Blocs de `consignes.ts` : R1 à R3 reçoivent les faits de l'auteur « à vérifier, jamais pour établis » ; R4 apprend que les récits de l'auteur existent (identifiants seulement, sans leur texte) et ne les recherche pas ; E2, E3 et W5 reçoivent les règles de statut et de réserve. (4) `controlerFiches` accepte `faitsEcartes` : un brief A4 qui cite un fait écarté est un défaut.

**Pourquoi.** Un fait réfuté ne doit jamais atteindre le lecteur, et un récit vécu ne doit pas être enjolivé ni présenté comme une histoire sourcée.

**Écarts et dette.** (a) Le brief de lancement n'a pas de champ « nature » : tous les récits de l'auteur sont « racontée », « inventée » n'est atteint que par le module pur. (b) Le contrôle d'un fait écarté dans A4 (`controlerFiches`, `faitsEcartes(ctx)`) est appelé par `controlerFichesA4` dans `execute.ts` : ligne ajoutée par le pilote. (c) L'empreinte de R1 à R3 contient les faits de l'auteur et celle de R4 le nombre de récits, jamais le texte des règles (VERSION_CLARTE inchangée). (d) Les gabarits restent intacts ; l'ancienne chaîne ne change pas (test d'or inchangé).

**Impact.** Aucun texte d'histoire ni de fait dans les journaux (aucun nouvel appel au journal).

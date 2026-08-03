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

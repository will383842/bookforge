# RUNBOOK — exploiter BookForge au quotidien

Ce document ne décrit pas comment BookForge est construit : les documents 01 à 19 le font, et ils
priment. Il décrit **ce que vous faites**, dans quel ordre, et **ce que vous faites quand ça casse**.

Une règle a présidé à sa rédaction : chaque panne décrite ici s'est réellement produite, ou est
réellement produite par un chemin de code identifié. Une procédure qui ne marche pas est pire que
pas de procédure — elle vous fait perdre le temps que vous cherchiez à gagner, et elle vous fait
douter de la bonne au moment où vous en auriez besoin.

L'état des manques connus à ce jour vit dans `docs/DETTE.md`. Ce RUNBOOK le référence là où un
manque change votre geste ; il ne le recopie pas.

---

## 1. Ce que l'outil fait, et ce qu'il ne fait pas

**Il fait** : à partir d'un titre, il produit un livre complet — recherche, architecture, écriture,
jugement par le Tribunal, visuels, couverture, EPUB, PDF broché, kit KDP et paquet web — en
français, et en anglais si vous le demandez.

**Il ne fait pas** — et ce n'est pas un manque, c'est une décision d'architecture (ADR-1,
docs/01 §2) :

- **Il ne publie rien chez Amazon.** Aucun accès automatisé à KDP : les CGU l'interdisent et le
  périmètre l'exclut explicitement (docs/15 §2 bis). Le kit KDP est fait pour que vous publiiez en
  dix minutes à la main. C'est vous qui téléversez, vous qui fixez le prix, vous qui appuyez.
- **Il ne publie pas votre page web.** Le paquet web (`paquet-web/`) est un dossier de fichiers
  prêts à reprendre sur axion-ia.com. La mise en ligne est un geste humain.
- **Il ne lance jamais une mise à jour tout seul.** Les rappels programmés de docs/15 §3 affichent
  un badge « mise à jour disponible » en bibliothèque. C'est tout. Le bouton, c'est vous —
  parce que chaque run consomme votre quota Claude, et qu'un outil qui dépense sans vous demander
  est un outil qu'on finit par éteindre.
- **Il ne décide pas si le livre est bon.** Le point de contrôle final est bloquant (ADR-9). Les
  juges mesurent ; vous tranchez.
- **Il n'envoie rien nulle part.** Tout tourne sur votre machine. Il n'y a pas de cloud, pas de
  télémétrie, pas de sauvegarde distante.

---

## 2. Démarrer

### 2.1 Avant tout : `doctor`

```
pnpm bookforge doctor
```

C'est l'outil anti-frustration n°1 (docs/02 §5). Il affiche un tableau et **il ne devine rien** :
il exécute un vrai `SELECT 1` sur PostgreSQL, un vrai `PING` sur Redis, et lit les binaires
réellement présents dans le PATH. Un port ouvert ne lui suffit pas — c'est délibéré : un autre
Postgres qui écoute au bon endroit produirait un vert et un livre écrit dans la mauvaise base.

Ce qu'il vérifie, dans l'ordre : Node ≥ 20, pnpm ≥ 9, le binaire `docker`, le démon Docker,
PostgreSQL, Redis, Java ≥ 11, le jar epubcheck, Ghostscript (facultatif), Chromium via Playwright
(facultatif), la session Claude, l'espace disque, la racine des données, les permissions du dossier
`secrets/` **et celles de chaque clé qui s'y trouve** — un dossier en 0700 contenant un
`openai.key` en 0644 donnait un tableau tout vert alors que la clé était lisible par tout compte de
la machine.

Le verdict global est **rouge dès qu'une vérification requise échoue** (`NON PRÊT — N vérification(s)
en échec`) ; les lignes d'avertissement n'empêchent rien mais annoncent une fonctionnalité dégradée
(`PRÊT (avec N avertissements)`). La section « À FAIRE » en bas ne liste que les lignes non vertes
qui ont une réparation. `--json` sort le même rapport en lisible par machine ; pour retirer les
couleurs, `NO_COLOR=1` (le drapeau `--no-color` est annoncé dans l'aide mais n'est pas câblé —
`docs/DETTE.md` DT-62).

Trois lignes sont normalement en avertissement et **c'est attendu** :

- `gs` absent → le post-traitement du PDF print est annoncé « NON EXÉCUTÉ », l'intérieur reste
  conforme (docs/13 §2) ;
- Chromium non téléchargé → ni PDF print ni tests e2e ;
- session Claude en mode `mock` → ligne `IGNORÉ`, aucune session nécessaire (ADR-8).

### 2.2 Démarrer les services et l'application

```
pnpm bookforge up
```

Ce que la commande enchaîne réellement, dans cet ordre :

1. création de `~/BookForge/` et de `config.json` s'ils manquent (idempotent) ;
2. `docker compose up -d --wait` — PostgreSQL sur **5433** et Redis sur **6380** (ports décalés
   exprès, D-006 : un conflit sur 5432 se manifesterait par un démarrage « réussi » qui parle à la
   mauvaise base) ;
3. **la sauvegarde quotidienne** (docs/18 §2), si le jour n'est pas déjà couvert. Elle est reportée
   si la base n'est pas joignable — et l'étape le dit, au lieu d'inventer une raison plus tard. Elle
   se désactive par `backups.autoDaily` dans `config.json` ;
4. `prisma migrate deploy` ;
5. **les seeds** — 9 moules, 44 grilles de juges, 3 profils de narration, 1 persona, 57 gabarits.
   Ils sont idempotents et rejoués à chaque démarrage : une base migrée sans son référentiel est un
   pipeline qui casse à sa première étape ;
6. démarrage du worker (pipeline + WebSocket sur **4781**) ;
7. démarrage du studio (**http://localhost:4780**) et ouverture du navigateur.

**Avertissement important, à lire avant de croire le tableau.** Les étapes 6 et 7 lancent des
processus détachés et **ne vérifient pas qu'ils ont démarré** : elles s'affichent `[OK]` dans tous
les cas. Or, en l'état du dépôt :

- `apps/worker` n'a pas de script `start` (seulement `dev` et `build`) : l'étape 6 échoue en
  silence et **le worker ne tourne pas** ;
- l'étape 7 lance `next start`, qui exige un `next build` préalable que `up` ne fait jamais : sur
  une machine où le studio n'a jamais été construit, il ne démarre pas non plus.

Les deux défauts sont inscrits dans `docs/DETTE.md` (DT-02, DT-03), avec leur cause commune
(DT-04 : l'étape s'affiche `[OK]` parce que rien ne peut la faire échouer). **En attendant leur
correction, la séquence qui marche est celle-ci** :

```
pnpm bookforge up                              # services + migrations + seeds
pnpm build                                     # construit le studio (une fois, puis après chaque mise à jour du code)
pnpm --filter @bookforge/worker run dev        # dans un terminal, à laisser ouvert
pnpm --filter @bookforge/studio run start      # dans un second terminal
```

En développement, `pnpm --filter @bookforge/studio run dev` remplace les deux dernières lignes et
dispense du `pnpm build`.

### 2.3 Vérifier que tout va bien

Quatre contrôles, du moins cher au plus cher :

| Ce que vous regardez                                     | Ce que ça prouve                                      |
| -------------------------------------------------------- | ----------------------------------------------------- |
| La barre système en haut de la bibliothèque               | la base répond ; c'est la seule alerte réellement câblée aujourd'hui |
| `pnpm bookforge doctor`                                   | prérequis, services, binaires, disque, session Claude |
| `docker compose ps`                                       | les deux conteneurs sont `healthy`                    |
| Le tableau de bord d'un run en cours                      | le worker consomme réellement la file                 |

Le dernier point est le seul qui prouve que le worker tourne. **S'il n'y a pas de run en cours et
que vous voulez la certitude**, lancez un livre de test : si aucune étape ne passe en « en cours »
dans les secondes qui suivent, le worker n'est pas là (§2.2).

L'écran Journal liste les `AppEvent` de niveau `warn` et `error`. À ce jour, seules les commandes
en écrivent (voir `docs/DETTE.md`) : un journal vide ne prouve pas qu'il ne s'est rien passé.

### 2.4 Arrêter

**Il n'existe pas de commande `bookforge down`.** L'arrêt se fait à la main, et c'est sans danger :
l'arrêt brutal est toléré par conception (docs/02 §5, docs/06 §5).

```
# 1. Fermer les terminaux du worker et du studio (Ctrl+C)
# 2. Arrêter les services
docker compose down
```

`docker compose down` conserve les volumes `bookforge-postgres-data` et `bookforge-redis-data` :
vos livres ne bougent pas. Ne jamais ajouter `-v` — cette option détruit la base.

**Fermer l'application pendant une génération est sans conséquence.** Au redémarrage, le worker
remet les étapes `running` orphelines en `pending` et le DAG reprend exactement où il était, sans
artefact dupliqué. Le prix de cette garantie est un délai : voir §4.5.

---

## 3. Le cycle normal d'un livre

Du titre collé au kit KDP. Les durées sont celles d'un livre de 25 000 mots ; elles dépendent
entièrement de votre quota Claude, pas de votre machine.

**1. Coller le titre.** Bibliothèque → *Nouveau livre*. Le wizard tient en trois étapes et
soixante secondes ; seul le titre est obligatoire, tout le reste a un défaut raisonnable. En mode
avancé, les sept réglages de docs/10 §1 : moule, public, longueur cible (5 000 à 50 000 mots),
nombre de chapitres forcé, langues, formats, niveau de marque.

> **Le niveau de marque décide de la faisabilité aujourd'hui.** Tant que la chaîne QR n'existe pas,
> un livre en « mention discrète » ou « livre de marque » est **bloqué à la fabrication** par un
> contrôle rouge délibéré. Voir §4.11. Choisissez « aucune » si vous voulez aller jusqu'au kit.

**2. Générer.** Le récapitulatif annonce la structure prévue et une estimation de fenêtres de
quota. Puis le tableau de bord vivant : timeline des étapes, narration en français, compteurs,
flux d'événements. Vous pouvez fermer la fenêtre.

**3. Ce qui se passe pendant que vous ne regardez pas** (docs/06 §2, dans l'ordre contractuel) :
carte d'identité et compilation des 57 prompts → vérification des prompts → étude de marché,
positionnement, contrat de lecture → recherche web → trois architectures candidates jugées →
bible, briefs, plan des visuels → voix de l'auteur → **chapitre par chapitre, en séquence** :
ouverture, rédaction, résumé de continuité, puis la boucle qualité (juges → réécritures ciblées →
re-juges, trois boucles au plus) → titres, tension, phrases-choc → introduction, conclusion,
préambule, essentiel, lexique → Bureau du Buzz → harmonisation, vérification des faits,
typographie sur le manuscrit complet → re-jugement sur diff → double jury final → visuels et
couverture → fabrication FR → kit KDP et paquet web → traduction EN et son Tribunal → **point de
contrôle final**.

**4. Ce qu'on vous demande en chemin.** Les faits critiques à valider (onglet *Faits*) — c'est
vous qui répondez du chiffre imprimé, pas le modèle. Et, si vous l'avez activé, le point de
contrôle sur le sommaire.

**5. Le point de contrôle final.** Trente à quarante-cinq minutes de lecture guidée : synthèse
qualité, ouverture, fin, les deux chapitres extrêmes selon le Tribunal, les faits engageants, la
couverture en situation (face avant **et** full-wrap déplié — la 4e se relit là, pas ailleurs), le
rapport anglais et dix extraits EN. Puis deux issues : **Valider** → le livre passe *prêt à
publier* et le kit s'ouvre ; **Renvoyer avec notes** → vos notes deviennent des consignes de
réécriture ciblée.

**6. Récupérer le kit.** Onglet *Exports*. Sur le disque :
`~/BookForge/exports/<bookId>/<edition>/kit-kdp/` — EPUB, PDF intérieur, couverture ebook,
full-wrap, `metadonnees.md` (description, 7 mots-clés avec leur statut attesté/proposé, 3
catégories, prix par marché avec redevance nette), `declaration-ia.md`, `checklist-publication.md`,
`plan-de-lancement.md`, `bio-author-central.md`, `citations.md`, `contenu-a-plus/`.
À côté : `paquet-web/`.

**7. Publier — à la main.** Suivez `checklist-publication.md`. Les cases que les validations
automatiques ont déjà cochées le sont ; celles marquées « à faire à la main » sont pour vous.
Objectif : dix minutes sur KDP sans réfléchir.

**8. Refermer la boucle.** Une fois le titre en ligne, onglet *Éditions* → écran **Publication** :
saisissez l'**ASIN**, l'**URL** de la fiche, l'**ISBN broché** s'il existe, et cochez « page du
site en ligne ». Tant que l'ASIN manque, le paquet web est signalé **incomplet** et le bouton
d'achat de votre page produit n'a pas de destination — Amazon n'attribue l'ASIN qu'à la
publication, personne ne pouvait le connaître avant.

Le `campaignCode` du QR, lui, **ne se modifie jamais** : des exemplaires papier circulent avec ce
code imprimé, et un QR imprimé ne se corrige pas.

**9. Mettre à jour, plus tard.** Menu *Mettre à jour* d'un livre : sept types de run partiel
(docs/15 §1). Les coûts mesurés, en proportion d'un livre complet : re-fabrication 0 %, une figure
1,4 %, un chapitre à retraduire 2,5 %, la vérification des faits 3,0 %, un chapitre réécrit 6 %.
Chaque mise à jour crée une édition ; l'ancienne passe *remplacée* et n'est jamais supprimée.

---

## 4. Quand ça casse

Un symptôme, une cause, un geste. Les causes viennent des relectures adversariales et des décisions
consignées — pas d'une liste générique.

### 4.1 La base est injoignable

**Symptôme.** Le Studio affiche « Base de données injoignable » ; ou `doctor` rend
`PostgreSQL joignable (SELECT 1)` en rouge ; ou le worker refuse de démarrer.

Le doctor distingue **trois** situations, parce qu'elles n'appellent pas le même geste :

| Ce qu'affiche le doctor                             | Ce qui se passe                                        | Le geste                                              |
| ---------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------ |
| `rien n'écoute sur ce port`                          | le conteneur est arrêté                                 | `docker compose up -d postgres`                        |
| `port ouvert, mais DATABASE_URL est absente`         | pas de `.env`                                           | copier `.env.example` en `.env`                        |
| `port ouvert, mais SELECT 1 a échoué : …`            | mauvaise base, mauvais accès, **ou un autre service occupant le port** | corriger `DATABASE_URL` — relancer le conteneur n'y changera rien |

Le troisième cas est le piège que le décalage de port (5433 au lieu de 5432) cherche justement à
éviter. Si un autre projet a pris 5433, changez le port publié dans `docker-compose.yml` **et**
`DATABASE_URL` dans `.env` — les deux, jamais un seul.

### 4.2 Le quota Claude est épuisé

**Symptôme.** Le run passe « en pause (quota) » et l'écran annonce :

> `Fenêtre de quota Claude Max épuisée. Reprise automatique à HH:MM. Vous pouvez fermer
> l'application.`

(ou, si le service n'a pas donné d'heure : « La génération reprendra dès que la fenêtre se
rouvrira. »)

**Ce n'est pas une panne.** C'est le comportement contractuel (docs/06 §5, docs/19 R1) : la
passerelle détecte la limite, le run se gèle, la reprise est automatique selon la progression
15 / 30 / 60 minutes, et **rien n'est payé deux fois** — l'idempotence par `inputHash` fait que
tout ce qui était fait le reste.

Ce qu'il ne faut **pas** faire : relancer en boucle. Le martèlement est exactement ce qu'ADR-10
interdit, et il ne vous rendra pas votre quota plus tôt.

Ce que vous pouvez faire : relancer **explicitement** le run une fois la fenêtre rouverte. Une
relance explicite est reprise immédiatement (la passerelle re-gèlera d'elle-même si le quota est
toujours épuisé) ; une pause posée par la boucle en cours attend la progression.

**Si l'heure annoncée paraît absurde** (plusieurs jours), c'est une lecture partielle du message du
service : elle est plafonnée à sept jours par construction, et la progression 15/30/60 reprend la
main au-delà. Vous ne perdez rien à relancer à la main.

**Si le run reste « en cours » sans aucune étape qui avance après une reprise de quota** : Redis
était peut-être indisponible à l'instant précis du réveil, et le run a été marqué actif sans que le
job soit enfilé. C'est un défaut connu (`docs/DETTE.md`). Geste : vérifier Redis
(`pnpm bookforge doctor`), puis mettre le run en pause et le relancer depuis le tableau de bord.

### 4.3 Une étape est en échec

**Symptôme.** Une branche de la timeline est rouge, le reste continue.

C'est le comportement voulu : après trois tentatives, la branche est marquée en échec et **n'arrête
que sa branche** (docs/06 §5). Le bouton « réessayer cette étape » est dans le tableau de bord.

Deux échecs sont **immédiats et délibérés**, sans trois tentatives : un prompt refusé par le linter
et un nom de schéma mort (docs/07 §4, « blocage immédiat »). Réessayer n'y changera rien — c'est le
gabarit ou le schéma qu'il faut corriger.

### 4.4 Le Tribunal ne converge pas

**Symptôme.** Le run est gelé, l'écran demande un arbitrage.

C'est prévu (docs/08 §2.3). Après trois boucles sans convergence, l'outil s'arrête et vous rend la
main. **Aucun seuil n'est jamais abaissé automatiquement, jamais.** Vos options : arbitrer (accepter
malgré le verdict — la trace reste), ou éditer le texte et relancer.

Relancer un run gelé **sans avoir arbitré** le regèle aussitôt, à zéro appel. Ce n'est pas un
blocage qui s'use : c'est un blocage qui attend une décision.

### 4.5 Un run est figé après une coupure

**Symptôme.** Machine éteinte brutalement, worker tué, coupure de courant. Au redémarrage, le run
ne repart pas tout de suite.

**Attendez vingt minutes.** C'est le bail d'étape (`STEP_LEASE_MS`). Rien en base ne distingue une
étape dont le processus est mort d'une étape en plein travail : le seul signal disponible est le
temps. Sans ce bail, un second worker déclarerait orphelines des étapes **en vol** et repaierait
l'appel. Le prix de la garantie « zéro artefact dupliqué », c'est ce délai.

Passé le bail, redémarrer le worker suffit : il remet les `running` orphelins en `pending` et
reprend le DAG.

Les commandes de l'interface ont un bail plus court, cinq minutes — aucune commande n'appelle le
modèle.

### 4.6 epubcheck refuse l'EPUB

**Symptôme.** La fabrication échoue avec la liste des erreurs epubcheck.

**C'est le garde-fou qui fait son travail.** Zéro erreur est une exigence de sortie (docs/13 §1.4,
docs/17 lot 6) ; les avertissements sont listés et ne bloquent pas. Il n'y a **pas de mode dégradé**
et c'est voulu : un EPUB invalide est un livre refusé par Amazon, découvert deux jours plus tard.

Les causes réellement rencontrées :

- **deux graphies d'un même terme de lexique** (« Café » et « cafe ») produisaient deux entrées au
  même identifiant. Le refus est désormais posé en amont, à la frontière, et nomme les deux
  graphies : corrigez le glossaire.
- **un repère de navigation vers une ressource hors spine** ;
- **une image absente** ou une ancre interne morte.

Le rapport nomme le fichier et la ligne dans l'EPUB. Corrigez la source, relancez une
**re-fabrication** (`refabricate`) : deux minutes, zéro appel au modèle.

### 4.7 « epubcheck introuvable » ou Java absent

**Symptôme.** `epubcheck introuvable (<chemin>) : lancez `node scripts/install-tools.mjs`…`, ou
`doctor` en rouge sur `Java ≥ 11 (epubcheck)`.

```
pnpm tools:install
```

Le script télécharge le jar dans `.tools/epubcheck/` **et**, si aucun Java système n'est trouvé, un
JRE Temurin 21 portable dans `.tools/jre` (D-030). Aucun droit administrateur n'est nécessaire :
c'est précisément pour cela que le JRE est portable — sur la machine d'origine, l'installeur MSI
n'existait qu'en portée machine.

Le jar peut être surchargé par la variable `EPUBCHECK_JAR`.

### 4.8 Chromium absent

**Symptôme.** `doctor` en avertissement sur `Chromium headless (Playwright)`, PDF print
impossible, tests e2e impossibles.

```
pnpm add -Dw playwright && pnpm exec playwright install chromium
```

Chromium n'est pas installé au premier `pnpm install` — 150 Mo pour un besoin qui n'arrive qu'à la
fabrication (D-009). Il sert à **deux** choses : paginer le PDF print (avec Paged.js, sans quoi les
en-têtes courants et les marges miroir ne sont pas appliqués) et rendre les schémas Mermaid et les
graphiques Chart.js.

Note : `mmdc` (mermaid-cli) **n'est plus vérifié ni requis** (D-028). Les schémas passent par le
même Chromium. Si un ancien document vous demande de l'installer, ignorez-le.

### 4.9 Ghostscript absent

**Symptôme.** `doctor` en avertissement sur `gs` ; la checklist de fabrication porte
« NON EXÉCUTÉ — ghostscript absent ».

**Ce n'est pas bloquant et l'intérieur reste conforme.** Ce qui manque est le post-traitement
(conversion en niveaux de gris, aplatissement). Les contrôles qui comptent — fontes réellement
embarquées, minimum 24 pages, ouvertures en belle page — sont mesurés sur le PDF produit,
indépendamment de Ghostscript.

Installez-le si vous voulez la ligne verte ; il n'a pas de canal npm fiable multi-plateformes,
c'est une installation système.

### 4.10 Le disque se remplit

**Symptôme.** `doctor` en rouge sous 5 Go, en avertissement sous 10 Go.

Ce qui grossit, par ordre :

1. **`~/BookForge/backups/`** — la rotation garde 7 jours, 4 semaines et 6 mois, et **chaque
   sauvegarde contient une archive COMPLÈTE** de `assets/` et `exports/`, pas un incrément
   (D-020 §2, dette assumée). Jusqu'à 17 copies intégrales peuvent cohabiter. C'est de loin le
   premier poste.
2. `~/BookForge/assets/<bookId>/` — images sources, fonds, SVG.
3. `~/BookForge/exports/<bookId>/<edition>/` — un jeu complet par édition, les anciennes n'étant
   jamais supprimées.
4. `~/BookForge/logs/`.

**La sauvegarde quotidienne se protège d'elle-même.** Sous 5 Go, elle s'annule avec un message qui
dit quoi faire :

> `Sauvegarde quotidienne annulée : il ne reste que <x> Go sur le volume de <…/backups> (seuil 5 Go,
> docs/18 §3). Libérer de l'espace, ou abaisser backups.keepDaily dans config.json.`

Deux gestes, dans cet ordre :

1. **abaisser la rétention** dans `config.json` — `backups.keepDaily`, `keepWeekly`, `keepMonthly`
   (défauts 7 / 4 / 6). C'est le levier propre ;
2. supprimer à la main les sauvegardes les plus anciennes dans `~/BookForge/backups/` (un
   répertoire par sauvegarde, nommé par son identifiant). N'en supprimez jamais une dont vous
   n'avez pas de plus récente **vérifiée**.

### 4.11 Un livre de marque refuse de se fabriquer

**Symptôme.** Contrôle rouge et bloquant : « la chaîne QR (génération vectorielle page 5 et page
Axion-IA n+6, relecture par décodeur, URL de campagne `?d=`) n'est pas encore implémentée
(D-030) — un livre de marque ne part pas sans elle ».

**C'est intentionnel, et c'est la bonne décision.** Un QR imprimé est irrévocable : un livre parti
à l'impression avec un QR faux ou absent ne se corrige pas. Plutôt qu'un livre muet, le contrôle
refuse.

Vos options aujourd'hui : régler le niveau de marque sur « aucune » (le contrôle vérifie alors
l'**absence** prouvée de toute référence, et il est vert), ou attendre l'implémentation de la
chaîne QR (`docs/DETTE.md`).

### 4.12 Une migration est en retard

**Symptôme.** Erreur Prisma évoquant une migration non appliquée, ou une colonne inconnue.

```
pnpm bookforge up
```

`up` applique `migrate deploy` puis rejoue les seeds à chaque démarrage : c'est le geste normal.
Pour l'appliquer seul, sans démarrer le reste :

```
pnpm --filter @bookforge/db run migrate:deploy
pnpm --filter @bookforge/db run seed
```

**Ne jamais utiliser `migrate:reset` sur votre base de travail** : la commande détruit toutes les
données. Elle existe pour les bases de test.

Le `doctor` **ne vérifie pas** l'état des migrations (il vérifie que la base répond). Une base
joignable mais en retard passe donc au vert : c'est inscrit dans `docs/DETTE.md`.

### 4.13 La sauvegarde échoue sous Windows

**Symptôme.** `tar: Cannot connect to C: resolve failed`, et la sauvegarde échoue.

**Cause.** Le `tar` fourni par Git — souvent premier dans le PATH sous Windows — lit
`-f C:\…\assets.tar` comme une spécification « hôte:chemin » et tente une connexion réseau.

Le code contourne le problème par construction : il passe un nom d'archive **relatif** et travaille
depuis le répertoire de sauvegarde, ce qui fonctionne avec GNU tar comme avec le `bsdtar` de
Windows. Si vous voyez encore ce message, c'est qu'un `tar` inhabituel est en tête de PATH.

**Le point important** : une archive en échec **annule toute la sauvegarde**. Elle ne s'enregistre
plus en annonçant « réussi » avec `assets/` et `exports/` manquants — c'était le défaut le plus
grave du lot 1, et il rendait les couvertures et les EPUB livrés non reconstructibles.

### 4.14 Le gate est rouge, ou vert et menteur

Pour un usage purement éditorial, vous n'avez pas besoin de `pnpm gate`. Si vous touchez au code :

- **Regardez le nombre de tests ignorés.** Un gate vert avec trente-trois ignorés n'est pas un gate
  vert (BLOCKED.md B-001). Un test qui s'ignore parce que la base est absente ne prouve rien.
- **Le budget de dix minutes n'est pas imposé** : le script affiche « budget dépassé » et sort
  quand même à zéro. Le temps réel est affiché ; regardez-le.
- **Les seuils de couverture ne sont pas armés** (`docs/DETTE.md`).
- Un filtre d'étape inconnu sort en code 2 avec la liste des étapes valides — ce n'est pas un
  succès, c'est une faute de frappe.

---

## 5. Sauvegarder et restaurer

### 5.1 Où vivent vos données (docs/02 §4)

```
~/BookForge/
  config.json                     préférences globales — jamais de secrets
  secrets/                        jeton Claude, clé OpenAI éventuelle — chmod 700
  assets/<bookId>/                images sources, fonds de couverture, SVG
  exports/<bookId>/<edition>/     kit-kdp/  et  paquet-web/
  backups/                        une sauvegarde par répertoire
  logs/
```

La racine est `~/BookForge` par défaut. Elle se déplace par `BOOKFORGE_HOME` (variable
d'environnement, prioritaire) ou par `dataRoot` dans `config.json`. Les chemins ne sont jamais en
dur dans le code.

**Ce qui n'est PAS là** : la base PostgreSQL, qui vit dans le volume Docker
`bookforge-postgres-data`. Un livre, c'est **les deux** : les fichiers et la base. C'est
exactement pourquoi une sauvegarde prend les deux.

### 5.2 Sauvegarder

```
pnpm bookforge backup          # sauvegarde complète + rotation
pnpm bookforge backup --list   # ce qui existe, le plus récent d'abord
```

Une sauvegarde contient : le dump PostgreSQL compressé, une archive de `assets/`, une archive de
`exports/`, et un **manifeste portant la taille et l'empreinte SHA-256 de chaque pièce**. Le bloc
d'empreintes est obligatoire, sans tolérance : sans lui, un dump corrompu serait appliqué à votre
base avec des `DROP TABLE` en tête.

**Rétention** (D-020 §4) : toutes les sauvegardes des **7 derniers jours utilisés**, puis une par
semaine ISO (4), puis une par mois (6). Sept jours, pas sept fichiers — vous sauvegarder dix fois
avant une opération risquée ne vous fait rien perdre. Les trois nombres se règlent dans
`config.json` : `backups.keepDaily`, `keepWeekly`, `keepMonthly`.

**La quotidienne automatique** (docs/18 §2) est déclenchée par `bookforge up`, une fois par jour,
sans effet si le jour est déjà couvert. `pnpm bookforge backup --auto` fait la même chose à la
demande. Elle se coupe par `backups.autoDaily: false` dans `config.json`.

> **Le point d'attention.** La quotidienne se déclenche **au démarrage**, pas sur une horloge. Une
> machine laissée allumée une semaine sans redémarrer BookForge n'aura qu'une seule sauvegarde. Si
> vous travaillez plusieurs jours d'affilée sans relancer `up`, lancez `pnpm bookforge backup`
> vous-même — et de toute façon avant toute opération risquée.

Et, comme le rappelle docs/18 §2 : `~/BookForge/backups/` devrait lui-même être couvert par une
sauvegarde externe (disque, cloud personnel). BookForge ne le fera pas pour vous.

### 5.3 Restaurer

```
pnpm bookforge restore 2026-08-06                    # dit ce qui serait écrasé, ne touche à rien
pnpm bookforge restore 2026-08-06 --yes              # exécute
pnpm bookforge restore 2026-08-06T101500 --yes       # une sauvegarde précise du jour
pnpm bookforge restore 2026-08-06 --yes --no-files   # la base seule, sans assets/ ni exports/
```

**Sans `--yes` (ou `--oui`), rien n'est touché.** La commande liste ce qui serait écrasé et rend la
main. C'est le garde-fou : la restauration est destructrice — le dump est appliqué avec
`--clean --if-exists`, les archives écrasent `assets/` et `exports/`.

Une date seule vise la **plus récente** sauvegarde de ce jour.

**Quatre refus avant la moindre écriture**, et chacun dit lequel :

1. **manifeste absent, illisible ou invalide** — un répertoire sans `manifest.json` n'est même pas
   listé comme sauvegarde ;
2. **schéma différent** — « Restauration croisée refusée : le dump ne vient pas du schéma courant »,
   avec la liste des migrations en écart. Vous ne pouvez pas restaurer dans une base dont le schéma
   a divergé sans le savoir ;
3. **empreinte manquante ou fausse** — « la sauvegarde est corrompue, restauration refusée » ;
4. **dump vide**.

Le dump est ensuite appliqué en **une seule transaction** (`--single-transaction`,
`ON_ERROR_STOP=on`) : si quoi que ce soit échoue, rien n'est défait. C'est la différence entre « la
restauration a échoué » et « la base est détruite » — le dump commence par des `DROP TABLE`. Le coût
assumé est qu'un très gros dump tient une transaction longue.

Si la base est restaurée mais qu'une archive résiste, le message le dit exactement : « La base a été
restaurée, mais l'extraction de `<clé>` a échoué » — vous savez alors où vous en êtes.

Le chemin de restauration est éprouvé pour de bon : 44 définitions de juges détruites, puis rendues,
sur la vraie base (BLOCKED.md B-001).

---

## 6. La première fois, et après

Si vous démarrez sur une machine neuve, dans cet ordre (docs/17 §6, docs/19 §4) :

1. `pnpm install` puis `pnpm tools:install` (epubcheck + JRE portable) ;
2. `pnpm add -Dw playwright && pnpm exec playwright install chromium` ;
3. copier `.env.example` en `.env` ;
4. `pnpm bookforge doctor` jusqu'au vert ;
5. `pnpm bookforge up`, puis §2.2 pour le worker et le studio ;
6. **`pnpm bookforge smoke --real`** — un appel réel via votre abonnement Max. Consomme du quota,
   ne tourne jamais en CI. À ce jour **ce chemin n'a jamais été exécuté** : c'est la première chose
   à faire avant de s'appuyer sur lui ;
7. **`pnpm bookforge calibrate`** avec vos livres exemples — la commande *mesure* l'écart entre les
   juges et vous, juge par juge. Elle ne règle rien : régler un seuil reste un geste humain.
   `--lang en` étalonne les juges anglais ; le corpus anglais est à fournir ;
8. un **livre pilote court** (~8 000 mots) pour mesurer quota et durée réels, puis ajuster ;
9. votre lecture complète du pilote, notes, durcissement des grilles ;
10. production.

Les points 6 à 8 ne sont pas une formalité. La durée réelle, la consommation réelle et le niveau
littéraire réel sont les trois choses que le dossier déclare **non garanties avant mesure**
(docs/19 §2). Tout le reste est testé ; ces trois-là s'observent.

---

## 7. Aide-mémoire

```
pnpm bookforge doctor [--json]             # NO_COLOR=1 pour retirer les couleurs
pnpm bookforge up
pnpm bookforge backup [--list] [--auto]
pnpm bookforge restore <date|id> [--yes] [--no-files]
pnpm bookforge secrets                     # liste les clés déposées — jamais leur valeur
pnpm bookforge secrets set <nom>           # la valeur se lit sur l'entrée standard
pnpm bookforge smoke [--real]
pnpm bookforge calibrate [--lang fr|en] [--real]
pnpm bookforge help
```

`secrets set` ne prend **jamais** la valeur en argument : elle passerait dans l'historique du
shell, en clair, pour des mois. Elle se lit sur stdin — `pnpm bookforge secrets set openai < cle.txt`
ou un copier-coller. Rien de ce que la commande affiche ne contient une valeur.

| Quoi                | Où                                        |
| ------------------- | ----------------------------------------- |
| Studio              | http://localhost:4780                     |
| WebSocket du worker | 4781                                      |
| PostgreSQL          | localhost:5433                            |
| Redis               | localhost:6380                            |
| Données             | `~/BookForge/` (ou `BOOKFORGE_HOME`)      |
| Kit KDP             | `~/BookForge/exports/<bookId>/<edition>/kit-kdp/` |
| Sauvegardes         | `~/BookForge/backups/`                    |
| Manques connus      | `docs/DETTE.md`                           |
| Blocages ouverts    | `BLOCKED.md`                              |

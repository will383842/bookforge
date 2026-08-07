# Relecture CONFORMITÉ — docs 01 à 19 contre le code (audit final, docs/17 §5)

Commit audité : `eef94e7`. Reprise de la relecture interrompue au premier audit.

**Méthode.** Chaque exigence est lue dans le document, puis vérifiée DANS LE CODE — jamais
dans `PROGRESS.md`, `DECISIONS.md` ou `docs/DETTE.md`, qui disent ce que l'auteur a cru
faire. Ces fichiers ont été consultés en fin de course, pour distinguer « su et non
corrigé » de « ignoré » : la différence compte pour le lecteur, jamais pour le constat.

**Question directrice**, apprise à ses dépens par ce dépôt : pas « le code existe-t-il ? »
mais « qui l'appelle, en partant d'un geste réel de l'utilisateur ? ». `rearmerLesPausesQuota`
a passé six lots écrit, testé et appelé par personne ; `config.llm.mode` neuf lots sans un
seul lecteur.

**Périmètre réellement couvert.** Documents 01, 02, 03, 05, 06, 07, 08, 09 (§6 et §6 bis),
10, 11, 12, 14, 15, 16, 18, 19 : lus intégralement et vérifiés par sondages ciblés dans le
code. Documents **04** (base de données, 352 lignes) et **13** (fabrication, 62 lignes) :
**non repris ligne à ligne ici**. Ils ont été couverts par les relectures de leurs lots
respectifs (1 et 6) et par `schema-coherence.test.ts`, qui confronte le schéma Prisma au SQL
des migrations et aux constantes du code — mais ce n'est pas la même chose qu'une relecture
de conformité, et je ne prétends pas le contraire. Le document **09** n'a été vérifié que sur
ses §6/§6 bis. C'est le reliquat de cet audit.

---

## CRITIQUE

### K1 — La suppression d'un livre n'existe pas (docs/18 §4)

> « `Book.deletedAt` : la suppression d'un livre est douce + purge explicite séparée
> (« vider la corbeille ») qui exige confirmation et fait une sauvegarde préalable. »

`deletedAt` existe en base sur `Book`, `AuthorPersona` et `Edition`
(`schema.prisma:42,147,193`), et il est **lu** partout comme filtre — `where: { deletedAt:
null }` dans `nouveau/actions.ts:203`, `mises-a-jour/actions.ts:136`, `donnees.ts`. Il n'est
**écrit nulle part**. Aucune action, aucune commande CLI, aucun écran ne pose une date de
suppression, et il n'existe ni corbeille, ni purge, ni sauvegarde préalable.

**Conséquence** : un livre créé par erreur, un essai, un doublon restent dans la bibliothèque
pour toujours. La colonne, son index (`@@index([deletedAt])`) et les filtres donnent
l'apparence d'une suppression douce implémentée — c'est la forme la plus coûteuse d'absence,
parce qu'elle ne se voit pas à la lecture du schéma.

**Rang.** CRITIQUE et non IMPORTANT : docs/18 place cette exigence dans « Intégrité », au
même rang que les transactions et les checksums, et la moitié dangereuse (la purge, qui
efface des fichiers) devra un jour être écrite. Un dépôt qui croit déjà avoir la suppression
douce l'écrira sans la confirmation ni la sauvegarde préalable que le document exige.

**Correction minimale** : une action `archiverLivre` qui pose `deletedAt`, un filtre
« archivés » en bibliothèque, et une commande `bookforge purge` qui exige une confirmation
explicite et appelle `runDailyBackup` avant d'effacer quoi que ce soit.

### K2 — La chaîne QR n'existe pas (docs/09 §6 et §6 bis, docs/16 §1)

> « Test de scannabilité automatique à la fabrication : le PDF est rastérisé à la taille
> réelle et le QR est relu par un décodeur. Il doit rendre l'URL attendue, sinon échec de
> fabrication. Un QR qu'on n'a pas relu est un QR dont on ignore s'il marche. »

Aucun module de `packages/fabrication/src` ne compose, ne rastérise ni ne relit un QR. Le
`campaignCode` est bien généré, porté par l'édition et **écrit dans le kit KDP**
(`kit/kdp-kit.ts`, `kit/web-package.ts`) — la moitié « identifiant » de la chaîne est faite.
La moitié « imprimée » ne l'est pas : ni le QR de la page 5 (message aux lecteurs), ni celui
de la page Axion-IA, ni le test de décodage que docs/16 §1 range parmi les tests unitaires
obligatoires.

**Conséquence** : aux niveaux de marque « mention discrète » et « livre de marque », deux
pages contractuelles du livre imprimé sont incomplètes. Et docs/09 §6 le dit mieux que moi :
**un QR imprimé est irrévocable**. C'est précisément le genre de pièce qu'il ne faut pas
livrer à moitié.

**Rang.** CRITIQUE au sens de la conformité — deux pages spécifiées ne sont pas produites —
mais **non bloquant pour un premier livre au niveau « aucune »**, où docs/10 §1 impose
justement l'absence de QR. Un pilote sans marque est donc conforme.

---

## IMPORTANT

### I1 — Aucun mot-clé ne peut jamais être « attesté » (docs/07 §4 bis)

> « Les 7 retenus en contiennent au moins 4 attestés. »

La moisson d'autocomplétion Amazon n'est pas implémentée. Le contrat de sortie de Z4 est
complet (`retainedKeywordSchema` distingue `attested`/`proposed` avec préfixe, place de
marché et rang), le kit l'affiche, la checklist d'export en fait un état à trois valeurs —
et `context.ts:185-189` injecte en clair : `attestationStatus: "INDISPONIBLE — aucune moisson
d'autocomplétion Amazon n'a eu lieu"`, en forçant tous les mots-clés en « proposés ».

**C'est exactement le repli que le document exige** (« le comportement en cas
d'indisponibilité est explicite et non silencieux »), et il est correctement câblé jusqu'au
kit. Ce qui manque est la fonctionnalité elle-même : la règle des 4 attestés sur 7 n'est
**jamais** satisfaite, et ne peut pas l'être. Le produit ne ment pas ; il ne tient pas la
promesse.

### I2 — Trois fonctions annoncées à l'écran et non implémentées

Toutes trois sont **déclarées absentes dans le code, avec leur référence de document** — le
dépôt ne prétend pas les avoir. Elles restent des exigences non tenues :

- **Contrôle anti-homonymie du nom de plume** (docs/10 §2 : « recherche web du nom de plume
  avec rapport ») — `personas/formulaire.tsx:206` l'annonce comme non branché.
- **Bouton « Analyser un narrateur »** (docs/10 §3) — même écran, même mention.
- **Chaîne d'illustration IA + contrôle OCR** (docs/11 §2 : « texte détecté → rejet
  automatique ») — `execute.ts:489-497` refuse explicitement l'étape. Le champ
  `textDetected` existe dans le schéma J11 ; rien ne le renseigne.

### I3 — L'édition manuelle d'un chapitre n'existe pas (docs/06 §5, docs/14 §2)

Le tableau des comportements contractuels de docs/06 §5 porte cinq lignes ; la cinquième —
« Édition manuelle d'un chapitre pendant pause → nouvelle `ChapterVersion`
`producedBy:"user"` ; à la reprise, re-jugement ciblé du chapitre modifié » — n'a aucun
support. `producedBy` n'apparaît **nulle part** dans `apps/studio/src`. L'onglet Manuscrit
de docs/14 §2 (« éditeur Markdown en rendu riche, diff entre versions, bouton "régénérer
cette section avec consigne" ») n'existe pas non plus.

C'est la dette la plus anciennement datée du projet (D-032, reportée du lot 8), et elle est
double : une ligne du contrat de reprise ET un onglet entier de l'atelier.

### I4 — La barre système n'affiche presque rien de ce qu'elle doit afficher (docs/14 §2)

> « Barre système discrète en haut : état Claude Max (fenêtre de quota), docker, disque,
> dernière sauvegarde — vert = invisible, problème = bandeau clair avec le bouton qui
> répare (`doctor`). »

`components/barre-systeme.tsx` affiche : base joignable ou non, nombre de livres, statut du
dernier run. **Ni quota, ni docker, ni disque, ni dernière sauvegarde, ni bouton de
réparation.** Le commentaire du fichier cite pourtant l'exigence mot pour mot et défend le
parti pris « vert = invisible » — lequel est juste, mais ne dispense pas d'afficher le rouge
quand il y en a.

**Conséquence** : les quatre alertes de docs/18 §3 (disque < 5 Go, sauvegarde en échec,
session Claude expirée, run en échec) n'ont pas de surface. Ironie du calendrier : le
déclencheur de sauvegarde quotidienne livré au lot 10 n'a aucun indicateur pour dire qu'il a
fonctionné.

---

## MINEUR

- **tRPC n'est utilisé nulle part** alors que docs/03 §1 le fixe dans la stack. Les huit
  fichiers `"use server"` d'`apps/studio` le remplacent par des Server Actions, ce qui tient
  l'intention (typage bout en bout) et que docs/02 §2 autorise explicitement (« tRPC **ou**
  route handlers typés »). L'écart est donc défendable — mais **il n'est consigné nulle
  part**, alors que CLAUDE.md l'exige pour tout écart aux specs. C'est le manquement, pas le
  choix technique.
- **Next.js 16 au lieu du 15 de docs/03 §1** : montée de version, même famille, sans trace
  dans `DECISIONS.md`.
- **`archive incrémentale` de docs/18 §2** : l'archive des assets est complète à chaque
  sauvegarde, pas incrémentale. Écart assumé et consigné (D-020 §2) — cité ici pour
  complétude.

---

## Ce qui est CONFORME, et vérifié dans le code

Cette section vaut autant que les précédentes : un audit qui ne liste que des manques ne dit
pas où en est le produit.

- **ADR-2 / docs/05 §3 — recherche web intégrée.** `execute.ts:74` active `["web_search"]`
  pour les seuls prompts de recherche, et `claude-max.ts:145` le traduit en outil
  `WebSearch` du SDK. Aucune clé tierce, conformément à ADR-2(b).
- **docs/05 §3 — file à priorités.** `queue.ts` sérialise tous les appels et fait passer les
  requêtes `interactive` devant les `background` : l'exigence « l'outil reste agréable
  pendant qu'un livre se génère » est réellement câblée, pas seulement déclarée.
- **docs/05 §3 — pauses de quota 15/30/60.** Corrigée au lot 10 (le compteur n'avait pas de
  moitié écrivante) ; la progression se produit désormais.
- **docs/07 §1 — le référentiel des 57.** `CORE_PROMPT_COUNT = 57` dans `catalogue.ts`, et
  les 69 fichiers de gabarits sont 57 cœur + 12 de moule, ce que docs/10 §4 prévoit
  explicitement (« 57 + somme des gabarits déclarés par les moules seedés »). Le chiffre
  n'est pas incohérent, contrairement à ce qu'un comptage naïf de fichiers suggère.
- **docs/06 §3 — garde-fous de longueur.** Le wizard affiche « Format court : le livre sera
  présenté comme un guide compact » sous le seuil, et « plusieurs fenêtres de quota seront
  nécessaires » au-dessus (`nouveau/formulaire.tsx:224-233`).
- **docs/08 §1 bis — lisibilité mécanique.** `readability` calcule avant tout appel LLM et
  déclenche W3 sans consommer de boucle de juge, comme le document l'exige.
- **docs/08 §2 — anti-complaisance.** Citations des reproches vérifiées mécaniquement,
  convergence bornée à 3 boucles, arbitrage humain sans abaissement de seuil, double jury
  sur le manuscrit assemblé en ordre mélangé.
- **docs/02 §3 — WebSocket hébergé par le worker sur 4781**, décision ferme, tenue.
- **docs/02 §4 — aucun chemin absolu en dur** : tout passe par `packages/shared/paths.ts`.
  C'est l'un des rares invariants que l'audit Casseur n'a pas réussi à casser.
- **docs/10 §5 — runners du banc d'essai.** `createBenchRunners` rend TOUJOURS les trois
  runners, les tiers marqués indisponibles sans clé, et le livre imprime le périmètre non
  testé. Livré au lot 10, branché au lot 10.

---

## Reliquat de cet audit

1. **docs/04** (base de données) et **docs/13** (fabrication) n'ont pas été repris ligne à
   ligne. Ce sont les deux documents les plus longs et les plus prescriptifs du dossier.
2. **docs/09** n'a été vérifié que sur ses §6 et §6 bis. La structure imposée du livre
   (§1-§5) — l'ordre des liminaires, la discipline recto, l'Essentiel, le lexique — n'a pas
   été confrontée au code dans cette passe.

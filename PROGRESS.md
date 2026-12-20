# PROGRESS.md — journal de bord de l'autopilot

Un bloc par lot (docs/17 §4) : ce qui est fait, les décisions, la dette laissée.

---

## Lot 0 — Socle

**Fait**

- Monorepo pnpm workspaces + Turborepo (ADR-5) : `apps/*` et `packages/*` déclarés,
  `packages/shared` et `packages/cli` réellement peuplés (les six autres paquets arrivent
  à leur lot : `db` L1, `llm` L2, `prompts` L3, `tribunal` L4, `fabrication` L6, apps L3/L8).
- TypeScript strict ESM (`tsconfig.base.json` : `strict`, `noUncheckedIndexedAccess`,
  `verbatimModuleSyntax`, `noUnusedLocals/Parameters`), ESLint 9 flat config
  (`no-explicit-any` en erreur, interdiction des chemins absolus en dur), Prettier.
- `docker-compose.yml` : postgres 16-alpine + redis 7-alpine, volumes nommés persistants,
  healthchecks, `noeviction` sur Redis (une clé de job évincée = un job perdu).
- `packages/shared` : `constants` (ports 4780/4781, prérequis, binaires), `config`
  (schéma zod de `~/BookForge/config.json`, défauts complets), `paths` (arborescence
  docs/02 §4 + garde-fous d'évasion de chemin), `logger` (pino + rédaction des secrets),
  `errors` (codes stables du domaine).
- `packages/cli` : `bookforge doctor` (15 vérifications réelles, injectables donc testées)
  et `bookforge up` (racine de données, docker compose, puis étapes futures déclarées
  `IGNORÉE` avec leur lot d'arrivée).
- `scripts/install.sh` (+ miroir `install.ps1`), `scripts/install-tools.mjs` (télécharge
  epubcheck 5.1.0 dans `.tools/`), `scripts/gate.mjs`.
- 79 tests unitaires (config, paths, logger, exec, render, doctor, up).

**Gate lot 0**

- `pnpm gate` VERT en 17,3 s (prettier, eslint, tsc, vitest ; Livre d'Or et builds
  déclarés indisponibles avec leur lot d'arrivée).
- `bookforge doctor` sur la machine réelle : verdict PRÊT avec 5 avertissements honnêtes
  (gs, mmdc, Playwright absents ; racine de données créée depuis par `up`).
- `scripts/install-tools.mjs` : epubcheck installé et vérifié (`EPUBCheck v5.1.0`).
- `bookforge up` : racine `~/BookForge` + `config.json` créés, services sains.

**Décisions** : D-001 à D-009 (voir DECISIONS.md).

**Relecture adversariale (docs/17 §5)** : rapport dans `reviews/lot-0.md`.
Agent Conformité : 6 écarts trouvés, 4 corrigés (install.sh réordonné selon docs/03 §3,
`secrets/` en 0700 dès sa création, `--coverage` dans le gate, fichier parasite `{}`
supprimé), 2 assumés et consignés (D-008, D-009).
Agent Casseur : 10 défauts trouvés, **tous corrigés** — 3 fuites du filtre de rédaction
des secrets (profondeur, clés d'objets, saut de ligne), un **faux « GATE VERT »** sur
étape inconnue, une collision de casse NTFS/APFS entre deux livres, un doctor qui
plantait si une sonde levait, `execCommand` qui rejetait au lieu de renvoyer un résultat,
l'expansion `%VAR%` de cmd.exe, deux acceptations silencieuses de configuration corrompue,
et une promesse qui restait suspendue sur POSIX si l'enfant ignorait SIGTERM.
Ses tests restent en place comme tests de non-régression.

**Total : 16 écarts, 14 corrigés, 2 assumés (D-008, D-009). Lot 0 clos.**

**Dette laissée**

- Sonde Postgres/Redis du doctor = connexion TCP. À remplacer par une vraie requête
  (`SELECT 1` / `PING`) au lot 1, quand `packages/db` existera.
- Playwright (Chromium) pas encore installé : nécessaire au lot 6 (PDF print) et au
  lot 8 (e2e). Le doctor l'annonce en avertissement.
- Seuils de couverture (docs/16 §2 : 80 % `packages/*`, 100 % sur machine à états,
  parseur pivot, linter de prompts, calculs KDP) : mesurés mais non bloquants tant que
  les fichiers concernés n'existent pas ; le gate de couverture est une exigence du
  lot 10, où il sera armé.

---

## POINT D'ARRÊT ET REPRISE — 2026-07-26

**Arrêt demandé par Will à la fin du lot 0.** L'autopilot s'est arrêté ici volontairement,
pas sur un blocage : aucun gate n'est rouge (voir `BLOCKED.md` : inexistant, donc rien de
bloqué).

### Ce qui est terminé

- **Lot 0 — Socle : gate VERT, commité.** Détail dans le bloc « Lot 0 » ci-dessus.
  106 tests passent (1 ignoré : contrôle POSIX non applicable sous Windows).
  Couverture mesurée à chaque gate : 75,7 % des lignes de `packages/*` — sous le seuil de
  80 % de docs/16 §2 uniquement parce que `packages/shared/src/schemas/` (amorcé pour le
  lot 1) n'est pas encore testé. Seuils armés au lot 10 (D-007).

- **Relecture adversariale du lot 0 : COMPLÈTE** (les deux agents ont rendu leur rapport,
  `reviews/lot-0.md`). Seule réserve consignée : le Casseur n'a pas eu le temps de couvrir
  `up.ts`, `render.ts`, `repo.ts`, `install-tools.mjs` — à reprendre dans l'audit final du
  lot 10.

### Ce qui est en cours, précisément

**Lot 1 — Données : bien avancé, PAS terminé** (pause demandée par Will le 2026-07-27).
`pnpm gate` est VERT dans cet état.

Fait et vérifié en exécution réelle :

- `packages/db/prisma/schema.prisma` : transcription complète et validée de docs/04 —
  **26 modèles** (les 26 du doc, ni plus ni moins), relations inverses, horodatages,
  suppression douce sur Book/AuthorPersona/Edition uniquement, les 5 index de docs/04 §5.
- Deux migrations appliquées, plus `migration_lock.toml` :
  `20260726230000_init` et `20260726231000_run_actif_unique_par_livre` (index unique
  partiel « un seul run actif par livre », docs/04 §3, en SQL brut commenté).
- **Les 24 champs `Json` ont tous leur schéma zod miroir** (docs/04 préambule), répartis
  en `common / persona / mold / book / judge / pipeline / fabrication`, et recensés dans
  le registre `JSON_FIELD_SCHEMAS` de `packages/shared/src/schemas/index.ts`.
- `packages/db/src/` : `client.ts` (singleton Prisma + `pingDatabase`), `seed.ts` +
  `seed-cli.ts`, `backup.ts` (dump/restore via `docker compose exec`, rotation 7/4/6),
  `index.ts`.
- **Seeds idempotents exécutés deux fois de suite** : 9 moules, 44 définitions de juges
  (22 × 2 langues, grilles ancrées de docs/08 §2), 3 profils de narration, 1 persona,
  57 gabarits de prompts — comptes vérifiés en base après double passage, zéro doublon.
- `packages/shared/src/env.ts` : chargeur `.env` maison, **11 tests**.

**Reste à faire pour finir le lot 1** (gate exigé : « migrate+seed rejouables ; test
restore ; typage db exporté ») :

1. **Tests manquants** — c'est le gros du reliquat, et c'est bloquant (docs/16 : les
   tests s'écrivent AVEC le lot) :
   - ~~test de croisement `schema.prisma` ↔ registre zod~~ **FAIT** :
     `packages/db/src/schema-coherence.test.ts` (11 tests) mécanise la revue de cohérence
     de docs/16 §2 — 26 modèles exacts, les 5 index de docs/04 §5, suppression douce aux
     3 bons endroits, horodatage partout, règle des clés étrangères (`LlmCall` seul
     découplé), chaque champ `Json` associé à son schéma zod et réciproquement, et les
     statuts de l'index unique partiel liés au code ;
   - tests unitaires des 7 fichiers de schémas zod (fixtures valides ET invalides,
     docs/16 §1) — **à faire** ;
   - tests d'intégration `packages/db` : seeds rejouables, invariants du référentiel,
     verrou « un seul run actif par livre » — **à faire** (l'outillage est prêt) ;
   - **test de restauration** (docs/18 §2 : « restore TESTÉ en CI — c'est le test qui
     compte ») : backup → destruction → restore → comparaison — **à faire**.
2. ~~`packages/db/src/testing.ts`~~ **FAIT** : base de test isolée (`TEST_DATABASE_URL`,
   sinon `<base>_test` — jamais la base de travail par accident), création à la volée,
   migration, `resetTestDatabase`, et détection d'indisponibilité pour que les tests
   d'intégration s'ignorent explicitement plutôt que de passer en silence.
3. Commandes CLI `bookforge backup` et `bookforge restore <date>` (annoncées « arrive au
   lot 1 » par `bookforge help`) branchées sur `packages/db/src/backup.ts` — **à faire**.
4. Remplacer les sondes TCP du doctor (Postgres/Redis) par de vraies requêtes —
   `pingDatabase` existe déjà côté db, il reste à le brancher — **à faire**.
5. ~~Trancher les deux écarts inter-docs~~ **FAIT** : décisions **D-010** (`RUN_KINDS` =
   union de docs/04 et docs/15 §1, avec les noms de docs/15 : ajout de `refresh-facts` et
   `new-edition-full`, `translate` devient `translate-sync`) et **D-011** (la phase de
   prompt `moule` est exigée par docs/10 §4 même si docs/04 ne l'énumère pas).
6. `pnpm gate` vert, relecture adversariale à deux agents, commit `lot-1: …`.

### Audit de vérification du 2026-07-27 (lecture seule)

Un agent a relu tout l'existant contre les docs. Résultat : **schéma Prisma conforme
champ par champ**, règle des clés étrangères respectée (seul `LlmCall` découplé), les
5 index exigés présents, `deletedAt` au bon endroit, migration de l'index partiel exacte,
`MOLD_KEYS`/`AUDIENCES`/`CHAPTER_KINDS`/ports cohérents avec les docs, et **toutes les
corrections de la relecture du lot 0 vérifiées présentes dans le code**.

Trois affirmations fausses de ce journal ont été corrigées ci-dessus : « 34 modèles »
(→ 26), « env.ts testé (13 tests) » (→ 11), et une liste « reste à faire » devenue
obsolète. Deux défauts réels ont été corrigés dans la foulée : `seed/molds.ts` ne
compilait pas (structure littérale ne portant pas les défauts zod) et `package.json`
exposait des chemins inexistants.

### Ordre des lots restants

Lots 2 → 10 inchangés (docs/17 §4) : passerelle LLM, pipeline + 57 prompts, Tribunal,
visuels, fabrication, traduction EN, studio UI, éditions, durcissement.

### Pour redémarrer la machine de développement

```bash
cd C:/Users/willi/Documents/Projets/Bookforge
docker compose up -d --wait      # postgres:5433 + redis:6380
pnpm install
pnpm bookforge doctor            # doit afficher PRÊT (avertissements gs/mmdc/Playwright normaux)
pnpm gate                        # doit être VERT
```

---

## Hors lot — amendement des specs : quatrième de couverture (2026-08-03)

**Constat.** Les docs produisaient le _contenu_ d'une 4e (Z3 dérivé, Z5, Z7, et la variante
fiction de docs/09 §4) mais aucune _surface_ ne le portait : `CoverDesign.layers`
(docs/11 §3) n'énumérait que six couches, toutes de la face avant, et l'export full-wrap
ne spécifiait que le calcul du dos. Le panneau arrière serait parti vide, et le code-barres
imprimé par KDP aurait recouvert ce qu'on y aurait mis.

**Fait.** docs/11 §4 (géométrie des trois panneaux, sept couches du panneau arrière,
variante fiction, sept invariants mécaniques bloquants, contrôle J11 « lisible en 15 s »),
et ses répercussions : docs/09 §1 (la page 5 est intérieure, distincte du carton),
docs/13 §2 (ordre imposé PDF intérieur → full-wrap, le `pageCount` conditionne le dos),
docs/14 (vue full-wrap dépliée dans l'onglet Couverture et au checkpoint),
docs/16 §1 (sept tests unitaires + Livre d'Or). Décision **D-012**.

**Non fait, volontairement.** Aucun 58e prompt : docs/07 §1 pose que 57 est LE référentiel
unique (seeds, test de comptage, linter). Aucune ligne de code : l'Atelier images est au
lot 5, la base du lot 1 n'a rien à migrer (`CoverDesign.layers` est un `Json`).

**Dette créée.** Lot 5 : table `packages/fabrication/kdp-specs.ts` — les valeurs numériques
(fond perdu, marge de sécurité, gabarit du code-barres, seuil de pages du texte de dos,
épaisseur papier) sont posées comme **repères à revérifier contre la doc KDP en vigueur**,
avec la date de vérification inscrite dans la table. Ne pas les figer sans cette
vérification.

---

## Hors lot — amendement des specs : liminaires, mise en page, lisibilité, mots-clés (2026-08-03)

**Vérifié d'abord, écrit ensuite.** Quatre exigences formulées étaient **déjà couvertes, et
plus strictement que demandé** — rien n'a été ajouté pour elles : « À retenir » en fin de
chapitre (invariant mécanique docs/09 §3), lecture accessible à un enfant de 12 ans (les
specs visent **10 ans** : J1 bloquant à 9/10 si le titre promet la simplicité, plus W3, J2
et les 30+ analogies de R5), traduction anglaise (doc 12 + Tribunal EN complet, 44 grilles),
recherche de titre (S3/S4/S6/Z1/Z4).

**Sept manques réels, comblés.** Liminaires avec discipline recto (faux-titre 1, blanche 2,
titre + logo éditeur 3, mentions légales 4, message aux lecteurs + QR 5, sommaire 7,
avertissement ensuite) · page d'ouverture de chapitre · message aux lecteurs et QR traçable ·
folios et en-têtes courants (verso = livre, recto = chapitre) · contrat typographique macro
(grille de ligne de base, empagement, césure, orphelins) · indices de lisibilité mécaniques ·
séparation attesté/proposé sur les mots-clés. Décision **D-013**.

**Non fait, volontairement.** Aucun prompt ajouté : le message aux lecteurs et l'avertissement
sont des gabarits fixes, comme la demande d'avis. 57 reste le référentiel unique.

**Dette créée — deux points à ne pas perdre.**

1. **Le QR n'est traçable qu'à moitié dans ce dépôt.** BookForge est local : la route
   `/r/<code>`, le comptage des scans et le tableau de bord de pilotage vivent sur
   **axion-ia.com** (autre dépôt), avec leurs obligations RGPD. **La destination doit
   exister avant qu'un livre parte à l'impression** — un QR imprimé est irrévocable.
2. **La moisson d'autocomplétion Amazon** (lot 3) dépend de points d'entrée non
   contractuels. Le repli « tous les mots-clés en proposés » doit être visible dans l'UI et
   dans le kit KDP, jamais silencieux.

Le lot 6 (fabrication) est le plus chargé par cette décision : liminaires, discipline recto,
contrat typographique, en-têtes courants, relecture du QR par un décodeur.

---

## Hors lot — amendement des specs : présence web et retour de publication (2026-08-03)

**Fait.** docs/13 §3 (le kit livre enfin Z6, Z7 et la description A+ — produits mais non
livrés, même famille de trou que la 4e de couverture), §3 bis (paquet web vers
axion-ia.com : jaquettes, textes, extraits citables E0/E9, JSON-LD `Book`), §3 ter (ce qui
est indexable, contrainte d'identité d'auteur) ; docs/15 §2 bis (retour de publication) ;
docs/04 (`Edition` : `campaignCode`, `asin`, `amazonUrl`, `printIsbn`, `webPublishedAt`).
Décision **D-014**.

**Rien ajouté** pour l'analyse multi-angles (Tribunal, jugé quatre fois sous quatre angles),
l'audio (U1-U5, J12, V1.1 — décidé docs/01 §2), l'anglais (doc 12, optionnel par livre) et
le référencement Amazon (Z1/Z3/Z4/Z5/Z6/Z7 + Z8 bloquant) : déjà couverts.

**⚠️ Celui-ci touche le lot 1, en cours.** Cinq champs ajoutés sur `Edition` dans le schéma
NORMATIF docs/04 : `schema.prisma`, une migration, le schéma zod miroir et ses tests sont à
reprendre **avant de clore le lot 1**. Les deux amendements précédents (D-012, D-013) ne
touchaient aucun code ; celui-ci si.

**Dette créée.**

1. **L'ASIN n'existe pas à la fabrication** — le paquet web sort avec un bouton d'achat sans
   destination jusqu'à saisie manuelle (docs/15 §2 bis). L'UI doit le signaler ; un test ne
   peut pas l'attraper.
2. **Le `campaignCode` est immuable pour une édition imprimée** : des exemplaires papier
   circulent avec ce code. Ne jamais le régénérer sur `refabricate`.
3. **Hors dépôt, sur axion-ia.com** : page produit par livre, route `/r/<code>` + comptage,
   tableau de bord de pilotage. La destination du QR doit exister **avant** toute impression.

---

## Hors lot — audit de cohérence intégral (2026-08-03)

Lecture des 21 docs (dont les 8 jamais relus depuis D-012/013/014) + résolution mécanique
de tous les renvois « doc N §X » + recontrôle des comptages 57/17+5/44. **11 défauts
corrigés — 4 venaient de mes trois amendements, 7 étaient préexistants.** Détail : D-015.

Les trois qui auraient coûté cher : `campaignCode` prétendait porter un axe FORMAT que son
`@unique` sur `Edition` ne peut pas exprimer (résolu : format = suffixe d'URL) ; la page 5
newsletter + le logo éditeur violaient le scan mécanique du toggle marque « aucune »
(résolu : la page obéit au toggle, vérifié dans les deux sens à la fabrication) ; le
schéma NORMATIF docs/04 portait trois commentaires périmés (RUN_KINDS d'avant D-010,
phase `moule` absente, brand à 2 états pour un toggle à 3) que l'autopilot aurait
transcrits tels quels au lot suivant.

**Reste sain et vérifié** : comptages, ordre contractuel du DAG, renvois inter-docs (tous
résolvent), `aplus` déjà présent dans les types d'assets/exports.

---

## Hors lot — amendement du playbook : parallélisation intra-lot (2026-08-03)

docs/17 §4 bis créé (hiérarchie orchestrateur/escouades/vérificateurs, fan-out 20-40 sur
les unités sans couplage, zones single-writer, worktrees isolés, plafonds honnêtes),
prompt maître et CLAUDE.md (racine + miroir §2) mis à jour pour l'invoquer. Décision
**D-016**. Les lots, gates et relectures sont inchangés — la parallélisation achète du
temps mur, pas des exemptions.

---

## Hors lot — amendement des specs : page Axion-IA n+6 (2026-08-03)

La case « Page marque (si brand) » de docs/09 §1, vide de toute spécification, devient la
**page Axion-IA** (docs/09 §6 bis) : 3-4 lignes concrètes sur les services, une preuve,
UN SEUL QR vers la réservation d'appel (`?d=appel`, le funnel), contact en ligne de texte,
120 mots max, zéro superlatif, relue par le Juge Voix, absente au niveau « aucune ».
Contrat d'URL généralisé avec la destination `?d=news|appel|contact` résolue côté serveur.
Décision **D-017** — rattrape aussi un défaut résiduel de D-015 dans le test QR de docs/16.

**Dette (hors dépôt)** : la route `/r/<code>` d'axion-ia.com doit résoudre `?d=` vers
`/fr/appel`, `/fr/contact` et l'inscription à la lettre — à construire AVANT la première
impression, avec le comptage par (code, destination) dans la console de pilotage.

---

## Lot 1 — Données (2026-08-04)

**Le fait marquant : ce lot n'avait jamais tourné.** Écrit sur deux machines successives
dépourvues de PostgreSQL, il n'avait été vérifié que comme _texte_. La troisième machine
(`D:\Projets\Bookforge`) avait Docker Desktop et WSL 2 installés — contrairement à ce que
décrivait `BLOCKED.md` B-001, dont l'inventaire a été refait avant toute confiance. B-001
est **levé** (manœuvre détaillée dans `BLOCKED.md`).

**Fait**

- `packages/db/prisma/schema.prisma` : 26 modèles de docs/04, 24 champs `Json`, les 5 index
  de docs/04 §5, index unique partiel « un seul run actif par livre », suppression douce sur
  Book/AuthorPersona/Edition. **3 migrations appliquées sur une vraie base**, dont
  `20260803180000_edition_retour_publication` (les 5 champs D-014 sur `Edition`), écrite le
  2026-08-03 et jamais exécutée jusqu'ici.
- Les 24 champs `Json` ont leur schéma zod miroir (7 fichiers), recensés dans
  `JSON_FIELD_SCHEMAS` — croisement mécanisé dans les deux sens par
  `schema-coherence.test.ts`. Comptages revérifiés : 26 modèles / 24 Json / 24 entrées.
- **Seeds idempotents prouvés en exécution réelle** : deux passages consécutifs,
  9 moules / 44 juges (22 clés × 2 langues) / 3 profils / 1 persona / 57 gabarits,
  recomptés en SQL après le second passage — zéro doublon.
- **Sauvegarde/restauration éprouvée de bout en bout** (docs/18 §2) : `bookforge backup`
  (rotation 7/4/6, manifest listant les migrations), destruction réelle des 44 définitions
  de juges, `bookforge restore <id> --yes`, référentiel intégralement rendu.
- CLI `bookforge backup` / `backup --list` / `restore <date> --yes` branchées sur
  `packages/db/src/backup.ts`.
- Sondes du doctor : les connexions TCP sont remplacées par de vraies requêtes
  (`SELECT 1` sur PostgreSQL, `PING` sur Redis) — dette du lot 0 apurée.
- Base de test isolée **par travailleur Vitest** (`testing.ts`), tests d'intégration
  (seeds rejouables, verrou de run actif, restauration) et tests unitaires des 7 fichiers
  de schémas zod (391 tests à eux seuls).

**Gate lot 1** — « migrate+seed rejouables ; test restore ; typage db exporté » : les trois
vérifiés en exécution réelle, pas seulement en lecture.

- `pnpm gate` **VERT** en 64 s : prettier, eslint, tsc, vitest **575 réussis / 1 ignoré**
  (contrôle POSIX non applicable sous Windows), couverture 91,4 % des lignes de `packages/*`.
- `bookforge doctor` : **PRÊT** (3 avertissements : gs, mmdc, Playwright — lots 5/6/8).

**Décisions** : D-010 à D-020 (voir DECISIONS.md).

**Relecture adversariale (docs/17 §5)** : rapport dans `reviews/lot-1.md`. Quatre agents
(deux Conformité, deux Casseurs, en parallèle). **4 défauts CRITIQUES et 19 IMPORTANTS
corrigés avant ce commit.** Le cœur du lot — schéma, migrations, miroirs zod, seeds, verrou
de run — est sorti propre des quatre relectures ; la totalité des défauts bloquants était
concentrée dans `backup.ts` et dans l'outillage de test.

Les quatre critiques : les seeds n'étaient pas rejouables en concurrence (`update: {}` →
upsert non atomique, suite rouge par intermittence) ; `bookforge backup` perdait `assets/`
et `exports/` en annonçant « réussi », et sur cette machine `tar` échoue systématiquement
(GNU tar lit `C:\…` comme « hôte:chemin ») ; une restauration qui échouait en cours
DÉTRUISAIT la base (`--clean` sans `--single-transaction`) ; aucun contrôle d'intégrité, si
bien qu'un dump vide ou tronqué se « restaurait » avec succès.

Trois d'entre eux partageaient le même vice — **un échec traité comme une absence** — qui est
aussi celui du gate vert à 32 tests ignorés (B-001). Règle retenue pour les lots suivants :
_quand une vérification ne peut pas être faite, ce n'est pas un succès._

Éprouvé en réel après correctifs : sauvegarde avec assets et exports, destruction des
fichiers ET des lignes, restauration complète, contenu identique — et refus explicite d'une
sauvegarde dont l'empreinte ne correspond plus.

**Trois défauts que le blocage avait cachés** (détail et arbitrages : D-019). Aucun n'était
atteignable tant que la base manquait — ils vivaient précisément dans le code que son absence
rendait inexécutable :

1. **`safeParse` n'était pas sûr** — `sourceRefSchema` levait une `TypeError` non capturée sur
   une URL malformée, au lieu de renvoyer `success:false` : zod exécute les raffinements même
   après l'échec de `.url()`. C'est exactement le cas que N.1 anticipe (un LLM qui rend
   « voir le rapport annuel » en guise de lien).
2. **Un gate vert qui n'avait rien vérifié** — le CLI Prisma était cherché à un chemin en dur
   inexistant sous pnpm isolé ; `migrate deploy` échouait en `MODULE_NOT_FOUND`, l'échec était
   traduit en « base injoignable », et **32 tests d'intégration se déclaraient IGNORÉS** sur
   une machine où PostgreSQL tournait parfaitement.
3. **Les fichiers d'intégration se truncataient mutuellement** — `pool: "forks"` n'a jamais
   voulu dire « un seul fork », contrairement au commentaire de `vitest.config.ts`.

**Dette laissée**

- **Gabarits de moule non seedés** : `MOLD_SEEDS` déclare 12 gabarits de phase `moule` qui ne
  produisent aucune ligne `PromptTemplate`, et le test fige le total à 57. docs/10 §4 exige
  « 57 + somme des gabarits déclarés par les moules seedés » mais en fait un critère
  d'acceptation du **lot 3** : l'assertion devra être inversée là-bas.
- **Archive des assets non incrémentale** (D-020 §2) : jusqu'à 17 copies intégrales
  cohabitent. Déduplication par empreinte au lot 10, les SHA-256 sont déjà au manifeste.
- **Seed additif, `status`/`kind` sans contrainte SQL, bases de test partagées entre
  processus, `jsonValueSchema` profond** : détail et échéances en D-020 §7.
- **Playwright/Chromium non installé** — nécessaire au lot 6 (PDF print) et au lot 8 (e2e).
  `gs` et `mmdc` non installés (optionnels, lot 5). Le doctor les annonce.
- Seuils de couverture toujours mesurés sans être bloquants : armés au lot 10 (D-007).
- Bases de test `bookforge_test_w<N>` créées à la demande, une par travailleur : bornées par
  le nombre de cœurs, jamais purgées automatiquement. Sans conséquence, à balayer au lot 10.
- Le périmètre non couvert par la relecture du lot 0 (`up.ts`, `render.ts`, `repo.ts`,
  `install-tools.mjs`) reste à reprendre dans l'audit final du lot 10.

---

## Lot 2 — Passerelle LLM (2026-08-04)

**Fait** — `packages/llm`, paquet neuf (4e des 8).

- **Contrat unique** `LlmGateway` transcrit de docs/05 §1. Trois implémentations
  interchangeables : `ClaudeMaxGateway` (production, ADR-2), `MockGateway` (ADR-8),
  `ApiKeyGateway` (repli ADR-10). La politique — file, délai, retries, quota, schéma,
  journal — est écrite **une seule fois** dans `Gateway` et partagée : dupliquée trois
  fois, elle aurait divergé, et c'est justement la partie qui touche au quota.
- **Claude Agent SDK**, pas le SDK API : la passerelle réutilise la session Claude Code
  déjà connectée au compte Max. Se tromper de paquet aurait violé l'ADR-2 au cœur du
  module le plus critique.
- **Zone quota en TDD** (CLAUDE.md) : `quota.ts`, `queue.ts` et `retry.ts` ont été écrits
  **après** leurs tests — 25 tests avant la première ligne d'implémentation.
- File à priorités, concurrence 1 plafonnée à 2 et **partagée par tout le processus** ;
  quotas avec reprise 15/30/60 et heure affichable ; 3 retries exponentiels ; délai de
  15 min par appel ; sortie structurée avec **une** relance citant l'erreur de validation ;
  journalisation `LlmCall` de chaque appel, succès **et** échecs ; mode RECORD anonymisant ;
  pièces jointes images (mode flux du SDK — le mode message unique ne les supporte pas).
- `bookforge smoke` (mock, sans quota) et `bookforge smoke --real` (UN appel réel,
  documenté, jamais en CI).

**Gate lot 2** — « tests d'intégration passerelle (schéma, retry, pause quota simulée,
appel hors-run) ; `bookforge smoke --real` documenté » : les quatre tests existent et
prouvent leur objet ; `smoke` tourne en mock.

- `pnpm gate` **VERT** en 73 s : 611 tests réussis, 1 ignoré, couverture 89,6 %.

**Décisions** : D-021.

**Relecture adversariale (docs/17 §5)** : rapport dans `reviews/lot-2.md`. **4 défauts
CRITIQUES et 12 IMPORTANTS corrigés avant ce commit.**

Les quatre critiques : `attachments` déclaré mais **jamais transmis** (un juge multimodal
aurait reçu son appel sans son image, sans erreur) ; la passerelle de production lisait
`message.text` là où le SDK renseigne `message.result`, et **n'avait aucun test** ; une
panne du journal transformait un appel déjà payé en exception, et pouvait **effacer un
`quota_exhausted`** ; enfin mon propre correctif d'un point de conformité faisait payer
**deux appels pour rien** sur tout prompt de recherche dont le schéma ne déclare pas
`sources`.

Deux enseignements dépassent le lot : **un type que personne ne lit ment** (`attachments`
était déclaré, documenté et inerte), et **une déclaration de types écrite par nous ne
prouve rien** — la nôtre validait une lecture erronée du SDK. C'est la documentation
officielle qui a tranché, et elle a révélé au passage qu'`allowedTools` **ne restreint
rien** : sous `bypassPermissions`, `Read`, `Write` et `Bash` étaient auto-approuvés.

**Dette laissée** (détail et échéances en D-021)

- **`smoke --real` jamais exécuté** : le chemin ADR-2 n'est prouvé par aucun appel réel.
  À faire une fois — c'est la seule chose qui validera le SDK, sa version et le drapeau
  `allowDangerouslySkipPermissions`.
- **Aucune annulation propagée** : un appel abandonné sur délai continue de consommer du
  quota côté Claude. `interrupt()` existe sur l'objet `Query` ; à brancher au lot 3.
- **`disallowedTools` est une denylist** : toute primitive ajoutée par une version
  ultérieure du SDK sera autorisée par défaut. À revérifier à chaque montée de version.
- **Fixtures du Livre d'Or** : seule une fixture de démonstration existe ; le jeu complet
  arrive au lot 3 avec les 57 schémas (prévu par docs/17 §4).
- Le Claude Agent SDK n'est pas installé (import dynamique) : `pnpm add -w
@anthropic-ai/claude-agent-sdk` avant le premier `smoke --real`.

## Lot 3 — Pipeline & prompts (2026-08-05)

**Fait.** Le pipeline écrit un livre. Les 57 gabarits maîtres et leurs schémas de sortie, les
12 gabarits de moule, le plan de run, le moteur d'exécution, et le Livre d'Or qui prouve que
la chaîne tient de bout en bout.

- **Les 57** (docs/07) : 54 de l'annexe 99 PARTIE C + E0, E9, E10, chacun portant les cinq
  sections du contrat, ses auto-vérifications et son schéma zod. Neuf familles de schémas,
  `.strict()` partout et `.finite()` sur tout nombre non borné. VÉRIF-PROMPTS niveau 1 est
  bloquante et prouvée sur les 57 ; le niveau 2 (juge LLM, UN appel) applique ses corrections
  par recompilation ciblée et refuse le run sur un constat bloquant.
- **Le plan de run** (docs/06 §2) : le DAG type traduit en code, arête par arête, avec son
  « ordre contractuel à retenir ». Aucun `if (mold.key === …)` — le critère d'acceptation de
  docs/10 §4 est tenu, y compris pour le moule fiction qui retire quatre pièces. La cascade de
  docs/06 §3 retrouve les deux repères chiffrés du dossier.
- **Le moteur** (`apps/worker`) : lancement, contexte lu en base, compilation, linter, appel,
  validation, persistance, ordonnancement, files BullMQ, reprise. Le plan est ARCHIVÉ avec le
  run — `StepState` ne porte aucune arête, et sans lui un worker qui redémarre ne saurait plus
  quoi attendre.
- **Le Livre d'Or** (docs/16) : « Guide de test », 3 chapitres, 4 284 mots, 2 schémas + 1
  graphique, 4 termes de lexique. 52 étapes, 21 tests, **22 s** contre les 5 min visées. Il
  vérifie que le manuscrit est un vrai livre — sept pièces dans l'ordre du moule, pivot
  valide, trois chapitres DISTINCTS avec leur résumé de continuité, mots recomptés par le
  parseur et non crus sur parole — et que la reprise après coupure ne repaie rien.

**Gate lot 3** — « Livre d'Or jusqu'au manuscrit complet en mock ; kill-resume test vert ;
VÉRIF-PROMPTS opérationnelle sur les 57 » : les trois sont tenus, et le gate est
**REPRODUCTIBLE** (deux exécutions vertes consécutives — il ne l'était pas).

- `pnpm gate` **VERT** en 130 s : 1 024 tests, Livre d'Or 21 tests en 23 s, couverture 80,0 %
  (`apps/worker` inclus pour la première fois — près de 2 000 lignes qui n'étaient pas
  mesurées). Les modules à 100 % exigés par docs/16 §2 restent à 100 % lignes.

**Décisions** : D-022 à D-025.

**Ce que l'EXÉCUTION a révélé, et qu'aucune relecture n'aurait vu.** Le premier lancement réel
a échoué à la deuxième étape, puis plus loin, puis encore. Six défauts, tous des contrats
faux : un persisteur qui lisait un champ que le schéma n'a jamais eu ; une étape « juge des
prompts » qui rejouait S2 en croyant juger ; `A5` dépendant de `A3` là où docs/06 §2 écrit une
chaîne ; `pending → failed`, transition illégale, sur une étape tombée avant de démarrer ; et
des variantes de fixtures par étape jamais résolues — **les trois chapitres du Livre d'Or
étaient identiques**, et un test moins exigeant les aurait validés.

**Relecture adversariale (docs/17 §5)** : rapport dans `reviews/lot-3.md`. **5 constats
CRITIQUES et 25 IMPORTANTS corrigés avant ce commit** ; 68 tests du casseur restent en place.

Les cinq critiques : le juge des prompts parlait et personne ne corrigeait ; le gel du
PromptSet affirmait un linter vert **écrit en dur** dans un fichier qui pose qu'« une absence
n'est jamais un succès silencieux » ; une édition manuelle était conservée et jamais utilisée ;
BullMQ était un récepteur sans émetteur (**aucun `queue.add` dans tout le dépôt**) ; et une
étape échouait dès la première tentative là où docs/06 §5 en accorde trois.

Le plus grave venait du casseur : **un run en pause quota restait figé pour toujours**. Rien
ne faisait jamais `paused_quota → running`, et comme ce statut occupe le verrou « un seul run
actif par livre », le livre devenait impossible à relancer alors que son manuscrit était
écrit.

Trois enseignements dépassent le lot :

1. **Une fonction sans appelant est une dette, pas une fonctionnalité.** Le validateur de
   structure était écrit, couvert à 100 %, et appelé par personne. W4/W5/W6 étaient payées et
   n'écrivaient pas un caractère : le « manuscrit complet » du gate était le texte brut de E3.
2. **Le mensonge le plus dangereux est celui qu'on se fait dans un commentaire.** Le gel
   expliquait longuement pourquoi il ne fallait jamais affirmer une vérification non faite —
   et l'affirmait, deux cents lignes plus bas.
3. **Un gate rouge une fois sur deux ne prouve rien.** La suite unitaire et le Livre d'Or
   partageaient une base de test ; le second relevait les étapes du premier comme un écart.

**Dette laissée** (détail et échéances en D-025)

- **Les éditions manuelles ne sont pas relues à l'exécution** : préservées, respectées par le
  juge, mais l'exécution compile toujours depuis le disque — donc les versions de gabarits non
  plus. Lot 8, avec l'écran Prompts.
- **`CommandQueue` est inerte** : pause, annulation, priorité, « réessayer cette étape ». Le
  moteur honore déjà une pause posée en base, ce qui rend la commande implémentable sans le
  toucher. Lot 8.
- **Les événements ne sont pas publiés par CHAQUE transition** mais une fois par job terminé ;
  aucun `AppEvent` n'est écrit. Lot 8, avec la timeline.
- **Z3, Z5 et Z7 n'entrent pas dans le livre** alors que docs/06 §2 l'exige : elles
  échapperont au double jury tant qu'elles ne sont pas des pièces. À trancher au lot 6.
- **La borne de longueur d'un prompt est constante** alors que le contexte croît avec le
  livre : le contrôle attrape une explosion, pas une dérive.
- **Après une vraie coupure, le run attend l'expiration d'un bail de 20 minutes** avant de
  reprendre l'étape en vol. Rien en base ne distingue une étape morte d'une étape vivante ; le
  seul signal est le temps. Un battement de cœur par worker serait plus juste.

## Lot 4 — Tribunal & banc d'essai (2026-08-05)

**Fait.** Le tribunal juge, exige des preuves, fait réécrire, et sait s'arrêter pour
demander un humain. Le banc d'essai exécute les artefacts au lieu de les croire.

- **La mécanique pure** (`packages/tribunal`, 99,4 % couvert) : garde de lisibilité
  Kandel-Moles avec liste de fréquence française embarquée ; vérification des citations par
  sous-chaîne normalisée — paraphrase refusée, citation de moins de 3 caractères signifiants
  refusée ; note CALCULÉE (moyenne pondérée de la grille), jamais lue du modèle ; obligation
  de charge ; boucles bornées à 3, aucun abaissement de seuil nulle part ; agrégation du
  rapport par (juge, langue, cible).
- **Les 44 grilles** (22 juges × FR/EN, annexe 99 PARTIE D) seedées avec leurs ancres
  concrètes ; les juges fiction J-F1..J-F5 remplacent J1/J3/J14 sur le moule roman et leur
  refus route vers W1/W2 comme les autres.
- **Le worker** : TRIBUNAL:chapitre:i après E4:i (le chapitre suivant attend le verdict),
  TRIBUNAL:pieces, re-jugement sur diff, double jury sur manuscrit inversé reproductible,
  banc d'essai. Salve interrompue par le quota ⇒ `paused_quota`, tentative rendue, reprise
  idempotente PAR JUGE — jamais une convergence sur une salve incomplète. Non-convergence
  après 3 boucles ⇒ `ARBITRATION_REQUIRED`, run `paused_user`, `arbitrateVerdicts` pose un
  `humanOverride` sur le dernier verdict seulement ; relance sans arbitrage = re-gel à zéro
  appel.
- **Le banc** (L.3) : l'artefact est exécuté TEL QUE PUBLIÉ via l'enveloppe `{output}`,
  sur ≥ 2 cas d'entrée DIFFÉRENTS (levée sinon), sortie vide refusée mécaniquement ; J16
  juge les SORTIES, et le périmètre réellement testé est affiché honnêtement.
- **`bookforge calibrate`** : mesure l'écart juge/humain sur un corpus versionné, PERSISTE
  la mesure (`calibration/dernier-etalonnage.json`) que le rapport qualité de chaque
  édition rejoint ; une mesure vide sort en 1 et n'écrase jamais la précédente.
- **Gate docs/17 §4 littéral et vert** : J6 échoue en boucle 1 sur le chapitre 2, W1
  réécrit réellement, convergence en boucle 2 ; artefact testé via mock ; J7 refuse 3 fois
  ⇒ arbitrage. Livre d'Or 27/27, suite 222 tests, gate 162 s.

**Relecture adversariale** (reviews/lot-4.md) : la conformité a EXÉCUTÉ le gate avant de le
déclarer atteint et a trouvé 4 écarts corrigés (dont la boucle fiction cassée par
construction et l'étalonnage qui mourait dans le terminal) ; le casseur a écrit 50 attaques
et cassé 9 fois — dont deux majeures : le rapport bilingue avalait le refus anglais, et une
salve interrompue « convergeait » à la reprise. Tout est corrigé en production, les 50
attaques restent dans la suite comme gardes.

**Enseignement du lot** : les deux cassures majeures étaient des bugs d'AGRÉGATION, pas de
jugement — le verdict individuel était juste, c'est sa collecte qui mentait. Les juges
n'ont de valeur que si la plomberie qui compte leurs voix est elle-même jugée.

**Dette laissée** (échéances en D-027) : seuils de couverture non imposés par le gate
(armés lot 10), bornes de lisibilité hors moule, J1-à-9 non relié au titre, refus
d'arbitrage sans trace auditable (lot 9), extraits comparatifs sans S3, sorties du banc →
fiches du livre (lot 6).

## Lot 5 — Visuels & couverture (2026-08-05)

**Fait.** Le livre a des images qu'un juge a regardées, et une couverture aux cotes KDP
exactes, exportée dans les deux formats qui partiront chez l'imprimeur.

- **La table KDP** (`packages/fabrication`, TDD — les tests avant le code, zone argent) :
  fond perdu, marges, épaisseur des quatre grammages, gabarit code-barres, seuil du texte
  de dos — vérifiée contre la doc KDP le 2026-08-05, la date inscrite DANS la table. Dos
  = pages × épaisseur ; géométrie full-wrap ; estimation de pages bornée à 24.
- **L'atelier** (`packages/visuals`) : mermaid et Chart.js rendus dans LE MÊME Chromium
  Playwright (D-028 §1 — `mmdc` n'est qu'un emballage du même moteur), charte injectée au
  rendu, PNG 300 DPI + variante e-ink au contraste MESURÉ sur les pixels (séparation
  d'Otsu, bornes calées sur des rendus réels) ; garde des faits : un graphique dont un
  point cite un fait absent de la FactBase ne se REND pas ; gabarit SVG de secours
  déterministe ; budget K.3 (rapport + compression qui ne renvoie JAMAIS plus lourd).
- **Le studio couverture** : composition SVG à couches nommées par panneau, fond continu
  sur les trois panneaux, texte de dos pivoté, les SEPT invariants de docs/11 §4.4 — un
  test chacun, dont l'intersection avec une couche volontairement débordante, le seuil
  79/80 des deux côtés et le contraste mesuré sur le fond réellement rendu — REJOUÉS à
  l'exécution ; exports JPG ebook portrait 1600×2560, PDF full-wrap aux cotes physiques
  (MediaBox vérifié), carré 3000×3000 (V1.1).
- **Le worker** : `RENDU:visuel:n`, `RENDU:graphique`, `I5` = contrôle J11 par image
  (3 régénérations avec les correctifs du juge, puis gabarit de secours — jamais de trou,
  et la trace du repli reste dans les verdicts), `COUVERTURE` (écho géométrique d'I6
  comparé au réel, invariants bloquants, `pageCountReference` archivé pour le rejet du
  lot 6), `J11-COUVERTURE` (les 15 secondes de la 4e), `CONTROLE-MARQUE` (scan mécanique,
  plafonds 0/2). Créneaux I2/I3/I4 au-delà du plan A5 : « sans objet », jamais un échec ;
  illustration planifiée sans chaîne : échec IMMÉDIAT et daté.
- **Gate docs/17 §4 littéral et vert** : Livre d'Or 34/34 — 3 visuels rendus en vrais
  pixels (vérifiés fichier par fichier, e-ink comprise), J11 refuse un schéma en essai 1,
  la régénération remplace réellement le code, accepté en essai 2 ; couverture composée
  sur 31 pages estimées, exportée aux 2 formats, regardée et acceptée. Gate 212 s.

**Relecture adversariale** (reviews/lot-5.md) : la conformité a exécuté le gate et trouvé
un critique — l'invariant 7 comparait l'accroche au pitch du MÊME panneau au lieu de la
description Amazon : un invariant bloquant incapable d'attraper le défaut qu'il nomme —
plus trois importants (2 régénérations au lieu de 3, repli sans test, illustration en trou
silencieux). Le casseur a écrit 177 attaques et cassé 4 fois : la compression qui
ALOURDISSAIT en redimensionnant, le recadrage ebook qui dépendait de l'ordre des attributs
SVG (le full-wrap entier partait en vignette, silencieusement), et deux cotes jamais
comparées dans l'écho géométrique (`safeArea`, `spineSafetyMm`). Tout est corrigé en
production, les 177 attaques restent comme gardes.

**Enseignement du lot** : trois des quatre cassures du casseur sont des « verts
menteurs » — un contrôle qui tourne, passe, et ne vérifie pas ce qu'il annonce (le
mauvais champ comparé, la regex qui ne matche plus, la cote absente de la liste). Un
invariant ne vaut que si un test essaie de le contourner.

**Hygiène** : le Livre d'Or écrivait ses rendus sous la vraie racine `~/BookForge/assets`
— dix dossiers orphelins en une matinée. La config e2e fixe désormais `BOOKFORGE_HOME`
sur `assets/e2e`, effaçable d'un bloc.

**Dette laissée** (échéances en D-029) : chaîne d'illustration IA (lot 10, échec daté
d'ici là), graphiques/illustrations multiples, budget K.3 à brancher en fabrication
(lot 6), Assets créés au rendu plutôt qu'à la planification, galerie de fonds (lot 8),
I1 payé avant le Tribunal, tolérance d'écho 0,5 mm couverte par la re-validation lot 6.

## Lot 6 — Fabrication (2026-08-05)

**Fait.** Le Livre d'Or sort en produits réels : un EPUB que le vrai epubcheck déclare
sans erreur, un PDF print paginé aux règles de l'édition, un kit KDP qui se publie en
dix minutes, un paquet web prêt pour axion-ia.com.

- **Le générateur EPUB maison** (docs/13 §1, pas de pandoc) : pivot → XHTML sémantique
  (chaque balise a son rendu, chaque balise COMPTÉE, l'inline reste dans sa phrase),
  OPF avec accessibilité N.17, thèmes CSS (défaut + fiches), zip conforme à l'octet,
  DÉTERMINISTE à l'octet près. Validations bloquantes : epubcheck zéro erreur (JRE
  portable `.tools/jre`, machine nue comprise), poids K.3 strict + recompression,
  figures approuvées J11, plan A5 couvert, liens de lexique résolus par LA MÊME
  normalisation que les liens, résidus `{{…}}` détectés.
- **La chaîne print** (docs/13 §2) : Paged.js dans Chromium — en-têtes courants
  verso=livre/recto=chapitre, marges miroir, gouttière par palier RECALÉE sur le compte
  réel (deuxième passe), discipline recto MESURÉE sur les pages produites, fontes
  embarquées et ≥ 24 pages vérifiés en production. Le `pageCount` RÉEL sort de la
  pagination et le full-wrap composé sur un autre compte est REJETÉ (l'ordre imposé) —
  le rejet s'est déclenché en vrai quand les liminaires sont entrées, et l'estimation a
  été recalibrée sur la pagination mesurée (D-030 §5).
- **Les liminaires SONT dans le livre** (docs/09 §1, le « à trancher » du lot 3
  tranché) : copyright SAS AXION-IA avec mention IA, message aux lecteurs, avertissement,
  résumé, bio, demande d'avis — assemblés depuis la matière jugée. 27 entrées dans
  l'EPUB, golden structurel refigé.
- **L'argent** (K.3, TDD) : table de prix datée et vérifiée contre la doc KDP (le repère
  « ~2,75 $ » du dossier était périmé — la table réelle fait foi), 70 % = 0,70 × (prix −
  livraison par marché), redevance négative REFUSÉE avec le conseil, minimum print au
  PLAFOND du centime, demi-centime qui monte toujours, grille du kit sur le POIDS RÉEL
  de l'EPUB fabriqué.
- **Le kit KDP** (docs/13 §3) : livrables copiés, métadonnées avec les 7 mots-clés ET
  LEUR STATUT (attesté daté / proposé — jamais promu), déclaration IA K.1, checklist
  K.6 cochée par les validations, plan de lancement Z6 LISIBLE (7 jours, e-mail et
  posts prêts à coller, analyse Select), bio, citations, contenu A+.
- **Le paquet web** (§3 bis) : jaquettes WebP/AVIF redimensionnées depuis les MÊMES
  fichiers, full-wrap pour la page détaillée, extraits E0/E9, changelog de l'ÉDITION,
  metadonnees.json avec JSON-LD Book, catégories, mots-clés avec statut, campaignCode —
  et ASIN/URL Amazon VIDES : ils n'existent pas avant la publication.
- **Gate docs/17 §4 littéral et vert** : epubcheck zéro erreur sur le Livre d'Or (dans
  l'e2e), golden structurel, poids et calculs KDP testés. 40/40, gate 297 s.

**Relecture adversariale** (reviews/lot-6.md) : la conformité a trouvé quatre critiques
— pas un n'était un bug de code, tous étaient des MANQUES DE CONFORMITÉ non avoués
(liminaires absentes, QR inexistant, rendu de contrôle absent, post-traitement muet).
Corrigés ou avoués en checks « NON EXÉCUTÉ » datés. Le casseur a cassé 12 fois — trois
sur l'ARGENT (redevance négative rendue, demi-centime au hasard du flottant, minimum
viable sous le point mort), deux pertes de contenu silencieuses (collision de noms,
ancres jumelles), un livre EN truffé de français. Tout corrigé en production, 81
attaques gardées.

**Enseignement du lot** : la re-validation du full-wrap s'est déclenchée toute seule
quand les liminaires ont grossi le livre — le premier garde-fou du projet qui attrape
une dérive RÉELLE introduite par une correction. C'est exactement à ça que servent les
contrôles mécaniques : pas à passer, à ATTRAPER.

**Dette laissée** (échéances en D-030) : chaîne QR (lot 9, BLOQUANTE pour les livres de
marque d'ici là), contrat typographique mesuré sur le PDF (lot 10), captures du rendu
et checklist Previewer (lot 8), contenu A+ imagé (lot 8/10), dépôt légal BnF (lot 9),
golden PDF/kit dédiés (lot 8), série/ISBN et charte dans le thème.

## Lot 7 — Traduction EN (2026-08-05)

**Fait.** Le Livre d'Or existe en anglais : traduit pièce par pièce, jugé par un
Tribunal anglais, fabriqué en édition à part entière avec son EPUB validé.

- **La chaîne T1→T4** : T1 fige le glossaire FR→EN dans `GlossaryEntry` (jamais approuvé
  par la traduction elle-même), réinvente la voix et déclare ses adaptations culturelles
  avec leur FORCE (une équivalence affaiblie est une perte réelle, l'UI du lot 8 pourra
  la refuser) ; T2 réécrit chapitre par chapitre ET pièce par pièce, en séquence comme
  l'écriture ; T3 harmonise par éditions ANCRÉES ; T4 juge en lecteur natif et son refus
  bloque la branche.
- **La vérification mécanique post-T2** (docs/12 §1.2) : les balises de chaque traduction
  sont comparées à l'inventaire du texte SOURCE — types, ordre, figKeys identiques,
  nombre de termes de lexique DISTINCTS préservé — jamais à ce que le modèle déclare.
  Le terme d'un lexique se traduit, la figKey jamais (D-031 §2).
- **Le Tribunal EN complet** : 14 juges distincts avec leurs grilles anglaises, un appel
  chacun, reprise idempotente, refus → gel pour arbitrage humain (pas de boucle : les
  passes W sont des gabarits français). Plus le juge natif T4.
- **L'édition anglaise est à part entière** (docs/12 §2) : ses chapitres, ses verdicts,
  son rapport qualité, ses exports dans `1.0-en/`, son EPUB validé par epubcheck avec
  `dc:language en` et un paratexte entièrement anglais. Le kit EN livre l'EPUB, le print,
  les couvertures, la déclaration IA anglaise et les prix com/co.uk — et DIT que
  description, mots-clés et catégories manquent, parce qu'ils doivent être PENSÉS pour
  le marché anglophone, pas traduits.
- **Gate docs/17 §4 littéral et vert** : Livre d'Or EN complet en mock (49/49), balises
  préservées, EPUB EN valide. Gate 331 s.

**Relecture adversariale** (reviews/lot-7.md) : la conformité a attrapé le défaut de
fond — mes fixtures de traduction avaient gardé le corps FRANÇAIS, donc le Tribunal
anglais validait du français et le juge natif notait 8,8 un texte qu'il aurait dû
refuser. Les sept fixtures sont réécrites en anglais réel, les quatorze verdicts EN
recités depuis ce texte, et un test anti-marqueurs garde le corps de chaque pièce. Le
casseur a cassé 8 fois, dont deux majeures sur l'harmonisateur : il ne remplaçait que la
première occurrence d'une ancre ambiguë (moitié du livre harmonisée, étape déclarée
faite) et pouvait détruire une balise sans que rien ne recompte.

**Enseignement du lot** : le vert menteur ne vient plus du code mais des DONNÉES DE
TEST. Une fixture qui « préserve les balises par construction » prouve la mécanique et
rien d'autre ; c'est le contenu qui doit être vrai pour que le jugement le soit. Les
gardes ajoutées visent désormais le contenu, pas seulement la structure.

**Dette laissée** (échéances en D-031) : visuels EN et Bureau du Buzz EN (lot 9),
checkpoint EN allégé (écran, lot 8), corpus d'étalonnage anglais (lot 10), pièce lexique
par langue et citations de T4 vérifiées mécaniquement (lot 9).

## Lot 8 — le Studio (docs/14)

**Livré.**

- **Les quatorze écrans de docs/14 §2** : bibliothèque avec sa grille de couvertures et sa
  bannière de reprise, wizard en trois étapes avec son mode avancé replié (les sept
  réglages contractuels de docs/10 §1), tableau de bord vivant (timeline, narration
  française, compteurs du LIVRE, flux d'événements, pause/reprise/arrêt), les neuf onglets
  de l'atelier, le point de contrôle final, Journal, Réglages, et l'écran Publication de
  docs/15 §2 bis.
- **Le point de contrôle** dans l'ordre que le dossier impose : synthèse d'abord, puis
  ouverture, fin et les DEUX chapitres extrêmes selon le Tribunal, faits engageants,
  couverture en situation (vignette 80 px et full-wrap aux millimètres réels, avec zones de
  sécurité et code-barres), rapport qualité anglais et dix extraits EN (docs/12 §2), enfin
  la décision — jamais avant d'avoir montré ce sur quoi elle porte.
- **Les six exigences UX contractuelles**, testées pour de bon : quatre clics prouvés par
  l'absence de tout champ requis hors le titre, progression pondérée assertée à sa valeur
  exacte, bannière de reprise avec l'heure ANNONCÉE par le service, erreur en français avec
  un geste réel, synthèse qualité à taille constante menant au reproche cité, navigation
  clavier et **contraste AA mesuré dans la page**, dans les deux thèmes.
- **Le websocket temps réel** exercé par une doublure qui pousse une vraie transition
  d'étape : la puce bascule sans rechargement, et un message visant un autre run ne touche
  à rien.
- **Le gate passe de huit à neuf étapes** (docs/17 §4) : 583 s, budget tenu.

**Relecture adversariale** (reviews/lot-8.md) : 11 écarts critiques entre les deux
relecteurs. Deux rendaient le Studio inopérant — il inventait son vocabulaire de commandes
(aucune intersection avec `COMMAND_NAMES` : toute ligne posée aurait été refusée par le
worker) et créait des livres avec un public hors référentiel, que le pipeline refuse à sa
première étape. Les deux étaient CERTIFIÉS verts par mes propres tests e2e. Quatre calculs
mentaient sur l'écran qui décide de publier, dont « aucune cible sous le seuil » prononcé
par un tribunal qui n'avait pas siégé. Une base injoignable faisait tomber toutes les
routes. Trois écrans manquaient sans mention, et le Studio n'affichait pas une seule image.

**Enseignement du lot.** Le vert menteur du lot 7 venait des données de test ; celui du lot
8 vient de leur FORME. Un cast TypeScript vers une structure inventée ne proteste jamais :
il rend `undefined`, et l'écran affiche du vide avec aplomb. Trois défauts de ce lot sont
exactement cela — le reproche d'un juge, la géométrie d'une couverture, le jeu de prompts
gelé — et les trois étaient verts parce que la fixture avait inventé la même forme que
l'écran. La parade est mécanique : tout JSON lu ou écrit passe par son schéma miroir, dans
le produit comme dans les fixtures. `apps/studio` est entré dans vitest pour la même
raison : la logique de décision du Studio est de la fonction pure, elle n'avait aucun test,
et quatre défauts y vivaient.

**Dette laissée** (échéances en D-032) : les trois éditeurs (manuscrit, couverture,
prompts) et l'unification de `CoverDesign.layers` au lot 9 ; kit KDP et paquet web au lot 9
avec docs/15 ; écran Personas au lot 9 ; consommateur de `CommandQueue` et `runKind` dans
le contrat de commande au lot 9 ; notifications système au lot 10.

## Lot 9 — éditions et mises à jour (docs/15)

**Livré.** Les sept types de run partiel de docs/15 §1, le consommateur de `CommandQueue`
(dette D-032 comblée), la mécanique d'édition de §2 — version suivante, ancienne
`superseded` jamais supprimée, changelog d'intention puis mesuré —, le retour de
publication de §2 bis, les rappels programmés de §3, le kit KDP empaqueté et le paquet web,
le menu « Mettre à jour », l'écran Personas.

**Ce que la relecture adversariale a coûté, et rapporté.** Douze écarts critiques entre les
deux relecteurs. Le principal était le mien : `update-chapter` coûtait **65 % du quota d'un
livre entier** là où docs/15 §2 promet un douzième, et mon commit affirmait le contraire.
Les deux relecteurs l'ont mesuré séparément. La cause tenait à une distinction que le DAG ne
faisait pas — les arêtes de DONNÉE propagent, les arêtes d'ORDRE non. Après correction et
ciblage : update-chapter 6 %, une figure sur vingt et une 1,4 %, un chapitre à retraduire
2,5 %, la vérification des faits 3,0 %, la re-fabrication 0 %.

Trois autres méritaient de bloquer une publication : `approve-checkpoint` posait « prêt à
publier » sur un livre sans un chapitre écrit ; `translate-sync` faisait passer l'édition
FRANÇAISE publiée en `superseded` et créait une édition vide ; un run de mise à jour échoué
laissait la bonne édition `superseded` pour toujours.

**Enseignement du lot.** Le vert menteur a encore changé d'étage. Lot 7 : les données de
test. Lot 8 : leur forme. Lot 9 : **le sens de l'assertion**. Un test peut porter le bon
nom, viser la bonne fonction, et regarder du mauvais côté du graphe — « le chapitre 2 n'est
pas là » est vrai et sans intérêt quand la question est « le chapitre 4 y est-il ? ». La
parade n'est pas une règle de plus : c'est de **mesurer la grandeur que le document
engage**. Le dossier promet un coût ; le test doit compter un coût, pas une présence.

Corollaire de méthode, éprouvé six fois ce lot : **un test qui n'a jamais échoué ne prouve
rien**. Toutes les escouades ont reçu la consigne de vérifier l'échec préalable en remisant
leur correction. Trente-deux assertions neuves, trente-deux échecs constatés — et deux
défauts découverts au passage parce qu'un test refusait obstinément d'échouer.

**Sur la parallélisation** (docs/17 §4 bis, première mise en œuvre réelle). Six escouades en
trois vagues, sur des paquets sans couplage, avec propriété de fichiers exclusive. Elles ont
trouvé trois défauts dans du code des lots précédents que personne ne cherchait, dont
`rearmerLesPausesQuota` — écrit, testé, documenté comme « le défaut le plus grave du lot »…
et appelé par personne pendant six lots. Deux escouades ont signalé le même piège
indépendamment, ce qui est le meilleur signe qu'un défaut est réel. Et l'orchestrateur
intègre seul : le seul « test instable » du lot s'est révélé être la lecture d'un arbre à
moitié écrit pendant que deux escouades travaillaient.

**Dette laissée** (échéances en D-033, D-034, D-035) : les « passes globales allégées » de
docs/15 §1 que `update-chapter` ne rejoue pas ; la première édition née sans code de
campagne ; `Edition.kdpKit` jamais écrit ; le plan des visuels bâti mais pas branché côté
worker ; deux points de configuration. Plus, reporté du lot 8 : les trois éditeurs,
l'unification de `CoverDesign.layers`, la chaîne QR de D-030.

**Signal pour le lot 10** : le gate a dépassé son budget pour la première fois — 610 s pour
un plafond de 600 (docs/16 §3). C'est un critère de sortie du lot 10, à traiter là et non en
rognant sur les tests.

## Lot 10 — sauvegardes, secrets, runners tiers, seuils, budget du gate, audit final

**Fait.** Le déclencheur de la sauvegarde quotidienne (au démarrage ET au battement du
worker — une machine laissée allumée une semaine ne repasse jamais par `bookforge up`, et
c'est l'utilisateur qui a « tout laissé tourner » qui se croit couvert). Le durcissement des
secrets de docs/18 §1 : refus des clés lisibles au-delà de leur propriétaire, conteneur
inimprimable, valeur déposée par stdin et jamais en argument. Les runners OpenAI et Gemini,
optionnels, avec le périmètre NON testé affiché dans le livre. Les seuils de couverture
armés. `docs/RUNBOOK.md` et `docs/DETTE.md` (76 points vérifiés dans le code, 15 déjà payés
et jamais barrés).

**Les deux défauts que dix lots de tests verts n'avaient pas vus.**

`config.llm.mode` existait depuis le lot 1 et n'était lu par personne : le worker rendait des
fixtures quoi qu'on configure. Un livre lancé en `claude-max` coûtait deux heures d'attente
pour un manuscrit de simulation, sans un message. Et le défaut était **certifié par un
test** : `main-cablage` exigeait explicitement le mock en dur, au nom d'ADR-8. La protection
était juste ; en la verrouillant dans le code, elle verrouillait le produit. Quatrième forme
de vert menteur du projet — après la donnée de test, sa forme, et le sens de l'assertion :
**un test qui certifie un garde-fou ET la panne qu'il cause.**

`bookforge up` ne démarrait ni le worker (script `start` absent de son `package.json`) ni le
studio (`next start` sans `next build`), et `startDetached` n'écoutait ni `error` ni `exit` :
les deux s'affichaient `[OK] démarré`. C'est le troisième qui rendait les deux autres
invisibles.

**L'audit final adversarial** (docs/17 §5) a sorti trois défauts critiques et sept
importants, tous corrigés sauf un, daté. Sa trouvaille de fond ne porte sur aucune ligne de
production : cinq tests d'ARGENT certifiaient la forme du DÉFAUT — « bitcoin » devise valide,
49,99 € à 70 %, 1 000 € nets sur un livre à 9,99 €. Datés « à combler au lot 6 », encore verts
au lot 10, et **bloquant leur propre correction** : la réparer les aurait fait passer au
rouge. Un défaut se note dans `DECISIONS.md`, jamais dans un `expect`.

**Deux de mes conclusions étaient fausses, et la correction vaut d'être notée.** J'ai
attribué à la contention un test qui tombait au gate complet et passait en isolation : la
course existait bel et bien — `close()` du consommateur de commandes rendait la main sans
attendre le tour en vol. _Un test qui échoue sous charge et passe seul n'est pas forcément un
test à réparer._ Et j'ai annoncé le gate à 447 s sur une seule mesure, en parallélisant le
Livre d'Or avec la build du studio : la mesure suivante a donné 648 s, et le Livre d'Or passe
de 114 s seul à 270 s à côté d'un `next build`. _On ne parallélise que ce qui a été mesuré
comme gagnant._

**Couverture.** `packages/*` à 89,7 % pour un seuil de 80. Les six fichiers à 100 % de
docs/16 §2 y sont réellement, branches comprises. `apps/worker` (62 %) et `apps/studio`
(44 % de lignes) sont armés à la valeur ATTEINTE, dit comme tel dans la configuration : le
seuil au niveau atteint empêche au moins la descente, ce que dix lots de mesure sans seuil
n'ont jamais fait. Aucun fichier mal couvert n'a été retiré du calcul.

**Dette laissée** (registre complet : `docs/DETTE.md`) : le prix plancher du broché n'est
branché nulle part — le module qui sait le calculer est couvert à 100 % et appelé par
personne ; la restauration ne rétablit pas les fichiers si l'extraction échoue après le
commit de la base ; une commande dépassant cinq minutes peut être jouée deux fois. Plus tout
ce que les lots 8 et 9 avaient reporté.

**Ce qui n'a pas été fait, et qu'il faut savoir.** La relecture Conformité des documents 01 à
19 contre le code a été interrompue par une limite d'usage : personne n'a vérifié
exhaustivement que chaque exigence des documents est tenue. Et le mode réel n'a **jamais été
exécuté** — les SDK Anthropic ne sont pas installés dans le dépôt. Le chemin est atteignable
et son échec est explicite ; qu'un appel facturé aboutisse reste à prouver. C'est le premier
point du retour à l'humain (docs/17 §6, BLOCKED B-002).

---

## Hors lot — corpus d'étalonnage des juges (2026-08-09)

**Fait sur délégation de Will** (« gère toute cette partie seul », références choisies par
lui : Kiyosaki, Carnegie, DeMarco). 12 nouveaux étalons français + 4 anglais dans
`packages/cli/calibration/`, avec leur LISEZMOI : 4 hauts (pédagogie par l'histoire,
anecdote-principe, voix tranchée, vulgarisation française pour J9), 2 moyens (correct-plat,
bavard-répétitif), 4 bas dont les deux pièges qui comptent — le jargon fluide et le **creux
motivationnel** (simple, lisible, vide : le détecteur du juge complaisant). Notes posées en
référence provisoire par Claude — écart avoué et documenté (D-049), à réviser par Will
avant tout durcissement de seuil.

Vérifié : tests calibrate verts sur le corpus élargi ; mock = 1 « aucune note obtenue »
(comportement attendu et expliqué en D-049) ; étalonnage RÉEL lancé sur les 69 couples
français (un appel par note humaine), mesure archivée dans
`<données>/calibration/dernier-etalonnage.json` que chaque rapport qualité joint.

**Dette** : corpus fiction (J-F1..5) absent — à créer si le moule roman part en
production ; étalonnage EN réel à lancer (corpus prêt, 4 textes) ; les notes provisoires
deviennent définitives seulement après relecture de Will.

**Constat de la première exécution réelle de `calibrate`** (2026-08-09, 03h45 UTC) : 9 couples
mesurés avant l'épuisement de la limite de session — J1-enfant, écart moyen **−1,48 sur
9 textes** : le juge est plus SÉVÈRE que la référence, pas complaisant. Les 60 couples
restants sont refusés « session limit » ; reprise programmée au réarmement. **Défaut
découvert** : `calibrate --lang en` archiverait sa mesure dans le MÊME fichier que le
français (`dernier-etalonnage.json`) — la mesure EN écraserait la mesure FR que les
rapports qualité joignent. Étalonnage EN différé tant que la persistance n'est pas par
langue. À corriger dans `calibrate.ts` (une ligne : suffixer la locale).

### Étalonnage FR complet — le tribunal est SÉVÈRE, pas complaisant (2026-08-09)

69 couples (juge, texte) mesurés en réel sur le corpus de D-049. Écart = note du juge −
note humaine ; positif = juge plus généreux.

```
J4-coherence        +1.20 (1)    J1-enfant          -1.63 (12)
J5-anti-redondance  +0.50 (1)    J10-structure      -1.85 (2)
J9-langue           +0.09 (11)   J8-voix-auteur     -2.20 (1)
J6-ennui            -0.36 (12)   J15-tension        -2.68 (5)
J14-transformation  -0.65 (2)    J17-fluidite       -3.25 (10)
J7-originalite      -1.30 (5)
J2-anti-jargon      -1.61 (7)
```

**Le résultat marquant : dix juges sur douze notent PLUS BAS que la référence.** Le risque
que l'anti-complaisance de docs/08 §2 combat — un tribunal qui valide tout — n'existe pas
sur ce corpus. C'est la bonne direction : un juge sévère coûte des boucles, un juge
complaisant laisse passer un mauvais livre.

**Mais la sévérité a un coût, et J17-fluidité le chiffre.** −3,25 sur dix textes, y compris
sur les étalons de qualité haute. Face à un seuil bloquant à 7/10, un tel juge renverrait en
réécriture des textes que la référence tient pour bons — trois boucles, puis arbitrage
humain, sur chaque cible. Même question, moins aiguë, pour J15 (−2,68) et J8 (−2,20).
C'est exactement l'usage prévu par docs/08 §2.2 : régler les seuils sur des données. Le
geste reste humain (docs/08 §2.3) et attend la relecture des notes par Will.

**Ce que la mesure ne dit PAS.** J4, J5 et J8 n'ont qu'UN texte chacun, J10 et J14 deux :
leur écart n'a aucune valeur statistique et ne doit pas servir à bouger un seuil. Seuls J1,
J6 (12 textes), J9 (11), J17 (10), J2 (7), J7 et J15 (5) sont mesurés sur une base
utilisable. Combler les autres demande d'étendre le corpus, pas de croire ces chiffres.

Confirmation de stabilité : la passe partielle interrompue par le quota donnait J1 à −1,48
sur 9 textes ; la passe complète donne −1,63 sur 12. Même verdict.

**J9-langue à +0,09 sur 11 textes** est le seul juge quasi parfaitement aligné — et c'est
celui dont la grille est la plus mécanique (langue, syntaxe, registre). Les écarts se
creusent à mesure que le critère devient littéraire : fluidité, tension, voix.

## Audit de bout en bout du 2026-08-09 — le premier livre complet du produit réel

**Fait.** Demande : « vérification end to end, extrême profondeur, tout opérationnel à
100 % ». Méthode : faire ce que l'utilisateur fera — `bookforge up`, le Studio, le wizard, un
livre — et regarder chaque maillon du produit VIVANT, pas la suite de tests. Constat
d'ouverture : après 67 commits et 2 236 tests verts, la table `Book` de la vraie base était
VIDE. Tout le vert venait des bases de test.

**Neuf défauts de production corrigés** (D-049, D-050), chacun avec le test qui manquait :
l'octet non-JSON qui tuait le worker ; les services détachés sans journal (`stdio: "ignore"`,
la leçon de B-001 revenue) ; detached+shell qui perd la sortie du petit-fils sur Windows ;
les `jobId` à deux-points que BullMQ refuse — AUCUN livre réel ne pouvait s'enfiler ; les
cadavres de jobs qui avalaient toute relance (`retry-step`, `regenerate-chapter`, reprise :
tous morts sur le transport réel) ; l'étape en sursis qui se ré-enfilait pendant son propre
job ; `defaults.wordCount` lu par personne ; `lireEtalonnage` qui gardait les champs riches
du vrai fichier de `calibrate` (DOUBLE-JURY mort sur toute machine étalonnée, vivant sur
toute machine de test) ; le helper `__name` d'esbuild absent de Chromium (CHAQUE fabrication
print de production échouait — verte sous vitest).

**Le mensonge structurel** : le Livre d'Or lançait un plan TRONQUÉ (`until`). U1, U5, Z6, Z8,
CHECKPOINT-FINAL n'avaient jamais tourné nulle part — et U1 ne POUVAIT pas tourner (planifié
une fois, gabarit par pièce, cinq variables jamais branchées). U1 est désormais par pièce
comme T2, U5 lit le texte audio-ready assemblé, et le Livre d'Or déroule le PLAN COMPLET
jusqu'à l'état contractuel : arrêté au point de contrôle, en attente d'un humain (ADR-9).

**La preuve finale** : livre pilote de 8 000 mots par le vrai wizard — 108/109, 0 échec,
`paused_user : CHECKPOINT-FINAL attend une validation humaine`. Sur le disque : EPUB FR+EN
(epubcheck 0/0/0), PDF print FR+EN, kit KDP complet, paquet web avec son `INCOMPLET.md`
honnête. Onze onglets d'atelier en 200 sur ce livre. Chaîne temps réel prouvée client-en-main
(Redis → worker → WebSocket → client).

**Dette laissée, dite** : `up` relancé ne détecte pas un service déjà démarré (le doublon
meurt sur EADDRINUSE, journalisé) ; en mode simulé seul un livre de 3 chapitres va au bout
(docs/05 §5 l'assume — l'échec le DIT désormais au lieu de se figer) ; le livre pilote attend
sa validation au checkpoint, qui appartient à l'humain.

### Étalonnage FR sur corpus corrigé — le « juge trop sévère » s'effondre à −1,00 (2026-08-09)

Mesure refaite après D-053, sur les vraies cibles. Les douze juges tiennent désormais dans
une bande étroite, et deux sont même légèrement généreux :

```
J9-langue    +0.22 (13)   J4-coherence   -0.97 (4)    J2-anti-jargon -1.28 (9)
J8-voix      +0.17 (3)    J17-fluidite   -1.00 (3)    J1-enfant      -1.49 (14)
J5-anti-red. -0.12 (4)    J14-transform. -1.03 (3)    J10-structure  -1.54 (5)
J6-ennui     -0.30 (14)   J7-originalite -1.26 (5)    J15-tension    -1.62 (9)
```

**J17 passe de −3,25 à −1,00** : mesuré sur trois coutures réelles au lieu de dix extraits
qui ne portaient aucune transition, il devient un juge ordinaire, sixième par sévérité. Les
douze extraits inadaptés sont écartés explicitement (« non mesurable, aucun appel dépensé »).
La panique du matin — « chaque chapitre partira en trois réécritures » — reposait donc
entièrement sur l'artefact que D-053 a supprimé.

Reste vrai : les juges notent en moyenne un point sous la référence, et la référence est
celle de Claude, pas celle de Will (D-049). Aucun seuil n'est touché avant sa relecture.

## Session du 2026-08-13 — le livre au point de contrôle, cinq défauts de production payés

**Le fait principal : « L'IA pour vendre et prospecter » est à 131/132, arrêté sur
CHECKPOINT-FINAL — l'état contractuel (ADR-9).** EPUB + PDF print + kit KDP complets dans
les DEUX langues, epubcheck zéro erreur des deux côtés, EPUB anglais vérifié sans marqueur
résiduel. La dernière étape appartient à Will.

**La reprise.** La sonde `smoke --real` a montré le quota revenu deux jours avant l'heure
annoncée — leçon : sonder, jamais croire une date. `resume-run` depuis l'UI a conservé les
126 étapes acquises (D-072/D-073 de la veille ont payé). T4:en, T3, tribunal, fabrications :
tout le reste de l'anglais est sorti dans la journée.

**Les arbitrages (D-084, D-084 bis).** Le juge natif refusait l'anglais avec des notes qui
BAISSAIENT à chaque correction (7,2 → 6,4 → 5,8) ; mesure faite sur 64 verdicts, le juge se
calibre sur le seuil annoncé au lieu de s'y comparer. Will a tranché : passer outre, continuer
jusqu'au bout. Appliqué par la voie de docs/08 §2.3 — treize overrides au total (T4 + douze
juges du Tribunal EN), posés un à un depuis l'écran Qualité, tracés dans le rapport que le
checkpoint montre. Aucun seuil modifié. Chantier ouvert : calibrer les juges EN, FactBase par
langue (J3 punit les localisations juridiques volontaires).

**Cinq défauts de production, chacun avec le test qui manquait :**

- **D-081** — la bibliothèque posait un chemin de disque dans `src` : image cassée pour tout
  livre AYANT une couverture, maquette de repli pour les autres — l'échec ressemblait au
  succès. Cinquième recopie d'URL jamais écrite ; règle unique désormais (`lib/url-fichier`),
  et la scène e2e porte enfin une couverture finale.
- **D-082** — le port du worker acceptait les connexions sans JAMAIS répondre : une suite de
  tests pendue 25 minutes sans un mot, parce que la doublure réclamait le port du vrai
  worker. `/sante` répond, les tests vivent sur 4881. Piège écarté : le port par
  `NEXT_PUBLIC_*` aurait été gravé dans le `.next` partagé avec la production.
- **D-083** — l'épuisement de la boucle native levait une erreur ORDINAIRE en écrivant
  « arbitrage humain requis » dans son message : run `failed`, anglais jamais fabriqué. Et
  l'écran Qualité montrait le désaccord sans offrir le geste. Les deux bouts existaient, le
  maillon du milieu manquait. Vérifié en production le jour même : le Tribunal EN s'est POSÉ
  au lieu de mourir.
- **D-085** — la ligne `cover_print` (le troisième fichier qu'on téléverse chez KDP) n'était
  créée nulle part, et `Edition.kdpKit` n'avait ni écrivain ni lecteur. Les deux vivent, et
  le run réel les a exercés : ligne EN en base, colonne EN remplie.

**Gate : vert sur les neuf étapes** — 2 449 unitaires (+10), Livre d'Or 50/50 (+2
assertions), e2e 32 (+2 parcours). Six commits.

**Dette laissée, dite.** La colonne `kdpKit` de l'édition FR reste vide (son kit a tourné
avant le correctif — se remplira à la prochaine fabrication) ; le Tribunal EN reste
mono-boucle (D-031) ; les moniteurs de fond de la session se font tuer par l'environnement
(~10 min) — l'outil Monitor persistant les remplace ; Chrome de la machine ne charge pas
localhost:4780 (proxy 10.5.0.2 soupçonné) — l'UI a été pilotée par le Chromium de Playwright.

### Addendum du même jour — D-086/D-087 : l'œil de Will a battu le gate

Deux découvertes APRÈS le journal ci-dessus, toutes deux venues de Will regardant le
produit réel. **D-086** : l'EPUB anglais partait sans couverture embarquée — le chemin EPUB
n'avait pas reçu le repli « langue traduite → couverture du livre » que le kit et le print
avaient. **D-087, le gros** : le PDF print était une « catastrophe » de son propre mot, et
il avait raison — chaque titre seul sur sa page (changement de page nommée = coupure
obligatoire), sommaire sans numéros (`leader()` inexistant dans Paged.js), toutes les
figures cassées (`about:blank` ne charge pas de `file://`). Trois défauts, zéro test rouge :
un gate ne voit que ce qu'on lui a appris à regarder — leçon D-049, payée une seconde fois.
Deux contrôles bloquants mesurent désormais le DOM paginé (titre suivi de son texte, figures
avec pixels). Les quatre livrables print/kit des deux langues refabriqués : sommaire avec
folios et conduite, ouvertures pleines, 8 schémas imprimés, 57 pages, 14/14 contrôles verts
FR et 13/13 EN. Le run est revenu se poser au CHECKPOINT-FINAL. Écran Qualité aligné sur la
règle du pipeline (`passed || humanOverride`) — plus de « en attente de réécriture » sur un
livre fini.

### Addendum 2 — J18-maquette en service (D-090)

Le juge de maquette demandé par Will est né en TDD, s'est rodé sur trois appels réels (deux
trous de contrat trouvés, zéro casse — la doctrine « non bloquant » a fait son travail), et
a rendu ses premières notes : **7,1 (FR), 6,6 (EN)** — avec une vraie prise : le texte
tronqué DANS les schémas générés, invisible de tous les contrôles. La maquette elle-même
(Literata, ouvertures, sommaire folioté, imposition du métier) est ce qu'il note le mieux ;
ce qu'il refuse vient des visuels. Comptes contractuels : 58 gabarits, 46 juges. Le livre
est au CHECKPOINT-FINAL, 53 pages FR / 48 EN, tous contrôles verts.

### Addendum 3 — schémas régénérés, gabarit de secours démasqué (D-090 ter → D-092)

Directive de Will exécutée : les 8 schémas régénérés avec la consigne de J18 (six mots par
boîte, gravée dans I2). En chemin, trois défauts de fond démasqués et consignés : le
GABARIT DE SECOURS était le vrai fabricant des schémas laids (titre dans l'image,
troncatures, boîte de renvoi) ; l'idempotence de J11 écrasait les rendus neufs en croyant
reprendre à l'essai 4 (D-091) ; la branche EN du plan avait perdu son arête FABRICATION→I5
(réparée dans le plan du run). Et l'inattendu : la garde de lettrine a VAINCU les abandons
de Paged.js — les fixtures pathologiques paginent complètes, test renversé en
anti-régression. Notes J18 finales : FR 6,8-7,4 / EN 7,4 (seuil 7,5, bruit ±0,5 mesuré sur
paires identiques) — vérifié à l'œil : plus une troncature, plus un titre dans l'image,
plus une lettrine fantôme. Le livre attend Will au CHECKPOINT-FINAL.

## 3.8e — Mes livres, Suivi, accords (branche claude/tache-3-8e-suivi)

Fait : `lib/source-exemples/` (source factice partagée), `lib/livres/` (logique pure testée), Mes livres, Suivi (arrêter/reprendre/plafond avec confirmation), trois accords, tests Playwright des trois écrans (lancés avec un serveur d'exemples, sans base). Décisions : voir DECISIONS.md « 3.8e ». Dette : `commandesTraitees`, livre illisible côté vraie source, favicon, audit manuel de contraste.

## 6.2-B1 — corrections PR 28

- Fait : sortie {figKey, refus}, résumé du juge étiqueté, texte rendu octet pour octet si rien à retirer, légende/renvoi prudents (doute = rien retiré + signalé), consigne complétée (identifiants générés), tests resserrés ; fusion de lot-1-clarte et 6.2A.
- Dette : rebase sur la PR 17 après sa fusion (pilote).

## PR 34 — corrections après relecture (D-171)

Fait : seed à 56 ; pire cas sans continuation pour un juge sans outil, refus chiffré, aide à 100 $ ; fautes plantées → J9 seul ; faits et statuts dans deux pièges ; règle d'abstention H/X/V ; coupure texte seul pour les témoins ; source unique des clés de clarté ; renvoi 6.2-B2. Dette : « non jugé » mécanique côté tribunal (voir D-171).

## 2026-12-19 — 3.2-a, corrections de la PR 20

Fait : motifs de secrets longs, finale-\* protégée, réessais réseau, schéma vidé à la restauration, base limitée au livre annoncé, 404 vérifié, marque rejouable, dump tronqué, tar relatif, migrations lues en base (voir D-164). Dette : test PostgreSQL réel non exécuté localement (contrôle complet).

## 3.8b — Source GitHub de la console (branche claude/tache-3-8b-source-github)

**Fait.** Étape 1 : `--hostname 127.0.0.1` (dev, start, serveur e2e), `proxy.ts` sans matcher
(Host 421, Origin 403, Sec-Fetch-Site 403, en-têtes, CSP à nonce), `proxyClientMaxBodySize`
48 Mo, en-têtes de `/fichier`. Étape 2 : classe `Jeton`, lecture DPAPI par PowerShell, script
`connexion-github.ps1` (ASCII). Étapes 3-5 : client GitHub, cache, chemins stricts, source,
route `/lecture`, commandes idempotentes, actions serveur (4 exports). Étape 6 : test
Playwright de la porte d'entrée. Tests vitest ciblés : 242 verts dans `apps/studio`.
**Décisions.** D-161. **Dette.** Pas d'écran branché ; tests manuels Windows (script DPAPI,
console injoignable depuis un autre appareil) à faire ; l'hôte des URL signées de Release est
à confirmer au premier essai réel ; `livre.yml` doit lire `etat.json` à la racine de la branche.

### 3.8i — Dépenses, Réglages, Styles (brouillon)

**Fait.** Tests écrits avant le code (agrégat en centimes entiers, réglages et leur dépôt, connexion GitHub, cartes de styles). Écrans `/depenses`, `/reglages`, `/styles`, specs Playwright. Totaux égaux à la somme des livres ; mois « non mesuré » ; livre manquant signalé ; aucun champ de clé.
**Décisions.** Voir D-177 dans DECISIONS.md.
**Dette.** Source factice de 3.8e à adopter après sa fusion ; la source GitHub n'indique pas les livres illisibles ; les specs e2e ont été jouées à la main hors gate (pas de base ici).

### 3.8i-b — Corrections de la PR 31

**Fait.** Livres illisibles comptés dans le total ; plafond par langue ; conflit à deux boutons ; panne console gardée ; collage sans coupure ; valeur « Actuellement » à jour ; auteur archivé gardé ; plafond strict ; papiers de la PR 18 ; limite GitHub distincte d'une coupure ; états d'attente ; serveur dédié pour les tests navigateur.
**Décisions.** D-177 bis. **Dette.** Registre de styles unique après la PR 30 ; réglages à brancher dans la PR 36 ; forme d'attente non prouvée par un test.

## 2026-12-19 · 3.8h Amazon : corrections PR 32

Fait : refusion lot-1-clarte, PR 16, 3.8e ; lien produit ; envoi retrouvé après F5 et nouvel essai
après refus ; clé par langue ; cache = copie/téléchargement/envoi désactivés ; catégories « 3 au
plus » ; format de fiche ; avertissements ; déclarations ; empreinte du contrat ; fin du sondage ;
titre rapproché ; Playwright `amazon-github.spec.ts`. Dette : voir DECISIONS.md.

### 3.8b — corrections PR 24 (19/12)

Fait : points 1 à 20 de CORRECTIONS-PR.md (voir D-161b). Test `source.test.ts` « télécharge » réparé
(le contrat exige maintenant l'empreinte des fichiers publiés) ; test « raccourcis tes histoires »
rétabli (message précis avant le refus générique du contrat). Dette : couverture branches du
Studio à confirmer au contrôle complet ; livre.yml à nommer ses passages.

## Tâche 2.4-a — corrections après relecture (PR 23)

Fait : fusion de `lot-1-clarte` (2.1 en squash), D-161 renumérotée D-162 ; transaction de réserve
avec `maxWait`/`timeout` ; montant nul = réserve ; plafond par langue (fr 60 $, autres 20 $) ;
recherche web à 5 usages et pire cas réaliste ; arrêts d'argent jamais réveillés seuls ; solde à 0
uniquement si rien n'a pu partir ; usage incomplet = réserve gardée ; relevé illisible = erreur.
Décisions : voir D-162 bis. Dette : plafond de langue réglable par livre et modèles par livre (2.4-b) ;
constantes de recherche web à mesurer au premier essai réel.

## Tâche 6.3 — formats du livre et début allégé (branche claude/tache-6-3-formats)

Fait : table `TRIM_FORMATS`, gouttière à 4 paliers (>700 = 0,875 po), boucle bornée, CSS par
format, début allégé (rangement + contrôle « texte en 6 pages au plus »), géométrie de
couverture par format, branchement dans `runPrintFabrication`. Tests : empreinte des anciens
livres, bornes de gouttière, rendu réel des trois formats (taille, marges, gouttière mesurées).
Décisions : D-6.3. Dette : marges et paliers à confirmer chez KDP ; ancien livre >700 pages garde 0,75 po.

Corrections après relecture (PR 18) : couverture et dos branchés sur `Book.trimFormat`
(`context.ts`, `visuals.ts`, via `RunContext.trimFormat`) ; message aux lecteurs gardé au
début ; préface de plus de 350 mots rangée en fin de livre ; en-tête courant mesuré à
l'encre (≥ 7,85 mm du bord haut) pour les trois formats ; `Object.hasOwn` sur la table ;
rendu réel avec gouttière à 0,625 et 0,75 po. Non vérifié ici : epubcheck absent du poste.

## 3.3-a — conversions console ↔ moteur (branche claude/tache-3-3-conversions)

Fait : `scripts/lib/livre-github/` (lancer, moteur, etat, resume) et leurs tests (108). Contient la branche `claude/tache-3-8a-reprises` (`commandesTraitees`, empreinte des fichiers publiés), remplie par `construireEtat`. Décision D-161. Dette : branchement en 3.3-b ; `indexDuChapitre` non appelé ici (numéros seulement).

### Corrections PR 21 (3.3-a)

Six points de relecture faits (voir D-161) : refaire_chapitre par état, répartition qui dépasse, refus nommés, NUL/liste fermée, NFC une fois, phrase 429.

## 6.8 — format poche, côté moteur (branche claude/tache-6-8-format-poche)

Fait : clé `4.33x7.09`, test des minimums KDP pour tous les formats, `A_CONFIRMER` réduit, géométrie de couverture testée, `zoneTexteDuFormat`, lancer.ts. Décision D-174. Dette : `zoneTexteMm` à retirer ; poche de plus de 700 pages = colonne de 49 signes ; pages maximales d'une taille personnalisée non publiées.

## 3.8g — corrections de la PR 35

Fait : fusions (lot-1-clarte, PR 16, PR 25), suivi jusqu'à l'issue, incertaine gardée, remarque gardée, vues à jour sans rechargement, moitié droite exacte, contrôle d'image (en-tête, pixels), dépôt gardé, e2e resserrés (commande reçue contrôlée). Voir D-169. Dette : aucune connue ; contrôle complet à lire dans la CI.

## 3.8f — corrections de la PR 33

Fait : points 1 à 9 (sélection contre la source, bouton « donnée ancienne » coupé, lien au clavier, verrou seulement pendant l'envoi, sondage lisible, comparaison retirée, e2e sur serveur dédié sans test sauté, texte relu côté serveur, listes d'onglets exactes). Dette : comparaison avant/après (source sans version précédente), `issue.ts` inchangé pour la PR 29.

## 2.4-b — réponse déjà payée réutilisée, modèles par livre, plafond (branche claude/tache-2-4b-reponse-reutilisee)

Fait : après une coupure entre la réponse payée et l'enregistrement, la reprise relit la réponse du journal au lieu de la repayer (demande strictement identique, schéma revalidé, mode réel seulement) ; `language` transmis ; livre neuf = nouveaux modèles, livre commencé = anciens (marqueur `costTokens.modeles`, sans migration) ; tout lancement de run pose `maxCostUsd` (60 $ par défaut, valeur choisie jamais écrasée). Tests : 8 + 14 + 4 + 12 (dont intégration ajoutée à `gate.yml`). Décision D-173. Dette : passes W et juges hors périmètre (reprise propre) ; plafond par langue toujours non réglable par livre.

## 2.4-b — corrections de l'audit « argent » de la PR 38 (branche claude/tache-2-4b-reponse-reutilisee)

Fait : (1) une réponse refusée par la structure ou la persistance est marquée `refusee` au journal AVANT `failStep` (fin du livre coincé après « Reprendre ») ; (2) `retry-step` neutralise les réponses `ok` de l'étape ; (3) modèles du livre transmis au forfait `claude-max` ; (4) câblage prouvé par le modèle réellement envoyé (mutations vérifiées rouges) ; (5) `reponseDejaPayee` partage `validerReponse` avec la passerelle ; (6) tests sur les vrais chemins (`driveRun`, `resume-run`, `retry-step`, `recoverRun`), plus aucun état écrit à la main ; (8) langue reconnue dans toutes les clés d'étape et de juge (`cles-etapes.ts`, test sur le plan réel et les constructeurs de clés).
Décisions : D-173 corrigé et complété. Dette : point 7 (`maxCostUsd` dans les mises à jour) reporté à 3.3-b ; réponse acceptée après relance de schéma jamais réutilisée (limite écrite).

## 3.8e — corrections PR 25 (routine)

Fait : fusions (lot-1-clarte, PR 16), suivi jusqu'à l'issue, identifiant par intention, remarque gardée jusqu'à l'acceptation, cache, origine invalide, livres illisibles de la vraie source, date de lecture. Tests unitaires verts ; Playwright non lancé ici (pas de base) : à valider par le contrôle complet.

## 3.5-b — sommaire, promesse, début, retrait (branche claude/tache-3-5b-sommaire-debut)

Fait : refus du sommaire / de la promesse à CHECKPOINT-1 dans le même run (`rejouerEtapes`), accord « début » (`CHECKPOINT-DEBUT`), `approve-checkpoint.partie`, commande `remove-remark`, refus d'une remarque citant un nom d'inspiration (règle partagée), `readySteps` attend les ancêtres rejoués, correctif `$&` de edits.ts, routage réel de A1. Test d'intégration `sommaire-debut.integration.test.ts` ajouté à la porte.
Décisions : D-182. Dette : texte Studio de CHECKPOINT-DEBUT, écran de retrait, introduction provisoire (fiche à part).

## 3.1 — écrire un livre sur GitHub (branche claude/tache-3-1-livre-github)

Fait : `scripts/lib/ecrire-livre/` (échéances, garde d'enveloppe, sonde « un passage attend », entrées strictes, `ecrireLivre`, moteur Prisma), `scripts/ecrire-livre.ts` (preparer / ecrire), `.github/workflows/livre.yml`, tests unitaires (46), test du YAML (11), test d'intégration contre une vraie base (4, ajouté aux exigences de `gate.yml`).
Décisions : D-184. Dette : sauvegarde/reprise de la base entre passages (3.2), commandes autres que arrêter/reprendre (3.3-b), empreintes des actions et nom du jeton du forfait à vérifier, motif `commande_en_attente` à ajouter au paquet llm.

## 3.1 — corrections PR 48 (routine)

Fait : les 14 points de `CORRECTIONS-PR.md` § PR 48 (voir D-184 : relais qui reprend, arrêt = pause, commande hors `env:`, journaux par liste blanche, garde en forfait, arrêt forcé borné, étapes arrêter/paiement/relais). Dette : sauvegarde de la base entre passages (3.2-b), plafond/empreinte à la première tâche (3.3-b), environnement `livres` à créer avant toute clé ; `livre.yml` jamais exécuté.

## 3.8i — raccordement styles, papiers et Réglages (PR 31)

Fait : source unique des styles (registre commun) et des papiers (gardée contre le moteur), anciennes clés de brouillon migrées, Nouveau livre lit les Réglages (message si illisibles), essais Playwright complétés. Décisions : D-3.8i-c. Dette : pas de réglage « nombre de mots » ; format poche en attente de la PR 39 ; e-mail d'alerte toujours non branché.

## 6.8 — corrections PR 39 (routine)

Fait : fusion de lot-1-clarte ; folio du poche remonté (`bottomIn` 0,65 po, encre à 7,14 mm) avec test d'encre du folio sur les quatre formats ; message clair au-delà de 700 pages ; contrôles rouges aux paliers 200 et 450 pages ; `zoneTexteMm` supprimée ; quatre modèles dessinés au poche (textes courts, aucun refus toléré) ; liste des formats non recopiée (`lancer`) ; poche ajouté au test worker ; marges et `figureMaxIn` figés pour les trois anciens formats ; quatrième du poche composée avec de vrais textes. Décisions : D-174 complété. Dette : protection des schémas non branchée (6.2-B2) ; estimation des pages selon le format (6.10).

## Finitions console (D-186)

Fait : « Mes livres » dit tout livre illisible (avis sous tous les filtres, « Réessayer ») ; essais Langues (refus avec raison, nouvelle demande, réseau coupé) ; essais du format poche 11 × 18 cm (Nouveau livre, Réglages) ; décisions de 3.8d et 3.8j reportées dans DECISIONS.md, « trois formats » corrigé en quatre, deux fichiers de notes supprimés. Décisions : D-186. Dette : aucune nouvelle ; contrôle complet (gate.yml) à lire sur la PR.

## 3.5-b — corrections PR 47 (sommaire et début refusés dans le même run)

- Fait : points 1 à 10 de « PR 47 » (docs/chantiers/2026-12-19/CORRECTIONS-PR.md), un test rouge avant chaque correction. Verdicts du chapitre 1 écartés par renommage de `targetId` (`chapitre:1:refus:<n>`), réponses payées neutralisées dans `rejouerEtapes`, commande rejouée reconnue dans tous les runs, I1 remise en attente, ancêtres tombés dans `readySteps`, gabarits MOULE du chapitre 1 derrière CHECKPOINT-DEBUT, A3 atomique et sans vidage, `remove-remark` sous verrou, noms propres de `inspiredBy`, docs/06 et D-182.
- Décisions : D-182 complétée. Le test existant sur `nomsInterditsDuLivre` attend maintenant aussi « Marc Dupont » (extraction voulue, pas une fausse alerte).
- Dette : 3 tests `runJ11Control` échouent dans cet environnement (navigateur Playwright absent), sans lien avec ce lot.

## 3.3-c — accord de la commande « lancer » et du bref (D-189)

- Fait : limites lues dans le bref ; promesse et place d'Axion-IA.com (commande, bref, assistant, récapitulatif) ; anciens brouillons toujours lus ; types de l'assistant acceptés par le moteur ; test d'accord aux limites exactes (dans les `exigences` de `gate.yml`) ; parcours Playwright mis à jour.
- Décisions : D-189.
- Dette : Playwright non exécuté hors du contrôle complet (pas de base ici) ; branchement du lancement = 3.3-b.

## 4a.4-B — branchement de la chaîne « clarte-1 »

- Fait : test d'or de l'ancienne chaîne (avant tout code), option `chaine` relue par `optionsFromBook`, bloc de consignes A4/E2/E3/passes, contrôle des fiches d'A4 avec reprise, plan sans E8/E10, `punchLines` sans liste, `ctx.launchBrief`/`bookType`/`recette`. D-187.
- Décisions : voir D-187 (ordre réel de la demande, `buildContext` dans `execute.ts`).
- Dette : recette, histoires par chapitre et nombre du titre non transmis (4a.3-B, 4a.1-B) ; texte des règles à régler après l'essai 1.7 ; 3 tests `runJ11Control` échouent sans navigateur Playwright local (sans lien).

## 4a.4-B — corrections PR 51 (chaîne « clarte-1 »)

- Fait : les 11 points de « PR 51 » (docs/chantiers/2026-12-19/CORRECTIONS-PR.md), un test rouge avant chaque correction, un commit par point. Aucun gabarit modifié, test d'or et instantané inchangés.
- Décisions : D-187 complétée (11 points). `empreinteClarte` change de signature (étape + contexte) ; `VERSION_CLARTE` remplace le texte des règles dans l'empreinte.
- Dette : texte des règles toujours provisoire (essai 1.7) ; valeurs figées de `preuves.integration.test.ts` mesurées sur le code actuel, non recoupées avec un commit d'avant 4a.4-B.

## 6.10 — estimer les pages selon le format (branche claude/tache-6-10-estimation-pages)

- Fait : `estimatePageCount` prend le format (modèle par chapitres pairs, étalonné sur 60 rendus réels des quatre formats à 5 000 à 50 000 mots) ; recalcul de la couverture sur le nombre réel, une seule fois, sans appel payant, tolérance ±8 inchangée ; test d'intégration d'étalonnage dans la liste « exigences » du gate.
- Décisions : D-188 (mesures, limites chiffrées).
- Dette : `context.ts` garde l'ancien calcul (hors périmètre) ; texte d'étalonnage synthétique, deux vrais livres hors tolérance (+8 à +9 et −10 à −28) ; recalcul non essayé de bout en bout sur une vraie base.

## 3.1 — corrections PR 48, second passage (relais, livre figé, jobs verts sans effet)

- Fait : les 6 points de « PR 48, second passage » et la note finale (D-184), un test rouge avant chaque correction. Relais en objet plat de textes ; pause posée avant le relais et run « running » orphelin repris ; issue `refusee` (job en échec) ; contrôle du passage refait par l'exécution en cours ; test de bout en bout sur la vraie base (vraie garde, vrai `driveRun`) ; mineurs (journal par code, `poserRaison` des arrêts durs, `GH_TOKEN` retiré de « Arrêter », `DEBUT_MS` sans repli, tests `lireEvenement` et `avantForfait`, rejet non géré rouge sans correctif, commentaires et écart (a) de D-184).
- Décisions : D-184 complétée (dont la double demande pendant une pause `echeance`, acceptée).
- Dette : `livre.yml` n'a jamais été exécuté ; sauvegarde et restauration de la base entre passages (3.2-b), empreinte et plafond dès la première tâche (3.3-b), environnement `livres` à créer avant toute clé.

## 3.2-b — sauvegarde automatique et enveloppe de dépense (D-194)

- Fait : sauvegardeur (20 min, une seule à la fois, deux échecs = arrêt propre), reprise depuis la Release privée avant toute lecture de la base, marque d'ouverture avant le premier appel, provisions de 6 $ par ouverture non fermée, enveloppe de 6 $ dans la garde (attente hors transaction), sauvegarde à chaque pause, avant le relais et à la fin (`finale`) ; restes de la PR 48 (raison « Reprendre » sans relais, arrêt forcé = pause, livre terminé avant le relais, refus rejoué, tests de sortie, ordre sauvegarde → pause → relais). Tests écrits d'abord ; dump et restauration réels sur une base réelle.
- Décisions : D-194. Dette : gabarits extraits au commit de départ enregistré (non fait), création du livre par « lancer » (3.3-b), affichage de `depenseIncertaine` (3.3), `livre.yml` jamais exécuté sur GitHub.

## 3.2-b — corrections PR 63 (sauvegarde automatique, argent)

- Fait : les 11 points de « PR 63 » (docs/chantiers/2026-12-19/CORRECTIONS-PR.md), un test rouge avant chaque correction, un commit par point. Une marque d'ouverture sur chaque sauvegarde (une provision par coupure), la reprise transmet la plus récente archive, refus conservé dans l'archive, rejet de `piloter` = pause + sauvegarde + erreur, durées maximales de `gh`/`docker`/`tar`, sauvegarde de garde retentée une fois, grosse réserve unique sauvegardée avant l'appel, ménage d'archive = avertissement, « déjà commencé » lu dans la base et les archives. Les tests d'argent montrent la dépense réelle et la connue après coupure.
- Décisions : D-194 complétée (points 1 à 11, dont deux écarts dits : numéro de passage gardé en plus au point 9, test « réserve unique » réécrit au point 7).
- Dette : gabarits non extraits au commit de départ, `depenseIncertaine` non affichée, raison de pause hors archive (3.3-b) ; `livre.yml` jamais exécuté.

## 3.2-b — corrections PR 63, deuxième passage (D-194)

- Fait : les 7 points de « PR 63, deuxième passage » (CORRECTIONS-PR.md), test rouge avant chaque correction, un commit par point, poussés un à un après fusion de `lot-1-clarte`. (1) marque posée AVANT l'envoi de l'archive, quatre tests jusqu'à la restauration ; (2) base de l'enveloppe = plus petit des montants lus avant et après la copie, ligne par ligne ; (3) une provision par archive présente et marquée ouverte ; (4) une reprise sans appel payant (compteur de la garde à 0) ferme ses marques ; (5) refus qui termine le travail : limite écrite dans D-194, pas de code ; (6) `docker` et `tar` sans `GH_TOKEN` ; (7) simulation de 2 000 suites à graine fixe (argent connu >= dépensé après chaque reprise), qui rougit sans le point 1, 2 ou 3 (vérifié par mutation). La simulation a trouvé un trou, corrigé : après une fin propre dont l'archive est illisible, le repli oubliait la dépense ; en repli, les marques fermées comptent.
- Décisions : D-194 complétée (règle de la marque changée, limites dites).
- Local : prettier, eslint, typecheck (racine et studio), vitest `scripts` et `tests/integration/sauvegarde-livre` verts avec PostgreSQL 16 et Redis locaux ; aucun workflow lancé.
- Non vérifié : suite complète rouge sur 10 fichiers sans lien avec ces changements (Chromium Playwright absent, epubcheck/Java, `restore.integration`, `etat-livre.integration`, `visuals.casseur` : constaté aussi sans mes changements pour ce dernier) ; `livre.yml` jamais exécuté ; build du worker et e2e non joués.
- Dette : une provision vaut 6 $ : une réserve unique de plus de 6 $ cumulée avec l'illisibilité de l'archive suivante peut être sous-comptée (D-194) ; refus qui termine le travail non sauvegardé.

## 3.2-b — finitions PR 63 (D-194)

- Fait : fusion de `lot-1-clarte`, puis les points de « PR 63, finitions », test rouge d'abord, un commit par point, poussés un à un. M1 : `reprendre` ferme ses propres marques (seulement avec la preuve : provisions sauvegardées, archive présente) ; 11 relances sorties avant `ouvrir` = provisions constantes (avant : 66 $ pour 5 $ réels) ; une relance qui écrit puis est coupée reste couverte ; `ouvrir` dépose toujours une archive fraîche et marquée. Point 4 : trois tests de reprise à vide (sauvegarde échouée, mort après l'envoi, aucune provision : aucune fermeture). Point 3 : simulation étendue (pannes pendant `reprendre` et `ouvrir`, même numéro de passage, relances avant `ouvrir`, vrai arrêt, bornes hautes), toujours 2 000 suites, environ 45 s, rouge sans M1 (vérifié par mutation). M2 : la simulation est dans `exigences` de `gate.yml`. M6 : liste AUTORISÉE pour `docker` et `tar`, test d'un secret au nom inconnu. D-194 à jour (marque avant dépôt, une provision par marque ouverte, limite chiffrée avec calcul : un appel de plus de 12 $ est possible sur le papier, jusqu'à environ 21 $ pour Opus avec recherche web).
- Décisions : D-194 complétée ; la borne de la simulation est « une provision par marque (passage + archive) », pas « par archive » (deux passages sur la même archive ont chacun pu dépenser) ; la consigne « point 5 » de D-194 est ambiguë, voir D-194 (h).
- Local : PostgreSQL 16 et Redis en paquets locaux (`PGPASSWORD` indispensable pour `pg_dump`) ; prettier, typecheck, eslint et vitest des fichiers touchés ; aucun workflow lancé.
- Non vérifié : suite complète du dépôt et `pnpm gate` ; `gate.yml` non exécuté (garde d'intégration relue seulement) ; `livre.yml` jamais exécuté.
- Dette : appel unique de plus de 12 $ avec dernière archive illisible (D-194 g) ; refus qui termine le travail non sauvegardé.

## 5.2-B — tribunal de chapitre en clarte-1 (D-196)

- Fait : migration `Verdict.textHash` (seule migration ouverte) ; `clarte/juges.ts` (juges, contextes, empreinte unique, passes) ; `runChapterTribunal` : verdict valable seulement pour le texte jugé, reprise exacte, compteur de boucles conservé, arbitrage sans appel payé après trois boucles ; `textHash` aussi sur pièces, re-jugement et double jury ; tests rouges avant le code, `tribunal.integration.test.ts` ajouté à la liste de `gate.yml`.
- Décisions : D-196 (écarts : table des passes reportée par équivalence, recette locale en attendant 4a.3-B).
- Dette : `PASS_BY_JUDGE` à compléter dans `packages/tribunal` ; `recettePourPrompt` à brancher après 4a.3-B ; seuils réels et `L-lecteur` bloquant ou non après l'étalonnage 1.7.

## 5.2-B — corrections de la PR 64 (D-196, suite)

- Fait : fusion de `origin/lot-1-clarte` (conflits `gate.yml`, `DECISIONS.md`, `PROGRESS.md`, `tribunal.ts`, `chaine.integration.test.ts` : les deux côtés gardés) ; accord de Will daté par le texte présenté ; empreinte sur le texte enregistré ; passes dues rejouées après une pause ; W3 d'entrée sans reprise sur texte traité ; re-jugement hors boucles du chapitre ; harmonie par position ; rapport qualité et Studio qui connaissent les juges et les textes de `clarte-1` ; tests de branchement. Un test rouge avant chaque correction, le scénario joué aussi en ancienne chaîne (témoin). `tribunal-reprise.integration.test.ts` ajouté aux exigences de `gate.yml`.
- Décisions : D-196 complétée (dont l'interprétation du point 9 sur `readingContract`).
- Dette : `PASS_BY_JUDGE` et `recettePourPrompt` comme avant ; si Will retouche le texte après son accord, le chapitre revient à l'arbitrage (pas de quatrième boucle).

## 5.2-B — corrections de la PR 64, deuxième passage (D-196, suite)

- Fait : fusion de `origin/lot-1-clarte` (seul `PROGRESS.md` en conflit, les deux côtés gardés) ; état de chaque juge bloquant en fonction pure (`packages/shared`), l'accord ne conclut que boucles épuisées et complètes, arbitrables communs au tribunal, au Studio et au script, W3 d'entrée à clé distincte ; tests B1, B2 (deux cas), B3, M1, M2, M3 et test général des 375 combinaisons, chacun avec son témoin ancienne chaîne quand il existe.
- Décisions : D-196 complétée (`readingContract` accepté, `runRejudgeDiff`, périmètre des douze anciens juges).
- Dette : aucune nouvelle ; `PASS_BY_JUDGE` et `recettePourPrompt` comme avant.

## 5.2-B — corrections de la PR 64, troisième passage (D-196, suite)

- Fait : fusion de `origin/lot-1-clarte` (aucun conflit) ; D2 (`ecarterChapitreUn` neutralise `W3:chapitre:1:entree`) ; empreinte unique normalisée (fins de ligne, espaces finaux, typographie) ; D3 (un seul départage `decideAvant`, accord posé sur le verdict offert par `verdictsArbitrables`, sinon refus avec message) ; D1 (relecture d'un texte retouché, sans correction, jamais d'arbitrage sans bouton) et D4 (message d'arbitrage = juges du texte gardé) ; 2 000 parcours à graine fixe sur `runChapterTribunal` (rouge si D1 est désactivé ; ils ont aussi trouvé et fait corriger un juge payé deux fois pour un même texte entre deux boucles) ; D-196 mise à jour. Tests rouges d'abord ; aucune migration.
- Décisions : D-196 complétée. Anciens tests B2, B3 et « retouché avant/après l'accord » réécrits : la règle du 3e passage remplace celle du 2e (un texte retouché est relu, pas arbitré sans appel).
- Dette : le test de parcours dure ~7 min (2 000 parcours) : à découper en plusieurs fichiers si le gate dépasse son budget ; ses aides de test copient celles de `tribunal-reprise.integration.test.ts`. Les D1 et D4 sont dans un même commit.

## 4a.3-B — la recette de style dans les demandes (D-195)

- Fait : `clarte/recette.ts` (`recettePourPrompt`, `plageHistoires`, `neutraliser` déplacée), blocs recette dans A1, A3, A4, E2, E3, E5 ; E2 remplace la règle de scène concrète ; règles d'E3 réécrites (réponse dans le chapitre, tension seulement entre chapitres) ; recette dans l'empreinte ; plage d'histoires contrôlée sur les fiches d'A4 ; tests des raccordements `alignerChaine` et `briefValide` de la PR 51 (mutation vérifiée) ; tests rouges avant le code.
- Décisions : D-195 (dont un écart : une ligne dans `execute.ts`, minimum d'histoires abaissé selon R4).
- Dette : texte des règles et nombre d'histoires par style à régler après l'essai 1.7 ; style « d'après un livre » sans recette dérivée (profil choisi servi) ; `visuals.casseur.test.ts` et `sauvegarde-battement.test.ts` échouent déjà sans mes changements (environnement local sans navigateur ni `pg_dump`).

## 4a.3-B — corrections PR 62 (D-195)

- Fait : fusion de `lot-1-clarte` ; E3 : la Fin de la recette règle la conclusion puis une seule phrase ouvre sur la suite (dernier chapitre : aucune) ; E2 : « Place du principe » concerne le chapitre, phrase d'ouverture à un seul sens ; E3 ne reçoit pas le champ « Ouverture » ; tests des textes complets d'E2 et d'E3 pour chaque style, test d'empreinte à règle réécrite, test d'intégration pour deux styles. `execute.ts`, `VERSION_CLARTE`, gabarits et ancienne chaîne inchangés.
- Décisions : D-195 complétée.
- Dette : test d'intégration non exécuté hors CI (pas de base locale) ; texte des règles toujours provisoire (essai 1.7).
- Lot A2 (vague 8, passages entre chapitres) : partiel — `clarte/passages.ts` et son test, purs, numérotation par position ; non branché.
- 4b.1-A1 (partiel) : `clarte/groupes.ts` + test (groupes de trois, vagues, arrêt prioritaire), module pur non branché ; reste A2-A4 et 4b.1-B.

## 6.2-B2 — schémas de « clarte-1 » dans le worker

- Fait : I2 sur son chemin dédié (consigne en code, schéma ou refus, contrôle mécanique immédiat), rendu par le modèle de 6.2-A au format réel du livre, trois refus = retrait (texte et asset en une transaction, sans orpheline), schémas jugés avant l'assemblage, étape `CONTROLE-SCHEMAS` (seuls les passages modifiés sont rejugés), images EPUB approuvées seulement, figures retirées exclues des figures attendues, plafond de 8. Tests rouges avant le code ; `schemas.integration.test.ts` inscrit dans `gate.yml`. D-197.
- Décisions : voir D-197.
- Dette : libellé Studio de la source « modele » ; PNG imprimé réutilisé pour l'EPUB ; `preuves.integration.test.ts` échoue ici sur E2/E3 même sur la base (cause non élucidée en local, à lire dans le contrôle complet).

## 6.2-B2 — corrections PR 61

- Fait : les onze points, un test rouge avant chaque correction. Reprise du juge (verdict `passed` relu, reprise à la régénération, régénération payée relue) ; figure écartée jamais reproposée (`chapterVisuals`, I2, rendu, Studio) ; dessin impossible trois fois = retrait, une panne ne retire rien ; retrait prudent du renvoi (liste fermée, avant et après la balise) et doute écrit au journal du livre ; `update-visuals` sans W4-W6 ni jury (arête I5 vers ASSEMBLAGE = ordre) ; autres langues (T1 attend `CONTROLE-SCHEMAS`, balise et légende ôtées partout) ; piège `chiffre-schema` branché (simulé) ; `figKey` validée et fichiers écrits sous nom temporaire ; tests faibles renforcés. D-197 mise à jour en une seule version.
- Décisions : D-197 (dont le lexique lu dans l'ordre d'insertion, cause d'un rouge intermittent de `preuves.integration.test.ts`).
- Dette : la phrase de renvoi n'est cherchée qu'en français ; légende d'une autre langue reconnue seulement au format « Figure N — » ; une décision « replier-sur-gabarit » n'est pas conservée au verdict (une reprise après elle repasse par la régénération) ; le piège `chiffre-schema` n'est pas étalonné.

## 5.5-A1 — corrections PR 56, quatrième passage (la porte du temps)

- Fait : section « PR 56, quatrième passage ». Tests rouges d'abord (32 refus, accepts, borne `g.debut <= cand.fin` du point 9, qui rougit avec `<`), puis `porte-temps.ts` (`porteDuTemps`, branchée avant tous les contrôles de valeurs de `corrections-faits.ts`), puis le test général (2 400 lignes engendrées, graine fixe, sans dépendance). Retirés : `refusDate`, repérage en vrac des mois, années lues comme quantités.
- Décisions : D-190 réécrite en une seule version (porte du temps, lectures retenues). Tests anciens changés parce que la section les contredit : mots de remplissage « Début »/« Fin »/« il y a » (mots du temps), dates en chiffres, « en année » et « mois année » sans fait de même forme, « Mars », « sept », « march », « may », « J.-C. », deux blocs dans une date.
- Dette : branchement (partie B) ; refus de trop assumés (paragraphe entier = ligne, mots courants du lexique comme « an », « jour », « fin ») ; `datesDe` à retirer au branchement.

## 5.5-A1 — corrections PR 56, troisième passage (une règle pour les dates)

- Fait : les 11 points de « PR 56, troisième passage », un test rouge avant chaque correction, un commit par point. `datesDe` et une seule règle (dates de la ligne avant/après, chaque date nouvelle = UN fait) ; mars/mai/sept/march/may selon la langue et la casse ; autres langues refusées pour les dates, mois et années ; année ≠ quantité ; nombres lus d'un bloc selon la langue, signe et « % » ; mot déjà dans le passage jamais nouveau ; point au milieu d'une phrase, équilibre, NFC ; saisons et jours en lettres.
- Décisions : D-190 réécrite en une seule version. Deux tests anciens contredisaient la section et ont été changés : « mois seul des faits accepté » (devenu refusé) et « nom propre gardé du passage refusé » (devenu : un mot du passage n'est jamais nouveau, un nom inventé reste refusé).
- Dette : branchement (partie B) ; refus de trop assumés (voir D-190).

- Vague 8, lot A4 (partiel) : `clarte/controle-final.ts` et son test (lecture du livre avec schémas, bilan des 16 points) ; pur, non branché. Contrôles 5.5-A1, 5.5-A2 et 5.7 non branchés : restent `non_fait`.
- Lot A3 (vague 8, partiel) : `clarte/tours.ts` et son test, décision des tours de correction (1, 1, 2), pas encore branché dans `tribunal.ts` (5.3-B).

## 6.2-B2 — corrections PR 61, deuxième passage

- Fait : les points 0 à 9 de « PR 61, deuxième passage », un test rouge avant chaque correction, un commit par point (points 6 et 8 ensemble, même fonction). Fusion de `lot-1-clarte` (conflit `execute.ts` réglé en gardant l'`orderBy` de la PR 65, présent aussi dans `fabrication.ts`). Panne ≠ dessin impossible (compte des seuls dessins refusés dans `StepState.output`, police non chargée = panne). Renvoi pur en forme exacte, toute phrase mixte gardée et signalée. Régénération impossible = un essai. Un `AppEvent` à chaque retrait. Phrases de narration pour tout le plan `clarte-1`. Graphiques en nom temporaire. Reprise après repli sans régénérer. Empreinte après retraits. Une seule fonction d'acceptation du verdict.
- Décisions : D-197 (point 12, une seule version), dont la limite acceptée d'une figure refusée par I2 puis reproposée en nouvelle édition.
- Dette : le repli du juge est conservé en marque dans les reproches stockés (pas de colonne) ; les verdicts d'avant ce passage, `passed` avec une autre décision que « accepter », ne sont pas corrigés rétroactivement.

## 6.2-B2 — PR 61, finitions

- Fait : les sept points, un test rouge avant chaque correction, un commit par point, tout poussé sur `claude/tache-6-2b2-schemas` (PR en brouillon, aucune nouvelle PR). Fusion préalable de `lot-1-clarte`. Renvoi à un schéma retiré (phrase seule, hors liste, sans autre figure voisine) ; panne de mesure jamais ajoutée à la demande suivante ; navigateur mort ou non lancé oublié ; graphique relu après coupure et journal « Graphique » ; rendu impossible = trois essais avant retrait ; juge de couverture strict en `clarte-1` ; trois tests manquants (rougissent sans la ligne protégée). D-197 mise à jour (point 13).
- Non fait : aucun des sept points.
- Vérifié en local : typecheck, eslint et prettier sur tous les fichiers touchés ; suite `vitest` complète avec PostgreSQL et Redis locaux : 5889 réussis, 13 échecs hors périmètre (2 de `recette.integration.test.ts`, déjà rouges avant mes changements ; 8 de restauration PostgreSQL, `pg_dump` hors du PATH ; 3 d'epubcheck, outil absent).
- Non vérifié : `pnpm gate` complet et workflows GitHub (non lancés, facturation) ; les 13 échecs ci-dessus n'ont pas été élucidés ; Chromium préinstallé de révision différente de celle attendue par Playwright (lien symbolique hors dépôt), donc résultat provisoire.

## 6.2-B2 — PR 61, dernières corrections

- Fait : les six points, un test rouge avant chaque correction (point 5 : test réel, rouge sans le garde `policeAbsente`, vérifié par mutation), un commit par point, tout poussé sur `claude/tache-6-2b2-schemas` (PR en brouillon, aucune nouvelle PR). Fusion préalable de `origin/lot-1-clarte`. Graphique régénéré : une clé par essai en `clarte-1`, réponse aux chiffres non sourcés neutralisée, ancienne chaîne inchangée ; renvoi gardé près d'une autre balise du même paragraphe ou sous une puce (la garde `ELEMENT_DE_LISTE` directe, inutile, est retirée) ; trois essais au rendu comptés dans `output` ; verdict de couverture = décision effective ; police absente relevée dans un vrai Chromium. D-197 mise à jour (point 14).
- Non fait : rien des six points.
- Vérifié en local : typecheck, eslint et prettier sur les fichiers touchés ; `schemas.integration.test.ts` sur PostgreSQL 16 et Redis locaux : 55 tests exécutés, 55 réussis, 0 ignoré ; `vitest` sur `apps/worker` et `packages/visuals` : 1815 réussis, 3 ignorés, 2 échecs (`recette.integration.test.ts`, « MANUSCRIT-COMPLET » absent), identiques sur `d9c2007` avant mes changements, cause non élucidée.
- Non vérifié : `pnpm gate` complet, suite des autres paquets, workflows GitHub (non lancés, facturation) ; les 2 échecs ci-dessus ; Chromium préinstallé de révision différente de celle attendue par Playwright (liens symboliques hors dépôt), donc résultat provisoire.

## PR 64 — quatrième passage (D-196 mise à jour)

- Fait : fusion de `lot-1-clarte`. B1 : en `clarte-1`, un verdict resservi d'une autre boucle est recopié à la boucle courante (aucun appel), une reprise ne repaie plus W1 ni W3 (test rouge d'abord : L12 et H refusent, W1 et W3 s'abstiennent, arbitrage, trois reprises, OUI sur un seul juge : 0 appel, texte inchangé). Parcours : abstentions tirées, APPELS comptés par juge et par texte, passes payées après arbitrage = 0 ; 200 parcours par défaut sur PostgreSQL (~40 s), 2 000 rejoués une fois en local (368 s, verts) et 600 (122 s). m1 (relecture limitée à `clarte`), m2 (pas de rejeu de passes au retour à un ancien texte), m5 (message « après 3 boucles et une relecture du texte retouché ») avec tests rouges d'abord. Typecheck du worker, eslint et prettier sur les fichiers touchés : propres. Tests worker + shared : 2 376 verts, 3 échecs de `visuals.casseur.test.ts` (Chromium absent à la révision attendue, identiques avant mes changements) ; tests clarte et tribunal verts en local (PostgreSQL 16 et Redis en paquets locaux).
- Non fait : la base simulée en mémoire (2 000 parcours ou plus en test unitaire, mêmes assertions que PostgreSQL) — elle exige de simuler `buildContext`, la passerelle simulée et ses journaux ; le test PostgreSQL à 200 parcours est en place. m3 et m4 : leur détail n'est pas dans le dépôt, la ligne de limite connue reste à rédiger. Un commit par point n'a pas été tenu à la lettre pour m1, m2, m5 (un seul commit, trois tests rouges d'abord).
- Non vérifié : le gate complet (`gate-en-routine.sh`, lint et typecheck de tout le dépôt, autres paquets) n'a pas été joué ; aucun workflow GitHub lancé.

## PR 64 — cinquième passage (D-196 mise à jour)

- Fait : fusion de `lot-1-clarte`. Point 2 (m1) : le témoin « ancienne chaîne » crée ses `deps` hors du `try`, attend exactement `ILLEGAL_TRANSITION` (« Boucle de Tribunal épuisée »), zéro appel, `pausedReason` et statut inchangés. Point 5 (m5) : la branche « `derniereBoucle >= MAX_JUDGE_LOOPS` » dit « et une relecture du texte retouché » (test rouge d'abord : relecture complète refusée, puis reprise simple). Point 3 : m3 et m4 en limites connues dans D-196. Point 6 : en `clarte-1`, si les passes laissent le texte identique, l'arbitrage est demandé tout de suite (une seule boucle payée) et une reprise simple ne repaie rien ; ancienne chaîne inchangée (témoin). Le test B1 existant (L12 et H, abstentions) attend maintenant 1 boucle au lieu de 3 : c'est la conséquence voulue de la décision, pas un affaiblissement. Points 1 et 4 : parcours et assertions sortis dans `parcours-commun.ts` ; banc en mémoire (`parcours.memoire.test.ts` + faux client Prisma `faux-prisma-memoire.ts`, 2 000 parcours, graine 20261220, ~20 s) et banc PostgreSQL à 200 parcours (délai 90 000 ms, ~55 s). Le banc en mémoire rougit si l'on casse l'idempotence par juge (mutation essayée). Point 4 : clé `juge|empreinte du texte du chapitre`, texte pris entre les bornes du gabarit, 5 tests unitaires. `parcours.memoire.test.ts` ajouté aux exigences de `gate.yml`. Typecheck, eslint, prettier propres ; PostgreSQL 16 et Redis locaux.
- Non fait : un commit par point n'est pas tenu pour 1 et 4 (un seul commit, le point 4 vit dans le module commun). Le test rouge du point 2 n'est pas un test rouge au sens strict (il durcit un témoin déjà vert).
- Non vérifié : le gate complet (`gate-en-routine.sh`, Playwright, epubcheck) ; aucun workflow GitHub lancé.

## 5.5-A1 — corrections PR 56, cinquième passage (on ferme, on ne rallonge pas)

- Fait : les 7 points de « PR 56, cinquième passage », un test rouge avant chaque correction, un commit par point. Le fait subit la même rigueur que le livre (`faitNet`) ; un nombre de 1000 à 2100 sans séparateur est toujours une année ; un mot vide ne prouve jamais une quantité ; tout mot du temps gèle ses deux voisins ; lexique élargi ; deux tests trompeurs refaits (détail vérifié) ; test général étendu, il rougit sans les points 1, 2 ou 3 (vérifié par mutation).
- Décisions : D-190 complétée en une seule version, avec les limites restantes (Moyen Âge, fêtes, fréquences, centaine/dizaine, unités citées seules, champ `date` hors sujet) et la consigne pour 5.5-B (`factId` obligatoire dès qu'un nombre change). Tests anciens changés parce que la section les refuse expressément : « 1500 élèves » vers « 1950 élèves » devenu « 500 » vers « 950 » (2 tests) ; « Paris » / « il est allé à Paris hier », « He may leave » et « Mars attaque la Terre » : mot corrigé éloigné du mot du temps (4 tests).
- Dette : branchement (partie B) ; refus de trop assumés (voir D-190).

## 5.5-A1 — corrections PR 56, sixième passage (simplification : « à valider »)

- Fait : les 7 points de « PR 56, sixième passage ». Tests d'abord (`a-valider.test.ts`, contre-exemples B1 à B8 et « plus rares »), puis `a-valider.ts` (règle unique en cinq conditions, lexique du temps et des nombres de toutes les langues). Nouveau motif `a-valider` avec ses champs (`aValider`: position, passage, proposition, factId, phraseFait, source) ; `verifierCorrections` garde ces constats dans `restants`. Code retiré : `porte-temps.ts` et ses deux fichiers de tests, dates canoniques, `datesDe`, contrôle des nombres, mots à majuscule, refus des autres langues (devenu la condition 5). Les « Pour 5.5-B » ne sont pas codés.
- Preuve condition par condition : `a-valider.general.test.ts` (2 400 lignes, graine 190) donne 0 violation avec les cinq conditions ; en retirant UNE condition (paramètre de test `sans`), il rougit : condition 1 → 684 violations, 2 → 317, 3 → 48, 4 → 39, 5 → 37. Le test bascule sur ces cinq cas tous les jours : il échoue si une condition devient sans effet.
- Décisions : D-190 réécrite, courte (règle, motif, automatique, limites). Anciens tests qui attendaient une date, un nombre ou une durée posés attendent `a-valider` (changement de règle décidé, pas un affaiblissement) ; les tests de règles supprimées (dates canoniques, mots courants, nombres un à un, saisons) sont retirés avec leur code ; les tests de structure (ponctuation, chevauchement, ancrage) utilisent un nom propre comme véhicule et citent le premier fait par défaut (`prep`). Trois lignes hors sujet changées par le formateur (`back.*`, `J-F*`, `finale-*`) rétablies.
- Dette : branchement (partie B) et écran de qualité (5.5-B) ; beaucoup de corrections partent chez l'auteur (voulu) ; 24 tests déjà ignorés dans `apps/worker/src/clarte` avant ce passage, non touchés.

## 5.5-A1 — corrections PR 56, septième passage (liste fermée : trois cas automatiques)

- Fait : les 7 points. Tests rouges d'abord (`a-valider.test.ts`, tous les contre-exemples de la section, positifs guillemets/apostrophes/« Dupond » → « Dupont »), puis `a-valider.ts` réécrit en liste fermée (217 lignes au lieu de 358 ; conditions, `ORDRE_NEGATION`, mots-outils, romains, nombres en lettres retirés ; le lexique du temps ne sert plus qu'au cas 2). `corrections-faits.ts` : `aValider` rend aussi `avant`/`apres` (ancre unique) ; une correction automatique dans la phrase d'une proposition en attente est retenue en « à valider » ; la proposition normalisée (`after`) est jugée, pas le texte brut. D-190 réécrite.
- Preuve : `a-valider.general.test.ts`, 3 000 corrections (graine 190, fr/en/de), oracle écrit à part ; 0 violation, et rien de permis n'est perdu. Mutations essayées (chaque condition retirée seule rougit le test) : `typo-identique`, `typo-chiffre`, `nom-un-mot`, `nom-majuscule`, `nom-sans-chiffre`, `nom-longueur`, `nom-une-lettre`, `nom-dans-fait`, `nom-ancien-absent`, `nom-pas-debut`, `nom-pas-temps`, `nom-langue`. La condition « un fait existe » n'est pas une mutation à part : elle est impliquée par « le nouveau mot figure dans le fait ».
- Tests dont l'attente a changé (consigne) : « …, un record mondial » (atténuation d'un nom) attend maintenant `a-valider` avec ancre appliquée. Tests gardés automatiques en changeant leurs données vers un nom propre à une lettre (Aldo → Aldi, Ario → Aria…) : localisation, apostrophe, ponctuation finale, chevauchements, ancre unique. Tests de `verifierCorrections` (nouveau texte contenant l'ancien, double application) : plan écrit à la main, car cette correction n'est plus automatique.
- Vérifié en local : tsc (apps/worker), eslint (clarte), prettier, vitest `apps/worker/src/clarte` (840 verts, 24 ignorés déjà avant : base absente).
- Non fait : branchement (partie B) et écran de qualité (5.5-B). Non vérifié : `pnpm gate` complet, tests des autres paquets, aucun workflow GitHub lancé.

## 5.5-A1 — corrections PR 56, huitième passage (le nom propre n'est plus automatique)

- Fait : les 7 points. Deux cas automatiques seulement (typographie, suppression d'une phrase) ; `a-valider.ts` passe de 217 à 94 lignes (plus de nom propre, lexique du temps, `debutDePhrase`, « oe »/« œ »). Retenue au paragraphe (la ligne) au lieu de la phrase, sans découpage à « M. » ; suppression à bords incertains (abréviation, lettre seule + point) « à valider » ; ancre vérifiée sur le texte après les corrections automatiques, élargie, sinon la correction automatique est refusée (`passage-ambigu`) ; `proposition` garde la proposition d'origine. Contre-exemples remis (XIVe, avant/après, allemand, BC…) et nouveaux (tiret de dialogue, guillemet fermant, gras, « plan B. », siècles et rois, Million/Billion, « M. Martin », ancre double), tous aussi par `preparerCorrections`. « Dupond » → « Dupont » est un test « à valider ».
- Mutations essayées, toutes rouges : virgule dans la normalisation, « oe » rétabli, retenue par phrase au lieu de la ligne, position du chapitre ignorée, ancre sans les corrections automatiques (pour une proposition et pour une correction), bords incertains ignorés ; plus chaque condition du cas 1 retirée seule (général). Deux trous de la liste n'existent plus : `{ chapitre: contenu }` (option supprimée) et la retenue de proche en proche (une passe suffit au niveau du paragraphe).
- Décisions : D-190 mise à jour, courte (aucune nouvelle PR). Anciens tests qui posaient « Dupond » → « Dupont » seul : refaits avec une espace en double (typographie pure).
- Vérifié en local : tsc (apps/worker), eslint, prettier, vitest `apps/worker` (voir fin de session). Non fait : branchement (partie B), écran de qualité (5.5-B). Non vérifié : `pnpm gate` complet, tests des autres paquets, aucun workflow GitHub lancé.

## 5.5-A1 — corrections PR 56, neuvième passage (une seule correction automatique : la typographie)

- Fait : les 6 points. Toute suppression est « à valider » avec le passage exact ; code de fin de phrase, abréviations, équilibre, `incertain` et `positionsARelire` retirés (`corrections-faits.ts` : 914 → 821 lignes, 844 avec les nouveaux garde-fous). Adresses web et e-mails : jamais de typographie, à valider. Ancre plus unique : on écarte la correction dont le retrait la rend unique, le motif nomme la proposition. Tests : exemples de la relecture, virgules, oracle durci (points, virgules, tirets identiques), mutations rouges (retenue au paragraphe, boucle d'ancre, choix de la victime, `rejouee`) ; aucun ancien test retiré.
- Décisions : D-190 mise à jour (aucune nouvelle PR). Le contrôle « ancre unique » est redondant avec `rejouee` : mutation équivalente, assumée.
- Vérifié en local : voir fin de session. Non fait : branchement (partie B), écran 5.5-B. Non vérifié : `pnpm gate` complet, aucun workflow GitHub lancé.

## 5.5-A1 — corrections PR 56, dixième passage (ancre double, adresses, code retiré pour de bon)

- Fait : les 7 points, un commit par point, test rouge d'abord. (1) Ancre restée double : on écarte toutes les corrections automatiques qui touchent l'ancre ou la proposition (sinon la plus proche), puis la proposition elle-même s'il n'en reste aucune (`passage-ambigu`). (2) Adresses cherchées sur la ligne entière, avec ou sans préfixe : un morceau d'adresse (`?`, `;`) est « à valider » sans typographie. (3) Retirés pour de bon : `ABREVIATIONS`, `pointAbrege`, `desequilibre`, `garderPonctuationFinale`, refus « point au milieu d'une phrase » (le neuvième passage ne l'avait pas fait) ; la proposition de W5 passe telle quelle ; `corrections-faits.ts` : 844 → 813 lignes. Seul reste le refus du double point. Les anciens tests de ponctuation finale deviennent des tests « à valider », aucun retiré. (4) D-190 et ce journal remis d'accord. (5) `rejouee` : test direct d'`ancrerSansAmbiguite` ; neutralisé, il rougit (vérifié). (6) Test d'une correction automatique qui double l'ancre d'une autre, élargie. (7) L'oracle joue aussi des cas par `preparerCorrections` (adresses partielles, 3 000 cas engendrés) ; il rougit sans la détection par ligne (vérifié).
- Décisions : D-190 mise à jour, aucune nouvelle PR.
- Vérifié en local : typecheck, eslint, prettier, tests de `apps/worker/src/clarte`. Non fait : branchement (partie B), écran 5.5-B. Non vérifié : `pnpm gate` complet, tests d'intégration sur base (24 ignorés faute de base), aucun workflow GitHub lancé.

## 5.5-A1 — corrections PR 56, onzième passage (débuts d'adresse, contrôle final des ancres)

- Fait : points 1, 2, 3 et 5, un commit chacun, test rouge d'abord. (1) Débuts d'adresse élargis (`schéma://`, `mailto:`, `tel:`, `sms:`, `geo:`, `urn:`, `data:`, `magnet:`, `xmpp:`) et « : » collé au bord du passage = « à valider » ; oracle `a-valider.general.test.ts` élargi (git, tel, mailto). (2) Contrôle final des ancres après la boucle (proposition retirée en `passage-ambigu` si l'ancre est double) ; la branche inatteignable est retirée ; borne de boucle injectable (`options.tours`) pour le test. (3) Double ponctuation refusée aussi devant `?`, `!`, `…` (détail « double ponctuation », motif `phrase-incomplete`, `packages/shared` intact). (5) D-190 et ce journal remis d'accord.
- Non fait : point 4 (cas `rejouee` par `preparerCorrections`) : le seul cas simple essayé (« Alors « fin. ») ne rougit pas quand `rejouee` est neutralisé, la typographie ne produit pas d'`after` brut contenant l'ancre ; test non gardé faute de preuve, le test direct du dixième passage reste. Point 1 : « git:// » et « tel: » passaient déjà le test de typographie (la normalisation ne les modifie pas) ; la preuve rouge porte sur le passage arrêté contre « : ».
- Vérifié en local : tests `apps/worker/src/clarte`, prettier. Non vérifié : `pnpm gate` complet, tests d'intégration sur base (24 ignorés), aucun workflow GitHub lancé.

- 3.3-b b1 (D-203) : terminé. `creerLivre` commun (script et `lancer`), mode `lancer` du moteur (biographie obligatoire côté moteur et `preparer`, `runSeeds` sur base neuve, chaîne `clarte-1`, rejeu), `etatPourDecision` recalculé depuis la base, `accord`/`refaire_chapitre` branchés par `versCommandeMoteur`, `switch` supprimé, résumé sans secret dans `preparer`. Dette : décisions sur les défauts du livre fini non branchées, `etat.json` complet (b2), console (b3), `pnpm gate` non lancé. Vérifié : tests ciblés (Postgres local), tsc, eslint, prettier.
- 3.3-b b1, correctif de relecture : `changer_plafond` continue le pilotage si le run est `running` ou en pause de relais (`[commande_en_attente]`, `[echeance]`) ; une pause `[plafond]` reste une pause. Tests d'intégration rouges d'abord (relais, passage 2), test du titre NFC/NFD/emoji à `lancer`.

## 4a.2-B — faits sûrs et histoires honnêtes (clarte-1)

- Fait : `context.ts` (faits filtrés avec réserve, histoires avec statut, récits de l'auteur dans `histoiresConnues`, `faitsEcartes`), `clarte/consignes.ts` (blocs R1-R4, W5, règles E2/E3, empreinte), `clarte/fiche.ts` (`faitsEcartes`), tests `clarte/faits-histoires.test.ts` écrits rouges d'abord. D-161 provisoire.
- Dette : (l'appel `faitsEcartes(ctx)` dans `controlerFichesA4` est branché par le pilote) ; le brief n'a pas de nature « inventée » pour les récits.
- Vérifié en local : tests worker et prompts (test d'or inchangé), typecheck, eslint, prettier. Échecs d'environnement seulement (Chromium, Redis, pg_dump). Pas de base Postgres, pas de `pnpm gate`, aucun workflow lancé.
- PR 61, recette : fusion de lot-1-clarte ; `recette.integration.test.ts` rouge car le manuscrit complet passe désormais par I1→I5 (D-197) — test aligné sur `chaine.integration.test.ts` (arrêt avant I6, fixtures I2/I5), pas de code touché. Vérifié en local sur base Postgres : recette + chaîne 19/19.

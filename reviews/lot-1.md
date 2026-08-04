# Relecture adversariale — Lot 1 (Données)

Procédure : docs/17 §5. Deux rôles indépendants — **(a) Conformité** (relit les docs du lot
et liste les exigences non ou mal implémentées) et **(b) Casseur** (cherche à casser le code
et écrit les tests qui reproduisent ses trouvailles). Chaque rôle a été tenu par **deux
agents indépendants** exécutés en parallèle : le premier lot d'agents mettant plus d'une
heure sans rendre, un second a été lancé en pensant les premiers morts (les fichiers de
sortie restent vides jusqu'à la fin). Les quatre ont fini. Le doublon a coûté du quota, pas
de la qualité : **les deux Casseurs ont convergé sur les mêmes défauts critiques**, ce qui
vaut confirmation croisée.

Docs du lot : 04 (base de données, NORMATIF), 18 §2 et §4 (sauvegardes), 16 (tests),
15 §2 bis (retour de publication), 03 §3 (comptes des seeds), 07 §1, 08 §1, 10 §4.

**Contexte décisif** : c'est la première fois que ce lot tourne. Écrit sur deux machines
successives sans PostgreSQL, il n'avait été vérifié que comme texte (voir `BLOCKED.md`
B-001, levé). Presque tous les défauts ci-dessous vivaient dans du code que l'absence de
base rendait inatteignable.

---

## (a) Rapport CONFORMITÉ

### Vérifié sans écart

Diff mécanique champ par champ docs/04 ↔ `schema.prisma` : **26 modèles, 0 champ manquant,
0 en trop, 0 type ni optionalité divergents** (les seuls ajouts sont les relations inverses
et les horodatages, que le préambule de docs/04 autorise). `prisma migrate diff` : aucune
dérive schéma ↔ migrations. Les 24 champs `Json` ont leur miroir zod, registre exhaustif
**dans les deux sens** et testé. Les 5 index de docs/04 §5 et l'index unique partiel sont
posés et éprouvés en base. `deletedAt` exactement sur Book/AuthorPersona/Edition. Les 5
champs D-014 sont dans le schéma, dans la migration `20260803180000` (tous nullables +
index unique) et couverts par ~40 cas. `RUN_KINDS` conforme à D-010, phase `moule` conforme
à D-011. Comptes des seeds exacts : 9 / 44 (22 clés × 2 langues) / 3 / 1 / 57.

### CRITIQUE — corrigé

**C-1. Les seeds n'étaient pas rejouables en concurrence, et la suite était rouge par
intermittence.** `seed.ts` — l'`upsert` du persona était le seul dont l'`update` était
**vide**. Prisma ne peut pas traduire un `update: {}` en `INSERT … ON CONFLICT DO UPDATE`
(pas de clause `SET`) et dégrade l'appel en lecture-puis-écriture non atomique. Deux
`runSeeds` concurrents → `Unique constraint failed (penName)`, seed interrompu à mi-chemin
avec un référentiel partiellement écrit. Le gate n'était donc pas vert de façon
reproductible — pire qu'un échec franc.
→ **Corrigé** : `update: { penName: persona.penName }`, une écriture de la clé sur
elle-même. L'upsert redevient atomique sans toucher à une donnée appartenant à Will (la bio
reste préservée). Vérifié par reproduction : 2 puis 3 `runSeeds` simultanés, tous réussis.

### IMPORTANT — corrigés

**I-1. `prisma db seed` ne fonctionnait pas.** `packages/db/package.json` ne déclarait
aucune clé `"prisma": { "seed": … }` — or docs/03 §3 nomme littéralement cette commande, et
`migrate reset`/`migrate dev` laissaient donc la base sans référentiel.
→ **Corrigé** : clé déclarée.

**I-2. « Toute migration régénère les seeds idempotents » (docs/04 §3, NORMATIF) n'était
câblé nulle part.** `bookforge up` appliquait `migrate:deploy` puis passait au worker : une
base fraîchement migrée pouvait rester sans ses 9/44/3/1/57.
→ **Corrigé** : étape `seeds du référentiel` ajoutée à `up` après les migrations.

**I-3. Deux commentaires périmés dans `schema.prisma`, là où D-015 les avait explicitement
corrigés** — `brand` décrit en 2 états pour un toggle à 3 niveaux, et `layers` sans les
panneaux `front|spine|back` de docs/11 §4. Ce sont littéralement les défauts n°8 et n°7 de
D-015, réintroduits dans le fichier qui se déclare « transcription NORMATIVE de docs/04 ».
→ **Corrigés**, aux formulations de docs/04.

### Différés, consignés

- **Gabarits de moule non seedés** : `MOLD_SEEDS` déclare 12 gabarits de phase `moule` qui
  ne produisent aucune ligne `PromptTemplate`, et le test fige le total à 57. docs/10 §4
  exige « 57 + somme des gabarits déclarés » mais en fait un critère d'acceptation du
  **lot 3** : l'écart est donc différé, désormais inscrit comme dette dans `PROGRESS.md`.
- **`onDelete: Cascade`** sur `StepState`, `Verdict`, `PromptSnapshot`, `ArtifactTest` :
  non prescrit par docs/04, cohérent avec l'intention (seul `LlmCall` doit survivre), non
  consigné jusqu'ici → **D-020**.
- **Typage db** : `packages/db/src/index.ts` n'exporte pas les 26 types de lignes sous leur
  nom ; les lots suivants passeront par `Prisma.XGetPayload<…>`. Suffisant pour le gate.

---

## (b) Rapport CASSEUR

Méthode : sondes exécutées contre la vraie base, le vrai `docker compose`, le vrai `tar`.
Un balayage systématique de **97 088 `safeParse`** (tous les schémas exportés × 38 entrées
absurdes) a été mené par l'un des agents ; j'ai mené le mien en parallèle, plus faible car
il ne testait que le niveau racine — c'est le balayage **par champ** qui a trouvé les
levées. Correction utile pour la suite : balayer un schéma d'objet en lui passant des
valeurs absurdes comme objet entier ne prouve presque rien.

### CRITIQUE — corrigés

**C-1. `bookforge backup` perdait `assets/` et `exports/` en annonçant « réussi ».**
Un `tar` en échec n'était ni remonté ni journalisé : `if (result.ok) manifest.files[key] = …`.
Et le `tar` en échec n'était pas hypothétique — **sur cette machine il échoue
systématiquement** : celui de Git (premier dans le PATH) lit `-f C:\…\assets.tar` comme une
spécification « hôte:chemin » et tente une connexion réseau (`tar: Cannot connect to C:
resolve failed`). Les couvertures et les EPUB livrés ne sont pas reconstructibles.
→ **Corrigé deux fois** : (i) un `tar` en échec annule la sauvegarde et lève ; (ii) le nom
de l'archive est désormais **relatif**, `tar` tournant dans le répertoire de sauvegarde —
aucun argument ne contient plus de deux-points. `--force-local` aurait corrigé GNU tar mais
est inconnue de bsdtar, celui que Windows fournit dans System32 : elle aurait cassé l'autre
moitié des machines.

**C-2. Une restauration qui échoue en cours DÉTRUISAIT la base.** `psql` était lancé avec
`ON_ERROR_STOP=on` mais **sans `--single-transaction`**, sur un dump pris avec `--clean
--if-exists` : les `DROP TABLE` sont en tête. Un dump tronqué supprimait les tables puis
s'arrêtait, et l'état d'avant restauration n'existait plus nulle part. Reproduit sur base
jetable : sans l'option, `Mold` disparaît ; avec, tout est intact.
→ **Corrigé** : `--single-transaction`. Soit tout est restauré, soit la base est inchangée.

**C-3. Aucun contrôle d'intégrité : un dump vide ou tronqué se « restaurait » avec succès.**
Le manifeste ne portait ni taille ni empreinte, alors que docs/18 §4 exige une vérification
**enregistrée**.
→ **Corrigé** : SHA-256 + taille de chaque fichier inscrits au manifeste et vérifiés avant
toute opération destructrice ; un dump vide est refusé. Le bloc d'empreintes est
**obligatoire** — son absence désactivait sinon toute vérification en silence, et perdre ce
bloc suffisait à faire appliquer un dump corrompu avec `--clean` en tête.

### IMPORTANT — corrigés

- **`safeParse` levait sur `webPublishedAt`** (`z.coerce.date()`) : `TypeError` sur BigInt,
  Symbol et objet sans prototype, `RangeError` sur un grand tableau. Et la coercition
  acceptait l'absurde — `null`, `false`, `0` → **1970-01-01**, `true` → +1 ms, `[2020]` →
  1er janvier 2020. Un formulaire envoyant `null` pour « pas encore publié » enregistrait
  une publication en 1970, et ce champ conditionne l'affichage du paquet web.
  → **Corrigé** : union explicite `Date` | ISO 8601 | date seule. Plus aucune coercition
  ouverte sur `unknown`.
- **ZONE ARGENT : `Infinity` traversait les prix KDP.** `z.number()`, `.positive()` et
  `.min(0)` l'acceptent tous ; `JSON.stringify(Infinity)` vaut `null` : le prix disparaissait
  en base, dans le rapport et dans le kit. C'est la leçon déjà écrite pour `scoreSchema`,
  non appliquée au seul schéma touchant à l'argent — zone TDD obligatoire (CLAUDE.md).
  → **Corrigé** : `.finite()` sur les prix, la géométrie de couverture et les indices de
  lisibilité.
- **`amazonUrlSchema` acceptait n'importe quel domaine préfixé.** `/(^|\.)amazon\.[a-z.]{2,}$/`
  — la classe `[a-z.]` avale les points : `amazon.evil.com` et `www.amazon.fr.phishing.tk`
  passaient. Cette URL devient le **bouton d'achat** de la page produit (docs/15 §2 bis).
  Un test l'entérinait comme « défaut connu ».
  → **Corrigé** : liste close `AMAZON_HOSTS`, `www.` optionnel, HTTPS exigé ; le test est
  inversé et couvre six contrefaçons.
- **Manifeste non validé** : `JSON.parse(...) as BackupManifest` sur une frontière disque,
  dans un dépôt dont la règle est « zod aux frontières ». Un manifeste corrompu donnait
  `SyntaxError` ou `Cannot read properties of undefined (reading 'dump')` — au pire moment
  possible. Et `"dump": "../../evade.sql.gz"` lisait **hors** du répertoire de sauvegarde.
  → **Corrigé** : `backupManifestSchema`, messages explicites, `safeMemberPath`.
- **Restauration croisée non détectée** malgré le commentaire qui promettait l'inverse :
  `manifest.migrations` n'était lu nulle part.
  → **Corrigé** : comparaison au jeu de migrations courant, refus explicite, échappatoire
  `allowSchemaMismatch`.
- **Identifiant de restauration non validé** : `id: "../../ailleurs"` sortait du dossier
  `backups/`. → **Corrigé** (traité comme un identifiant inconnu, avec la liste des
  sauvegardes disponibles).
- **TOCTOU sur `createBackup`** : `existsSync` puis `mkdir({recursive:true})` laissait deux
  sauvegardes simultanées écrire au même endroit et se déclarer toutes deux réussies.
  → **Corrigé** : `mkdir` sans `recursive`, EEXIST = le refus documenté.
- **`listBackups` comptait des répertoires vides** comme des sauvegardes : deux reliquats
  pouvaient expulser deux vraies sauvegardes du quota de rotation.
  → **Corrigé** : sans `manifest.json`, ce n'est pas une sauvegarde.
- **`TEST_DATABASE_URL=""` désactivait 37 tests d'intégration, en vert, en silence** (`??`
  ne retombe que sur `null`/`undefined`), et le motif de skip affiché pouvait être faux.
  → **Corrigé** : `||`, une variable vide vaut absente.
- **La base de test POUVAIT être la base de travail** hors Vitest : `resetTestDatabase`
  exécute un `TRUNCATE … CASCADE` sur les 26 tables. Une faute de frappe dans `.env`
  suffisait à effacer tous les livres.
  → **Corrigé** : double refus — jamais la base de `DATABASE_URL`, et jamais un nom sans
  `test`.
- **`shell: true` sous Windows** mutilait tout chemin (`…\src` → `…src`) et concaténait
  `PGPASSWORD` dans une ligne `cmd.exe` — un mot de passe contenant `&`, `|`, `^` ou `"`
  y injectait une commande. → **Corrigé** : `shell: false`.
- **Le dump pouvait être compressé avant d'être entièrement écrit** : la promesse se
  résolvait sur `close` du processus, pas sur la fermeture du `WriteStream`.
  → **Corrigé** ; le fichier brut n'est effacé qu'après fermeture réelle.
- **Un `beforeAll` en échec faisait passer 7 tests pour « ignorés »** — dont le test maître
  du lot (« restore TESTÉ en CI : c'est le test qui compte »). Un relecteur du gate lisait
  « 7 ignorés » et concluait « pas de base ». → **Corrigé** : socle absent → ignoré ; socle
  présent mais scénario en échec → **rouge**.
- **`restore.sql` en clair abandonné dans la sauvegarde** quand la décompression échouait, et
  faussant la taille affichée. → **Corrigé** : répertoire temporaire hors sauvegarde,
  `try/finally`.
- **`parseBackupId` acceptait des dates impossibles** (`2026-02-31` → 3 mars) et attribuait
  donc une période de rotation fausse. → **Corrigé** : aller-retour vérifié.
- **Rotation par fichiers et non par jours** (voir ci-dessous, traité comme critique par le
  premier Casseur).

**Rotation.** `backupsToPrune` faisait `.slice(7)` sur le **nombre** d'entrées : huit
`bookforge backup` le même jour — le réflexe exact d'un utilisateur prudent, et docs/18 §2
encourage la commande manuelle — purgeaient toute la semaine d'historique, ne laissant que
des sauvegardes prises **après** la corruption qu'on cherchait à annuler. Aggravant : le
niveau était attribué par le calendrier seul (1er du mois, lundi), si bien qu'un utilisateur
ne lançant jamais l'outil un lundi n'avait **jamais** de sauvegarde hebdomadaire.
→ **Corrigé** : rétention par périodes — tous les backups des 7 derniers jours utilisés,
puis un par semaine ISO, puis un par mois. Le niveau ne sert plus qu'à l'affichage.

### Ce qui a résisté (information utile)

- **Le verrou « un seul run actif par livre » tient sous charge réelle** : 20 insertions
  parallèles → exactement 1 réussite, 19 × P2002. Le chemin `UPDATE` est protégé aussi.
- **Aucune pollution de prototype** sur les 97 088 parses.
- **Hors schémas récursifs, aucun `safeParse` ne lève** : la famille d'`isHttpUrl` est
  fermée.
- Traversée de chemin par l'identifiant, `testDatabaseUrl`, rotation par périodes et notes
  au dixième : éprouvés après correctifs, rien cassé.

### Différés, consignés en dette

- **Seed purement additif** : une clé de juge ou de moule retirée du dépôt survit en base
  (le Tribunal ferait tourner un juge obsolète). Sans conséquence au lot 1 où rien n'a
  encore été renommé ; devient réel aux lots 3 et 4 → **D-020**, dette.
- **Bases de test partagées entre processus** : deux `vitest run` simultanés utilisent tous
  deux `VITEST_POOL_ID=1`. Observé pendant cette relecture (un échec de
  `restore.integration` non reproductible seul, pendant que des agents lançaient leurs
  propres suites). Sans effet sur un gate lancé seul → **D-020**, dette.
- **`jsonValueSchema` déborde la pile** vers 3 200 niveaux d'imbrication (`RangeError`).
  Atteignable via un JSON Schema externe ; 3 200 niveaux ne sortent pas d'un LLM par
  accident → dette.
- **`status`/`kind` sont des `String` libres** : `"Running"` (majuscule) échappe à l'index
  unique partiel et donne un run actif invisible du verrou. Un `CHECK` SQL fermerait le trou
  → **D-020**, dette de lot 3.
- Bases `bookforge_test_w<N>` jamais purgées ; `manifest.database` écrit mais jamais comparé ;
  `sourceRefSchema` stocke l'URL brute (tabulation interne non normalisée) ; archive non
  incrémentale (**D-020**).

---

## Verdict

**4 défauts CRITIQUES et 19 IMPORTANTS corrigés avant le commit de lot**, conformément à
docs/17 §5. Le cœur du lot (schéma, migrations, miroirs zod, seeds, verrou de run) est
sorti propre des quatre relectures : la totalité des défauts bloquants était concentrée dans
`backup.ts` et dans l'outillage de test.

Trois d'entre eux partageaient exactement le même vice — **un échec traité comme une
absence** : archivage muet, empreinte manquante valant laissez-passer, extraction ratée
annoncée « non incluse ». C'est la même famille que le défaut qui avait rendu le gate vert
avec 32 tests ignorés (B-001). La règle qui en sort, à appliquer aux lots suivants : _quand
une vérification ne peut pas être faite, ce n'est pas un succès._

Gate après corrections : **VERT** — 580 tests réussis, 1 ignoré (contrôle POSIX non
applicable sous Windows), couverture 90,5 %, 81 s. Sauvegarde et restauration éprouvées
en réel sur cette machine, fichiers compris, y compris le refus d'une sauvegarde corrompue.

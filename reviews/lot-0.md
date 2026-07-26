# Relecture adversariale — Lot 0 (Socle)

Procédure : docs/17 §5. Deux sous-agents indépendants, lancés en fin de lot sur le code
réellement écrit : **(a) Conformité** (relit les docs du lot et liste les exigences non ou
mal implémentées) et **(b) Casseur** (cherche à casser le code et écrit les tests qui
reproduisent ses trouvailles).

Docs du lot : 01 (ADR), 02 (architecture), 03 (stack/prérequis), 16 §3 (gate), 17 §2 et §4,
18 §1 (secrets).

---

## (a) Rapport CONFORMITÉ

### Écarts critiques

**1. Artefacts du lot 1 présents sur disque pendant la relecture du lot 0.**
`packages/db/` (schéma Prisma transcrit de docs/04) était non commité et non déclaré
pendant que le relecteur travaillait, et `scripts/install.sh` testait la présence du
schéma pour lancer `migrate:deploy` puis `seed` — le script aurait donc échoué sur une
étape de seed pas encore écrite.

→ **Corrigé.** (i) Chaque sous-étape d'`install.sh` est désormais conditionnée par le
fichier qu'elle exige réellement (`prisma/schema.prisma` pour les migrations,
`src/seed-cli.ts` pour les seeds), avec un avertissement nommant le lot d'arrivée ;
(ii) l'état d'avancement réel (lot 1 commencé, arrêt demandé par Will à la fin du lot 0)
est consigné dans PROGRESS.md § « Point d'arrêt et reprise » ; (iii) le travail du lot 1
est isolé dans un commit distinct explicitement marqué « en cours ».

### Écarts importants

**2. Ordre des 5 étapes d'`install.sh` non conforme à docs/03 §3.**
Le script faisait `pnpm install` → binaires → docker → migrations → doctor, et ne lançait
jamais `bookforge up` (étape 5 du doc).

→ **Corrigé.** `scripts/install.sh` et son miroir `install.ps1` suivent maintenant
l'ordre littéral du doc : prérequis → docker compose → deps + migrations + seeds →
binaires → doctor puis `bookforge up`. La seule nuance (doctor complet à l'étape 5 plutôt
qu'à l'étape 1, parce qu'il exige `pnpm install`) est consignée en **D-008**.

**3. `secrets/` créé sans permissions restrictives.**
`ensureBaseDirs()` créait `~/BookForge/secrets/` avec l'umask du système (souvent 0755) ;
le doctor ne faisait que constater le problème après coup. Masqué sur la machine de test
parce que le contrôle POSIX est `skip` sous Windows.

→ **Corrigé.** `ensureBaseDirs()` applique `chmodSync(secrets, 0o700)` après création sur
tout système non-Windows (`mode` passé à `mkdirSync` ne suffit pas : il est filtré par
l'umask). Test ajouté.

**4. D-007 affirmait une couverture mesurée par le gate, que le gate ne mesurait pas.**
L'étape vitest du gate ne passait pas `--coverage`.

→ **Corrigé.** L'étape vitest du gate lance `--coverage` ; D-007 précise que seuls les
SEUILS sont différés au lot 10, pas la mesure. PROGRESS.md cite D-001 à D-009.

### Écarts mineurs / dette

**5. Fichier parasite `{}` (0 octet) commité à la racine.** → **Corrigé** (`git rm`),
artefact d'une commande shell mal échappée.

**6. docs/03 §3 étape 4 promet un « téléchargement » pour gs/mmdc/Playwright, seul
epubcheck l'est.** → **Assumé et consigné en D-009** : gs n'a pas de canal npm fiable,
mmdc et Chromium sont ajoutés aux lots où ils servent (5, 6, 8) plutôt que d'imposer
150 Mo de Chromium au lot 0. Le doctor annonce l'absence avec la commande exacte à lancer.

### Conforme (vérifié par le relecteur)

- ADR-5 : seuls `shared` et `cli` peuplés au lot 0, cohérent avec le plan de lots.
- Ports 4780/4781 centralisés dans `constants.ts`, aucune réécriture ailleurs.
- `docker-compose.yml` : postgres 16-alpine, redis 7-alpine, volumes nommés,
  healthchecks, `noeviction` ; décalage de ports justifié (D-006).
- Arborescence `~/BookForge/` exactement celle de docs/02 §4, testée.
- Aucun chemin absolu en dur (règle ESLint active, aucune violation).
- Les 15 vérifications du doctor couvrent tout docs/03 §2 + docs/02 §5, et une exécution
  réelle a été confirmée.
- `pnpm gate` contient toutes les étapes exigées ; les étapes futures sont déclarées avec
  leur lot d'arrivée, jamais omises. Gate vert constaté par le relecteur (14,6 s, 79 tests).
- TS strict + options renforcées, ESM, zéro `any` dans `packages/**`.
- docs/18 §1 : aucun secret en dur, filtre de rédaction du logger couvrant clés OpenAI /
  Anthropic / Bearer / motifs `password|token|secret`, jeton Claude jamais lu ni stocké.
- `CLAUDE.md` racine identique mot pour mot à docs/17 §2.
- Les 79 tests sont comportementaux, pas décoratifs.

---

## (b) Rapport CASSEUR

L'agent Casseur n'a pas rendu son rapport de synthèse avant l'arrêt demandé par Will,
mais il avait déposé dans l'arbre **9 tests rouges** exposant autant de défauts réels.
Tous ont été traités. Aucun test n'a été désactivé ni assoupli (interdiction de docs/17 §2).

### CRITIQUE — fuites du filtre de rédaction des secrets (docs/18 §1)

Trois trous dans `redactSecrets`/`redactValue` laissaient un secret atteindre les logs :

1. **Au-delà de 6 niveaux d'imbrication**, la valeur était recopiée telle quelle
   (`if (depth > 6) return value`) — un secret enfoui plus profond passait en clair.
2. **Un secret utilisé comme NOM de propriété** n'était jamais inspecté (seules les
   valeurs l'étaient).
3. **Un secret séparé de sa clé par un saut de ligne** (`"api_key":\n  "…"`, c'est-à-dire
   tout JSON indenté dans un message d'erreur) échappait au motif.

→ **Corrigé** : la limite de profondeur est remplacée par un budget de nœuds qui
**tronque** au lieu de recopier (jamais de valeur non inspectée), les cycles sont
détectés via `WeakSet`, les clés d'objets sont rédigées comme les valeurs, et le motif
clé/valeur accepte espaces et sauts de ligne. `passwd` et `authorization` ajoutés.

### CRITIQUE — faux « GATE VERT »

`pnpm gate <étape inconnue>` (faute de frappe, étape renommée) n'exécutait aucune étape
et annonçait **GATE VERT** : zéro étape exécutée était comptée comme zéro étape en échec.
Le pire faux positif possible pour un gate qualité.

→ **Corrigé** (`scripts/gate.mjs`) : une étape inconnue sort en code 2 avec la liste des
étapes valides ; si toutes les étapes sont indisponibles, sortie 1 (« le gate n'a rien
vérifié, il n'est pas vert »). Test conservé : `tests/gate.test.ts`.

### CRITIQUE — collision de casse sur NTFS/APFS

`bookAssets("LIVRE1")` et `bookAssets("livre1")` étaient deux chemins logiques distincts
mais **un seul répertoire réel** sous Windows et macOS : deux livres écrivant leurs
artefacts au même endroit, le second écrasant le premier en silence.

→ **Corrigé** : `assertCaseSafeSegment` refuse les majuscules dans les segments de
répertoire de données (livre, édition). Contrainte sans coût réel — `cuid()` ne produit
que des minuscules et les libellés d'édition sont des numéros de version.

### IMPORTANT — le doctor plantait si une sonde levait

Une sonde qui lève (DNS mort, permission refusée, binaire qui plante) faisait échouer
`runDoctor` en entier : aucun tableau affiché, précisément quand la machine va mal.

→ **Corrigé** : chaque vérification est enveloppée ; une exception devient une ligne
`ÉCHEC` portant son message, et le tableau s'affiche toujours.

### IMPORTANT — `execCommand` rejetait au lieu de renvoyer un `ExecResult`

Depuis le correctif de sécurité de Node, `spawn` d'un `.cmd` sans shell lève **EINVAL de
façon synchrone** : l'événement `error` n'arrive jamais, la promesse rejetait, et
l'appelant (doctor, gate) plantait au lieu d'obtenir un résultat.

→ **Corrigé** : `spawn` est enveloppé dans un `try/catch` qui déclenche le repli Windows
par shell, ou renvoie un `ExecResult` en échec. `execCommand` ne rejette plus jamais.

### IMPORTANT — expansion `%VAR%` par cmd.exe

`quoteForShell` entourait les arguments de guillemets doubles, mais cmd.exe développe
`%VAR%` **même entre guillemets**, et aucun échappement fiable n'existe hors fichier
batch : un argument contenant `%DATABASE_URL%` aurait injecté la valeur réelle dans un
binaire tiers.

→ **Corrigé** : sous Windows, tout argument contenant `%` fait échouer l'appel avec un
message explicite (`hasWindowsExpansion`). Aucun appel de BookForge n'en passe — tous les
arguments sont des constantes du code ; le garde-fou protège les évolutions futures.

### IMPORTANT — configuration corrompue acceptée en silence

1. Un `config.json` contenant `null` (JSON valide, dépourvu de sens) était converti en
   configuration par défaut : un fichier corrompu passait pour un fichier absent.
2. Un champ inconnu **imbriqué** (typo dans `defaults`, `limits`, `llm`, `backups`) était
   silencieusement supprimé — seule la racine était `strict()`.

→ **Corrigé** : plus de `raw ?? {}` (seul un fichier absent ou vide vaut « défauts »), et
les quatre objets imbriqués sont `strict()`.

### IMPORTANT — `BOOKFORGE_HOME` pointant vers un fichier

`ensureBaseDirs()` laissait remonter un `ENOTDIR` brut de Node, illisible.

→ **Corrigé** : traduit en `BookForgeError("CONFIG_INVALID")` nommant le répertoire, le
code système et la variable à corriger.

### IMPORTANT — `getRuntime()` : configuration et chemins désaccordés

Quand `config.dataRoot` redirigeait la racine, `paths.configFile` désignait le
`config.json` de la NOUVELLE racine, mais la configuration effective venait de l'ANCIEN
fichier : Will aurait modifié un fichier sans effet.

→ **Corrigé** : amorçage en deux temps documenté — le premier fichier ne répond qu'à
« où est la racine ? », puis c'est le `config.json` de la racine finale qui gouverne.
Redirection suivie une seule fois (aucune chaîne, donc aucune boucle).

### IMPORTANT — `execCommand` pouvait rester suspendu sur POSIX

Signalé par le Casseur comme **risque résiduel non vérifiable** depuis Windows : au délai
dépassé, le code envoyait `SIGTERM` puis attendait `close`. Sur POSIX, un processus peut
ignorer `SIGTERM` — `close` n'arrive jamais et la promesse ne se résout pas : doctor et
gate se figeraient indéfiniment.

→ **Corrigé** : escalade `SIGTERM` → sursis de 2 s → `SIGKILL`, avec résolution forcée du
résultat (`timedOut: true`) même si l'enfant refuse de mourir. Test ajouté.

### Tentatives de cassage infructueuses (information utile)

Le Casseur a activement essayé, sans trouver de défaut :

- **Noms Windows réservés** (`CON`, `NUL`, `PRN`, `COM1`) et segments finissant par un
  point ou une espace : Node moderne les gère correctement sous Windows.
- **Injection de commande** via `&`, `|`, guillemets doublés dans le repli shell :
  cmd.exe ne les interprète pas à l'intérieur des guillemets construits par
  `quoteForShell`. Seule l'expansion `%VAR%` était exploitable (corrigée ci-dessus).
- **`serviceEndpoint`** avec hôte IPv6 (`[::1]`) et port hors bornes : comportement
  correct, le `catch` existant retombe proprement sur le port du docker-compose.
- **`dataRoot` composé uniquement d'espaces** : accepté par zod (`min(1)` compte la
  longueur brute) mais neutralisé par le `.trim()` de `resolveDataRoot` — défense correcte.
- **`wordCount` NaN / Infinity / flottant** : déjà rejetés par `z.number().int()`.

### Périmètre non atteint

Le Casseur n'a pas couvert `up.ts`, `render.ts`, `repo.ts` ni `install-tools.mjs`. Ces
fichiers ont leurs propres tests (écrits avec le lot), mais n'ont pas subi de passe
adversariale. À faire couvrir lors de l'audit final du lot 10 (docs/17 §4).

---

## Verdict de la relecture

**Lot 0 clos.** 16 écarts trouvés au total (6 conformité + 10 cassage), **14 corrigés**,
2 assumés et consignés (D-008, D-009). Après corrections :
`pnpm gate` **VERT** — 0 erreur ESLint, typage propre, 106 tests verts (1 ignoré :
contrôle POSIX non applicable sous Windows). Aucun test désactivé ni assoupli pour passer
le gate. Les tests du Casseur restent en place comme tests de non-régression.

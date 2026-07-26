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

**Lot 1 — Données : commencé, non terminé** (commit séparé, explicitement marqué
« en cours »). Ce qui existe déjà et fonctionne :

- `packages/db/prisma/schema.prisma` : transcription complète et validée de docs/04
  (34 modèles, relations inverses, horodatages, suppression douce, index de docs/04 §5).
- Deux migrations **appliquées** à la base locale :
  `20260726230000_init` et `20260726231000_run_actif_unique_par_livre` (l'index unique
  partiel « un seul run actif par livre » exigé par docs/04 §3, en SQL brut commenté).
- `packages/db/package.json` : scripts `generate`, `migrate:dev|deploy|reset`, `seed`,
  `studio`, `validate` — tous passant par `scripts/with-env.ts` pour que `DATABASE_URL`
  ait une source unique (le `.env` racine).
- `packages/shared/src/env.ts` : chargeur `.env` maison, testé (13 tests).
- `packages/shared/src/schemas/` : amorcé — `common.ts` (langues, notes, curseurs,
  publics, clés de moules, phases de prompts, sources) et `persona.ts` (`StyleGuide`,
  `SampleTexts`, `NarrationMechanics`).

**Reste à faire pour finir le lot 1** (gate : « migrate+seed rejouables ; test restore ;
typage db exporté ») :

1. Terminer les schémas zod miroirs de TOUS les champs `Json` de docs/04 :
   `MoldConfig`, `JudgeRubric`, `Sliders`, `IdentityCard`, `BookBible`, `ChapterBrief`,
   `QualityReport`, `KdpKit`, `RunScope`, `CostTokens`, `ArtifactRef`,
   `PromptSnapshotContent`, `Charges` (verdicts), `CoverLayers`, `TestedModels`,
   `ChecksLog`, `CommandPayload`, `AppEventData`, `FactUsedIn`, `SharedBible`.
2. Écrire le **test de croisement** exigé par docs/16 §2 : parcourir `schema.prisma`,
   lister tous les champs `Json`, et échouer si l'un n'a pas de schéma zod enregistré —
   c'est ce qui empêche « un champ ajouté en base sans son schéma zod ».
3. `packages/db/src/` : `index.ts` (client Prisma singleton + types exportés),
   `seed.ts` + `seed-cli.ts` (seeds **idempotents** : 9 moules, 44 `JudgeDefinition`
   (22 juges × 2 langues), 3 profils de narration, 1 persona d'exemple, gabarits vides
   des 57 prompts — cf. docs/03 §3), `testing.ts` (base de test + réinitialisation),
   `backup.ts` (dump pg + archive incrémentale de `assets/`/`exports/`, rotation
   7/4/6 — docs/18 §2).
4. Commandes CLI `bookforge backup` et `bookforge restore <date>` (déjà annoncées comme
   « arrive au lot 1 » par `bookforge help`), avec le **test de restauration** exigé par
   docs/16 §1 et docs/18 §2.
5. Remplacer les sondes TCP du doctor pour Postgres/Redis par de vraies requêtes
   (`SELECT 1` / `PING`) maintenant que `packages/db` existe.
6. `pnpm gate` vert, relecture adversariale à deux agents, commit `lot-1: …`.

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

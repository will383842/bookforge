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

**Décisions** : D-001 à D-006 (voir DECISIONS.md).

**Dette laissée**

- Sonde Postgres/Redis du doctor = connexion TCP. À remplacer par une vraie requête
  (`SELECT 1` / `PING`) au lot 1, quand `packages/db` existera.
- Playwright (Chromium) pas encore installé : nécessaire au lot 6 (PDF print) et au
  lot 8 (e2e). Le doctor l'annonce en avertissement.
- Seuils de couverture (docs/16 §2 : 80 % `packages/*`, 100 % sur machine à états,
  parseur pivot, linter de prompts, calculs KDP) : mesurés mais non bloquants tant que
  les fichiers concernés n'existent pas ; le gate de couverture est une exigence du
  lot 10, où il sera armé.

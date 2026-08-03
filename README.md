# BookForge

Outil **local** et mono-utilisateur de production de livres. On donne un titre et
quelques options ; BookForge écrit le livre complet, le fait juger, le traduit en
anglais natif, le fabrique dans tous les formats et gère les éditions suivantes.

La génération passe par l'**abonnement Claude Max** (Agent SDK), pas par des crédits API.

## Le dossier d'implémentation

Tout est dans [`docs/`](docs/) — 21 documents, `00` → `99`. Ce sont des **contrats
d'implémentation** : le code s'y conforme, les tests le vérifient.

- [`docs/00-INDEX-ET-MODE-D-EMPLOI.md`](docs/00-INDEX-ET-MODE-D-EMPLOI.md) — la carte
- [`docs/17-PLAYBOOK-AUTOPILOT.md`](docs/17-PLAYBOOK-AUTOPILOT.md) — **le point d'entrée du codage** : 11 lots ordonnés, gates exécutables
- [`CLAUDE.md`](CLAUDE.md) — les règles de codage autonome
- [`PROGRESS.md`](PROGRESS.md) — journal de bord, un bloc par lot
- [`DECISIONS.md`](DECISIONS.md) — les écarts assumés

## État

| Lot    | Sujet                                                                             | État         |
| ------ | --------------------------------------------------------------------------------- | ------------ |
| 0      | Socle (monorepo, doctor, gate)                                                    | **clos**     |
| 1      | Base de données (Prisma, zod, seeds)                                              | **en cours** |
| 2 → 10 | LLM, pipeline, Tribunal, visuels, fabrication, EN, studio, éditions, durcissement | à venir      |

Le détail du reste-à-faire du lot 1 est en fin de [`PROGRESS.md`](PROGRESS.md).

## Prérequis machine

Node ≥ 20, pnpm ≥ 9, Docker Desktop, Java ≥ 11 (epubcheck), ~10 Go libres, ports
**5433** et **6380** libres, et **Claude Code connecté au compte Max** (`claude login`) —
la passerelle LLM réutilise cette authentification. Détail : [`docs/03`](docs/03-STACK-ET-PREREQUIS.md).

## Démarrage

```bash
cp .env.example .env
pnpm install
node scripts/install-tools.mjs        # epubcheck
docker compose up -d --wait           # postgres:5433 + redis:6380
pnpm prisma migrate deploy && pnpm prisma db seed
pnpm bookforge doctor                 # doit afficher PRÊT
pnpm gate                             # doit être VERT
```

Aucun secret ne vit dans ce dépôt : ils sont dans `~/BookForge/secrets/`
(voir [`docs/18`](docs/18-SECURITE-SAUVEGARDES-OBSERVABILITE.md)).

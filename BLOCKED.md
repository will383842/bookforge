# BLOCKED.md — blocages réels de l'autopilot

Un bloc par blocage. Un blocage n'est inscrit ici que s'il empêche RÉELLEMENT une exigence
d'un gate, et seulement après tentatives sincères de contournement. Chaque bloc dit ce qui
est bloqué, ce qui ne l'est pas, et la manœuvre exacte qui le lève.

---

## B-001 — LEVÉ le 2026-08-04 — la machine n'avait ni Docker, ni WSL, ni JRE

**Statut : RÉSOLU.** Conservé ici comme trace, parce que ce blocage a masqué trois défauts
réels pendant tout le temps où il a duré (voir « Ce que le blocage cachait »).

### Ce qu'était le blocage (2026-08-03)

Le chantier avait été repris sur une machine (`C:\Users\Jullin\…`) dépourvue de Docker
Desktop, de WSL 2, de JRE et de runtime Visual C++, **sans droits administrateur**. Aucune
base PostgreSQL ne pouvait tourner : `prisma migrate deploy` était inexécutable, les tests
d'intégration de `packages/db` se déclaraient IGNORÉS, `bookforge doctor` rendait NON PRÊT,
et le lot 3 (Redis/BullMQ) était annoncé comme le mur réel.

Quatre contournements avaient été tentés et écartés, dont deux **volontairement** et à
raison : base Postgres distante (viole ADR-1 et docs/01 §2 — le manuscrit d'un livre en
préparation n'a rien à faire chez un tiers) et bascule vers SQLite (le schéma dépend d'un
index unique partiel en SQL brut ; changer de moteur pour faire passer un gate, c'est
tester autre chose que ce qui tournera).

### Comment il a été levé (2026-08-04, machine `D:\Projets\Bookforge`)

Le chantier a de nouveau changé de machine. Sur celle-ci, l'inventaire est différent —
c'est ce que l'audit a établi avant toute autre chose, plutôt que de faire confiance au
journal :

| Outil          | État constaté                                  | Manœuvre                                                                             |
| -------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| Node.js 22.21  | présent (`C:\Program Files\nodejs`)            | aucune                                                                               |
| pnpm           | absent ; `corepack enable` refusé (EPERM)      | `npm i -g pnpm@10.33.4` (préfixe user)                                               |
| Docker Desktop | **installé**, démon arrêté                     | démarré                                                                              |
| WSL 2          | **installé** (`docker-desktop`, arrêté)        | démarré par Docker Desktop                                                           |
| JRE            | absent ; winget sans installeur `--scope user` | **Temurin 21 JRE portable** extrait dans `~\.local\java`, ajouté au PATH utilisateur |

Aucun droit administrateur n'a été nécessaire. `corepack enable` échoue en EPERM parce
qu'il veut écrire dans `C:\Program Files\nodejs` ; `npm i -g` vise
`%APPDATA%\npm`, qui appartient à l'utilisateur. Même logique pour Java : le MSI Temurin
n'existe qu'en portée machine, l'archive `.zip` officielle d'Adoptium ne demande rien.

**État vérifié après la manœuvre** : les 3 migrations appliquées (dont
`20260803180000_edition_retour_publication`, écrite le 2026-08-03 et **jamais exécutée
jusqu'ici**), seeds passés deux fois avec des comptes identiques (9 / 44 / 3 / 1 / 57,
recomptés en SQL), `bookforge doctor` **PRÊT**, `pnpm gate` **VERT** avec les tests
d'intégration réellement exécutés, `bookforge backup` puis `restore` éprouvés sur la vraie
base (44 définitions de juges détruites, puis rendues).

### Ce que le blocage cachait — la leçon

Tant que la base était injoignable, **32 tests d'intégration se déclaraient « ignorés » et
le gate était vert**. Le dispositif de `skipIf` était honnête dans son intention, mais il a
rendu invisibles trois défauts que la première exécution réelle a fait tomber d'un coup :

1. `testing.ts` cherchait le CLI Prisma dans `<repo>/node_modules/prisma/…`, chemin qui
   **n'existe pas** avec l'arborescence isolée de pnpm. Les tests ne s'ignoraient donc pas
   faute de base, mais faute de chemin — et le `stdio: "ignore"` interdisait de le voir.
2. `vitest.config.ts` promettait « un seul fork » pour éviter les collisions ; `pool:
"forks"` n'a jamais voulu dire cela. Les trois fichiers d'intégration se truncataient
   mutuellement la base.
3. `sourceRefSchema` **levait** une `TypeError` au lieu de renvoyer `success:false` sur une
   URL malformée — un `safeParse` qui n'est pas sûr.

**Règle qui en découle, à appliquer aux lots suivants** : un test qui s'ignore doit dire
POURQUOI avec la sortie d'erreur complète, et le nombre d'ignorés doit être regardé à
chaque gate. Un gate vert avec 33 ignorés n'est pas un gate vert.

### Reste à installer (aucun n'est bloquant aujourd'hui)

- **Playwright/Chromium** — nécessaire au lot 6 (PDF print) et au lot 8 (e2e).
  `pnpm add -Dw playwright && pnpm exec playwright install chromium`.
- **gs** (Ghostscript) et **mmdc** (Mermaid CLI) — optionnels, dégradent docs/13 et
  docs/11 ; à installer au lot 5.

Le doctor les annonce en avertissement, verdict PRÊT.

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

> **Mise à jour du 2026-08-06.** Chromium est installé depuis le lot 6 (le PDF print et
> l'e2e en dépendent, et les deux tournent). **mmdc n'est plus requis du tout** : D-028 §1
> a supprimé cette dépendance et le doctor a cessé de la vérifier — les schémas Mermaid
> passent par le même Chromium que Chart.js. Ghostscript reste absent et reste optionnel :
> le post-traitement du PDF est déclaré « NON EXÉCUTÉ », l'intérieur reste conforme
> (`docs/DETTE.md`, DT-23).

---

## B-002 — OUVERT le 2026-08-06 — quatre points que le lot 10 ne peut pas clore seul

**Statut : OUVERT, non bloquant pour un gate.** Ce bloc ne consigne pas un mur technique : il
consigne les quatre points où l'autopilot doit **rendre la main**, parce qu'aucune quantité de
code ne les remplace. Ils sont inscrits ici plutôt que dans `docs/DETTE.md` parce qu'ils
n'attendent pas une correction mais une **personne**, et que docs/17 §6 est précisément le
moment de les lui remettre.

Aucun ne bloque le gate du lot 10 (`pnpm gate` < 10 min, couverture aux seuils, audit §5) :
tous relèvent de la séquence post-lot 10 de docs/17 §6 et de docs/19 §4.

### 1. ~~`bookforge smoke --real` n'a jamais été exécuté~~ — LEVÉ le 2026-08-08

**Exécuté, et concluant.** Le SDK `@anthropic-ai/claude-agent-sdk` est installé, la session du CLI `claude` est réutilisée sans clé ni facturation à l'appel (ADR-2), `claude-sonnet-5` répond, et la sortie structurée est conforme au schéma du premier coup.

L'appel a révélé un défaut qu'aucun test ne pouvait voir : ADR-7 n'était pas implémentée en production — `createPrismaJournal` n'était appelé par personne, et le premier appel réel du projet n'a laissé aucune trace. Corrigé et revérifié sur un second appel réel (D-046).

Ce qui reste de ce point : le mode réel n'a jamais fabriqué de LIVRE. `calibrate` et le pilote de 8 000 mots (docs/17 §6) sont devant.

Le chemin ADR-2 n'est prouvé par **aucun appel réel**. Il ne peut pas l'être en CI : l'appel
consomme le quota de l'abonnement, et docs/16 §1 le classe explicitement « hors CI, lancé
volontairement ».

Ce que cette absence a déjà coûté est documenté : la déclaration de types du SDK est écrite par
le projet lui-même, elle a donc **validé une lecture erronée** du SDK (`message.text` au lieu de
`message.result`) que rien ne pouvait contredire (D-021 §1). Un mock ne prouve jamais l'existence
d'un champ.

**Manœuvre** : `pnpm bookforge smoke --real`, une fois, avant de s'appuyer sur ce chemin. C'est le
point 1 de docs/17 §6.

### 2. Le corpus d'étalonnage attend des textes notés par un humain

`bookforge calibrate` mesure l'écart entre les juges et vous. Il ne peut mesurer que ce qu'un
humain a noté. `packages/cli/calibration/` ne contient aujourd'hui que deux exemples français de
démonstration ; **il n'existe aucun texte anglais**, alors que `calibrate --lang en` est câblé et
filtre par langue (D-031 §10).

Conséquence directe : les seuils des juges, français comme anglais, sont ceux des seeds. docs/19
R8 dit qu'ils doivent être « calés PENDANT `calibrate`, pas inventés » — ils sont encore inventés.

**Manœuvre** : fournir des extraits de vos livres exemples, notés, dans les deux langues. C'est le
point 2 de docs/17 §6, et ce n'est pas du code.

### 3. La durée et la consommation réelles d'un livre ne sont mesurées par rien

docs/19 §2 les classe parmi les trois choses **non garanties avant mesure**. Le modèle de coût
affiché par le wizard est une estimation qu'aucune exécution réelle n'a corrigée. Les seuls
chiffres mesurés à ce jour (6 %, 1,4 %, 2,5 %, 3,0 %) sont des **proportions** relevées en mode
mock : ils disent quelle part du travail une mise à jour refait, jamais combien de fenêtres de
quota un livre coûte.

**Manœuvre** : le livre pilote court (~8 000 mots) de docs/17 §6 point 3, puis ajustement du
modèle de coût.

### 4. Une décision de droits appartient à Will, pas à l'outil

Annexe 99 D.2 veut que les meilleurs comparables du marché (issus de S3) servent de référence au
jugement comparatif. Aujourd'hui il se limite aux `sampleTexts` du persona. Utiliser des extraits
d'ouvrages du marché n'est **pas autorisé par défaut** : c'est une décision juridique, pas un
arbitrage d'implémentation (D-027).

**Manœuvre** : trancher avant toute production en série. `docs/DETTE.md` DT-59.

---

**Ce qui n'est PAS un blocage, et qu'on ne veut pas voir remonter ici** : les manques du produit,
qui ont leur registre daté et vérifié dans `docs/DETTE.md`. Un manque documenté n'est pas un
blocage — il devient un blocage le jour où il empêche une exigence de gate, et ce jour-là il
mérite son propre bloc.

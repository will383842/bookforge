# REPRENDRE : BookForge, livres clairs et captivants

- **Objectif** : qu'un livre se comprenne à toute page ouverte, dès 12 ans, et donne envie de continuer.
- **Plan** : `docs/chantiers/2026-12-19/` : `CORRECTIONS.md` l'emporte, puis `PLAN.md`, puis `CHANGEMENTS.md`.
- **Consignes de codage** : `docs/chantiers/2026-12-19/CONSIGNES-VAGUE-1.md`, `-2` à `-6`, et `CONSIGNES-ECRANS.md`.
- **Avancement** : `avancement/fiches.json`, puis `node avancement/generer.mjs`.
- **Mode** : codage en routines cloud Sonnet (forfait Max). Écriture des livres par les crédits API, compte A, puis B, puis C, bascule automatique.
- **Branche de base** : `lot-1-clarte`. Une PR par tâche vers cette branche.

## État au 20/12/2026, 2 h 55

- **Ordre de Will (19/12) : autopilot de bout en bout, sans s'arrêter**, décisions selon les recommandations, tout tester aussi par l'interface, maximum dans le cloud. Maquette et quatre schémas tenus pour validés.
- Fusionnées : #1 à #45, #47, #49, #50. Dernier contrôle complet VERT de la base : `74118956`.
- #48 (3.1, D-184) : relue, bonne ; fusion dès que le complet 50565707667 est vert, puis refaire `claude/livre-yml-vers-main`.
- #52 (3.3-c, D-189) : relue, mais complet ROUGE : `brouillon.ts` (navigateur) importe `LIMITES_LANCER` depuis la racine de `@bookforge/shared`, qui tire `node:fs`. Correctif : entrée d’export dédiée aux limites, puis complet vert et fusion.
- #46 (3.8k, D-178) : complet 50565936431 à lire. **Fusion retenue jusqu'à celle de 3.3-b.**
- #51 (4a.4-B, D-187) : 11 points corrigés (`53e8bd27`), relecture Opus ciblée et complet 50567317577 en cours.
- #53 (5.3-A, D-192), #54 (5.5-A2, D-191), #55 (6.6-A, D-193) : corrigées, vérification ciblée et contrôles complets en cours.
- #56 (5.5-A1, D-190) : refusée par Opus, en correction (`trig_01TgRXWhHSWogakm6oyM6oyP`), puis vérification Opus.
- 3.2-b (D-194) : routine `trig_019bA2sTRy5fHVcZ9hGT94SM`, branche `claude/tache-3-2b-sauvegarde-auto`. Ensuite 3.3-b, puis #46, puis 6.9.
- 6.10 (D-188) : code livré sur `claude/tache-6-10-estimation-pages` (`4aac0033`), relecture Sonnet et complet 50566267598 en cours, PR pas encore ouverte.
- Arbitrages des PR : `docs/chantiers/2026-12-19/CORRECTIONS-PR.md`.
- Numéros de décision : suivante libre D-195.
- Piège de fusion : pour #18, #21, #22, #23, « garder la version de `lot-1-clarte` » peut effacer un vrai apport dans un fichier venu de 2.1. Avant de fusionner, comparer `git diff 2d5a6ed0...<branche d'avant>` fichier par fichier.
- Ensuite : `CONSIGNES-VAGUE-5.md` (3.1, 3.2-b, 3.3-b), puis `CONSIGNES-VAGUE-6.md` (temps 1 à 5), `CONSIGNES-FORMATS.md` (6.9 après 3.3-b, 6.10 après 6.8 et 3.5-b), `CONSIGNES-FIN-DE-LIVRE.md` (parties B, en série).
- À décider en route : protéger `main` et créer l'environnement GitHub `livres` limité à `main` AVANT d'y poser une clé ; petite PR de `livre.yml` vers `main` ; livre fini accepté sans rapport de qualité (`commands.ts`).
- #13 est fusionnée. Sur le PC, sans livre en cours : arrêter worker et console, puis `pnpm bookforge up`.
- Avant tout livre lancé sur ce PC : relancer le seed.

## Décisions de Will

- Il donne le titre ; l'outil ne le change jamais.
- Style choisi au lancement : « Williams Jullin » ou inspiré d'un livre, jamais cité.
- Trois accords : sommaire, début du livre, livre fini.
- Image de couverture créée par Will dans ChatGPT, à la fin, fond blanc.
- Dépôt privé, sans serveur.
- Console existante `apps/studio` gardée et simplifiée, menu à gauche ; bouton Axion-IA.com par livre, éteint par défaut. Maquette : `docs/chantiers/2026-12-19/maquette/ecran.html`.
- Langues : à la demande, une fois le livre français terminé ; traduction « vraiment exceptionnelle, de type natif », qui comprend tout le contexte. Conception : `docs/chantiers/2026-12-19/LANGUES.md`.
- Console bien complète, pas seulement simplifiée.
- Nom d'auteur au choix pour chaque livre ; biographie saisie et modifiable dans la console, page « Auteurs ».
- Comptes API A, B, puis C pour les livres : la note « C réservé » du journal ne concerne pas BookForge.

## Pièges

- Ne jamais relancer ni modifier « Le Second » actuel.
- Docker fait tomber la mémoire du PC : tests complets sur GitHub.
- Un seul codeur à la fois sur `context.ts`, `execute.ts`, `commands.ts`, `plan.ts`, `book.ts`.
- Pas de protection de branche ici : `gh pr merge --auto` fusionne TOUT DE SUITE, sans attendre les contrôles. Attendre le vert, puis `gh pr merge N --squash --match-head-commit <sha>`.
- Compte API A vide le 19/12/2026.

## Attendu de Will

- Avant l'essai 1.7 : accord pour mettre des extraits du « Second » et une clé API dans le dépôt privé.

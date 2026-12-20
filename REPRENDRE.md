# REPRENDRE : BookForge, livres clairs et captivants

- **Objectif** : qu'un livre se comprenne à toute page ouverte, dès 12 ans, et donne envie de continuer.
- **Plan** : `docs/chantiers/2026-12-19/` : `CORRECTIONS.md` l'emporte, puis `PLAN.md`, puis `CHANGEMENTS.md`.
- **Consignes de codage** : `docs/chantiers/2026-12-19/CONSIGNES-VAGUE-1.md`, `-2` à `-6`, et `CONSIGNES-ECRANS.md`.
- **Avancement** : `avancement/fiches.json`, puis `node avancement/generer.mjs`.
- **Mode** : codage en routines cloud Sonnet (forfait Max). Écriture des livres par les crédits API, compte A, puis B, puis C, bascule automatique.
- **Branche de base** : `lot-1-clarte`. Une PR par tâche vers cette branche.

## État au 20/12/2026, 12 h 00 UTC (PAUSE propre)

- **Pilote : session « Suite du projet bookforge » (MSI).** Fusion : `cd .../s/242583730398/scratchpad/bf-fix && git fetch -q && git checkout -q --detach; timeout 116 bash ../fusion.sh <PR> <branche> <sha> <D-xxx>`. Contrôle complet : `gh workflow run gate.yml -R will383842/bookforge --ref <branche>` (un push n'en lance pas). Prettier : `node /c/Users/willi/BookForge/node_modules/prettier/bin/prettier.cjs`.
- **Fusionnées ce matin** : #61 (D-205), #69 4a.2-B (7d9de57a, D-206), #68 3.3-b b1 (57be644a, D-207). **Prochaine décision libre : D-208.**
- **En cours** :
  - #70 4a.1-B (marque, nom d'auteur, titre), branche `claude/tache-4a-1b-marque`. Relecture Sonnet fuites : OUI. Relecture Opus : NON (schéma `homonymes` strict fait échouer S3, étape chère). Correctif en routine `trig_014NU2q51Qb2Skn8nnMQ1qkt`, session `cse_01Qdj3f7fgbxQgixBurVApBz` (homonymes souple, titre borné dans S3, checkQr selon placeMarque, juges avec nomAuteurAffiche, limites connues). **Prochaine commande** : vérifier `git log origin/claude/tache-4a-1b-marque`, prettier --check des fichiers, dispatch gate, vérif ciblée du correctif, puis `fusion.sh 70 claude/tache-4a-1b-marque <sha> D-208`.
- **Ensuite** : 3.3-b b2 puis b3 (complément D-203 en fin de `CONSIGNES-VAGUE-5.md`), 4a.5, 4b.1-B, 5.3-B, 5.4-B (pièges § 13 de `CONSIGNES-VAGUE-8.md`) ; 6.9 et #46 maintenant débloqués par b1 (vérifier si b2/b3 sont requis avant). Puis vague 7 B, fin de livre B, Playwright, livre simulé. #67 provisoire. `claude/livre-yml-vers-main` à rafraîchir.
- **Pièges** : après avoir fusionné `lot-1-clarte` dans une branche, lancer prettier --check sur DECISIONS.md et PROGRESS.md (deux contrôles rouges ce matin pour une ligne vide). Les routines ne préviennent pas : vérifier `list_runs` au moins toutes les 30 min. Mémoire du PC basse (~1,9 Go) : peu d'agents locaux.

- **Dépôt PUBLIC depuis le 20/12, 08:37 UTC (D-204)** : quota de minutes privées épuisé. Plus jamais de clé, d'extrait de livre ni de donnée personnelle dans le dépôt. Contrôles relancés sur #56, #61, #63, #64, #46.

- **Ordre de Will (19/12) : autopilot de bout en bout, sans s'arrêter**, décisions selon les recommandations, tout tester aussi par l'interface, maximum dans le cloud. Maquette et quatre schémas tenus pour validés.
- Fusionnées : #1 à #45, #47 à #60, #62 à #66 (#56, #63, #64 le 20/12 vers 9 h 50, relectures Opus OUI, contrôles verts).
- #61 (6.2-B2) : FUSIONNÉE le 20/12 (fe926ec8, D-205). Conflit de test résolu, faux Prisma en mémoire complété (table asset).
- #67 (contrôle en routine) : passage provisoire, 5 704 tests réussis, 8 échecs dus à Docker absent du conteneur ; seuil d'étapes corrigé (`228c363`). Ce n'est pas un contrôle vert, il n'autorise aucune fusion.
- 3.3-b b1 lancée : `trig_014EtaDiESo8PbD3RXkKoXFc`, session `cse_01Qdj3f65wonXb9w2Jn4n6HR`, branche `claude/tache-3-3b-lancement` depuis lot-1-clarte (#63 fusionnée). Ensuite b2 et b3 partent de b1.
- Ensuite : 3.3-b, puis #46 (complet vert, retenue jusqu'à 3.3-b), puis 6.9 ; 4a.2-B, 4a.1-B, 4a.5 ; puis 4b.1-B, 5.3-B, 5.4-B (pièges au § 13 de `CONSIGNES-VAGUE-8.md`).
- `claude/livre-yml-vers-main` est à rafraîchir après 3.2-b et 3.3-b.
- Arbitrages des PR : `docs/chantiers/2026-12-19/CORRECTIONS-PR.md`.
- Numéros de décision : suivante libre D-205.
- **Compte Claude changé le 20/12 vers 8 h (compte « AXION »)** : les anciennes routines ne sont plus visibles. Environnement cloud valable : `env_013kWJpxbAiaR5sdVHL57eaB`. Reprises lancées à 8 h 30 : #63 finitions `trig_01SgqmMCCeVfCSa9YRjsgrK1`, #56 neuvième passage `trig_01Fm5U9gHNL6U6sSTuB9Bt6w`, #64 quatrième passage `trig_0179hVo362w6W9nLQX4rSXRV` (Sonnet, cron éteint).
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
- Dépôt PUBLIC (D-204), sans serveur.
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

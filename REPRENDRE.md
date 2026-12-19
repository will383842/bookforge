# REPRENDRE : BookForge, livres clairs et captivants

- **Objectif** : qu'un livre se comprenne à toute page ouverte, dès 12 ans, et donne envie de continuer.
- **Plan** : `docs/chantiers/2026-12-19/` : `CORRECTIONS.md` l'emporte, puis `PLAN.md`, puis `CHANGEMENTS.md`.
- **Consignes de codage** : `docs/chantiers/2026-12-19/CONSIGNES-VAGUE-1.md`, `-2`, `-3` et `-4`.
- **Avancement** : `avancement/fiches.json`, puis `node avancement/generer.mjs`.
- **Mode** : codage en routines cloud Sonnet (forfait Max). Écriture des livres par les crédits API, compte A, puis B, puis C, bascule automatique.
- **Branche de base** : `lot-1-clarte`. Une PR par tâche vers cette branche.

## État au 19/12/2026, 23 h 05

- **Ordre de Will (19/12) : autopilot de bout en bout, sans s'arrêter**, décisions selon les recommandations, tout tester aussi par l'interface, maximum dans le cloud. Maquette de la console et quatre schémas tenus pour validés.
- Fusionnées : #5, #8, #2, #3, #4, #7, #6, #10 (5.1), #9 (3.8a, contrôle complet vert après la fusion).
- Dix routines cloud lancées entre 23 h 03 et 23 h 06 (consignes : `CONSIGNES-VAGUE-4.md`, `CONSIGNE-3-8B.md`) : correction 1.5 (#11), correction 2.1 (#12), 3.8a reprises, 3.8b, 3.8c, 3.8m, 6.2 partie A, 6.3, L1, sécurité locale.
- 6.3 et L1 partent de la branche 2.1 : fusionner #12 d'abord.
- #12 : relue par Sonnet, audit Opus « à corriger » (montants, langue par défaut, contrôle complet). Revérifier les corrections avant la fusion.
- Vague 5 (`CONSIGNES-VAGUE-5.md`, arbitrages en fin de fichier) : lancées 2.4-a, 3.5-a (départ branche 2.1), 3.2-a, 3.3-a ; ensuite 2.4-b, 3.5-b, puis 3.1, 3.2-b, 3.3-b. En conception Opus : 4a, 5.2, 6.2 partie B.
- Ensuite : écrans 3.8d à 3.8l, puis étapes 4a, 4b, 5, 6, 7 et langues selon `dep` dans `fiches.json`.
- À faire avant tout livre lancé sur ce PC : relancer le seed (profil « Williams Jullin » ajouté par #6).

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

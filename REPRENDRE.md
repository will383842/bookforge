# REPRENDRE : BookForge, livres clairs et captivants

- **Objectif** : qu'un livre se comprenne à toute page ouverte, dès 12 ans, et donne envie de continuer.
- **Plan** : `docs/chantiers/2026-12-19/` : `CORRECTIONS.md` l'emporte, puis `PLAN.md`, puis `CHANGEMENTS.md`.
- **Consignes de codage** : `docs/chantiers/2026-12-19/CONSIGNES-VAGUE-1.md`, `-2` à `-6`, et `CONSIGNES-ECRANS.md`.
- **Avancement** : `avancement/fiches.json`, puis `node avancement/generer.mjs`.
- **Mode** : codage en routines cloud Sonnet (forfait Max). Écriture des livres par les crédits API, compte A, puis B, puis C, bascule automatique.
- **Branche de base** : `lot-1-clarte`. Une PR par tâche vers cette branche.

## État au 19/12/2026, 23 h 45

- **Ordre de Will (19/12) : autopilot de bout en bout, sans s'arrêter**, décisions selon les recommandations, tout tester aussi par l'interface, maximum dans le cloud. Maquette et quatre schémas tenus pour validés.
- Fusionnées : #2 à #10. Tout le reste est en brouillon, rien de plus n'est fusionné.
- Relues BON, attendent le contrôle complet vert : #11 (1.5), #14 (3.8a reprises). Corrigée après audit, contrôle complet à voir : #12 (2.1).
- En correction par routine : #13 (sécurité locale), #15 (L1), #16 (3.8c, base des écrans 3.8d à 3.8j).
- En relecture : #17, #18, #19, #20, #21, #22, #23, #24.
- En codage par routine : écrans 3.8d à 3.8j (#25, #29, #31, #32…), parties A des étapes 4a, 5.2 et 6.2 (#26, #27, #28, #30…). Ne pas les relancer.
- Ordre de fusion : #11, #14, #12, puis rebaser sur `lot-1-clarte` ce qui part de 2.1 (#15, #18, #21, #22, #23, #30) ; #16 avant les écrans ; #24 avec #13.
- Ensuite : `CONSIGNES-VAGUE-5.md` (2.4-b, 3.5-b, 3.1, 3.2-b, 3.3-b), puis `CONSIGNES-VAGUE-6.md` (temps 1 à 5), écrans : `CONSIGNES-ECRANS.md` (3.8k après 3.8d et 3.8e).
- À décider en route : protéger `main` avant 3.1 ; petite PR de `livre.yml` vers `main` ; livre fini accepté sans rapport de qualité (`commands.ts`) ; aligner `lancer` sur le brief.
- Après la fusion de #13 : arrêter worker et console, puis `pnpm bookforge up`.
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

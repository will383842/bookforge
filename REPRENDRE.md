# REPRENDRE : BookForge, livres clairs et captivants

- **Objectif** : qu'un livre se comprenne à toute page ouverte, dès 12 ans, et donne envie de continuer.
- **Plan** : `docs/chantiers/2026-12-19/` : `CORRECTIONS.md` l'emporte, puis `PLAN.md`, puis `CHANGEMENTS.md`.
- **Consignes de codage** : `docs/chantiers/2026-12-19/CONSIGNES-VAGUE-1.md`, `-2` et `-3`.
- **Avancement** : `avancement/fiches.json`, puis `node avancement/generer.mjs`.
- **Mode** : codage en routines cloud Sonnet (forfait Max). Écriture des livres par les crédits API, compte A, puis B, puis C, bascule automatique.
- **Branche de base** : `lot-1-clarte`. Une PR par tâche vers cette branche.

## État au 19/12/2026, 22 h 55

- Fusionnées : #5 (1.1), #8, #2 (1.6), #3 (3.6), #4 (2.2), #7 (2.3), #6 (1.3 et 1.4).
- #10 (5.1, livre piégé) : relue et corrigée, contrôle complet en cours ; à fusionner s'il est vert.
- #9 (3.8a, contrat de la console) : relue, dix corrections en routine cloud sur la même branche.
- En routines cloud : 2.1 (réglages en base ; relecture Sonnet puis Opus) et 1.5 (outil d'essai). Consignes : `CONSIGNES-VAGUE-3.md`.
- Ensuite : 2.4, puis les tâches qui dépendent de 2.1 et 3.8a. Écrans 3.8b à 3.8m : seulement après l'accord de Will sur la maquette.
- 6.1 : planche des quatre schémas prête (`maquette/schemas.html`), attend l’accord de Will avant 6.2.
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
- Compte API A vide le 19/12/2026.

## Attendu de Will

- Son avis sur la maquette de la console (livrée, ouverte dans Chrome, question posée).
- Avant l'essai 1.7 : accord pour mettre des extraits du « Second » et une clé API dans le dépôt privé.

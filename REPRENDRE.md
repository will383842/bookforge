# REPRENDRE : BookForge, livres clairs et captivants

- **Objectif** : qu'un livre se comprenne à toute page ouverte, dès 12 ans, et donne envie de continuer.
- **Plan** : `docs/chantiers/2026-12-19/` : `CORRECTIONS.md` l'emporte, puis `PLAN.md`, puis `CHANGEMENTS.md`.
- **Consignes de codage** : `docs/chantiers/2026-12-19/CONSIGNES-VAGUE-1.md`.
- **Avancement** : `avancement/fiches.json`, puis `node avancement/generer.mjs`.
- **Mode** : codage en routines cloud Sonnet (forfait Max). Écriture des livres par les crédits API, compte A, puis B, puis C, bascule automatique.
- **Branche de base** : `lot-1-clarte`. Une PR par tâche vers cette branche.

## État au 19/12/2026

- Fait : deux contrôles du plan, mise en forme du dépôt.
- À relire (PR en brouillon) : #5 (1.1), #4 (2.2), #3 (3.6), #2 (1.6). En cours : 1.3 avec 1.4, 2.3 (routines cloud).
- Ensuite : fusionner 1.1 d'abord, puis les autres ; lancer 1.5 et 2.1 après 1.3 et 1.4.

## Décisions de Will

- Il donne le titre ; l'outil ne le change jamais.
- Style choisi au lancement : « Williams Jullin » ou inspiré d'un livre, jamais cité.
- Trois accords : sommaire, début du livre, livre fini.
- Image de couverture créée par Will dans ChatGPT, à la fin, fond blanc.
- Dépôt privé, sans serveur.
- Console existante `apps/studio` gardée et simplifiée, menu à gauche ; bouton Axion-IA.com par livre, éteint par défaut. Maquette : `docs/chantiers/2026-12-19/maquette/ecran.html`.

## Pièges

- Ne jamais relancer ni modifier « Le Second » actuel.
- Docker fait tomber la mémoire du PC : tests complets sur GitHub.
- Un seul codeur à la fois sur `context.ts`, `execute.ts`, `commands.ts`, `plan.ts`, `book.ts`.
- Compte API A vide le 19/12/2026.

## Attendu de Will

- Son avis sur la maquette de la console (tâche 3.8).
- Avant l'essai 1.7 : accord pour mettre des extraits du « Second » et une clé API dans le dépôt privé.

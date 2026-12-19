# REPRENDRE : BookForge, livres clairs et captivants

- **Objectif** : qu'un livre se comprenne à toute page ouverte, dès 12 ans, et donne envie de continuer.
- **Plan** : `docs/chantiers/2026-12-19/` : `CORRECTIONS.md` l'emporte, puis `PLAN.md`, puis `CHANGEMENTS.md`.
- **Consignes de codage** : `docs/chantiers/2026-12-19/CONSIGNES-VAGUE-1.md`, `-2` à `-6`, et `CONSIGNES-ECRANS.md`.
- **Avancement** : `avancement/fiches.json`, puis `node avancement/generer.mjs`.
- **Mode** : codage en routines cloud Sonnet (forfait Max). Écriture des livres par les crédits API, compte A, puis B, puis C, bascule automatique.
- **Branche de base** : `lot-1-clarte`. Une PR par tâche vers cette branche.

## État au 20/12/2026, 0 h 15

- **Ordre de Will (19/12) : autopilot de bout en bout, sans s'arrêter**, décisions selon les recommandations, tout tester aussi par l'interface, maximum dans le cloud. Maquette et quatre schémas tenus pour validés.
- Fusionnées : #2 à #15 et #21 (D-167). Tout le reste est en brouillon.
- En correction par routine (ne pas relancer ; points dans `CORRECTIONS-PR.md`) : #16 à #20, #22 à #24, #26 à #31, #33, #34, #36, #37 ; puis #32, #25 et #35. Quand une correction est finie : contrôle complet vert, vérifier que les points sont faits, fusionner.
- Toutes les relectures sont rendues. Routines des dernières corrections : #34 `trig_01SLiXC6HXcxpfErootzDq6q`, #36 `trig_017N62Li3vFCVqhpdmTDgh3C`, #33 `trig_01MYpTQKFtZ6d1x7b2989Cqj`, #31 `trig_018qEteUVrjjpeeSsArvAFi9`, #29 `trig_016FtWspYfHLzttmYs2wsVzv`, #28 `trig_013BuLvw1wU44GvwcUyXwXmz`, #32 `trig_01EpZf2a7ieSU1qCgS53TeuU`, #35 `trig_01P3RqBmzDPUfHdv2peTr9D4`. #25 `trig_01V2FV3YS8pVf9Cg7agc7Cvf` : à lancer quand sa routine d'origine (`trig_01SU8nDNxBJbM3ackczQDM1b`) est finie.
- Numéros de décision donnés à la fusion : #23 D-162, #22 D-163, #20 D-164, #18 D-165, #19 D-166, #27 D-168, #30 D-169, #37 D-170, #34 D-171, suivante libre D-172. `gh pr merge --auto` fusionne sans attendre le contrôle : ne pas l'utiliser ici.
- Ordre de fusion : #16 avant les écrans  ; #17 avant #28 ; #33 avant #29 ; #36 avant #31.
- Piège de fusion : pour #18, #21, #22, #23, « garder la version de `lot-1-clarte` » peut effacer un vrai apport dans un fichier venu de 2.1. Avant de fusionner, comparer `git diff 2d5a6ed0...<branche d'avant>` fichier par fichier.
- Ensuite : `CONSIGNES-VAGUE-5.md` (2.4-b, 3.5-b, 3.1, 3.2-b, 3.3-b), puis `CONSIGNES-VAGUE-6.md` (temps 1 à 5), écrans : `CONSIGNES-ECRANS.md` (3.8k après 3.8d et 3.8e).
- À décider en route : protéger `main` avant 3.1 ; petite PR de `livre.yml` vers `main` ; livre fini accepté sans rapport de qualité (`commands.ts`) ; aligner `lancer` sur le brief.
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

# Accorder la commande « lancer » et le brief (tâche 3.3-c, décision D-189)

Branche `claude/tache-3-3c-accord-lancer`, créée depuis `origin/lot-1-clarte`. Cadre commun : tête de `CONSIGNES-VAGUE-2.md`.

But : ce que l'assistant accepte, le moteur l'accepte aussi. Aucun refus surprise après l'envoi, aucun texte coupé.

## Fichiers autorisés

- `packages/shared/src/console/commandes.ts`, ses tests et ses exemples
- `scripts/lib/livre-github/lancer.ts` et son test
- `apps/studio/src/lib/nouveau/**` et les écrans de l'assistant « Nouveau livre »
- les tests de `apps/studio/src/lib/source/` qui construisent une commande `lancer`, et les tests Playwright de l'assistant

Interdits : `launch-brief.ts`, `questionnaire/conversion.ts`, `.github/workflows/livre.yml`, `scripts/ecrire-livre.ts`, `scripts/lib/ecrire-livre/**`, `apps/worker/**`, Prisma.

## À faire

1. **Limites.** Dans `lancer` : sujet et lecteur 500 caractères, auteur 120, style 80, 30 histoires de 2 000. Réutiliser les limites du brief (une seule source), ne pas recopier les nombres. `LIMITES` de `brouillon.ts` suit la même source.
2. **Ancien brouillon trop long.** Il s'ouvre encore, rien n'est coupé. Le bon écran dit de combien il dépasse. Tester aussi un brouillon de plus de 30 histoires.
3. **Place d'Axion-IA.com.** Ajouter `placeMarque` facultatif, valeurs de `BRIEF_PLACES_MARQUE`. Absent : `mentionAxionIa` vrai donne `fin`, faux donne `aucune`. Les deux présents et contraires : refus clair. L'assistant envoie la place choisie. `briefDepuisLancer` la met dans le brief, et rend `brand` et `brandMentions` comme `questionnaireVersLivre`.
4. **Promesse.** Ajouter `promesse` facultative (500 caractères) à `lancer` et à l'assistant, sur l'écran du sujet : « À la fin du livre, qu'est-ce que le lecteur saura faire ? ». Vide : le sujet sert de promesse, l'avis actuel reste. Remplie : elle passe au brief telle quelle, sans avis. La montrer au récapitulatif.
5. **Anciens brouillons et anciennes commandes** sans ces champs : toujours lus. Le schéma du brouillon est strict : donner une valeur par défaut à la promesse.
6. **Test d'accord.** Toute commande produite par `construireCommandeLancer` aux limites exactes (500, 2 000, 30, 120) est acceptée par `briefDepuisLancer` avec une biographie valide. Un caractère de plus est refusé par l'assistant, avant l'envoi.

Ne pas brancher le lancement et ne pas choisir la chaîne d'écriture : c'est 3.3-b.

## Preuves

Test rouge avant chaque correction. Playwright : promesse et place choisies, visibles au récapitulatif ; dépassement nommé. Relecture : une Sonnet.

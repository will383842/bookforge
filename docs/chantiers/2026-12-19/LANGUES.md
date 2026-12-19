# Langues des livres : conception

## Règles de Will (19/12/2026)

- Le livre français est d'abord terminé de bout en bout. Ensuite Will demande une langue (« je le veux en anglais », « en norvégien »), tout de suite ou des mois plus tard. Aucune langue ne part seule.
- Qualité exigée : « vraiment exceptionnelle, de type natif », qui « prenne bien le contexte » et « comprenne bien tout ».

## Qui traduit

- Claude, modèle le plus fort disponible (Opus), par les crédits API (A, puis B, puis C) ou le forfait Max au choix, dans la tâche GitHub de BookForge. Pas de traducteur automatique phrase par phrase.
- Aujourd'hui (D-108) : seul T2 (chapitres) est en `opus`. T1 (dossier de traduction) et T3 (harmonisation) sont en `sonnet` : à passer en `opus` (L5).
- `packages/llm/src/models.ts` pointe encore sur `claude-opus-5` : choisir le modèle le plus récent par l'essai à l'aveugle de L10, pas par principe.

## Comprendre tout le livre avant d'écrire (L5)

1. T1 lit le livre français ENTIER, pas un résumé, et fixe : promesse, public, ton, glossaire, expressions propres à l'auteur, exemples « à garder », « à transposer » ou « propres à la France », tutoiement ou vouvoiement, unités, monnaies.
2. T2 reçoit, pour chaque chapitre : le livre français entier (partie stable, mise en cache), le dossier T1, les chapitres déjà écrits dans la langue, et l'intention du passage. Il écrit comme un auteur du pays, pas mot à mot.
3. Titre, sous-titre, phrases clés, accroches et humour : trois propositions, la meilleure choisie par le juge natif. Le titre traduit est toujours soumis à Will.
4. Un fait, un chiffre, une source ou une histoire vraie n'est jamais changé ni inventé (leçon D-109).

## Contrôles (L6)

- Juge natif : lit le texte sans savoir qu'il s'agit d'une traduction et cite chaque phrase qui sonne étranger.
- Juge de fidélité, nouveau : compare chaque chapitre au français (oubli, contresens, chiffre changé, nuance perdue, ton affaibli).
- Retraduction en français des passages clés, par un appel qui n'a pas vu l'original, pour que Will puisse comparer.
- Lecteur de 12 ans : même règle de clarté que le français.
- Lecture du livre entier dans l'ordre, corrections ciblées, deux tours au plus, puis question à Will.
- Textes piégés : chaque juge doit repérer des erreurs posées exprès dans sa langue avant de servir.
- Schémas, couverture, page de vente et mots-clés réécrits pour le pays.
- Premier livre de chaque langue : lu par un vrai natif (L10). C'est la seule preuve qui compte ; un juge IA ne la remplace pas.

## Technique

- Opération `add-language`, sur un livre validé seulement. Une tâche GitHub et une base temporaire par langue, restaurées depuis le paquet final archivé (texte, plan, glossaire, sources, réglages, schémas, couverture sans texte, empreintes ; aucune clé).
- Registre unique `packages/shared/src/langues.ts`. Clé unique : livre + langue + version source. Plusieurs langues peuvent avancer en parallèle.
- Si le français change après coup, la langue passe en « à mettre à jour » ; rien n'est refait sans demande.
- À glisser plus tôt : 2.1 (`Asset.language`, version source sur `Edition`, langue sur `LlmCall`, `Book.locales` par défaut `["fr"]`), 3.2 (paquet final), 4a.4 (exemples marqués), 6.2 (textes des schémas séparés), 7.1 (couverture sans texte).

## Langues et coût

- Proposées : anglais, allemand, espagnol, italien, néerlandais, portugais du Brésil. Norvégien : ebook seulement sur Amazon.
- Coût non mesuré : 8 $ estimés avec l'ancien réglage ; plutôt 10 à 15 $ avec Opus partout, livre entier lu et juge de fidélité. Plafond proposé : 20 $ par langue.
- La traduction par IA se déclare à Amazon au dépôt.

## Constat du 19/12 au soir : pages absentes des éditions traduites

`apps/worker/src/fabrication.ts` (l. 471-483) : dans une langue traduite, ni la page « Résumé » (`insideSummary` de T5) ni la page « À propos de l'auteur » (Z7) n'entrent dans le livre. À ajouter avec L5 : bio traduite depuis la bio française validée, sans fait nouveau.
